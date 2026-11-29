import { Hono, type Context } from 'hono'
import { describe, expect, it } from 'vitest'
import { ACCESS_LOCKED, ACCESS_NEEDED, ACCESS_PATH, accessNotice, accessRoutes, accessRule, clientAddress, createAccessGate, limitNewDevices, MAX_NEW_DEVICES, MAX_WRONG_TRIES, NEW_DEVICES_WINDOW_MS, requireAccess, sameSecret, TOO_MANY_DEVICES, TOO_MANY_TRIES, WRONG_CODE, WRONG_TRIES_WINDOW_MS, wrongTries, type AccessVars } from '../src/access'
import { requireDevice, type DeviceVars } from '../src/http'
import { createPairing } from '../src/pairing'
import { memoryStore } from '../src/store'

const CODE = 'k3Q9-zv7P_2xLm'
const VERCEL_ENV = { VERCEL: '1', ACCESS_CODE: CODE }

describe('sameSecret', () => {
  it('is true only for the same text, whatever the lengths', () => {
    expect(sameSecret(CODE, CODE)).toBe(true)
    expect(sameSecret(CODE, `${CODE}x`)).toBe(false)
    expect(sameSecret(CODE, CODE.slice(0, -1))).toBe(false)
    expect(sameSecret('', CODE)).toBe(false)
    expect(sameSecret('', '')).toBe(true)
    expect(sameSecret('é', 'e')).toBe(false)
  })
})

describe('accessRule (fail closed on Vercel)', () => {
  it('is open on the Mac without a code, with a warning', () => {
    const rule = accessRule({})
    expect(rule).toMatchObject({ kind: 'open', problem: null })
    expect(rule.warning).toContain('ACCESS_CODE is not set')
    expect(accessNotice({})).toContain('ACCESS_CODE is not set')
  })

  it('asks for the code when one is set, also a short one on the Mac (with a warning)', () => {
    expect(accessRule({ ACCESS_CODE: CODE })).toEqual({ kind: 'code', problem: null, warning: null })
    expect(accessNotice({ ACCESS_CODE: CODE })).toBeNull()
    const short = accessRule({ ACCESS_CODE: 'zq7x#w' })
    expect(short.kind).toBe('code')
    expect(short.warning).toContain('shorter than 12')
  })

  it('locks on Vercel without a code or with one shorter than 12 characters', () => {
    expect(accessRule({ VERCEL: '1' })).toMatchObject({ kind: 'locked', problem: 'ACCESS_CODE is not set' })
    expect(accessRule({ VERCEL: '1', ACCESS_CODE: '   ' })).toMatchObject({ kind: 'locked', problem: 'ACCESS_CODE is not set' })
    expect(accessRule({ VERCEL: '1', ACCESS_CODE: 'elevenchars' })).toMatchObject({ kind: 'locked', problem: 'ACCESS_CODE is shorter than 12 characters' })
    expect(accessRule(VERCEL_ENV)).toEqual({ kind: 'code', problem: null, warning: null })
    expect(accessNotice({ VERCEL: '1' })).toContain('locked')
  })

  it('never puts the code itself in a rule, a notice or the health answer', () => {
    for (const env of [{ ACCESS_CODE: CODE }, VERCEL_ENV, { VERCEL: '1', ACCESS_CODE: 'elevenchars' }, { ACCESS_CODE: 'zq7x#w' }]) {
      const gate = createAccessGate(memoryStore(), env, () => 0)
      const text = JSON.stringify([accessRule(env), accessNotice(env), gate.health()])
      expect(text).not.toContain(env.ACCESS_CODE)
    }
  })
})

describe('wrongTries (rate limit)', () => {
  it(`blocks a key after ${MAX_WRONG_TRIES} wrong tries in ${WRONG_TRIES_WINDOW_MS / 60_000} minutes, and forgets them after`, async () => {
    let t = 0
    const tries = wrongTries(memoryStore(), () => t)
    for (let i = 0; i < MAX_WRONG_TRIES; i += 1) {
      expect(await tries.blocked(['ip:a'])).toBe(false)
      await tries.note(['ip:a', 'device:1'])
    }
    expect(await tries.blocked(['ip:a'])).toBe(true)
    expect(await tries.blocked(['device:1'])).toBe(true)
    expect(await tries.blocked(['ip:b', 'device:2'])).toBe(false)
    t = WRONG_TRIES_WINDOW_MS + 1
    expect(await tries.blocked(['ip:a', 'device:1'])).toBe(false)
    await tries.note(['ip:a'])
    await tries.clear(['ip:a'])
    expect(await tries.blocked(['ip:a'])).toBe(false)
  })
})

