// The atomic store primitives (add, take, update) in every store, and the Supabase one against
// a small PostgREST double that behaves like the real table: a primary key (409 on a second
// insert), DELETE and PATCH with return=representation, and filters on key and updated_at.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fileStore, memoryStore, nextStamp, StoreBusyError, supabaseStore, type Store } from '../src/store'

type Init = { method: string; headers: Record<string, string>; body?: string }
interface Row {
  key: string
  value: unknown
  updated_at: string
}

/** An in-memory kv table spoken to through PostgREST URLs. `beforePatch` lets a test slip in a racing write. */
function postgrest() {
  const rows = new Map<string, Row>()
  const calls: Array<{ method: string; url: string; prefer?: string }> = []
  const hooks: { beforePatch: (() => void) | null } = { beforePatch: null }
  const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) })
  const filters = (url: string) => {
    const params = new URL(url).searchParams
    const eq = (name: string) => params.get(name)?.replace(/^eq\./, '') ?? null
    return { key: eq('key'), stamp: eq('updated_at') }
  }
  async function fetcher(url: string, init: Init) {
    calls.push({ method: init.method, url, prefer: init.headers.Prefer })
    const { key, stamp } = filters(url)
    if (init.method === 'POST') {
      const row = JSON.parse(init.body ?? '{}') as Row
      const upsert = init.headers.Prefer?.includes('merge-duplicates')
      if (rows.has(row.key) && !upsert) return answer(409, { code: '23505' })
      rows.set(row.key, row)
      return answer(201, null)
    }
    if (init.method === 'GET') return answer(200, key && rows.has(key) ? [rows.get(key)] : [])
    if (init.method === 'DELETE') {
      const row = key ? rows.get(key) : undefined
      if (key) rows.delete(key)
      return answer(200, row ? [row] : [])
    }
    if (init.method === 'PATCH') {
      const hook = hooks.beforePatch
      hooks.beforePatch = null
      hook?.()
      const row = key ? rows.get(key) : undefined
      // Postgres compares the instants: the string PostgREST gave back matches the stored one.
      if (!row || (stamp !== null && Date.parse(row.updated_at) !== Date.parse(stamp))) return answer(200, [])
      const body = JSON.parse(init.body ?? '{}') as Partial<Row>
      rows.set(row.key, { ...row, ...body })
      return answer(200, [{ key: row.key }])
    }
    return answer(405, null)
  }
  return { rows, calls, hooks, fetcher }
}

const noWait = async () => undefined

describe('atomic store primitives', () => {
  const dirs: string[] = []
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

  function stores(): Array<[string, Store]> {
    const dir = mkdtempSync(join(tmpdir(), 'kv-atomic-'))
    dirs.push(dir)
    return [
      ['memory', memoryStore()],
      ['file', fileStore(join(dir, 'kv.json'))],
      ['supabase', supabaseStore('https://p.supabase.co', 'SRK', 'kv_work', postgrest().fetcher, noWait)],
    ]
  }

  it('add claims a key exactly once, also when two calls race', async () => {
    for (const [name, store] of stores()) {
      const results = await Promise.all([store.add('once:a', { by: 1 }), store.add('once:a', { by: 2 })])
      expect(results.filter(Boolean), name).toHaveLength(1)
      expect(await store.add('once:a', { by: 3 }), name).toBe(false)
      expect(await store.get('once:a'), name).toEqual(results[0] ? { by: 1 } : { by: 2 })
    }
  })

  it('take returns the value to one caller and deletes it', async () => {
    for (const [name, store] of stores()) {
      await store.set('code:X', { deviceId: 'd1' })
      const [a, b] = await Promise.all([store.take('code:X'), store.take('code:X')])
      expect([a, b].filter((v) => v !== null), name).toEqual([{ deviceId: 'd1' }])
      expect(await store.get('code:X'), name).toBeNull()
      expect(await store.take('code:missing'), name).toBeNull()
    }
  })

  it('update creates, changes, and leaves a key alone when the change says null', async () => {
    for (const [name, store] of stores()) {
      expect(await store.update<number>('n', (n) => (n ?? 0) + 1), name).toBe(1)
      expect(await store.update<number>('n', (n) => (n ?? 0) + 1), name).toBe(2)
      expect(await store.update<number>('n', () => null), name).toBe(2)
      expect(await store.update<number>('absent', () => null), name).toBeNull()
      expect(await store.get('absent'), name).toBeNull()
    }
  })

  it('update loses no write when many run at once (memory and file)', async () => {
    for (const [name, store] of stores().slice(0, 2)) {
      await Promise.all(Array.from({ length: 25 }, (_, i) => store.update<number[]>('list', (xs) => [...(xs ?? []), i])))
      expect(((await store.get<number[]>('list')) ?? []).sort((a, b) => a - b), name).toEqual(Array.from({ length: 25 }, (_, i) => i))
    }
  })
})

