// Blocky pixel digits for clocks. The lens font is a fixed 27 px, so a clock
// that reads at a glance has to be drawn as an image. Glyphs are 9 cells high;
// each cell becomes a solid square block, so strokes are a whole cell thick.
import type { Raster } from '../glasses/raster'
import { fillRect } from '../glasses/raster'
import { LIT } from './shapes'

export const GLYPH_ROWS = 9

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '#.#..', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  '2': ['.###.', '#...#', '....#', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '3': ['.###.', '#...#', '....#', '....#', '..##.', '....#', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#..#.', '#####', '...#.', '...#.', '...#.'],
  '5': ['#####', '#....', '#....', '####.', '....#', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '#....', '####.', '#...#', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '....#', '...#.', '...#.', '..#..', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '#...#', '.###.', '#...#', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '#...#', '.####', '....#', '....#', '...#.', '.##..'],
  ':': ['.', '.', '#', '.', '.', '.', '#', '.', '.'],
  P: ['####.', '#...#', '#...#', '#...#', '####.', '#....', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#', '#...#'],
  '.': ['.', '.', '.', '.', '.', '.', '.', '.', '#'],
  '+': ['.....', '.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....', '.....'],
  '-': ['.....', '.....', '.....', '.....', '#####', '.....', '.....', '.....', '.....'],
  ' ': ['...', '...', '...', '...', '...', '...', '...', '...', '...'],
}

/** Characters the font can draw; anything else is skipped. */
export const GLYPH_CHARS = Object.keys(GLYPHS).join('')

function glyphsOf(text: string): readonly (readonly string[])[] {
  return Array.from(text).flatMap((ch) => (GLYPHS[ch] ? [GLYPHS[ch]] : []))
}

/** Width in cells of `text`, with one empty cell between glyphs. */
export function measureCells(text: string): number {
  const glyphs = glyphsOf(text)
  if (glyphs.length === 0) return 0
  return glyphs.reduce((n, g) => n + g[0]!.length, 0) + glyphs.length - 1
}

/** Draws `text` with its top-left corner at (x, y); returns the width in pixels. */
export function drawPixelText(r: Raster, text: string, x: number, y: number, cell: number, value = LIT): number {
  let cursor = x
  for (const glyph of glyphsOf(text)) {
    glyph.forEach((row, gy) => {
      for (let gx = 0; gx < row.length; gx += 1) {
        if (row[gx] === '#') fillRect(r, cursor + gx * cell, y + gy * cell, cell, cell, value)
      }
    })
    cursor += (glyph[0]!.length + 1) * cell
  }
  return Math.max(0, cursor - x - cell)
}
