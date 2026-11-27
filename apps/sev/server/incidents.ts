// What a device can do with its incident session: pick a channel, see the one card that needs
// it, post (always as the wearer, only after a confirm on the lens), change status or cadence,
// speak, react, resolve with a postmortem draft and a review slot, and delete everything.
import { once } from '@headsup/server/once'
import { randomToken } from '@headsup/server/pairing'
import { NOTHING_HEARD } from '@headsup/server/openrouter'
import { followNotice } from '../shared/defaults'
import { afterUpdate, elapsed, isCadence, isStatus, nextUpdateAt, snoozeUpdate, STATUS_LABEL, withCadence, withStatus, type LogEntry, type Session, type Status } from '../shared/incident'
import { escapeSlack, normaliseThread, plainText, tsToMs, type StoredMessage } from '../shared/messages'
import { lastOwnTopLevel, pickCards } from '../shared/rules'
import { findReviewSlot, reviewWindow } from '../shared/slots'
import { renderReply, renderUpdate, usableTemplate } from '../shared/template'
import { clock, dayLabel, MINUTE } from '../shared/time'
import type { CardView, ChannelRow, Draft, MemberRow, NowView, PostRequest, PostResult, ResolveRequest, ResolveResult, Settings } from '../shared/types'
import { CREDIT_USED_UP, formatSpoken, VOICE_BUDGET_USED_UP } from './claude/claude'
import type { Mode } from './claude/format'
import { postmortemHtml, writeSummary, type ChannelLine } from './claude/postmortem'
import { Refusal } from './errors'
import { ServiceError } from './fetch'
import { busyTimes, createEvent } from './google/calendar'
import { createDoc } from './google/drive'
import { FOLLOW_TTL_MS } from './records'
import type { Services } from './services'
import { displayName, type SlackApi } from './slack/api'
import type { SlackConnection } from './slack/oauth'

export const BACKFILL = 15
export const MAX_POST_CHARS = 2000
const TS = /^\d{6,12}\.\d{1,8}$/
const CHANNEL = /^[CG][A-Z0-9]{2,20}$/

export interface Ctx {
  readonly services: Services
  readonly deviceId: string
  readonly now: number
  readonly log: (message: string) => void
}

/** The Slack API as the wearer; a refused token is remembered so the phone page asks to connect again. */
async function slackFor(ctx: Ctx): Promise<{ api: SlackApi; connection: SlackConnection }> {
  if (!ctx.services.slack) throw new Refusal(`Slack is not set up: ${ctx.services.slackProblem ?? 'see SETUP.md'}`, 409)
  const found = await ctx.services.slack.api(ctx.deviceId)
  if (!found) throw new Refusal('Connect Slack on the phone page', 409)
  if (found.connection.problem) throw new Refusal(found.connection.problem, 409)
  return found
}

/** Runs a Slack call; a 401 marks the connection so every screen says "connect Slack again". */
async function guarded<T>(ctx: Ctx, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error: unknown) {
    if (error instanceof ServiceError && error.service === 'Slack' && error.status === 401) await ctx.services.slack?.markProblem(ctx.deviceId, error.message)
    throw error
  }
}

async function openSession(ctx: Ctx): Promise<Session> {
  const session = await ctx.services.records.session(ctx.deviceId)
  if (!session) throw new Refusal('No open incident: pick a channel first', 409)
  return session
}

export function toStored(m: { ts: string; user?: string; text?: string; thread_ts?: string; parent_user_id?: string }, expiresAt: number): StoredMessage | null {
  if (!m.user || !TS.test(m.ts)) return null
  return { ts: m.ts, user: m.user, text: (m.text ?? '').slice(0, 500), threadTs: normaliseThread(m.ts, m.thread_ts), parentUser: m.parent_user_id ?? null, expiresAt }
}

/**
 * The workspace admin switch (channel text into the postmortem draft) is the one way colleagues'
 * messages can reach Claude, so the server asks Slack whether the wearer really is a workspace
 * admin or owner before it may go on. Switching it off needs no check.
 */
