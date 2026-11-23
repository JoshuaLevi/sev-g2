// Slack request signatures (https://docs.slack.dev/authentication/verifying-requests-from-slack):
// the base string v0:{X-Slack-Request-Timestamp}:{raw body}, HMAC-SHA256 with the signing
// secret, compared in constant time with X-Slack-Signature ("v0=<hex>"). Requests older than
// five minutes are refused, so a captured request cannot be replayed. Always the raw body,
// before any parsing.
import { createHmac, timingSafeEqual } from 'node:crypto'

export const MAX_SKEW_SECONDS = 5 * 60

export function slackSignature(secret: string, timestamp: string, rawBody: string): string {
  return `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`, 'utf8').digest('hex')}`
}

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly reason: 'missing headers' | 'stale timestamp' | 'bad signature' }

export interface SignedRequest {
  readonly secret: string
  readonly timestamp: string | undefined
  readonly signature: string | undefined
  readonly rawBody: string
  /** Now, in ms. */
  readonly now: number
}

export function verifySlackRequest(r: SignedRequest): Verdict {
  if (!r.timestamp || !r.signature || !/^\d{1,12}$/.test(r.timestamp)) return { ok: false, reason: 'missing headers' }
  if (Math.abs(Math.floor(r.now / 1000) - Number(r.timestamp)) > MAX_SKEW_SECONDS) return { ok: false, reason: 'stale timestamp' }
  const expected = Buffer.from(slackSignature(r.secret, r.timestamp, r.rawBody), 'utf8')
  const given = Buffer.from(r.signature, 'utf8')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'bad signature' }
  return { ok: true }
}
