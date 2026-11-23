import { describe, expect, it } from 'vitest'
import { browserStore } from '../src/app/storage'

function fakeLocalStorage() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data }
}

describe('browserStore', () => {
  it('keeps values in the given storage under a prefix', async () => {
    const storage = fakeLocalStorage()
    const store = browserStore(storage)!
    await store.set('device.secret', 'abc')
    expect(await store.get('device.secret')).toBe('abc')
    expect([...storage.data.keys()]).toEqual(['headsup.device.secret'])
  })

  it('is null when there is no storage', () => {
    expect(browserStore(null)).toBeNull()
  })
})
