// Encryption at rest for user data in the key-value store: AES-256-GCM with a key from the
// environment (DATA_ENCRYPTION_KEY, 32 random bytes). sealedStore() wraps any Store and seals
// the values of chosen key prefixes on the way in and opens them on the way out, so the
// database (Supabase, or the local JSON file) only ever holds ciphertext for them. Each value
// is bound to its store key (the key is the additional authenticated data), so a sealed value
// copied to another key does not open.
//
//   DATA_ENCRYPTION_KEY set and valid   sealed
//   on the Mac, not set                 plain, with a warning in the log
//   on Vercel, not set, or malformed    locked: the app refuses user-data routes (fails closed)
//
// Migration: a plain value from before (written without a key) is read as it is and sealed in
// place on that read; a sealed value that no longer opens (another key, or damaged) is dropped,
// never a crash.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { Env } from './env'
import type { Change, Store } from './store'

export const DATA_KEY_ENV = 'DATA_ENCRYPTION_KEY'
export const SEALED_MARK = 'enc:v1:'
const IV_BYTES = 12
const TAG_BYTES = 16

export interface DataKeyRule {
  readonly kind: 'sealed' | 'plain' | 'locked'
  readonly key: Buffer | null
  /** Why the server is locked or plain; never the key. */
  readonly problem: string | null
  /** The one line the server logs at start, or null. */
  readonly warning: string | null
}

/** 32 bytes as base64 (44 characters, with or without padding) or hex (64 characters). */
export function parseDataKey(raw: string | undefined): Buffer | null {
  const text = raw?.trim() ?? ''
  if (/^[0-9a-fA-F]{64}$/.test(text)) return Buffer.from(text, 'hex')
  if (/^[A-Za-z0-9+/_-]{43}=?$/.test(text)) {
    const bytes = Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
    return bytes.length === 32 ? bytes : null
  }
  return null
}

/** The rule for this environment. Fails closed on Vercel (VERCEL is set on every Vercel deployment) and on a malformed key. */
export function dataKeyRule(env: Env): DataKeyRule {
  const raw = env[DATA_KEY_ENV]?.trim() ?? ''
  const onVercel = Boolean(env.VERCEL?.trim())
  if (raw) {
    const key = parseDataKey(raw)
    if (key) return { kind: 'sealed', key, problem: null, warning: null }
    const problem = `${DATA_KEY_ENV} is not 32 bytes in base64 or hex`
    return { kind: 'locked', key: null, problem, warning: `data: locked, ${problem}; user-data routes answer 503 until it is fixed (see SETUP.md)` }
  }
  const problem = `${DATA_KEY_ENV} is not set`
  if (onVercel) return { kind: 'locked', key: null, problem, warning: `data: locked, ${problem}; user-data routes answer 503 until it is fixed (see SETUP.md)` }
  return { kind: 'plain', key: null, problem, warning: `data: ${problem}, so tokens and messages are stored unencrypted (fine for a quick try on the Mac; Vercel refuses to run without it)` }
}

const b64 = (bytes: Buffer) => bytes.toString('base64url')

export function isSealed(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(SEALED_MARK)
}

/** Seals one value for one store key. */
export function seal(key: Buffer, name: string, value: unknown): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(name, 'utf8'))
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()])
  return `${SEALED_MARK}${b64(iv)}.${b64(body)}`
}

/** Opens a sealed value; throws when it does not open with this key for this store key. */
export function unseal(key: Buffer, name: string, sealed: string): unknown {
  const [ivText, bodyText] = sealed.slice(SEALED_MARK.length).split('.')
  const iv = Buffer.from(ivText ?? '', 'base64url')
  const body = Buffer.from(bodyText ?? '', 'base64url')
  if (iv.length !== IV_BYTES || body.length < TAG_BYTES) throw new Error('not a sealed value')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(name, 'utf8'))
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES))
  const text = Buffer.concat([decipher.update(body.subarray(0, body.length - TAG_BYTES)), decipher.final()]).toString('utf8')
  return JSON.parse(text) as unknown
}

