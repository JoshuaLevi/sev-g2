import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { describe, expect, it, vi } from 'vitest'
import { createDriver, type GlassesApp } from '../src/app/shell'
import { createImageSource } from '../src/glasses/images'
import { canDraw } from '../src/art/letters'
import { drawInitialsTile, initialsKey, photoRaster, roundTile } from '../src/glasses/photo'
import { storedDeflate } from '../src/glasses/png'
import type { Renderer } from '../src/glasses/renderer'
import type { ScreenSpec } from '../src/screens/spec'

const ev = (e: Record<string, unknown>) => e as unknown as EvenHubEvent
const page = (name: string): ScreenSpec => ({ name, containers: [{ kind: 'text', id: 1, name: 't', x: 0, y: 0, width: 576, height: 40, content: name, capture: true, padding: 0, brightness: 4 }], menu: [] })

function setup(options: { holds?: boolean } = {}) {
  let clock = 1000
  const gestures: string[] = []
  let name = 'home'
  const app: GlassesApp = { screen: () => page(name), onGesture: (g) => void gestures.push(g.type), onTick: vi.fn() }
  const renderer: Renderer = { render: vi.fn(async () => undefined), exitDialog: vi.fn(async () => undefined) }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const driver = createDriver(app, renderer, log, () => clock, options)
  return { driver, renderer, log, gestures, advance: (ms: number) => (clock += ms), go: (n: string) => (name = n), app }
}

describe('shell driver', () => {
  it('passes gestures to the app and renders after each', async () => {
    const s = setup()
    await s.driver.render()
    s.advance(1000)
    s.driver.handle(ev({ textEvent: {} }))
    expect(s.gestures).toEqual(['tap'])
    expect(s.renderer.render).toHaveBeenCalledTimes(2)
    // Ticks and app requests are paced; the answer to a gesture is not.
    expect(vi.mocked(s.renderer.render).mock.calls.map((c) => c[1])).toEqual([{ immediate: false }, { immediate: true }])
    expect(s.log.info).toHaveBeenCalledWith('screen=home ')
  })

  it('passes holds to an app that asked for them, and to no other app', () => {
    const press = ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } })
    const release = ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } })
    const plain = setup()
    plain.advance(1000)
    plain.driver.handle(press)
    plain.driver.handle(release)
    expect(plain.gestures).toEqual([])
    const holding = setup({ holds: true })
    holding.advance(1000)
    holding.driver.handle(press)
    holding.advance(700)
    holding.driver.handle(release)
    expect(holding.gestures).toEqual(['holdStart', 'holdEnd'])
  })

  it('opens the system exit dialog on a double tap, not the app', async () => {
    const s = setup()
    const seen: string[] = []
    s.app.onForeground = (state) => void seen.push(state)
    s.advance(1000)
    s.driver.handle(ev({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))
    expect(s.renderer.exitDialog).toHaveBeenCalled()
    expect(s.gestures).toEqual([])
    // The dialog takes the lens: the app hears it as leaving, so nothing pending goes out under it.
    expect(seen).toEqual(['exit'])
    expect(s.log.info).toHaveBeenCalledWith('exit dialog requested')
  })

  it('tells the app when the wearer leaves it and comes back, and never as a gesture', async () => {
    const s = setup()
    const seen: string[] = []
    s.app.onForeground = (state) => void seen.push(state)
    s.advance(1000)
    s.driver.handle(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_EXIT_EVENT } }))
    s.advance(1000)
    s.driver.handle(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } }))
    expect(seen).toEqual(['exit', 'enter'])
    expect(s.gestures).toEqual([])
  })

  it('drops a tap right after a new page, and ticks the app', async () => {
    const s = setup()
    await s.driver.render()
    s.advance(1000)
    s.go('detail')
    await s.driver.render()
    s.advance(100)
    s.driver.handle(ev({ textEvent: {} }))
    expect(s.gestures).toEqual([])
    s.driver.tick()
    expect(s.app.onTick).toHaveBeenCalled()
  })
})

describe('photos and images', () => {
  it('crops, downscales and stretches a photo to the full grey range', () => {
    const w = 4
    const h = 2
    const rgba = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i += 1) rgba.set([i * 20, i * 20, i * 20, 255], i * 4)
    const r = photoRaster(rgba, w, h, 2)
    expect(r.width).toBe(2)
    expect(Math.min(...r.pixels)).toBe(0)
    expect(Math.max(...r.pixels)).toBe(255)
    expect(initialsKey('Anna de Vries')).toBe('initials-AV')
    expect(initialsKey('mark')).toBe('initials-MA')
    expect(initialsKey('Ångström Öberg')).toBe('initials-AO')
  })

  it('draws initials tiles by itself, with a mark for letters outside A-Z', async () => {
    const tile = drawInitialsTile('initials-AV')
    expect(tile.width).toBe(96)
    expect(tile.pixels.some((p) => p === 255)).toBe(true)
    expect(canDraw('Жа')).toBe(false)
    expect(drawInitialsTile('initials-Жа').pixels.some((p) => p === 255)).toBe(true)
    // The image source needs no drawer for initials keys: it is the same tile, as PNG.
    const images = createImageSource(storedDeflate)
    expect(images.has('initials-AV')).toBe(false)
    const png = await images.load('initials-AV')
    expect(Array.from(png.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47])
    // A photo gets the same round footprint: corners dark, centre kept.
    const square = roundTile({ width: 10, height: 10, pixels: new Uint8Array(100).fill(255) })
    expect(square.pixels[0]).toBe(0)
    expect(square.pixels[5 * 10 + 5]).toBe(255)
  })

  it('encodes registered drawers once and falls back to the celebration frames', async () => {
    const source = createImageSource(storedDeflate)
    const draw = vi.fn(() => ({ width: 2, height: 2, pixels: new Uint8Array(4) }))
    source.register('dot', draw)
    const a = await source.load('dot')
    await source.load('dot')
    expect(draw).toHaveBeenCalledTimes(1)
    expect([...a.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG')
    expect((await source.load('done-1')).length).toBeGreaterThan(100)
    expect(source.has('dot')).toBe(true)
  })
})
