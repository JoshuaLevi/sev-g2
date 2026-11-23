import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { envReport, envStatus, MissingEnvError, requireEnv } from '../src/env'
import { glassesCors, isAllowedOrigin, requireDevice, type DeviceVars } from '../src/http'
import { contentOf, createOpenRouter, statusMessage, toBase64 } from '../src/openrouter'
import { bearer, CODE_TTL_MS, createPairing, randomCode } from '../src/pairing'
import { fileStore, memoryStore, storeFromEnv, supabaseStore } from '../src/store'

describe('env', () => {
  it('names every missing variable at once and never returns blanks', () => {
    expect(() => requireEnv({ A: 'x', B: ' ' }, ['A', 'B', 'C'])).toThrow(MissingEnvError)
    expect(() => requireEnv({ A: 'x', B: ' ' }, ['A', 'B', 'C'])).toThrow('B, C')
    expect(requireEnv({ A: ' x ' }, ['A'])).toEqual({ A: 'x' })
    expect(envStatus({ A: 'secret' }, ['A', 'B'])).toEqual({ A: true, B: false })
  })

  it('reports required, optional and paired variables without values', () => {
    const env = { KEY: 'sk-secret-value', SUPABASE_URL: 'https://x.supabase.co', OPT: 'on' }
    const flat = envReport(env, { required: ['KEY', 'TOKEN'], optional: { OPT: 'turns it on', OTHER: 'a default' }, pairs: [['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']] })
    expect(flat.missing).toBe(1)
    expect(flat.lines).toEqual([
      'ok       KEY',
      'MISSING  TOKEN',
      'ok       OPT',
      'optional OTHER (a default)',
      'WARNING  set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither',
      '1 required variable(s) missing; see SETUP.md.',
    ])
    expect(flat.lines.join('\n')).not.toContain('sk-secret-value')
    const grouped = envReport(env, { required: { ai: ['KEY'] }, optional: ['PORT'] })
    expect(grouped).toEqual({ missing: 0, lines: ['ai:', '  ok       KEY', 'optional PORT', 'All required variables are set.'] })
  })
})

describe('openrouter', () => {
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body })

  it('sends the model, messages and key, and reads the answer', async () => {
    const fetcher = vi.fn(async () => reply(200, { choices: [{ message: { content: ' Hello ' } }] }))
    const result = await createOpenRouter('KEY', fetcher).chat([{ role: 'user', content: 'hi' }], { json: true })
    expect(result).toEqual({ ok: true, text: 'Hello' })
    const [, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }]
    expect(init.headers.Authorization).toBe('Bearer KEY')
    expect(JSON.parse(init.body)).toMatchObject({ response_format: { type: 'json_object' }, messages: [{ role: 'user', content: 'hi' }] })
  })

  it('maps errors to words without the key', async () => {
    const result = await createOpenRouter('SECRET', async () => reply(402, {})).chat([{ role: 'user', content: 'x' }])
    expect(result).toEqual({ ok: false, message: 'OpenRouter credit is used up' })
    expect(JSON.stringify(result)).not.toContain('SECRET')
    expect(statusMessage(429)).toContain('busy')
  })

  it('transcribes audio as an input_audio part', async () => {
    const fetcher = vi.fn(async () => reply(200, { choices: [{ message: { content: 'send it' } }] }))
    await createOpenRouter('K', fetcher).transcribe(new Uint8Array([1, 2, 3]))
    const body = JSON.parse((fetcher.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body.messages[1].content[0]).toEqual({ type: 'input_audio', input_audio: { data: toBase64(new Uint8Array([1, 2, 3])), format: 'wav' } })
    expect(contentOf({ choices: [{ message: { content: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('a b')
  })
})

describe('stores', () => {
  const dirs: string[] = []
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

  it('memory and file stores get, set, list by prefix and delete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kv-'))
    dirs.push(dir)
    for (const store of [memoryStore(), fileStore(join(dir, 'kv.json'))]) {
      await store.set('a:1', { n: 1 })
      await store.set('a:2', { n: 2 })
      await store.set('b:1', 'x')
      expect(await store.get('a:1')).toEqual({ n: 1 })
      expect((await store.list('a:')).map((r) => r.key).sort()).toEqual(['a:1', 'a:2'])
      await store.delete('a:1')
      expect(await store.get('a:1')).toBeNull()
    }
    expect(await fileStore(join(dir, 'kv.json')).get('b:1')).toBe('x')
  })

  it('talks to Supabase REST with the service key and upserts', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = []
    const fetcher = vi.fn(async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      calls.push({ url, ...init })
      return { ok: true, status: 200, json: async () => [{ key: 'a:1', value: { n: 1 } }], text: async () => '' }
    })
    const store = supabaseStore('https://p.supabase.co/', 'SRK', 'kv', fetcher)
    await store.set('a:1', { n: 1 })
    expect(calls[0]?.headers.Prefer).toBe('resolution=merge-duplicates')
    expect(calls[0]?.headers.apikey).toBe('SRK')
    expect(await store.get('a:1')).toEqual({ n: 1 })
    expect(calls[1]?.url).toBe('https://p.supabase.co/rest/v1/kv?key=eq.a%3A1&select=value')
    await store.list('a:')
    expect(calls[2]?.url).toContain('key=like.a%3A*')
    expect(storeFromEnv({}, join(tmpdir(), 'x.json'))).toBeDefined()
  })
})

