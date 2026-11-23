// A write that must happen at most once per key, across every server instance: a Telegram reply
// for one tap, an action item added once. The key is claimed with an atomic insert (`add`); the
// instance that wins runs the write and stores its result under the key, and any other request
// for the same key waits for that result and gets it back instead of writing again. A run that
// failed, or one whose instance died (a claim older than `staleMs`), is taken over with a
// compare-and-swap, so exactly one retry runs. Records are swept after `keepMs`.
import { randomToken } from './pairing'
import type { Store } from './store'

export interface OnceRecord<T = unknown> {
  readonly state: 'running' | 'done' | 'failed'
  readonly at: number
  /** Which claim this is, so a takeover only replaces the record it saw. */
  readonly by: string
  readonly value?: T
}

export type OnceResult<T> =
  /** This call ran the write. */
  | { readonly kind: 'ran'; readonly value: T }
  /** Another call for the same key already did; this is its result. */
  | { readonly kind: 'replay'; readonly value: T }
  /** Another call is still running it after `waitMs`. */
  | { readonly kind: 'busy' }

export interface OnceOptions {
  readonly now?: () => number
  /** How long a second request waits for the first one's result. */
  readonly waitMs?: number
  /** A claim older than this belongs to an instance that died; longer than any write can take. */
  readonly staleMs?: number
  readonly pause?: (ms: number) => Promise<void>
}

export const ONCE_WAIT_MS = 12_000
export const ONCE_STALE_MS = 5 * 60_000
export const ONCE_KEEP_MS = 24 * 3_600_000
const POLL_MS = 300

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function once<T>(store: Store, key: string, run: () => Promise<T>, options: OnceOptions = {}): Promise<OnceResult<T>> {
  const now = options.now ?? Date.now
  const pause = options.pause ?? sleep
  const staleMs = options.staleMs ?? ONCE_STALE_MS
  const me = randomToken(8)
  const claim = (): OnceRecord<T> => ({ state: 'running', at: now(), by: me })

  async function execute(): Promise<OnceResult<T>> {
    let value: T
    try {
      value = await run()
    } catch (error: unknown) {
      // Only our own claim is marked failed; a retry may then take it over.
      await store.update<OnceRecord<T>>(key, (cur) => (cur?.by === me && cur.state === 'running' ? { ...cur, state: 'failed', at: now() } : null)).catch(() => null)
      throw error
    }
    await store.set(key, { state: 'done', at: now(), by: me, value } satisfies OnceRecord<T>)
    return { kind: 'ran', value }
  }

  if (await store.add(key, claim())) return execute()
  const deadline = now() + (options.waitMs ?? ONCE_WAIT_MS)
  for (;;) {
    const seen = await store.get<OnceRecord<T>>(key)
    if (seen?.state === 'done') return { kind: 'replay', value: seen.value as T }
    const free = !seen || seen.state === 'failed' || now() - seen.at > staleMs
    if (free) {
      const mine = seen
        ? await store.update<OnceRecord<T>>(key, (cur) => (cur && cur.by === seen.by && cur.state === seen.state ? claim() : null))
        : (await store.add(key, claim())) ? { by: me } : null
      if (mine?.by === me) return execute()
      // Someone else took it over first: wait for theirs like any other.
    }
    if (now() >= deadline) return { kind: 'busy' }
    await pause(POLL_MS)
  }
}

/** Deletes once-records under `prefix` older than `keepMs`. Housekeeping: never throws. */
export async function sweepOnce(store: Store, prefix: string, now: number, keepMs = ONCE_KEEP_MS): Promise<number> {
  try {
    let deleted = 0
    for (const row of await store.list<OnceRecord>(prefix)) {
      if (now - (row.value?.at ?? 0) < keepMs) continue
      await store.delete(row.key)
      deleted += 1
    }
    return deleted
  } catch {
    return 0
  }
}
