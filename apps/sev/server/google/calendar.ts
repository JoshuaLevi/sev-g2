// Google Calendar for the postmortem review: busy times through freeBusy (calendar.freebusy:
// "View your availability", it never sees event titles), then one event on the wearer's own
// primary calendar (calendar.events.owned), with no attendees and sendUpdates=none, so nobody
// gets an invitation. The event body follows Cue's createBlock (apps/work/server/google/calendar.ts).
// https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query
// https://developers.google.com/workspace/calendar/api/v3/reference/events/insert
import type { Span } from '../../shared/slots'
import type { Fetch } from '../fetch'
import { googleJson } from './api'

export const FREEBUSY_URL = 'https://www.googleapis.com/calendar/v3/freeBusy'
export const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

interface FreeBusyAnswer {
  calendars?: Record<string, { busy?: Array<{ start?: string; end?: string }>; errors?: Array<{ reason?: string }> }>
}

/** Busy spans on the primary calendar between two instants. */
export async function busyTimes(fetcher: Fetch, token: string, from: number, to: number, tz: string | undefined): Promise<Span[]> {
  const body = { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), ...(tz ? { timeZone: tz } : {}), items: [{ id: 'primary' }] }
  const answer = await googleJson<FreeBusyAnswer>(fetcher, 'Calendar', token, FREEBUSY_URL, { method: 'POST', body })
  const primary = answer.calendars?.primary
  return (primary?.busy ?? [])
    .map((b) => ({ start: Date.parse(b.start ?? ''), end: Date.parse(b.end ?? '') }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
}

export interface ReviewEvent {
  readonly summary: string
  readonly description: string
  readonly start: number
  readonly end: number
  readonly tz: string | undefined
}

/** The events.insert body: a busy slot, no attendees. */
export function eventBody(event: ReviewEvent): Record<string, unknown> {
  const when = (ms: number) => ({ dateTime: new Date(ms).toISOString(), ...(event.tz ? { timeZone: event.tz } : {}) })
  return { summary: event.summary.slice(0, 200), description: event.description.slice(0, 2000), start: when(event.start), end: when(event.end), transparency: 'opaque', reminders: { useDefault: true }, extendedProperties: { private: { madeBy: 'sev' } } }
}

/** The event as Calendar answered: its id, link and the start it stored (null when the answer has none). */
export async function createEvent(fetcher: Fetch, token: string, event: ReviewEvent): Promise<{ id: string; link: string | null; start: number | null }> {
  const answer = await googleJson<{ id?: string; htmlLink?: string; start?: { dateTime?: string } }>(fetcher, 'Calendar', token, `${EVENTS_URL}?sendUpdates=none`, { method: 'POST', body: eventBody(event) })
  const start = Date.parse(answer.start?.dateTime ?? '')
  return { id: answer.id ?? '', link: answer.htmlLink ?? null, start: Number.isFinite(start) ? start : null }
}
