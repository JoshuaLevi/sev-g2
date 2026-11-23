// Hono helpers shared by the app servers: CORS for the glasses origins, JSON errors that
// never leak secrets, device authentication from the bearer secret.
import type { Context, MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'
import { bearer, type Device, type Pairing } from './pairing'

/**
 * The Even app serves a package from 127.0.0.1 on a changing port; the simulator and the
 * dev server from localhost. Extra origins (a deployed phone page) come from ALLOWED_ORIGINS.
 */
export function isAllowedOrigin(origin: string, extra: readonly string[] = []): boolean {
  if (extra.includes(origin)) return true
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) || /^http:\/\/192\.168\.\d+\.\d+(:\d+)?$/.test(origin)
}

export function glassesCors(extraOrigins: readonly string[] = []): MiddlewareHandler {
  return cors({ origin: (origin) => (origin && isAllowedOrigin(origin, extraOrigins) ? origin : null), allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], maxAge: 600 })
}

export function jsonError(c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503, message: string) {
  return c.json({ ok: false, error: message }, status)
}

export type DeviceVars = { device: Device }

/** Rejects requests without a known device secret; puts the device on the context. */
export function requireDevice(pairing: Pairing): MiddlewareHandler<{ Variables: DeviceVars }> {
  return async (c, next) => {
    const device = await pairing.authenticate(bearer(c.req.header('Authorization')))
    if (!device) return jsonError(c, 401, 'unknown device: pair the glasses again')
    c.set('device', device)
    await next()
  }
}
