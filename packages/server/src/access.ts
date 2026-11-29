// The access code per deployment. Anyone can install an app or call the API and register a
// device, so the device secret alone does not stop a stranger from spending the server's keys
// (OpenRouter, Binance testnet, Notion, Telegram) or reading user data. A device must also be
// admitted once with ACCESS_CODE, typed on its phone page. The server compares in constant
// time, limits wrong tries per IP and per device, and keeps only a fingerprint of the code.
//
//   on the Mac, no ACCESS_CODE   open: everything works as before, with a warning in the log
//   ACCESS_CODE set              every device route needs an admitted device
//   on Vercel, no valid code     locked: every device route answers 503, /api/health says why
//   JURY_ACCESS_CODE (optional)  a second code of at least 12 characters, for the jury; removing it
//                                drops only the devices it admitted
import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import type { Env } from './env'
import { jsonError, type DeviceVars } from './http'
import type { Store } from './store'

export const ACCESS_CODE_MIN_LENGTH = 12
/** A typed code longer than this is wrong without a compare (and the body stays small). */
export const MAX_TYPED_LENGTH = 256
export const MAX_WRONG_TRIES = 5
export const WRONG_TRIES_WINDOW_MS = 15 * 60_000
/** Behind requireDevice, never behind requireAccess: the place a device gets admitted. */
export const ACCESS_PATH = '/api/me/access'

/** What a refused device shows, on the lens and on the phone page. */
export const ACCESS_NEEDED = 'Enter the access code on the phone page'
/** Fits one lens line; the reason is in /api/health and the server log. */
export const ACCESS_LOCKED = 'Server locked: set ACCESS_CODE (see SETUP.md)'
export const WRONG_CODE = 'That access code is not right'
export const TOO_MANY_TRIES = 'Too many wrong codes. Wait 15 minutes and try again'
export const EMPTY_CODE = 'Type the access code'

export interface AccessRule {
  readonly kind: 'open' | 'code' | 'locked'
  /** Why the server is locked; never the code. */
  readonly problem: string | null
  /** The one line the server logs at start, or null. */
  readonly warning: string | null
}

/** The rule for this environment. Fails closed on Vercel (VERCEL is set on every Vercel deployment). */
export function accessRule(env: Env): AccessRule {
  const code = env.ACCESS_CODE?.trim() ?? ''
  const onVercel = Boolean(env.VERCEL?.trim())
  const problem = code === '' ? 'ACCESS_CODE is not set' : code.length < ACCESS_CODE_MIN_LENGTH ? `ACCESS_CODE is shorter than ${ACCESS_CODE_MIN_LENGTH} characters` : null
  if (onVercel && problem) return { kind: 'locked', problem, warning: `access: locked, ${problem}; every device route answers 503 until it is fixed (see SETUP.md)` }
  if (code === '') return { kind: 'open', problem: null, warning: 'access: ACCESS_CODE is not set, so every device that registers may use this server (fine on the Mac; Vercel refuses to run without one)' }
  return { kind: 'code', problem: null, warning: problem ? `access: ${problem}; Vercel would refuse it` : null }
}

/** The one-line start-up notice for the server log (never the code), or null when all is well. */
export function accessNotice(env: Env): string | null {
  return accessRule(env).warning
}

const sha256 = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest()

/** Same text or not, in constant time: both sides are hashed first, so the length leaks nothing either. */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b))
}

/** The caller's IP: Vercel sets x-real-ip and x-forwarded-for itself; locally it is the Mac. */
export function clientAddress(c: { readonly req: { header(name: string): string | undefined } }): string {
  return c.req.header('x-real-ip')?.trim() || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
}

export const MAX_NEW_DEVICES = 20
export const NEW_DEVICES_WINDOW_MS = 60 * 60_000
export const TOO_MANY_DEVICES = 'Too many new devices from this network. Wait an hour and try again'

/**
 * POST /api/devices stays open (a fresh install has no secret yet), so this caps it per IP:
 * without a cap anyone could fill the store with devices. Counted in the store (every Vercel
 * instance sees it) and per instance (a parallel burst cannot pass the read-then-write check).
 * Requests without a proxy header come from the Mac or the local network and are not limited,
 * so simulator runs keep working. The address is kept only as a short hash.
 */
