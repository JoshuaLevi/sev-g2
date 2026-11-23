// The day strip: one picture of a working day, 288 x 64, for a calendar write you can read in
// half a second. 08:00-20:00 at 24 px an hour. Busy time is solid MID with 2 px between blocks,
// the meeting that runs now is a LIT outline of 3 px, the present moment a LIT line of 3 px, and
// a block the wearer just added is solid LIT. No text: the words stay in text containers.
//
// Times are minutes since local midnight, so this file needs no time zone. The image key holds
// the whole picture (dayStripKey), so a changed day gets a new key and only then a new image.
import { createRaster, fillRect, type Raster } from '../glasses/raster'
import { DIM, LIT, MID, strokeRect } from './shapes'

export const DAY_STRIP = { width: 288, height: 64, startHour: 8, endHour: 20, pxPerHour: 24 } as const

/** A stretch of the day in minutes since local midnight, `from` < `to`. */
export interface DaySpan {
  readonly from: number
  readonly to: number
}

export interface DayStrip {
  /** Meetings and other busy time (solid MID). */
  readonly busy: readonly DaySpan[]
  /** The meeting that runs now (a LIT outline over its place). */
  readonly current?: DaySpan | null
  /** Blocks the wearer just added (solid LIT). */
  readonly added?: readonly DaySpan[]
  /** The present moment (a LIT line), when it falls in the strip. */
  readonly now?: number | null
}

const START = DAY_STRIP.startHour * 60
const END = DAY_STRIP.endHour * 60
/** Blocks run from TOP to TOP + BLOCK_H; the baseline sits under them. */
const TOP = 6
const BLOCK_H = 46
const BASE_Y = 57
const STROKE = 3
/** Space left after every block, so two meetings back to back stay two. */
const GAP = 2

const toX = (minutes: number): number => ((minutes - START) / 60) * DAY_STRIP.pxPerHour

/** The block's pixels in the strip, or null when it is outside 08-20 or too thin to see. */
function columns(span: DaySpan): readonly [number, number] | null {
  const from = Math.max(START, span.from)
  const to = Math.min(END, span.to)
  if (to <= from) return null
  const x0 = Math.round(toX(from))
  const x1 = Math.max(x0 + STROKE, Math.round(toX(to)) - GAP)
  return [x0, Math.min(DAY_STRIP.width, x1)]
}

export function drawDayStrip(day: DayStrip): Raster {
  const r = createRaster(DAY_STRIP.width, DAY_STRIP.height)
  // The day itself: a dim baseline, so an empty day still reads as a day.
  fillRect(r, 0, BASE_Y, DAY_STRIP.width, STROKE, DIM)
  for (const span of day.busy) {
    const c = columns(span)
    if (c) fillRect(r, c[0], TOP, c[1] - c[0], BLOCK_H, MID)
  }
  const current = day.current ? columns(day.current) : null
  if (current) {
    // Hollow: the meeting you are in, with the present moment inside it.
    fillRect(r, current[0], TOP, current[1] - current[0], BLOCK_H, 0)
    strokeRect(r, current[0], TOP, current[1] - current[0], BLOCK_H, STROKE, LIT)
  }
  for (const span of day.added ?? []) {
    const c = columns(span)
    if (c) fillRect(r, c[0], TOP, c[1] - c[0], BLOCK_H, LIT)
  }
  if (day.now !== null && day.now !== undefined && day.now >= START && day.now <= END) {
    const x = Math.min(DAY_STRIP.width - STROKE, Math.max(0, Math.round(toX(day.now)) - 1))
    fillRect(r, x, 0, STROKE, DAY_STRIP.height, LIT)
  }
  return r
}

const spans = (list: readonly DaySpan[]): string => list.map((s) => `${Math.round(s.from)}.${Math.round(s.to)}`).join(',')

/**
 * The image key for this day: "daystrip-n630-b540.570,600.660-c600.660-a780.840". The present
 * moment counts in steps of `nowStep` minutes (5 by default), so the line moves, and a new
 * image goes out, at most every few minutes.
 */
export function dayStripKey(day: DayStrip, nowStep = 5): string {
  const now = day.now === null || day.now === undefined ? 'x' : String(Math.floor(day.now / nowStep) * nowStep)
  const current = day.current ? `${Math.round(day.current.from)}.${Math.round(day.current.to)}` : 'x'
  return `daystrip-n${now}-b${spans(day.busy)}-c${current}-a${spans(day.added ?? [])}`
}

function parseSpans(text: string): DaySpan[] | null {
  if (text === '') return []
  const out: DaySpan[] = []
  for (const part of text.split(',')) {
    const m = /^(\d+)\.(\d+)$/.exec(part)
    if (!m) return null
    out.push({ from: Number(m[1]), to: Number(m[2]) })
  }
  return out
}

/** The day back from its key, or null when the key is not a day strip. */
export function parseDayStripKey(key: string): DayStrip | null {
  const m = /^daystrip-n(x|\d+)-b([\d.,]*)-c(x|\d+\.\d+)-a([\d.,]*)$/.exec(key)
  if (!m) return null
  const busy = parseSpans(m[2]!)
  const added = parseSpans(m[4]!)
  const current = m[3] === 'x' ? null : parseSpans(m[3]!)?.[0] ?? null
  if (!busy || !added) return null
  return { busy, added, current, now: m[1] === 'x' ? null : Number(m[1]) }
}
