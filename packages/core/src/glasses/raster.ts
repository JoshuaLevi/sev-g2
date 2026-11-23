// Tiny greyscale rasterizer for 4-bit lens images. White is lit, black is off
// (transparent on the G2). Flat shapes and strokes of 3 px or more: hairlines
// and gradients disappear on the waveguide.

export interface Raster {
  readonly width: number
  readonly height: number
  readonly pixels: Uint8Array
}

export function createRaster(width: number, height: number): Raster {
  return { width, height, pixels: new Uint8Array(width * height) }
}

function paint(r: Raster, test: (x: number, y: number) => boolean, value: number, box?: readonly [number, number, number, number]): void {
  const [x0, y0, x1, y1] = box ?? [0, 0, r.width, r.height]
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(r.height, Math.ceil(y1)); y += 1) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(r.width, Math.ceil(x1)); x += 1) {
      if (test(x + 0.5, y + 0.5)) r.pixels[y * r.width + x] = value
    }
  }
}

export function fillCircle(r: Raster, cx: number, cy: number, radius: number, value = 255): void {
  paint(r, (x, y) => Math.hypot(x - cx, y - cy) <= radius, value, [cx - radius, cy - radius, cx + radius + 1, cy + radius + 1])
}

export function ring(r: Raster, cx: number, cy: number, radius: number, stroke: number, value = 255): void {
  const outer = radius + stroke / 2
  paint(r, (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - radius) <= stroke / 2, value, [cx - outer, cy - outer, cx + outer + 1, cy + outer + 1])
}

function distanceToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq))
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
}

export function segment(r: Raster, ax: number, ay: number, bx: number, by: number, stroke: number, value = 255): void {
  const pad = stroke
  const box = [Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad + 1, Math.max(ay, by) + pad + 1] as const
  paint(r, (x, y) => distanceToSegment(x, y, ax, ay, bx, by) <= stroke / 2, value, box)
}

export function polyline(r: Raster, points: readonly (readonly [number, number])[], stroke: number, value = 255): void {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!
    const b = points[i]!
    segment(r, a[0], a[1], b[0], b[1], stroke, value)
  }
}

export function fillRect(r: Raster, x: number, y: number, w: number, h: number, value = 255): void {
  paint(r, () => true, value, [x, y, x + w, y + h])
}

/** Dashed horizontal guide, for chart baselines. */
export function dashedLine(r: Raster, x0: number, x1: number, y: number, dash: number, value: number): void {
  for (let x = x0; x < x1; x += dash * 2) fillRect(r, x, y, Math.min(dash, x1 - x), 2, value)
}