describe('createAccessGate', () => {
  it('admits a device with the right code, once, and keeps it admitted', async () => {
    const store = memoryStore()
    const gate = createAccessGate(store, VERCEL_ENV, () => 1000)
    expect(gate.health()).toEqual({ required: true, ready: true, problem: null })
    expect(await gate.check('dev1')).toBe('needed')
    expect(await gate.admit('dev1', `  ${CODE} `, '1.2.3.4')).toMatchObject({ ok: true, view: { admitted: true } })
    expect(await gate.check('dev1')).toBe('admitted')
    expect(await gate.check('dev2')).toBe('needed')
    // A new server instance (another Vercel function) reads the flag from the store.
    expect(await createAccessGate(store, VERCEL_ENV, () => 2000).check('dev1')).toBe('admitted')
    expect(JSON.stringify(await store.list(''))).not.toContain(CODE)
  })

  it('refuses a wrong code and blocks after five wrong tries per IP and per device', async () => {
    let t = 0
    const gate = createAccessGate(memoryStore(), VERCEL_ENV, () => t)
    for (let i = 0; i < MAX_WRONG_TRIES; i += 1) expect(await gate.admit(`dev${i}`, 'wrong-code-123', '9.9.9.9')).toEqual({ ok: false, status: 403, error: WRONG_CODE })
    // The same IP with a fresh device: blocked, even with the right code.
    expect(await gate.admit('fresh', CODE, '9.9.9.9')).toEqual({ ok: false, status: 429, error: TOO_MANY_TRIES })
    expect(await gate.check('fresh')).toBe('needed')
    // The same device from many IPs: blocked too.
    for (let i = 0; i < MAX_WRONG_TRIES; i += 1) await gate.admit('roamer', 'nope-nope-nope', `10.0.0.${i}`)
    expect((await gate.admit('roamer', CODE, '10.0.0.99')).ok).toBe(false)
    // Another IP and device still get in; after 15 minutes the blocked IP does too.
    expect((await gate.admit('other', CODE, '8.8.8.8')).ok).toBe(true)
    t = WRONG_TRIES_WINDOW_MS + 1
    expect((await gate.admit('fresh', CODE, '9.9.9.9')).ok).toBe(true)
  })

  it('counts parallel tries on one instance before any store answer comes back', async () => {
    const gate = createAccessGate(memoryStore(), VERCEL_ENV, () => 0)
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => gate.admit(`p${i}`, 'wrong-code-xyz', '7.7.7.7')))
    expect(answers.filter((a) => !a.ok && a.status === 403)).toHaveLength(MAX_WRONG_TRIES)
    expect(answers.filter((a) => !a.ok && a.status === 429)).toHaveLength(20 - MAX_WRONG_TRIES)
  })

  it('refuses empty and oversized codes without comparing', async () => {
    const gate = createAccessGate(memoryStore(), VERCEL_ENV, () => 0)
    expect(await gate.admit('d', '', 'ip')).toMatchObject({ ok: false, status: 400 })
    expect(await gate.admit('d', 42, 'ip')).toMatchObject({ ok: false, status: 400 })
    expect(await gate.admit('d', 'x'.repeat(300), 'ip')).toMatchObject({ ok: false, status: 403 })
  })

  it('locks every device when Vercel has no valid code, and says why', async () => {
    const gate = createAccessGate(memoryStore(), { VERCEL: '1', ACCESS_CODE: 'elevenchars' }, () => 0)
    expect(gate.health()).toEqual({ required: true, ready: false, problem: 'ACCESS_CODE is shorter than 12 characters' })
    expect(await gate.check('d')).toBe('locked')
    expect(await gate.admit('d', 'elevenchars', 'ip')).toEqual({ ok: false, status: 503, error: ACCESS_LOCKED })
  })

  it('is open on the Mac without a code', async () => {
    const gate = createAccessGate(memoryStore(), {}, () => 0)
    expect(gate.health()).toEqual({ required: false, ready: true, problem: null })
    expect(await gate.check('d')).toBe('open')
    expect(await gate.view('d')).toEqual({ required: false, ready: true, admitted: true, problem: null })
  })

  it('drops every admission when the code changes', async () => {
    const store = memoryStore()
    await createAccessGate(store, VERCEL_ENV, () => 0).admit('d', CODE, 'ip')
    expect(await createAccessGate(store, { VERCEL: '1', ACCESS_CODE: 'a-brand-new-code-42' }, () => 0).check('d')).toBe('needed')
  })

  // A second code for the jury, switched off after the judging without touching the owner's devices.
  describe('JURY_ACCESS_CODE', () => {
    const JURY = 'jury-7Hq2-mW9x'
    const WITH_JURY = { ...VERCEL_ENV, JURY_ACCESS_CODE: JURY }

    it('admits a device with the jury code, and the main code still works', async () => {
      const gate = createAccessGate(memoryStore(), WITH_JURY, () => 0)
      expect(await gate.admit('juror', JURY, '1.1.1.1')).toMatchObject({ ok: true, view: { admitted: true } })
      expect(await gate.admit('owner', CODE, '2.2.2.2')).toMatchObject({ ok: true, view: { admitted: true } })
      expect(await gate.check('juror')).toBe('admitted')
    })

    it('removing the jury code drops only the jury admissions', async () => {
      const store = memoryStore()
      const before = createAccessGate(store, WITH_JURY, () => 0)
      await before.admit('juror', JURY, '1.1.1.1')
      await before.admit('owner', CODE, '2.2.2.2')
      const after = createAccessGate(store, VERCEL_ENV, () => 0)
      expect(await after.check('juror')).toBe('needed')
      expect(await after.check('owner')).toBe('admitted')
      expect(await after.admit('juror2', JURY, '3.3.3.3')).toEqual({ ok: false, status: 403, error: WRONG_CODE })
    })

    it('ignores a jury code shorter than 12 characters, and never shows it in health', async () => {
      const gate = createAccessGate(memoryStore(), { ...VERCEL_ENV, JURY_ACCESS_CODE: 'short-1' }, () => 0)
      expect(await gate.admit('juror', 'short-1', '1.1.1.1')).toEqual({ ok: false, status: 403, error: WRONG_CODE })
      expect(JSON.stringify(createAccessGate(memoryStore(), WITH_JURY, () => 0).health())).not.toContain(JURY)
    })
  })
})

