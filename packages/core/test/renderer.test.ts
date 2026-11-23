import { ImageRawDataUpdateResult, StartUpPageCreateResult } from '@evenrealities/even_hub_sdk'
import { describe, expect, it, vi } from 'vitest'
import { createRenderer, holdTexts, planUpdate } from '../src/glasses/renderer'
import type { ImageSpec, ScreenSpec, TextSpec } from '../src/screens/spec'
import { createFakeBridge } from './fake-bridge'

const text = (id: number, content: string, over: Partial<TextSpec> = {}): TextSpec => ({
  kind: 'text', id, name: `t${id}`, x: 0, y: id * 40, width: 300, height: 40, content, capture: id === 1, padding: 4, brightness: 4, ...over,
})
const image = (key: string): ImageSpec => ({ kind: 'image', id: 9, name: 'fx', x: 400, y: 40, width: 144, height: 144, imageKey: key })
const page = (a: string, b: string, key = 'blank', over: Partial<TextSpec> = {}): ScreenSpec => ({
  name: 'run', containers: [text(1, a), text(2, b, over), image(key)], menu: [{ id: 1, label: 'Skip rest' }],
})

const quietLog = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })
const frames = async (key: string) => new TextEncoder().encode(key)

describe('planUpdate', () => {
  it('does nothing for an identical page', () => {
    expect(planUpdate(page('a', 'b'), page('a', 'b'))).toEqual({ kind: 'none' })
  })

  it('upgrades only the texts whose content or brightness changed', () => {
    const plan = planUpdate(page('a', 'b'), page('a', 'c', 'blank', { brightness: 1 }))
    expect(plan.kind).toBe('upgrade')
    if (plan.kind !== 'upgrade') return
    expect(plan.texts.map((t) => t.name)).toEqual(['t2'])
    expect(plan.images).toEqual([])
  })

  it('sends only pixels when just the image key changed', () => {
    const plan = planUpdate(page('a', 'b', 'f1'), page('a', 'b', 'f2'))
    expect(plan).toEqual({ kind: 'upgrade', texts: [], images: [image('f2')] })
  })

  it('rebuilds when the structure or the menu changes', () => {
    expect(planUpdate(page('a', 'b'), { ...page('a', 'b'), menu: [] }).kind).toBe('rebuild')
    const moved = { ...page('a', 'b'), containers: [text(1, 'a', { y: 10 }), text(2, 'b'), image('blank')] }
    expect(planUpdate(page('a', 'b'), moved).kind).toBe('rebuild')
  })
})

describe('createRenderer', () => {
  it('creates the first page, then pushes the image', async () => {
    const bridge = createFakeBridge()
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    await renderer.render(page('a', 'b', 'f1'))
    expect(bridge.calls.map((c) => c.method)).toEqual(['create', 'image'])
  })

  it('upgrades texts without a rebuild and carries the brightness', async () => {
    const bridge = createFakeBridge()
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    await renderer.render(page('a', 'b'))
    await renderer.render(page('a', 'c', 'blank', { brightness: 1 }))
    const last = bridge.calls.at(-1)
    expect(last?.method).toBe('upgrade')
    expect(last?.payload).toMatchObject({ containerName: 't2', content: 'c', textColor: 1 })
  })

  it('keeps only the newest pending page when renders pile up, and never overlaps calls', async () => {
    const bridge = createFakeBridge()
    bridge.latencyMs = 5
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    const all = ['1', '2', '3', '4', '5'].map((n) => renderer.render(page('a', n)))
    await Promise.all(all)
    const contents = bridge.calls.filter((c) => c.method === 'upgrade').map((c) => (c.payload as { content: string }).content)
    expect(contents).toEqual(['5'])
    expect(bridge.maxConcurrent).toBe(1)
  })

  it('takes over an existing page with a rebuild when create is refused', async () => {
    const bridge = createFakeBridge()
    bridge.createResult = StartUpPageCreateResult.invalid
    const log = quietLog()
    const renderer = createRenderer({ bridge, log, loadImage: frames })
    await renderer.render(page('a', 'b'))
    expect(bridge.calls.map((c) => c.method)).toEqual(['create', 'rebuild', 'image'])
    expect(log.warn).toHaveBeenCalled()
  })

  it('rejects when both create and rebuild are refused', async () => {
    const bridge = createFakeBridge()
    bridge.createResult = StartUpPageCreateResult.invalid
    bridge.rebuildResult = false
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    await expect(renderer.render(page('a', 'b'))).rejects.toThrow('rebuild fallback was refused')
  })

  it('rebuilds when a text upgrade is refused', async () => {
    const bridge = createFakeBridge()
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    await renderer.render(page('a', 'b'))
    bridge.upgradeResult = false
    await renderer.render(page('a', 'c'))
    expect(bridge.calls.map((c) => c.method)).toEqual(['create', 'image', 'upgrade', 'rebuild', 'image'])
  })

  it('logs and continues when an image fails', async () => {
    const bridge = createFakeBridge()
    bridge.imageResult = ImageRawDataUpdateResult.sendFailed
    const log = quietLog()
    const renderer = createRenderer({ bridge, log, loadImage: frames })
    await renderer.render(page('a', 'b', 'f1'))
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('fx'))
  })

  it('refuses pages that break hardware limits', async () => {
    const renderer = createRenderer({ bridge: createFakeBridge(), log: quietLog(), loadImage: frames })
    await expect(renderer.render({ name: 'bad', containers: [text(1, '')], menu: [] })).rejects.toThrow('empty-text')
  })

  it('asks for the exit dialog with mode 1 after pending pages', async () => {
    const bridge = createFakeBridge()
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames })
    void renderer.render(page('a', 'b'))
    await renderer.exitDialog()
    expect(bridge.calls.at(-1)).toEqual({ method: 'shutdown', payload: 1 })
  })
})

