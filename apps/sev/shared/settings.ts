// Phone page settings: defaults and validation of what the page sends. Pure.
import { DEFAULT_CADENCE, isCadence } from './incident'
import type { Stakeholder } from './rules'
import { DEFAULT_WORK_END, DEFAULT_WORK_START } from './slots'
import { DEFAULT_TEMPLATE, templateProblems } from './template'
import { safeZone } from './time'
import type { Settings } from './types'

export const DEFAULT_PREFIX = 'inc-'
export const MAX_STAKEHOLDERS = 30

export function defaultSettings(tz = 'Europe/Amsterdam'): Settings {
  return { prefix: DEFAULT_PREFIX, stakeholders: [], template: DEFAULT_TEMPLATE, cadence: DEFAULT_CADENCE, tz, workStart: DEFAULT_WORK_START, workEnd: DEFAULT_WORK_END, notice: true, channelTextToClaude: false }
}

const SLACK_USER = /^[UW][A-Z0-9]{2,20}$/

function cleanStakeholders(raw: unknown): Stakeholder[] | string {
  if (!Array.isArray(raw)) return 'stakeholders must be a list'
  if (raw.length > MAX_STAKEHOLDERS) return `at most ${MAX_STAKEHOLDERS} stakeholders`
  const out: Stakeholder[] = []
  for (const item of raw) {
    const s = (item ?? {}) as Record<string, unknown>
    if (typeof s.userId !== 'string' || !SLACK_USER.test(s.userId)) return 'a stakeholder needs a Slack user id'
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, 60) : ''
    const role = typeof s.role === 'string' ? s.role.trim().slice(0, 20) : ''
    if (!out.some((o) => o.userId === s.userId)) out.push({ userId: s.userId, name: name || s.userId, role: role || 'Stakeholder' })
  }
  return out
}

/** The settings after a change from the phone page, or the first problem in words. */
export function applySettings(current: Settings, change: Record<string, unknown>): { ok: true; settings: Settings } | { ok: false; error: string } {
  let next: Settings = current
  if ('prefix' in change) {
    const prefix = typeof change.prefix === 'string' ? change.prefix.trim().replace(/^#/, '').toLowerCase() : ''
    if (!/^[a-z0-9_-]{0,40}$/.test(prefix)) return { ok: false, error: 'Channel prefix: letters, digits, - and _ only' }
    next = { ...next, prefix }
  }
  if ('stakeholders' in change) {
    const list = cleanStakeholders(change.stakeholders)
    if (typeof list === 'string') return { ok: false, error: list }
    next = { ...next, stakeholders: list }
  }
  if ('template' in change) {
    const template = typeof change.template === 'string' ? change.template.replace(/\r\n/g, '\n') : ''
    const problems = templateProblems(template)
    if (problems.length > 0) return { ok: false, error: problems[0]! }
    next = { ...next, template }
  }
  if ('cadence' in change) {
    if (!isCadence(change.cadence)) return { ok: false, error: 'Cadence is 15, 30 or 60 minutes' }
    next = { ...next, cadence: change.cadence }
  }
  if ('tz' in change) {
    const tz = typeof change.tz === 'string' ? safeZone(change.tz) : undefined
    if (!tz) return { ok: false, error: 'Unknown time zone' }
    next = { ...next, tz }
  }
  if ('workStart' in change || 'workEnd' in change) {
    const start = 'workStart' in change ? change.workStart : next.workStart
    const end = 'workEnd' in change ? change.workEnd : next.workEnd
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 24 || end - start < 1) return { ok: false, error: 'Working hours: whole hours, start before end' }
    next = { ...next, workStart: start, workEnd: end }
  }
  for (const flag of ['notice', 'channelTextToClaude'] as const) {
    if (flag in change) {
      if (typeof change[flag] !== 'boolean') return { ok: false, error: `${flag} is on or off` }
      next = { ...next, [flag]: change[flag] }
    }
  }
  return { ok: true, settings: next }
}
