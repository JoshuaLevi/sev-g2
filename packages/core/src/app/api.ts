// The glasses app's client for its own backend. The device secret comes from the server once
// (POST /api/devices) and lives in host storage, because browser storage is wiped on every
// relaunch. Every call has a timeout on the native timer: SDK 0.0.16 shadow timers stall
// without bridge traffic, and a hung fetch would otherwise never settle.
import type { KeyValueStore } from './storage'
import { startNativeTimer, type StartTimer } from './timers'

export const SECRET_KEY = 'device.secret'
export const API_TIMEOUT_MS = 30_000

export interface Api {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
  put<T>(path: string, body?: unknown): Promise<T>
  del<T>(path: string): Promise<T>
  /** Uploads raw bytes (WAV audio) and returns the JSON answer. */
  upload<T>(path: string, bytes: Uint8Array, contentType: string): Promise<T>
  /** Raw bytes (a photo), or null on any failure: a missing picture never blocks a page. */
  bytes(path: string): Promise<Blob | null>
}

/** A failed call in words the lens can show; status 0 means no answer at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface ApiOptions {
  readonly base: string
  readonly store: KeyValueStore
  /** The app's display name, for "Cannot reach the <name> server". */
  readonly name: string
  readonly fetcher?: typeof fetch
  readonly startTimer?: StartTimer
  readonly timeoutMs?: number
  /** On a 401, register again once: a server with a fresh store no longer knows this device. */
  readonly reRegister?: boolean
  /** A second place for the secret (dev pages in the simulator, see browserStore). Host storage wins. */
  readonly backup?: KeyValueStore | null
}

export async function connectApi(options: ApiOptions): Promise<Api> {
  const { base, store, name, fetcher = fetch, startTimer = startNativeTimer, timeoutMs = API_TIMEOUT_MS, backup = null } = options

  async function timed(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const cancel = startTimer(() => controller.abort(), timeoutMs)
    try {
      return await fetcher(url, { ...init, signal: controller.signal })
    } catch {
      throw new ApiError(0, controller.signal.aborted ? `The ${name} server did not answer` : `Cannot reach the ${name} server`)
    } finally {
      cancel()
    }
  }

  async function register(): Promise<string> {
    const response = await timed(`${base}/api/devices`, { method: 'POST' })
    if (!response.ok) throw new ApiError(response.status, `could not register with the ${name} server (${response.status})`)
    const fresh = ((await response.json()) as { secret: string }).secret
    await store.set(SECRET_KEY, fresh)
    await mirror(fresh)
    return fresh
  }

  // The backup is best effort: a failing backup never blocks the app.
  async function mirror(value: string): Promise<void> {
    if (!backup) return
    try {
      if ((await backup.get(SECRET_KEY)) !== value) await backup.set(SECRET_KEY, value)
    } catch {
      // ignore
    }
  }

  async function remembered(): Promise<string | null> {
    const fromHost = await store.get(SECRET_KEY)
    if (fromHost) {
      await mirror(fromHost)
      return fromHost
    }
    const fromBackup = backup ? await backup.get(SECRET_KEY).catch(() => null) : null
    if (!fromBackup) return null
    await store.set(SECRET_KEY, fromBackup)
    return fromBackup
  }

  let secret = (await remembered()) ?? (await register())
  /** One registration at a time: calls that fail together with a 401 share it. */
  let registering: Promise<string> | null = null
  const withSecret = (init: RequestInit, value: string): RequestInit => ({ ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${value}` } })
  const authorized = (init: RequestInit): RequestInit => withSecret(init, secret)

  async function call<T>(path: string, init: RequestInit, retried = false): Promise<T> {
    const used = secret
    const response = await timed(`${base}${path}`, withSecret(init, used))
    if (response.status === 401 && options.reRegister && !retried) {
      // Another call may have registered already: then only retry with its secret.
      if (secret === used) {
        registering ??= register().finally(() => (registering = null))
        secret = await registering
      }
      return call<T>(path, init, true)
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
    if (!response.ok) throw new ApiError(response.status, body.error ?? body.message ?? `server answered ${response.status}`)
    return body as T
  }

  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  return {
    get: (path) => call(path, { method: 'GET' }),
    post: (path, body) => call(path, json('POST', body)),
    put: (path, body) => call(path, json('PUT', body)),
    del: (path) => call(path, { method: 'DELETE' }),
    upload: (path, bytes, contentType) => call(path, { method: 'POST', headers: { 'Content-Type': contentType }, body: bytes as BodyInit }),
    async bytes(path) {
      const response = await timed(`${base}${path}`, authorized({ method: 'GET' })).catch(() => null)
      if (!response || !response.ok) return null
      return response.blob()
    },
  }
}
