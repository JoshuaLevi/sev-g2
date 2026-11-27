// What the server answers the glasses and the phone page. DEMO returns the same shapes.
import type { Cadence, LogEntry, Session, Status } from './incident'
import type { Card, Stakeholder } from './rules'

export type ServiceState = 'off' | 'not-connected' | 'ready' | 'error'

export interface SlackStatus {
  /** off: the server has no Slack app keys; error: the token stopped working. */
  readonly state: ServiceState
  readonly team: string | null
  readonly user: string | null
  readonly scopes: readonly string[]
  readonly problem: string | null
}

export interface GoogleStatus {
  readonly state: ServiceState
  readonly email: string | null
  readonly problem: string | null
}

export interface Settings {
  /** Channels whose name starts with this are incident channels ("inc-"). */
  readonly prefix: string
  readonly stakeholders: readonly Stakeholder[]
  readonly template: string
  readonly cadence: Cadence
  readonly tz: string
  readonly workStart: number
  readonly workEnd: number
  /** Post a one-line notice when you start following a channel (default on). */
  readonly notice: boolean
  /** Workspace admin switch: channel text may go into the postmortem draft (sent to Claude). Default off. */
  readonly channelTextToClaude: boolean
}

export interface StatusView {
  readonly demo: boolean
  readonly slack: SlackStatus
  readonly google: GoogleStatus
  readonly ai: boolean
  readonly settings: Settings
  readonly session: Session | null
}

export interface PairCode {
  readonly code: string
  readonly expiresAt: number
  readonly slackUrl: string | null
  readonly googleUrl: string | null
}

export interface ChannelRow {
  readonly id: string
  readonly name: string
  readonly isPrivate: boolean
  /** When the channel was made, ms. */
  readonly created: number
}

export interface CardView extends Card {
  /** The sender's name (Slack display name), when known. */
  readonly name: string | null
  /** The stakeholder role label, when the sender is on the list. */
  readonly role: string | null
}

export interface NowView {
  readonly demo: boolean
  readonly session: Session | null
  readonly card: CardView | null
  /** How many more cards wait behind this one. */
  readonly more: number
  readonly nextUpdateAt: number | null
  /** The newest Slack event the server got for this channel. */
  readonly lastEventAt: number | null
  readonly template: string
  readonly tz: string
  /** A service problem the lens must say (never fail silently). */
  readonly problem: string | null
  readonly serverNow: number
}

export interface PostRequest {
  readonly cardId: string
  readonly kind: 'reply' | 'update' | 'notice'
  readonly text: string
  readonly threadTs: string | null
  /** An update may move the status (Identified, Mitigated...). */
  readonly status: Status | null
  /** One per confirm card: a second tap never posts twice. */
  readonly idempotencyKey: string
}

export interface PostResult {
  readonly ok: true
  /** The ts Slack returned for the message: the lens shows its time and permalink digits. */
  readonly ts: string
  readonly at: number
  readonly duplicate: boolean
}

export interface Draft {
  readonly text: string
  readonly status: Status
  /** claude: formatted by Claude; spoken: your words as heard (Claude was off, slow or failed). */
  readonly source: 'claude' | 'spoken'
  /** Why Claude was not used, in words for the lens. */
  readonly problem: string | null
}

export interface ResolveRequest {
  readonly createDoc: boolean
  readonly createReview: boolean
  readonly idempotencyKey: string
}

export interface ResolveResult {
  readonly ok: true
  readonly duration: string
  readonly docUrl: string | null
  /** The Doc's title as Drive stored it; null when Drive named none (or there is no Doc). */
  readonly docTitle: string | null
  /** start: the review event's start as Calendar stored it. */
  readonly review: { readonly start: number; readonly link: string | null } | null
  readonly posted: boolean
  /** The ts Slack returned for the Resolved message (its permalink id without the "p"); null when Slack gave none. */
  readonly postedTs: string | null
  /** Parts that failed, in words (the rest still happened). */
  readonly problems: readonly string[]
}

export interface MemberRow {
  readonly userId: string
  readonly name: string
}

export type { Card, LogEntry, Session, Stakeholder, Status }