describe('bridge timeouts', () => {
  it('does not freeze when the host never answers, and redraws the next page in full', async () => {
    const bridge = createFakeBridge()
    const log = quietLog()
    const renderer = createRenderer({ bridge, log, loadImage: frames, timeouts: { text: 30, page: 30, image: 30 } })
    await renderer.render(page('a', 'b'))
    const hang = bridge.textContainerUpgrade
    bridge.textContainerUpgrade = () => new Promise(() => undefined)
    await renderer.render(page('a', 'c'))
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('textContainerUpgrade got no answer in 30 ms'))
    bridge.textContainerUpgrade = hang
    await renderer.render(page('a', 'd'))
    expect(bridge.calls.at(-2)?.method).toBe('create')
    expect(bridge.calls.at(-1)?.method).toBe('image')
  })

  it('times out with the timer it is given, not the SDK-replaced setTimeout', async () => {
    const bridge = createFakeBridge()
    const log = quietLog()
    const started: number[] = []
    const startTimer = (fn: () => void, ms: number) => {
      started.push(ms)
      const id = globalThis.setTimeout(fn, 5)
      return () => globalThis.clearTimeout(id)
    }
    const renderer = createRenderer({ bridge, log, loadImage: frames, timeouts: { text: 60_000 }, startTimer })
    await renderer.render(page('a', 'b'))
    bridge.textContainerUpgrade = () => new Promise(() => undefined)
    await renderer.render(page('a', 'c'))
    expect(started).toContain(60_000)
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('textContainerUpgrade got no answer in 60000 ms'))
  })
})

