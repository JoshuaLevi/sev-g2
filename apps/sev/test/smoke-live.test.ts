// npm run smoke:live, run against the real Sev server in memory: Slack is faked, but every call
// to the server goes through its own routes (device, access code, Connect Slack, the signed
// Events API webhook, the card, the idempotent post). So a pass here means the command passes
// against a server that is set up right, and each FIX line names what is wrong.
import { describe, expect, it } from 'vitest'
import type { Fetch } from '../server/fetch'
import { deviceClient, liveLoop, type LiveDeps } from '../scripts/live-lib'
import type { StatusView } from '../shared/types'
import { fakeHttp, slackOk } from './fake-http'
import { FULL_ENV, setup, slackTs } from './harness'
import { CHANNEL, MAYA, message, TEAM, USER_TOKEN, WEARER } from './slack-fixtures'

const BASE = FULL_ENV.PUBLIC_URL
const ACCESS_CODE = 'sev-live-access-code-0123'
const SENDER_TOKEN = 'xoxp-test-second-account-0002'
const TEST_ID = 'C0SEVTEST1'

interface Options {
  /** Slack never delivers the event (Event Subscriptions not verified). */
  readonly noEvents?: boolean
  /** The server posts every tap (the idempotency key does not hold). */
  readonly postTwice?: boolean
  /** The sender's token is the wearer's own. */
  readonly senderIsWearer?: boolean
  /** The wearer is not in the test channel. */
  readonly wearerOutside?: boolean
  /** Slack's channel history (the backfill when a session starts) holds the earlier posts, as it really does. */
  readonly history?: boolean
}

async function rig(o: Options = {}) {
  const s = await setup({ ...FULL_ENV, ACCESS_CODE })
  const bearer = (call: { headers: Record<string, string> }) => call.headers.authorization ?? ''
  const isSender = (call: { headers: Record<string, string> }) => bearer(call) === `Bearer ${SENDER_TOKEN}`
  const channels = [
    { id: CHANNEL, name: 'inc-price-feed', is_channel: true, is_private: false, is_archived: false, created: 1732370000 },
    { id: TEST_ID, name: 'sev-test', is_channel: true, is_private: false, is_archived: false, created: 1732380000 },
  ]
  s.http.on('slack.com/api/users.conversations', (call) => slackOk({ channels: o.wearerOutside && !isSender(call) ? channels.filter((c) => c.id !== TEST_ID) : channels }))
  s.http.on('slack.com/api/auth.test', (call) => (isSender(call) && !o.senderIsWearer ? slackOk({ user: 'maya', user_id: MAYA, team: 'Forgewise Test', team_id: TEAM }) : slackOk({ user: 'joshua', user_id: WEARER, team: 'Forgewise Test', team_id: TEAM })))
  // Slack's side: every post lands in the channel; a post by the second account comes back to the
  // server as a signed message event, as the Events API delivers it.
  const posts: Array<{ ts: string; user: string; text: string; thread: string | null }> = []
  s.http.on('slack.com/api/chat.postMessage', async (call) => {
    const p = new URLSearchParams(call.body)
    const ts = slackTs(s.clock.now, 700 + posts.length)
    const user = isSender(call) ? MAYA : WEARER
    const text = p.get('text') ?? ''
    posts.push({ ts, user, text, thread: p.get('thread_ts') })
    if (user === MAYA && !o.noEvents) await s.event(message({ ts, user, text, channel: p.get('channel') ?? '' }))
    return slackOk({ channel: p.get('channel'), ts })
  })
  // conversations.history: top-level messages only, newest first, with reply_users on a thread's parent.
  if (o.history) {
    s.http.on('slack.com/api/conversations.history', () => slackOk({ has_more: false, messages: posts.filter((m) => m.thread === null).reverse().map((m) => {
      const repliers = [...new Set(posts.filter((r) => r.thread === m.ts).map((r) => r.user))]
      return { type: 'message', ts: m.ts, user: m.user, text: m.text, ...(repliers.length > 0 ? { thread_ts: m.ts, reply_count: repliers.length, reply_users: repliers } : {}) }
    }) }))
  }
  s.http.on('slack.com/api/conversations.replies', (call) => {
    const ts = new URLSearchParams(call.body).get('ts')
    const thread = posts.filter((m) => m.ts === ts || m.thread === ts)
    return slackOk({ messages: thread.flatMap((m) => (o.postTwice && m.user === WEARER ? [m, m] : [m])) })
  })
  // The deployed server is the app itself; anything else is Slack (faked).
  const fetch: Fetch = (url, init) => (url.startsWith(BASE) ? Promise.resolve(s.app.request(url.slice(BASE.length), init)) : s.http.fetch(url, init))
  const said: string[] = []
  let secret: string | null = null
  // The browser half of Connect Slack: the printed link, the form with the code, Slack's redirect back.
  async function signIn(line: string) {
    const link = /open (\S+) in a browser/.exec(line)?.[1]
    if (!link) return
    const code = new URL(link).searchParams.get('code') ?? ''
    const redirect = await s.app.request('/api/slack/connect', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `code=${code}` })
    const state = new URL(redirect.headers.get('location') ?? '').searchParams.get('state') ?? ''
    await s.app.request(`/api/slack/callback?code=slack-oauth-code&state=${state}`)
  }
  // Manual mode: when the script asks, the second account types the mention in Slack.
  async function typeMention(line: string) {
    if (!line.startsWith('Now ask the second account')) return
    const channel = /in #([\w-]+):/.exec(line)?.[1] === 'sev-test' ? TEST_ID : CHANNEL
    const ts = slackTs(s.clock.now, 700 + posts.length)
    const text = `<@${WEARER}> Sev live check: ETA?`
    posts.push({ ts, user: MAYA, text, thread: null })
    await s.event(message({ ts, user: MAYA, text, channel }))
  }
  const deps: LiveDeps = {
    base: BASE,
    accessCode: ACCESS_CODE,
    senderToken: SENDER_TOKEN,
    fetch,
    sleep: (ms) => new Promise((done) => setTimeout(done, Math.min(ms, 5))),
    now: Date.now,
    say: (line) => {
      said.push(line)
      void signIn(line)
      void typeMention(line)
    },
    device: { load: () => secret, save: (value) => (secret = value) },
    cardTimeoutMs: 300,
    connectWaitMs: 2000,
  }
  return { s, deps, posts, said }
}

