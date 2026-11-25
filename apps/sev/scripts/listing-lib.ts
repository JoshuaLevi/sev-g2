// The Even Hub listing rules that scripts/check-listing.mjs checks, as plain functions so the tests
// can feed them made-up input. The same file as Margin's (apps/risk/scripts/listing-lib.ts). No imports beyond node: Node runs this file directly (type
// stripping), so it must stay erasable TypeScript without extension-less imports.
import { inflateSync } from 'node:zlib'

/** Limits of `evenhub pack` (CLI 0.2.0): longer texts are refused when the package is built. */
export const LIMITS = { name: 20, tagline: 50, description: 1024 } as const
/** The only visible colour a Hub icon may use; every other pixel must be fully transparent. */
export const ICON_RGB = [0xf4, 0xf4, 0xf4] as const
export const ICON_SIZE = 24
/** A lens screenshot, the only image the Hub listing takes. */
export const SHOT = { width: 576, height: 288 } as const

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export interface PngInfo {
  readonly width: number
  readonly height: number
  readonly bitDepth: number
  readonly colorType: number
  readonly interlace: number
}

/** Width, height and format from the IHDR chunk; null when the bytes are not a PNG. */
export function pngInfo(bytes: Uint8Array): PngInfo | null {
  const b = Buffer.from(bytes)
  if (b.length < 33 || !b.subarray(0, 8).equals(SIGNATURE) || b.toString('latin1', 12, 16) !== 'IHDR') return null
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), bitDepth: b[24]!, colorType: b[25]!, interlace: b[28]! }
}

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * RGBA pixels of an 8-bit, non-interlaced PNG (grey, RGB, palette, grey+alpha or RGBA). Enough for
 * an icon and a screenshot; anything else throws with the reason.
 */
export function decodePng(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const info = pngInfo(bytes)
  if (!info) throw new Error('not a PNG file')
  if (info.bitDepth !== 8 || info.interlace !== 0 || CHANNELS[info.colorType] === undefined) {
    throw new Error(`unsupported PNG (bit depth ${info.bitDepth}, colour type ${info.colorType}, interlace ${info.interlace})`)
  }
  const b = Buffer.from(bytes)
  const idat: Buffer[] = []
  let palette: Buffer | null = null
  let alphas: Buffer | null = null
  for (let at = 8; at + 8 <= b.length; ) {
    const length = b.readUInt32BE(at)
    const type = b.toString('latin1', at + 4, at + 8)
    const data = b.subarray(at + 8, at + 8 + length)
    if (type === 'IDAT') idat.push(data)
    if (type === 'PLTE') palette = data
    if (type === 'tRNS') alphas = data
    if (type === 'IEND') break
    at += 12 + length
  }
  const channels = CHANNELS[info.colorType]!
  const stride = info.width * channels
  const raw = inflateSync(Buffer.concat(idat))
  if (raw.length < info.height * (stride + 1)) throw new Error('PNG data is shorter than its size says')
  const pixels = Buffer.alloc(info.height * stride)
  for (let y = 0; y < info.height; y += 1) {
    const filter = raw[y * (stride + 1)]!
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels]! : 0
      const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels]! : 0
      const add = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, upLeft) : NaN
      if (Number.isNaN(add)) throw new Error(`unknown PNG filter ${filter}`)
      pixels[y * stride + x] = (line[x]! + add) & 0xff
    }
  }
  const rgba = new Uint8Array(info.width * info.height * 4)
  for (let i = 0; i < info.width * info.height; i += 1) {
    const p = pixels.subarray(i * channels, (i + 1) * channels)
    const [r, g, bl, a] =
      info.colorType === 6 ? [p[0]!, p[1]!, p[2]!, p[3]!]
      : info.colorType === 2 ? [p[0]!, p[1]!, p[2]!, 255]
      : info.colorType === 4 ? [p[0]!, p[0]!, p[0]!, p[1]!]
      : info.colorType === 0 ? [p[0]!, p[0]!, p[0]!, 255]
      : [palette?.[p[0]! * 3] ?? 0, palette?.[p[0]! * 3 + 1] ?? 0, palette?.[p[0]! * 3 + 2] ?? 0, alphas?.[p[0]!] ?? 255]
    rgba.set([r, g, bl, a], i * 4)
  }
  return { width: info.width, height: info.height, rgba }
}

