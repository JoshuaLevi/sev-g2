// The checks behind npm run smoke:slack and smoke:google, as lines, so tests can run them on
// faked HTTP. smoke:slack only reads: it never posts, reacts or changes anything in Slack.
import { describe } from '../server/errors'
import type { Fetch } from '../server/fetch'
import { SealMismatch } from '../server/seal'
import { createSlackApi } from '../server/slack/api'
import { ACCESS_URL, missingScopes } from '../server/slack/oauth'
import { slackSignature } from '../server/slack/verify'

export interface Line {
  readonly level: 'ok' | 'FIX' | '--' | 'note'
  readonly text: string
}

export interface SlackCheck {
  /** The deployed server: https://headsup-sev.vercel.app. */
  readonly base: string
  readonly clientId?: string
  readonly clientSecret?: string
  readonly signingSecret?: string
  /** Optional: the User OAuth Token from Install to Workspace. */
  readonly userToken?: string
  readonly fetch: Fetch
}

const ok = (text: string): Line => ({ level: 'ok', text })
const fix = (text: string): Line => ({ level: 'FIX', text })
const skip = (text: string): Line => ({ level: '--', text })

async function serverHealth(c: SlackCheck): Promise<Line[]> {
  const health = (await (await c.fetch(`${c.base}/api/health`)).json().catch(() => null)) as { slack?: string; events?: string } | null
  if (!health) return [fix(`${c.base}/api/health did not answer JSON (Deployment Protection on?)`)]
  return [
    health.slack === 'ready' ? ok('the server has the Slack app keys') : fix('the server has no Slack app keys: put SLACK_CLIENT_ID and SLACK_CLIENT_SECRET on Vercel and redeploy'),
    health.events === 'ready' ? ok('the server has a Slack signing secret') : fix('the server has no SLACK_SIGNING_SECRET: put it on Vercel and redeploy'),
  ]
}

/** A made-up code: Slack checks the client first, so invalid_code means the id, secret and redirect are right. */
async function appCredentials(c: SlackCheck): Promise<Line> {
  if (!c.clientId || !c.clientSecret) return skip('SLACK_CLIENT_ID and SLACK_CLIENT_SECRET are not in apps/sev/.env: Basic Information > App Credentials')
  const redirect = `${c.base}/api/slack/callback`
  const body = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, code: 'smoke-test', redirect_uri: redirect })
  const answer = (await (await c.fetch(ACCESS_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })).json().catch(() => ({}))) as { error?: string }
  if (answer.error === 'invalid_code') return ok(`Slack accepts the app's client id and secret, and the redirect ${redirect}`)
  if (answer.error === 'invalid_client_id' || answer.error === 'bad_client_secret') return fix(`Slack refused the app credentials (${answer.error}): copy SLACK_CLIENT_ID and SLACK_CLIENT_SECRET again`)
  if (answer.error === 'bad_redirect_uri') return fix(`the app does not list ${redirect}: paste slack-manifest.yml on the App Manifest page again`)
  return fix(`unexpected answer from oauth.v2.access: ${answer.error ?? 'ok'}`)
}

/** A signed url_verification is answered only when .env's signing secret is the server's; an unsigned one must be refused. */
async function signingSecret(c: SlackCheck): Promise<Line[]> {
  if (!c.signingSecret) return [skip('SLACK_SIGNING_SECRET is not in apps/sev/.env: Basic Information > App Credentials')]
  const url = `${c.base}/api/slack/events`
  const challenge = `smoke-${Date.now()}`
  const raw = JSON.stringify({ token: 'smoke', challenge, type: 'url_verification' })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const started = performance.now()
  const response = await c.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Slack-Request-Timestamp': timestamp, 'X-Slack-Signature': slackSignature(c.signingSecret, timestamp, raw) }, body: raw })
  const ms = Math.round(performance.now() - started)
  const answer = (await response.json().catch(() => ({}))) as { challenge?: string }
  const lines: Line[] = []
  if (response.status === 200 && answer.challenge === challenge) lines.push(ok(`the signing secret in .env is the one the server uses (challenge answered in ${ms} ms${ms > 3000 ? ', over the 3 s Slack allows' : ''})`))
  else if (response.status === 401) lines.push(fix('the server refused the signature: SLACK_SIGNING_SECRET in .env is not the one on Vercel'))
  else if (response.status === 503) lines.push(fix('the server has no SLACK_SIGNING_SECRET (503): put it on Vercel and redeploy'))
  else lines.push(fix(`${url} answered ${response.status} without the challenge`))
  const unsigned = await c.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw })
  if (response.status === 200) lines.push(unsigned.status === 401 ? ok('an unsigned request is refused (401)') : fix(`an unsigned request got ${unsigned.status}, expected 401`))
  return lines
}

async function userToken(c: SlackCheck): Promise<Line[]> {
  if (!c.userToken) return [skip('SLACK_USER_TOKEN is not in apps/sev/.env (optional): OAuth & Permissions > Install to Workspace')]
  try {
    const me = await createSlackApi(c.userToken, c.fetch).authTest()
    const missing = missingScopes(me.scopes.join(','))
    return [ok(`the user token works: ${me.user} in ${me.team}`), missing.length === 0 ? ok('the token has every scope Sev needs') : fix(`the token lacks ${missing.join(', ')}: paste slack-manifest.yml again, then Install to Workspace again`)]
  } catch (error: unknown) {
    return [fix(`the user token: ${describe(error)}`)]
  }
}

/** Every Slack check, read-only, in order. */
export async function checkSlack(c: SlackCheck): Promise<Line[]> {
  return [...(await serverHealth(c)), await appCredentials(c), ...(await signingSecret(c)), ...(await userToken(c))]
}

/** What smoke:google says about a connected device whose token it cannot use. */
export function googleDeviceProblem(error: unknown, who: string): string {
  if (error instanceof SealMismatch) return `${who}: ${error.message}: put the SEV_TOKEN_KEY that Vercel has into apps/sev/.env, or connect Google again`
  return `${who}: ${describe(error)}`
}
