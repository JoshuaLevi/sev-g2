import { describe, expect, it, vi } from 'vitest'
import { startHeartbeat, type BeatWorker } from '../src/app/heartbeat'

describe('heartbeat', () => {
  it('merges beats from all sources and drops the ones that come too close together', () => {
    let t = 0
    const fns: Array<() => void> = []
    const worker: BeatWorker = { onmessage: null, terminate: vi.fn() }
    const workerBeat = () => worker.onmessage?.({} as MessageEvent)
    const onBeat = vi.fn()
    startHeartbeat(onBeat, 1000, {
      now: () => t,
      createWorker: () => worker,
      nativeSetInterval: (fn) => fns.push(fn),
      shadowSetInterval: (fn) => fns.push(fn),
    })
    t = 1000
    fns.forEach((f) => f())
    workerBeat()
    expect(onBeat).toHaveBeenCalledTimes(1)
    t = 2000
    workerBeat()
    expect(onBeat).toHaveBeenCalledTimes(2)
  })

  it('still beats on the shadow timer alone, and stops', () => {
    let t = 0
    let shadow: () => void = () => undefined
    const onBeat = vi.fn()
    const stop = startHeartbeat(onBeat, 1000, { now: () => t, shadowSetInterval: (fn) => (shadow = fn) })
    t = 1000
    shadow()
    stop()
    t = 3000
    shadow()
    expect(onBeat).toHaveBeenCalledTimes(1)
  })
})
