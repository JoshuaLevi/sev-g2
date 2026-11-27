// Sev backend: one Hono app, run locally by server/dev.ts and on Vercel by server/vercel-entry.ts.
import { Hono } from 'hono'
import { accessRoutes, createAccessGate, limitNewDevices, requireAccess } from '@headsup/server/access'
import { glassesCors, jsonError, requireDevice, type DeviceVars } from '@headsup/server/http'
import { createPairing } from '@headsup/server/pairing'
import type { Store } from '@headsup/server/store'
import { realFetch, type Fetch } from './fetch'
import { homePage } from './home-page'
import { PRIVACY_PATH, privacyPage } from './privacy-page'
import { sealKey } from './seal'
import { serveSiteAssets } from './site/assets'
import { SITE_CSP } from './site/page'
import { SUPPORT_PATH, supportPage } from './support-page'
import { deviceRoutes } from './routes/device'
import { publicRoutes } from './routes/public'
import { createServices, type Services } from './services'

export interface ServerDeps {
  readonly store: Store
  readonly env: Readonly<Record<string, string | undefined>>
  readonly now: () => number
  /** Every outside call goes through this; tests pass a fake. */
  readonly fetch?: Fetch
  readonly log?: (message: string) => void
}

export function createApp(deps: ServerDeps): Hono<{ Variables: DeviceVars }> & { services: Services } {
  const pairing = createPairing(deps.store)
  const gate = createAccessGate(deps.store, deps.env, deps.now)
  const log = deps.log ?? ((message: string) => console.info(`[sev] ${message}`))
  const services = createServices(deps.env, deps.store, deps.now, deps.fetch ?? realFetch)
  const extraOrigins = (deps.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const app = new Hono<{ Variables: DeviceVars }>()
  app.use('*', glassesCors(extraOrigins))
  // Every page (home, support, privacy, the sign-in pages) loads only this server's fonts and images, and no script.
  app.use('*', async (c, next) => {
    await next()
    if (c.res.headers.get('content-type')?.startsWith('text/html')) {
      c.res.headers.set('Content-Security-Policy', SITE_CSP)
      c.res.headers.set('X-Content-Type-Options', 'nosniff')
    }
  })
  app.get('/api/health', async (c) => c.json({ ok: true, app: 'sev', access: gate.health(), slack: services.slack ? 'ready' : 'off', events: services.signingSecret ? 'ready' : 'off', google: services.google ? 'ready' : 'off', ai: services.ai ? 'ready' : 'off', aiBudget: await services.aiBudget() }))
  app.get('/', (c) => c.html(homePage({ readmeUrl: deps.env.SEV_README_URL, supportUrl: deps.env.SEV_SUPPORT_URL, videoUrl: deps.env.SEV_SETUP_VIDEO_URL })))
  app.get(PRIVACY_PATH, (c) => c.html(privacyPage({ encrypted: sealKey(deps.env.SEV_TOKEN_KEY).key !== null, contact: deps.env.PRIVACY_CONTACT?.trim() || null })))
  app.get(SUPPORT_PATH, (c) => c.html(supportPage({ supportUrl: deps.env.SEV_SUPPORT_URL })))
  serveSiteAssets(app)
  app.post('/api/devices', limitNewDevices(deps.store, deps.now), async (c) => c.json(await pairing.register(deps.now())))
  app.route('/', publicRoutes({ services, pairing, now: deps.now, log }))
  app.use('/api/me/*', requireDevice(pairing))
  // Every device route reads Slack data or spends a key (Slack, Google, OpenRouter).
  app.use('/api/me/*', requireAccess(gate))
  app.route('/', accessRoutes(gate))
  app.route('/', deviceRoutes({ services, pairing, now: deps.now, log }))
  app.notFound((c) => jsonError(c, 404, 'not found'))
  app.onError((error, c) => {
    console.error('[sev] server error', error instanceof Error ? error.name : 'unknown')
    return jsonError(c, 500, 'server error')
  })
  return Object.assign(app, { services })
}
