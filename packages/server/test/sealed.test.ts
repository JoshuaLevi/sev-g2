// Encryption at rest: what reaches the inner store is ciphertext for the sealed prefixes,
// reads give the values back, old plain values are sealed on their first read, values that do
// not open (another key, damage) are dropped without an error, and the rule fails closed.
import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { dataKeyRule, isSealed, parseDataKey, seal, sealedStore, unseal } from '../src/sealed'
import { memoryStore } from '../src/store'

const KEY = randomBytes(32)
const OTHER = randomBytes(32)
const PREFIXES = ['google:', 'tg:chat:']

function pair() {
  const inner = memoryStore()
  const dropped: string[] = []
  return { inner, dropped, store: sealedStore(inner, { key: KEY, prefixes: PREFIXES, onDrop: (k) => dropped.push(k) }) }
}

describe('sealed store', () => {
  it('keeps only ciphertext for sealed prefixes, plain for the rest, and reads both back', async () => {
    const { inner, store } = pair()
    await store.set('google:dev1', { refreshToken: '1//REFRESH-TOKEN', email: 'joshua@example.com' })
    await store.set('tg:chat:7:501', { messages: [{ text: 'the secret plan' }] })
    await store.set('device:dev1', { id: 'dev1' })
    const raw = JSON.stringify(await inner.list(''))
    expect(raw).not.toContain('REFRESH-TOKEN')
    expect(raw).not.toContain('joshua@example.com')
    expect(raw).not.toContain('secret plan')
    expect(await inner.get('device:dev1')).toEqual({ id: 'dev1' })
    expect(isSealed(await inner.get('google:dev1'))).toBe(true)
    expect(await store.get('google:dev1')).toEqual({ refreshToken: '1//REFRESH-TOKEN', email: 'joshua@example.com' })
    expect((await store.list('tg:chat:7:')).map((r) => r.value)).toEqual([{ messages: [{ text: 'the secret plan' }] }])
  })

  it('seals through add, take and update too', async () => {
    const { inner, store } = pair()
    expect(await store.add('tg:chat:7:1', { n: 1 })).toBe(true)
    expect(await store.update<{ n: number }>('tg:chat:7:1', (c) => ({ n: (c?.n ?? 0) + 1 }))).toEqual({ n: 2 })
    expect(isSealed(await inner.get('tg:chat:7:1'))).toBe(true)
    expect(await store.take('tg:chat:7:1')).toEqual({ n: 2 })
    expect(await inner.get('tg:chat:7:1')).toBeNull()
  })

  it('a value moved to another key does not open there', async () => {
    const { inner, store } = pair()
    await store.set('google:dev1', { refreshToken: 'mine' })
    await inner.set('google:dev2', await inner.get('google:dev1'))
    expect(await store.get('google:dev2')).toBeNull()
    expect(await inner.get('google:dev2')).toBeNull()
  })

  it('migrates: an old plain value is read and sealed in place', async () => {
    const { inner, store } = pair()
    await inner.set('google:old', { refreshToken: 'from-before' })
    expect(await store.get('google:old')).toEqual({ refreshToken: 'from-before' })
    expect(isSealed(await inner.get('google:old'))).toBe(true)
    await inner.set('tg:chat:7:9', { messages: [] })
    expect((await store.list('tg:chat:')).length).toBe(1)
    expect(isSealed(await inner.get('tg:chat:7:9'))).toBe(true)
  })

  it('drops what no longer opens (another key, damage) and never throws', async () => {
    const { inner, store, dropped } = pair()
    await inner.set('google:a', seal(OTHER, 'google:a', { refreshToken: 'x' }))
    await inner.set('tg:chat:7:2', 'enc:v1:garbage.more-garbage')
    expect(await store.get('google:a')).toBeNull()
    expect(await store.list('tg:chat:')).toEqual([])
    expect(await inner.get('google:a')).toBeNull()
    expect(await inner.get('tg:chat:7:2')).toBeNull()
    expect(dropped.sort()).toEqual(['google:a', 'tg:chat:7:2'])
    // An update over an unreadable value starts fresh.
    await inner.set('google:b', seal(OTHER, 'google:b', { n: 5 }))
    expect(await store.update<{ n: number }>('google:b', (c) => ({ n: (c?.n ?? 0) + 1 }))).toEqual({ n: 1 })
  })

  it('round-trips with the exported seal and unseal, bound to the key name', () => {
    const sealed = seal(KEY, 'google:x', [1, 'two'])
    expect(unseal(KEY, 'google:x', sealed)).toEqual([1, 'two'])
    expect(() => unseal(KEY, 'google:y', sealed)).toThrow()
    expect(() => unseal(OTHER, 'google:x', sealed)).toThrow()
  })
})

describe('the data key rule', () => {
  const b64 = KEY.toString('base64')
  it('takes 32 bytes as base64 or hex, nothing else', () => {
    expect(parseDataKey(b64)?.equals(KEY)).toBe(true)
    expect(parseDataKey(KEY.toString('hex'))?.equals(KEY)).toBe(true)
    expect(parseDataKey(KEY.toString('base64url'))?.equals(KEY)).toBe(true)
    expect(parseDataKey('too-short')).toBeNull()
    expect(parseDataKey(randomBytes(16).toString('base64'))).toBeNull()
  })

  it('seals with a key, stays plain on the Mac without one, and fails closed on Vercel or a bad key', () => {
    expect(dataKeyRule({ DATA_ENCRYPTION_KEY: b64 }).kind).toBe('sealed')
    expect(dataKeyRule({ DATA_ENCRYPTION_KEY: b64, VERCEL: '1' }).kind).toBe('sealed')
    const plain = dataKeyRule({})
    expect(plain.kind).toBe('plain')
    expect(plain.warning).toContain('unencrypted')
    expect(dataKeyRule({ VERCEL: '1' })).toMatchObject({ kind: 'locked', problem: 'DATA_ENCRYPTION_KEY is not set' })
    const bad = dataKeyRule({ DATA_ENCRYPTION_KEY: 'not-a-key' })
    expect(bad.kind).toBe('locked')
    expect(JSON.stringify(bad)).not.toContain('not-a-key')
  })
})
