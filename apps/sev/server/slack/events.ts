// POST /api/slack/events: the Events API request URL (https://docs.slack.dev/apis/events-api/).
// Slack wants a 2xx within three seconds, retries up to three times, and switches delivery off
// when most answers fail. So the handler does the least possible before it answers: check the
// signature on the raw body, keep only messages from channels a session follows, one store
// write keyed by team, channel and ts (a retry writes the same key again: idempotent), then 200.
// Names are looked up later, when the glasses ask; nothing here calls Slack back.
// Events from channels nobody follows are dropped in memory and never stored.
import type { Records } from '../records'
import { clipText, normaliseThread, type StoredMessage } from '../../shared/messages'
import { verifySlackRequest } from './verify'

/** Leave room under Slack's 3 s: a store write slower than this answers 503 and Slack retries. */
export const STORE_BUDGET_MS = 2000

/** Message subtypes that are someone's words; joins, topic changes and bot posts are not. */
const WORDS_SUBTYPES = new Set([undefined, 'thread_broadcast', 'file_share', 'me_message'])

export interface SlackMessageEvent {
  readonly type: 'message'
  readonly subtype?: string
  readonly channel?: string
  readonly channel_type?: string
  readonly user?: string
  readonly bot_id?: string
  readonly text?: string
  readonly ts?: string
  readonly thread_ts?: string
  readonly parent_user_id?: string
  readonly hidden?: boolean
  readonly deleted_ts?: string
  readonly message?: { readonly user?: string; readonly bot_id?: string; readonly text?: string; readonly ts?: string; readonly thread_ts?: string; readonly parent_user_id?: string; readonly subtype?: string }
}

export interface SlackEnvelope {
  readonly type?: string
  readonly challenge?: string
  readonly team_id?: string
  readonly event_id?: string
  readonly event?: SlackMessageEvent | { readonly type?: string }
}

export interface EventDeps {
  readonly signingSecret: string | null
  readonly records: Records
  readonly now: () => number
  readonly log: (message: string) => void
}

export interface EventRequest {
  readonly rawBody: string
  readonly timestamp: string | undefined
  readonly signature: string | undefined
  readonly retryNum: string | undefined
}

export interface EventAnswer {
  readonly status: 200 | 400 | 401 | 503
  readonly body: Record<string, unknown>
  /** x-slack-no-retry: 1 stops Slack from sending a refused request again. */
  readonly noRetry: boolean
}

const ok = (body: Record<string, unknown> = { ok: true }): EventAnswer => ({ status: 200, body, noRetry: false })

/** What one message event asks of the store: write, delete, or nothing. */
export type Change = { readonly kind: 'put'; readonly message: Omit<StoredMessage, 'expiresAt'> } | { readonly kind: 'delete'; readonly ts: string } | { readonly kind: 'none'; readonly why: string }

export function changeOf(event: SlackMessageEvent): Change {
  if (event.subtype === 'message_deleted') return event.deleted_ts ? { kind: 'delete', ts: event.deleted_ts } : { kind: 'none', why: 'no deleted_ts' }
  if (event.subtype === 'message_changed') {
    const m = event.message
    if (!m?.ts || !m.user || m.bot_id || !WORDS_SUBTYPES.has(m.subtype)) return { kind: 'none', why: 'edit without words' }
    return { kind: 'put', message: { ts: m.ts, user: m.user, text: clipText(m.text ?? ''), threadTs: normaliseThread(m.ts, m.thread_ts), parentUser: m.parent_user_id ?? null } }
  }
  if (!WORDS_SUBTYPES.has(event.subtype)) return { kind: 'none', why: `subtype ${event.subtype}` }
  if (!event.ts || !event.user || event.bot_id) return { kind: 'none', why: 'not from a person' }
  return { kind: 'put', message: { ts: event.ts, user: event.user, text: clipText(event.text ?? ''), threadTs: normaliseThread(event.ts, event.thread_ts), parentUser: event.parent_user_id ?? null } }
}

async function withinBudget<T>(work: Promise<T>, ms: number): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((done) => {
    timer = setTimeout(() => done('late'), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

export async function handleSlackEvent(deps: EventDeps, request: EventRequest): Promise<EventAnswer> {
  const started = deps.now()
  if (!deps.signingSecret) return { status: 503, body: { ok: false, error: 'slack is not set up' }, noRetry: false }
  const verdict = verifySlackRequest({ secret: deps.signingSecret, timestamp: request.timestamp, signature: request.signature, rawBody: request.rawBody, now: started })
  if (!verdict.ok) {
    deps.log(`slack event refused: ${verdict.reason}`)
    return { status: 401, body: { ok: false, error: 'invalid signature' }, noRetry: true }
  }
  let envelope: SlackEnvelope
  try {
    envelope = JSON.parse(request.rawBody) as SlackEnvelope
  } catch {
    return { status: 400, body: { ok: false, error: 'not json' }, noRetry: true }
  }
  if (envelope.type === 'url_verification') return ok({ challenge: envelope.challenge ?? '' })
  if (envelope.type !== 'event_callback' || envelope.event?.type !== 'message') {
    if (envelope.type === 'app_rate_limited') deps.log('slack says this app was rate limited for a minute')
    return ok()
  }
  const event = envelope.event as SlackMessageEvent
  const team = envelope.team_id
  const channel = event.channel
  if (!team || !channel) return ok()
  const change = changeOf(event)
  if (change.kind === 'none') return ok()

  const work = (async () => {
    const followers = await deps.records.followers(team, channel)
    if (followers.length === 0) return 'dropped' as const
    if (change.kind === 'delete') await deps.records.deleteMessage(team, channel, change.ts)
    else await deps.records.putMessage(team, channel, { ...change.message, expiresAt: deps.records.messageExpiry() })
    return change.kind
  })()
  const result = await withinBudget(work, STORE_BUDGET_MS).catch(() => 'failed' as const)
  const ms = deps.now() - started
  const retry = request.retryNum ? ` (retry ${request.retryNum})` : ''
  if (result === 'late' || result === 'failed') {
    // Not stored: let Slack send it again (the next try writes the same key).
    deps.log(`slack event ${result === 'late' ? 'store too slow' : 'store failed'} after ${ms} ms${retry}`)
    return { status: 503, body: { ok: false, error: 'try again' }, noRetry: false }
  }
  deps.log(`slack event ${result === 'dropped' ? 'dropped (channel not followed)' : result === 'put' ? 'stored' : 'deleted'} in ${ms} ms${retry}`)
  return ok()
}
