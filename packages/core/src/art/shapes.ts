// Filled shapes for the art kit, on top of the lens Raster. Every test samples
// the pixel centre and there is no anti-aliasing: the waveguide smears soft
// edges anyway, and hard edges keep the pixel-art look crisp.
import { createRaster, type Raster } from '../glasses/raster'

export type Point = readonly [number, number]

/** Lens grey levels that stay distinct on the waveguide. */
export const LIT = 255
export const MID = 170
export const DIM = 90

const TAU = Math.PI * 2

function paintWhere(r: Raster, x0: number, y0: number, x1: number, y1: number, test: (x: number, y: number) => boolean, value: number): void {
  const yStart = Math.max(0, Math.floor(y0))
  const yEnd = Math.min(r.height, Math.ceil(y1))
  const xStart = Math.max(0, Math.floor(x0))
  const xEnd = Math.min(r.width, Math.ceil(x1))
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      if (test(x + 0.5, y + 0.5)) r.pixels[y * r.width + x] = value
    }
  }
}

/** Even-odd fill of a closed polygon. */
export function fillPolygon(r: Raster, points: readonly Point[], value = LIT): void {
  if (points.length < 3) return
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const inside = (x: number, y: number): boolean => {
    let hit = false
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [xi, yi] = points[i]!
      const [xj, yj] = points[j]!
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  paintWhere(r, Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1, inside, value)
}

export function fillEllipse(r: Raster, cx: number, cy: number, rx: number, ry: number, value = LIT): void {
  if (rx <= 0 || ry <= 0) return
  const test = (x: number, y: number): boolean => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
  paintWhere(r, cx - rx, cy - ry, cx + rx + 1, cy + ry + 1, test, value)
}

export function fillRoundRect(r: Raster, x: number, y: number, w: number, h: number, radius: number, value = LIT): void {
  const rad = Math.max(0, Math.min(radius, w / 2, h / 2))
  const test = (px: number, py: number): boolean => {
    const dx = Math.max(x + rad - px, 0, px - (x + w - rad))
    const dy = Math.max(y + rad - py, 0, py - (y + h - rad))
    return dx * dx + dy * dy <= rad * rad
  }
  paintWhere(r, x, y, x + w, y + h, test, value)
}

/** Rectangle outline whose stroke grows inwards from the given box. */
export function strokeRect(r: Raster, x: number, y: number, w: number, h: number, stroke: number, value = LIT): void {
  const inner = (px: number, py: number): boolean => px >= x + stroke && px < x + w - stroke && py >= y + stroke && py < y + h - stroke
  paintWhere(r, x, y, x + w, y + h, (px, py) => !inner(px, py), value)
}

/** Clockwise angle from 12 o'clock as a fraction of a full turn, in [0, 1). */
export function turnOf(dx: number, dy: number): number {
  const angle = Math.atan2(dx, -dy)
  return (angle < 0 ? angle + TAU : angle) / TAU
}

/** Point at a radius and a clockwise turn from 12 o'clock. */
export function polar(cx: number, cy: number, radius: number, turn: number): Point {
  return [cx + radius * Math.sin(turn * TAU), cy - radius * Math.cos(turn * TAU)]
}

/** Annular sector from `startTurn` to `endTurn`, clockwise from 12 o'clock. */
export function fillArc(r: Raster, cx: number, cy: number, inner: number, outer: number, startTurn: number, endTurn: number, value = LIT): void {
  const span = endTurn - startTurn
  if (span <= 0 || outer <= inner) return
  const full = span >= 1
  const start = ((startTurn % 1) + 1) % 1
  const test = (x: number, y: number): boolean => {
    const dx = x - cx
    const dy = y - cy
    const d = Math.hypot(dx, dy)
    if (d < inner || d > outer) return false
    if (full) return true
    const t = (turnOf(dx, dy) - start + 1) % 1
    return t < span
  }
  paintWhere(r, cx - outer, cy - outer, cx + outer + 1, cy + outer + 1, test, value)
}

/** Nearest-neighbour upscale by an integer factor: one source pixel becomes a factor x factor block. */
export function scaleUp(src: Raster, factor: number): Raster {
  const f = Math.max(1, Math.floor(factor))
  const out = createRaster(src.width * f, src.height * f)
  for (let y = 0; y < out.height; y += 1) {
    const row = Math.floor(y / f) * src.width
    for (let x = 0; x < out.width; x += 1) out.pixels[y * out.width + x] = src.pixels[row + Math.floor(x / f)]!
  }
  return out
}

/** Copies the lit pixels of `src` onto `dst` at (x, y); black stays transparent. */
export function blit(dst: Raster, src: Raster, x: number, y: number): void {
  const ox = Math.round(x)
  const oy = Math.round(y)
  for (let sy = 0; sy < src.height; sy += 1) {
    const dy = oy + sy
    if (dy < 0 || dy >= dst.height) continue
    for (let sx = 0; sx < src.width; sx += 1) {
      const dx = ox + sx
      const v = src.pixels[sy * src.width + sx]!
      if (v > 0 && dx >= 0 && dx < dst.width) dst.pixels[dy * dst.width + dx] = v
    }
  }
}