export async function checkAdminSwitch(ctx: Ctx, change: Record<string, unknown>): Promise<void> {
  if (change.channelTextToClaude !== true) return
  if (!ctx.services.slack || !(await ctx.services.slack.connection(ctx.deviceId))) throw new Refusal('Connect Slack first: only a Slack workspace admin or owner can switch this on', 409)
  const { api, connection } = await slackFor(ctx)
  const me = await guarded(ctx, () => api.userInfo(connection.userId))
  if (!me.is_admin && !me.is_owner && !me.is_primary_owner) throw new Refusal('Only a Slack workspace admin or owner can switch this on', 403)
}

export async function listChannels(ctx: Ctx): Promise<ChannelRow[]> {
  const { api } = await slackFor(ctx)
  const settings = await ctx.services.records.settings(ctx.deviceId)
  const channels = await guarded(ctx, () => api.userChannels())
  return channels
    .filter((c) => !c.is_archived && c.name.startsWith(settings.prefix))
    .map((c) => ({ id: c.id, name: c.name, isPrivate: Boolean(c.is_private), created: (c.created ?? 0) * 1000 }))
    .sort((a, b) => b.created - a.created)
    .slice(0, 20)
}

/** Follow a channel: one backfill of the last 15 messages, then events keep it current. */
export async function startSession(ctx: Ctx, channelId: unknown, notice: unknown): Promise<Session> {
  if (typeof channelId !== 'string' || !CHANNEL.test(channelId)) throw new Refusal('Pick a channel from the list', 400)
  const { api, connection } = await slackFor(ctx)
  const { records } = ctx.services
  const channel = (await guarded(ctx, () => api.userChannels())).find((c) => c.id === channelId)
  if (!channel) throw new Refusal('You are not a member of that channel', 409)
  const previous = await records.session(ctx.deviceId)
  // Picking the channel you already follow keeps the session (and its log for the postmortem).
  if (previous?.channelId === channelId && previous.teamId === connection.teamId) return previous
  if (previous) await endSession(ctx, previous)
  const settings = await records.settings(ctx.deviceId)
  const session: Session = { id: randomToken(8), teamId: connection.teamId, channelId, channelName: channel.name, userId: connection.userId, userName: connection.userName, status: 'investigating', startedAt: ctx.now, cadenceMin: settings.cadence, lastUpdateAt: null, updateSnoozedUntil: null }
  // Follow first, so events that arrive during the backfill are kept too.
  await records.follow(session.teamId, channelId, { deviceId: ctx.deviceId, sessionId: session.id, expiresAt: ctx.now + FOLLOW_TTL_MS })
  const history = await guarded(ctx, () => api.history(channelId, BACKFILL))
  const expiry = records.messageExpiry()
  const stored = history.filter((m) => !m.bot_id && (m.subtype === undefined || m.subtype === 'thread_broadcast')).map((m) => toStored(m, expiry)).filter((m): m is StoredMessage => m !== null)
  await Promise.all(stored.map((m) => records.putMessage(session.teamId, channelId, m)))
  // The backfill holds no thread replies, so a question the wearer already answered in its thread
  // would be a card again. Slack names who replied on the parent: those threads start as skipped.
  const done = history.filter((m) => m.reply_users?.includes(connection.userId))
  await Promise.all(done.map((m) => records.skip(session.id, `msg:${m.ts}`)))
  await records.setSession(ctx.deviceId, session)
  await records.log(session, { at: ctx.now, kind: 'start', text: `Started following #${channel.name}`, status: session.status })
  // With channel text going to Claude the channel is always told; otherwise the wearer chose on the lens.
  if (notice === true || settings.channelTextToClaude) {
    const text = followNotice(connection.userName, settings.channelTextToClaude)
    const posted = await guarded(ctx, () => api.postMessage(channelId, escapeSlack(text)))
    if (posted.ts) await records.putMessage(session.teamId, channelId, { ts: posted.ts, user: connection.userId, text, threadTs: null, parentUser: null, expiresAt: expiry })
  }
  ctx.log(`session started (${stored.length} messages in the backfill)`)
  return session
}

/** A display name for a card's sender: cache first, then one users.info call (1 h cache). */
async function nameOf(ctx: Ctx, api: SlackApi | null, team: string, user: string): Promise<string | null> {
  const cached = await ctx.services.records.cachedName(team, user)
  if (cached || !api) return cached
  try {
    const name = displayName(await api.userInfo(user))
    await ctx.services.records.cacheName(team, user, name)
    return name
  } catch {
    return null
  }
}

