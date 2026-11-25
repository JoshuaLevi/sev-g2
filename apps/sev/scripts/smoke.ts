// npm run smoke:<slack|slack-post|claude|openrouter|google>: harmless calls per service that
// prove the keys work. Prints what it learned, never a secret. smoke:slack only reads
// (smoke:slack-events is the same); the only write is smoke:slack-post's single test message.
import { existsSync } from 'node:fs'
import { FAST_MODEL } from '@headsup/server/openrouter'
import { storeFromEnv } from '@headsup/server/store'
import { createClaude, DEFAULT_CLAUDE_MODEL, formatSpoken } from '../server/claude/claude'
import { describe } from '../server/errors'
import { busyTimes } from '../server/google/calendar'
import { appFileCount } from '../server/google/drive'
import { createGoogleAuth, missingScopes as missingGoogle, scopeName, TOKEN_URL, type GoogleTokens } from '../server/google/oauth'
import { createSealer, sealKey } from '../server/seal'
import { createSlackApi } from '../server/slack/api'
import { reviewWindow } from '../shared/slots'
import { FILMED_CHANNEL, TEST_CHANNEL } from './live-lib'
import { checkSlack, googleDeviceProblem } from './smoke-lib'

if (existsSync('.env')) process.loadEnvFile('.env')
const env = process.env
const need = (name: string): string => {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is not set (see SETUP.md)`)
  return value
}
const say = (line: string) => console.log(line)
/** The deployed URL when PUBLIC_URL is set, else the local server (as npm run server does). */
const publicUrl = () => (env.PUBLIC_URL?.trim() || `http://localhost:${env.PORT?.trim() || '8796'}`).replace(/\/+$/, '')

/** The deployed server smoke:slack checks: SEV_URL, by default production. */
const sevUrl = () => (env.SEV_URL?.trim() || 'https://headsup-sev.vercel.app').replace(/\/+$/, '')
const opt = (name: string): string | undefined => env[name]?.trim() || undefined

/**
 * Read-only, against the deployed server: it has the Slack keys, Slack accepts the app's client
 * id, secret and redirect, the signing secret in .env is the server's, and the user token's
 * scopes. Posts nothing.
 */
async function slack(): Promise<void> {
  const lines = await checkSlack({ base: sevUrl(), clientId: opt('SLACK_CLIENT_ID'), clientSecret: opt('SLACK_CLIENT_SECRET'), signingSecret: opt('SLACK_SIGNING_SECRET'), userToken: opt('SLACK_USER_TOKEN'), fetch })
  for (const l of lines) say(`${l.level.padEnd(4)} ${l.text}`)
  if (lines.some((l) => l.level === 'FIX')) throw new Error('see the FIX lines above')
}

/** The one write: a single harmless message in SLACK_TEST_CHANNEL (default sev-test), as the user, to see how it looks. */
async function slackPost(): Promise<void> {
  const api = createSlackApi(need('SLACK_USER_TOKEN'), fetch)
  const me = await api.authTest()
  const target = (opt('SLACK_TEST_CHANNEL') ?? TEST_CHANNEL).replace(/^#/, '')
  const channel = (await api.userChannels()).find((c) => c.id === target || c.name === target)
  if (!channel) throw new Error(`you are not a member of "${target}" (join it in Slack first)`)
  if (channel.name === FILMED_CHANNEL) throw new Error(`smoke:slack-post never writes in #${FILMED_CHANNEL} (the filmed channel): use SLACK_TEST_CHANNEL=${TEST_CHANNEL}`)
  const posted = await api.postMessage(channel.id, 'Sev smoke test: this checks that Sev can post as you in this channel. Safe to delete.')
  say(`ok   posted one test message in #${channel.name} as ${me.user} (ts ${posted.ts}); look in Slack whether it shows an app label`)
}

/** One spoken sentence through Claude via OpenRouter: the model id, the time, the JSON. */
async function claude(): Promise<void> {
  const model = env.SEV_CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL
  const models = ((await (await fetch('https://openrouter.ai/api/v1/models')).json()) as { data?: Array<{ id: string }> }).data ?? []
  say(models.some((m) => m.id === model) ? `ok   ${model} is listed on openrouter.ai/models` : `FIX  ${model} is not on openrouter.ai/models; set SEV_CLAUDE_MODEL (for example anthropic/claude-sonnet-5.5)`)
  const started = performance.now()
  const result = await formatSpoken(createClaude(need('OPENROUTER_API_KEY')), model, 'We found it, a bad config change on the feed, rolling back, next update in fifteen', 'investigating', 'update')
  const ms = Math.round(performance.now() - started)
  if (result.source !== 'claude') throw new Error(`no Claude draft after ${ms} ms: ${result.problem}`)
  say(`ok   Claude formatted the update in ${ms} ms${ms > 6000 ? ' (over the 6 s the lens waits: try a faster model)' : ''}: ${JSON.stringify(result.update)}`)
}

async function openrouter(): Promise<void> {
  const response = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${need('OPENROUTER_API_KEY')}` } })
  if (!response.ok) throw new Error(`OpenRouter refused the key (${response.status})`)
  const info = ((await response.json()) as { data?: { label?: string; limit?: number | null; usage?: number } }).data ?? {}
  // OpenRouter labels an unnamed key with a masked piece of the key itself: never print that.
  const label = !info.label || /^sk-/.test(info.label) ? 'the key' : `key "${info.label}"`
  say(`ok   ${label} works, used $${(info.usage ?? 0).toFixed(2)}${info.limit ? ` of $${info.limit}` : ', no limit set'}`)
  const models = ((await (await fetch('https://openrouter.ai/api/v1/models')).json()) as { data?: Array<{ id: string }> }).data ?? []
  say(models.some((m) => m.id === FAST_MODEL) ? `ok   speech model ${FAST_MODEL} is listed` : `FIX  speech model ${FAST_MODEL} is not listed`)
}

/** The OAuth client, then read-only calls for each connected device (free/busy, Sev's own Drive files). */
async function google(): Promise<void> {
  const clientId = need('GOOGLE_CLIENT_ID')
  const clientSecret = need('GOOGLE_CLIENT_SECRET')
  const redirectUri = `${publicUrl()}/api/google/callback`
  const response = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: 'smoke-test', client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString() })
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  if (body.error === 'invalid_grant') say('ok   OAuth client id and secret are accepted')
  else if (body.error === 'invalid_client' || body.error === 'unauthorized_client') throw new Error(`Google refused the client (${body.error}): check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET`)
  else if (body.error === 'redirect_uri_mismatch') throw new Error(`Add ${redirectUri} as an authorized redirect URI on the OAuth client`)
  else say(`??   unexpected answer from Google: ${body.error ?? response.status}`)
  say(`ok   redirect URI to register: ${redirectUri}`)
  const seal = sealKey(env.SEV_TOKEN_KEY)
  if (!seal.key) return say(`--   ${seal.problem}: connected devices cannot be checked`)
  const store = storeFromEnv(env, '.data/kv.json')
  const devices = await store.list<GoogleTokens>('sev:google:')
  if (devices.length === 0) return say('--   no device connected yet: phone page > Connect Google, then run this again')
  const auth = createGoogleAuth({ clientId, clientSecret, redirectUri }, store, createSealer(seal.key), Date.now)
  for (const { key, value } of devices) {
    const deviceId = key.slice('sev:google:'.length)
    const who = `device ${deviceId.slice(0, 4)}...`
    const missing = missingGoogle(value.scope).map(scopeName)
    if (missing.length > 0) say(`FIX  ${who}: missing ${missing.join(', ')}: Connect Google again`)
    let token: string | null
    try {
      token = await auth.accessToken(deviceId)
    } catch (error: unknown) {
      say(`FIX  ${googleDeviceProblem(error, who)}`)
      continue
    }
    if (!token) continue
    const window = reviewWindow({ now: Date.now(), busy: [] })
    if (window) say(await busyTimes(fetch, token, window.start, window.end, undefined).then((b) => `ok   ${who}: free/busy works, ${b.length} busy block(s) in the next three working days`, (e: unknown) => `FIX  ${who}: Calendar: ${describe(e)} (enable the Calendar API)`))
    say(await appFileCount(fetch, token).then((n) => `ok   ${who}: Drive works (drive.file), ${n} file(s) made by Sev`, (e: unknown) => `FIX  ${who}: Drive: ${describe(e)} (enable the Drive API)`))
  }
}

const checks: Record<string, () => Promise<void>> = { slack, 'slack-events': slack, 'slack-post': slackPost, claude, openrouter, google }
const name = process.argv[2] ?? ''
const check = checks[name]
if (!check) {
  console.error(`usage: tsx scripts/smoke.ts <${Object.keys(checks).join('|')}>`)
  process.exit(2)
}
check().then(
  () => say(`smoke:${name} passed`),
  (error: unknown) => {
    console.error(`smoke:${name} FAILED: ${error instanceof Error && !('service' in error) ? error.message : describe(error)}`)
    process.exitCode = 1
  },
)
