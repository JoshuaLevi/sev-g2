// OpenRouter for chat and for voice: one key covers both. Audio goes in as WAV to an
// audio-capable model, which returns the transcript (and can answer in the same call).
// Silence never reaches the model (see audio.ts). The key stays on the server; errors never
// contain it.
import { mayHoldSpeech } from './audio'

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
/** Generally available, takes audio input on OpenRouter, cheap: used for transcripts and quick tasks. */
export const FAST_MODEL = 'google/gemini-3.1-flash-lite'
export const DEFAULT_TIMEOUT_MS = 20_000

export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export type ChatPart = { type: 'text'; text: string } | { type: 'input_audio'; input_audio: { data: string; format: 'wav' } }
export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant'
  readonly content: string | readonly ChatPart[]
}

/** Extra request-body fields, for example `{ provider: { data_collection: 'deny' } }`. */
export type RequestFields = Readonly<Record<string, unknown>>

export interface ChatOptions {
  readonly model?: string
  readonly maxTokens?: number
  /** Default 0.2. null sends none, for models that do not list temperature on openrouter.ai/models. */
  readonly temperature?: number | null
  /** Ask for a JSON object back (the model is told so in the prompt too). */
  readonly json?: boolean
  readonly timeoutMs?: number
  /** Added to the request body after the client-wide fields; cannot replace model, messages or the options above. */
  readonly extra?: RequestFields
}

export interface OpenRouterOptions {
  /** Added to every request body, transcripts included. */
  readonly extra?: RequestFields
}

export type ChatResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

/** What the lens shows when a recording held no words. */
export const NOTHING_HEARD = "Didn't catch that"

/** A transcript, or why there is none: `nothingHeard` means silence (show NOTHING_HEARD), otherwise a failure. */
export type TranscribeResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string; readonly nothingHeard: boolean }

export const TRANSCRIBE_PROMPT = 'Transcribe the spoken audio exactly, in the language spoken. Reply with the transcript only, no quotes. If there is no speech (silence, breathing, noise or music), reply with an empty string: never guess or invent words.'

/** Placeholder answers some models give for no speech: "", "...", "(silence)", "[no speech]", "Silence." */
const NO_SPEECH = [/^[\s.\u2026\-\u2013\u2014]*$/, /^[[(<*]+\s*(silence|no speech|no audio|nothing|inaudible|empty|blank|none|noise|music)\s*[\])>*]+\.?$/i, /^(silence|no speech|no audio|inaudible)\.?$/i]

/** The transcript without wrapping quotes, or '' when the model said there was no speech. */
export function cleanTranscript(text: string): string {
  const t = text.trim().replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim()
  return NO_SPEECH.some((re) => re.test(t)) ? '' : t
}

export function statusMessage(status: number): string {
  if (status === 401 || status === 403) return 'OpenRouter refused the key'
  if (status === 402) return 'OpenRouter credit is used up'
  if (status === 429) return 'OpenRouter is busy, try again'
  return `OpenRouter error ${status}`
}

/** The assistant text of a chat completion, or '' when there is none. */
export function contentOf(json: unknown): string {
  const choices = (json as { choices?: unknown } | null)?.choices
  const message = Array.isArray(choices) ? (choices[0] as { message?: { content?: unknown } } | undefined)?.message : undefined
  const content = message?.content
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) return content.map((p) => (typeof (p as { text?: unknown })?.text === 'string' ? (p as { text: string }).text : '')).join(' ').trim()
  return ''
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export interface OpenRouter {
  /** A non-empty answer, or a message in words. */
  chat(messages: readonly ChatMessage[], options?: ChatOptions): Promise<ChatResult>
  /**
   * Plain transcript of a short spoken command (WAV, 16 kHz mono). Silence or near-silence is
   * `{ ok: false, nothingHeard: true, message: NOTHING_HEARD }` without a model call; an empty or
   * placeholder answer from the model is the same.
   */
  transcribe(wav: Uint8Array, hint?: string): Promise<TranscribeResult>
}

/** The JSON body of one chat completion request. */
export function requestBody(messages: readonly ChatMessage[], o: ChatOptions = {}, defaults: OpenRouterOptions = {}): Record<string, unknown> {
  const temperature = o.temperature === undefined ? 0.2 : o.temperature
  return {
    ...defaults.extra,
    ...o.extra,
    model: o.model ?? FAST_MODEL,
    max_tokens: o.maxTokens ?? 400,
    ...(temperature === null ? {} : { temperature }),
    ...(o.json ? { response_format: { type: 'json_object' } } : {}),
    messages,
  }
}

export function createOpenRouter(key: string, fetcher: Fetcher = (url, init) => fetch(url, init), appName = 'Heads Up', defaults: OpenRouterOptions = {}): OpenRouter {
  /** One request; an empty answer is still ok here, so chat and transcribe can tell it apart. */
  async function complete(messages: readonly ChatMessage[], o: ChatOptions): Promise<ChatResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    try {
      const response = await fetcher(OPENROUTER_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': appName },
        body: JSON.stringify(requestBody(messages, o, defaults)),
        signal: controller.signal,
      })
      if (!response.ok) return { ok: false, message: statusMessage(response.status) }
      return { ok: true, text: contentOf(await response.json()) }
    } catch (error: unknown) {
      return { ok: false, message: (error as { name?: string })?.name === 'AbortError' ? 'OpenRouter did not answer' : 'OpenRouter could not be reached' }
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    async chat(messages, o = {}) {
      const result = await complete(messages, o)
      return result.ok && !result.text ? { ok: false, message: 'No answer, try again' } : result
    },
    async transcribe(wav, hint) {
      const nothing = { ok: false, nothingHeard: true, message: NOTHING_HEARD } as const
      if (mayHoldSpeech(wav) === false) return nothing
      const result = await complete(
        [
          { role: 'system', content: `${TRANSCRIBE_PROMPT}${hint ? ` Context: ${hint}` : ''}` },
          { role: 'user', content: [{ type: 'input_audio', input_audio: { data: toBase64(wav), format: 'wav' } }] },
        ],
        { model: FAST_MODEL, maxTokens: 200, temperature: 0 },
      )
      if (!result.ok) return { ...result, nothingHeard: false }
      const text = cleanTranscript(result.text)
      return text ? { ok: true, text } : nothing
    },
  }
}
