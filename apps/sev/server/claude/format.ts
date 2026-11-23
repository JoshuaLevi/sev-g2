// The prompt and the schema that turn one spoken sentence into the team's update template.
// Only the wearer's own words and the current status go to the model; channel messages never
// do. The answer is checked field by field and against the transcript: a number in the draft
// that the wearer did not say makes the draft fall back to the words as spoken. Pure.
import { STATUSES, STATUS_LABEL, isStatus, type Status } from '../../shared/incident'

export const ACTION_MAX = 140
export const IMPACT_MAX = 100
export const MAX_NEXT_MINUTES = 240

/** The JSON schema of the answer (sent as response_format json_schema, and checked here). */
export const UPDATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'impact', 'action', 'nextUpdateMinutes'],
  properties: {
    status: { type: 'string', enum: [...STATUSES], description: 'The incident status after this update.' },
    impact: { type: 'string', description: `Who or what is affected, only if the speaker said it, else "". At most ${IMPACT_MAX} characters.` },
    action: { type: 'string', description: `What is happening or being done next, in the speaker's words, at most ${ACTION_MAX} characters.` },
    nextUpdateMinutes: { type: 'integer', description: 'Minutes until the next update if the speaker said it, else 0.' },
  },
} as const

export interface FormattedUpdate {
  readonly status: Status
  readonly impact: string
  readonly action: string
  /** 0 when the speaker did not say; then the cadence decides. */
  readonly nextUpdateMinutes: number
}

export type Mode = 'update' | 'reply'

export function systemPrompt(mode: Mode): string {
  return [
    'You format one spoken incident update for a Slack incident channel. The speaker is the engineer handling the incident; they said it out loud on a call and it was transcribed, so expect recognition errors and filler words.',
    mode === 'reply' ? 'It answers a question in a thread; keep it short and direct.' : 'It is a top-level status update for the whole channel.',
    'Their words are the only source. Never add a fact, number, name, cause, time or promise they did not say. Never guess a root cause.',
    `status: one of ${STATUSES.join(', ')}. Keep the current status unless the words clearly change it: found or know the cause -> identified; stopped the impact, errors dropping, failed over -> mitigated; fix deployed or rolled back and watching -> monitoring; fixed, back to normal, all clear -> resolved. A rollback that is still running is not monitoring yet.`,
    `impact: who or what is affected, only if said, else "" (at most ${IMPACT_MAX} characters).`,
    `action: what is happening or being done next, as a short plain sentence in the speaker's words without filler, at most ${ACTION_MAX} characters, no trailing period needed.`,
    'nextUpdateMinutes: the minutes until the next update if they said when it comes ("next update in fifteen" -> 15, "I will update again in half an hour" -> 30), else 0. An ETA or a duration of the work ("about twenty minutes", "should take five minutes") is not a next-update time: keep it in action and set 0.',
    'Write impact and action in the language that was spoken. Answer with JSON only, matching the schema: {"status": "...", "impact": "...", "action": "...", "nextUpdateMinutes": 0}.',
  ].join('\n')
}

export function userPrompt(transcript: string, current: Status): string {
  return `Current status: ${STATUS_LABEL[current]}\nSpoken: "${transcript.replace(/"/g, "'").slice(0, 1000)}"`
}

/** First JSON object in a model answer (tolerates code fences and chatter). */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const clean = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const t = value.replace(/\s+/g, ' ').trim().replace(/[.]+$/, '')
  return t.length <= max ? t : null
}

/** The answer as a FormattedUpdate, or why it is not usable. */
export function readUpdate(raw: Record<string, unknown> | null): { ok: true; update: FormattedUpdate } | { ok: false; why: string } {
  if (!raw) return { ok: false, why: 'no JSON' }
  const extra = Object.keys(raw).filter((k) => !(k in UPDATE_SCHEMA.properties))
  if (extra.length > 0) return { ok: false, why: `unexpected fields ${extra.join(', ')}` }
  if (!isStatus(raw.status)) return { ok: false, why: 'status is not one of the five' }
  const impact = clean(raw.impact, IMPACT_MAX)
  const action = clean(raw.action, ACTION_MAX)
  if (impact === null) return { ok: false, why: 'impact missing or too long' }
  if (action === null || action === '') return { ok: false, why: 'action missing or too long' }
  const next = raw.nextUpdateMinutes
  if (typeof next !== 'number' || !Number.isInteger(next) || next < 0 || next > MAX_NEXT_MINUTES) return { ok: false, why: 'nextUpdateMinutes is not 0-240' }
  return { ok: true, update: { status: raw.status, impact, action, nextUpdateMinutes: next } }
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100, half: 30, quarter: 15,
}

/** Every number the speaker said, as digits or as English words ("twenty five" -> 25 and 20 and 5). */
export function spokenNumbers(transcript: string): Set<number> {
  const out = new Set<number>()
  const lower = transcript.toLowerCase()
  for (const m of lower.matchAll(/\d+(?:[.,]\d+)?/g)) {
    out.add(Number(m[0].replace(',', '.')))
    for (const part of m[0].split(/[.,]/)) out.add(Number(part))
  }
  const words = lower.split(/[^a-z]+/)
  words.forEach((w, i) => {
    const n = NUMBER_WORDS[w]
    if (n === undefined) return
    out.add(n)
    const following = NUMBER_WORDS[words[i + 1] ?? '']
    if (n >= 20 && n % 10 === 0 && following !== undefined && following < 10) out.add(n + following)
  })
  // "an hour" is 60 minutes.
  if (/\b(an|one) hour\b/.test(lower)) out.add(60)
  return out
}

/** Numbers in the draft that were never said: the model made them up. */
export function inventedNumbers(update: FormattedUpdate, transcript: string): number[] {
  const said = spokenNumbers(transcript)
  const used = [...`${update.impact} ${update.action}`.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.')))
  const next = update.nextUpdateMinutes > 0 && !said.has(update.nextUpdateMinutes) ? [update.nextUpdateMinutes] : []
  return [...used.filter((n) => !said.has(n)), ...next]
}

/** When Claude is off, slow or wrong: the words as heard, in the current status. */
export function spokenFallback(transcript: string, current: Status): FormattedUpdate {
  const action = transcript.replace(/\s+/g, ' ').trim().replace(/[.]+$/, '')
  return { status: current, impact: '', action: action.length <= 300 ? action : `${action.slice(0, 297)}...`, nextUpdateMinutes: 0 }
}
