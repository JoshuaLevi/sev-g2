// Small builders for lens containers. Geometry from simulator measurements: one
// proportional firmware font with a fixed 27 px line height, rows of 40 px with 1 px air.
import type { Brightness, ImageSpec, TextSpec } from './spec'

export const LINE_HEIGHT = 40
export const PADDING = 6
/** Safe characters per full-width line (27 px font, proportional, measured with margin). */
export const LINE_CHARS = 46
/** Row tops of a full page: seven 40 px rows, 41 px apart, so no two overlap; the footer row sits at 246. */
export const ROWS = { r0: 0, r1: 41, r2: 82, r3: 123, r4: 164, r5: 205, footer: 246 } as const

export function line(id: number, name: string, y: number, content: string, brightness: Brightness, width = 576, x = 0): TextSpec {
  return { kind: 'text', id, name, x, y, width, height: LINE_HEIGHT, content, capture: false, padding: PADDING, brightness }
}

/** Invisible full-screen text box that owns all input, so visible boxes never bounce on scroll. Put it last. */
export function captureLayer(id: number): TextSpec {
  return { kind: 'text', id, name: 'input', x: 0, y: 0, width: 576, height: 288, content: ' ', capture: true, padding: 0, brightness: 0 }
}

export function image(id: number, name: string, x: number, y: number, width: number, height: number, imageKey: string): ImageSpec {
  return { kind: 'image', id, name, x, y, width, height, imageKey }
}
