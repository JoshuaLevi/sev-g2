// Slack Web API calls with the wearer's user token (xoxp). Writes with a user token are made
// "as if by the user themselves" (docs.slack.dev/authentication/tokens). Every call has a
// timeout, and Slack's errors become words the lens can show; HTTP 429 carries Retry-After.
// The token never appears in an error, a log line or a test snapshot.
// Methods: https://docs.slack.dev/reference/methods
import { isAbort, ServiceError, withTimeout, type Fetch } from '../fetch'

export const SLACK_API = 'https://slack.com/api'
export const TIMEOUT_MS = 8000

/** Slack error codes in words for the lens and the phone page. */
const WORDS: Readonly<Record<string, string>> = {
  ratelimited: 'Slack said ratelimited',
  not_in_channel: 'You are not a member of that channel',
  channel_not_found: 'Slack cannot find that channel',
  is_archived: 'That channel is archived',
  msg_too_long: 'That message is too long for Slack',
  no_text: 'Nothing to post',
  invalid_auth: 'Slack refused the sign-in, connect Slack again',
  not_authed: 'Slack refused the sign-in, connect Slack again',
  token_revoked: 'Slack sign-in was revoked, connect Slack again',
  token_expired: 'Slack sign-in expired, connect Slack again',
  account_inactive: 'That Slack account is deactivated',
  missing_scope: 'Slack is missing a permission, connect Slack again',
  restricted_action: 'Your workspace does not allow posting there',
  already_reacted: 'Already reacted',
  invalid_name: 'Slack does not know that emoji',
  message_not_found: 'Slack cannot find that message',
  user_not_found: 'Slack cannot find that person',
  thread_not_found: 'Slack cannot find that thread',
  fatal_error: 'Slack had a problem, try again',
  internal_error: 'Slack had a problem, try again',
  service_unavailable: 'Slack is unavailable, try again',
}

/** Errors that mean the token is gone for good: the phone page asks to connect again. */
export const AUTH_ERRORS = new Set(['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'])

export const slackWords = (code: string): string => WORDS[code] ?? `Slack said ${code}`

type Params = Readonly<Record<string, string | number | boolean | undefined | null>>

export interface SlackChannel {
  readonly id: string
  readonly name: string
  readonly is_private?: boolean
  readonly is_archived?: boolean
  readonly created?: number
}

export interface SlackHistoryMessage {
  readonly type?: string
  readonly subtype?: string
  readonly ts: string
  readonly user?: string
  readonly bot_id?: string
  readonly text?: string
  readonly thread_ts?: string
  readonly parent_user_id?: string
  /** On a thread's parent in conversations.history: who replied in the thread (Slack lists up to five). */
  readonly reply_users?: readonly string[]
}

export interface SlackUser {
  readonly id: string
  readonly name?: string
  readonly real_name?: string
  readonly deleted?: boolean
  readonly is_bot?: boolean
  readonly is_admin?: boolean
  readonly is_owner?: boolean
  readonly is_primary_owner?: boolean
  readonly profile?: { readonly display_name?: string; readonly real_name?: string }
}

/** The name Slack shows: display name, else real name, else the handle. */
export function displayName(user: SlackUser): string {
  return user.profile?.display_name?.trim() || user.profile?.real_name?.trim() || user.real_name?.trim() || user.name?.trim() || user.id
}

export interface SlackApi {
  call<T extends { ok: boolean }>(method: string, params?: Params): Promise<T & { scopes: string[] }>
  authTest(): Promise<{ teamId: string; team: string; userId: string; user: string; scopes: string[] }>
  postMessage(channel: string, text: string, threadTs?: string | null): Promise<{ ts: string; channel: string }>
  addReaction(channel: string, ts: string, name: string): Promise<void>
  userChannels(): Promise<SlackChannel[]>
  history(channel: string, limit?: number): Promise<SlackHistoryMessage[]>
  userInfo(user: string): Promise<SlackUser>
  members(channel: string, limit?: number): Promise<string[]>
  revoke(): Promise<void>
}

