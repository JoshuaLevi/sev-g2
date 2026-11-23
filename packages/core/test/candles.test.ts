import { describe, expect, it } from 'vitest'
import { CANDLE_LAYOUT, drawCandles, priceToY, ZONE, type Candle } from '../src/art/candles'
import { DIM, LIT, MID } from '../src/art/shapes'
import type { Raster } from '../src/glasses/raster'

const W = 288
const H = 128
const { gutter, pad, body, wick } = CANDLE_LAYOUT
const plotW = W - gutter

const px = (r: Raster, x: number, y: number): number => r.pixels[y * r.width + x]!
const count = (r: Raster, value: number, x0 = 0, x1 = r.width, y0 = 0, y1 = r.height): number => {
  let n = 0
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (px(r, x, y) === value) n += 1
  return n
}
/** Rows that hold at least `min` pixels of this value inside the plot. */
const rowsWith = (r: Raster, value: number, min: number): number[] => {
  const out: number[] = []
  for (let y = 0; y < r.height; y += 1) if (count(r, value, 0, plotW, y, y + 1) >= min) out.push(y)
  return out
}

/** 20 candles drifting up from 1,700 to about 1,760, every fifth one down. */
function series(n = 20): Candle[] {
  return Array.from({ length: n }, (_, i) => {
    const base = 1_700 + i * 3
    const down = i % 5 === 4
    return { open: down ? base + 2 : base, close: down ? base - 1 : base + 2, high: base + 4, low: base - 3 }
  })
}

