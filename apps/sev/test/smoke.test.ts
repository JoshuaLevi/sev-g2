// smoke:slack, read-only against the deployed server: the server has the Slack keys, Slack
// accepts the app's client id and secret, the signing secret in .env is the server's (a signed
// challenge is answered, an unsigned one refused), and the user token's scopes. Faked HTTP.
import { describe, expect, it } from 'vitest'
import { checkSlack, googleDeviceProblem } from '../scripts/smoke-lib'
import { SealMismatch } from '../server/seal'
import { slackSignature } from '../server/slack/verify'
import { fakeHttp, slackOk } from './fake-http'

const BASE = 'https://headsup-sev.vercel.app'
const SECRET = 'signing-secret-0123456789abcdef'
const keys = { clientId: '1111.2222', clientSecret: 'client-secret-0123', signingSecret: SECRET }

function server(o: { health?: Record<string, string>; serverSecret?: string | null } = {}) {
  const http = fakeHttp()
  http.on(`${BASE}/api/health`, { json: { ok: true, app: 'sev', slack: 'ready', events: 'ready', ...o.health } })
  http.on('slack.com/api/oauth.v2.access', { json: { ok: false, error: 'invalid_code' } })
  http.on(`${BASE}/api/slack/events`, (call) => {
    const secret = o.serverSecret === undefined ? SECRET : o.serverSecret
    if (!secret) return { status: 503, json: { ok: false } }
    const ts = call.headers['x-slack-request-timestamp']
    if (!ts || call.headers['x-slack-signature'] !== slackSignature(secret, ts, call.body)) return { status: 401, json: { ok: false } }
    return { json: { challenge: (JSON.parse(call.body) as { challenge: string }).challenge } }
  })
  http.on('slack.com/api/auth.test', () => slackOk({ user: 'joshua', team: 'Forgewise', user_id: 'U1', team_id: 'T1' }))
  return http
}
const levels = (lines: Array<{ level: string }>) => lines.map((l) => l.level)

describe('smoke:slack', () => {
  it('all good: every line ok, and only reads (no chat.postMessage)', async () => {
    const http = server()
    const lines = await checkSlack({ base: BASE, ...keys, userToken: 'xoxp-test', fetch: http.fetch })
    expect(levels(lines).filter((l) => l !== 'ok')).toEqual([])
    expect(lines.map((l) => l.text).join('\n')).toContain('the signing secret in .env is the one the server uses')
    expect(http.to('chat.postMessage')).toHaveLength(0)
    expect(new URLSearchParams(http.to('oauth.v2.access')[0]!.body).get('redirect_uri')).toBe(`${BASE}/api/slack/callback`)
  })

  it('a signing secret that differs from the server says so', async () => {
    const lines = await checkSlack({ base: BASE, ...keys, fetch: server({ serverSecret: 'another-secret-on-vercel' }).fetch })
    expect(lines.find((l) => l.level === 'FIX')?.text).toBe('the server refused the signature: SLACK_SIGNING_SECRET in .env is not the one on Vercel')
  })

  it('a server without the Slack keys says what to set', async () => {
    const lines = await checkSlack({ base: BASE, ...keys, fetch: server({ health: { slack: 'off', events: 'off' }, serverSecret: null }).fetch })
    expect(lines.filter((l) => l.level === 'FIX').map((l) => l.text)).toEqual([
      'the server has no Slack app keys: put SLACK_CLIENT_ID and SLACK_CLIENT_SECRET on Vercel and redeploy',
      'the server has no SLACK_SIGNING_SECRET: put it on Vercel and redeploy',
      'the server has no SLACK_SIGNING_SECRET (503): put it on Vercel and redeploy',
    ])
  })

  it('wrong app credentials and a missing redirect URL are named', async () => {
    const http = server()
    http.on('slack.com/api/oauth.v2.access', { json: { ok: false, error: 'bad_client_secret' } })
    expect((await checkSlack({ base: BASE, ...keys, fetch: http.fetch })).find((l) => l.level === 'FIX')?.text).toBe('Slack refused the app credentials (bad_client_secret): copy SLACK_CLIENT_ID and SLACK_CLIENT_SECRET again')
    http.on('slack.com/api/oauth.v2.access', { json: { ok: false, error: 'bad_redirect_uri' } })
    expect((await checkSlack({ base: BASE, ...keys, fetch: http.fetch })).find((l) => l.level === 'FIX')?.text).toBe(`the app does not list ${BASE}/api/slack/callback: paste slack-manifest.yml on the App Manifest page again`)
  })

  it('without the values in .env it says which ones to copy, and checks nothing it cannot', async () => {
    const lines = await checkSlack({ base: BASE, fetch: server().fetch })
    expect(lines.filter((l) => l.level === '--').map((l) => l.text)).toEqual([
      'SLACK_CLIENT_ID and SLACK_CLIENT_SECRET are not in apps/sev/.env: Basic Information > App Credentials',
      'SLACK_SIGNING_SECRET is not in apps/sev/.env: Basic Information > App Credentials',
      'SLACK_USER_TOKEN is not in apps/sev/.env (optional): OAuth & Permissions > Install to Workspace',
    ])
  })
})

describe('smoke:google', () => {
  it('a token sealed under another key says exactly that', () => {
    expect(googleDeviceProblem(new SealMismatch(), 'device ab12...')).toBe('device ab12...: token sealed with a different SEV_TOKEN_KEY: put the SEV_TOKEN_KEY that Vercel has into apps/sev/.env, or connect Google again')
  })
})
