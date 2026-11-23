// Pure helpers for npm run measure:slack (tested in test/measure.test.ts).

export interface Run {
  readonly run: number
  /** From sending the mention until the server's /api/me/now shows its card (polled every 250 ms). */
  readonly sendToServerMs: number | null
  /** The same, polled at the lens's own rhythm (3 s with a card open, 5 s otherwise): what the wearer waits. */
  readonly sendToLensMs: number | null
  /** From the Post tap (POST /api/me/post) until Slack accepted the reply. */
  readonly tapToSlackMs: number | null
  /** Replies in the thread after a double tap with one idempotency key: 1 is right. */
  readonly repliesInThread: number
}

export interface Spread {
  readonly p50: number | null
  readonly p95: number | null
}

export interface Summary {
  readonly runs: number
  readonly missed: number
  readonly sendToServer: Spread
  readonly sendToLens: Spread
  readonly tapToSlack: Spread
  readonly doubleTapPostedOnce: number
}

/** Nearest-rank percentile of the values, or null when there are none. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!
}

const spread = (values: ReadonlyArray<number | null>): Spread => {
  const got = values.filter((v): v is number => v !== null)
  return { p50: percentile(got, 50), p95: percentile(got, 95) }
}

export function summarize(runs: readonly Run[]): Summary {
  return {
    runs: runs.length,
    missed: runs.filter((r) => r.sendToServerMs === null).length,
    sendToServer: spread(runs.map((r) => r.sendToServerMs)),
    sendToLens: spread(runs.map((r) => r.sendToLensMs)),
    tapToSlack: spread(runs.map((r) => r.tapToSlackMs)),
    doubleTapPostedOnce: runs.filter((r) => r.repliesInThread === 1).length,
  }
}

/** The lens polls every 3 s while a card is open and every 5 s otherwise: the same constants. */
export { POLL_CALM_MS as LENS_POLL_CALM_MS, POLL_CARD_MS as LENS_POLL_CARD_MS } from '../src/app/controller'
