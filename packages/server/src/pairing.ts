// Pairing between the glasses app and an account that needs a real browser (Google and
// Notion sign-in do not work inside the Even app's WebView). The glasses app has a device
// id and secret in host storage; it asks for a short code, the wearer opens the sign-in
// page on any browser and types the code, and the server links the result to the device.
import type { Store } from './store'

export const CODE_TTL_MS = 10 * 60_000
/** No 0/O or 1/I/L: easy to read off the lens and type. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export interface Device {
  readonly id: string
  readonly createdAt: number
}

export interface PendingCode {
  readonly deviceId: string
  readonly expiresAt: number
}

export function randomToken(bytes = 24, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomCode(length = 6, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(length)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface Pairing {
  /** A new device: returns the secret once (the glasses keep it), the server keeps only its hash. */
  register(now: number): Promise<{ deviceId: string; secret: string }>
  /** The device behind a bearer secret, or null. */
  authenticate(secret: string | null | undefined): Promise<Device | null>
  /** A fresh code for this device; older codes for it stop working. */
  newCode(deviceId: string, now: number): Promise<{ code: string; expiresAt: number }>
  /** The device a typed code belongs to, if the code is valid; the code is used up. */
  redeem(code: string, now: number): Promise<string | null>
}

export function createPairing(store: Store, random?: (n: number) => Uint8Array): Pairing {
  return {
    async register(now) {
      const deviceId = randomToken(8, random)
      const secret = randomToken(24, random)
      await store.set(`device:${deviceId}`, { id: deviceId, createdAt: now })
      await store.set(`secret:${await sha256(secret)}`, deviceId)
      return { deviceId, secret }
    },
    async authenticate(secret) {
      if (!secret || secret.length < 16) return null
      const deviceId = await store.get<string>(`secret:${await sha256(secret)}`)
      return deviceId ? store.get<Device>(`device:${deviceId}`) : null
    },
    async newCode(deviceId, now) {
      const previous = await store.get<string>(`devicecode:${deviceId}`)
      if (previous) await store.delete(`code:${previous}`)
      const code = randomCode(6, random)
      const expiresAt = now + CODE_TTL_MS
      await store.set(`code:${code}`, { deviceId, expiresAt } satisfies PendingCode)
      await store.set(`devicecode:${deviceId}`, code)
      return { code, expiresAt }
    },
    async redeem(raw, now) {
      const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      // take: a code typed on two pages at once is used up by exactly one of them.
      const pending = code ? await store.take<PendingCode>(`code:${code}`) : null
      if (!pending) return null
      return pending.expiresAt > now ? pending.deviceId : null
    },
  }
}

/** "Bearer abc" -> "abc". */
export function bearer(header: string | null | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  return match?.[1] ?? null
}
