// Fills the Even Hub listing's seven shot slots (docs/hub/shots/0n-*.png) from the lens frames of
// one live session. The same file in each of our Hub apps; the app's scripts/hub-shots.ts names
// which session frame fills which slot. A frame is copied only when it passes the listing's own
// shotProblems (576 x 288, the lens black transparent, never flattened onto black); anything else
// is refused and its slot is left as it was, so a bad frame can never replace a good one.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { shotProblems } from './listing-lib'

export interface ShotSlot {
  /** The Hub slot's file name in docs/hub/shots, for example `01-card.png`. */
  readonly slot: string
  /**
   * The session frames that may fill it (`<lens folder>/<frame>.png`), first choice first. The
   * first one that is there and passes fills the slot; a later one is a fallback.
   */
  readonly frames: readonly string[]
  /** What the frame shows and when in the session it is taken; printed while it is missing. */
  readonly what: string
}

export type SlotStatus = 'copied' | 'unchanged' | 'missing' | 'refused'

export interface SlotResult {
  readonly slot: string
  /** The frame that filled the slot, or the first choice when none did. */
  readonly frame: string
  readonly source: string
  readonly status: SlotStatus
  /** True when a later choice filled the slot: look at it twice. */
  readonly fallback: boolean
  /** Why frames were refused (shotProblems), each prefixed with its frame name. */
  readonly problems: readonly string[]
  /** Whether the slot holds a file after this run (an earlier frame stays when none is copied). */
  readonly filled: boolean
}

/** `<slot>=<frame>` pairs make that frame a slot's only choice for one run; an unknown slot or an empty frame throws. */
export function withFrames(slots: readonly ShotSlot[], pairs: readonly string[]): ShotSlot[] {
  const swaps = new Map<string, string>()
  for (const pair of pairs) {
    const [slot, frame] = pair.split('=').map((part) => part.trim())
    if (!slot || !frame) throw new Error(`--frame takes <slot>=<frame>, got "${pair}"`)
    if (!slots.some((s) => s.slot === slot)) throw new Error(`no slot ${slot}; the slots are ${slots.map((s) => s.slot).join(', ')}`)
    swaps.set(slot, frame.replace(/\.png$/, ''))
  }
  return slots.map((s) => (swaps.has(s.slot) ? { ...s, frames: [swaps.get(s.slot)!] } : s))
}

function fillOne(s: ShotSlot, lensDir: string, shotsDir: string, dryRun: boolean): SlotResult {
  const target = resolve(shotsDir, s.slot)
  const had = existsSync(target)
  const problems: string[] = []
  for (const [index, frame] of s.frames.entries()) {
    const source = resolve(lensDir, `${frame}.png`)
    if (!existsSync(source)) continue
    const bytes = readFileSync(source)
    const refused = shotProblems(bytes)
    if (refused.length > 0) {
      problems.push(`${frame}.png: ${refused.join('; ')}`)
      continue
    }
    const base = { slot: s.slot, frame, source, fallback: index > 0, problems }
    if (had && readFileSync(target).equals(bytes)) return { ...base, status: 'unchanged', filled: true }
    if (!dryRun) {
      mkdirSync(shotsDir, { recursive: true })
      writeFileSync(target, bytes)
    }
    return { ...base, status: 'copied', filled: !dryRun || had }
  }
  const first = s.frames[0] ?? ''
  return { slot: s.slot, frame: first, source: resolve(lensDir, `${first}.png`), status: problems.length > 0 ? 'refused' : 'missing', fallback: false, problems, filled: had }
}

/**
 * Fills every slot from `lensDir` into `shotsDir` (made when needed). With `dryRun` it only says
 * what it would do. Returns one result per slot, in slot order.
 */
export function fillSlots(slots: readonly ShotSlot[], lensDir: string, shotsDir: string, dryRun = false): SlotResult[] {
  return slots.map((s) => fillOne(s, lensDir, shotsDir, dryRun))
}

/** One line per slot, aligned, for the terminal. */
export function describeResults(results: readonly SlotResult[], slots: readonly ShotSlot[], dryRun = false): string[] {
  const width = Math.max(...results.map((r) => r.slot.length))
  return results.map((r) => {
    const slot = slots.find((s) => s.slot === r.slot)
    const choices = (slot?.frames ?? [r.frame]).map((f) => `${f}.png`).join(' or ')
    const keeps = r.filled ? ' (the slot keeps its earlier frame)' : ''
    const status = r.status === 'copied' && dryRun ? 'would copy' : r.status
    if (r.status === 'refused') return `${status.padEnd(10)} ${r.slot.padEnd(width)} <- ${choices}: ${r.problems.join('; ')}${keeps}`
    if (r.status === 'missing') return `${status.padEnd(10)} ${r.slot.padEnd(width)} <- ${choices}: not in the session yet, capture ${slot?.what ?? 'it'}${keeps}`
    const fallback = r.fallback ? ` (fallback: check it shows ${slot?.what ?? 'what the row asks'})` : ''
    const skipped = r.problems.length > 0 ? `; refused first: ${r.problems.join('; ')}` : ''
    return `${status.padEnd(10)} ${r.slot.padEnd(width)} <- ${r.frame}.png${fallback}${skipped}`
  })
}
