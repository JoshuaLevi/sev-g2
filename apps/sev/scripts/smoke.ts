// npm run smoke:<slack|slack-events|claude|openrouter|google>: one harmless call per service
// that proves the keys work. Prints what it learned, never a secret. The only write is
// smoke:slack's single test message, and only when SLACK_TEST_CHANNEL is set.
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
import { ACCESS_URL, missingScopes as missingSlack } from '../server/slack/oauth'
import { slackSignature } from '../server/slack/verify'
import { reviewWindow } from '../shared/slots'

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

/** The Slack app's client id and secret, the user token's scopes, and one test message. */
async function slack(): Promise<void> {
  // A made-up code: Slack checks the client first, so invalid_code means id and secret are right.
  const body = new URLSearchParams({ client_id: need('SLACK_CLIENT_ID'), client_secret: need('SLACK_CLIENT_SECRET'), code: 'smoke-test', redirect_uri: `${publicUrl()}/api/slack/callback` })
  const answer = (await (await fetch(ACCESS_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })).json()) as { ok?: boolean; error?: string }
  if (answer.error === 'invalid_code') say('ok   Slack app client id and secret are accepted')
  else if (answer.error === 'invalid_client_id' || answer.error === 'bad_client_secret') throw new Error(`Slack refused the app credentials (${answer.error}): check SLACK_CLIENT_ID and SLACK_CLIENT_SECRET`)
  else if (answer.error === 'bad_redirect_uri') throw new Error(`add ${publicUrl()}/api/slack/callback to the app's redirect URLs (OAuth & Permissions, or the manifest)`)
  else say(`??   unexpected answer from oauth.v2.access: ${answer.error ?? 'ok'}`)
  say(`ok   redirect URL the Slack app must list: ${publicUrl()}/api/slack/callback`)

  const token = env.SLACK_USER_TOKEN?.trim()
  if (!token) return say('--   SLACK_USER_TOKEN is not set: install the app to the workspace, copy the User OAuth Token (SETUP.md step 3), then run this again')
  const api = createSlackApi(token, fetch)
  const me = await api.authTest()
  say(`ok   user token works: ${me.user} in ${me.team}`)
  const missing = missingSlack(me.scopes.join(','))
  say(missing.length === 0 ? `ok   scopes: ${me.scopes.join(', ')}` : `FIX  the token lacks ${missing.join(', ')}: reinstall the app from the manifest (SETUP.md step 2)`)
  const target = env.SLACK_TEST_CHANNEL?.trim().replace(/^#/, '')
  if (!target) return say('--   SLACK_TEST_CHANNEL is not set: no test message posted')
  const channels = await api.userChannels()
  const channel = channels.find((c) => c.id === target || c.name === target)
  if (!channel) throw new Error(`you are not a member of "${target}" (join it in Slack first)`)
  const incident = channels.filter((c) => c.name.startsWith('inc-')).length
  say(`ok   you are in ${channels.length} channel(s), ${incident} start with "inc-"`)
  const posted = await api.postMessage(channel.id, 'Sev smoke test: this checks that Sev can post as you in this channel. Safe to delete.')
  say(`ok   posted one test message in #${channel.name} as ${me.user} (ts ${posted.ts}); check in Slack whether it shows an app label`)
}

/** The deployed request URL: a signed url_verification answers the challenge within 3 s; an unsigned one is refused. */
async function slackEvents(): Promise<void> {
  const url = `${publicUrl()}/api/slack/events`
  if (!url.startsWith('https://')) say('note PUBLIC_URL is not https: Slack itself only calls https request URLs')
  const challenge = `smoke-${Date.now()}`
  const raw = JSON.stringify({ token: 'smoke', challenge, type: 'url_verification' })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const started = performance.now()
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Slack-Request-Timestamp': timestamp, 'X-Slack-Signature': slackSignature(need('SLACK_SIGNING_SECRET'), timestamp, raw) }, body: raw })
  const ms = Math.round(performance.now() - started)
  const answer = (await response.json().catch(() => ({}))) as { challenge?: string }
  if (response.status !== 200 || answer.challenge !== challenge) throw new Error(`${url} answered ${response.status} without the challenge (Deployment Protection on? SLACK_SIGNING_SECRET set on the server?)`)
  say(`ok   signed url_verification answered in ${ms} ms${ms > 3000 ? ' (over 3 s: Slack would count this as failed)' : ''}`)
  const unsigned = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw })
  say(unsigned.status === 401 ? 'ok   an unsigned request is refused (401)' : `FIX  an unsigned request got ${unsigned.status}, expected 401`)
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
    const token = await auth.accessToken(deviceId)
    if (!token) continue
    const window = reviewWindow({ now: Date.now(), busy: [] })
    if (window) say(await busyTimes(fetch, token, window.start, window.end, undefined).then((b) => `ok   ${who}: free/busy works, ${b.length} busy block(s) in the next three working days`, (e: unknown) => `FIX  ${who}: Calendar: ${describe(e)} (enable the Calendar API)`))
    say(await appFileCount(fetch, token).then((n) => `ok   ${who}: Drive works (drive.file), ${n} file(s) made by Sev`, (e: unknown) => `FIX  ${who}: Drive: ${describe(e)} (enable the Drive API)`))
  }
}

const checks: Record<string, () => Promise<void>> = { slack, 'slack-events': slackEvents, claude, openrouter, google }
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