export function limitNewDevices(store: Store, now: () => number, max = MAX_NEW_DEVICES, windowMs = NEW_DEVICES_WINDOW_MS): MiddlewareHandler {
  const burst = instanceTries(now, max, windowMs)
  const counted = wrongTries(store, now, max, windowMs)
  return async (c, next) => {
    const address = clientAddress(c)
    if (address === 'local') return next()
    const keys = [`devices:ip:${sha256(address).toString('hex').slice(0, 16)}`]
    if (!burst.take(keys) || (await counted.blocked(keys))) return jsonError(c, 429, TOO_MANY_DEVICES)
    await counted.note(keys)
    return next()
  }
}

export interface WrongTries {
  /** True when any key used up its wrong tries in the window. */
  blocked(keys: readonly string[]): Promise<boolean>
  note(keys: readonly string[]): Promise<void>
  clear(keys: readonly string[]): Promise<void>
}

/** Wrong tries in the store, so every Vercel instance sees the same count. */
export function wrongTries(store: Store, now: () => number, max = MAX_WRONG_TRIES, windowMs = WRONG_TRIES_WINDOW_MS): WrongTries {
  const key = (k: string) => `access:tries:${k}`
  const recent = async (k: string): Promise<number[]> => ((await store.get<number[]>(key(k))) ?? []).filter((at) => now() - at < windowMs)
  return {
    async blocked(keys) {
      for (const k of keys) if ((await recent(k)).length >= max) return true
      return false
    },
    async note(keys) {
      for (const k of keys) await store.set(key(k), [...(await recent(k)), now()])
    },
    async clear(keys) {
      for (const k of keys) await store.delete(key(k))
    },
  }
}

/**
 * Every try, counted synchronously on this instance before the first await, so a burst of
 * parallel requests cannot all pass the store check (which is read, then written) at once.
 */
function instanceTries(now: () => number, max: number, windowMs: number) {
  const hits = new Map<string, number[]>()
  return {
    take(keys: readonly string[]): boolean {
      const t = now()
      const lists = keys.map((k) => (hits.get(k) ?? []).filter((at) => t - at < windowMs))
      if (lists.some((l) => l.length >= max)) return false
      keys.forEach((k, i) => hits.set(k, [...lists[i]!, t]))
      if (hits.size > 5000) hits.delete(hits.keys().next().value as string)
      return true
    },
    clear(keys: readonly string[]): void {
      for (const k of keys) hits.delete(k)
    },
  }
}

export type Verdict = 'open' | 'admitted' | 'needed' | 'locked'

export interface AccessHealth {
  /** True when devices need the code (or the server is locked). */
  readonly required: boolean
  /** False when the server is locked (Vercel without a valid code). */
  readonly ready: boolean
  readonly problem: string | null
}

export interface AccessView extends AccessHealth {
  readonly admitted: boolean
}

export type AdmitResult = { readonly ok: true; readonly view: AccessView } | { readonly ok: false; readonly status: 400 | 403 | 429 | 503; readonly error: string }

export interface AccessGate {
  /** For /api/health: never the code. */
  health(): AccessHealth
  check(deviceId: string): Promise<Verdict>
  view(deviceId: string): Promise<AccessView>
  /** `typed` is what the phone page sent; `client` the caller's IP (clientAddress). */
  admit(deviceId: string, typed: unknown, client: string): Promise<AdmitResult>
}

interface Admission {
  readonly at: number
  /** Which code admitted the device: a new ACCESS_CODE drops every admission. */
  readonly code: string
}