const levels = (lines: Array<{ level: string }>) => lines.map((l) => l.level)

describe('smoke:live', () => {
  it('passes the whole loop in #sev-test: mention, card, one reply in the thread after a double tap', async () => {
    const { s, deps, posts, said } = await rig()
    const lines = await liveLoop(deps)
    expect(levels(lines)).toEqual(['ok', 'ok', 'ok', 'ok'])
    const text = lines.map((l) => l.text).join('\n')
    expect(text).toContain('second account: maya in Forgewise Test')
    expect(text).toContain('wearer: Joshua follows #sev-test (no notice posted)')
    expect(text).toContain('the mention became a card on the server in')
    expect(text).toContain('a double tap posted once, in the thread, as Joshua')
    expect(said.some((l) => l.startsWith(`Connect Slack as the wearer: open ${BASE}/api/slack/connect?code=`))).toBe(true)
    // Two messages, both in the test channel: the mention, and one reply in its thread.
    const channelsWritten = s.http.to('chat.postMessage').map((c) => new URLSearchParams(c.body).get('channel'))
    expect(channelsWritten).toEqual([TEST_ID, TEST_ID])
    expect(posts.map((p) => p.user)).toEqual([MAYA, WEARER])
    expect(posts[1]!.thread).toBe(posts[0]!.ts)
    // The session ended: the wearer's device follows nothing afterwards.
    const status = await deviceClient(BASE, deps.device.load()!, deps.fetch).get<StatusView>('/api/me/status')
    expect(status.session).toBeNull()
  })

  it('a second run reuses the saved device and needs no sign-in', async () => {
    const { deps, said } = await rig()
    expect(levels(await liveLoop(deps))).toEqual(['ok', 'ok', 'ok', 'ok'])
    const before = said.length
    expect(levels(await liveLoop(deps))).toEqual(['ok', 'ok', 'ok', 'ok'])
    expect(said.slice(before).some((l) => l.includes('Connect Slack'))).toBe(false)
  })

  it('runs again in the same channel: an earlier mention answered in its thread is not a card again', async () => {
    const { deps } = await rig({ history: true })
    expect(levels(await liveLoop(deps))).toEqual(['ok', 'ok', 'ok', 'ok'])
    const again = await liveLoop(deps)
    expect(levels(again)).toEqual(['ok', 'ok', 'ok', 'ok'])
  })

  it('skips a leftover card from an earlier failed run, says so, and still passes', async () => {
    const slack = { history: true, noEvents: true }
    const first = await rig(slack)
    expect((await liveLoop(first.deps)).at(-1)!.level).toBe('FIX')
    // The same Slack and server, now with events: the first run's unanswered mention comes back in the backfill.
    slack.noEvents = false
    const lines = await liveLoop(first.deps)
    expect(lines.filter((l) => l.level === 'FIX')).toEqual([])
    expect(lines.some((l) => l.level === 'note' && l.text.startsWith('skipped an older card in #sev-test'))).toBe(true)
  })

  it('manual mode: without the second account\'s token a person types the mention, and your own token reads the thread', async () => {
    const { deps, posts, said, s } = await rig()
    const lines = await liveLoop({ ...deps, senderToken: undefined, wearerToken: USER_TOKEN })
    expect(levels(lines)).toEqual(['note', 'ok', 'ok', 'ok'])
    expect(lines[0]!.text).toBe("no MEASURE_SENDER_TOKEN: manual mode, a person writes the mention; joshua's own token reads the thread back")
    expect(said.some((l) => l.startsWith('Now ask the second account to write in #sev-test: "@Joshua Sev live check: ETA?"'))).toBe(true)
    expect(lines.map((l) => l.text).join('\n')).toContain('a message from Maya became a card on the server (manual mode')
    expect(lines.at(-1)!.text).toMatch(/^a double tap posted once, in the thread, as Joshua/)
    // The script wrote only the reply; the mention was typed by the person.
    expect(s.http.to('chat.postMessage').map((c) => c.headers.authorization)).toEqual([`Bearer ${USER_TOKEN}`])
    expect(posts.map((p) => [p.user, p.thread === null ? 'top' : 'thread'])).toEqual([[MAYA, 'top'], [WEARER, 'thread']])
  })

  it('manual mode waits for a new message: an older leftover card is skipped, and silence times out with a FIX', async () => {
    const slack = { history: true, noEvents: true }
    const first = await rig(slack)
    await liveLoop(first.deps)
    slack.noEvents = false
    first.s.clock.now += 120_000
    // The first run's unanswered mention is in the backfill; manual mode skips it and takes the typed one.
    const lines = await liveLoop({ ...first.deps, senderToken: undefined, wearerToken: USER_TOKEN })
    expect(lines.filter((l) => l.level === 'FIX')).toEqual([])
    expect(lines.some((l) => l.text.startsWith('skipped an older card in #sev-test'))).toBe(true)
    const quiet = await rig()
    const silent = await liveLoop({ ...quiet.deps, senderToken: undefined, wearerToken: USER_TOKEN, say: (line) => (line.startsWith('Now ask') ? undefined : quiet.deps.say(line)), manualWaitMs: 200 })
    expect(silent.at(-1)!.text).toMatch(/^no card from the second account within 0 minutes/)
  })

  it('with neither token it says which two to add', async () => {
    const { deps } = await rig()
    expect(await liveLoop({ ...deps, senderToken: undefined })).toEqual([{ level: 'FIX', text: 'neither MEASURE_SENDER_TOKEN (the second account) nor SLACK_USER_TOKEN (yours) is in apps/sev/.env' }])
  })

  it('no card when Slack delivers no event: says to check Event Subscriptions, and posts no reply', async () => {
    const { deps, posts } = await rig({ noEvents: true })
    const lines = await liveLoop(deps)
    expect(lines.at(-1)).toMatchObject({ level: 'FIX' })
    expect(lines.at(-1)!.text).toContain('Event Subscriptions must say Verified')
    expect(posts.map((p) => p.user)).toEqual([MAYA])
  })

  it('a reply that shows twice in the thread fails the check', async () => {
    const { deps } = await rig({ postTwice: true })
    expect((await liveLoop(deps)).at(-1)).toEqual({ level: 'FIX', text: 'a double tap posted 2 times: the idempotency key did not hold' })
  })

  it('refuses the wearer\'s own token as the second account', async () => {
    const { deps, posts } = await rig({ senderIsWearer: true })
    expect((await liveLoop(deps)).at(-1)).toEqual({ level: 'FIX', text: 'MEASURE_SENDER_TOKEN is the wearer\'s own token: it must belong to a second Slack account' })
    expect(posts).toHaveLength(0)
  })

  it('never writes in the filmed channel, and names a channel the wearer is not in', async () => {
    const filmed = await rig()
    expect((await liveLoop({ ...filmed.deps, channel: '#inc-price-feed' })).at(-1)!.text).toBe('smoke:live never writes in #inc-price-feed (the filmed channel): set SLACK_TEST_CHANNEL=sev-test')
    expect(filmed.posts).toHaveLength(0)
    const outside = await rig({ wearerOutside: true })
    expect((await liveLoop(outside.deps)).at(-1)!.text).toMatch(/^following #sev-test: .*You are not a member of that channel/)
    expect(outside.posts).toHaveLength(0)
  })

  it('a wrong access code stops before anything is written', async () => {
    const { deps, posts } = await rig()
    const lines = await liveLoop({ ...deps, accessCode: 'not-the-code-at-all' })
    expect(lines.at(-1)!.level).toBe('FIX')
    expect(lines.at(-1)!.text).toMatch(/^the wearer: POST \/api\/me\/access answered 4\d\d/)
    expect(posts).toHaveLength(0)
  })

  it('prints no token or secret', async () => {
    const { deps, said } = await rig()
    const out = [...(await liveLoop(deps)).map((l) => l.text), ...said].join('\n')
    for (const secret of [SENDER_TOKEN, ACCESS_CODE, FULL_ENV.SLACK_CLIENT_SECRET, FULL_ENV.SLACK_SIGNING_SECRET, 'xoxp-']) expect(out).not.toContain(secret)
  })
})

// Keeps the fake from drifting: the rig's fetch must reach the server's routes, not the fake's 599.
describe('smoke:live rig', () => {
  it('routes the server URL to the app and everything else to the Slack fake', async () => {
    const { deps } = await rig()
    expect((await deps.fetch(`${BASE}/api/health`)).status).toBe(200)
    expect((await fakeHttp().fetch('https://slack.com/api/nothing')).status).toBe(599)
  })
})
