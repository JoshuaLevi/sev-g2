// The countdown ring: a lit arc that empties over a period, minutes in the middle, a solid
// disc when the time is up. Sampled at known points; no anti-aliasing, so values are exact.
import { describe, expect, it } from 'vitest'
import { isRingKey, ringFromKey, ringKey, ringStroke, ringTimer, withRingImages, type RingSpec } from '../src/art/ring'
import { DIM, LIT, MID, polar } from '../src/art/shapes'
import type { Raster } from '../src/glasses/raster'

const at = (r: Raster, x: number, y: number): number => r.pixels[Math.floor(y) * r.width + Math.floor(x)]!
/** A pixel in the middle of the ring band at a clockwise turn from 12 o'clock. */
function onBand(r: Raster, turn: number): number {
  const c = r.width / 2
  const outer = r.width / 2 - 1
  const [x, y] = polar(c, c, outer - ringStroke(r.width) / 2, turn)
  return at(r, x, y)
}
/** Values inside a centred box (the label area). */
function inBox(r: Raster, half: number): number[] {
  const c = r.width / 2
  const out: number[] = []
  for (let y = Math.floor(c - half); y < c + half; y += 1) for (let x = Math.floor(c - half); x < c + half; x += 1) out.push(at(r, x, y))
  return out
}

const spec = (o: Partial<RingSpec> = {}): RingSpec => ({ size: 128, fraction: 1, label: '', state: 'counting', ...o })

describe('ringTimer', () => {
  it('is a square of the asked size with a stroke of at least 3 px (12 px at 128)', () => {
    const r = ringTimer(spec())
    expect([r.width, r.height]).toEqual([128, 128])
    expect(ringStroke(128)).toBe(12)
    expect(ringStroke(56)).toBe(5)
    expect(ringStroke(20)).toBe(3)
  })

  it('counting: the remaining share is a lit band from 12 o clock clockwise, the spent part a thin dim line', () => {
    const r = ringTimer(spec({ fraction: 0.25 }))
    expect(onBand(r, 0.02)).toBe(LIT)
    expect(onBand(r, 0.2)).toBe(LIT)
    expect(onBand(r, 0.3)).toBe(DIM)
    expect(onBand(r, 0.75)).toBe(DIM)
    // The dim track is thin: the band's outer edge is off where the ring is spent.
    const [ox, oy] = polar(64, 64, 63 - 1.5, 0.75)
    expect(at(r, ox, oy)).toBe(0)
    // Corners and the empty middle stay off (transparent on the lens).
    expect(at(r, 1, 1)).toBe(0)
    expect(at(r, 64, 64)).toBe(0)
  })

  it('a full ring and an empty one', () => {
    const full = ringTimer(spec({ fraction: 1 }))
    const empty = ringTimer(spec({ fraction: 0 }))
    for (const t of [0.1, 0.4, 0.6, 0.9]) {
      expect(onBand(full, t)).toBe(LIT)
      expect(onBand(empty, t)).toBe(DIM)
    }
  })

  it('draws the minutes in the middle in the pixel font, lit', () => {
    const r = ringTimer(spec({ fraction: 0.5, label: '12' }))
    const label = inBox(r, 24)
    expect(label.filter((v) => v === LIT).length).toBeGreaterThan(100)
    expect(label.every((v) => v === 0 || v === LIT)).toBe(true)
  })

  it('due: a full mid disc with the digits cut out', () => {
    const r = ringTimer(spec({ state: 'due', label: '0' }))
    expect(onBand(r, 0.5)).toBe(MID)
    expect(at(r, 64, 30)).toBe(MID)
    const label = inBox(r, 18)
    expect(label.filter((v) => v === 0).length).toBeGreaterThan(20)
    expect(label.filter((v) => v === MID).length).toBeGreaterThan(20)
    expect(label.some((v) => v === LIT)).toBe(false)
  })

  it('late: a solid lit disc with LATE cut out when it fits, a plain disc when it does not', () => {
    const big = ringTimer(spec({ state: 'late' }))
    expect(at(big, 64, 20)).toBe(LIT)
    expect(inBox(big, 30).filter((v) => v === 0).length).toBeGreaterThan(50)
    const small = ringTimer(spec({ size: 56, state: 'late' }))
    expect(inBox(small, 12).every((v) => v === LIT)).toBe(true)
  })

  it('two digits fit the 56 px ring at cell 3', () => {
    const r = ringTimer(spec({ size: 56, fraction: 0.8, label: '12' }))
    expect(inBox(r, 12).filter((v) => v === LIT).length).toBeGreaterThan(30)
  })

  it('leaves a label out when it would not fit inside the ring', () => {
    const r = ringTimer(spec({ size: 40, fraction: 0.5, label: '120' }))
    expect(inBox(r, 8).every((v) => v === 0)).toBe(true)
  })

  it('only draws characters the pixel font knows', () => {
    const r = ringTimer(spec({ label: 'x4y' }))
    expect(inBox(r, 20).filter((v) => v === LIT).length).toBeGreaterThan(0)
  })
})

