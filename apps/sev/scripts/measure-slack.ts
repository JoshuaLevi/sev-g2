// npm run measure:slack: the live Slack loop against the deployed Sev server, measured.
// A second Slack account posts 10-20 mentions of the wearer in the incident channel. For each:
//   send -> card   from sending the mention until GET /api/me/now shows its card: polled every
//                  250 ms (the server's part: Slack's event, the webhook, the store) and, at the
//                  same time, at the lens's own rhythm (3 s with a card open, 5 s otherwise),
//                  which is what the wearer waits for;
//   tap -> Slack   from the Post tap (POST /api/me/post) until Slack accepted the reply;
//   double tap     every Post is sent twice at once with one idempotency key, then the thread
//                  is read back: exactly one reply is right.
// Writes docs/measured/slack-loop.json and prints the README's Measured row. Costs nothing
// (no model call). Posts 2 x runs messages in the channel; use a test channel.
//
// Needs, in apps/sev/.env or the environment:
//   ACCESS_CODE            the deployment's access code
//   MEASURE_SENDER_TOKEN   the second account's user token for the Sev Slack app (that person
//                          opens the app's install link and copies the User OAuth Token)
//   MEASURE_CHANNEL        the incident channel, id or name (default inc-price-feed); both accounts in it
//   SEV_URL                default https://headsup-sev.vercel.app
//   MEASURE_RUNS           10-20, default 12
// The wearer: the script registers its own device (kept in .data/measure-device.json) and,
// the first time, prints a link to connect Slack as the wearer in a browser, then waits.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSlackApi } from '../server/slack/api'
import type { NowView, PairCode, Session, StatusView } from '../shared/types'
import { LENS_POLL_CALM_MS, LENS_POLL_CARD_MS, summarize, type Run } from './measure-slack-lib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (existsSync(resolve(ROOT, '.env'))) process.loadEnvFile(resolve(ROOT, '.env'))
const env = process.env
const need = (name: string): string => {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is not set (see the header of scripts/measure-slack.ts)`)
  return value
}
const BASE = (env.SEV_URL?.trim() || 'https://headsup-sev.vercel.app').replace(/\/+$/, '')
const RUNS = Math.max(10, Math.min(20, Number(env.MEASURE_RUNS ?? 12) || 12))
const CHANNEL = (env.MEASURE_CHANNEL?.trim() || 'inc-price-feed').replace(/^#/, '')
const DEVICE_FILE = resolve(ROOT, '.data/measure-device.json')
const OUT = resolve(ROOT, 'docs/measured/slack-loop.json')
const FAST_POLL_MS = 250
const CARD_TIMEOUT_MS = 30_000
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const say = (line: string) => console.log(line)

/** The deployed server as one device, like the glasses: bearer secret, JSON, errors in words. */
function device(secret: string) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const json = (await response.json().catch(() => ({}))) as { error?: string }
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${json.error ?? 'no message'}`)
    return json as T
  }
  return { get: <T>(path: string) => call<T>('GET', path), post: <T>(path: string, body: unknown = {}) => call<T>('POST', path, body) }
}

async function wearer(): Promise<ReturnType<typeof device>> {
  let secret: string | null = existsSync(DEVICE_FILE) ? ((JSON.parse(readFileSync(DEVICE_FILE, 'utf8')) as { secret?: string }).secret ?? null) : null
  if (!secret) {
    const registered = (await (await fetch(`${BASE}/api/devices`, { method: 'POST' })).json()) as { secret: string }
    secret = registered.secret
    mkdirSync(dirname(DEVICE_FILE), { recursive: true })
    writeFileSync(DEVICE_FILE, JSON.stringify({ secret }), { mode: 0o600 })
  }
  const api = device(secret)
  await api.post('/api/me/access', { code: need('ACCESS_CODE') })
  let status = await api.get<StatusView>('/api/me/status')
  if (status.slack.state !== 'ready') {
    const code = await api.post<PairCode>('/api/me/code')
    say(`Connect Slack as the wearer: open ${code.slackUrl} in a browser (code ${code.code}, 10 minutes). Waiting...`)
    const until = Date.now() + 10 * 60_000
    while (status.slack.state !== 'ready') {
      if (Date.now() > until) throw new Error('Slack was not connected within 10 minutes')
      await sleep(3000)
      status = await api.get<StatusView>('/api/me/status')
    }
  }
  say(`wearer: ${status.slack.user} in ${status.slack.team}`)
  return api
}

