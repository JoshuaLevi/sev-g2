import { describe, expect, it, vi } from 'vitest'
import { bridgeStore, loadJson, memoryStore, saveJson } from '../src/app/storage'

describe('memoryStore', () => {
  it('returns null for unknown keys and the stored value otherwise', async () => {
    const store = memoryStore()
    expect(await store.get('k')).toBeNull()
    await store.set('k', 'v')
    expect(await store.get('k')).toBe('v')
  })
})

describe('bridgeStore', () => {
  it('maps the empty string the SDK returns for a missing key to null', async () => {
    const bridge = { getLocalStorage: vi.fn(async () => ''), setLocalStorage: vi.fn(async () => true) }
    expect(await bridgeStore(bridge).get('k')).toBeNull()
  })

  it('throws when the host refuses a write', async () => {
    const bridge = { getLocalStorage: vi.fn(async () => ''), setLocalStorage: vi.fn(async () => false) }
    await expect(bridgeStore(bridge).set('k', 'v')).rejects.toThrow('could not save "k"')
  })
})

describe('loadJson and saveJson', () => {
  it('round-trips a value', async () => {
    const store = memoryStore()
    await saveJson(store, 'state', { a: 1 })
    expect(await loadJson(store, 'state', (v) => v as { a: number })).toEqual({ a: 1 })
  })

  it('returns null for corrupt JSON instead of throwing', async () => {
    const store = memoryStore()
    await store.set('state', '{broken')
    expect(await loadJson(store, 'state', (v) => v)).toBeNull()
  })

  it('returns null when the parser rejects the value', async () => {
    const store = memoryStore()
    await saveJson(store, 'state', { a: 1 })
    expect(await loadJson(store, 'state', () => null)).toBeNull()
  })
})
