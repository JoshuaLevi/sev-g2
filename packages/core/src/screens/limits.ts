// Hardware and SDK limits checked before anything reaches the bridge.
// Sources: Even Hub display docs, SDK 0.0.16 typings, our own simulator measurements.
import { CANVAS_HEIGHT, CANVAS_WIDTH, type ContainerSpec, type ScreenSpec, type TextSpec } from './spec'

export const LIMITS = {
  containers: 12,
  images: 4,
  nonImages: 8,
  nameChars: 16,
  textChars: 2000,
  listItems: 20,
  listItemBytes: 63,
  menuItems: 10,
  menuLabelBytes: 32,
  imageWidth: [20, 288],
  imageHeight: [20, 144],
} as const

export interface Violation {
  readonly code: string
  readonly detail: string
}

const bytes = (text: string): number => new TextEncoder().encode(text).length

function checkBox(c: ContainerSpec): Violation[] {
  const out: Violation[] = []
  if (c.name.length === 0 || c.name.length > LIMITS.nameChars) out.push({ code: 'name', detail: `"${c.name}" must be 1-${LIMITS.nameChars} characters` })
  if (c.x < 0 || c.y < 0 || c.x + c.width > CANVAS_WIDTH || c.y + c.height > CANVAS_HEIGHT) out.push({ code: 'bounds', detail: `"${c.name}" leaves the 576x288 canvas` })
  return out
}

function checkText(c: TextSpec): Violation[] {
  const out: Violation[] = []
  if (c.content.length === 0) out.push({ code: 'empty-text', detail: `"${c.name}" needs at least one character (use " ")` })
  if (c.content.length > LIMITS.textChars) out.push({ code: 'text-length', detail: `"${c.name}" has ${c.content.length} characters` })
  if (!Number.isInteger(c.brightness) || c.brightness < 0 || c.brightness > 4) out.push({ code: 'brightness', detail: `"${c.name}" brightness ${c.brightness}` })
  return out
}

function checkContainer(c: ContainerSpec): Violation[] {
  const out = checkBox(c)
  if (c.kind === 'text') out.push(...checkText(c))
  if (c.kind === 'list') {
    if (c.items.length === 0 || c.items.length > LIMITS.listItems) out.push({ code: 'list-items', detail: `"${c.name}" has ${c.items.length} items` })
    for (const item of c.items) if (bytes(item) > LIMITS.listItemBytes) out.push({ code: 'list-item-bytes', detail: `"${item}" is over ${LIMITS.listItemBytes} bytes` })
  }
  if (c.kind === 'image') {
    const [minW, maxW] = LIMITS.imageWidth
    const [minH, maxH] = LIMITS.imageHeight
    if (c.width < minW || c.width > maxW || c.height < minH || c.height > maxH) out.push({ code: 'image-size', detail: `"${c.name}" is ${c.width}x${c.height}` })
  }
  return out
}

export function validateSpec(spec: ScreenSpec): Violation[] {
  const out: Violation[] = []
  const images = spec.containers.filter((c) => c.kind === 'image').length
  if (spec.containers.length > LIMITS.containers) out.push({ code: 'containers', detail: `${spec.containers.length} containers` })
  if (images > LIMITS.images) out.push({ code: 'images', detail: `${images} image containers` })
  if (spec.containers.length - images > LIMITS.nonImages) out.push({ code: 'non-images', detail: `${spec.containers.length - images} text and list containers` })
  const captures = spec.containers.filter((c) => c.kind !== 'image' && c.capture).length
  if (captures !== 1) out.push({ code: 'capture', detail: `${captures} containers capture events, need exactly 1` })
  const ids = new Set(spec.containers.map((c) => c.id))
  const names = new Set(spec.containers.map((c) => c.name))
  if (ids.size !== spec.containers.length) out.push({ code: 'duplicate-id', detail: 'container ids must be unique' })
  if (names.size !== spec.containers.length) out.push({ code: 'duplicate-name', detail: 'container names must be unique' })
  if (spec.menu.length > LIMITS.menuItems) out.push({ code: 'menu-items', detail: `${spec.menu.length} menu items` })
  for (const item of spec.menu) {
    if (item.id <= 0) out.push({ code: 'menu-id', detail: `"${item.label}" needs a positive id` })
    if (bytes(item.label) > LIMITS.menuLabelBytes) out.push({ code: 'menu-label', detail: `"${item.label}" is over ${LIMITS.menuLabelBytes} bytes` })
  }
  for (const c of spec.containers) out.push(...checkContainer(c))
  out.push(...checkImageOverlap(spec))
  out.push(...checkZOrder(spec))
  return out
}

const overlaps = (a: ContainerSpec, b: ContainerSpec): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Without zOrderIndex, an image paints over text declared before it, even where its pixels
 * are black (seen in the simulator, assumed on glass). With it, text in front of an image is
 * fine. The full-screen input layer is exempt: it is empty. */
function inFront(c: ContainerSpec, img: ContainerSpec): boolean {
  return c.z !== undefined && img.z !== undefined && c.z > img.z
}

function checkImageOverlap(spec: ScreenSpec): Violation[] {
  const images = spec.containers.filter((c) => c.kind === 'image')
  return spec.containers
    .filter((c) => c.kind !== 'image' && !(c.kind === 'text' && c.capture && c.content.trim() === ''))
    .flatMap((c) => images.filter((img) => overlaps(c, img) && !inFront(c, img)).map((img) => ({ code: 'image-overlap', detail: `"${c.name}" sits under image "${img.name}"` })))
}

/** zOrderIndex is all or nothing per page, and values must be unique (the SDK refuses the page). */
function checkZOrder(spec: ScreenSpec): Violation[] {
  const withZ = spec.containers.filter((c) => c.z !== undefined)
  if (withZ.length === 0) return []
  const out: Violation[] = []
  if (withZ.length !== spec.containers.length) out.push({ code: 'z-partial', detail: 'every container needs a z order once one has it' })
  if (new Set(withZ.map((c) => c.z)).size !== withZ.length) out.push({ code: 'z-duplicate', detail: 'z order values must be unique' })
  return out
}
