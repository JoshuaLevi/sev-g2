import { describe, expect, it } from 'vitest'
import { validateSpec } from '../src/screens/limits'
import type { ContainerSpec, ScreenSpec, TextSpec } from '../src/screens/spec'

const text = (id: number, over: Partial<TextSpec> = {}): TextSpec => ({
  kind: 'text', id, name: `t${id}`, x: 0, y: 0, width: 100, height: 40, content: 'x', capture: false, padding: 4, brightness: 4, ...over,
})

const page = (containers: ContainerSpec[], menu: ScreenSpec['menu'] = []): ScreenSpec => ({ name: 'p', containers, menu })
const codes = (spec: ScreenSpec) => validateSpec(spec).map((v) => v.code)

describe('validateSpec', () => {
  it('accepts a valid page', () => {
    expect(validateSpec(page([text(1, { capture: true }), text(2)]))).toEqual([])
  })

  it('needs exactly one capture container', () => {
    expect(codes(page([text(1), text(2)]))).toContain('capture')
    expect(codes(page([text(1, { capture: true }), text(2, { capture: true })]))).toContain('capture')
  })

  it.each([
    ['empty text', text(1, { capture: true, content: '' }), 'empty-text'],
    ['too long name', text(1, { capture: true, name: 'a-very-long-container-name' }), 'name'],
    ['outside the canvas', text(1, { capture: true, x: 500, width: 100 }), 'bounds'],
    ['bad brightness', text(1, { capture: true, brightness: 5 as 4 }), 'brightness'],
  ])('flags %s', (_name, container, code) => {
    expect(codes(page([container]))).toContain(code)
  })

  it('flags too many text containers and too many images', () => {
    const texts = Array.from({ length: 9 }, (_, i) => text(i + 1, { capture: i === 0 }))
    expect(codes(page(texts))).toContain('non-images')
    const images = Array.from({ length: 5 }, (_, i): ContainerSpec => ({ kind: 'image', id: 20 + i, name: `i${i}`, x: 0, y: 0, width: 20, height: 20, imageKey: 'k' }))
    expect(codes(page([text(1, { capture: true }), ...images]))).toContain('images')
  })

  it('flags oversized images and list rows', () => {
    const image: ContainerSpec = { kind: 'image', id: 2, name: 'img', x: 0, y: 0, width: 300, height: 144, imageKey: 'k' }
    const list: ContainerSpec = { kind: 'list', id: 3, name: 'lst', x: 0, y: 0, width: 200, height: 100, capture: true, padding: 4, items: ['x'.repeat(64)] }
    expect(codes(page([list, image]))).toEqual(expect.arrayContaining(['image-size', 'list-item-bytes']))
  })

  it('flags menus over 10 items, long labels and zero ids', () => {
    const menu = Array.from({ length: 11 }, (_, i) => ({ id: i, label: i === 1 ? 'x'.repeat(33) : 'ok' }))
    expect(codes(page([text(1, { capture: true })], menu))).toEqual(expect.arrayContaining(['menu-items', 'menu-label', 'menu-id']))
  })

  it('flags duplicate ids and names', () => {
    expect(codes(page([text(1, { capture: true }), text(1, { name: 't1' })]))).toEqual(expect.arrayContaining(['duplicate-id', 'duplicate-name']))
  })
})

describe('image overlap', () => {
  it('flags text under an image but not the empty input layer', () => {
    const img: ContainerSpec = { kind: 'image', id: 9, name: 'img', x: 100, y: 0, width: 100, height: 100, imageKey: 'k' }
    const layer = text(1, { capture: true, content: ' ', width: 576, height: 288 })
    expect(codes(page([layer, img]))).not.toContain('image-overlap')
    expect(codes(page([layer, img, text(2, { x: 150, y: 10, width: 100 })]))).toContain('image-overlap')
    expect(codes(page([layer, img, text(3, { x: 0, y: 10, width: 100 })]))).not.toContain('image-overlap')
  })
})

describe('zOrderIndex', () => {
  const img = (id: number, over: Partial<ContainerSpec> = {}): ContainerSpec =>
    ({ kind: 'image', id, name: `i${id}`, x: 0, y: 0, width: 100, height: 100, imageKey: 'k', ...over }) as ContainerSpec

  it('lets text sit in front of an image when the z order puts it there', () => {
    expect(validateSpec(page([text(1, { capture: true, content: ' ', z: 1 }), img(2, { z: 2 }), text(3, { z: 3 })]))).toEqual([])
  })

  it('still flags text that sits behind an image', () => {
    expect(codes(page([text(1, { capture: true, content: ' ', z: 1 }), img(2, { z: 3 }), text(3, { z: 2 })]))).toContain('image-overlap')
  })

  it('needs a z order on every container once one has it', () => {
    expect(codes(page([text(1, { capture: true, z: 1 }), text(2)]))).toContain('z-partial')
  })

  it('needs unique z values', () => {
    expect(codes(page([text(1, { capture: true, z: 1 }), text(2, { z: 1 })]))).toContain('z-duplicate')
  })
})
