// The one HTTP shape the integrations use, so tests can fake every outside call. Adapted from
// apps/work/server/fetch.ts (Cue): the same timeout helper and safe error, with Sev's services.
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export const realFetch: Fetch = (input, init) => fetch(input, init)

/** Aborts a call that takes too long. Node's own timers are fine on the server. */
export async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await run(controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

export type ServiceName = 'Slack' | 'Google' | 'Calendar' | 'Drive' | 'Claude' | 'OpenRouter'

/** A failed outside call, in words that are safe to show and log (never a token or URL). */
export class ServiceError extends Error {
  constructor(
    readonly service: ServiceName,
    readonly status: number,
    message: string,
    /** Slack's error code ("ratelimited", "not_in_channel"), when there is one. */
    readonly code: string | null = null,
    /** Seconds Slack asked us to wait (Retry-After). */
    readonly retryAfter: number | null = null,
  ) {
    super(message)
  }
}

export const isAbort = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'AbortError'
