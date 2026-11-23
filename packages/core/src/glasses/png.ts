// Greyscale PNG encoder. The deflate step is injected: the WebView uses
// CompressionStream('deflate') (zlib format, as PNG wants), tests use node:zlib.
// Without either, stored (uncompressed) blocks still give a valid PNG.

export type Deflate = (data: Uint8Array) => Promise<Uint8Array>

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1
  let b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function u32(value: number): Uint8Array {
  return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255])
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([new TextEncoder().encode(type), data])
  return concat([u32(data.length), body, u32(crc32(body))])
}

/** zlib stream with stored blocks: valid everywhere, just not small. */
export const storedDeflate: Deflate = async (data) => {
  const blocks: Uint8Array[] = [new Uint8Array([0x78, 0x01])]
  for (let offset = 0; offset < data.length || offset === 0; offset += 65535) {
    const part = data.subarray(offset, Math.min(data.length, offset + 65535))
    const final = offset + 65535 >= data.length ? 1 : 0
    blocks.push(new Uint8Array([final, part.length & 255, part.length >>> 8, ~part.length & 255, (~part.length >>> 8) & 255]), part)
    if (data.length === 0) break
  }
  blocks.push(u32(adler32(data)))
  return concat(blocks)
}

/** CompressionStream when the WebView has it (iOS 16.4+, Chromium 80+), stored blocks otherwise. */
export function browserDeflate(): Deflate {
  if (typeof CompressionStream === 'undefined') return storedDeflate
  return async (data) => {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }
}

export async function encodeGrayPng(pixels: Uint8Array, width: number, height: number, deflate: Deflate): Promise<Uint8Array> {
  const raw = new Uint8Array((width + 1) * height)
  for (let y = 0; y < height; y += 1) raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1)
  const header = concat([u32(width), u32(height), new Uint8Array([8, 0, 0, 0, 0])])
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  return concat([signature, chunk('IHDR', header), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))])
}