describe('pairing', () => {
  it('registers a device, authenticates its secret and redeems a code once', async () => {
    const store = memoryStore()
    const pairing = createPairing(store)
    const { deviceId, secret } = await pairing.register(0)
    expect((await pairing.authenticate(secret))?.id).toBe(deviceId)
    expect(await pairing.authenticate('nope-not-a-secret')).toBeNull()
    expect(JSON.stringify(await store.list(''))).not.toContain(secret)
    const { code } = await pairing.newCode(deviceId, 0)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(await pairing.redeem(code.toLowerCase(), 1000)).toBe(deviceId)
    expect(await pairing.redeem(code, 1000)).toBeNull()
  })

  it('expires codes and replaces an older code', async () => {
    const pairing = createPairing(memoryStore())
    const { deviceId } = await pairing.register(0)
    const first = await pairing.newCode(deviceId, 0)
    const second = await pairing.newCode(deviceId, 0)
    expect(await pairing.redeem(first.code, 1)).toBeNull()
    expect(await pairing.redeem(second.code, CODE_TTL_MS + 1)).toBeNull()
    expect(randomCode(6, () => new Uint8Array([0, 1, 2, 3, 4, 5]))).toBe('ABCDEF')
    expect(bearer('Bearer abc')).toBe('abc')
  })
})

describe('http', () => {
  it('allows the Even app and dev origins, and rejects others', async () => {
    expect(isAllowedOrigin('http://127.0.0.1:53123')).toBe(true)
    expect(isAllowedOrigin('http://localhost:5181')).toBe(true)
    expect(isAllowedOrigin('https://evil.example')).toBe(false)
    expect(isAllowedOrigin('https://my.site', ['https://my.site'])).toBe(true)
    const app = new Hono().use('*', glassesCors()).get('/x', (c) => c.text('ok'))
    const allowed = await app.request('/x', { headers: { Origin: 'http://127.0.0.1:1234' } })
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:1234')
    const denied = await app.request('/x', { headers: { Origin: 'https://evil.example' } })
    expect(denied.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('requires a known device secret', async () => {
    const pairing = createPairing(memoryStore())
    const { secret, deviceId } = await pairing.register(0)
    const app = new Hono<{ Variables: DeviceVars }>().use('/api/*', requireDevice(pairing)).get('/api/me', (c) => c.json({ id: c.get('device').id }))
    expect((await app.request('/api/me')).status).toBe(401)
    const ok = await app.request('/api/me', { headers: { Authorization: `Bearer ${secret}` } })
    expect(await ok.json()).toEqual({ id: deviceId })
  })
})