export async function nowView(ctx: Ctx): Promise<NowView> {
  const { records } = ctx.services
  const settings = await records.settings(ctx.deviceId)
  const base = { demo: false, template: usableTemplate(settings.template), tz: settings.tz, serverNow: ctx.now } as const
  const session = await records.session(ctx.deviceId)
  if (!session) return { ...base, session: null, card: null, more: 0, nextUpdateAt: null, lastEventAt: null, problem: null }
  const connection = await ctx.services.slack?.connection(ctx.deviceId)
  const problem = !ctx.services.slack ? 'Slack is not set up on the server' : !connection ? 'Slack is not connected' : connection.problem
  const [messages, skipped, followers] = await Promise.all([records.messages(session.teamId, session.channelId), records.skipped(session.id), records.followers(session.teamId, session.channelId)])
  // Keep following while the glasses look: refresh the 24 h follow once an hour.
  const mine = followers.find((f) => f.deviceId === ctx.deviceId)
  if (!mine || mine.expiresAt - ctx.now < FOLLOW_TTL_MS - 60 * MINUTE) await records.follow(session.teamId, session.channelId, { deviceId: ctx.deviceId, sessionId: session.id, expiresAt: ctx.now + FOLLOW_TTL_MS })
  const cards = pickCards({ session, messages, stakeholders: settings.stakeholders, skipped, now: ctx.now })
  const first = cards[0] ?? null
  let card: CardView | null = null
  if (first) {
    const api = connection && !connection.problem ? await ctx.services.slack!.api(ctx.deviceId).then((f) => f?.api ?? null, () => null) : null
    const name = first.user ? await nameOf(ctx, api, session.teamId, first.user) : null
    const role = settings.stakeholders.find((s) => s.userId === first.user)?.role ?? null
    // Mentions of other people read as names, not ids.
    const ids = [...new Set([...(first.text ?? '').matchAll(/<@([UW][A-Z0-9]+)/g)].map((m) => m[1]!))].slice(0, 3)
    const names: Record<string, string> = {}
    for (const id of ids) names[id] = id === session.userId ? session.userName : ((await nameOf(ctx, api, session.teamId, id)) ?? 'someone')
    card = { ...first, text: first.text === null ? null : plainText(first.text, names), name, role }
  }
  const newest = messages.reduce((n, m) => Math.max(n, tsToMs(m.ts)), 0)
  return { ...base, session, card, more: Math.max(0, cards.length - 1), nextUpdateAt: nextUpdateAt(session, lastOwnTopLevel(session, messages)), lastEventAt: newest || null, problem }
}

function checkPost(request: Partial<PostRequest>): PostRequest {
  const text = typeof request.text === 'string' ? request.text.trim() : ''
  if (!text) throw new Refusal('Nothing to post', 400)
  if (text.length > MAX_POST_CHARS) throw new Refusal('That is too long to post', 400)
  if (request.kind !== 'reply' && request.kind !== 'update' && request.kind !== 'notice') throw new Refusal('Unknown post kind', 400)
  if (request.kind === 'reply' && (typeof request.threadTs !== 'string' || !TS.test(request.threadTs))) throw new Refusal('A reply needs its thread', 400)
  if (typeof request.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(request.idempotencyKey)) throw new Refusal('Missing idempotency key', 400)
  if (request.status !== null && request.status !== undefined && !isStatus(request.status)) throw new Refusal('Unknown status', 400)
  return { cardId: typeof request.cardId === 'string' ? request.cardId.slice(0, 40) : '', kind: request.kind, text, threadTs: request.kind === 'reply' ? request.threadTs! : null, status: request.status ?? null, idempotencyKey: request.idempotencyKey }
}

/** The once-key of a confirm card: claimed atomically, so two taps (or two instances) post once. */
export const onceKey = (deviceId: string, idempotencyKey: string) => `sev:once:${deviceId}:${idempotencyKey}`
/** Resolving writes a doc, an event and a Slack message; a second tap waits this long for the first one's result. */
export const RESOLVE_WAIT_MS = 45_000

/** Posts as the wearer. The same idempotency key twice, even at the same moment, posts once and answers the same ts. */
export async function post(ctx: Ctx, raw: Partial<PostRequest>): Promise<PostResult> {
  const request = checkPost(raw)
  const result = await once(ctx.services.store, onceKey(ctx.deviceId, request.idempotencyKey), () => postNow(ctx, request))
  if (result.kind === 'busy') throw new Refusal('Still posting your first tap; look in Slack in a moment', 409)
  return { ...result.value, duplicate: result.kind === 'replay' }
}

