// One Slack message as Sev keeps it: only what the rules need, text cut to 500 characters, gone
// after 24 hours or when the incident is resolved. Pure helpers shared by server and DEMO.

export const MAX_TEXT = 500
export const MESSAGE_TTL_MS = 24 * 60 * 60_000

export interface StoredMessage {
  /** Slack's message timestamp ("1732374000.000200"), unique per channel. */
  readonly ts: string
  readonly user: string
  readonly text: string
  /** The thread root this message replies in; null for a top-level message. */
  readonly threadTs: string | null
  /** Who wrote the thread root (Slack's parent_user_id), when Slack said so. */
  readonly parentUser: string | null
  readonly expiresAt: number
}

/** "1732374000.000200" -> 1732374000000 ms. */
export function tsToMs(ts: string): number {
  const n = Number.parseFloat(ts)
  return Number.isFinite(n) ? Math.round(n * 1000) : 0
}

/** The ts a reply to this message goes under: its thread root, or itself. */
export const threadKey = (m: Pick<StoredMessage, 'ts' | 'threadTs'>): string => m.threadTs ?? m.ts

/** Slack's thread_ts is the message's own ts on a thread root: that is still a top-level message. */
export function normaliseThread(ts: string, threadTs: string | null | undefined): string | null {
  return threadTs && threadTs !== ts ? threadTs : null
}

export const clipText = (text: string, max = MAX_TEXT): string => (text.length <= max ? text : `${text.slice(0, max - 3)}...`)

/** Slack mrkdwn to plain words for the lens: <@U1> -> @name, <#C1|inc-x> -> #inc-x, <url|label> -> label, &amp; -> &. */
export function plainText(text: string, names: Readonly<Record<string, string>> = {}): string {
  return text
    .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => `@${names[id] ?? 'someone'}`)
    .replace(/<#[CG][A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<#[CG][A-Z0-9]+>/g, '#channel')
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, '@$1')
    .replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]+))?>/g, (_, label?: string) => label ?? '@group')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The user ids a message mentions (<@U123>). */
export function mentionedUsers(text: string): string[] {
  return [...text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]!)
}

/** Text Sev posts: Slack treats &, < and > as control characters in mrkdwn. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