async function main(): Promise<void> {
  const sender = createSlackApi(need('MEASURE_SENDER_TOKEN'), fetch)
  const me = await sender.authTest()
  const api = await wearer()
  const { channels } = await api.get<{ channels: Array<{ id: string; name: string }> }>('/api/me/channels')
  const channel = channels.find((c) => c.id === CHANNEL || c.name === CHANNEL)
  if (!channel) throw new Error(`the wearer is not in a channel "${CHANNEL}" (it must start with the phone page prefix, default inc-)`)
  const { session } = await api.post<{ session: Session }>('/api/me/session', { channelId: channel.id, notice: false })
  say(`sender: ${me.user}; channel #${channel.name}; ${RUNS} runs against ${BASE}`)

  // The lens's own rhythm, running the whole time: the first time it sees each card.
  const lensSeen = new Map<string, number>()
  let running = true
  const lens = (async () => {
    while (running) {
      const view = await api.get<NowView>('/api/me/now').catch(() => null)
      if (view?.card && !lensSeen.has(view.card.id)) lensSeen.set(view.card.id, Date.now())
      await sleep(view?.card ? LENS_POLL_CARD_MS : LENS_POLL_CALM_MS)
    }
  })()

  const runs: Run[] = []
  for (let i = 1; i <= RUNS; i += 1) {
    const sentAt = Date.now()
    const mention = await sender.postMessage(channel.id, `<@${session.userId}> measure ${i}/${RUNS}: ETA for customers?`)
    const cardId = `msg:${mention.ts}`
    let card: NowView['card'] = null
    let serverAt: number | null = null
    while (Date.now() - sentAt < CARD_TIMEOUT_MS) {
      const view = await api.get<NowView>('/api/me/now')
      if (view.card?.id === cardId) {
        card = view.card
        serverAt = Date.now()
        break
      }
      await sleep(FAST_POLL_MS)
    }
    while (card && !lensSeen.has(cardId) && Date.now() - sentAt < CARD_TIMEOUT_MS) await sleep(100)
    let tapToSlackMs: number | null = null
    let replies = 0
    if (card) {
      const body = { cardId, kind: 'reply', text: `Measure ${i}: on it, back in 10 min.`, threadTs: card.threadTs, status: null, idempotencyKey: `measure-${Date.now().toString(36)}-${i}` }
      const tapped = Date.now()
      // A double tap: the same key twice at once.
      await Promise.all([api.post('/api/me/post', body), api.post('/api/me/post', body)])
      tapToSlackMs = Date.now() - tapped
      const thread = await sender.call<{ ok: boolean; messages?: Array<{ user?: string; text?: string }> }>('conversations.replies', { channel: channel.id, ts: card.threadTs ?? mention.ts, limit: 50 })
      replies = (thread.messages ?? []).filter((m) => m.user === session.userId && m.text === body.text).length
    }
    const run: Run = { run: i, sendToServerMs: serverAt === null ? null : serverAt - sentAt, sendToLensMs: lensSeen.has(cardId) ? lensSeen.get(cardId)! - sentAt : null, tapToSlackMs, repliesInThread: replies }
    runs.push(run)
    say(`run ${String(i).padStart(2)}: send->server ${run.sendToServerMs ?? 'missed'} ms, send->lens ${run.sendToLensMs ?? 'missed'} ms, tap->Slack ${run.tapToSlackMs ?? '-'} ms, replies after a double tap: ${replies}`)
    // Slack takes about one message a second per channel.
    await sleep(1500)
  }
  running = false
  await lens
  await api.post('/api/me/end').catch(() => undefined)

  const summary = summarize(runs)
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify({ server: BASE, channel: `#${channel.name}`, lensPollMs: { card: LENS_POLL_CARD_MS, calm: LENS_POLL_CALM_MS }, summary, runs }, null, 2)}\n`)
  const ms = (v: number | null) => (v === null ? 'n/a' : `${(v / 1000).toFixed(1)} s`)
  say(`\nsummary: ${summary.runs} runs, ${summary.missed} missed`)
  say(`| Slack mention to card on the lens | ${summary.runs} mentions from a second account | ${ms(summary.sendToLens.p50)} | ${ms(summary.sendToLens.p95)} | free |`)
  say(`| Slack mention to card on the server | same runs, polled every 250 ms | ${ms(summary.sendToServer.p50)} | ${ms(summary.sendToServer.p95)} | free |`)
  say(`| Post tap to reply in Slack | same runs | ${ms(summary.tapToSlack.p50)} | ${ms(summary.tapToSlack.p95)} | free |`)
  say(`| Double tap posts once | same runs | ${summary.doubleTapPostedOnce} of ${summary.runs} | | |`)
  say(`written ${OUT}`)
}

main().catch((error: unknown) => {
  console.error(`measure:slack FAILED: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
