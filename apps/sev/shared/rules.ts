// Which one thing needs the wearer. Fixed rules, no AI, in this order:
//   1. the update is overdue (now is past the last update plus the cadence);
//   2. someone @mentions you;
//   3. someone replies in a thread under one of your messages;
//   4. a question (it has a "?") from someone on your stakeholder list (anyone, while the list is empty).
// A card goes away once you answer in its thread (Sev sees your own message) or tap Skip. Pure.
import { nextUpdateAt, type Session } from './incident'
import { mentionedUsers, threadKey, tsToMs, type StoredMessage } from './messages'
import { MINUTE } from './time'

export type CardKind = 'update' | 'mention' | 'thread' | 'question'

export const RANK: Readonly<Record<CardKind, number>> = { update: 0, mention: 1, thread: 2, question: 3 }

export interface Stakeholder {
  readonly userId: string
  readonly name: string
  /** A label the wearer chose: "Support", "Exec". */
  readonly role: string
}

export interface Card {
  /** "update" or "msg:<ts>": the key a Skip and an idempotent post are tied to. */
  readonly id: string
  readonly kind: CardKind
  /** The message that needs you (null on the update card). */
  readonly ts: string | null
  /** Where a reply goes: the message's thread root, or the message itself. */
  readonly threadTs: string | null
  readonly user: string | null
  readonly text: string | null
  readonly at: number
}

export interface RuleInput {
  readonly session: Session
  readonly messages: readonly StoredMessage[]
  readonly stakeholders: readonly Stakeholder[]
  /** Card ids the wearer skipped in this session. */
  readonly skipped: ReadonlySet<string>
  readonly now: number
}

/** Messages older than this before the session started are history, not work. */
export const LOOKBACK_MS = 30 * MINUTE

/** The newest top-level message by the wearer (an update typed in Slack resets the timer too). */
export function lastOwnTopLevel(session: Session, messages: readonly StoredMessage[]): number | null {
  let latest: number | null = null
  for (const m of messages) {
    if (m.user !== session.userId || m.threadTs !== null) continue
    const at = tsToMs(m.ts)
    if (at >= session.startedAt && (latest === null || at > latest)) latest = at
  }
  return latest
}

/** True when the wearer wrote in this message's thread after it (or, at top level, mentioned its author after it). */
export function answered(message: StoredMessage, messages: readonly StoredMessage[], wearer: string): boolean {
  const root = threadKey(message)
  const at = tsToMs(message.ts)
  return messages.some((m) => {
    if (m.user !== wearer || tsToMs(m.ts) <= at) return false
    if (m.threadTs === root) return true
    return m.threadTs === null && mentionedUsers(m.text).includes(message.user)
  })
}

/** The kind of card a message makes, or null. One message gets its highest rank only. */
export function kindOf(message: StoredMessage, input: RuleInput, byTs: ReadonlyMap<string, StoredMessage>): CardKind | null {
  const wearer = input.session.userId
  if (message.user === wearer) return null
  if (mentionedUsers(message.text).includes(wearer)) return 'mention'
  if (message.threadTs !== null) {
    const parent = message.parentUser ?? byTs.get(message.threadTs)?.user ?? null
    if (parent === wearer) return 'thread'
  }
  const fromStakeholder = input.stakeholders.length === 0 || input.stakeholders.some((s) => s.userId === message.user)
  if (fromStakeholder && message.text.includes('?')) return 'question'
  return null
}

/** True when the update is due now (and not snoozed). */
export function updateDue(input: Pick<RuleInput, 'session' | 'messages' | 'now'>): boolean {
  const { session, now } = input
  if (session.status === 'resolved') return false
  if (session.updateSnoozedUntil !== null && session.updateSnoozedUntil > now) return false
  return now >= nextUpdateAt(session, lastOwnTopLevel(session, input.messages))
}

/** Every card that needs the wearer, most important first; the lens shows the first. */
export function pickCards(input: RuleInput): Card[] {
  const { session, messages, skipped, now } = input
  const cards: Card[] = []
  if (updateDue(input)) cards.push({ id: 'update', kind: 'update', ts: null, threadTs: null, user: null, text: null, at: nextUpdateAt(session, lastOwnTopLevel(session, messages)) })
  const byTs = new Map(messages.map((m) => [m.ts, m]))
  const since = session.startedAt - LOOKBACK_MS
  const found: Card[] = []
  for (const m of messages) {
    const at = tsToMs(m.ts)
    if (at < since || at > now + MINUTE) continue
    const id = `msg:${m.ts}`
    if (skipped.has(id)) continue
    const kind = kindOf(m, input, byTs)
    if (!kind || answered(m, messages, session.userId)) continue
    found.push({ id, kind, ts: m.ts, threadTs: threadKey(m), user: m.user, text: m.text, at })
  }
  found.sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.at - b.at)
  return [...cards, ...found]
}
