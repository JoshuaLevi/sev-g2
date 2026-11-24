// Tokens at rest: the Slack user token and the Google refresh token are encrypted with
// AES-256-GCM under SEV_TOKEN_KEY (32 random bytes, base64) before they reach the store, so a
// leaked store row is useless without the key. The key lives only in the server's environment.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const VERSION = 'v1'

/** What a token sealed under another key says when this server tries to open it. */
export const SEAL_MISMATCH = 'token sealed with a different SEV_TOKEN_KEY'

/** The key on this server is not the key that sealed the token (GCM's tag does not match). */
export class SealMismatch extends Error {
  constructor() {
    super(SEAL_MISMATCH)
  }
}

export interface Sealer {
  seal(plain: string): string
  open(sealed: string): string
}

/** The key from SEV_TOKEN_KEY, or null with the reason (never the value). */
export function sealKey(raw: string | undefined): { key: Buffer; problem: null } | { key: null; problem: string } {
  const text = raw?.trim() ?? ''
  if (!text) return { key: null, problem: 'SEV_TOKEN_KEY is not set' }
  const key = Buffer.from(text, 'base64')
  if (key.length !== 32) return { key: null, problem: 'SEV_TOKEN_KEY must be 32 bytes in base64 (openssl rand -base64 32)' }
  return { key, problem: null }
}

export function createSealer(key: Buffer, random: (n: number) => Buffer = randomBytes): Sealer {
  return {
    seal(plain) {
      const iv = random(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.')
    },
    open(sealed) {
      const [version, iv, tag, body] = sealed.split('.')
      if (version !== VERSION || !iv || !tag || body === undefined) throw new Error('sealed token has an unknown format')
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
      decipher.setAuthTag(Buffer.from(tag, 'base64url'))
      try {
        return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8')
      } catch {
        throw new SealMismatch()
      }
    },
  }
}
