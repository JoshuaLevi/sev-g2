// The day strip as pixels: where each kind of block lands and how bright, the gaps between
// meetings, the present moment, and the image key that carries the whole day.
import { describe, expect, it } from 'vitest'
import { DAY_STRIP, dayStripKey, drawDayStrip, parseDayStripKey } from '../src/art/daystrip'
import { DIM, LIT, MID } from '../src/art/shapes'
import { LIMITS } from '../src/screens/limits'

const at = (hh: number, mm = 0) => hh * 60 + mm
/** x of a time: 24 px an hour from 08:00. */
const x = (hh: number, mm = 0) => Math.round(((at(hh, mm) - 8 * 60) / 60) * 24)
const px = (r: ReturnType<typeof drawDayStrip>, px: number, py: number) => r.pixels[py * r.width + px]
const MIDDLE = 30

describe('day strip', () => {
  it('is 288 x 64, the size an image container takes, with a dim baseline for an empty day', () => {
    const r = drawDayStrip({ busy: [] })
    expect([r.width, r.height]).toEqual([DAY_STRIP.width, DAY_STRIP.height])
    expect(r.width).toBeLessThanOrEqual(LIMITS.imageWidth[1])
    expect(r.height).toBeLessThanOrEqual(LIMITS.imageHeight[1])
    expect(px(r, 10, 58)).toBe(DIM)
    expect(px(r, 10, MIDDLE)).toBe(0)
  })

  it('draws busy time solid MID at 24 px an hour, with 2 px between meetings back to back', () => {
    const r = drawDayStrip({ busy: [{ from: at(9), to: at(10) }, { from: at(10), to: at(11) }] })
    expect(px(r, x(9), MIDDLE)).toBe(MID)
    expect(px(r, x(10) - 3, MIDDLE)).toBe(MID)
    // The gap: the last 2 px of the first meeting stay dark.
    expect(px(r, x(10) - 1, MIDDLE)).toBe(0)
    expect(px(r, x(10) - 2, MIDDLE)).toBe(0)
    expect(px(r, x(10), MIDDLE)).toBe(MID)
    expect(px(r, x(9) - 1, MIDDLE)).toBe(0)
  })

  it('outlines the meeting that runs now in LIT, 3 px, hollow, with the present moment as a LIT line', () => {
    const r = drawDayStrip({ busy: [{ from: at(14), to: at(15) }], current: { from: at(14), to: at(15) }, now: at(14, 30) })
    const left = x(14)
    expect([0, 1, 2].map((d) => px(r, left + d, MIDDLE))).toEqual([LIT, LIT, LIT])
    expect(px(r, left + 3, MIDDLE)).toBe(0)
    expect(px(r, left + 8, 6)).toBe(LIT)
    const line = x(14, 30)
    expect(px(r, line, 0)).toBe(LIT)
    expect(px(r, line, 63)).toBe(LIT)
    expect(px(r, line - 3, 0)).toBe(0)
  })

  it('draws the block the wearer just added solid LIT, apart from the MID meetings', () => {
    const r = drawDayStrip({ busy: [{ from: at(9), to: at(12) }], added: [{ from: at(13), to: at(14) }], now: at(11) })
    expect(px(r, x(13) + 5, MIDDLE)).toBe(LIT)
    expect(px(r, x(9) + 5, MIDDLE)).toBe(MID)
    expect(px(r, x(12, 30), MIDDLE)).toBe(0)
  })

  it('clips to 08:00-20:00 and leaves out what falls outside', () => {
    const r = drawDayStrip({ busy: [{ from: at(7), to: at(8, 30) }, { from: at(21), to: at(22) }], now: at(21) })
    expect(px(r, 0, MIDDLE)).toBe(MID)
    expect(px(r, x(8, 30) + 2, MIDDLE)).toBe(0)
    expect([...r.pixels.slice(0, r.width)].every((v) => v === 0)).toBe(true)
  })

  it('keeps the whole day in its key, with the present moment in 5-minute steps', () => {
    const day = { busy: [{ from: at(9), to: at(10) }], current: { from: at(9), to: at(10) }, added: [{ from: at(13), to: at(14) }], now: at(9, 37) }
    const key = dayStripKey(day)
    expect(key).toBe('daystrip-n575-b540.600-c540.600-a780.840')
    expect(parseDayStripKey(key)).toEqual({ ...day, now: at(9, 35) })
    expect(dayStripKey({ ...day, now: at(9, 39) })).toBe(key)
    expect(dayStripKey({ ...day, now: at(9, 40) })).not.toBe(key)
    expect(parseDayStripKey(dayStripKey({ busy: [] }))).toEqual({ busy: [], added: [], current: null, now: null })
    expect(parseDayStripKey('initials-AB')).toBeNull()
  })
})
