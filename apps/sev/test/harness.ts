// The Sev server in memory with faked Slack, Google and OpenRouter: register a device,
// connect Slack through the real OAuth routes, deliver signed Slack events.
import { memoryStore } from '@headsup/server/store'
import { createApp } from '../server/app'
import { completion, fakeHttp, slackOk, type FakeHttp } from './fake-http'
import { channelList, CHANNEL, DEV, envelope, MAYA, oauthAccess, signed, user, WEARER } from './slack-fixtures'

export const FULL_ENV = {
  SLACK_CLIENT_ID: '1111.2222',
  SLACK_CLIENT_SECRET: 'slack-client-secret-0123456789',
  SLACK_SIGNING_SECRET: 'test-signing-secret-0123456789abcdef',
  SEV_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
  PUBLIC_URL: 'https://sev.example.test',
  OPENROUTER_API_KEY: 'sk-or-test-key-0123456789',
  GOOGLE_CLIENT_ID: 'google-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'google-client-secret-0123456789',
}

/** 23 Nov 2026 14:00 in Amsterdam (13:00 UTC), a Monday. */
export const START = Date.UTC(2026, 10, 23, 13, 0, 0)

export const slackTs = (ms: number, n = 100) => `${Math.floor(ms / 1000)}.${String(n).padStart(6, '0')}`

export async function setup(env: Record<string, string> = FULL_ENV) {
  const clock = { now: START }
  const http: FakeHttp = fakeHttp()
  const logs: string[] = []
  const store = memoryStore()
  // Defaults for Slack; tests override what they need (the last route wins).
  http.on('slack.com/api/users.info', (call) => {
    const id = new URLSearchParams(call.body).get('user')
    const names: Record<string, string> = { [WEARER]: 'Joshua', [MAYA]: 'Maya', [DEV]: 'Dev' }
    const found = id ? names[id] : undefined
    return found ? slackOk(user(id!, found)) : slackOk({ ok: false, error: 'user_not_found' })
  })
  http.on('slack.com/api/oauth.v2.access', { json: oauthAccess })
  http.on('slack.com/api/users.conversations', () => slackOk(channelList))
  http.on('slack.com/api/conversations.history', () => slackOk({ messages: [], has_more: false }))
  let posted = 0
  http.on('slack.com/api/chat.postMessage', (call) => {
    posted += 1
    const p = new URLSearchParams(call.body)
    return slackOk({ channel: p.get('channel'), ts: slackTs(clock.now, 500 + posted), message: { text: p.get('text'), user: WEARER } })
  })
  http.on('slack.com/api/reactions.add', () => slackOk())
  http.on('openrouter.ai', completion('{"status":"identified","impact":"","action":"Bad config on the price feed, rolling back","nextUpdateMinutes":15}'))
  const app = createApp({ store, env, now: () => clock.now, fetch: http.fetch, log: (m) => logs.push(m) })
  const reg = (await (await app.request('/api/devices', { method: 'POST' })).json()) as { deviceId: string; secret: string }
  const auth = { Authorization: `Bearer ${reg.secret}` }
  const get = (path: string) => app.request(path, { headers: auth })
  const post = (path: string, body: unknown = {}) => app.request(path, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const put = (path: string, body: unknown = {}) => app.request(path, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  /** The whole sign-in: a pairing code, the connect form, Slack's redirect back with a code. */
  async function connectSlack(): Promise<Response> {
    const { code } = (await (await post('/api/me/code')).json()) as { code: string }
    const redirect = await app.request('/api/slack/connect', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `code=${code}` })
    const location = redirect.headers.get('location') ?? ''
    const state = new URL(location).searchParams.get('state') ?? ''
    return app.request(`/api/slack/callback?code=slack-oauth-code&state=${state}`)
  }

  /** Delivers one event the way Slack does: signed raw body. */
  async function event(e: Record<string, unknown>, headers: Record<string, string> = {}, team?: string): Promise<Response> {
    const body = JSON.stringify(envelope(e, team))
    return app.request('/api/slack/events', { method: 'POST', headers: signed(body, clock.now, env.SLACK_SIGNING_SECRET ?? 'none', headers), body })
  }

  async function follow(channelId = CHANNEL, notice = false): Promise<Response> {
    return post('/api/me/session', { channelId, notice })
  }

  return { app, http, logs, store, clock, device: reg.deviceId, secret: reg.secret, get, post, put, connectSlack, event, follow, env }
}

export type Harness = Awaited<ReturnType<typeof setup>>