async function postNow(ctx: Ctx, request: PostRequest): Promise<PostResult> {
  const { records } = ctx.services
  const session = await openSession(ctx)
  const { api } = await slackFor(ctx)
  const status: Status = request.kind === 'update' && request.status && request.status !== 'resolved' ? request.status : session.status
  const { ts } = await guarded(ctx, () => api.postMessage(session.channelId, escapeSlack(request.text), request.threadTs))
  // Our own message, stored at once: the card it answers goes away before the event arrives.
  await records.putMessage(session.teamId, session.channelId, { ts, user: session.userId, text: request.text.slice(0, 500), threadTs: request.threadTs, parentUser: null, expiresAt: records.messageExpiry() })
  if (request.kind === 'update') {
    const next = afterUpdate(session, ctx.now, status)
    await records.setSession(ctx.deviceId, next)
    if (next.status !== session.status) await records.log(session, { at: ctx.now, kind: 'status', text: `${STATUS_LABEL[session.status]} -> ${STATUS_LABEL[next.status]}`, status: next.status })
  }
  if (request.kind !== 'notice') await records.log(session, { at: ctx.now, kind: request.kind, text: request.text, status })
  ctx.log(`posted a ${request.kind} (${request.text.length} characters)`)
  return { ok: true, ts, at: ctx.now, duplicate: false }
}

export async function react(ctx: Ctx, ts: unknown): Promise<void> {
  if (typeof ts !== 'string' || !TS.test(ts)) throw new Refusal('Which message?', 400)
  const session = await openSession(ctx)
  const { api } = await slackFor(ctx)
  await guarded(ctx, () => api.addReaction(session.channelId, ts, 'eyes'))
  await ctx.services.records.log(session, { at: ctx.now, kind: 'react', text: ':eyes: on a message', status: session.status })
}

export async function setStatus(ctx: Ctx, status: unknown): Promise<Session> {
  if (!isStatus(status) || status === 'resolved') throw new Refusal('Pick Investigating, Identified, Mitigated or Monitoring (Resolve closes the incident)', 400)
  const session = await openSession(ctx)
  const next = withStatus(session, status)
  if (next === session) return session
  await ctx.services.records.setSession(ctx.deviceId, next)
  await ctx.services.records.log(session, { at: ctx.now, kind: 'status', text: `${STATUS_LABEL[session.status]} -> ${STATUS_LABEL[status]}`, status })
  return next
}

export async function setCadence(ctx: Ctx, minutes: unknown): Promise<Session> {
  if (!isCadence(minutes)) throw new Refusal('Cadence is 15, 30 or 60 minutes', 400)
  const session = await openSession(ctx)
  const next = withCadence(session, minutes)
  await ctx.services.records.setSession(ctx.deviceId, next)
  return next
}

export async function skip(ctx: Ctx, cardId: unknown): Promise<Session> {
  const session = await openSession(ctx)
  if (cardId === 'update') {
    const next = snoozeUpdate(session, ctx.now)
    await ctx.services.records.setSession(ctx.deviceId, next)
    return next
  }
  if (typeof cardId !== 'string' || !/^msg:\d+\.\d+$/.test(cardId)) throw new Refusal('Which card?', 400)
  await ctx.services.records.skip(session.id, cardId)
  return session
}

export const TRANSCRIBE_HINT = 'An engineer speaking about a running software incident: status, impact, what is being done, the next update time.'

export async function transcribe(ctx: Ctx, wav: Uint8Array): Promise<{ text: string | null; nothingHeard: boolean }> {
  if (!ctx.services.ai) throw new Refusal('Speech is off: the server has no OPENROUTER_API_KEY', 409)
  const result = await ctx.services.ai.transcribe(wav, TRANSCRIBE_HINT)
  if (result.ok) return { text: result.text, nothingHeard: false }
  if (result.nothingHeard) return { text: null, nothingHeard: true }
  // A used-up credit is a state the wearer should see in words: the tap defaults still post.
  if (result.message === CREDIT_USED_UP) throw new Refusal(`${VOICE_BUDGET_USED_UP} · menu still works`, 409)
  throw new ServiceError('OpenRouter', 502, result.message)
}