describe('supabase compare-and-swap', () => {
  it('re-reads and applies the change again when another instance wrote in between', async () => {
    const db = postgrest()
    const store = supabaseStore('https://p.supabase.co', 'SRK', 'kv_work', db.fetcher, noWait)
    await store.set('tg:chat:1:2', { messages: ['a'] })
    // A second instance stores message "b" between this instance's read and its write.
    db.hooks.beforePatch = () => {
      const row = db.rows.get('tg:chat:1:2')!
      db.rows.set(row.key, { ...row, value: { messages: ['a', 'b'] }, updated_at: nextStamp(row.updated_at) })
    }
    const runs: unknown[] = []
    const next = await store.update<{ messages: string[] }>('tg:chat:1:2', (chat) => {
      runs.push(chat)
      return { messages: [...(chat?.messages ?? []), 'c'] }
    })
    expect(next).toEqual({ messages: ['a', 'b', 'c'] })
    expect(db.rows.get('tg:chat:1:2')!.value).toEqual({ messages: ['a', 'b', 'c'] })
    expect(runs).toEqual([{ messages: ['a'] }, { messages: ['a', 'b'] }])
    const patch = db.calls.find((c) => c.method === 'PATCH')!
    expect(patch.url).toMatch(/\?key=eq\.tg%3Achat%3A1%3A2&updated_at=eq\.[^&]+&select=key$/)
    expect(patch.prefer).toBe('return=representation')
  })

  it('creates a missing row with an insert and retries when someone else created it first', async () => {
    const db = postgrest()
    const store = supabaseStore('https://p.supabase.co', 'SRK', 'kv_work', db.fetcher, noWait)
    let first = true
    const next = await store.update<number>('count', (n) => {
      if (first) {
        first = false
        // A racing insert lands right after this read.
        db.rows.set('count', { key: 'count', value: 41, updated_at: nextStamp(null) })
      }
      return (n ?? 0) + 1
    })
    expect(next).toBe(42)
  })

  it('gives up with StoreBusyError after repeated conflicts', async () => {
    const db = postgrest()
    const store = supabaseStore('https://p.supabase.co', 'SRK', 'kv_work', db.fetcher, noWait)
    await store.set('hot', 0)
    const racing = () => {
      const row = db.rows.get('hot')!
      db.rows.set('hot', { ...row, updated_at: nextStamp(row.updated_at) })
      db.hooks.beforePatch = racing
    }
    db.hooks.beforePatch = racing
    await expect(store.update<number>('hot', (n) => (n ?? 0) + 1)).rejects.toBeInstanceOf(StoreBusyError)
  })

  it('add is a plain insert (409 means taken), take is a DELETE that returns the row', async () => {
    const db = postgrest()
    const store = supabaseStore('https://p.supabase.co', 'SRK', 'kv_work', db.fetcher, noWait)
    expect(await store.add('once:k', { state: 'running' })).toBe(true)
    expect(await store.add('once:k', { state: 'running' })).toBe(false)
    const insert = db.calls.find((c) => c.method === 'POST')!
    expect(insert.prefer).toBe('return=minimal')
    expect(await store.take('once:k')).toEqual({ state: 'running' })
    const del = db.calls.find((c) => c.method === 'DELETE')!
    expect(del.url).toBe('https://p.supabase.co/rest/v1/kv_work?key=eq.once%3Ak&select=value')
    expect(del.prefer).toBe('return=representation')
  })

  it('write stamps always move forward', () => {
    const t = Date.parse('2026-11-23T10:00:00.000Z')
    expect(nextStamp('2026-11-23T10:00:00.000+00:00', t)).toBe('2026-11-23T10:00:00.001Z')
    expect(nextStamp('2026-11-23T09:00:00.123456+00:00', t)).toBe('2026-11-23T10:00:00.000Z')
    expect(nextStamp(null, t)).toBe('2026-11-23T10:00:00.000Z')
    expect(nextStamp('garbage', t)).toBe('2026-11-23T10:00:00.000Z')
  })
})