describe('ringTimer with a set radius, stroke and cell (Tilt: 144 px, radius 60, 10 px, cell 5)', () => {
  const tilt = spec({ size: 144, radius: 60, stroke: 10, cell: 5, fraction: 0.5, label: '7' })

  it('draws the band between radius - stroke and radius', () => {
    const r = ringTimer(tilt)
    expect([r.width, r.height]).toEqual([144, 144])
    // On the band at 12 o clock (y = 72 - 55) it is lit; outside the radius it is off.
    expect(at(r, 72, 72 - 55)).toBe(LIT)
    expect(at(r, 72, 72 - 64)).toBe(0)
    // The spent half (left side) is the thin dim line in the band's middle.
    expect(at(r, 72 - 55, 72)).toBe(DIM)
  })

  it('draws the label at the asked cell when it fits', () => {
    const r = ringTimer(tilt)
    // Cell 5: a digit is 25 px wide and 45 px high, centred.
    const rows = Array.from({ length: 144 }, (_, y) => (at(r, 72, y) === LIT && y > 20 && y < 124 ? y : null)).filter((y): y is number => y !== null)
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThanOrEqual(40)
  })

  it('keeps the overrides in the key, and plain keys stay as they were', () => {
    expect(ringKey(tilt)).toBe('ring-144r60s10c5-counting-500-7')
    expect(ringFromKey('ring-144r60s10c5-counting-500-7')).toEqual({ size: 144, radius: 60, stroke: 10, cell: 5, fraction: 0.5, label: '7', state: 'counting' })
    expect(ringKey(spec({ size: 128, fraction: 0.5, label: '7' }))).toBe('ring-128-counting-500-7')
    expect(ringFromKey('ring-144r80-counting-500-7')).toBeNull()
    expect(ringFromKey('ring-144s2-counting-500-7')).toBeNull()
  })
})

describe('ring keys', () => {
  it('round-trip, with the fraction kept to thousandths and unknown characters dropped', () => {
    const s = spec({ size: 56, fraction: 0.33333, label: '4m', state: 'counting' })
    expect(ringKey(s)).toBe('ring-56-counting-333-4')
    expect(isRingKey(ringKey(s))).toBe(true)
    expect(ringFromKey(ringKey(s))).toEqual({ size: 56, fraction: 0.333, label: '4', state: 'counting' })
    expect(ringFromKey('ring-128-late-0-')).toEqual({ size: 128, fraction: 0, label: '', state: 'late' })
  })

  it('the same minute gives the same key, so the image is sent at most once a minute', () => {
    expect(ringKey(spec({ fraction: 4 / 15, label: '4' }))).toBe(ringKey(spec({ fraction: 4 / 15 + 0.0001, label: '4' })))
  })

  it('refuses keys that are not rings or are out of range', () => {
    for (const key of ['initials-AB', 'ring-0-counting-500-1', 'ring-999-counting-500-1', 'ring-56-blink-500-1', 'ring-56-counting-2000-1', 'ring-56-counting']) expect(ringFromKey(key), key).toBeNull()
  })
})

describe('withRingImages', () => {
  it('registers a drawer once for each ring key on a page, and leaves other keys alone', () => {
    const drawers = new Map<string, () => Raster>()
    const images = { has: (k: string) => drawers.has(k), register: (k: string, d: () => Raster) => void drawers.set(k, d) }
    const key = ringKey(spec({ size: 56, fraction: 0.5, label: '7' }))
    const page = { name: 'p', menu: [], containers: [{ kind: 'image' as const, id: 1, name: 'ring', x: 0, y: 0, width: 56, height: 56, imageKey: key }, { kind: 'image' as const, id: 2, name: 'tile', x: 100, y: 0, width: 96, height: 96, imageKey: 'initials-AB' }] }
    expect(withRingImages(images, page)).toBe(page)
    expect([...drawers.keys()]).toEqual([key])
    expect(drawers.get(key)!().width).toBe(56)
    const first = drawers.get(key)
    withRingImages(images, page)
    expect(drawers.get(key)).toBe(first)
  })
})
