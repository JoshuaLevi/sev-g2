import { deflateSync, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { CELEBRATION, drawFrame } from '../src/glasses/frames'
import { encodeGrayPng, storedDeflate } from '../src/glasses/png'
import { createRaster, fillCircle, polyline, ring } from '../src/glasses/raster'

const nodeDeflate = async (d: Uint8Array) => new Uint8Array(deflateSync(d))
const lit = (pixels: Uint8Array) => pixels.reduce((n, p) => n + (p > 0 ? 1 : 0), 0)

describe('raster', () => {
  it('fills a circle of about pi r squared pixels', () => {
    const r = createRaster(40, 40)
    fillCircle(r, 20, 20, 10)
    expect(lit(r.pixels)).toBeGreaterThan(300)
    expect(lit(r.pixels)).toBeLessThan(330)
  })

  it('draws a ring that leaves the centre dark', () => {
    const r = createRaster(60, 60)
    ring(r, 30, 30, 20, 4)
    expect(r.pixels[30 * 60 + 30]).toBe(0)
    expect(r.pixels[30 * 60 + 50]).toBe(255)
  })

  it('draws a polyline through its points', () => {
    const r = createRaster(50, 20)
    polyline(r, [[2, 10], [25, 2], [48, 18]], 3)
    expect(r.pixels[10 * 50 + 2]).toBe(255)
    expect(r.pixels[18 * 50 + 48]).toBe(255)
  })
})

describe('celebration frames', () => {
  it('grows from frame 1 to 3 and the blank frame is empty', () => {
    const counts = CELEBRATION.map((k) => lit(drawFrame(k).pixels))
    expect(counts[0]).toBeLessThan(counts[1]!)
    expect(counts[1]).toBeLessThan(counts[2]!)
    expect(lit(drawFrame('blank').pixels)).toBe(0)
  })
})

describe('encodeGrayPng', () => {
  it('writes a PNG with the right size and pixel rows', async () => {
    const r = drawFrame('done-3')
    for (const deflate of [nodeDeflate, storedDeflate]) {
      const png = await encodeGrayPng(r.pixels, r.width, r.height, deflate)
      expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
      const view = new DataView(png.buffer, png.byteOffset)
      expect(view.getUint32(16)).toBe(144)
      expect(view.getUint32(20)).toBe(144)
      const idatLength = view.getUint32(33)
      const raw = inflateSync(png.slice(41, 41 + idatLength))
      expect(raw.length).toBe((144 + 1) * 144)
      expect(raw[72 * 145 + 1 + 72 + 52]).toBe(r.pixels[72 * 144 + 72 + 52])
    }
  })

  it('compresses a mostly black frame to a few hundred bytes', async () => {
    const r = drawFrame('done-2')
    expect((await encodeGrayPng(r.pixels, r.width, r.height, nodeDeflate)).length).toBeLessThan(2000)
  })
})
