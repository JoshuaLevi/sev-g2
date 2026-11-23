// The incident session: one channel you chose to follow, its status, and the update rhythm.
// A session is something the wearer opens ("open Sev"), never a pager: Hub apps run only in
// the foreground. Pure, so the server, the lens and DEMO share the same rules.
import { MINUTE } from './time'

export const STATUSES = ['investigating', 'identified', 'mitigated', 'monitoring', 'resolved'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABEL: Readonly<Record<Status, string>> = {
  investigating: 'Investigating',
  identified: 'Identified',
  mitigated: 'Mitigated',
  monitoring: 'Monitoring',
  resolved: 'Resolved',
}

export const CADENCES = [15, 30, 60] as const
export type Cadence = (typeof CADENCES)[number]
export const DEFAULT_CADENCE: Cadence = 15

export const isStatus = (value: unknown): value is Status => typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
export const isCadence = (value: unknown): value is Cadence => typeof value === 'number' && (CADENCES as readonly number[]).includes(value)

export interface Session {
  readonly id: string
  readonly teamId: string
  readonly channelId: string
  readonly channelName: string
  /** The wearer's Slack user id and the name Slack shows for them ("as Joshua"). */
  readonly userId: string
  readonly userName: string
  readonly status: Status
  readonly startedAt: number
  readonly cadenceMin: Cadence
  /** The last top-level update the wearer posted (through Sev or in Slack itself). */
  readonly lastUpdateAt: number | null
  /** Snoozed "update due" card: hidden until this time. */
  readonly updateSnoozedUntil: number | null
}

/** The status moves only while the incident is open; Resolved goes through the resolve flow. */
export function canMove(from: Status, to: Status): boolean {
  return from !== 'resolved' && to !== 'resolved' && from !== to
}

export function withStatus(session: Session, to: Status): Session {
  if (!canMove(session.status, to)) return session
  return { ...session, status: to }
}

export function withCadence(session: Session, cadenceMin: Cadence): Session {
  return { ...session, cadenceMin }
}

/** The next cadence in the cycle 15, 30, 60, 15 (the lens menu has one item for it). */
export function nextCadence(current: Cadence): Cadence {
  const i = CADENCES.indexOf(current)
  return CADENCES[(i + 1) % CADENCES.length]!
}

/** After a top-level update: the timer restarts and any snooze ends. */
export function afterUpdate(session: Session, at: number, status: Status = session.status): Session {
  const moved = canMove(session.status, status) ? status : session.status
  return { ...session, status: moved, lastUpdateAt: Math.max(at, session.lastUpdateAt ?? 0), updateSnoozedUntil: null }
}

/**
 * When the next update is due: the last top-level message by the wearer in the channel (an
 * update posted in Slack itself counts too), else the session start, plus the cadence.
 */
export function nextUpdateAt(session: Session, lastOwnTopLevelAt: number | null = null): number {
  const base = Math.max(session.lastUpdateAt ?? 0, lastOwnTopLevelAt ?? 0, session.startedAt)
  return base + session.cadenceMin * MINUTE
}

export const SNOOZE_MS = 5 * MINUTE

export function snoozeUpdate(session: Session, now: number): Session {
  return { ...session, updateSnoozedUntil: now + SNOOZE_MS }
}

/** One line of the session log: what the postmortem draft is built from. Never channel text. */
export interface LogEntry {
  readonly at: number
  readonly kind: 'start' | 'update' | 'reply' | 'status' | 'react' | 'resolve'
  /** The wearer's own posted words (update or reply), or the status change. */
  readonly text: string
  readonly status: Status
}

/** "48m", "2h 05m": how long the incident has been open. */
export function elapsed(from: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - from) / MINUTE))
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** "in 4m", "4m late": the update timer in minutes (one text change per minute keeps the bridge calm). */
export function dueWords(due: number, now: number): string {
  const diff = due - now
  if (diff <= 0) {
    const late = Math.floor(-diff / MINUTE)
    return late < 1 ? 'due now' : `${late}m late`
  }
  // The last minute counts in seconds; earlier, whole minutes rounded up.
  if (diff < MINUTE) return `in ${Math.ceil(diff / 1000)}s`
  return `in ${Math.ceil(diff / MINUTE)}m`
}
