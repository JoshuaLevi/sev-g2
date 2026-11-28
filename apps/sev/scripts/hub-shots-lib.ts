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
  /** The session frame that fills it: `<lens folder>/<frame>.png`. */
  readonly frame: string
  /** What that frame shows and when in the session it is taken; printed while it is missing. */
  readonly what: string
}

export type SlotStatus = 'copied' | 'unchanged' | 'missing' | 'refused'

export interface SlotResult {
  readonly slot: string
  readonly frame: string
  readonly source: string
  readonly status: SlotStatus
  /** Why a frame was refused (shotProblems). */
  readonly problems: readonly string[]
  /** Whether the slot holds a file after this run (an earlier frame stays when this one is not copied). */
  readonly filled: boolean
}

/** `<slot>=<frame>` pairs replace a slot's frame for one run; an unknown slot or an empty frame throws. */
export function withFrames(slots: readonly ShotSlot[], pairs: readonly string[]): ShotSlot[] {
  const swaps = new Map<string, string>()
  for (const pair of pairs) {
    const [slot, frame] = pair.split('=').map((part) => part.trim())
    if (!slot || !frame) throw new Error(`--frame takes <slot>=<frame>, got "${pair}"`)
    if (!slots.some((s) => s.slot === slot)) throw new Error(`no slot ${slot}; the slots are ${slots.map((s) => s.slot).join(', ')}`)
    swaps.set(slot, frame.replace(/\.png$/, ''))
  }
  return slots.map((s) => (swaps.has(s.slot) ? { ...s, frame: swaps.get(s.slot)! } : s))
}

/**
 * Copies every slot's frame from `lensDir` into `shotsDir` (made when needed). With `dryRun` it
 * only says what it would do. Returns one result per slot, in slot order.
 */
export function fillSlots(slots: readonly ShotSlot[], lensDir: string, shotsDir: string, dryRun = false): SlotResult[] {
  return slots.map((s) => {
    const source = resolve(lensDir, `${s.frame}.png`)
    const target = resolve(shotsDir, s.slot)
    const had = existsSync(target)
    const result = (status: SlotStatus, filled: boolean, problems: readonly string[] = []): SlotResult => ({ slot: s.slot, frame: s.frame, source, status, problems, filled })
    if (!existsSync(source)) return result('missing', had)
    const bytes = readFileSync(source)
    const problems = shotProblems(bytes)
    if (problems.length > 0) return result('refused', had, problems)
    if (had && readFileSync(target).equals(bytes)) return result('unchanged', true)
    if (!dryRun) {
      mkdirSync(shotsDir, { recursive: true })
      writeFileSync(target, bytes)
    }
    return result('copied', !dryRun || had)
  })
}

/** One line per slot, aligned, for the terminal. */
export function describeResults(results: readonly SlotResult[], slots: readonly ShotSlot[], dryRun = false): string[] {
  const width = Math.max(...results.map((r) => r.slot.length))
  return results.map((r) => {
    const head = `${(r.status === 'copied' && dryRun ? 'would copy' : r.status).padEnd(10)} ${r.slot.padEnd(width)} <- ${r.frame}.png`
    if (r.status === 'refused') return `${head}: ${r.problems.join('; ')}${r.filled ? ' (the slot keeps its earlier frame)' : ''}`
    if (r.status === 'missing') return `${head}: not in the session yet, capture ${slots.find((s) => s.slot === r.slot)?.what ?? 'it'}${r.filled ? ' (the slot keeps its earlier frame)' : ''}`
    return head
  })
}
