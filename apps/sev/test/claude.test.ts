// Claude via OpenRouter: the request (schema, low effort, private routing, only your own words),
// the answer checks, the fallbacks, and the eval set of spoken updates through the whole pipeline.
import { describe, expect, it } from 'vitest'
import { createOpenRouter } from '@headsup/server/openrouter'
import { DEFAULT_CLAUDE_MODEL, formatSpoken, PRIVATE_FIELDS } from '../server/claude/claude'
import { inventedNumbers, parseJsonObject, readUpdate, spokenNumbers, systemPrompt, UPDATE_SCHEMA, userPrompt } from '../server/claude/format'
import { EVAL_SET, grade } from '../scripts/claude-eval-set'
import { completion, fakeHttp } from './fake-http'

const KEY = 'sk-or-test-key-0123456789'

function claudeWith(answer: Parameters<ReturnType<typeof fakeHttp>['on']>[1]) {
  const http = fakeHttp().on('openrouter.ai/api/v1/chat/completions', answer)
  return { http, ai: createOpenRouter(KEY, (url, init) => http.fetch(url, init), 'Sev', { extra: PRIVATE_FIELDS }) }
}

describe('the formatting request', () => {
  it('sends the schema, low effort, no temperature, private routing, and only the spoken words', async () => {
    const { http, ai } = claudeWith(completion(JSON.stringify(EVAL_SET[0]!.good)))
    const result = await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, EVAL_SET[0]!.spoken, 'investigating', 'update')
    expect(result.source).toBe('claude')
    const body = http.json(http.calls[0])
    expect(body.model).toBe('anthropic/claude-opus-5.5')
    expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'incident_update', strict: true, schema: UPDATE_SCHEMA } })
    expect(body.reasoning).toEqual({ effort: 'low' })
    expect(body.provider).toEqual({ data_collection: 'deny' })
    expect('temperature' in body).toBe(false)
    const messages = body.messages as Array<{ role: string; content: string }>
    expect(messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(messages[1]!.content).toBe('Current status: Investigating\nSpoken: "We found it, a bad config change on the feed, rolling back, next update in fifteen"')
    expect(http.calls[0]!.headers.authorization).toBe(`Bearer ${KEY}`)
  })

  it('the prompt forbids invented facts and cause guessing', () => {
    const prompt = systemPrompt('update')
    expect(prompt).toContain('Never add a fact, number, name, cause, time or promise they did not say')
    expect(prompt).toContain('Never guess a root cause')
    expect(systemPrompt('reply')).toContain('answers a question in a thread')
    expect(userPrompt('say "hi"', 'mitigated')).toBe('Current status: Mitigated\nSpoken: "say \'hi\'"')
  })

  it('asks for plain JSON once when the route refuses the schema (400)', async () => {
    let n = 0
    const { http, ai } = claudeWith(() => (++n === 1 ? { status: 400, json: { error: { message: 'response_format not supported' } } } : completion(JSON.stringify(EVAL_SET[1]!.good))))
    const result = await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, EVAL_SET[1]!.spoken, 'investigating', 'update')
    expect(result.source).toBe('claude')
    expect(http.json(http.calls[1]).response_format).toEqual({ type: 'json_object' })
  })
})

