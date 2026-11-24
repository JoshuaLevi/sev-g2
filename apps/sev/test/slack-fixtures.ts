// Slack payloads in the shapes of Slack's own documentation (Events API envelope, message
// event and its subtypes, url_verification, oauth.v2.access for a user-only install).
// https://docs.slack.dev/apis/events-api/  https://docs.slack.dev/reference/events/message
import { slackSignature } from '../server/slack/verify'

export const TEAM = 'T0SEVTEAM1'
export const CHANNEL = 'C0INCFEED1'
export const OTHER_CHANNEL = 'C0RANDOM01'
export const WEARER = 'U0JOSHUA01'
export const MAYA = 'U0MAYASUP1'
export const DEV = 'U0DEVTEAM1'
export const SIGNING_SECRET = 'test-signing-secret-0123456789abcdef'
export const USER_TOKEN = 'xoxp-test-user-token-not-real-0001'

export const urlVerification = { token: 'Jhj5dZrVaK7ZwHHjRyZWjbDl', challenge: '3eZbrw1aBm2rZgRNFdxV2595E9CY3gmdALWMmHkvFXO7tYXAYM8P', type: 'url_verification' }

export function envelope(event: Record<string, unknown>, team = TEAM) {
  return {
    token: 'XXYYZZ',
    team_id: team,
    api_app_id: 'A0SEVAPP01',
    event,
    type: 'event_callback',
    authorizations: [{ enterprise_id: null, team_id: team, user_id: WEARER, is_bot: false, is_enterprise_install: false }],
    event_id: `Ev${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
    event_time: Math.floor(Number(event.ts ?? 0)),
    is_ext_shared_channel: false,
  }
}

export const message = (o: { ts: string; user?: string; text: string; channel?: string; thread_ts?: string; parent_user_id?: string; subtype?: string; bot_id?: string }) => ({
  type: 'message',
  channel: o.channel ?? CHANNEL,
  user: o.user ?? MAYA,
  text: o.text,
  ts: o.ts,
  event_ts: o.ts,
  channel_type: 'channel',
  ...(o.thread_ts ? { thread_ts: o.thread_ts, parent_user_id: o.parent_user_id } : {}),
  ...(o.subtype ? { subtype: o.subtype } : {}),
  ...(o.bot_id ? { bot_id: o.bot_id } : {}),
})

export const changed = (ts: string, text: string, user = MAYA) => ({ type: 'message', subtype: 'message_changed', hidden: true, channel: CHANNEL, ts: `${ts.split('.')[0]}.999999`, message: { type: 'message', user, text, ts, edited: { user, ts: `${ts.split('.')[0]}.999999` } } })
export const deleted = (ts: string) => ({ type: 'message', subtype: 'message_deleted', hidden: true, channel: CHANNEL, ts: `${ts.split('.')[0]}.888888`, deleted_ts: ts })

/** The headers Slack sends with a signed request. */
export function signed(body: string, nowMs: number, secret = SIGNING_SECRET, extra: Record<string, string> = {}): Record<string, string> {
  const timestamp = String(Math.floor(nowMs / 1000))
  return { 'Content-Type': 'application/json', 'X-Slack-Request-Timestamp': timestamp, 'X-Slack-Signature': slackSignature(secret, timestamp, body), ...extra }
}

export const oauthAccess = { ok: true, app_id: 'A0SEVAPP01', authed_user: { id: WEARER, scope: 'channels:history,groups:history,channels:read,groups:read,users:read,chat:write,reactions:write', access_token: USER_TOKEN, token_type: 'user' }, team: { id: TEAM, name: 'Forgewise Test' }, enterprise: null, is_enterprise_install: false }

export const user = (id: string, display: string) => ({ ok: true, user: { id, name: display.toLowerCase(), real_name: display, deleted: false, is_bot: false, tz: 'Europe/Amsterdam', profile: { display_name: display, real_name: display } } })

export const channelList = { ok: true, channels: [
  { id: CHANNEL, name: 'inc-price-feed', is_channel: true, is_private: false, is_archived: false, created: 1732370000 },
  { id: 'G0INCCHECK', name: 'inc-checkout', is_channel: true, is_private: true, is_archived: false, created: 1732300000 },
  { id: OTHER_CHANNEL, name: 'random', is_channel: true, is_private: false, is_archived: false, created: 1700000000 },
], response_metadata: { next_cursor: '' } }
