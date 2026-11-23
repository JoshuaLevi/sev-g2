// The postmortem draft, written at resolve. Its source is the session log only: the updates and
// replies the wearer posted (with times), the status changes, the start and end. Channel
// messages are added only when a workspace admin switched that on (phone page, off by default).
// The timeline is built here, not by the model; Claude writes a short summary and questions for
// the review, never a root cause. Without Claude the draft still has everything but the summary.
import type { OpenRouter } from '@headsup/server/openrouter'
import { elapsed, STATUS_LABEL, type LogEntry, type Session } from '../../shared/incident'
import { clock, dayLabel } from '../../shared/time'
import { parseJsonObject } from './format'
import { POSTMORTEM_TIMEOUT_MS } from './claude'

export interface ChannelLine {
  readonly at: number
  readonly name: string
  readonly text: string
}

export interface PostmortemInput {
  readonly session: Session
  readonly log: readonly LogEntry[]
  readonly endedAt: number
  readonly tz: string | undefined
  /** Only with the admin switch on; otherwise empty and never sent. */
  readonly channel: readonly ChannelLine[]
}

export interface Summary {
  readonly summary: string
  readonly impact: string
  readonly questions: readonly string[]
}

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const KIND_WORDS: Readonly<Record<LogEntry['kind'], string>> = { start: 'Session started', update: 'Update', reply: 'Reply', status: 'Status', react: 'Reaction', resolve: 'Resolved' }

/** The log as plain lines for the model: "14:31 Update (Investigating): ...". */
export function logLines(input: PostmortemInput): string {
  return input.log.map((e) => `${clock(e.at, input.tz)} ${KIND_WORDS[e.kind]} (${STATUS_LABEL[e.status]}): ${e.text}`).join('\n')
}

export function summaryPrompt(input: PostmortemInput): { system: string; user: string } {
  const system = [
    'You draft the summary of an incident postmortem from the incident commander\'s own posted updates.',
    'Use only the lines given. Never state or guess a root cause; the team writes that in the review.',
    'summary: at most three plain sentences on what happened and when, from the updates.',
    'impact: the impact as the updates state it, or "Not stated in the updates".',
    'questions: up to five short open questions for the review meeting, based on gaps in the timeline.',
    'Answer with JSON only: {"summary": "...", "impact": "...", "questions": ["..."]}.',
  ].join('\n')
  const channel = input.channel.length > 0 ? `\n\nChannel messages (included by the workspace admin's choice):\n${input.channel.map((l) => `${clock(l.at, input.tz)} ${l.name}: ${l.text}`).join('\n')}` : ''
  const user = `Incident channel: #${input.session.channelName}\nOpened: ${clock(input.session.startedAt, input.tz)}, resolved: ${clock(input.endedAt, input.tz)} (${elapsed(input.session.startedAt, input.endedAt)})\n\nLog:\n${logLines(input)}${channel}`
  return { system, user }
}

export function readSummary(raw: Record<string, unknown> | null): Summary | null {
  if (!raw || typeof raw.summary !== 'string' || raw.summary.trim() === '') return null
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
  const questions = Array.isArray(raw.questions) ? raw.questions.map((q) => text(q, 200)).filter(Boolean).slice(0, 5) : []
  return { summary: text(raw.summary, 800), impact: text(raw.impact, 300) || 'Not stated in the updates', questions }
}

export async function writeSummary(ai: OpenRouter | null, model: string, input: PostmortemInput): Promise<Summary | null> {
  if (!ai) return null
  const { system, user } = summaryPrompt(input)
  const result = await ai.chat([{ role: 'system', content: system }, { role: 'user', content: user }], { model, json: true, maxTokens: 3000, temperature: null, timeoutMs: POSTMORTEM_TIMEOUT_MS, extra: { reasoning: { effort: 'low' } } })
  return result.ok ? readSummary(parseJsonObject(result.text)) : null
}

/** The Google Doc, as HTML (Drive converts it). Every value is escaped. */
export function postmortemHtml(input: PostmortemInput, summary: Summary | null): string {
  const { session, tz } = input
  const e = escapeHtml
  const rows = input.log.map((l) => `<tr><td>${e(clock(l.at, tz))}</td><td>${e(KIND_WORDS[l.kind])}</td><td>${e(STATUS_LABEL[l.status])}</td><td>${e(l.text)}</td></tr>`).join('')
  const updates = input.log.filter((l) => l.kind === 'update').length
  const replies = input.log.filter((l) => l.kind === 'reply').length
  const source = input.channel.length > 0 ? 'the incident commander\'s posted updates and the channel messages of the session (a workspace admin switched that on)' : 'the incident commander\'s own posted updates only; channel messages were not used'
  return `<html><head><meta charset="utf-8"><title>${e(`Postmortem draft: #${session.channelName}`)}</title></head><body>
<h1>${e(`Postmortem draft: #${session.channelName}`)}</h1>
<p><b>Opened</b> ${e(`${dayLabel(session.startedAt, tz)} ${clock(session.startedAt, tz)}`)} · <b>Resolved</b> ${e(clock(input.endedAt, tz))} · <b>Duration</b> ${e(elapsed(session.startedAt, input.endedAt))} · <b>Incident commander</b> ${e(session.userName)}</p>
<p><b>Updates posted</b> ${updates} · <b>Questions answered</b> ${replies}</p>
<h2>Summary</h2>
<p>${summary ? e(summary.summary) : 'To be written (Claude was not available when this draft was made).'}</p>
<h2>Impact</h2>
<p>${summary ? e(summary.impact) : 'To be written.'}</p>
<h2>Root cause</h2>
<p>To be written by the team in the review. Sev never guesses a cause.</p>
<h2>Timeline</h2>
<table border="1" cellpadding="4"><tr><th>Time</th><th>What</th><th>Status</th><th>Words</th></tr>${rows}</table>
<h2>Questions for the review</h2>
${summary && summary.questions.length > 0 ? `<ul>${summary.questions.map((q) => `<li>${e(q)}</li>`).join('')}</ul>` : '<p>None suggested.</p>'}
<h2>Follow-ups</h2>
<p>To be agreed in the review.</p>
<hr><p><i>Draft made by Sev from ${e(source)}. The summary and questions were written by Claude via OpenRouter; check them before you share this document.</i></p>
</body></html>`
}
