// once(): one write per key across instances. Two "instances" here are two calls on one shared
// store, the way two Vercel functions share the Supabase table.
import { describe, expect, it } from 'vitest'
import { once, sweepOnce, type OnceRecord } from '../src/once'
import { memoryStore } from '../src/store'

const instant = async () => undefined

describe('once', () => {
  it('runs the write once; a parallel call for the same key waits and gets the same result', async () => {
    const store = memoryStore()
    let runs = 0
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const write = async () => {
      runs += 1
      await gate
      return { sentAt: 1234 }
    }
    let t = 0
    const now = () => t
    const pause = async (ms: number) => {
      t += ms
      if (t >= 600) release()
    }
    const [a, b] = await Promise.all([once(store, 'once:reply:d1:k1', write, { now, pause }), once(store, 'once:reply:d1:k1', write, { now, pause })])
    expect(runs).toBe(1)
    expect([a.kind, b.kind].sort()).toEqual(['ran', 'replay'])
    expect(a.kind !== 'busy' && a.value).toEqual({ sentAt: 1234 })
    expect(b.kind !== 'busy' && b.value).toEqual({ sentAt: 1234 })
    // Later retries replay too, without running.
    expect(await once(store, 'once:reply:d1:k1', write, { now, pause: instant })).toEqual({ kind: 'replay', value: { sentAt: 1234 } })
    expect(runs).toBe(1)
  })

  it('says busy when the first call is still running after the wait', async () => {
    const store = memoryStore()
    let t = 0
    await store.add('once:k', { state: 'running', at: 0, by: 'other' } satisfies OnceRecord)
    const result = await once(store, 'once:k', async () => 'mine', { now: () => t, pause: async (ms) => void (t += ms), waitMs: 2000 })
    expect(result).toEqual({ kind: 'busy' })
  })

  it('a failed run frees the key, and exactly one retry runs', async () => {
    const store = memoryStore()
    await expect(once(store, 'once:k', async () => Promise.reject(new Error('Telegram is down')), { pause: instant })).rejects.toThrow('Telegram is down')
    expect((await store.get<OnceRecord>('once:k'))?.state).toBe('failed')
    let runs = 0
    const retry = () => once(store, 'once:k', async () => (runs += 1), { pause: instant })
    const results = await Promise.all([retry(), retry()])
    expect(runs).toBe(1)
    expect(results.map((r) => r.kind).sort()).toEqual(['ran', 'replay'])
  })

  it('takes over a claim whose instance died', async () => {
    const store = memoryStore()
    const t = 10 * 60_000
    await store.add('once:k', { state: 'running', at: 0, by: 'dead' } satisfies OnceRecord)
    expect(await once(store, 'once:k', async () => 'retried', { now: () => t, pause: instant })).toEqual({ kind: 'ran', value: 'retried' })
  })

  it('sweeps old records only', async () => {
    const store = memoryStore()
    await store.set('once:a', { state: 'done', at: 0, by: 'x' })
    await store.set('once:b', { state: 'done', at: 90_000_000, by: 'x' })
    expect(await sweepOnce(store, 'once:', 90_000_001)).toBe(1)
    expect((await store.list('once:')).map((r) => r.key)).toEqual(['once:b'])
  })
})
