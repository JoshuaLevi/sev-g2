// /api/health says whether the AI budget lasts (ok, low, used up), from OpenRouter's key
// endpoint, cached, never with an amount or the key's label.
import { describe, expect, it } from 'vitest'
import { FULL_ENV, setup } from './harness'

const keyInfo = (usage: number, limit: number | null) => ({ json: { data: { label: 'sk-or-v1-abc...xyz', usage, limit, limit_remaining: limit === null ? null : limit - usage, is_free_tier: false } } })

describe('health: AI budget', () => {
  it('ok while plenty is left; low under a dollar or a tenth; used up at the limit', async () => {
    for (const [usage, limit, word] of [[0.45, 10, 'ok'], [9.3, 10, 'low'], [10, 10, 'used up'], [3, null, 'ok']] as const) {
      const s = await setup()
      s.http.on('openrouter.ai/api/v1/key', keyInfo(usage, limit))
      const health = (await (await s.app.request('/api/health')).json()) as { ai: string; aiBudget: string }
      expect(health.aiBudget, `${usage} of ${limit}`).toBe(word)
      expect(s.http.to('openrouter.ai/api/v1/key')[0]!.headers.authorization).toBe(`Bearer ${FULL_ENV.OPENROUTER_API_KEY}`)
    }
  })

  it('asks OpenRouter at most once per 5 minutes', async () => {
    const s = await setup()
    s.http.on('openrouter.ai/api/v1/key', keyInfo(1, 10))
    await s.app.request('/api/health')
    await s.app.request('/api/health')
    expect(s.http.to('openrouter.ai/api/v1/key')).toHaveLength(1)
    s.clock.now += 5 * 60_000 + 1
    await s.app.request('/api/health')
    expect(s.http.to('openrouter.ai/api/v1/key')).toHaveLength(2)
  })

  it('unknown when OpenRouter fails, off without a key, and never an amount or a label', async () => {
    const s = await setup()
    s.http.on('openrouter.ai/api/v1/key', { status: 500, json: {} })
    const body = await (await s.app.request('/api/health')).text()
    expect(JSON.parse(body).aiBudget).toBe('unknown')
    expect(body).not.toMatch(/sk-or|usage|limit|\d+\.\d+/)
    const off = await setup({ ...FULL_ENV, OPENROUTER_API_KEY: '' })
    expect(((await (await off.app.request('/api/health')).json()) as { aiBudget: string }).aiBudget).toBe('off')
    expect(off.http.to('openrouter.ai')).toHaveLength(0)
  })
})
