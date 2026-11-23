// Text boxes sized for the firmware font: 27 px lines, about 46 characters across 576 px.
// Copied from apps/work/src/screens/kit.ts (Cue): box sizes, the pixel-width estimate for right
// alignment, byte-safe list rows, lensText for words from speech or a model, the choice row.
import { captureLayer, LINE_CHARS, PADDING } from '@headsup/core/screens/layout'
import type { Brightness, ImageSpec, ScreenSpec, TextSpec } from '@headsup/core/screens/spec'
import { orBlank, wrap } from '@headsup/core/screens/text'

export const FONT_LINE = 27
export const CAPTURE_ID = 12

/** Height for n lines of text with padding. */
export const rows = (n: number): number => n * FONT_LINE + 2 * PADDING + 2

/** Safe characters per line for a box of this width. */
export function charsFor(width: number): number {
  return Math.max(4, Math.floor((LINE_CHARS * (width - 2 * PADDING)) / (576 - 2 * PADDING)))
}

/** Word-wrapped to the box, at most `lines` lines, never empty. */
export function fitLines(text: string, width: number, lines: number): string {
  return orBlank(wrap(text, charsFor(width), lines).join('\n'))
}

export function box(id: number, name: string, x: number, y: number, width: number, height: number, content: string, brightness: Brightness): TextSpec {
  return { kind: 'text', id, name, x, y, width, height, content: orBlank(content), capture: false, padding: PADDING, brightness }
}

export function tile(id: number, name: string, x: number, y: number, size: number, imageKey: string): ImageSpec {
  return { kind: 'image', id, name, x, y, width: size, height: size, imageKey }
}

export function page(name: string, containers: ScreenSpec['containers'], menu: ScreenSpec['menu'] = []): ScreenSpec {
  return { name, containers: [...containers, captureLayer(CAPTURE_ID)], menu }
}

// Rough pixel widths, to push a short value against the right edge of its box (text boxes
// only align left). Same table as Margin's src/lens/fit.ts and Edge's src/screens/fit.ts:
// a space advances 5 px (simulator 0.9.5), letters are estimated 15-40 % high, so a padded
// value never wraps. Proposal to move it to core in NOTES-core.md.
const SPACE_PX = 5
const WIDE: Readonly<Record<string, number>> = { '█': 20, '━': 20, '▲': 18, '▼': 18, '▶': 18, '●': 18, '○': 18, '·': 8, ' ': SPACE_PX, '.': 6, ',': 6, ':': 6, '|': 6, i: 6, l: 6, I: 6, j: 6, "'": 5, '"': 9 }

export function textWidth(text: string): number {
  let w = 0
  for (const ch of text) w += WIDE[ch] ?? (/[A-Z]/.test(ch) ? 14 : 12.3)
  return w
}

/** Leading spaces that put `text` against the right edge of a box (padding on both sides, 10 px spare). */
export function alignRight(text: string, width: number): string {
  const room = width - 2 * PADDING - 10 - textWidth(text)
  return room < SPACE_PX ? text : `${' '.repeat(Math.floor(room / SPACE_PX))}${text}`
}

const utf8 = (text: string): number => new TextEncoder().encode(text).length

/** Shortens to `maxBytes` UTF-8 bytes with "..." (list rows count bytes, not characters); never splits a character. */
export function fitBytes(text: string, maxBytes: number): string {
  if (utf8(text) <= maxBytes) return text
  const chars = Array.from(text)
  while (chars.length > 0 && utf8(`${chars.join('').trimEnd()}...`) > maxBytes) chars.pop()
  return `${chars.join('').trimEnd()}...`
}

/**
 * Text from speech or a model, made safe for the firmware font. The font is not public; what
 * is known: it drops the ellipsis, check marks, ░▓▀, ⏸⏱ and most emoji (BUILD-RULES), and the
 * Even app itself ships German, French, Spanish and Italian, so Latin-1 letters (é ë ï ó ü ß)
 * are kept. Typographic marks become their plain forms (… -> ..., ‘’ -> ', „“” -> ", – — -> -,
 * the Dutch ĳ -> ij, € -> EUR); other letters lose their accents (ő -> o); anything else is left
 * out, so the lens never shows a gap where a glyph was dropped.
 */
export function lensText(text: string): string {
  let out = ''
  for (const ch of text.normalize('NFC')) {
    const mapped = PLAIN[ch]
    if (mapped !== undefined) out += mapped
    else if (ch === '\n' || keepable(ch)) out += ch
    else {
      const bare = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      if (bare && [...bare].every(keepable)) out += bare
    }
  }
  return out.replace(/ {2,}/g, ' ')
}

/** Typographic marks and invisible characters, by code point. */
const PLAIN: Readonly<Record<string, string>> = {
  '\u2026': '...',
  '\u2018': "'",
  '\u2019': "'",
  '\u201a': "'",
  '\u201b': "'",
  '\u2032': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u201e': '"',
  '\u201f': '"',
  '\u2033': '"',
  '\u00ab': '"',
  '\u00bb': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2012': '-',
  '\u2212': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u0133': 'ij',
  '\u0132': 'IJ',
  '\u20ac': 'EUR',
  // Letters with no accent to strip (NFD leaves them whole).
  '\u0141': 'L',
  '\u0142': 'l',
  '\u0110': 'D',
  '\u0111': 'd',
  '\u0152': 'OE',
  '\u0153': 'oe',
  '\u0131': 'i',
  '\u00a0': ' ',
  '\u202f': ' ',
  '\u2009': ' ',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u00ad': '',
  '\u200b': '',
  '\u200c': '',
  '\u200d': '',
  '\u200e': '',
  '\u200f': '',
  '\ufeff': '',
}

/** The glyphs of BUILD-RULES that the font draws. */
const SAFE_GLYPHS = new Set([...'━─█▇▆▅▄▃▂▁▲△▶▷▼▽◀◁●○■□★☆╭╮╯╰│·×'])

/** Printable ASCII, Latin-1 letters, and the safe glyphs. */
function keepable(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xc0 && code <= 0xff) || SAFE_GLYPHS.has(ch)
}

/** Every page of a DEMO run says so. */
export function demoLabel(text: string, demo: boolean): string {
  return demo ? `DEMO · ${text}` : text
}

/** "▶ Send     Cancel" with the marker on the chosen option. */
export function choiceRow(options: readonly string[], chosen: number): string {
  return options.map((o, i) => `${i === chosen ? '▶' : '  '} ${o}`).join('    ')
}

/** "●○○○○" for where a swipe is in a short list. */
export function dots(count: number, at: number): string {
  return Array.from({ length: count }, (_, i) => (i === at ? '●' : '○')).join('')
}