export function createSlackApi(token: string, fetcher: Fetch, timeoutMs = TIMEOUT_MS): SlackApi {
  async function call<T extends { ok: boolean }>(method: string, params: Params = {}): Promise<T & { scopes: string[] }> {
    const form = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) form.set(k, String(v))
    let response: Response
    try {
      response = await withTimeout(timeoutMs, (signal) =>
        fetcher(`${SLACK_API}/${method}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: form.toString(), signal }),
      )
    } catch (error: unknown) {
      throw new ServiceError('Slack', 0, isAbort(error) ? 'Slack did not answer' : 'Slack could not be reached')
    }
    if (response.status === 429) {
      const wait = Number(response.headers.get('retry-after') ?? '')
      throw new ServiceError('Slack', 429, WORDS.ratelimited!, 'ratelimited', Number.isFinite(wait) && wait > 0 ? wait : null)
    }
    const body = (await response.json().catch(() => null)) as (T & { error?: string; needed?: string }) | null
    if (!body) throw new ServiceError('Slack', response.status, `Slack answered ${response.status}`)
    if (!body.ok) {
      const code = body.error ?? 'unknown_error'
      const status = AUTH_ERRORS.has(code) ? 401 : code === 'missing_scope' ? 403 : 400
      throw new ServiceError('Slack', status, code === 'missing_scope' && body.needed ? `Slack is missing the ${body.needed} permission, connect Slack again` : slackWords(code), code)
    }
    const scopes = (response.headers.get('x-oauth-scopes') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    return { ...body, scopes }
  }

  return {
    call,
    async authTest() {
      const r = await call<{ ok: boolean; team_id?: string; team?: string; user_id?: string; user?: string }>('auth.test')
      return { teamId: r.team_id ?? '', team: r.team ?? '', userId: r.user_id ?? '', user: r.user ?? '', scopes: r.scopes }
    },
    async postMessage(channel, text, threadTs) {
      // unfurl off: an incident update should not grow a preview of every link in it.
      const r = await call<{ ok: boolean; ts?: string; channel?: string }>('chat.postMessage', { channel, text, thread_ts: threadTs ?? undefined, unfurl_links: false, unfurl_media: false })
      return { ts: r.ts ?? '', channel: r.channel ?? channel }
    },
    async addReaction(channel, ts, name) {
      try {
        await call('reactions.add', { channel, timestamp: ts, name })
      } catch (error: unknown) {
        if (error instanceof ServiceError && error.code === 'already_reacted') return
        throw error
      }
    },
    async userChannels() {
      const out: SlackChannel[] = []
      let cursor: string | undefined
      // At most three pages of 200: an incident channel is one you are in, so this is plenty.
      for (let page = 0; page < 3; page += 1) {
        const r = await call<{ ok: boolean; channels?: SlackChannel[]; response_metadata?: { next_cursor?: string } }>('users.conversations', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200, cursor })
        out.push(...(r.channels ?? []))
        cursor = r.response_metadata?.next_cursor || undefined
        if (!cursor) break
      }
      return out
    },
    async history(channel, limit = 15) {
      const r = await call<{ ok: boolean; messages?: SlackHistoryMessage[] }>('conversations.history', { channel, limit })
      return r.messages ?? []
    },
    async userInfo(user) {
      const r = await call<{ ok: boolean; user?: SlackUser }>('users.info', { user })
      if (!r.user) throw new ServiceError('Slack', 404, WORDS.user_not_found!, 'user_not_found')
      return r.user
    },
    async members(channel, limit = 100) {
      const r = await call<{ ok: boolean; members?: string[] }>('conversations.members', { channel, limit })
      return r.members ?? []
    },
    async revoke() {
      await call('auth.revoke')
    },
  }
}