export function createAccessGate(store: Store, env: Env, now: () => number): AccessGate {
  const rule = accessRule(env)
  const code = env.ACCESS_CODE?.trim() ?? ''
  const fingerprint = sha256(`heads-up access code\n${code}`).toString('hex').slice(0, 16)
  const jury = env.JURY_ACCESS_CODE?.trim() ?? ''
  const juryValid = jury.length >= ACCESS_CODE_MIN_LENGTH && jury !== code
  const juryFingerprint = juryValid ? sha256(`heads-up jury access code\n${jury}`).toString('hex').slice(0, 16) : null
  const tries = wrongTries(store, now)
  const burst = instanceTries(now, MAX_WRONG_TRIES, WRONG_TRIES_WINDOW_MS)
  /** Admissions never expire while the code stays, so a positive answer can be kept per instance. */
  const known = new Set<string>()
  const admissionKey = (deviceId: string) => `access:device:${deviceId}`
  const health = (): AccessHealth => ({ required: rule.kind !== 'open', ready: rule.kind !== 'locked', problem: rule.problem })

  async function check(deviceId: string): Promise<Verdict> {
    if (rule.kind !== 'code') return rule.kind
    if (known.has(deviceId)) return 'admitted'
    const admission = await store.get<Admission>(admissionKey(deviceId))
    if (!admission || (admission.code !== fingerprint && admission.code !== juryFingerprint)) return 'needed'
    if (known.size > 10_000) known.clear()
    known.add(deviceId)
    return 'admitted'
  }

  async function view(deviceId: string): Promise<AccessView> {
    const verdict = await check(deviceId)
    return { ...health(), admitted: verdict === 'open' || verdict === 'admitted' }
  }

  return {
    health,
    check,
    view,
    async admit(deviceId, typed, client) {
      if (rule.kind === 'locked') return { ok: false, status: 503, error: ACCESS_LOCKED }
      if (rule.kind === 'open') return { ok: true, view: await view(deviceId) }
      if (typeof typed !== 'string' || typed.trim() === '') return { ok: false, status: 400, error: EMPTY_CODE }
      // Raw IPs never go into the store.
      const keys = [`ip:${sha256(client).toString('hex').slice(0, 16)}`, `device:${deviceId}`]
      if (!burst.take(keys) || (await tries.blocked(keys))) return { ok: false, status: 429, error: TOO_MANY_TRIES }
      const text = typed.trim()
      const main = text.length <= MAX_TYPED_LENGTH && sameSecret(text, code)
      const viaJury = !main && juryFingerprint !== null && text.length <= MAX_TYPED_LENGTH && sameSecret(text, jury)
      if (!main && !viaJury) {
        await tries.note(keys)
        return { ok: false, status: 403, error: WRONG_CODE }
      }
      await store.set(admissionKey(deviceId), { at: now(), code: main ? fingerprint : juryFingerprint! } satisfies Admission)
      known.add(deviceId)
      burst.clear(keys)
      await tries.clear(keys)
      return { ok: true, view: await view(deviceId) }
    },
  }
}

/** How a request got past requireAccess: `demo` means the app must not use a key or user data for it. */
export type AccessVars = { access: 'open' | 'admitted' | 'demo' }

export interface RequireAccessOptions {
  /** Requests the app can answer without any key or user data (a server-side DEMO). */
  readonly demo?: (c: Context) => boolean
}

/** After requireDevice on /api/me/*: an admitted device passes; others get 403 (or 503 while locked). */
export function requireAccess(gate: AccessGate, options: RequireAccessOptions = {}): MiddlewareHandler<{ Variables: DeviceVars & AccessVars }> {
  return async (c, next) => {
    if (c.req.path === ACCESS_PATH) return next()
    const device = c.get('device')
    if (!device) return jsonError(c, 401, 'unknown device: pair the glasses again')
    const verdict = await gate.check(device.id)
    if (verdict === 'open' || verdict === 'admitted') c.set('access', verdict)
    else if (options.demo?.(c)) c.set('access', 'demo')
    else return verdict === 'locked' ? jsonError(c, 503, ACCESS_LOCKED) : jsonError(c, 403, ACCESS_NEEDED)
    await next()
  }
}

/** GET (state) and POST { code } (admission) on ACCESS_PATH; mount behind requireDevice. */
export function accessRoutes(gate: AccessGate) {
  const app = new Hono<{ Variables: DeviceVars }>()
  app.get(ACCESS_PATH, async (c) => c.json(await gate.view(c.get('device').id)))
  app.post(ACCESS_PATH, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null
    const result = await gate.admit(c.get('device').id, body?.code, clientAddress(c))
    return result.ok ? c.json({ ok: true, ...result.view }) : jsonError(c, result.status, result.error)
  })
  return app
}
