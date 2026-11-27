// Copied from apps/work/shared/time.ts (Cue), plus clockSeconds for a Slack message's own time:
// time words and zone arithmetic. Pure.

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(tz: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz ?? ''}|${JSON.stringify(options)}`
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { ...options, ...(tz ? { timeZone: tz } : {}) })
    formatters.set(key, f)
  }
  return f
}

/** A time zone name the runtime accepts, or undefined (the runtime's own zone). */
export function safeZone(tz: string | null | undefined): string | undefined {
  if (!tz) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return tz
  } catch {
    return undefined
  }
}

/** 14:05 */
export function clock(ms: number, tz?: string): string {
  return formatter(tz, { hour: '2-digit', minute: '2-digit', hour12: false }).format(ms)
}

/** 14:05:07 */
export function clockSeconds(ms: number, tz?: string): string {
  return formatter(tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(ms)
}

/** Mon 23 Nov */
export function dayLabel(ms: number, tz?: string): string {
  return formatter(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(ms).replace(',', '')
}

/** 2026-11-23 in the given zone. */
export function isoDate(ms: number, tz?: string): string {
  const parts = formatter(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** "just now", "4 min ago", "2 h ago", "3 d ago". */
export function ago(at: number, now: number): string {
  const diff = Math.max(0, now - at)
  if (diff < MINUTE) return 'just now'
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`
  if (diff < 24 * HOUR) return `${Math.floor(diff / HOUR)} h ago`
  return `${Math.floor(diff / (24 * HOUR))} d ago`
}

/**
 * Time until `at`, never mistakable for a clock time: "4m 32s" in the last ten minutes
 * (ticking), "22 min" within the hour, "1 h 20 min" above, "now" when reached.
 */
export function countdown(at: number, now: number): string {
  const diff = at - now
  if (diff <= 0) return 'now'
  const seconds = Math.ceil(diff / 1000)
  if (seconds < 600) return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** Short minutes for a corner: "4m", "1h 20m". */
export function shortIn(at: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((at - now) / MINUTE))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/** How far the wall clock in `tz` is ahead of UTC at this instant, in ms. */
export function zoneOffset(ms: number, tz?: string): number {
  const parts = formatter(tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(ms)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(ms / 1000) * 1000
}

/** The instant a wall-clock time happens in `tz` ("2026-11-27", 9, 0 -> 08:00 UTC in Amsterdam). Two passes, so DST days come out right. */
export function zonedTime(date: string, hour: number, minute: number, tz?: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const wall = Date.UTC(y, m - 1, d, hour, minute)
  const first = wall - zoneOffset(wall, tz)
  return wall - zoneOffset(first, tz)
}

/** "2026-11-27" + 3 days. Pure date arithmetic, no time zone involved. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** 0 = Sunday ... 6 = Saturday, for a calendar date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** A real calendar date "YYYY-MM-DD" (not 2026-02-30). */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return addDays(value, 0) === value
}

/** "Fri 28 Nov" for a calendar date, whatever the zone. */
export function dateLabel(date: string): string {
  return dayLabel(Date.parse(`${date}T12:00:00Z`), 'UTC')
}

/** Local midnight to midnight for the device that runs this (the glasses WebView). */
export function localDay(now: number): { from: number; to: number } {
  const d = new Date(now)
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
  return { from, to }
}
