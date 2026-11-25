// The live Slack loop as plain functions, so npm run smoke:live and npm run measure:slack share
// one wearer device and tests can run the whole loop against the in-memory server. Everything
// here talks to a deployed Sev server as the glasses do (device secret, access code) and to
// Slack as a second account (its own user token). Without that token a person writes the mention
// by hand (manual mode) and the wearer's own token reads the thread back. Never prints a token or
// a secret.
import type { Fetch } from '../server/fetch'
import { createSlackApi, type SlackApi } from '../server/slack/api'
import type { NowView, PairCode, Session, StatusView } from '../shared/types'
import type { Line } from './smoke-lib'

/** The channel no check ever writes to: the one the film and the README show. */
export const FILMED_CHANNEL = 'inc-price-feed'
/** Where smoke:live and smoke:slack-post write their test messages. */
export const TEST_CHANNEL = 'sev-test'

export interface DeviceClient {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
}

/** The deployed server as one device, like the glasses: bearer secret, JSON, the server's error in words. */
export function deviceClient(base: string, secret: string, fetcher: Fetch): DeviceClient {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetcher(`${base}${path}`, { method, headers: { Authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const json = (await response.json().catch(() => ({}))) as { error?: string }
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${json.error ?? 'no message'}`)
    return json as T
  }
  return { get: (path) => call('GET', path), post: (path, body = {}) => call('POST', path, body) }
}

export interface WearerDeps {
  readonly base: string
  readonly accessCode: string
  readonly fetch: Fetch
  readonly sleep: (ms: number) => Promise<void>
  readonly now: () => number
  readonly say: (line: string) => void
  /** The saved device secret (.data/measure-device.json), so the wearer connects Slack once for every check. */
  readonly device: { load(): string | null; save(secret: string): void }
  /** How long to wait for the Connect Slack sign-in in a browser. */
  readonly connectWaitMs?: number
  readonly statusPollMs?: number
}

/**
 * The wearer's device on the deployed server: registered once, admitted with the access code, and
 * connected to Slack. The first time it prints the Connect Slack link and waits for the sign-in.
 */
export async function connectWearer(d: WearerDeps): Promise<{ api: DeviceClient; status: StatusView }> {
  let secret = d.device.load()
  if (!secret) {
    const response = await d.fetch(`${d.base}/api/devices`, { method: 'POST' })
    const registered = (await response.json().catch(() => ({}))) as { secret?: string; error?: string }
    if (!response.ok || !registered.secret) throw new Error(`the server did not register a device (${response.status}: ${registered.error ?? 'no message'})`)
    secret = registered.secret
    d.device.save(secret)
  }
  const api = deviceClient(d.base, secret, d.fetch)
  await api.post('/api/me/access', { code: d.accessCode })
  let status = await api.get<StatusView>('/api/me/status')
  if (status.slack.state === 'off') throw new Error('the server has no Slack app keys (health says slack off)')
  if (status.slack.state !== 'ready') {
    const code = await api.post<PairCode>('/api/me/code')
    if (!code.slackUrl) throw new Error('the server has no PUBLIC_URL, so it cannot make a Connect Slack link')
    d.say(`Connect Slack as the wearer: open ${code.slackUrl} in a browser and Allow (code ${code.code}, 10 minutes). Waiting...`)
    const until = d.now() + (d.connectWaitMs ?? 10 * 60_000)
    while (status.slack.state !== 'ready') {
      if (d.now() > until) throw new Error('Slack was not connected for the wearer in time: run the command again for a fresh link')
      await d.sleep(d.statusPollMs ?? 3000)
      status = await api.get<StatusView>('/api/me/status')
    }
  }
  return { api, status }
}

export interface LiveDeps extends WearerDeps {
  /** MEASURE_SENDER_TOKEN: the second Slack account's user token for the Sev app. Without it: manual mode. */
  readonly senderToken?: string
  /** SLACK_USER_TOKEN: the wearer's own token; in manual mode it finds the channel and reads the thread back. */
  readonly wearerToken?: string
  /** Manual mode: how long to wait for the person to write the mention. */
  readonly manualWaitMs?: number
  /** SLACK_TEST_CHANNEL, name or id; default sev-test. Never the filmed channel. */
  readonly channel?: string
  readonly cardTimeoutMs?: number
  readonly pollMs?: number
}

const ok = (text: string): Line => ({ level: 'ok', text })
const fix = (text: string): Line => ({ level: 'FIX', text })
const words = (error: unknown) => (error instanceof Error ? error.message : String(error))

interface Ready {
  /** The second account's API, or null in manual mode. */
  readonly sender: SlackApi | null
  /** Finds the channel and reads the thread back: the second account, or the wearer in manual mode. */
  readonly reader: SlackApi
  readonly channel: { id: string; name: string }
  readonly api: DeviceClient
  readonly session: Session
}

/** The second account (or the wearer's token in manual mode), the test channel and the wearer, each named in a line; null as soon as one is wrong. */
async function prepare(d: LiveDeps, lines: Line[]): Promise<Ready | null> {
  const token = d.senderToken ?? d.wearerToken
  if (!token) {
    lines.push(fix('neither MEASURE_SENDER_TOKEN (the second account) nor SLACK_USER_TOKEN (yours) is in apps/sev/.env'))
    return null
  }
  const reader = createSlackApi(token, d.fetch)
  const sender = d.senderToken ? reader : null
  const name = sender ? "the second account's token (MEASURE_SENDER_TOKEN)" : 'your token (SLACK_USER_TOKEN)'
  let me: Awaited<ReturnType<SlackApi['authTest']>>
  try {
    me = await reader.authTest()
  } catch (error: unknown) {
    lines.push(fix(`${name}: ${words(error)}`))
    return null
  }
  lines.push(sender ? ok(`second account: ${me.user} in ${me.team}`) : { level: 'note', text: `no MEASURE_SENDER_TOKEN: manual mode, a person writes the mention; ${me.user}'s own token reads the thread back` })
  const wanted = (d.channel?.trim() || TEST_CHANNEL).replace(/^#/, '')
  const channel = (await reader.userChannels()).find((c) => c.id === wanted || c.name === wanted)
  if (!channel) {
    lines.push(fix(`${sender ? 'the second account is' : 'you are'} not in #${wanted}: create the channel, and have both accounts join it`))
    return null
  }
  if (channel.name === FILMED_CHANNEL) {
    lines.push(fix(`smoke:live never writes in #${FILMED_CHANNEL} (the filmed channel): set SLACK_TEST_CHANNEL=${TEST_CHANNEL}`))
    return null
  }
  let wearer: Awaited<ReturnType<typeof connectWearer>>
  try {
    wearer = await connectWearer(d)
  } catch (error: unknown) {
    lines.push(fix(`the wearer: ${words(error)}`))
    return null
  }
  const { slack } = wearer.status
  if (slack.team !== me.team) {
    lines.push(fix(`the wearer is in ${slack.team ?? 'no workspace'}, ${sender ? 'the second account' : 'SLACK_USER_TOKEN'} in ${me.team}: both must be in one workspace`))
    return null
  }
  let session: Session
  try {
    session = (await wearer.api.post<{ session: Session }>('/api/me/session', { channelId: channel.id, notice: false })).session
  } catch (error: unknown) {
    lines.push(fix(`following #${channel.name}: ${words(error)} (the wearer must be a member of #${channel.name})`))
    return null
  }
  if (sender && session.userId === me.userId) {
    lines.push(fix('MEASURE_SENDER_TOKEN is the wearer\'s own token: it must belong to a second Slack account'))
    await wearer.api.post('/api/me/end').catch(() => undefined)
    return null
  }
  lines.push(ok(`wearer: ${slack.user} follows #${channel.name} (no notice posted)`))
  return { sender, reader, channel: { id: channel.id, name: channel.name }, api: wearer.api, session }
}

export type CardWait = { readonly card: NonNullable<NowView['card']> } | { readonly problem: string } | { readonly timeout: true }

/**
 * Polls GET /api/me/now until the card with this id is the one the lens would show. Another card
 * in front of it (a leftover test message in the test channel, from an earlier run) is skipped as
 * the wearer would, and reported through `skipped`.
 */
export async function waitForCard(api: DeviceClient, want: string | ((card: NonNullable<NowView['card']>) => boolean), o: { until: number; now: () => number; sleep: (ms: number) => Promise<void>; pollMs?: number; skipped?: (card: NonNullable<NowView['card']>) => void }): Promise<CardWait> {
  const match = typeof want === 'string' ? (card: NonNullable<NowView['card']>) => card.id === want : want
  const tried = new Set<string>()
  while (o.now() <= o.until) {
    const view = await api.get<NowView>('/api/me/now')
    if (view.problem) return { problem: view.problem }
    if (view.card && match(view.card)) return { card: view.card }
    if (view.card && !tried.has(view.card.id)) {
      tried.add(view.card.id)
      await api.post('/api/me/skip', { cardId: view.card.id })
      o.skipped?.(view.card)
      continue
    }
    await o.sleep(o.pollMs ?? 250)
  }
  return { timeout: true }
}

const leftover = (channel: string) => (c: NonNullable<NowView['card']>): Line => ({ level: 'note', text: `skipped an older card in #${channel} (${c.id === 'update' ? 'the update timer' : 'a leftover test message'}) so the new mention could show` })

/** Manual mode: a person writes the mention; any new card from someone else after the session started counts. */
async function typedToCard(d: LiveDeps, r: Ready, lines: Line[]): Promise<{ card: NonNullable<NowView['card']>; mentionTs: string } | null> {
  const waitMs = d.manualWaitMs ?? 180_000
  d.say(`Now ask the second account to write in #${r.channel.name}: "@${r.session.userName} Sev live check: ETA?" (waiting up to ${Math.round(waitMs / 60_000)} minutes)`)
  const fresh = (c: NonNullable<NowView['card']>) => c.id !== 'update' && c.ts !== null && c.user !== r.session.userId && c.at >= r.session.startedAt - 5_000
  const got = await waitForCard(r.api, fresh, { until: d.now() + waitMs, now: d.now, sleep: d.sleep, pollMs: d.pollMs ?? 1000, skipped: (c) => lines.push(leftover(r.channel.name)(c)) })
  if ('card' in got) {
    lines.push(ok(`a message from ${got.card.name ?? 'the second account'} became a card on the server (manual mode: no send time, so no latency)`))
    return { card: got.card, mentionTs: got.card.ts! }
  }
  lines.push(fix('problem' in got ? `the server says: ${got.problem}` : `no card from the second account within ${Math.round(waitMs / 60_000)} minutes: Event Subscriptions must say Verified, and both accounts must be in #${r.channel.name}`))
  return null
}

/** One mention from the second account until the server shows its card; the card or null. */
async function mentionToCard(d: LiveDeps, r: Ready, lines: Line[]): Promise<{ card: NonNullable<NowView['card']>; mentionTs: string } | null> {
  if (!r.sender) return typedToCard(d, r, lines)
  const sentAt = d.now()
  const mention = await r.sender.postMessage(r.channel.id, `<@${r.session.userId}> Sev live check: ETA? (a test message, safe to delete)`)
  const cardId = `msg:${mention.ts}`
  const until = sentAt + (d.cardTimeoutMs ?? 30_000)
  const got = await waitForCard(r.api, cardId, { until, now: d.now, sleep: d.sleep, pollMs: d.pollMs, skipped: (c) => lines.push(leftover(r.channel.name)(c)) })
  if ('card' in got) {
    lines.push(ok(`the mention became a card on the server in ${d.now() - sentAt} ms (the lens polls every 3-5 s on top)`))
    return { card: got.card, mentionTs: mention.ts }
  }
  if ('problem' in got) {
    lines.push(fix(`the server says: ${got.problem}`))
    return null
  }
  lines.push(fix(`no card ${Math.round((d.cardTimeoutMs ?? 30_000) / 1000)} s after the mention: Event Subscriptions must say Verified (paste slack-manifest.yml again), and the Vercel log must show "slack event stored"`))
  return null
}

/** Post twice at once with one idempotency key, as a double tap would, then read the thread back. */
async function doubleTapPost(d: LiveDeps, r: Ready, card: NonNullable<NowView['card']>, mentionTs: string, lines: Line[]): Promise<void> {
  const text = 'Sev live check: on it, back in 10 min. (a test message, safe to delete)'
  const body = { cardId: card.id, kind: 'reply', text, threadTs: card.threadTs ?? mentionTs, status: null, idempotencyKey: `live-${d.now().toString(36)}` }
  const tapped = d.now()
  try {
    await Promise.all([r.api.post('/api/me/post', body), r.api.post('/api/me/post', body)])
  } catch (error: unknown) {
    lines.push(fix(`the Post tap: ${words(error)}`))
    return
  }
  const tapMs = d.now() - tapped
  const thread = await r.reader.call<{ ok: boolean; messages?: Array<{ user?: string; text?: string }> }>('conversations.replies', { channel: r.channel.id, ts: card.threadTs ?? mentionTs, limit: 50 })
  const replies = (thread.messages ?? []).filter((m) => m.user === r.session.userId && m.text === text).length
  if (replies === 1) lines.push(ok(`a double tap posted once, in the thread, as ${r.session.userName} (${tapMs} ms from the tap)`))
  else if (replies === 0) lines.push(fix('the reply is not in the thread: look in the Vercel log for "posted a reply"'))
  else lines.push(fix(`a double tap posted ${replies} times: the idempotency key did not hold`))
}

/**
 * The whole loop, once, in the test channel: the second account mentions the wearer (by its token,
 * or typed by a person in manual mode), the card is on the server, a double Post tap replies once
 * in the thread. Ends the session either way.
 */
export async function liveLoop(d: LiveDeps): Promise<Line[]> {
  const lines: Line[] = []
  const ready = await prepare(d, lines)
  if (!ready) return lines
  try {
    const got = await mentionToCard(d, ready, lines)
    if (got) await doubleTapPost(d, ready, got.card, got.mentionTs, lines)
  } catch (error: unknown) {
    lines.push(fix(words(error)))
  } finally {
    await ready.api.post('/api/me/end').catch(() => undefined)
  }
  return lines
}
