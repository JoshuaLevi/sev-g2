// The pure part of npm run measure:slack: percentiles and the summary it publishes.
import { describe, expect, it } from 'vitest'
import { percentile, summarize, type Run } from '../scripts/measure-slack-lib'

describe('measure:slack summary', () => {
  it('percentiles use the nearest rank on sorted values', () => {
    const values = [500, 100, 400, 200, 300]
    expect(percentile(values, 50)).toBe(300)
    expect(percentile(values, 95)).toBe(500)
    expect(percentile([7], 95)).toBe(7)
    expect(percentile([], 50)).toBeNull()
  })

  it('summarizes runs: p50 and p95 per timing, and how many double taps posted once', () => {
    const runs: Run[] = Array.from({ length: 10 }, (_, i) => ({ run: i + 1, sendToServerMs: 1000 + i * 100, sendToLensMs: 3000 + i * 200, tapToSlackMs: 400 + i * 10, repliesInThread: i === 9 ? 2 : 1 }))
    const s = summarize(runs)
    expect(s.runs).toBe(10)
    expect(s.sendToServer).toEqual({ p50: 1400, p95: 1900 })
    expect(s.sendToLens).toEqual({ p50: 3800, p95: 4800 })
    expect(s.tapToSlack).toEqual({ p50: 440, p95: 490 })
    expect(s.doubleTapPostedOnce).toBe(9)
  })

  it('a run whose card never came counts as missed, not as zero', () => {
    const s = summarize([{ run: 1, sendToServerMs: null, sendToLensMs: null, tapToSlackMs: null, repliesInThread: 0 }])
    expect(s).toMatchObject({ runs: 1, missed: 1, sendToServer: { p50: null, p95: null } })
  })
})