describe('requireAccess and accessRoutes', () => {
  async function server(env: Record<string, string>, demo?: (c: Context) => boolean) {
    const store = memoryStore()
    const pairing = createPairing(store)
    const gate = createAccessGate(store, env, () => 0)
    const app = new Hono<{ Variables: DeviceVars & AccessVars }>()
    app.use('/api/me/*', requireDevice(pairing))
    app.use('/api/me/*', requireAccess(gate, demo ? { demo } : {}))
    app.route('/', accessRoutes(gate))
    app.get('/api/me/secret', (c) => c.json({ ok: true, access: c.get('access') }))
    const { secret } = await pairing.register(0)
    const auth = { Authorization: `Bearer ${secret}` }
    const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers: { ...auth, ...headers } })
    const admit = (code: unknown, ip = '1.1.1.1') => app.request(ACCESS_PATH, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', 'x-forwarded-for': `${ip}, 10.0.0.1` }, body: JSON.stringify({ code }) })
    return { app, get, admit }
  }

  it('refuses an unadmitted device with the words for the lens, and lets it in after the code', async () => {
    const s = await server(VERCEL_ENV)
    expect((await s.app.request('/api/me/secret')).status).toBe(401)
    const refused = await s.get('/api/me/secret')
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ ok: false, error: ACCESS_NEEDED })
    expect(await (await s.get(ACCESS_PATH)).json()).toEqual({ required: true, ready: true, admitted: false, problem: null })
    const wrong = await s.admit('not-the-code-at-all')
    expect(wrong.status).toBe(403)
    expect(await wrong.json()).toEqual({ ok: false, error: WRONG_CODE })
    const right = await s.admit(CODE)
    expect(right.status).toBe(200)
    expect(await right.json()).toEqual({ ok: true, required: true, ready: true, admitted: true, problem: null })
    expect(await (await s.get('/api/me/secret')).json()).toEqual({ ok: true, access: 'admitted' })
  })

  it('answers 503 with the reason while Vercel has no valid code', async () => {
    const s = await server({ VERCEL: '1' })
    const locked = await s.get('/api/me/secret')
    expect(locked.status).toBe(503)
    expect(await locked.json()).toEqual({ ok: false, error: ACCESS_LOCKED })
    expect(await (await s.get(ACCESS_PATH)).json()).toEqual({ required: true, ready: false, admitted: false, problem: 'ACCESS_CODE is not set' })
    expect((await s.admit('anything-at-all-1')).status).toBe(503)
  })

  it('lets everything through on the Mac without a code', async () => {
    const s = await server({})
    expect(await (await s.get('/api/me/secret')).json()).toEqual({ ok: true, access: 'open' })
  })

  it('lets DEMO requests through without a code when the app allows it, marked as demo', async () => {
    const s = await server({ VERCEL: '1' }, (c) => c.req.query('demo') === '1')
    expect(await (await s.get('/api/me/secret?demo=1')).json()).toEqual({ ok: true, access: 'demo' })
    expect((await s.get('/api/me/secret')).status).toBe(503)
  })

  it('reads the client address from the first forwarded hop', () => {
    const at = (headers: Record<string, string>) => clientAddress({ req: { header: (name: string) => headers[name.toLowerCase()] } })
    expect(at({ 'x-real-ip': '5.5.5.5', 'x-forwarded-for': '6.6.6.6' })).toBe('5.5.5.5')
    expect(at({ 'x-forwarded-for': ' 6.6.6.6 , 10.0.0.1' })).toBe('6.6.6.6')
    expect(at({})).toBe('local')
  })
})

