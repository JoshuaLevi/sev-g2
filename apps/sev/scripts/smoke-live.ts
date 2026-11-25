// npm run smoke:live: the whole Slack loop against the deployed server, in one command, once the
// Slack app exists (docs/joshua-tonight.md). First every read-only check of smoke:slack, then
// once in #sev-test: the second account mentions the wearer, the card is on the server, a double
// Post tap replies once in the thread, as the wearer. Writes two messages in #sev-test, never in
// #inc-price-feed. Costs nothing (no model call). Prints no token or secret.
//
// Needs in apps/sev/.env: ACCESS_CODE, SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, SLACK_SIGNING_SECRET,
// SLACK_USER_TOKEN (yours), optional SLACK_TEST_CHANNEL (default sev-test) and SEV_URL (default
// production). With MEASURE_SENDER_TOKEN (the second account's token) the mention is sent by the
// script and timed; without it the script asks for the second account to type the mention
// (manual mode), so the second account never has to hand over a token.
// The first run prints a Connect Slack link for the wearer's test device (kept in
// .data/measure-device.json, shared with npm run measure:slack) and waits for the sign-in.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { liveLoop } from './live-lib'
import { checkSlack, type Line } from './smoke-lib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (existsSync(resolve(ROOT, '.env'))) process.loadEnvFile(resolve(ROOT, '.env'))
const env = process.env
const opt = (name: string): string | undefined => env[name]?.trim() || undefined
const BASE = (opt('SEV_URL') ?? 'https://headsup-sev.vercel.app').replace(/\/+$/, '')
const DEVICE_FILE = resolve(ROOT, '.data/measure-device.json')
const show = (lines: readonly Line[]) => lines.forEach((l) => console.log(`${l.level.padEnd(4)} ${l.text}`))

async function main(): Promise<void> {
  console.log(`smoke:live against ${BASE}`)
  const keys = await checkSlack({ base: BASE, clientId: opt('SLACK_CLIENT_ID'), clientSecret: opt('SLACK_CLIENT_SECRET'), signingSecret: opt('SLACK_SIGNING_SECRET'), userToken: opt('SLACK_USER_TOKEN'), fetch })
  show(keys)
  if (keys.some((l) => l.level === 'FIX')) throw new Error('fix the lines above first (docs/joshua-tonight.md)')
  const accessCode = opt('ACCESS_CODE')
  if (!accessCode) throw new Error('ACCESS_CODE is not in apps/sev/.env')
  const loop = await liveLoop({
    base: BASE,
    accessCode,
    senderToken: opt('MEASURE_SENDER_TOKEN'),
    wearerToken: opt('SLACK_USER_TOKEN'),
    channel: opt('SLACK_TEST_CHANNEL'),
    fetch,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    now: Date.now,
    say: (line) => console.log(line),
    device: {
      load: () => (existsSync(DEVICE_FILE) ? ((JSON.parse(readFileSync(DEVICE_FILE, 'utf8')) as { secret?: string }).secret ?? null) : null),
      save: (secret) => {
        mkdirSync(dirname(DEVICE_FILE), { recursive: true })
        writeFileSync(DEVICE_FILE, JSON.stringify({ secret }), { mode: 0o600 })
      },
    },
  })
  show(loop)
  if (loop.length === 0 || loop.some((l) => l.level === 'FIX')) throw new Error('see the FIX line above')
}

main().then(
  () => console.log('smoke:live passed: mention -> card -> one reply in the thread, as the wearer'),
  (error: unknown) => {
    console.error(`smoke:live FAILED: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  },
)
