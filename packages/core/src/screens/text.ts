// Text building blocks for the lens. Only glyphs the G2 font renders reliably:
// ━ █ ● ○ ■ □ ◀ ▶ × (Even design guidelines, community measurements).

/** 80 -> "80", 77.5 -> "77.5", 0.25 -> "0.25". */
export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

/** 4320 -> "4,320". */
export function formatThousands(value: number): string {
  return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Shortens to `max` characters with "..." (the ellipsis glyph is not in the font). */
export function fit(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 3)).trimEnd()}...`
}

/**
 * Word-wraps text into at most `rows` rows of `max` characters. When it does not fit, the
 * last row ends in "..." after its last whole word. Words longer than a row are cut.
 */
export function wrap(text: string, max: number, rows: number): string[] {
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0).map((w) => w.slice(0, max))
  const out: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`
    if (candidate.length <= max) {
      current = candidate
      continue
    }
    out.push(current)
    if (out.length === rows) return withEllipsis(out, max)
    current = word
  }
  return current === '' ? out : [...out, current]
}

function withEllipsis(rows: readonly string[], max: number): string[] {
  const words = (rows[rows.length - 1] ?? '').split(' ')
  while (words.length > 1 && `${words.join(' ')}...`.length > max) words.pop()
  const last = `${words.join(' ').slice(0, max - 3)}...`
  return [...rows.slice(0, -1), last]
}

/** Filled cells for the share that is left, empty cells for the rest. */
export function bar(fraction: number, cells = 20): string {
  const clamped = Math.min(1, Math.max(0, fraction))
  const filled = Math.round(clamped * cells)
  return '█'.repeat(filled) + '━'.repeat(cells - filled)
}

/** Done items filled, the rest open. Falls back to "3/12" when it would get too long. */
export function progressDots(done: number, total: number, style: 'square' | 'round' = 'square', maxDots = 12): string {
  if (total > maxDots) return `${done}/${total}`
  const [full, open] = style === 'square' ? ['■', '□'] : ['●', '○']
  return full.repeat(Math.min(done, total)) + open.repeat(Math.max(0, total - done))
}

export interface MetricView {
  readonly key: string
  readonly label: string
}

/** "80 kg × 8 reps"; a zero weight reads as bodyweight. */
export function formatValues(metrics: readonly MetricView[], values: Readonly<Record<string, number>>): string {
  return metrics
    .map((m) => {
      const v = values[m.key]
      if (v === undefined) return null
      if (m.key === 'kg' && v === 0) return 'BW'
      return `${formatNumber(v)} ${m.label}`
    })
    .filter((part): part is string => part !== null)
    .join(' × ')
}

/** Keeps the firmware happy: an empty string is refused, so blank is one space. */
export function orBlank(text: string | null | undefined): string {
  return text && text.length > 0 ? text : ' '
}
