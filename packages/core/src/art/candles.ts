// A candle chart for the lens, shared by Margin and Tilt. Flat bodies of 7 px and wicks of 3 px:
// hairlines vanish on the waveguide (raster.ts). Rising candles are MID and falling ones DIM, so
// LIT stays free for the level that matters (a stop). Levels are dashed lines of 3 px. A pinned
// level is always in view: when it is near (within `maxSpan` of the newest close, and close enough
// that the candles keep `minCandleShare` of the height) it widens the price range; otherwise it
// sits on the edge with a 3 px arrow pointing past it, and the candles keep clear of that edge. A gauge in the right gutter shows the distance from the newest close to a price. No text:
// numbers belong in text containers. Pure: same input, same pixels, so an image key can stand for it.
import { createRaster, fillRect, segment, type Raster } from '../glasses/raster'
import { DIM, MID } from './shapes'

export interface Candle {
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
}

export interface ChartLevel {
  readonly price: number
  /** Grey level: LIT for the stop, DIM for an entry or a stop being replaced. */
  readonly value: number
  /** 'line' (default): dashed across the plot. 'tick': a short mark at the newest candle, for a fill. */
  readonly style?: 'line' | 'tick'
  /** Always in view (a stop). Unpinned levels are left out when they are further than `maxSpan`. */
  readonly pin?: boolean
}

export interface CandleChart {
  readonly candles: readonly Candle[]
  readonly levels?: readonly ChartLevel[]
  /** A bar in the right gutter from the newest close to this price: the distance to a stop. */
  readonly gauge?: { readonly to: number; readonly value: number } | null
}

export const CANDLE_LAYOUT = {
  body: 7,
  wick: 3,
  /** Room on the right for the gauge. */
  gutter: 24,
  gaugeWidth: 12,
  /** Inner margin; line centres stay inside it. */
  pad: 6,
  /** Room kept free at an edge that carries a pinned level from beyond the range. */
  edge: 14,
  line: 3,
  dash: 6,
  /** Levels within this share of the newest close may widen the range. */
  maxSpan: 0.1,
  /** The candles keep at least this share of the height: a level that would squash them more goes to the edge. */
  minCandleShare: 1 / 3,
} as const

/** Price -> row inside [top, bottom] (defaults: the padded chart height). */
export function priceToY(price: number, range: { readonly lo: number; readonly hi: number; readonly height: number; readonly top?: number; readonly bottom?: number }): number {
  const top = range.top ?? CANDLE_LAYOUT.pad
  const bottom = range.bottom ?? range.height - CANDLE_LAYOUT.pad
  const span = range.hi - range.lo
  return top + (1 - (price - range.lo) / span) * (bottom - top)
}

function dashed(r: Raster, x0: number, x1: number, y: number, value: number): void {
  const { dash, line } = CANDLE_LAYOUT
  for (let x = x0; x < x1; x += dash * 2) fillRect(r, x, y - Math.floor(line / 2), Math.min(dash, x1 - x), line, value)
}

/** A chevron of 3 px strokes on an edge line, pointing past it (down for the bottom edge). */
function arrow(r: Raster, x: number, y: number, down: boolean, value: number): void {
  const tip = down ? y - 3 : y + 3
  const back = down ? y - 11 : y + 11
  segment(r, x - 7, back, x, tip, CANDLE_LAYOUT.line, value)
  segment(r, x + 7, back, x, tip, CANDLE_LAYOUT.line, value)
}

export function drawCandles(width: number, height: number, chart: CandleChart): Raster {
  const r = createRaster(width, height)
  const { candles } = chart
  if (candles.length < 2) return r
  const L = CANDLE_LAYOUT
  const plotW = width - L.gutter
  const last = candles[candles.length - 1]!.close
  const candleLo = Math.min(...candles.map((c) => c.low))
  const candleHi = Math.max(...candles.map((c) => c.high))
  // The widest range that still leaves the candles a readable share of the height.
  const widest = Math.max(candleHi - candleLo, last * 0.002) / L.minCandleShare
  const near = (price: number): boolean =>
    Number.isFinite(price) && price > 0 && Math.abs(price - last) / last <= L.maxSpan && price >= candleHi - widest && price <= candleLo + widest
  const levels = (chart.levels ?? []).filter((l) => l.pin || near(l.price))

  let lo = candleLo
  let hi = candleHi
  for (const l of levels) {
    if (!near(l.price)) continue
    lo = Math.min(lo, l.price)
    hi = Math.max(hi, l.price)
  }
  if (hi - lo < last * 0.002) {
    lo -= last * 0.001
    hi += last * 0.001
  }
  // A pinned level beyond the range sits on an edge; the candles keep clear of it.
  const below = levels.some((l) => l.pin && !near(l.price) && l.price < lo)
  const above = levels.some((l) => l.pin && !near(l.price) && l.price > hi)
  const range = { lo, hi, height, top: L.pad + (above ? L.edge : 0), bottom: height - L.pad - (below ? L.edge : 0) }
  const y = (price: number): number => Math.round(priceToY(price, range))
  const yOf = (l: ChartLevel): number => (near(l.price) ? y(l.price) : l.price < lo ? height - L.pad : L.pad)

  const slot = plotW / candles.length
  candles.forEach((c, i) => {
    const value = c.close >= c.open ? MID : DIM
    const centre = i * slot + slot / 2
    const top = y(c.high)
    fillRect(r, Math.round(centre - L.wick / 2), top, L.wick, Math.max(L.line, y(c.low) - top), value)
    const bodyTop = Math.min(y(c.open), y(c.close))
    fillRect(r, Math.round(centre - L.body / 2), bodyTop, L.body, Math.max(L.line, Math.max(y(c.open), y(c.close)) - bodyTop), value)
  })

  if (chart.gauge && Number.isFinite(chart.gauge.to) && chart.gauge.to > 0) {
    const a = y(last)
    const b = near(chart.gauge.to) ? y(chart.gauge.to) : chart.gauge.to < lo ? height - L.pad : L.pad
    fillRect(r, plotW + (L.gutter - L.gaugeWidth) / 2, Math.min(a, b), L.gaugeWidth, Math.max(L.line, Math.abs(a - b)), chart.gauge.value)
  }

  for (const l of levels) {
    const ly = yOf(l)
    if (l.style === 'tick') {
      const x = Math.round((candles.length - 1) * slot + slot / 2 - L.body / 2) - 4
      fillRect(r, x, ly - Math.floor(L.line / 2), L.body + 8, L.line, l.value)
      continue
    }
    dashed(r, 0, plotW, ly, l.value)
    if (!near(l.price)) arrow(r, plotW - 14, ly, l.price < lo, l.value)
  }
  return r
}
