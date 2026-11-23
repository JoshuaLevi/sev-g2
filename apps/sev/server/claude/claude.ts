// Claude via OpenRouter, through the shared client in @headsup/server/openrouter (one key for
// voice and AI). Two jobs: format one spoken update into the team template, and write the
// summary of a postmortem draft from the session log. Every request asks OpenRouter to route
// only to providers that neither keep nor train on prompts (provider.data_collection = deny).
// No Slack content is used to train anything.
import { createOpenRouter, statusMessage, type ChatOptions, type Fetcher, type OpenRouter } from '@headsup/server/openrouter'
import type { Status } from '../../shared/incident'
import { inventedNumbers, parseJsonObject, readUpdate, spokenFallback, systemPrompt, UPDATE_SCHEMA, userPrompt, type FormattedUpdate, type Mode } from './format'

/** Claude Opus 5.5 on OpenRouter; SEV_CLAUDE_MODEL changes it (npm run smoke:claude checks the id and the time). */
export const DEFAULT_CLAUDE_MODEL = 'anthropic/claude-opus-5.5'
/** The lens waits at most this long, then offers "post as spoken". */
export const FORMAT_TIMEOUT_MS = 6000
export const POSTMORTEM_TIMEOUT_MS = 25_000

export const PRIVATE_FIELDS = { provider: { data_collection: 'deny' } } as const

/** What @headsup/server/openrouter says for HTTP 402, and what the lens says instead. */
export const CREDIT_USED_UP = statusMessage(402)
export const VOICE_BUDGET_USED_UP = 'Voice budget used up'

export function createClaude(key: string, fetcher?: Fetcher): OpenRouter {
  return createOpenRouter(key, fetcher, 'Sev', { extra: PRIVATE_FIELDS })
}

/** The request options for one formatting call: the JSON schema, low effort, no temperature (Opus 5.5 takes none). */
export function formatOptions(model: string, structured: boolean): ChatOptions {
  return {
    model,
    maxTokens: 1500,
    temperature: null,
    timeoutMs: FORMAT_TIMEOUT_MS,
    ...(structured ? { extra: { response_format: { type: 'json_schema', json_schema: { name: 'incident_update', strict: true, schema: UPDATE_SCHEMA } }, reasoning: { effort: 'low' } } } : { json: true, extra: { reasoning: { effort: 'low' } } }),
  }
}

export interface FormatResult {
  readonly update: FormattedUpdate
  readonly source: 'claude' | 'spoken'
  /** Why the words are shown as spoken, for the lens. */
  readonly problem: string | null
}

/** One spoken sentence in the template's fields. Never throws: a failure falls back to the words as heard. */
export async function formatSpoken(ai: OpenRouter | null, model: string, transcript: string, current: Status, mode: Mode): Promise<FormatResult> {
  const fallback = (problem: string): FormatResult => ({ update: spokenFallback(transcript, current), source: 'spoken', problem })
  if (!ai) return fallback('Claude is off (no OPENROUTER_API_KEY)')
  const messages = [
    { role: 'system' as const, content: systemPrompt(mode) },
    { role: 'user' as const, content: userPrompt(transcript, current) },
  ]
  let result = await ai.chat(messages, formatOptions(model, true))
  // A route without structured outputs refuses the schema with a 400: ask for plain JSON once.
  if (!result.ok && result.message === 'OpenRouter error 400') result = await ai.chat(messages, formatOptions(model, false))
  if (!result.ok) return fallback(result.message === 'OpenRouter did not answer' ? 'Claude was too slow' : result.message === CREDIT_USED_UP ? VOICE_BUDGET_USED_UP : `Claude unavailable (${result.message})`)
  const read = readUpdate(parseJsonObject(result.text))
  if (!read.ok) return fallback('Claude answered in the wrong shape')
  if (inventedNumbers(read.update, transcript).length > 0) return fallback('Claude added a number you did not say')
  return { update: read.update, source: 'claude', problem: null }
}