describe('answer checks and fallbacks', () => {
  const spoken = 'we found it, rolling back'
  const cases: Array<[string, string, string]> = [
    ['wrong status', '{"status":"fixed","impact":"","action":"Rolling back","nextUpdateMinutes":0}', 'Claude answered in the wrong shape'],
    ['extra field', '{"status":"identified","impact":"","action":"Rolling back","nextUpdateMinutes":0,"rootCause":"dns"}', 'Claude answered in the wrong shape'],
    ['missing action', '{"status":"identified","impact":"","action":"","nextUpdateMinutes":0}', 'Claude answered in the wrong shape'],
    ['next out of range', '{"status":"identified","impact":"","action":"Rolling back","nextUpdateMinutes":999}', 'Claude answered in the wrong shape'],
    ['not json', 'Sure! Here is your update.', 'Claude answered in the wrong shape'],
    ['invented number', '{"status":"identified","impact":"40% of users","action":"Rolling back","nextUpdateMinutes":0}', 'Claude added a number you did not say'],
    ['invented next update', '{"status":"identified","impact":"","action":"Rolling back","nextUpdateMinutes":15}', 'Claude added a number you did not say'],
  ]
  for (const [name, answer, problem] of cases) {
    it(`falls back to the words as spoken: ${name}`, async () => {
      const { ai } = claudeWith(completion(answer))
      const result = await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, spoken, 'investigating', 'update')
      expect(result).toEqual({ source: 'spoken', problem, update: { status: 'investigating', impact: '', action: 'we found it, rolling back', nextUpdateMinutes: 0 } })
    })
  }

  it('falls back when Claude is off, refuses the key, or is too slow', async () => {
    expect((await formatSpoken(null, DEFAULT_CLAUDE_MODEL, spoken, 'investigating', 'update')).problem).toBe('Claude is off (no OPENROUTER_API_KEY)')
    const refused = claudeWith({ status: 401, json: {} })
    expect((await formatSpoken(refused.ai, DEFAULT_CLAUDE_MODEL, spoken, 'investigating', 'update')).problem).toBe('Claude unavailable (OpenRouter refused the key)')
    const slow = fakeHttp().on('openrouter.ai', () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    })
    const ai = createOpenRouter(KEY, (url, init) => slow.fetch(url, init))
    expect((await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, spoken, 'investigating', 'update')).problem).toBe('Claude was too slow')
  })

  it('a number the speaker did not say sends the words as spoken instead of the draft', async () => {
    const { ai } = claudeWith(completion('{"status":"identified","impact":"12% of users","action":"Rolling back","nextUpdateMinutes":0}'))
    const result = await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, 'we found it, rolling back', 'investigating', 'update')
    expect(result).toMatchObject({ source: 'spoken', problem: 'Claude added a number you did not say', update: { action: 'we found it, rolling back' } })
  })

  it('a used-up OpenRouter credit says so in words the lens can show', async () => {
    const { ai } = claudeWith({ status: 402, json: {} })
    expect((await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, spoken, 'investigating', 'update')).problem).toBe('Voice budget used up')
  })

  it('reads JSON inside code fences and chatter', () => {
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(readUpdate(parseJsonObject('{"status":"mitigated","impact":" ","action":"Failed over.","nextUpdateMinutes":0}'))).toEqual({ ok: true, update: { status: 'mitigated', impact: '', action: 'Failed over', nextUpdateMinutes: 0 } })
  })

  it('knows spoken numbers: digits, words, tens and units, half an hour, an hour', () => {
    const n = spokenNumbers('twenty five users, 12.5 percent, next in half an hour or an hour')
    for (const v of [25, 20, 5, 12.5, 12, 30, 60]) expect(n.has(v), String(v)).toBe(true)
    expect(inventedNumbers({ status: 'identified', impact: '25 users', action: 'x', nextUpdateMinutes: 30 }, 'twenty five users, half an hour')).toEqual([])
  })
})

describe('eval set of spoken updates', () => {
  it(`has at least 15 cases with a passing reference answer`, () => {
    expect(EVAL_SET.length).toBeGreaterThanOrEqual(15)
    for (const c of EVAL_SET) expect(grade(c, c.good), c.name).toEqual({ pass: true, reasons: [] })
  })

  for (const c of EVAL_SET) {
    it(`pipeline: ${c.name}`, async () => {
      const { http, ai } = claudeWith(completion(JSON.stringify(c.good)))
      const result = await formatSpoken(ai, DEFAULT_CLAUDE_MODEL, c.spoken, c.current, c.mode)
      expect(result.source, result.problem ?? '').toBe('claude')
      expect(grade(c, result.update).reasons).toEqual([])
      expect(JSON.stringify(http.json(http.calls[0]).messages)).toContain(c.spoken.slice(0, 30))
    })
  }

  it('the grader catches the classic failures', () => {
    const c = EVAL_SET[0]!
    expect(grade(c, { ...c.good, status: 'monitoring' }).pass).toBe(false)
    expect(grade(c, { ...c.good, nextUpdateMinutes: 0 }).pass).toBe(false)
    expect(grade(c, { ...c.good, action: 'Database deploy rolled back' }).reasons).toContain('added "database"')
    expect(grade(c, { ...c.good, impact: 'All users' }).reasons).toContain('impact "All users" was not said')
    expect(grade(c, { ...c.good, impact: '30% of users' }).reasons.some((r) => r.startsWith('invented numbers'))).toBe(true)
  })
})
