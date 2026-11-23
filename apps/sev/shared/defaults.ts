// The smart defaults: what one tap posts, built from the incident state alone (status, cadence,
// the next update time). No AI. A swipe moves between the options of a card. Pure.
import { STATUS_LABEL, STATUSES, type Session, type Status } from './incident'
import type { Card } from './rules'
import { renderReply, renderUpdate, type UpdateFields } from './template'
import { clock, MINUTE } from './time'

/** What a thread reply says per status, before "Next update 14:45". */
export const REPLY_LINE: Readonly<Record<Status, string>> = {
  investigating: 'Still investigating',
  identified: 'Cause found, working on the fix',
  mitigated: 'Mitigated, watching it closely',
  monitoring: 'Fix is out, monitoring',
  resolved: 'Resolved',
}

/** The {action} of a top-level update per status. */
export const UPDATE_ACTION: Readonly<Record<Status, string>> = {
  investigating: 'No change, still investigating',
  identified: 'Cause identified, working on the fix',
  mitigated: 'Impact mitigated, watching it closely',
  monitoring: 'Fix deployed, monitoring',
  resolved: 'Resolved, back to normal',
}

export const ON_IT = 'On it, back in 10 min'

export type ReplyOption =
  | { readonly kind: 'text'; readonly label: string; readonly text: string }
  | { readonly kind: 'speak'; readonly label: string }
  | { readonly kind: 'skip'; readonly label: string }

export type UpdateOption =
  | { readonly kind: 'post'; readonly label: string; readonly status: Status; readonly text: string }
  | { readonly kind: 'speak'; readonly label: string }
  | { readonly kind: 'resolve'; readonly label: string }
  | { readonly kind: 'snooze'; readonly label: string }

/** The time of the next update if one is posted now: now plus the cadence, as "14:45". */
export function nextTime(session: Session, now: number, tz?: string, minutes: number = session.cadenceMin): string {
  return clock(now + minutes * MINUTE, tz)
}

/** Options for a message card: the status line, "On it", speak, skip. */
export function replyOptions(_card: Card, session: Session, now: number, tz?: string): ReplyOption[] {
  const next = nextTime(session, now, tz)
  const statusLine = renderReply({ action: REPLY_LINE[session.status], impact: '', next })
  return [
    { kind: 'text', label: statusLine, text: statusLine },
    { kind: 'text', label: `${ON_IT}.`, text: `${ON_IT}.` },
    { kind: 'speak', label: 'Speak a reply' },
    { kind: 'skip', label: 'Skip' },
  ]
}

export function updateFields(session: Session, status: Status, now: number, tz?: string, action = UPDATE_ACTION[status]): UpdateFields {
  return { status, impact: '', action, next: status === 'resolved' ? '' : nextTime(session, now, tz) }
}

/** Options for the update card: no change, speak, each later status, resolve, later. */
export function updateOptions(session: Session, template: string, now: number, tz?: string): UpdateOption[] {
  const here = STATUSES.indexOf(session.status)
  const noChange = renderUpdate(template, updateFields(session, session.status, now, tz))
  const later = STATUSES.filter((s, i) => i > here && s !== 'resolved').map(
    (s): UpdateOption => ({ kind: 'post', label: `${STATUS_LABEL[s]}: ${UPDATE_ACTION[s]}`, status: s, text: renderUpdate(template, updateFields(session, s, now, tz)) }),
  )
  return [
    { kind: 'post', label: `${UPDATE_ACTION[session.status]}. Next ${nextTime(session, now, tz)}`, status: session.status, text: noChange },
    { kind: 'speak', label: 'Speak an update' },
    ...later,
    { kind: 'resolve', label: 'Resolved: close the incident' },
    { kind: 'snooze', label: 'Later (5 min)' },
  ]
}

/** The one-line channel notice when the wearer starts following (on by default, phone page switch). */
export function followNotice(userName: string, channelTextToClaude = false): string {
  const base = `${userName} follows this channel on Sev (smart glasses): mentions, replies to ${userName} and questions show on the lens; replies are confirmed first.`
  // The admin setting goes first, so the lens never cuts it off.
  return channelTextToClaude ? `Admin setting: messages here may go into a Claude-written postmortem draft. ${base}` : base
}
