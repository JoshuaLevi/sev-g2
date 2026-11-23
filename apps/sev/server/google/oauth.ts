// Google sign-in on a normal browser page (Google refuses the Even app's WebView). Copied from
// apps/work/server/google/oauth.ts (Cue) with three changes: Sev's three scopes, the refresh
// and access tokens sealed with SEV_TOKEN_KEY before they reach the store, and Sev's own store
// keys. The phone page shows a pairing code; /api/google/connect redeems it and sends the
// browser to Google; the callback keeps the tokens for that device. Tokens never leave the server.
import type { Store } from '@headsup/server/store'
import { randomToken } from '@headsup/server/pairing'
import { isAbort, realFetch, ServiceError, withTimeout, type Fetch } from '../fetch'
import type { Sealer } from '../seal'

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'

/**
 * The minimum, each for one thing (SETUP.md and the connect page say the same):
 * - drive.file: create the postmortem draft as a Google Doc; Sev sees only files it made;
 * - calendar.freebusy: when you are busy in the next three working days (no titles, no people);
 * - calendar.events.owned: create the review slot on your own calendar, no invitations.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
] as const

export type Scope = (typeof SCOPES)[number]

/** The short name Google shows in errors and the lens: "drive.file". */
export const scopeName = (scope: string): string => scope.split('/').pop() ?? scope

/** Scopes this app needs that a grant lacks. An empty grant string means Google did not say, so nothing is flagged. */
export function missingScopes(granted: string): Scope[] {
  if (!granted.trim()) return []
  const have = granted.split(/\s+/)
  return SCOPES.filter((s) => !have.includes(s))
}

export const STATE_TTL_MS = 15 * 60_000
/** Refresh a little before Google's expiry. */
const EARLY_MS = 60_000

export interface GoogleConfig {
  readonly clientId: string
  readonly clientSecret: string
  /** PUBLIC_URL + /api/google/callback; must match the OAuth client exactly. */
  readonly redirectUri: string
}

export interface GoogleTokens {
  readonly refreshToken: string
  readonly accessToken: string
  readonly expiresAt: number
  readonly scope: string
  readonly email: string | null
  readonly connectedAt: number
  /** Set when a refresh failed for good (revoked, or the 7-day Testing limit). */
  readonly error: string | null
}

const tokenKey = (deviceId: string) => `sev:google:${deviceId}`
const stateKey = (state: string) => `sev:googlestate:${state}`

export function authUrl(config: GoogleConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    // Always ask again so Google hands out a refresh token, also on a second connect.
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  return `${AUTH_URL}?${params.toString()}`
}

interface TokenAnswer {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  error?: string
  error_description?: string
}

async function postToken(fetcher: Fetch, form: Record<string, string>): Promise<TokenAnswer & { status: number }> {
  try {
    return await withTimeout(15_000, async (signal) => {
      const response = await fetcher(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(), signal })
      const body = (await response.json().catch(() => ({}))) as TokenAnswer
      return { ...body, status: response.status }
    })
  } catch (error: unknown) {
    throw new ServiceError('Google', 0, isAbort(error) ? 'Google sign-in did not answer' : 'Google could not be reached')
  }
}

export interface GoogleAuth {
  /** Where to send the browser for this device. */
  start(deviceId: string): Promise<string>
  /** Handles the callback; returns the device that is now connected. */
  finish(code: string, state: string): Promise<string>
  /** A valid access token, refreshed when needed; null when the device never connected. */
  accessToken(deviceId: string): Promise<string | null>
  tokens(deviceId: string): Promise<GoogleTokens | null>
  setEmail(deviceId: string, email: string): Promise<void>
  disconnect(deviceId: string): Promise<void>
}

export function createGoogleAuth(config: GoogleConfig, store: Store, sealer: Sealer, now: () => number, fetcher: Fetch = realFetch): GoogleAuth {
  /** Tokens are sealed at rest: a store row alone opens nothing. */
  async function save(deviceId: string, tokens: GoogleTokens): Promise<void> {
    await store.set(tokenKey(deviceId), { ...tokens, refreshToken: sealer.seal(tokens.refreshToken), accessToken: sealer.seal(tokens.accessToken) })
  }
  async function load(deviceId: string): Promise<GoogleTokens | null> {
    const saved = await store.get<GoogleTokens>(tokenKey(deviceId))
    return saved ? { ...saved, refreshToken: sealer.open(saved.refreshToken), accessToken: sealer.open(saved.accessToken) } : null
  }

  return {
    async start(deviceId) {
      const state = randomToken(16)
      await store.set(stateKey(state), { deviceId, expiresAt: now() + STATE_TTL_MS })
      return authUrl(config, state)
    },

    async finish(code, state) {
      const pending = await store.get<{ deviceId: string; expiresAt: number }>(stateKey(state))
      await store.delete(stateKey(state))
      if (!pending || pending.expiresAt < now()) throw new ServiceError('Google', 400, 'This sign-in link expired. Start again from the code on your glasses.')
      const answer = await postToken(fetcher, { code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: 'authorization_code' })
      if (!answer.access_token) throw new ServiceError('Google', answer.status, `Google refused the sign-in (${answer.error ?? answer.status})`)
      const previous = await load(pending.deviceId)
      const refreshToken = answer.refresh_token ?? previous?.refreshToken
      if (!refreshToken) throw new ServiceError('Google', 400, 'Google sent no refresh token. Remove the app at myaccount.google.com/permissions and connect again.')
      const granted = answer.scope ?? ''
      const missing = missingScopes(granted)
      if (missing.length > 0) throw new ServiceError('Google', 400, `Please allow every box on the Google screen (missing: ${missing.map(scopeName).join(', ')})`)
      await save(pending.deviceId, { refreshToken, accessToken: answer.access_token, expiresAt: now() + (answer.expires_in ?? 3600) * 1000, scope: granted, email: previous?.email ?? null, connectedAt: now(), error: null })
      return pending.deviceId
    },

    async accessToken(deviceId) {
      const tokens = await load(deviceId)
      if (!tokens) return null
      if (tokens.error) throw new ServiceError('Google', 401, tokens.error)
      if (tokens.expiresAt - EARLY_MS > now()) return tokens.accessToken
      const answer = await postToken(fetcher, { refresh_token: tokens.refreshToken, client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'refresh_token' })
      if (!answer.access_token) {
        if (answer.error === 'invalid_grant') {
          const error = 'Google sign-in expired or was removed. Connect Google again on the phone page.'
          await save(deviceId, { ...tokens, error })
          throw new ServiceError('Google', 401, error)
        }
        throw new ServiceError('Google', answer.status, `Google token refresh failed (${answer.error ?? answer.status})`)
      }
      await save(deviceId, { ...tokens, accessToken: answer.access_token, expiresAt: now() + (answer.expires_in ?? 3600) * 1000 })
      return answer.access_token
    },

    tokens: (deviceId) => load(deviceId),

    async setEmail(deviceId, email) {
      const tokens = await load(deviceId)
      if (tokens) await save(deviceId, { ...tokens, email })
    },

    async disconnect(deviceId) {
      const tokens = await load(deviceId).catch(() => null)
      await store.delete(tokenKey(deviceId))
      if (!tokens) return
      // Best effort: the local copy is gone either way.
      await withTimeout(10_000, (signal) => fetcher(`${REVOKE_URL}?token=${encodeURIComponent(tokens.refreshToken)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal })).catch(() => undefined)
    },
  }
}