describe('limitNewDevices (the open POST /api/devices)', () => {
  function devicesApp(start = 1_000_000) {
    let clock = start
    const store = memoryStore()
    const pairing = createPairing(store)
    const app = new Hono()
    app.post('/api/devices', limitNewDevices(store, () => clock), async (c) => c.json(await pairing.register(clock)))
    const post = (ip: string | null) => app.request('/api/devices', { method: 'POST', headers: ip ? { 'x-real-ip': ip } : {} })
    return { post, store, tick: (ms: number) => { clock += ms } }
  }

  it('lets one address register MAX_NEW_DEVICES devices per window, then answers 429', async () => {
    const { post } = devicesApp()
    for (let i = 0; i < MAX_NEW_DEVICES; i += 1) expect((await post('203.0.113.7')).status).toBe(200)
    const blocked = await post('203.0.113.7')
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toEqual({ ok: false, error: TOO_MANY_DEVICES })
  })

  it('counts each address on its own', async () => {
    const { post } = devicesApp()
    for (let i = 0; i < MAX_NEW_DEVICES; i += 1) await post('203.0.113.7')
    expect((await post('203.0.113.7')).status).toBe(429)
    expect((await post('198.51.100.4')).status).toBe(200)
  })

  it('opens again once the window has passed', async () => {
    const { post, tick } = devicesApp()
    for (let i = 0; i < MAX_NEW_DEVICES; i += 1) await post('203.0.113.7')
    expect((await post('203.0.113.7')).status).toBe(429)
    tick(NEW_DEVICES_WINDOW_MS + 1)
    expect((await post('203.0.113.7')).status).toBe(200)
  })

  it('does not limit the Mac or the local network (no proxy header), so simulator runs keep working', async () => {
    const { post } = devicesApp()
    for (let i = 0; i < MAX_NEW_DEVICES + 5; i += 1) expect((await post(null)).status).toBe(200)
  })

  it('keeps no raw address in the store', async () => {
    const { post, store } = devicesApp()
    await post('203.0.113.7')
    const keys = (await store.list('')).map((row) => row.key)
    expect(keys.some((k) => k.startsWith('access:tries:devices:'))).toBe(true)
    for (const k of keys) expect(k).not.toContain('203.0.113.7')
  })
})