/** The spoken words in the team's template (an update) or as a short reply. */
export async function draft(ctx: Ctx, text: unknown, mode: unknown): Promise<Draft> {
  if (typeof text !== 'string' || text.trim() === '') throw new Refusal(NOTHING_HEARD, 400)
  const kind: Mode = mode === 'reply' ? 'reply' : 'update'
  const session = await openSession(ctx)
  const settings = await ctx.services.records.settings(ctx.deviceId)
  const formatted = await formatSpoken(ctx.services.ai, ctx.services.model, text.trim().slice(0, 1000), session.status, kind)
  const u = formatted.update
  // A spoken "resolved" still goes through the resolve card: the draft stays an update in the current status.
  const status: Status = u.status === 'resolved' ? session.status : u.status
  const next = clock(ctx.now + (u.nextUpdateMinutes > 0 ? u.nextUpdateMinutes : session.cadenceMin) * MINUTE, settings.tz)
  const rendered = kind === 'reply' ? renderReply({ action: u.action, impact: u.impact, next }) : renderUpdate(settings.template, { status, impact: u.impact, action: u.action, next })
  return { text: rendered, status, source: formatted.source, problem: formatted.problem }
}

async function channelLines(ctx: Ctx, session: Session, settings: Settings): Promise<ChannelLine[]> {
  if (!settings.channelTextToClaude) return []
  const messages = await ctx.services.records.messages(session.teamId, session.channelId)
  const lines: ChannelLine[] = []
  for (const m of messages.filter((x) => tsToMs(x.ts) >= session.startedAt).sort((a, b) => tsToMs(a.ts) - tsToMs(b.ts)).slice(-80)) {
    lines.push({ at: tsToMs(m.ts), name: m.user === session.userId ? session.userName : ((await ctx.services.records.cachedName(session.teamId, m.user)) ?? 'Teammate'), text: plainText(m.text) })
  }
  return lines
}

/** Resolve: the postmortem draft in Drive, a review slot on your calendar, one message in the channel, then the session's data is deleted. */
export async function resolve(ctx: Ctx, request: Partial<ResolveRequest>): Promise<ResolveResult> {
  const key = typeof request.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(request.idempotencyKey) ? request.idempotencyKey : null
  if (!key) throw new Refusal('Missing idempotency key', 400)
  const result = await once(ctx.services.store, onceKey(ctx.deviceId, key), () => resolveNow(ctx, request), { waitMs: RESOLVE_WAIT_MS })
  if (result.kind === 'busy') throw new Refusal('Still resolving your first tap', 409)
  return result.value
}

