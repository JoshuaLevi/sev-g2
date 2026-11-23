// Device routes: behind requireDevice and the access code (requireAccess), under /api/me/*.
// The glasses poll /api/me/now every 3 to 5 s; the phone page reads /api/me/status.
import { Hono, type Context } from 'hono'
import type { DeviceVars } from '@headsup/server/http'
import { NOTHING_HEARD } from '@headsup/server/openrouter'
import type { Pairing } from '@headsup/server/pairing'
import { applySettings } from '../../shared/settings'
import type { GoogleStatus, PairCode, SlackStatus, StatusView } from '../../shared/types'
import { describe, Refusal } from '../errors'
import { ServiceError } from '../fetch'
import * as incidents from '../incidents'
import type { Services } from '../services'

export interface DeviceDeps {
  readonly services: Services
  readonly pairing: Pairing
  readonly now: () => number
  readonly log: (message: string) => void
}

type C = Context<{ Variables: DeviceVars }>

/** A spoken update: up to about 60 s of 16 kHz audio. */
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024
/** A quarter second of 16 kHz 16-bit audio plus the WAV header. */
export const MIN_AUDIO_BYTES = 8044

export function fail(c: C, error: unknown) {
  const message = describe(error)
  if (error instanceof Refusal) return c.json({ ok: false, error: message }, error.status)
  if (error instanceof ServiceError) {
    if (error.retryAfter) c.header('Retry-After', String(error.retryAfter))
    return c.json({ ok: false, error: message, code: error.code }, error.status === 429 ? 429 : error.status === 401 || error.status === 403 ? 409 : 502)
  }
  console.error('[sev] device route failed', error instanceof Error ? error.name : 'unknown')
  return c.json({ ok: false, error: message }, 500)
}

async function body(c: C): Promise<Record<string, unknown>> {
  return ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
}

export function deviceRoutes(deps: DeviceDeps) {
  const app = new Hono<{ Variables: DeviceVars }>()
  const { services } = deps
  const ctx = (c: C): incidents.Ctx => ({ services, deviceId: c.get('device').id, now: deps.now(), log: deps.log })
  const handle = (run: (c: C) => Promise<unknown>) => async (c: C) => {
    try {
      return c.json((await run(c)) ?? { ok: true })
    } catch (error: unknown) {
      return fail(c, error)
    }
  }

  app.get('/api/me/status', handle(async (c) => {
    const deviceId = c.get('device').id
    const connection = await services.slack?.connection(deviceId)
    const slack: SlackStatus = !services.slack
      ? { state: 'off', team: null, user: null, scopes: [], problem: services.slackProblem }
      : !connection
        ? { state: 'not-connected', team: null, user: null, scopes: [], problem: null }
        : { state: connection.problem ? 'error' : 'ready', team: connection.team, user: connection.userName, scopes: connection.scopes, problem: connection.problem }
    const tokens = services.google ? await services.google.tokens(deviceId).catch(() => null) : null
    const google: GoogleStatus = !services.google ? { state: 'off', email: null, problem: 'the server has no Google client' } : !tokens ? { state: 'not-connected', email: null, problem: null } : { state: tokens.error ? 'error' : 'ready', email: tokens.email, problem: tokens.error }
    const view: StatusView = { demo: false, slack, google, ai: services.ai !== null, settings: await services.records.settings(deviceId), session: await services.records.session(deviceId) }
    return view
  }))

  app.post('/api/me/code', handle(async (c) => {
    const { code, expiresAt } = await deps.pairing.newCode(c.get('device').id, deps.now())
    const base = services.publicUrl
    const view: PairCode = { code, expiresAt, slackUrl: base ? `${base}/api/slack/connect?code=${code}` : null, googleUrl: base ? `${base}/api/google/connect?code=${code}` : null }
    return view
  }))

  app.put('/api/me/settings', handle(async (c) => {
    const deviceId = c.get('device').id
    const change = await body(c)
    await incidents.checkAdminSwitch(ctx(c), change)
    const result = applySettings(await services.records.settings(deviceId), change)
    if (!result.ok) throw new Refusal(result.error, 400)
    await services.records.saveSettings(deviceId, result.settings)
    return { ok: true, settings: result.settings }
  }))

  app.get('/api/me/channels', handle(async (c) => ({ channels: await incidents.listChannels(ctx(c)) })))
  app.get('/api/me/members', handle(async (c) => ({ members: await incidents.members(ctx(c), c.req.query('channel')) })))
  app.post('/api/me/session', handle(async (c) => {
    const b = await body(c)
    return { session: await incidents.startSession(ctx(c), b.channelId, b.notice) }
  }))
  app.get('/api/me/now', handle((c) => incidents.nowView(ctx(c))))
  app.post('/api/me/post', handle(async (c) => incidents.post(ctx(c), await body(c))))
  app.post('/api/me/react', handle(async (c) => incidents.react(ctx(c), (await body(c)).ts)))
  app.post('/api/me/incident-status', handle(async (c) => ({ session: await incidents.setStatus(ctx(c), (await body(c)).status) })))
  app.post('/api/me/cadence', handle(async (c) => ({ session: await incidents.setCadence(ctx(c), (await body(c)).minutes) })))
  app.post('/api/me/skip', handle(async (c) => ({ session: await incidents.skip(ctx(c), (await body(c)).cardId) })))
  app.post('/api/me/draft', handle(async (c) => {
    const b = await body(c)
    return incidents.draft(ctx(c), b.text, b.mode)
  }))
  app.post('/api/me/resolve', handle(async (c) => incidents.resolve(ctx(c), await body(c))))
  app.post('/api/me/end', handle(async (c) => incidents.endCurrent(ctx(c))))
  app.delete('/api/me/data', handle(async (c) => incidents.deleteData(ctx(c))))
  app.post('/api/me/slack/disconnect', handle(async (c) => services.slack?.disconnect(c.get('device').id)))
  app.post('/api/me/google/disconnect', handle(async (c) => services.google?.disconnect(c.get('device').id)))

  // Audio is never kept: the WAV goes to the transcript call and is dropped.
  app.post('/api/me/transcribe', async (c) => {
    try {
      const length = Number(c.req.header('content-length') ?? '0')
      if (length > MAX_AUDIO_BYTES) throw new Refusal('That recording is too long', 400)
      const bytes = new Uint8Array(await c.req.arrayBuffer())
      if (bytes.length > MAX_AUDIO_BYTES) throw new Refusal('That recording is too long', 400)
      if (bytes.length < MIN_AUDIO_BYTES) return c.json({ text: null, nothingHeard: true, message: NOTHING_HEARD })
      const heard = await incidents.transcribe(ctx(c), bytes)
      return c.json({ ...heard, message: heard.nothingHeard ? NOTHING_HEARD : null })
    } catch (error: unknown) {
      return fail(c, error)
    }
  })

  return app
}
