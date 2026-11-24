// Tokens at rest: sealed with SEV_TOKEN_KEY; opened with another key they say exactly that.
import { describe as group, expect, it } from 'vitest'
import { memoryStore } from '@headsup/server/store'
import { describe } from '../server/errors'
import { createGoogleAuth } from '../server/google/oauth'
import { createSealer, SealMismatch, SEAL_MISMATCH } from '../server/seal'

const keyA = Buffer.alloc(32, 1)
const keyB = Buffer.alloc(32, 2)

group('sealed tokens', () => {
  it('round-trip with the same key', () => {
    expect(createSealer(keyA).open(createSealer(keyA).seal('xoxp-secret'))).toBe('xoxp-secret')
  })

  it('opened with a different SEV_TOKEN_KEY: a SealMismatch that says exactly that, never the token', () => {
    const sealed = createSealer(keyA).seal('xoxp-secret')
    expect(() => createSealer(keyB).open(sealed)).toThrow(SealMismatch)
    expect(SEAL_MISMATCH).toBe('token sealed with a different SEV_TOKEN_KEY')
    try {
      createSealer(keyB).open(sealed)
    } catch (error: unknown) {
      expect(describe(error)).toBe('token sealed with a different SEV_TOKEN_KEY')
    }
  })

  it('a Google sign-in sealed under another key reports the mismatch, as smoke:google prints it', async () => {
    const store = memoryStore()
    const config = { clientId: 'c', clientSecret: 's', redirectUri: 'https://x/api/google/callback' }
    await store.set('sev:google:dev1', { refreshToken: createSealer(keyA).seal('1//r'), accessToken: createSealer(keyA).seal('ya29.a'), expiresAt: Date.now() + 3_600_000, scope: '', email: null, connectedAt: 0, error: null })
    const auth = createGoogleAuth(config, store, createSealer(keyB), Date.now, async () => new Response('{}'))
    await expect(auth.accessToken('dev1')).rejects.toThrow('token sealed with a different SEV_TOKEN_KEY')
  })
})
