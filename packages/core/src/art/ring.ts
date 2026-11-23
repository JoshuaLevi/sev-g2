// A countdown ring for the lens: a lit arc that empties over a period (Sev's update cadence,
// Tilt's pause), the minutes left in the middle in the pixel font, a solid mid disc with the
// digits cut out when the time is up, and a solid lit disc with LATE cut out after that.
// Strokes are at least 3 px; flat fills on LIT, MID and DIM; no blinking. The key carries
// the whole picture, so an app sends a new image only when the key changes: with whole
// minutes in the label and the fraction, that is at most once a minute.
import type { ImageSource } from '../glasses/images'
import { createRaster, fillCircle, type Raster } from '../glasses/raster'
import type { ScreenSpec } from '../screens/spec'
import { drawLetters, LETTER_COLS, LETTER_ROWS } from './letters'
import { drawPixelText, GLYPH_CHARS, GLYPH_ROWS, measureCells } from './pixel-font'
import { DIM, fillArc, LIT, MID } from './shapes'

export type RingState = 'counting' | 'due' | 'late'

export interface RingSpec {
  /** Width and height in px (an image container allows 20-144). */
  readonly size: number
  /** Share of the ring still lit, 0-1 (counting only). */
  readonly fraction: number
  /** Pixel-font text in the middle, normally the whole minutes left; '' for none. */
  readonly label: string
  readonly state: RingState
  /** Outer radius of the band; default size / 2 - 1. */
  readonly radius?: number
  /** Band thickness; default ringStroke(size) (12 px at 128). At least 3. */
  readonly stroke?: number
  /** Pixel-font cell of the label; default 4, then 3. A cell that does not fit steps down to 3. */
  readonly cell?: number
}

const STATES: readonly RingState[] = ['counting', 'due', 'late']
const MIN_SIZE = 20
const MAX_SIZE = 144
/** The spent part of the ring: a thin dim line in the middle of the band, so the lit part reads by its thickness too. */
const TRACK = 3

/** The ring's stroke: 12 px at 128, never under 3 px. */
export function ringStroke(size: number): number {
  return Math.max(3, Math.round((size * 12) / 128))
}

const cleanLabel = (label: string): string => [...label].filter((ch) => GLYPH_CHARS.includes(ch) && ch !== ' ').join('')

/** The biggest cell at which a centred `width(cell)` x `height(cell)` box keeps its corners inside a circle of `radius`, or 0. */
function cellThatFits(radius: number, width: (cell: number) => number, height: (cell: number) => number, cells: readonly number[]): number {
  return cells.find((cell) => Math.hypot(width(cell) / 2, height(cell) / 2) <= radius) ?? 0
}

/** The label cells to try, biggest first. */
const labelCells = (cell: number | undefined): number[] => (cell === undefined ? [4, 3] : Array.from({ length: Math.max(1, cell - 2) }, (_, i) => cell - i).filter((c) => c >= 3))

function drawLabel(r: Raster, text: string, radius: number, value: number, cells: readonly number[]): void {
  if (!text) return
  const cell = cellThatFits(radius, (c) => measureCells(text) * c, (c) => GLYPH_ROWS * c, cells)
  if (cell === 0) return
  const c = r.width / 2
  drawPixelText(r, text, Math.round(c - (measureCells(text) * cell) / 2), Math.round(c - (GLYPH_ROWS * cell) / 2), cell, value)
}

export function ringTimer(spec: RingSpec): Raster {
  const size = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(spec.size)))
  const r = createRaster(size, size)
  const c = size / 2
  const outer = Math.min(size / 2, spec.radius ?? size / 2 - 1)
  const inner = outer - Math.max(3, Math.min(outer - 1, spec.stroke ?? ringStroke(size)))
  const label = cleanLabel(spec.label)
  const cells = labelCells(spec.cell)
  if (spec.state === 'due') {
    fillCircle(r, c, c, outer, MID)
    drawLabel(r, label, outer, 0, cells)
    return r
  }
  if (spec.state === 'late') {
    fillCircle(r, c, c, outer, LIT)
    const word = 'LATE'
    const cell = cellThatFits(outer, (k) => (word.length * LETTER_COLS + word.length - 1) * k, (k) => LETTER_ROWS * k, [3])
    if (cell > 0) drawLetters(r, word, c, c, cell, 0)
    return r
  }
  const fraction = Math.max(0, Math.min(1, spec.fraction))
  const middle = (inner + outer) / 2
  fillArc(r, c, c, middle - TRACK / 2, middle + TRACK / 2, 0, 1, DIM)
  if (fraction > 0) fillArc(r, c, c, inner, outer, 0, fraction, LIT)
  drawLabel(r, label, inner, LIT, cells)
  return r
}

/**
 * "ring-<size>[r<radius>][s<stroke>][c<cell>]-<state>-<permille>-<label>": the image key that
 * redraws itself (see ringFromKey). Without overrides: "ring-128-counting-267-4".
 */
export function ringKey(spec: RingSpec): string {
  const permille = Math.round(Math.max(0, Math.min(1, spec.fraction)) * 1000)
  const overrides = `${spec.radius === undefined ? '' : `r${Math.round(spec.radius)}`}${spec.stroke === undefined ? '' : `s${Math.round(spec.stroke)}`}${spec.cell === undefined ? '' : `c${Math.round(spec.cell)}`}`
  return `ring-${Math.round(spec.size)}${overrides}-${spec.state}-${permille}-${cleanLabel(spec.label)}`
}

export const isRingKey = (key: string): boolean => ringFromKey(key) !== null

/** The spec behind a ring key, or null when the key is not a valid ring. */
export function ringFromKey(key: string): RingSpec | null {
  const m = /^ring-(\d{1,3})(?:r(\d{1,3}))?(?:s(\d{1,3}))?(?:c(\d))?-([a-z]+)-(\d{1,4})-([0-9:.+PR-]*)$/.exec(key)
  if (!m) return null
  const size = Number(m[1])
  const radius = m[2] === undefined ? undefined : Number(m[2])
  const stroke = m[3] === undefined ? undefined : Number(m[3])
  const cell = m[4] === undefined ? undefined : Number(m[4])
  const state = m[5] as RingState
  const permille = Number(m[6])
  if (size < MIN_SIZE || size > MAX_SIZE || !STATES.includes(state) || permille > 1000) return null
  if (radius !== undefined && (radius < 10 || radius > size / 2)) return null
  if (stroke !== undefined && (stroke < 3 || stroke >= (radius ?? size / 2))) return null
  if (cell !== undefined && (cell < 3 || cell > 8)) return null
  return { size, fraction: permille / 1000, label: m[7]!, state, ...(radius === undefined ? {} : { radius }), ...(stroke === undefined ? {} : { stroke }), ...(cell === undefined ? {} : { cell }) }
}

/** Registers a drawer for every ring key on the page that the image source does not know yet. Returns the page. */
export function withRingImages(images: Pick<ImageSource, 'has' | 'register'>, spec: ScreenSpec): ScreenSpec {
  for (const c of spec.containers) {
    if (c.kind !== 'image' || images.has(c.imageKey)) continue
    const ring = ringFromKey(c.imageKey)
    if (ring) images.register(c.imageKey, () => ringTimer(ring))
  }
  return spec
}
