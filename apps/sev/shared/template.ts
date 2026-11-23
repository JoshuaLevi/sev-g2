// The team's update template, set on the phone page. Placeholders: {status} {impact} {action}
// {next}. Parts are separated by " · " (or new lines); a part whose placeholders are all empty
// is left out, so "no impact said" never leaves "Impact: ." behind. Pure.
import { STATUS_LABEL, type Status } from './incident'

export const DEFAULT_TEMPLATE = '*{status}* · {impact} · {action} · Next update {next}'
export const TEMPLATE_MAX = 300
export const PLACEHOLDERS = ['status', 'impact', 'action', 'next'] as const
export type Placeholder = (typeof PLACEHOLDERS)[number]

export interface UpdateFields {
  readonly status: Status
  /** Who or what is affected, in the wearer's words; may be empty. */
  readonly impact: string
  /** What is happening or being done next. */
  readonly action: string
  /** "15:00", or empty when there is no next update (Resolved). */
  readonly next: string
}

const SEPARATOR = ' · '

/** Problems with a template the phone page should show; empty when it is usable. */
export function templateProblems(template: string): string[] {
  const out: string[] = []
  if (template.trim() === '') out.push('The template is empty')
  if (template.length > TEMPLATE_MAX) out.push(`Keep it under ${TEMPLATE_MAX} characters`)
  const used = [...template.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]!)
  const unknown = used.filter((p) => !(PLACEHOLDERS as readonly string[]).includes(p))
  if (unknown.length > 0) out.push(`Unknown placeholder: ${[...new Set(unknown)].map((p) => `{${p}}`).join(', ')}`)
  if (!used.includes('action')) out.push('Include {action}: it carries what you said')
  return out
}

/** A usable template, or the default. */
export function usableTemplate(template: string | null | undefined): string {
  return template && templateProblems(template).length === 0 ? template : DEFAULT_TEMPLATE
}

function fill(part: string, fields: UpdateFields): string | null {
  const values: Record<Placeholder, string> = { status: STATUS_LABEL[fields.status], impact: fields.impact.trim(), action: fields.action.trim(), next: fields.next.trim() }
  const names = [...part.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1] as Placeholder)
  if (names.length > 0 && names.every((n) => !values[n])) return null
  return part.replace(/\{([a-z]+)\}/g, (_, n: string) => values[n as Placeholder] ?? '').trim()
}

/** The Slack text of one update. */
export function renderUpdate(template: string, fields: UpdateFields): string {
  return usableTemplate(template)
    .split('\n')
    .map((line) =>
      line
        .split(SEPARATOR)
        .map((part) => fill(part, fields))
        .filter((p): p is string => p !== null && p.replace(/[*_~]/g, '').trim() !== '')
        .join(SEPARATOR),
    )
    .filter((line) => line.trim() !== '')
    .join('\n')
}

/** A thread reply has no template: the words, then the next update time when there is one. */
export function renderReply(fields: Pick<UpdateFields, 'action' | 'impact' | 'next'>): string {
  const action = fields.action.trim().replace(/[.]+$/, '')
  const impact = fields.impact.trim().replace(/[.]+$/, '')
  return [action, impact, fields.next ? `Next update ${fields.next}` : ''].filter(Boolean).join('. ') + '.'
}

/** Slack text as the lens shows it: no mrkdwn stars or underscores. */
export const lensDraft = (text: string): string => text.replace(/[*_~]/g, '')
