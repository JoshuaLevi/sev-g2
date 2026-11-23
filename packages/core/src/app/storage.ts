// Persistence goes through the SDK's host storage. Browser storage (localStorage, IndexedDB)
// is wiped on every full relaunch because the package is served from a new port.

export interface KeyValueStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

export interface StorageBridge {
  getLocalStorage(key: string): Promise<string>
  setLocalStorage(key: string, value: string): Promise<boolean>
}

export function bridgeStore(bridge: StorageBridge): KeyValueStore {
  return {
    async get(key) {
      const value = await bridge.getLocalStorage(key)
      return value === '' ? null : value
    },
    async set(key, value) {
      const ok = await bridge.setLocalStorage(key, value)
      if (!ok) throw new Error(`could not save "${key}" to host storage`)
    },
  }
}

/**
 * The page's own localStorage, as a backup for development only. The Even Hub simulator
 * forgets host storage on every launch but its WebView keeps localStorage, so a dev page can
 * keep its device (and the access code, Google and Telegram links on the server) across
 * launches. A packed app must not use it: on the glasses browser storage is wiped on relaunch
 * and other Hub apps may share the origin. Null when there is no storage.
 */
export function browserStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null = pageStorage(), prefix = 'headsup.'): KeyValueStore | null {
  if (!storage) return null
  return {
    async get(key) {
      return storage.getItem(prefix + key)
    },
    async set(key, value) {
      storage.setItem(prefix + key, value)
    },
  }
}

function pageStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function memoryStore(): KeyValueStore {
  const values = new Map<string, string>()
  return {
    async get(key) {
      return values.get(key) ?? null
    },
    async set(key, value) {
      values.set(key, value)
    },
  }
}

export async function saveJson(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  await store.set(key, JSON.stringify(value))
}

/** Returns null when the key is missing, the JSON is corrupt or the parser rejects it. */
export async function loadJson<T>(store: KeyValueStore, key: string, parse: (value: unknown) => T | null): Promise<T | null> {
  const raw = await store.get(key)
  if (raw === null) return null
  try {
    return parse(JSON.parse(raw))
  } catch {
    return null
  }
}
