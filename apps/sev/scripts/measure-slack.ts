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
// (no model call). Posts 2 x runs messages in the channel: #sev-test by default, never the
// filmed #inc-price-feed.
//
// Needs, in apps/sev/.env or the environment:
//   ACCESS_CODE            the deployment's access code
//   MEASURE_SENDER_TOKEN   the second account's user token for the Sev Slack app (that account,
//                          a collaborator on the app, installs it and copies its User OAuth Token:
//                          docs/joshua-tonight.md)
//   MEASURE_CHANNEL        the test channel, id or name (default sev-test); both accounts in it
//   SEV_URL                default https://headsup-sev.vercel.app
//   MEASURE_RUNS           10-20, default 12
// The wearer: the script registers its own device (kept in .data/measure-device.json, shared
// with npm run smoke:live) and, the first time, prints a link to connect Slack as the wearer in a
// browser, then waits.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSlackApi } from '../server/slack/api'
import type { NowView, Session } from '../shared/types'
import { connectWearer, FILMED_CHANNEL, TEST_CHANNEL, waitForCard } from './live-lib'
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
const CHANNEL = (env.MEASURE_CHANNEL?.trim() || TEST_CHANNEL).replace(/^#/, '')
const DEVICE_FILE = resolve(ROOT, '.data/measure-device.json')
const OUT = resolve(ROOT, 'docs/measured/slack-loop.json')
const FAST_POLL_MS = 250
const CARD_TIMEOUT_MS = 30_000
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const say = (line: string) => console.log(line)

/** The wearer's device, shared with npm run smoke:live: connect Slack once for both. */
async function wearer() {
  const { api, status } = await connectWearer({
    base: BASE,
    accessCode: need('ACCESS_CODE'),
    fetch,
    sleep,
    now: Date.now,
    say,
    device: {
      load: () => (existsSync(DEVICE_FILE) ? ((JSON.parse(readFileSync(DEVICE_FILE, 'utf8')) as { secret?: string }).secret ?? null) : null),
      save: (secret) => {
        mkdirSync(dirname(DEVICE_FILE), { recursive: true })
        writeFileSync(DEVICE_FILE, JSON.stringify({ secret }), { mode: 0o600 })
      },
    },
  })
  say(`wearer: ${status.slack.user} in ${status.slack.team}`)
  return api
}

async function main(): Promise<void> {
  const sender = createSlackApi(need('MEASURE_SENDER_TOKEN'), fetch)
  const me = await sender.authTest()
  const api = await wearer()
  // Looked up with the second account's token: the test channel need not start with inc-.
  const channel = (await sender.userChannels()).find((c) => c.id === CHANNEL || c.name === CHANNEL)
  if (!channel) throw new Error(`the second account is not in a channel "${CHANNEL}": both accounts must join it`)
  if (channel.name === FILMED_CHANNEL) throw new Error(`measure:slack never writes in #${FILMED_CHANNEL} (the filmed channel): use MEASURE_CHANNEL=${TEST_CHANNEL}`)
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
    // A leftover card in front of this one (an earlier run's unanswered mention) is skipped, as the wearer would.
    const got = await waitForCard(api, cardId, { until: sentAt + CARD_TIMEOUT_MS, now: Date.now, sleep, pollMs: FAST_POLL_MS, skipped: (c) => say(`  skipped an older card (${c.id}) in front of run ${i}`) })
    const card: NowView['card'] = 'card' in got ? got.card : null
    const serverAt: number | null = card ? Date.now() : null
    if ('problem' in got) say(`  the server says: ${got.problem}`)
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