/**
 * What is wrong with a Hub icon: 24 x 24, drawn in 2 x 2 blocks, every pixel either fully
 * transparent or opaque #F4F4F4, and at least one visible pixel. Empty when it is right.
 */
export function iconProblems(bytes: Uint8Array): string[] {
  let image: ReturnType<typeof decodePng>
  try {
    image = decodePng(bytes)
  } catch (error: unknown) {
    return [error instanceof Error ? error.message : String(error)]
  }
  if (image.width !== ICON_SIZE || image.height !== ICON_SIZE) return [`icon is ${image.width}x${image.height}, must be ${ICON_SIZE}x${ICON_SIZE}`]
  const problems: string[] = []
  const at = (x: number, y: number) => Array.from(image.rgba.subarray((y * ICON_SIZE + x) * 4, (y * ICON_SIZE + x) * 4 + 4))
  let visible = 0
  for (let y = 0; y < ICON_SIZE; y += 1) {
    for (let x = 0; x < ICON_SIZE; x += 1) {
      const [r, g, b, a] = at(x, y) as [number, number, number, number]
      if (a === 0) continue
      visible += 1
      if (a !== 255 || r !== ICON_RGB[0] || g !== ICON_RGB[1] || b !== ICON_RGB[2]) problems.push(`pixel ${x},${y} is rgba(${r},${g},${b},${a}), must be transparent or opaque #F4F4F4`)
    }
  }
  for (let y = 0; y < ICON_SIZE; y += 2) {
    for (let x = 0; x < ICON_SIZE; x += 2) {
      const on = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)].map((p) => p[3]! > 0)
      if (on.some((v) => v !== on[0])) problems.push(`block ${x / 2},${y / 2} is not one 2x2 block`)
    }
  }
  if (visible === 0) problems.push('icon has no visible pixel')
  return problems.slice(0, 8)
}

/** Text rules for name, tagline and description. Counts characters as the user sees them. */
export function textProblems(fields: { name: string; tagline: string; description: string }): string[] {
  const problems: string[] = []
  for (const key of ['name', 'tagline', 'description'] as const) {
    const value = fields[key].trim()
    const length = [...value].length
    if (length === 0) problems.push(`${key} is empty`)
    if (length > LIMITS[key]) problems.push(`${key} is ${length} characters, at most ${LIMITS[key]}`)
    // The organiser's rule for everything the jury reads: no dates.
    if (/\b(19|20)\d\d\b/.test(value)) problems.push(`${key} contains a year`)
  }
  if (/\beven\b/i.test(fields.name)) problems.push('the name may not contain "Even"')
  return problems
}

export interface Listing {
  /** Screenshot paths in listing order, relative to the listing file. */
  readonly shots: readonly string[]
  /** The cover, one of the shots. */
  readonly cover: string | null
  readonly icon: string | null
  readonly privacyUrl: string | null
  readonly supportUrl: string | null
}

/** The lines of one "## Heading" section (up to the next heading of the same level). */
function section(md: string, heading: string): string[] {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading}`.toLowerCase())
  if (start < 0) return []
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end)
}

const imagePath = (line: string): string | null => /!\[[^\]]*\]\(([^)\s]+\.png)\)/.exec(line)?.[1] ?? null

/**
 * Reads docs/hub-listing.md: the screenshots are the images in "## Screenshots" (the row that
 * says "cover" is the cover), the icon is the image in "## Icon", and the URLs are the first
 * https links after "Privacy" and "Support" in "## Links".
 */
export function parseListing(md: string): Listing {
  const shotLines = section(md, 'Screenshots')
  const shots = shotLines.map(imagePath).filter((p): p is string => p !== null)
  const coverLine = shotLines.find((l) => imagePath(l) && /\bcover\b/i.test(l))
  const links = section(md, 'Links')
  const url = (label: string) => {
    const line = links.find((l) => new RegExp(`\\b${label}\\b`, 'i').test(l))
    return line ? (/https:\/\/[^\s)>`]+/.exec(line)?.[0] ?? null) : null
  }
  return { shots, cover: coverLine ? imagePath(coverLine) : null, icon: section(md, 'Icon').map(imagePath).find((p) => p !== null) ?? null, privacyUrl: url('privacy'), supportUrl: url('support') }
}

/** The same URL on another origin: check a local or preview server before a deploy. */
export function onBase(url: string, base: string | null): string {
  if (!base) return url
  const u = new URL(url)
  return new URL(`${u.pathname}${u.search}`, base).toString()
}