async function resolveNow(ctx: Ctx, request: Partial<ResolveRequest>): Promise<ResolveResult> {
  const { records, google, fetch } = ctx.services
  const session = await openSession(ctx)
  const { api } = await slackFor(ctx)
  const settings = await records.settings(ctx.deviceId)
  const tz = settings.tz
  const duration = elapsed(session.startedAt, ctx.now)
  await records.log(session, { at: ctx.now, kind: 'resolve', text: `Resolved after ${duration}`, status: 'resolved' })
  const problems: string[] = []
  let docUrl: string | null = null
  let docTitle: string | null = null
  let review: ResolveResult['review'] = null
  const token = request.createDoc || request.createReview ? await google?.accessToken(ctx.deviceId).catch((e: unknown) => (problems.push(e instanceof Error ? e.message : 'Google failed'), null)) : null
  if ((request.createDoc || request.createReview) && !token && problems.length === 0) problems.push(google ? 'Google is not connected' : 'Google is not set up on the server')
  if (token && request.createDoc) {
    try {
      const log = await records.logEntries(session.id)
      const input = { session, log, endedAt: ctx.now, tz, channel: await channelLines(ctx, session, settings) }
      const summary = await writeSummary(ctx.services.ai, ctx.services.model, input)
      if (!summary) problems.push('Claude wrote no summary; the doc has the timeline')
      const doc = await createDoc(fetch, token, `Postmortem draft: #${session.channelName} (${dayLabel(session.startedAt, tz)})`, postmortemHtml(input, summary))
      docUrl = doc.url
      docTitle = doc.url ? doc.name : null
    } catch (error: unknown) {
      problems.push(error instanceof ServiceError ? error.message : 'The postmortem draft failed')
    }
  }
  if (token && request.createReview) {
    try {
      const query = { now: ctx.now, busy: [] as const, tz, startHour: settings.workStart, endHour: settings.workEnd }
      const window = reviewWindow(query)
      const busy = window ? await busyTimes(fetch, token, window.start, window.end, tz) : []
      const slot = findReviewSlot({ ...query, busy })
      if (!slot) problems.push('No free 30 minutes in the next three working days')
      else {
        const event = await createEvent(fetch, token, { summary: `Postmortem review: #${session.channelName}`, description: `Review of the incident in #${session.channelName} (${duration}).${docUrl ? `\nDraft: ${docUrl}` : ''}\nMade by Sev; invite the team yourself.`, start: slot.start, end: slot.end, tz })
        // The start Calendar stored is what the lens and Slack show; the slot asked for only if Calendar named none.
        review = { start: event.start ?? slot.start, link: event.link }
      }
    } catch (error: unknown) {
      problems.push(error instanceof ServiceError ? error.message : 'The review slot failed')
    }
  }
  const parts = [`*Resolved* after ${duration}.`, docUrl ? docLink(docUrl, docTitle) : '', review ? `Review: ${dayLabel(review.start, tz)} ${clock(review.start, tz)} (on ${escapeSlack(session.userName)}'s calendar; invites to follow).` : '']
  let posted = false
  let postedTs: string | null = null
  try {
    const answer = await guarded(ctx, () => api.postMessage(session.channelId, parts.filter(Boolean).join(' ')))
    posted = true
    postedTs = TS.test(answer.ts) ? answer.ts : null
  } catch (error: unknown) {
    problems.push(error instanceof ServiceError ? `Not posted: ${error.message}` : 'Not posted in Slack')
  }
  const result: ResolveResult = { ok: true, duration, docUrl, docTitle, review, posted, postedTs, problems }
  await endSession(ctx, session)
  ctx.log(`resolved after ${duration}: doc ${docUrl ? 'made' : 'none'}, review ${review ? 'made' : 'none'}, ${problems.length} problem(s)`)
  return result
}

/** The Doc in the Resolved message, named by the title Drive stored, so Slack and the lens show the same words. */
export function docLink(url: string, title: string | null): string {
  return title ? `Doc: <${url}|${escapeSlack(title).replace(/\|/g, '/')}>.` : `Postmortem draft: <${url}|Google Doc>.`
}

/** Deletes the session, its log and skips, and the channel's messages when no other device follows it. */
export async function endSession(ctx: Ctx, session: Session): Promise<void> {
  const { records } = ctx.services
  await records.deleteSessionData(ctx.deviceId, session)
  const others = await records.followers(session.teamId, session.channelId)
  if (others.length === 0) await records.deleteMessages(session.teamId, session.channelId)
}

export async function endCurrent(ctx: Ctx): Promise<void> {
  const session = await ctx.services.records.session(ctx.deviceId)
  if (session) await endSession(ctx, session)
}

/** Members of a channel with names, to pick stakeholders on the phone page (bots left out). */
export async function members(ctx: Ctx, channelId: unknown): Promise<MemberRow[]> {
  if (typeof channelId !== 'string' || !CHANNEL.test(channelId)) throw new Refusal('Pick a channel', 400)
  const { api, connection } = await slackFor(ctx)
  const ids = (await guarded(ctx, () => api.members(channelId, 100))).filter((id) => id !== connection.userId).slice(0, 40)
  const rows: MemberRow[] = []
  for (const id of ids) {
    try {
      const user = await api.userInfo(id)
      if (user.is_bot || user.deleted) continue
      const name = displayName(user)
      await ctx.services.records.cacheName(connection.teamId, id, name)
      rows.push({ userId: id, name })
    } catch {
      // A user Slack will not describe is left out.
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** "Delete my data": tokens (revoked where the service allows), session, settings, idempotency keys. */
export async function deleteData(ctx: Ctx): Promise<void> {
  const { records } = ctx.services
  await endCurrent(ctx)
  await ctx.services.slack?.disconnect(ctx.deviceId).catch(() => undefined)
  await ctx.services.google?.disconnect(ctx.deviceId).catch(() => undefined)
  await records.deleteByPrefix(`sev:settings:${ctx.deviceId}`)
  await records.deleteByPrefix(`sev:once:${ctx.deviceId}:`)
  ctx.log('a device deleted its data')
}

export type { LogEntry }
