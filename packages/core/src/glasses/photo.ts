// Photos (avatars, profile pictures) as lens images. The lens shows 16 levels of green and
// black is transparent, so a photo needs a square crop, a downscale, luminance and a strong
// contrast stretch, or faces turn into a dim smudge. Without a photo, the same round 96 px
// tile shows initials (the image source draws every `initials-*` key by itself). Pure, plus
// one browser helper.
import { drawLetters } from '../art/letters'
import { fillEllipse } from '../art/shapes'
import { createRaster, fillCircle, ring, type Raster } from './raster'

/** Side of a person tile: a photo or initials in a ring. */
export const PHOTO_TILE = 96

/** RGBA pixels (any size) -> a size x size greyscale raster, centre-cropped and stretched. */
export function photoRaster(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, size: number, gamma = 0.8): Raster {
  const out = createRaster(size, size)
  const side = Math.min(width, height)
  const x0 = Math.floor((width - side) / 2)
  const y0 = Math.floor((height - side) / 2)
  const step = side / size
  const lum = new Float32Array(size * size)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Box filter over the source cell.
      let sum = 0
      let n = 0
      const sy0 = Math.floor(y0 + y * step)
      const sx0 = Math.floor(x0 + x * step)
      const sy1 = Math.max(sy0 + 1, Math.floor(y0 + (y + 1) * step))
      const sx1 = Math.max(sx0 + 1, Math.floor(x0 + (x + 1) * step))
      for (let sy = sy0; sy < sy1 && sy < height; sy += 1) {
        for (let sx = sx0; sx < sx1 && sx < width; sx += 1) {
          const i = (sy * width + sx) * 4
          const alpha = (rgba[i + 3] ?? 255) / 255
          sum += (0.2126 * (rgba[i] ?? 0) + 0.7152 * (rgba[i + 1] ?? 0) + 0.0722 * (rgba[i + 2] ?? 0)) * alpha
          n += 1
        }
      }
      lum[y * size + x] = n > 0 ? sum / n : 0
    }
  }
  // Stretch between the 2nd and 98th percentile, then a gentle gamma to open up shadows.
  const sorted = Float32Array.from(lum).sort()
  const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0
  const hi = sorted[Math.floor(sorted.length * 0.98)] ?? 255
  const range = Math.max(1, hi - lo)
  for (let i = 0; i < lum.length; i += 1) {
    const t = Math.min(1, Math.max(0, ((lum[i] ?? 0) - lo) / range))
    out.pixels[i] = Math.round(255 * Math.pow(t, gamma))
  }
  return out
}

/** Initials in a ring when there is no photo: same footprint, no network. Accents fold to A-Z ("Ångström" -> A). */
export function initialsKey(name: string): string {
  const plain = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const parts = plain.trim().split(/\s+/).filter(Boolean)
  const letters = (parts.length > 1 ? `${parts[0]![0]}${parts[parts.length - 1]![0]}` : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
  return `initials-${letters}`
}

/** Round crop with a thin dark edge, so a photo sits in the same circle as the initials ring. */
export function roundTile(src: Raster): Raster {
  const out = createRaster(src.width, src.height)
  const c = src.width / 2
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
      out.pixels[y * src.width + x] = d <= c - 2 ? src.pixels[y * src.width + x]! : 0
    }
  }
  return out
}

/** The tile for an `initials-XY` key: letters in a ring, or a head-and-shoulders mark for letters outside A-Z and 0-9. */
export function drawInitialsTile(key: string): Raster {
  const r = createRaster(PHOTO_TILE, PHOTO_TILE)
  const c = PHOTO_TILE / 2
  ring(r, c, c, 44, 4, 200)
  const letters = key.replace(/^initials-/, '')
  if (!drawLetters(r, letters, c, c + 1, letters.length > 1 ? 6 : 8, 255)) {
    fillCircle(r, c, c - 12, 14, 255)
    fillEllipse(r, c, c + 26, 26, 14, 255)
  }
  return r
}

/** Browser only: decode an image blob and turn it into a lens raster. */
export async function rasterFromBlob(blob: Blob, size: number): Promise<Raster> {
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d canvas')
  ctx.drawImage(bitmap, 0, 0)
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
  return photoRaster(data, bitmap.width, bitmap.height, size)
}
