// Encoded PNGs for image keys, made once per key and cached. Apps register drawers for
// their keys (avatars, sparklines, gauges); celebration frames and `initials-*` person
// tiles (photo.ts) are built in.
import { drawFrame } from './frames'
import { drawInitialsTile } from './photo'
import { encodeGrayPng, type Deflate } from './png'
import type { Raster } from './raster'

export interface ImageSource {
  load(key: string): Promise<Uint8Array>
  /** Registers a drawer for a key; replaces the cached image when the key is reused. */
  register(key: string, draw: () => Raster): void
  has(key: string): boolean
}

const MAX_CACHED = 64

export function createImageSource(deflate: Deflate): ImageSource {
  const drawers = new Map<string, () => Raster>()
  const cache = new Map<string, Promise<Uint8Array>>()
  return {
    load(key) {
      const hit = cache.get(key)
      if (hit) return hit
      const raster = (drawers.get(key) ?? (() => (key.startsWith('initials-') ? drawInitialsTile(key) : drawFrame(key))))()
      const encoded = encodeGrayPng(raster.pixels, raster.width, raster.height, deflate)
      cache.set(key, encoded)
      if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string)
      return encoded
    },
    register(key, draw) {
      drawers.set(key, draw)
      cache.delete(key)
    },
    has: (key) => drawers.has(key),
  }
}
