// The "set done" celebration: four frames of a ring that opens around a check
// mark, then a blank frame. The PR celebration has the same rhythm: a star that
// opens with the ring, then the letters PR. 144x144, drawn at runtime, cached as PNG.
import { drawPixelText, measureCells } from '../art/pixel-font'
import { fillPolygon, polar, type Point } from '../art/shapes'
import { createRaster, fillCircle, ring, segment, type Raster } from './raster'

export const FRAME_SIZE = 144
export const CELEBRATION = ['done-1', 'done-2', 'done-3', 'done-4'] as const
export const PR_CELEBRATION = ['pr-1', 'pr-2', 'pr-3', 'pr-4'] as const

function star(r: Raster, radius: number, value: number): void {
  const c = FRAME_SIZE / 2
  const points: Point[] = Array.from({ length: 10 }, (_, i) => polar(c, c + radius * 0.08, i % 2 === 0 ? radius : radius * 0.45, i / 10))
  fillPolygon(r, points, value)
}

function letters(r: Raster, text: string, cell: number, value: number): void {
  const width = measureCells(text) * cell
  drawPixelText(r, text, Math.round((FRAME_SIZE - width) / 2), Math.round((FRAME_SIZE - 9 * cell) / 2), cell, value)
}

function check(r: Raster, scale: number, value: number): void {
  const c = FRAME_SIZE / 2
  segment(r, c - 22 * scale, c + 2 * scale, c - 6 * scale, c + 18 * scale, 8 * scale, value)
  segment(r, c - 6 * scale, c + 18 * scale, c + 26 * scale, c - 18 * scale, 8 * scale, value)
}

export function drawFrame(key: string): Raster {
  const r = createRaster(FRAME_SIZE, FRAME_SIZE)
  const c = FRAME_SIZE / 2
  switch (key) {
    case 'done-1':
      fillCircle(r, c, c, 14)
      break
    case 'done-2':
      ring(r, c, c, 34, 8)
      check(r, 0.7, 255)
      break
    case 'done-3':
      ring(r, c, c, 52, 7)
      check(r, 1, 255)
      break
    case 'done-4':
      ring(r, c, c, 62, 4, 140)
      check(r, 1, 200)
      break
    case 'pr-1':
      star(r, 18, 255)
      break
    case 'pr-2':
      ring(r, c, c, 40, 8)
      star(r, 28, 255)
      break
    case 'pr-3':
      ring(r, c, c, 56, 7)
      star(r, 38, 255)
      break
    case 'pr-4':
      ring(r, c, c, 64, 4, 140)
      letters(r, 'PR', 7, 255)
      break
    default:
      break
  }
  return r
}