describe('candle chart', () => {
  it('draws flat bodies of 7 px and wicks of 3 px: rising MID, falling DIM, never LIT', () => {
    const r = drawCandles(W, H, { candles: series() })
    expect(count(r, LIT)).toBe(0)
    expect(count(r, MID)).toBeGreaterThan(0)
    expect(count(r, DIM)).toBeGreaterThan(0)
    // The first candle rises: its body row is 7 px wide, its wick row (above the body) 3 px.
    const slot = plotW / 20
    const x0 = Math.floor((slot - body) / 2)
    const bodyY = Math.round((priceToY(1_701, { lo: 1_697, hi: 1_761, height: H }) + priceToY(1_700, { lo: 1_697, hi: 1_761, height: H })) / 2)
    expect(count(r, MID, 0, Math.ceil(slot), bodyY, bodyY + 1)).toBe(body)
    const wickY = Math.round(priceToY(1_703.5, { lo: 1_697, hi: 1_761, height: H }))
    expect(count(r, MID, 0, Math.ceil(slot), wickY, wickY + 1)).toBe(wick)
    expect(px(r, x0, bodyY)).toBe(MID)
    // Nothing is drawn in the gutter without a gauge.
    expect(count(r, MID, plotW, W) + count(r, DIM, plotW, W)).toBe(0)
  })

  it('keeps a near stop in the range: a dashed LIT line of 3 px where the price is', () => {
    const r = drawCandles(W, H, { candles: series(), levels: [{ price: 1_680, value: LIT, pin: true }] })
    const rows = rowsWith(r, LIT, 40)
    expect(rows).toHaveLength(3)
    // The range widened to hold the stop: its centre row is at the bottom of the plot, inside the padding.
    expect(rows[1]!).toBeLessThanOrEqual(H - pad)
    expect(rows[0]!).toBeGreaterThan(H / 2)
    // Dashed: about half of the plot width is lit on the line.
    const lit = count(r, LIT, 0, plotW, rows[1]!, rows[1]! + 1)
    expect(lit).toBeGreaterThan(plotW * 0.4)
    expect(lit).toBeLessThan(plotW * 0.6)
  })

  it('a stop more than 10 % away stays in view: on the edge, with a 3 px arrow pointing past it', () => {
    const far = drawCandles(W, H, { candles: series(), levels: [{ price: 1_400, value: LIT, pin: true }] })
    const near = drawCandles(W, H, { candles: series() })
    const rows = rowsWith(far, LIT, 40)
    expect(rows).toHaveLength(3)
    expect(rows[1]!).toBe(H - pad)
    // The candles keep clear of the edge line: no candle pixel shares its rows.
    expect(count(far, MID, 0, plotW, rows[0]!, rows[2]! + 1) + count(far, DIM, 0, plotW, rows[0]!, rows[2]! + 1)).toBe(0)
    expect(count(near, MID)).toBeGreaterThan(0)
    // The arrow: lit pixels above the edge line, near the right end of the plot.
    const arrow = count(far, LIT, plotW - 30, plotW, 0, rows[0]!)
    expect(arrow).toBeGreaterThan(15)
    expect(count(far, LIT, 0, plotW - 30, 0, rows[0]!)).toBe(0)
    // A stop far above (a short's) goes to the top edge.
    const above = rowsWith(drawCandles(W, H, { candles: series(), levels: [{ price: 2_100, value: LIT, pin: true }] }), LIT, 40)
    expect(above[1]).toBe(pad)
  })

  it('candles keep a third of the height: a stop that would squash them more sits on the edge with the arrow', () => {
    // Testnet-like: 20 candles within 4 USDT around 1,724, a stop 4.3 % below.
    const flat: Candle[] = Array.from({ length: 20 }, (_, i) => ({ open: 1_723 + (i % 3), close: 1_724 + (i % 2), high: 1_726, low: 1_722 }))
    const r = drawCandles(W, H, { candles: flat, levels: [{ price: 1_650, value: LIT, pin: true }], gauge: { to: 1_650, value: MID } })
    const rows = rowsWith(r, LIT, 40)
    expect(rows[1]!).toBe(H - pad)
    expect(count(r, LIT, plotW - 30, plotW, 0, rows[0]!)).toBeGreaterThan(15)
    // The candles span at least a third of the plot, so they stay readable.
    const candleRows = Array.from({ length: H }, (_, y) => y).filter((y) => count(r, MID, 0, plotW, y, y + 1) + count(r, DIM, 0, plotW, y, y + 1) > 0)
    expect(candleRows.at(-1)! - candleRows[0]! + 1).toBeGreaterThanOrEqual(Math.floor((H - 2 * pad - CANDLE_LAYOUT.edge) / 3))
    // The gauge still runs from the price to the edge where the stop sits.
    expect(count(r, MID, plotW, W, H - pad - 4, H - pad - 3)).toBe(CANDLE_LAYOUT.gaugeWidth)
  })

  it('puts a tick at a chosen candle (at), clamped to the series; without at it marks the newest', () => {
    const candles = series()
    const slot = plotW / candles.length
    const columns = (r: Raster): number[] => Array.from({ length: plotW }, (_, x) => x).filter((x) => count(r, LIT, x, x + 1) > 0)
    const at5 = columns(drawCandles(W, H, { candles, levels: [{ price: candles[5]!.close, value: LIT, style: 'tick', at: 5 }] }))
    expect(at5.length).toBe(body + 8)
    expect(Math.abs((at5[0]! + at5.at(-1)!) / 2 - (5 * slot + slot / 2))).toBeLessThanOrEqual(1)
    const newest = columns(drawCandles(W, H, { candles, levels: [{ price: candles[19]!.close, value: LIT, style: 'tick' }] }))
    expect(Math.abs((newest[0]! + newest.at(-1)!) / 2 - (19 * slot + slot / 2))).toBeLessThanOrEqual(1)
    const beyond = columns(drawCandles(W, H, { candles, levels: [{ price: candles[19]!.close, value: LIT, style: 'tick', at: 99 }] }))
    expect(beyond).toEqual(newest)
  })

  it('fills a zone between two prices under the candles, darker than DIM so falling candles stay visible', () => {
    expect(ZONE).toBeLessThan(DIM)
    const candles = series()
    const r = drawCandles(W, H, { candles, zones: [{ from: 1_740, to: 1_710 }] })
    const range = { lo: Math.min(...candles.map((c) => c.low)), hi: Math.max(...candles.map((c) => c.high)), height: H }
    const rows = rowsWith(r, ZONE, 10)
    expect(Math.abs(rows[0]! - Math.round(priceToY(1_740, range)))).toBeLessThanOrEqual(1)
    expect(Math.abs(rows.at(-1)! - Math.round(priceToY(1_710, range)))).toBeLessThanOrEqual(1)
    // Candles are drawn over the zone: inside its rows there are still MID and DIM pixels.
    expect(count(r, MID, 0, plotW, rows[0]!, rows.at(-1)! + 1)).toBeGreaterThan(0)
    expect(count(r, DIM, 0, plotW, rows[0]!, rows.at(-1)! + 1)).toBeGreaterThan(0)
    // Nothing of the zone outside the plot or outside its rows.
    expect(count(r, ZONE, plotW, W)).toBe(0)
    expect(count(r, ZONE, 0, plotW, 0, rows[0]! - 1)).toBe(0)
  })

  it('runs a zone to the edge where its pinned stop sits when the stop is beyond the range', () => {
    const candles = series()
    const last = candles[19]!.close
    const stop = Math.round(last * 0.8)
    const r = drawCandles(W, H, { candles, levels: [{ price: stop, value: LIT, pin: true }], zones: [{ from: last, to: stop, value: 40 }] })
    const rows = rowsWith(r, 40, 10)
    expect(rows.at(-1)!).toBeGreaterThanOrEqual(H - pad - 2)
    expect(rows.at(-1)!).toBeLessThanOrEqual(H - pad + 1)
  })

  it('draws an unpinned level (the entry) only when it is within 10 %', () => {
    const within = drawCandles(W, H, { candles: series(), levels: [{ price: 1_710, value: DIM }] })
    expect(rowsWith(within, DIM, 40)).toHaveLength(3)
    const far = drawCandles(W, H, { candles: series(), levels: [{ price: 1_200, value: DIM }] })
    expect(rowsWith(far, DIM, 40)).toEqual([])
  })

  it('a tick marks one price at the newest candle only (a fill)', () => {
    const r = drawCandles(W, H, { candles: series(), levels: [{ price: 1_758, value: LIT, style: 'tick' }] })
    const rows = rowsWith(r, LIT, 1)
    expect(rows).toHaveLength(3)
    const lit = count(r, LIT)
    expect(lit).toBeLessThan(3 * (plotW / 20 + 10))
    // All of it sits over the last candle's slot.
    expect(count(r, LIT, 0, plotW - Math.ceil(plotW / 20) - 4)).toBe(0)
  })

  it('the gauge is a 12 px MID bar in the gutter from the newest close to the stop', () => {
    const r = drawCandles(W, H, { candles: series(), levels: [{ price: 1_680, value: LIT, pin: true }], gauge: { to: 1_680, value: MID } })
    const range = { lo: 1_680, hi: 1_761, height: H }
    const top = Math.round(priceToY(series().at(-1)!.close, range))
    const bottom = Math.round(priceToY(1_680, range))
    const column = (y: number) => count(r, MID, plotW, W, y, y + 1)
    expect(column(Math.round((top + bottom) / 2))).toBe(CANDLE_LAYOUT.gaugeWidth)
    expect(column(top - 4)).toBe(0)
    expect(column(bottom + 4)).toBe(0)
  })

  it('is deterministic, and blank with fewer than two candles', () => {
    const a = drawCandles(W, H, { candles: series(), levels: [{ price: 1_690, value: LIT, pin: true }] })
    const b = drawCandles(W, H, { candles: series(), levels: [{ price: 1_690, value: LIT, pin: true }] })
    expect(Buffer.from(a.pixels).equals(Buffer.from(b.pixels))).toBe(true)
    expect(count(drawCandles(W, H, { candles: series(1) }), 0)).toBe(W * H)
  })
})