describe('pacing: one text change per second', () => {
  const three = (a: string, b: string, c: string, key = 'blank', name = 'run'): ScreenSpec => ({
    name,
    containers: [text(1, a, { name: 'hero' }), text(2, b, { name: 'meter' }), text(3, c, { name: 'age' }), image(key)],
    menu: [],
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

  function setup(priority?: readonly string[]) {
    const bridge = createFakeBridge()
    const clock = { now: 10_000 }
    const timers: Array<{ at: number; fn: () => void }> = []
    const startTimer = (fn: () => void, ms: number) => {
      const t = { at: clock.now + ms, fn }
      timers.push(t)
      return () => void timers.splice(timers.indexOf(t), 1)
    }
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames, startTimer, now: () => clock.now, pace: { priority } })
    const upgrades = () => bridge.calls.filter((c) => c.method === 'upgrade').map((c) => (c.payload as { containerName: string; content: string }).containerName + '=' + (c.payload as { content: string }).content)
    /** Moves the clock and runs the follow-up timers that are due. */
    const advance = async (ms: number) => {
      clock.now += ms
      for (const t of timers.splice(0)) {
        if (t.at <= clock.now) t.fn()
        else timers.push(t)
      }
      await settle()
    }
    return { bridge, renderer, upgrades, advance, timers }
  }

  it('sends one text per second, most important first, and the rest on its own', async () => {
    const s = setup(['meter', 'hero'])
    await s.renderer.render(three('1', '1', '1'))
    await s.renderer.render(three('2', '2', '2'))
    expect(s.upgrades()).toEqual(['meter=2'])
    await s.advance(500)
    expect(s.upgrades()).toEqual(['meter=2'])
    await s.advance(500)
    expect(s.upgrades()).toEqual(['meter=2', 'hero=2'])
    await s.advance(1000)
    expect(s.upgrades()).toEqual(['meter=2', 'hero=2', 'age=2'])
    await s.advance(5000)
    expect(s.upgrades()).toHaveLength(3)
    expect(s.timers).toHaveLength(0)
  })

  it('delivers held texts on heartbeat renders even when the follow-up timer never fires', async () => {
    // A throttled background WebView: follow-up timers are registered but never run. The
    // heartbeat re-renders the same page about once a second, here 20 ms early each time.
    const s = setup()
    await s.renderer.render(three('1', '1', '1'))
    await s.renderer.render(three('2', '2', '2'))
    expect(s.upgrades()).toEqual(['hero=2'])
    for (let beat = 1; beat <= 2; beat += 1) {
      s.timers.splice(0)
      await s.advance(980)
      await s.renderer.render(three('2', '2', '2'))
    }
    expect(s.upgrades()).toEqual(['hero=2', 'meter=2', 'age=2'])
  })

  it('never lets a text that changes every beat starve the others', async () => {
    const s = setup()
    // "age" comes first in the page and changes every second; hero and meter change once.
    const clockFirst = (age: string, hero: string, meter: string): ScreenSpec => ({
      name: 'run',
      containers: [text(1, age, { name: 'age' }), text(2, hero, { name: 'hero' }), text(3, meter, { name: 'meter' })],
      menu: [],
    })
    await s.renderer.render(clockFirst('0 s', 'a', 'b'))
    for (let i = 1; i <= 4; i += 1) {
      await s.renderer.render(clockFirst(`${i} s`, 'A', 'B'))
      await s.advance(1000)
    }
    // One upgrade per second over four seconds, and hero and meter each got a turn.
    expect(s.upgrades()).toEqual(['age=1 s', 'hero=A', 'meter=B', 'age=3 s', 'age=4 s'])
  })

  it('shows input, new pages and new page names at once', async () => {
    const s = setup()
    await s.renderer.render(three('1', '1', '1'))
    await s.renderer.render(three('2', '2', '2'), { immediate: true })
    expect(s.upgrades()).toEqual(['hero=2', 'meter=2', 'age=2'])
    await s.renderer.render(three('3', '3', '3', 'blank', 'other'))
    expect(s.upgrades()).toHaveLength(6)
  })

  it('lets images through while texts wait for their turn', async () => {
    const s = setup()
    await s.renderer.render(three('1', '1', '1', 'f1'))
    await s.renderer.render(three('2', '1', '1', 'f1'))
    await s.renderer.render(three('2', '2', '1', 'f2'))
    expect(s.upgrades()).toEqual(['hero=2'])
    expect(s.bridge.calls.at(-1)?.method).toBe('image')
    await s.advance(1000)
    expect(s.upgrades()).toEqual(['hero=2', 'meter=2'])
  })

  it('holdTexts keeps the old texts except one', () => {
    const held = holdTexts(three('1', '1', '1'), three('2', '2', '2', 'f9'), 'meter')
    expect(held.containers.map((c) => (c.kind === 'text' ? c.content : c.kind === 'image' ? c.imageKey : ''))).toEqual(['1', '2', '1', 'f9'])
  })

  it('drops held texts when the exit dialog opens', async () => {
    const s = setup()
    await s.renderer.render(three('1', '1', '1'))
    await s.renderer.render(three('2', '2', '2'))
    await s.renderer.exitDialog()
    await s.advance(5000)
    expect(s.upgrades()).toEqual(['hero=2'])
    expect(s.bridge.calls.at(-1)?.method).toBe('shutdown')
  })

  it('can be turned off', async () => {
    const bridge = createFakeBridge()
    const renderer = createRenderer({ bridge, log: quietLog(), loadImage: frames, pace: { ms: 0 } })
    await renderer.render(three('1', '1', '1'))
    await renderer.render(three('2', '2', '2'))
    expect(bridge.calls.filter((c) => c.method === 'upgrade')).toHaveLength(3)
  })
})
