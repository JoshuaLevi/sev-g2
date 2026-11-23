// A small key-value store for tokens, pairings, consent and alerts. Local development uses a
// JSON file; deployed (Vercel functions have no disk) uses a Supabase table through its REST
// API with the service role key, which stays on the server. Schema: sql/kv.sql.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

// Serverless functions run as many instances at once, so a read followed by a write can lose
// another instance's write. Three primitives are atomic in every store, including Supabase:
// `add` (claim a key once), `take` (delete and return, one winner) and `update` (read, change,
// write with a compare-and-swap, retried on a concurrent write).

/** What `update` gets and returns: the next value, or null to leave the key as it is. */
export type Change<T> = (current: T | null) => T | null

export interface Store {
  get<T = unknown>(key: string): Promise<T | null>
  /** Last write wins. For keys that several writers change, use `update`. */
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  /** Keys that start with `prefix`, with their values. */
  list<T = unknown>(prefix: string): Promise<Array<{ key: string; value: T }>>
  /** Writes only when the key is absent. True when this call wrote it: of two callers at once, exactly one gets true. */
  add(key: string, value: unknown): Promise<boolean>
  /** Deletes the key and returns what it held, or null. Of two callers at once, only one gets the value. */
  take<T = unknown>(key: string): Promise<T | null>
  /**
   * Reads, changes and writes one key without losing a concurrent write. `change` must be pure and
   * synchronous: it may run more than once when another writer got in between. Returning null
   * writes nothing. Resolves to the value the key now holds.
   */
  update<T = unknown>(key: string, change: Change<T>): Promise<T | null>
}

/** Thrown when `update` keeps meeting concurrent writes. */
export class StoreBusyError extends Error {
  constructor() {
    super('store busy: too many concurrent writes, try again')
  }
}

export const UPDATE_ATTEMPTS = 8

export function memoryStore(): Store {
  const data = new Map<string, unknown>()
  const read = <T>(key: string): T | null => (data.has(key) ? (structuredClone(data.get(key)) as T) : null)
  // No await between a read and its write: each call below is atomic in one JS process.
  return {
    get: async <T>(key: string) => read<T>(key),
    set: async (key, value) => void data.set(key, structuredClone(value)),
    delete: async (key) => void data.delete(key),
    list: async <T>(prefix: string) => [...data.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) as T })),
    async add(key, value) {
      if (data.has(key)) return false
      data.set(key, structuredClone(value))
      return true
    },
    async take<T>(key: string) {
      const value = read<T>(key)
      data.delete(key)
      return value
    },
    async update<T>(key: string, change: Change<T>) {
      const current = read<T>(key)
      const next = change(current)
      if (next === null) return current
      data.set(key, structuredClone(next))
      return structuredClone(next)
    },
  }
}

/** One JSON file, written atomically; fine for one developer's machine, not for serverless. */
export function fileStore(path: string): Store {
  let writing: Promise<void> = Promise.resolve()
  // One read of the file, shared: callers that arrive while it loads get the same object.
  let loading: Promise<Record<string, unknown>> | null = null
  const load = (): Promise<Record<string, unknown>> => {
    // A missing or broken file starts empty, as before.
    loading ??= readFile(path, 'utf8')
      .then((text) => JSON.parse(text) as Record<string, unknown>)
      .catch(() => ({}))
    return loading
  }
  const save = (data: Record<string, unknown>): Promise<void> => {
    writing = writing.then(async () => {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(`${path}.tmp`, JSON.stringify(data, null, 2))
      await rename(`${path}.tmp`, path)
    })
    return writing
  }
  return {
    get: async <T>(key: string) => ((await load())[key] as T | undefined) ?? null,
    async set(key, value) {
      const data = await load()
      data[key] = value
      await save(data)
    },
    async delete(key) {
      const data = await load()
      delete data[key]
      await save(data)
    },
    list: async <T>(prefix: string) =>
      Object.entries(await load())
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T })),
    // One process owns the file; with the cache loaded, each read-and-write below runs without an await in between.
    async add(key, value) {
      const data = await load()
      if (key in data) return false
      data[key] = value
      await save(data)
      return true
    },
    async take<T>(key: string) {
      const data = await load()
      if (!(key in data)) return null
      const value = data[key] as T
      delete data[key]
      await save(data)
      return value
    },
    async update<T>(key: string, change: Change<T>) {
      const data = await load()
      const current = key in data ? (structuredClone(data[key]) as T) : null
      const next = change(current)
      if (next === null) return current
      data[key] = structuredClone(next)
      await save(data)
      return next
    },
  }
}

type RestFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>

/** A write stamp later than `previous`, so a compare-and-swap on updated_at always sees a change. */
export function nextStamp(previous: string | null, now = Date.now()): string {
  const before = previous ? Date.parse(previous) : Number.NaN
  return new Date(Number.isFinite(before) ? Math.max(now, before + 1) : now).toISOString()
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Supabase PostgREST on table `kv` (see sql/kv.sql). `url` is the project URL.
 * - add: a plain insert; the primary key makes a second insert fail with 409.
 * - take: DELETE with return=representation; Postgres gives the row to one deleter only.
 * - update: read the row with its updated_at, then PATCH only where updated_at is still that
 *   value (return=representation says whether a row matched); no match means another writer
 *   got in between, so it reads again. A missing row is created with an insert (409: retry).
 */
export function supabaseStore(url: string, serviceKey: string, table = 'kv', fetcher: RestFetch = (u, i) => fetch(u, i), wait: (ms: number) => Promise<void> = pause): Store {
  const base = `${url.replace(/\/$/, '')}/rest/v1/${table}`
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }
  const check = async (response: { ok: boolean; status: number; text(): Promise<string> }, what: string) => {
    if (!response.ok) throw new Error(`store ${what} failed (${response.status})`)
  }
  const keyIs = (key: string) => `key=eq.${encodeURIComponent(key)}`

  /** Inserts a new row; false when the key already exists. */
  async function insert(key: string, value: unknown): Promise<boolean> {
    const response = await fetcher(base, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify({ key, value, updated_at: nextStamp(null) }) })
    if (response.status === 409) return false
    await check(response, 'add')
    return true
  }

  return {
    add: insert,
    async take<T>(key: string) {
      const response = await fetcher(`${base}?${keyIs(key)}&select=value`, { method: 'DELETE', headers: { ...headers, Prefer: 'return=representation' } })
      await check(response, 'take')
      const rows = (await response.json()) as Array<{ value: T }>
      return rows[0]?.value ?? null
    },
    async update<T>(key: string, change: Change<T>) {
      for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt += 1) {
        if (attempt > 0) await wait(Math.round(Math.random() * 20 * attempt))
        const read = await fetcher(`${base}?${keyIs(key)}&select=value,updated_at`, { method: 'GET', headers })
        await check(read, 'update')
        const row = ((await read.json()) as Array<{ value: T; updated_at: string }>)[0]
        const next = change(row ? row.value : null)
        if (next === null) return row ? row.value : null
        if (!row) {
          if (await insert(key, next)) return next
          continue
        }
        const write = await fetcher(`${base}?${keyIs(key)}&updated_at=eq.${encodeURIComponent(row.updated_at)}&select=key`, {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=representation' },
          body: JSON.stringify({ value: next, updated_at: nextStamp(row.updated_at) }),
        })
        await check(write, 'update')
        if (((await write.json()) as unknown[]).length === 1) return next
      }
      throw new StoreBusyError()
    },
    async get<T>(key: string) {
      const response = await fetcher(`${base}?${keyIs(key)}&select=value`, { method: 'GET', headers })
      await check(response, 'get')
      const rows = (await response.json()) as Array<{ value: T }>
      return rows[0]?.value ?? null
    },
    async set(key, value) {
      const response = await fetcher(base, { method: 'POST', headers: { ...headers, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ key, value, updated_at: nextStamp(null) }) })
      await check(response, 'set')
    },
    async delete(key) {
      const response = await fetcher(`${base}?${keyIs(key)}`, { method: 'DELETE', headers })
      await check(response, 'delete')
    },
    async list<T>(prefix: string) {
      const like = encodeURIComponent(`${prefix.replace(/[%_]/g, (c) => `\\${c}`)}*`)
      const response = await fetcher(`${base}?key=like.${like}&select=key,value`, { method: 'GET', headers })
      await check(response, 'list')
      return (await response.json()) as Array<{ key: string; value: T }>
    },
  }
}

/** File store locally, Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set. */
export function storeFromEnv(env: Readonly<Record<string, string | undefined>>, localPath: string): Store {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  return url && key ? supabaseStore(url, key, env.SUPABASE_KV_TABLE?.trim() || 'kv') : fileStore(localPath)
}
