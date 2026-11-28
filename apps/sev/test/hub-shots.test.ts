// scripts/hub-shots.ts: session frames into the Hub slots. Only a frame the listing would accept
// is copied; the slot map covers exactly the kit's seven shots.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { describeResults, fillSlots, type ShotSlot, withFrames } from '../scripts/hub-shots-lib'
import { SLOTS } from '../scripts/hub-shots'
import { parseListing } from '../scripts/listing-lib'

const APP = resolve(import.meta.dirname, '..')

/** A minimal RGBA PNG with filter 0 on every row. */
function png(width: number, height: number, pixel: (x: number, y: number) => readonly number[]): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf: Buffer) => {
    let c = 0xffffffff
    for (const byte of buf) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
    return Buffer.concat([head, data, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const raw = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** Green text on a transparent lens, as the simulator's screenshot has it. */
const goodShot = (shade = 200) => png(576, 288, (x, y) => (x < 40 && y < 20 ? [0, shade, 0, shade] : [0, 0, 0, 0]))
/** The same frame flattened onto black. */
const flatShot = () => png(576, 288, (x, y) => (x < 40 && y < 20 ? [0, 200, 0, 255] : [0, 0, 0, 255]))

const TWO: readonly ShotSlot[] = [
  { slot: '01-a.png', frames: ['a'], what: 'frame a' },
  { slot: '02-b.png', frames: ['b', 'b-later'], what: 'frame b' },
]

describe('fillSlots', () => {
  let dir = ''
  let lens = ''
  let shots = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hub-shots-'))
    lens = join(dir, 'lens')
    shots = join(dir, 'docs/hub/shots')
    mkdirSync(lens)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('copies a frame the listing accepts into its slot, making the folder, and says so; a second run finds it unchanged', () => {
    writeFileSync(join(lens, 'a.png'), goodShot())
    const first = fillSlots(TWO, lens, shots)
    expect(first.map((r) => [r.slot, r.status, r.filled])).toEqual([['01-a.png', 'copied', true], ['02-b.png', 'missing', false]])
    expect(readFileSync(join(shots, '01-a.png')).equals(goodShot())).toBe(true)
    expect(fillSlots(TWO, lens, shots)[0]!.status).toBe('unchanged')
    expect(describeResults(first, TWO)[1]).toContain('not in the session yet, capture frame b')
  })

  it('refuses a frame flattened onto black or of another size, and leaves the earlier frame in its slot', () => {
    mkdirSync(shots, { recursive: true })
    writeFileSync(join(shots, '01-a.png'), goodShot(120))
    writeFileSync(join(lens, 'a.png'), flatShot())
    writeFileSync(join(lens, 'b.png'), png(288, 144, () => [0, 0, 0, 0]))
    const results = fillSlots(TWO, lens, shots)
    expect(results.map((r) => r.status)).toEqual(['refused', 'refused'])
    expect(results[0]!.problems.join()).toMatch(/opaque black|transparent/)
    expect(results[1]!.problems.join()).toContain('must be 576x288')
    expect(readFileSync(join(shots, '01-a.png')).equals(goodShot(120))).toBe(true)
    expect(existsSync(join(shots, '02-b.png'))).toBe(false)
    expect(describeResults(results, TWO)[0]).toContain('the slot keeps its earlier frame')
  })

  it('writes nothing on a dry run', () => {
    writeFileSync(join(lens, 'a.png'), goodShot())
    const results = fillSlots(TWO, lens, shots, true)
    expect(results[0]).toMatchObject({ status: 'copied', filled: false })
    expect(existsSync(shots)).toBe(false)
    expect(describeResults(results, TWO, true)[0]).toMatch(/^would copy/)
  })

  it('takes the first choice when it is there, and otherwise the fallback, marked so it gets a second look', () => {
    writeFileSync(join(lens, 'b-later.png'), goodShot(90))
    const fallback = fillSlots(TWO, lens, shots)[1]!
    expect(fallback).toMatchObject({ status: 'copied', frame: 'b-later', fallback: true })
    expect(describeResults([fallback], TWO)[0]).toContain('(fallback: check it shows frame b)')
    writeFileSync(join(lens, 'b.png'), goodShot(150))
    expect(fillSlots(TWO, lens, shots)[1]).toMatchObject({ status: 'copied', frame: 'b', fallback: false })
    expect(readFileSync(join(shots, '02-b.png')).equals(goodShot(150))).toBe(true)
  })

  it('falls back past a refused first choice, and names what it refused', () => {
    writeFileSync(join(lens, 'b.png'), flatShot())
    writeFileSync(join(lens, 'b-later.png'), goodShot())
    const result = fillSlots(TWO, lens, shots)[1]!
    expect(result).toMatchObject({ status: 'copied', frame: 'b-later', fallback: true })
    expect(describeResults([result], TWO)[0]).toContain('refused first: b.png:')
  })

  it('swaps one slot\'s frame for a run, and refuses a slot the kit does not have', () => {
    expect(withFrames(TWO, ['02-b.png=c.png']).map((s) => s.frames)).toEqual([['a'], ['c']])
    expect(() => withFrames(TWO, ['09-x.png=a'])).toThrow('no slot 09-x.png')
    expect(() => withFrames(TWO, ['02-b.png'])).toThrow('<slot>=<frame>')
  })
})

describe("Sev's slot map", () => {
  it('fills exactly the seven shots of the kit, in its order, each from its own session frame', () => {
    const listing = parseListing(readFileSync(resolve(APP, 'docs/hub-listing.md'), 'utf8'))
    expect(SLOTS.map((s) => `hub/shots/${s.slot}`)).toEqual(listing.shots)
    const frames = SLOTS.flatMap((s) => s.frames)
    expect(new Set(frames).size).toBe(frames.length)
    for (const s of SLOTS) {
      expect(s.frames.length, s.slot).toBeGreaterThan(0)
      for (const frame of s.frames) expect(frame, s.slot).toMatch(/^[a-z][a-z0-9-]*$/)
    }
  })
})
