// "Connect Slack": OAuth v2 with user scopes only (https://docs.slack.dev/authentication/installing-with-oauth).
// The phone page shows a pairing code; /api/slack/connect redeems it in a normal browser and
// sends it to Slack; the callback swaps the code for the wearer's user token, encrypts it and
// keeps it on the server for that device. The token never reaches the glasses or the phone page.
import { randomToken } from '@headsup/server/pairing'
import type { Store } from '@headsup/server/store'
import { isAbort, ServiceError, withTimeout, type Fetch } from '../fetch'
import type { Sealer } from '../seal'
import { createSlackApi, displayName, slackWords, type SlackApi } from './api'

export const AUTHORIZE_URL = 'https://slack.com/oauth/v2/authorize'
export const ACCESS_URL = 'https://slack.com/api/oauth.v2.access'

/**
 * The minimum, each for one thing (SETUP.md and the connect page say the same):
 * - channels:history, groups:history: message events and one short backfill from the incident
 *   channels you follow (public and private). No im:history: DMs stay out of reach;
 * - channels:read, groups:read: list the channels you are in, and their members (stakeholders);
 * - users:read: show names instead of user ids;
 * - chat:write: post the update or reply you confirmed, as you;
 * - reactions:write: the :eyes: reaction from the lens menu.
 */
export const USER_SCOPES = ['channels:history', 'groups:history', 'channels:read', 'groups:read', 'users:read', 'chat:write', 'reactions:write'] as const

export const STATE_TTL_MS = 15 * 60_000

export interface SlackConfig {
  readonly clientId: string
  readonly clientSecret: string
  /** PUBLIC_URL + /api/slack/callback; must be listed in the Slack app (HTTPS). */
  readonly redirectUri: string
}

export interface SlackConnection {
  readonly teamId: string
  readonly team: string
  readonly userId: string
  readonly userName: string
  readonly scopes: readonly string[]
  /** The user token, AES-GCM sealed (seal.ts). */
  readonly token: string
  readonly connectedAt: number
  /** Set when Slack refused the token for good. */
  readonly problem: string | null
}

const connectionKey = (deviceId: string) => `sev:slack:${deviceId}`
const stateKey = (state: string) => `sev:slackstate:${state}`

export function authorizeUrl(config: SlackConfig, state: string): string {
  const params = new URLSearchParams({ client_id: config.clientId, user_scope: USER_SCOPES.join(','), redirect_uri: config.redirectUri, state })
  return `${AUTHORIZE_URL}?${params.toString()}`
}

/** Scopes this app needs that a grant lacks. */
export function missingScopes(granted: string): string[] {
  const have = granted.split(/[\s,]+/).filter(Boolean)
  return USER_SCOPES.filter((s) => !have.includes(s))
}

interface AccessAnswer {
  ok?: boolean
  error?: string
  team?: { id?: string; name?: string }
  authed_user?: { id?: string; scope?: string; access_token?: string; token_type?: string }
}

export interface SlackAuth {
  start(deviceId: string): Promise<string>
  finish(code: string, state: string): Promise<{ deviceId: string; connection: SlackConnection }>
  connection(deviceId: string): Promise<SlackConnection | null>
  /** The Web API as this device's wearer, or null when Slack is not connected. */
  api(deviceId: string): Promise<{ api: SlackApi; connection: SlackConnection } | null>
  markProblem(deviceId: string, problem: string): Promise<void>
  disconnect(deviceId: string): Promise<void>
}

export function createSlackAuth(config: SlackConfig, store: Store, sealer: Sealer, now: () => number, fetcher: Fetch): SlackAuth {
  async function exchange(code: string): Promise<AccessAnswer> {
    try {
      return await withTimeout(15_000, async (signal) => {
        const body = new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: config.redirectUri })
        const response = await fetcher(ACCESS_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), signal })
        return ((await response.json().catch(() => ({}))) as AccessAnswer) ?? {}
      })
    } catch (error: unknown) {
      throw new ServiceError('Slack', 0, isAbort(error) ? 'Slack sign-in did not answer' : 'Slack could not be reached')
    }
  }

  return {
    async start(deviceId) {
      const state = randomToken(16)
      await store.set(stateKey(state), { deviceId, expiresAt: now() + STATE_TTL_MS })
      return authorizeUrl(config, state)
    },

    async finish(code, state) {
      const pending = await store.get<{ deviceId: string; expiresAt: number }>(stateKey(state))
      await store.delete(stateKey(state))
      if (!pending || pending.expiresAt < now()) throw new ServiceError('Slack', 400, 'This sign-in link expired. Start again with a fresh code from the phone page.')
      const answer = await exchange(code)
      const user = answer.authed_user
      if (!answer.ok || !user?.access_token || !user.id || !answer.team?.id) throw new ServiceError('Slack', 400, `Slack refused the sign-in (${answer.error ? slackWords(answer.error) : 'no user token'})`, answer.error ?? null)
      const missing = missingScopes(user.scope ?? '')
      if (missing.length > 0) throw new ServiceError('Slack', 400, `Please allow every permission on the Slack screen (missing: ${missing.join(', ')})`)
      const api = createSlackApi(user.access_token, fetcher)
      const name = await api.userInfo(user.id).then(displayName, () => user.id!)
      const connection: SlackConnection = { teamId: answer.team.id, team: answer.team.name ?? answer.team.id, userId: user.id, userName: name, scopes: (user.scope ?? '').split(',').filter(Boolean), token: sealer.seal(user.access_token), connectedAt: now(), problem: null }
      await store.set(connectionKey(pending.deviceId), connection)
      return { deviceId: pending.deviceId, connection }
    },

    connection: (deviceId) => store.get<SlackConnection>(connectionKey(deviceId)),

    async api(deviceId) {
      const connection = await store.get<SlackConnection>(connectionKey(deviceId))
      if (!connection) return null
      return { api: createSlackApi(sealer.open(connection.token), fetcher), connection }
    },

    async markProblem(deviceId, problem) {
      const connection = await store.get<SlackConnection>(connectionKey(deviceId))
      if (connection) await store.set(connectionKey(deviceId), { ...connection, problem })
    },

    async disconnect(deviceId) {
      const connection = await store.get<SlackConnection>(connectionKey(deviceId))
      await store.delete(connectionKey(deviceId))
      if (!connection) return
      // Best effort: auth.revoke ends the token at Slack; the local copy is gone either way.
      await createSlackApi(sealer.open(connection.token), fetcher).revoke().catch(() => undefined)
    },
  }
}
