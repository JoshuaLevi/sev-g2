// Simulator check: starts the server, the dev server and the official simulator, walks a whole
// incident in DEMO with the simulator's automation API (pick the channel, the notice, the card
// that needs you, one tap to post the default, the update falling due, holding to speak an update, the
// confirm with the destination, the quiet page, resolve with the postmortem and review slot),
// saves a screenshot of each key screen to demo/verify/, and fails on console problems.
// SIM_QUERY="" runs the live path instead: the first launch without Slack keys.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { portInUse, setProjectRoot, sleep, startCommand, startDevServer, startSimulator, stopAll, waitFor } from '@headsup/core/scripts/lib/procs.mjs'
import { createSimClient } from '@headsup/core/scripts/lib/sim-client.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
setProjectRoot(ROOT)
const WEB = Number(process.env.WEB_PORT ?? 5196)
const SERVER = Number(process.env.SERVER_PORT ?? 8796)
const SIM = Number(process.env.SIM_PORT ?? 9396)
const QUERY = process.env.SIM_QUERY ?? '?demo=1'
const OUT = join(ROOT, 'demo', 'verify')
/** A tap within 350 ms of a new page is dropped by design; wait a little longer. */
const SETTLE_MS = 700
let simForDebug = null

async function main() {
  for (const port of [WEB, SERVER, SIM]) if (await portInUse(port)) throw new Error(`port ${port} is in use; stop that process first`)
  mkdirSync(OUT, { recursive: true })
  // Never the real .env or store: no keys at all, its own store file.
  const server = startCommand('server', process.execPath, ['--import', 'tsx', 'server/dev.ts'], {
    PORT: String(SERVER),
    SEV_SKIP_DOTENV: '1',
    KV_PATH: join(ROOT, '.data', 'verify-kv.json'),
    SLACK_CLIENT_ID: '',
    SLACK_CLIENT_SECRET: '',
    SLACK_SIGNING_SECRET: '',
    SEV_TOKEN_KEY: '',
    OPENROUTER_API_KEY: '',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    SUPABASE_URL: '',
    ACCESS_CODE: '',
  })
  await waitFor('server', async () => (await fetch(`http://127.0.0.1:${SERVER}/api/health`)).ok, 30_000, server)
  const dev = startDevServer(WEB)
  await waitFor('dev server', async () => (await fetch(`http://127.0.0.1:${WEB}/`)).ok, 30_000, dev)
  const simulator = startSimulator(`http://127.0.0.1:${WEB}/${QUERY}`, SIM)
  const sim = createSimClient(`http://127.0.0.1:${SIM}`, { prefix: '[sev]' })
  simForDebug = sim
  await waitFor('simulator', () => sim.ping(), 30_000, simulator)
  await sim.waitForMarker('ready', 30_000)

  const shot = async (name, settle = SETTLE_MS) => {
    await sleep(settle)
    writeFileSync(join(OUT, `${name}.png`), await sim.screenshot())
    console.log(`  screenshot ${name}.png`)
  }
  /** Sends an input (or none) and waits for the page it should lead to. */
  const step = async (action, screen, timeoutMs = 15_000) => {
    const from = sim.mark()
    if (action) await sim.input(action)
    await sim.waitForMarker(`screen=${screen}`, timeoutMs, from)
  }
  /** Swipes down until the controller logs option=<kind> (a swipe the simulator drops is simply repeated). */
  const swipeTo = async (kind, max = 10) => {
    for (let i = 0; i < max; i += 1) {
      const from = sim.mark()
      await sim.input('down')
      const hit = await sim.waitForMarker('option=', 2000, from).catch(() => null)
      if (hit && hit.message.includes(`option=${kind}`)) return
      await sleep(300)
    }
    throw new Error(`no option=${kind} after ${max} swipes`)
  }

  if (QUERY.includes('demo=1')) {
    await sim.waitForScreen('pick', 15_000)
    await shot('01-pick-incident')
    await step('click', 'notice ')
    await shot('02-notice-confirm')
    await step('click', 'calm ')
    await shot('03-calm')
    // Maya (Support) asks for an ETA three seconds into the session.
    await step(null, 'card-', 20_000)
    await shot('04-card-needs-you')
    await step('click', 'confirm-reply')
    await shot('05-confirm-reply')
    await step('click', 'done ')
    await shot('06-posted', 250)
    // The made-up update falls due 30 s after the session opened.
    await step(null, 'update ', 45_000)
    await shot('07-update-due')
    // Hold to speak: press, the listening page after 400 ms, release to finish.
    await step('long_press', 'listen ')
    await shot('08-hold-to-speak', 300)
    await step('long_press_release', 'heard ')
    await shot('10-heard', 200)
    await step(null, 'confirm-update', 15_000)
    await shot('11-confirm-update')
    await step('click', 'done ')
    await step(null, 'calm ', 15_000)
    await step(null, 'quiet ', 30_000)
    await shot('12-quiet')
    // Tap opens the update card; swipes reach "Resolved: close the incident".
    await step('click', 'update ')
    await swipeTo('resolve')
    await shot('13-resolve-option', 300)
    await step('click', 'resolve ')
    await shot('14-resolve-confirm')
    await step('click', 'resolved ', 20_000)
    await shot('15-resolved')
    await step('click', 'pick', 15_000)
  } else {
    await sim.waitForScreen('setup', 20_000)
    await shot('first-launch')
  }

  await sleep(1000)
  await sim.poll()
  const problems = sim.problems()
  if (problems.length > 0) throw new Error(`console problems:\n${problems.map((p) => `${p.level}: ${p.message}`).join('\n')}`)
  console.log(`verify-sim passed (${QUERY || 'live path'}); screenshots in ${OUT}`)
}

main()
  .catch((error) => {
    console.error(`verify-sim FAILED: ${error.message}`)
    const tail = simForDebug?.appLines(25) ?? []
    if (tail.length > 0) console.error(`last app console lines:\n${tail.join('\n')}`)
    process.exitCode = 1
  })
  .finally(stopAll)
