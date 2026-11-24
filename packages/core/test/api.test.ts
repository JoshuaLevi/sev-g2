import { describe, expect, it, vi } from 'vitest'
import { ApiError, connectApi, SECRET_KEY } from '../src/app/api'
import { memoryStore } from '../src/app/storage'

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown }

/** A fake server: registers devices, answers by path, and records every call. */
function fakeServer(routes: Record<string, (call: Call) => { status: number; body?: unknown }> = {}) {
  const calls: Call[] = []
  let devices = 0
  const fetcher = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call: Call = { url: String(input), method: init.method ?? 'GET', headers: (init.headers as Record<string, string>) ?? {}, body: init.body }
    calls.push(call)
    const path = new URL(call.url).pathname
    const answer = path === '/api/devices' ? { status: 200, body: { secret: `secret-${++devices}` } } : (routes[`${call.method} ${path}`]?.(call) ?? { status: 404, body: { error: 'not found' } })
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { 'Content-Type': 'application/json' } })
  })
  return { calls, fetcher: fetcher as unknown as typeof fetch }
}

const BASE = 'http://localhost:9999'

describe('api client', () => {
  it('registers once, keeps the secret in host storage and sends it as a bearer token', async () => {
    const server = fakeServer({ 'GET /api/me/board': () => ({ status: 200, body: { ok: 1 } }) })
    const store = memoryStore()
    const api = await connectApi({ base: BASE, store, name: 'Test app', fetcher: server.fetcher })
    expect(await api.get('/api/me/board')).toEqual({ ok: 1 })
    expect(await store.get(SECRET_KEY)).toBe('secret-1')
    expect(server.calls[1]!.headers.Authorization).toBe('Bearer secret-1')
    await connectApi({ base: BASE, store, name: 'Test app', fetcher: server.fetcher })
    expect(server.calls.filter((c) => c.url.endsWith('/api/devices'))).toHaveLength(1)
  })

  it('sends JSON with POST, PUT and DELETE, and raw bytes with upload', async () => {
    const echo = (call: Call) => ({ status: 200, body: { method: call.method, type: call.headers['Content-Type'] ?? null } })
    const server = fakeServer({ 'POST /x': echo, 'PUT /x': echo, 'DELETE /x': echo })
    const api = await connectApi({ base: BASE, store: memoryStore(), name: 'Test app', fetcher: server.fetcher })
    expect(await api.post('/x', { a: 1 })).toEqual({ method: 'POST', type: 'application/json' })
    expect(await api.put('/x', { a: 2 })).toEqual({ method: 'PUT', type: 'application/json' })
    expect(await api.del('/x')).toEqual({ method: 'DELETE', type: null })
    expect(await api.upload('/x', new Uint8Array([1]), 'audio/wav')).toEqual({ method: 'POST', type: 'audio/wav' })
    expect(server.calls.find((c) => c.method === 'PUT')!.body).toBe('{"a":2}')
  })

  it('turns error bodies, dead servers and hung calls into words', async () => {
    const server = fakeServer({ 'GET /a': () => ({ status: 409, body: { error: 'That card expired' } }), 'GET /b': () => ({ status: 400, body: { message: 'Bad focus' } }) })
    const api = await connectApi({ base: BASE, store: memoryStore(), name: 'Test app', fetcher: server.fetcher })
    await expect(api.get('/a')).rejects.toThrow('That card expired')
    await expect(api.get('/b')).rejects.toThrow('Bad focus')
    await expect(api.get('/nope')).rejects.toMatchObject({ status: 404 })

    const dead = connectApi({ base: BASE, store: memoryStore(), name: 'Cue', fetcher: (async () => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch })
    await expect(dead).rejects.toEqual(new ApiError(0, 'Cannot reach the Cue server'))

    // A fetch that never answers is cut by the timer it was given, not the SDK's shadow timers.
    const hung = (async (_: unknown, init: RequestInit) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch
    const timers: number[] = []
    const startTimer = (fn: () => void, ms: number) => {
      timers.push(ms)
      queueMicrotask(fn)
      return () => undefined
    }
    await expect(connectApi({ base: BASE, store: memoryStore(), name: 'Margin', fetcher: hung, startTimer, timeoutMs: 12_345 })).rejects.toThrow('The Margin server did not answer')
    expect(timers).toEqual([12_345])
  })

  it('registers again once after a 401 when asked to, and returns null bytes on a miss', async () => {
    let known = 'secret-1'
    const server = fakeServer({
      'GET /api/me/x': (call) => (call.headers.Authorization === `Bearer ${known}` ? { status: 200, body: { ok: true } } : { status: 401, body: { error: 'unknown device' } }),
    })
    const store = memoryStore()
    await store.set(SECRET_KEY, 'stale')
    const api = await connectApi({ base: BASE, store, name: 'Margin', fetcher: server.fetcher, reRegister: true })
    expect(await api.get('/api/me/x')).toEqual({ ok: true })
    expect(await store.get(SECRET_KEY)).toBe('secret-1')
    known = 'nobody'
    await expect(api.get('/api/me/x')).rejects.toMatchObject({ status: 401 })
    const plain = await connectApi({ base: BASE, store: memoryStore(), name: 'Cue', fetcher: server.fetcher })
    await expect(plain.get('/api/me/x')).rejects.toMatchObject({ status: 401 })
    expect(await plain.bytes('/api/me/photo/1')).toBeNull()
  })
})

describe('api client, parallel 401s', () => {
  it('registers once when several calls find the device unknown at the same time', async () => {
    let known = 'nobody'
    const server = fakeServer({
      'GET /api/me/x': (call) => (call.headers.Authorization === `Bearer ${known}` ? { status: 200, body: { ok: true } } : { status: 401, body: { error: 'unknown device' } }),
    })
    const store = memoryStore()
    await store.set(SECRET_KEY, 'stale')
    const api = await connectApi({ base: BASE, store, name: 'Cue', fetcher: server.fetcher, reRegister: true })
    known = 'secret-1'
    expect(await Promise.all([api.get('/api/me/x'), api.get('/api/me/x'), api.get('/api/me/x')])).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    expect(server.calls.filter((c) => c.url.endsWith('/api/devices'))).toHaveLength(1)
    expect(await store.get(SECRET_KEY)).toBe('secret-1')
  })
})

describe('api client, backup store (simulator)', () => {
  it('mirrors a new secret into the backup', async () => {
    const server = fakeServer()
    const store = memoryStore()
    const backup = memoryStore()
    await connectApi({ base: BASE, store, backup, name: 'Cue', fetcher: server.fetcher })
    expect(await backup.get(SECRET_KEY)).toBe('secret-1')
  })

  it('restores the secret from the backup when host storage forgot it, without registering again', async () => {
    const server = fakeServer({ 'GET /api/me/board': () => ({ status: 200, body: { ok: 1 } }) })
    const backup = memoryStore()
    await backup.set(SECRET_KEY, 'kept-secret')
    const store = memoryStore()
    const api = await connectApi({ base: BASE, store, backup, name: 'Cue', fetcher: server.fetcher })
    await api.get('/api/me/board')
    expect(server.calls.filter((c) => c.url.endsWith('/api/devices'))).toHaveLength(0)
    expect(server.calls[0]!.headers.Authorization).toBe('Bearer kept-secret')
    expect(await store.get(SECRET_KEY)).toBe('kept-secret')
  })

  it('trusts host storage over the backup and updates the backup', async () => {
    const server = fakeServer()
    const store = memoryStore()
    await store.set(SECRET_KEY, 'host-secret')
    const backup = memoryStore()
    await backup.set(SECRET_KEY, 'old-secret')
    await connectApi({ base: BASE, store, backup, name: 'Cue', fetcher: server.fetcher })
    expect(await backup.get(SECRET_KEY)).toBe('host-secret')
  })

  it('works on when the backup fails', async () => {
    const server = fakeServer()
    const broken = { get: async () => { throw new Error('no storage') }, set: async () => { throw new Error('no storage') } }
    const store = memoryStore()
    await connectApi({ base: BASE, store, backup: broken, name: 'Cue', fetcher: server.fetcher })
    expect(await store.get(SECRET_KEY)).toBe('secret-1')
  })
})
