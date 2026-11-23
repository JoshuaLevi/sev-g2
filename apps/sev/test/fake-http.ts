// Copied from apps/work/test/fake-http.ts (Cue): a fake fetch that answers by URL and records
// every call, so each integration is tested against the official request shape without a network.
import type { Fetch } from '../server/fetch'

export interface Recorded {
  readonly url: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: string
}

type Plain = Response | { status?: number; json?: unknown; bytes?: Uint8Array }
/** An answer, or a function that makes one (it may take time, to test calls that overlap). */
type Answer = Plain | ((call: Recorded) => Plain | Promise<Plain>)

export interface FakeHttp {
  readonly fetch: Fetch
  readonly calls: Recorded[]
  on(match: string | RegExp, answer: Answer): FakeHttp
  /** Calls whose URL contains `part`. */
  to(part: string): Recorded[]
  json(call: Recorded | undefined): Record<string, unknown>
}

function toResponse(a: Exclude<Answer, (call: Recorded) => unknown>): Response {
  if (a instanceof Response) return a
  if (a.bytes) return new Response(a.bytes as unknown as BodyInit, { status: a.status ?? 200 })
  return new Response(JSON.stringify(a.json ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } })
}

export function fakeHttp(): FakeHttp {
  const routes: Array<{ match: string | RegExp; answer: Answer }> = []
  const calls: Recorded[] = []
  const fake: FakeHttp = {
    calls,
    async fetch(input, init) {
      const headers: Record<string, string> = {}
      new Headers(init?.headers).forEach((v, k) => (headers[k] = v))
      const call: Recorded = { url: input, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? init.body : '' }
      calls.push(call)
      // Last registered route wins, so a test can override a default.
      const route = [...routes].reverse().find((r) => (typeof r.match === 'string' ? input.includes(r.match) : r.match.test(input)))
      if (!route) return new Response(JSON.stringify({ error: 'no fake for this url' }), { status: 599 })
      const answer = typeof route.answer === 'function' ? await route.answer(call) : route.answer
      return toResponse(answer)
    },
    on(match, answer) {
      routes.push({ match, answer })
      return fake
    },
    to: (part) => calls.filter((c) => c.url.includes(part)),
    json: (call) => (call?.body ? (JSON.parse(call.body) as Record<string, unknown>) : {}),
  }
  return fake
}

/** Slack's Web API envelope ({ ok: true, ... }), with the scopes header Slack sends on every call. */
export const slackOk = (body: Record<string, unknown> = {}, scopes = 'channels:history,groups:history,channels:read,groups:read,users:read,chat:write,reactions:write') =>
  new Response(JSON.stringify({ ok: true, ...body }), { status: 200, headers: { 'Content-Type': 'application/json', 'x-oauth-scopes': scopes } })
export const slackError = (error: string, extra: Record<string, unknown> = {}) => ({ json: { ok: false, error, ...extra } })
/** OpenRouter's chat completion envelope. */
export const completion = (content: string) => ({ json: { choices: [{ message: { content } }] } })
/** Form fields of a recorded call (Slack's Web API takes form bodies). */
export const form = (call: Recorded | undefined): Record<string, string> => Object.fromEntries(new URLSearchParams(call?.body ?? ''))
