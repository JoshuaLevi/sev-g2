// The postmortem review slot: the first free 30 minutes in working hours on the next three
// working days after the incident, never over an existing event. Adapted from Cue's
// apps/work/shared/slots.ts (findSlot): same walk over busy spans, with configurable hours and
// the search starting on the next working day, so the team has time to read the draft. Pure.
import { addDays, isoDate, MINUTE, weekday, zonedTime } from './time'

export interface Span {
  readonly start: number
  readonly end: number
}

export const REVIEW_MINUTES = 30
export const REVIEW_DAYS = 3
export const DEFAULT_WORK_START = 9
export const DEFAULT_WORK_END = 17
const STEP_MS = 15 * MINUTE

export interface ReviewQuery {
  readonly now: number
  /** Busy times from the calendar (end exclusive: a slot may start when an event ends). */
  readonly busy: readonly Span[]
  readonly tz?: string
  readonly minutes?: number
  readonly days?: number
  readonly startHour?: number
  readonly endHour?: number
}

const ceilTo = (ms: number, step: number): number => Math.ceil(ms / step) * step

/** The next `count` working days after today (Monday to Friday), as YYYY-MM-DD in the zone. */
export function nextWorkingDays(now: number, count: number, tz?: string): string[] {
  const today = isoDate(now, tz)
  const days: string[] = []
  for (let i = 1; days.length < count && i < 14; i += 1) {
    const day = addDays(today, i)
    const wd = weekday(day)
    if (wd !== 0 && wd !== 6) days.push(day)
  }
  return days
}

/** The window freeBusy is asked about: the first working day's start to the last one's end. */
export function reviewWindow(q: ReviewQuery): Span | null {
  const days = nextWorkingDays(q.now, q.days ?? REVIEW_DAYS, q.tz)
  const first = days[0]
  const last = days.at(-1)
  if (!first || !last) return null
  return { start: zonedTime(first, q.startHour ?? DEFAULT_WORK_START, 0, q.tz), end: zonedTime(last, q.endHour ?? DEFAULT_WORK_END, 0, q.tz) }
}

export function findReviewSlot(q: ReviewQuery): Span | null {
  const length = (q.minutes ?? REVIEW_MINUTES) * MINUTE
  const startHour = q.startHour ?? DEFAULT_WORK_START
  const endHour = q.endHour ?? DEFAULT_WORK_END
  if (endHour <= startHour) return null
  for (const day of nextWorkingDays(q.now, q.days ?? REVIEW_DAYS, q.tz)) {
    const open = zonedTime(day, startHour, 0, q.tz)
    const close = zonedTime(day, endHour, 0, q.tz)
    let start = ceilTo(open, STEP_MS)
    while (start + length <= close) {
      const end = start + length
      const clash = q.busy.filter((b) => b.start < end && b.end > start)
      if (clash.length === 0) return { start, end }
      start = ceilTo(Math.max(...clash.map((b) => b.end)), STEP_MS)
    }
  }
  return null
}