export interface SealedOptions {
  readonly key: Buffer
  /** Keys that start with one of these hold user data and are sealed. Others pass through. */
  readonly prefixes: readonly string[]
  /** Told (with the store key only) when a value that no longer opens was dropped. */
  readonly onDrop?: (storeKey: string) => void
}

type Read = { readonly state: 'absent' } | { readonly state: 'open'; readonly value: unknown } | { readonly state: 'plain'; readonly value: unknown } | { readonly state: 'unreadable' }

export function sealedStore(inner: Store, options: SealedOptions): Store {
  const { key, prefixes } = options
  const covered = (name: string) => prefixes.some((p) => name.startsWith(p))

  function read(name: string, raw: unknown): Read {
    if (raw === null || raw === undefined) return { state: 'absent' }
    if (!isSealed(raw)) return { state: 'plain', value: raw }
    try {
      return { state: 'open', value: unseal(key, name, raw) }
    } catch {
      return { state: 'unreadable' }
    }
  }

  /** What a read hands out, with the migration side effects: plain gets sealed, unreadable goes. */
  async function settle<T>(name: string, raw: unknown): Promise<T | null> {
    const r = read(name, raw)
    if (r.state === 'absent') return null
    if (r.state === 'unreadable') {
      await dropIfStill(name, raw)
      return null
    }
    if (r.state === 'plain') await inner.update(name, (cur) => (cur !== null && !isSealed(cur) ? seal(key, name, cur) : null)).catch(() => null)
    return r.value as T
  }

  /** Deletes an unreadable value unless someone wrote a new one meanwhile. */
  async function dropIfStill(name: string, raw: unknown): Promise<void> {
    const taken = await inner.take(name).catch(() => null)
    if (taken !== null && taken !== raw) {
      // A fresh value landed between the read and the delete: put it back.
      await inner.add(name, taken).catch(() => false)
      return
    }
    options.onDrop?.(name)
  }

  return {
    async get<T>(name: string) {
      const raw = await inner.get(name)
      return covered(name) ? settle<T>(name, raw) : (raw as T | null)
    },
    set: (name, value) => inner.set(name, covered(name) ? seal(key, name, value) : value),
    delete: (name) => inner.delete(name),
    async list<T>(prefix: string) {
      const rows = await inner.list(prefix)
      const out: Array<{ key: string; value: T }> = []
      for (const row of rows) {
        if (!covered(row.key)) {
          out.push(row as { key: string; value: T })
          continue
        }
        const value = await settle<T>(row.key, row.value)
        if (value !== null) out.push({ key: row.key, value })
      }
      return out
    },
    add: (name, value) => inner.add(name, covered(name) ? seal(key, name, value) : value),
    async take<T>(name: string) {
      const raw = await inner.take(name)
      if (!covered(name)) return raw as T | null
      const r = read(name, raw)
      if (r.state === 'unreadable') options.onDrop?.(name)
      return r.state === 'open' || r.state === 'plain' ? (r.value as T) : null
    },
    async update<T>(name: string, change: Change<T>) {
      if (!covered(name)) return inner.update<T>(name, change)
      const stored = await inner.update<unknown>(name, (raw) => {
        const r = read(name, raw)
        // An unreadable value counts as absent: the change starts fresh and replaces it.
        const current = r.state === 'open' || r.state === 'plain' ? (r.value as T) : null
        const next = change(current)
        if (next !== null) return seal(key, name, next)
        return r.state === 'plain' ? seal(key, name, current) : null
      })
      const r = read(name, stored)
      if (r.state === 'unreadable') {
        await dropIfStill(name, stored)
        return null
      }
      return r.state === 'open' || r.state === 'plain' ? (r.value as T) : null
    },
  }
}
