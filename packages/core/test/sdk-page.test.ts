import { describe, expect, it } from 'vitest'
import { toStartUpPage } from '../src/glasses/sdk-page'
import type { ScreenSpec } from '../src/screens/spec'

describe('zOrderIndex on the SDK page', () => {
  it('passes the z order of every container to the SDK', () => {
    const spec: ScreenSpec = {
      name: 'p',
      menu: [],
      containers: [
        { kind: 'text', id: 1, name: 'in', x: 0, y: 0, width: 576, height: 288, content: ' ', capture: true, padding: 0, brightness: 0, z: 1 },
        { kind: 'image', id: 2, name: 'art', x: 144, y: 72, width: 288, height: 144, imageKey: 'k', z: 2 },
        { kind: 'text', id: 3, name: 'cap', x: 0, y: 100, width: 576, height: 40, content: 'x', capture: false, padding: 4, brightness: 4, z: 3 },
      ],
    }
    const page = toStartUpPage(spec)
    expect(page.textObject?.map((t) => t.zOrderIndex)).toEqual([1, 3])
    expect(page.imageObject?.map((i) => i.zOrderIndex)).toEqual([2])
  })

  it('leaves the z order out when the page has none', () => {
    const spec: ScreenSpec = { name: 'p', menu: [], containers: [{ kind: 'text', id: 1, name: 'in', x: 0, y: 0, width: 576, height: 288, content: ' ', capture: true, padding: 0, brightness: 0 }] }
    expect(toStartUpPage(spec).textObject?.[0]?.zOrderIndex).toBeUndefined()
  })
})

describe('text borders on the SDK page', () => {
  it('sends a border when the spec has one, and none otherwise', () => {
    const spec: ScreenSpec = {
      name: 'p',
      menu: [],
      containers: [
        { kind: 'text', id: 1, name: 'hero', x: 0, y: 44, width: 280, height: 40, content: 'STOP 4.7% AWAY', capture: false, padding: 4, brightness: 4, border: { width: 3, color: 15, radius: 4 } },
        { kind: 'text', id: 2, name: 'in', x: 0, y: 0, width: 576, height: 288, content: ' ', capture: true, padding: 0, brightness: 0 },
      ],
    }
    const [hero, plain] = toStartUpPage(spec).textObject ?? []
    expect(hero).toMatchObject({ borderWidth: 3, borderColor: 15, borderRadius: 4 })
    expect(plain!.borderWidth).toBe(0)
    expect(plain!.borderColor).toBeUndefined()
  })
})

