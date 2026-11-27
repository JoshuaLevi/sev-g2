// Every Sev lens page as a ScreenSpec. Pure: the controller decides which page, these decide
// what is on it. Brightness carries the hierarchy: 4 the one thing, 3 detail, 2 context, 1 hints.
// Pages that change in place (the card's option, the countdown, the confirm choice) keep their
// containers, so the renderer upgrades text instead of rebuilding.
import { ringKey } from '@headsup/core/art/ring'
import { initialsKey } from '@headsup/core/glasses/photo'
import { image, ROWS } from '@headsup/core/screens/layout'
import type { ContainerSpec, ListSpec, MenuItemSpec, ScreenSpec } from '@headsup/core/screens/spec'
import { APP_NAME } from '../../shared/brand'
import { dueWords, elapsed, STATUS_LABEL, type Session } from '../../shared/incident'
import { ago, clock, dayLabel, MINUTE } from '../../shared/time'
import { slackRef } from '../../shared/slack-ref'
import { lensDraft } from '../../shared/template'
import type { ChannelRow, ResolveResult } from '../../shared/types'
import { alignRight, box, charsFor, choiceRow, demoLabel, dots, fitBytes, fitLines, lensText, page, rows } from './kit'

export const R = [ROWS.r0, ROWS.r1, ROWS.r2, ROWS.r3, ROWS.r4, ROWS.r5, ROWS.footer] as const
const W = 576
const LINE = 40
/** The sender tile sits at the right of rows 1-3; text beside it stays narrower. */
export const TILE = { x: 480, y: R[1], size: 96 } as const
const BESIDE = TILE.x - 4

export const MENU = { update: 1, speak: 2, cadence: 3, skip: 4, react: 5, resolve: 6, switch: 7, end: 8 } as const
/** One menu on every session page, so moving between them never changes the menu. */
export const SESSION_MENU: readonly MenuItemSpec[] = [
  { id: MENU.update, label: 'Post update / status' },
  { id: MENU.speak, label: 'Speak update' },
  { id: MENU.cadence, label: 'Cadence 15 / 30 / 60' },
  { id: MENU.skip, label: 'Skip this card' },
  { id: MENU.react, label: 'React :eyes:' },
  { id: MENU.resolve, label: 'Resolve incident' },
  { id: MENU.switch, label: 'Switch channel' },
  { id: MENU.end, label: 'End without doc' },
]

const line = (id: number, name: string, row: number, text: string, brightness: 0 | 1 | 2 | 3 | 4, width = W, x = 0) => box(id, name, x, row, width, LINE, fitLines(lensText(text), width, 1), brightness)
/** A row whose spacing matters (the choice row): our own words only, so no lensText pass. */
const raw = (id: number, name: string, row: number, text: string, brightness: 0 | 1 | 2 | 3 | 4) => box(id, name, 0, row, W, LINE, text, brightness)
/** Channel names in headers stay short, so the time and the timer always fit. */
const chan = (name: string) => (name.length <= 24 ? name : `${name.slice(0, 21)}...`)
const lines = (id: number, name: string, y: number, n: number, text: string, brightness: 0 | 1 | 2 | 3 | 4, width = W, x = 0) => box(id, name, x, y, width, rows(n), fitLines(lensText(text), width, n), brightness)

/** S1: first launch and every state where Sev cannot follow an incident yet. Never a black screen. */
export function setupPage(title: string, one: string, two: string, demo: boolean): ScreenSpec {
  return page('setup', [
    line(1, 'title', R[0], demoLabel(title, demo), 4),
    lines(2, 'one', R[1], 2, one, 3),
    line(3, 'two', R[3], two, 2),
    lines(4, 'about', R[4], 2, 'One incident, the one thing that needs you, every post confirmed first. Never a pager.', 2),
    line(5, 'hint', R[6], 'tap = check again', 1),
  ])
}

/** "#inc-price-feed · opened 3m ago", trimmed to the list's 63 bytes. */
export function channelRowText(c: ChannelRow, now: number): string {
  const when = c.created > 0 ? `opened ${ago(c.created, now).replace(' min', 'm').replace(' h', 'h').replace(' d', 'd')}` : ''
  return fitBytes(lensText([`#${c.name}`, c.isPrivate ? 'private' : '', when].filter(Boolean).join(' · ')), 63)
}

/** S2: pick the incident to follow (a native list: the ring or a swipe moves, a tap follows). */
export function pickPage(channels: readonly ChannelRow[], now: number, demo: boolean): ScreenSpec {
  const list: ListSpec = { kind: 'list', id: 2, name: 'channels', x: 0, y: R[1], width: W, height: 288 - R[1], items: channels.slice(0, 20).map((c) => channelRowText(c, now)), capture: true, padding: 6 }
  return { name: 'pick', containers: [line(1, 'head', R[0], demoLabel('Follow which incident?', demo), 3), list], menu: [] }
}

export function noChannelsPage(prefix: string, problem: string | null, demo: boolean): ScreenSpec {
  return page('nochannels', [
    line(1, 'title', R[0], demoLabel(APP_NAME, demo), 2),
    line(2, 'one', R[1], problem ?? `No channel of yours starts with "${prefix}"`, 4),
    lines(3, 'two', R[2], 2, problem ? 'Check the phone page, then tap to try again.' : `Join or create #${prefix}... in Slack, or change the prefix on the phone page.`, 3),
    line(4, 'hint', R[6], 'tap = check again', 1),
  ])
}

/** The confirm before the one-line channel notice (on by default; the phone page switches it). */
export const NOTICE_CHOICES = ['Post notice', 'No notice', 'Cancel'] as const
/** With channel text going to Claude the notice is not optional. */
export const NOTICE_REQUIRED = ['Post notice', 'Cancel'] as const

export function noticePage(channel: string, userName: string, notice: string, choice: number, busy: boolean, demo: boolean, choices: readonly string[] = NOTICE_CHOICES): ScreenSpec {
  return page('notice', [
    line(1, 'dest', R[0], `${demo ? 'DEMO ' : ''}-> #${channel} · as ${userName}`, 3),
    lines(2, 'body', R[1], 5, notice, 3),
    raw(3, 'choice', R[5], busy ? 'Following...' : choiceRow(choices, choice), 4),
    line(4, 'hint', R[6], busy ? ' ' : 'swipe = choose · tap = confirm', 1),
  ])
}

export interface Header {
  readonly session: Session
  readonly due: number | null
  readonly now: number
}

/** "#inc-price-feed · 23m · update in 4m" */
export function headerText(h: Header, demo: boolean): string {
  const due = h.due === null ? '' : ` · update ${dueWords(h.due, h.now)}`
  return demoLabel(`#${chan(h.session.channelName)} · ${elapsed(h.session.startedAt, h.now)}${due}`, demo)
}

/**
 * The update cadence as a ring: the lit arc empties over the cadence, the whole minutes left in
 * the middle; a mid disc with 0 in the first minute the update is due, then a lit LATE disc.
 * The key changes only with the minute and the state, so the lens gets at most one image a minute.
 */
export function cadenceRingKey(h: Header, size: number): string {
  if (h.due === null) return ringKey({ size, fraction: 0, label: '', state: 'counting' })
  const left = h.due - h.now
  if (left > 0) {
    const minutes = Math.ceil(left / MINUTE)
    return ringKey({ size, fraction: Math.min(1, minutes / h.session.cadenceMin), label: String(minutes), state: 'counting' })
  }
  if (left > -MINUTE) return ringKey({ size, fraction: 0, label: '0', state: 'due' })
  return ringKey({ size, fraction: 0, label: '', state: 'late' })
}

/** The calm page's ring: 128 px at (440,41); rows 1-3 stop at 432 px and row 4 stays empty beside it. */
export const CALM_RING = { x: 440, y: R[1], size: 128 } as const
const BESIDE_RING = 432

/** S3 full: nothing needs you. */
export function calmPage(h: Header, tz: string | undefined, fresh: string, demo: boolean): ScreenSpec {
  const next = h.due === null ? 'No update due' : `Next update ${clock(h.due, tz)} (${dueWords(h.due, h.now)})`
  return page(
    'calm',
    [
      line(1, 'head', R[0], demoLabel(`#${chan(h.session.channelName)} · ${STATUS_LABEL[h.session.status]} · ${elapsed(h.session.startedAt, h.now)}`, demo), 3),
      image(2, 'ring', CALM_RING.x, CALM_RING.y, CALM_RING.size, CALM_RING.size, cadenceRingKey(h, CALM_RING.size)),
      line(3, 'next', R[1], next, 3, BESIDE_RING),
      line(4, 'state', R[2], 'Nothing needs you', 4, BESIDE_RING),
      line(5, 'fresh', R[3], fresh, 2, BESIDE_RING),
      line(6, 'hint', R[6], 'Tap: post update · Menu: more', 1),
    ],
    SESSION_MENU,
  )
}

/** S3 quiet: after 15 s without input, a 56 px ring in the top right corner and the incident's age beside it. */
export const QUIET_RING = { x: 520, y: 0, size: 56 } as const
export const CORNER = { x: 290, width: 222 } as const

export function quietPage(h: Header, demo: boolean): ScreenSpec {
  const value = `INC ${elapsed(h.session.startedAt, h.now)}`
  const containers: ContainerSpec[] = [
    box(1, 'corner', CORNER.x, R[0], CORNER.width, LINE, alignRight(value, CORNER.width), 2),
    image(2, 'ring', QUIET_RING.x, QUIET_RING.y, QUIET_RING.size, QUIET_RING.size, cadenceRingKey(h, QUIET_RING.size)),
  ]
  if (demo) containers.push(box(3, 'demo', 0, R[6], 120, LINE, 'DEMO', 1))
  return page('quiet', containers, SESSION_MENU)
}

export interface CardText {
  readonly id: string
  /** "Maya (Support)" */
  readonly who: string
  /** "asks" / "mentions you" / "replied to you" */
  readonly why: string
  readonly message: string
  /** The option shown, without the marker. */
  readonly option: string
  readonly index: number
  readonly count: number
  readonly more: number
  /** Freshness or a service problem; empty when all is well. */
  readonly fresh: string
  /** What else waits, after the count: " · update due". */
  readonly also?: string
}

/** S4: the one message that needs you, with the default reply under it. */
export function cardPage(h: Header, c: CardText, demo: boolean): ScreenSpec {
  const waiting = c.more > 0 ? ` · +${c.more} waiting` : ''
  return page(
    `card-${c.id}`,
    [
      line(1, 'head', R[0], headerText(h, demo), 2),
      image(2, 'tile', TILE.x, TILE.y, TILE.size, TILE.size, initialsKey(c.who.replace(/\(.*\)/, '').trim() || '?')),
      line(3, 'who', R[1], `${c.who} ${c.why}`, 3, BESIDE),
      lines(4, 'msg', R[2], 2, c.message, 4, BESIDE),
      line(5, 'opt', R[4], `▶ ${c.option}`, 3),
      line(6, 'dots', R[5], c.fresh || `${dots(c.count, c.index)} ${c.index + 1} of ${c.count}${waiting}${c.also ?? ''}`, 2),
      line(7, 'hint', R[6], 'Swipe: other replies · Tap: choose', 1),
    ],
    SESSION_MENU,
  )
}

export interface UpdateText {
  /** "Update due · last one 15m ago" or "Post an update · due in 4m". */
  readonly title: string
  readonly option: string
  readonly index: number
  readonly count: number
  readonly fresh: string
}

/** S6: the update is due (or you tapped the calm page). */
export function updatePage(h: Header, u: UpdateText, demo: boolean): ScreenSpec {
  return page(
    'update',
    [
      line(1, 'head', R[0], demoLabel(`#${chan(h.session.channelName)} · ${STATUS_LABEL[h.session.status]} · ${elapsed(h.session.startedAt, h.now)}`, demo), 2),
      line(2, 'title', R[1], u.title, 4),
      lines(3, 'body', R[2], 2, `▶ ${u.option}`, 3),
      line(4, 'dots', R[4], u.fresh || `${dots(u.count, u.index)} ${u.index + 1} of ${u.count}`, 2),
      line(5, 'hint', R[6], 'Swipe: more options · Tap: choose', 1),
    ],
    SESSION_MENU,
  )
}

/** Lines of the confirm body: every word to post is kept, never "...". */
export const CONFIRM_LINES = 4

/**
 * The words to post as lens lines, every word kept: wrapped at the line width, a word longer
 * than a line split over lines. The same lens-safe text the card shows (no mrkdwn stars,
 * glyphs the font drops mapped or left out).
 */
export function confirmLines(text: string): string[] {
  const max = charsFor(W)
  const out: string[] = []
  let current = ''
  for (const word of lensText(lensDraft(text)).split(/\s+/).filter(Boolean)) {
    const pieces = word.match(new RegExp(`.{1,${max}}`, 'gu')) ?? [word]
    for (const piece of pieces) {
      const candidate = current === '' ? piece : `${current} ${piece}`
      if (candidate.length <= max) current = candidate
      else {
        out.push(current)
        current = piece
      }
    }
  }
  return current === '' ? out : [...out, current]
}

/** The body in parts of CONFIRM_LINES lines; a short text is one part. */
export function confirmParts(text: string): string[][] {
  const all = confirmLines(text)
  const parts: string[][] = []
  for (let i = 0; i < all.length; i += CONFIRM_LINES) parts.push(all.slice(i, i + CONFIRM_LINES))
  return parts.length > 0 ? parts : [[' ']]
}

export interface ConfirmText {
  readonly kind: string
  /** "-> #inc-price-feed · thread Maya · as Joshua" */
  readonly dest: string
  /** This part's lines (confirmParts), shown as they are. */
  readonly lines: readonly string[]
  readonly part: number
  readonly parts: number
  /** Claude draft / Your words as heard / Tap default / Not posted: ... / No answer ... */
  readonly note: string
  /** The last try failed or got no answer: a tap tries again with the same key. */
  readonly retry: boolean
  readonly choice: number
  readonly busy: boolean
}

/** S5: before every post, the destination and every word; Post only on the last part. */
export function confirmPage(c: ConfirmText, demo: boolean): ScreenSpec {
  const last = c.part >= c.parts - 1
  const choice = c.busy ? 'Posting...' : last ? choiceRow(['Post', 'Cancel'], c.choice) : `Part ${c.part + 1}/${c.parts} · swipe: rest`
  const hint = c.busy ? ' ' : !last ? 'swipe or tap = the rest of the words' : c.retry ? 'tap = retry (never twice) · swipe = choose' : 'swipe = choose · tap = confirm'
  return page(`confirm-${c.kind}`, [
    line(1, 'dest', R[0], `${demo ? 'DEMO ' : ''}${c.dest}`, 3),
    box(2, 'body', 0, R[1], W, rows(CONFIRM_LINES), c.lines.join('\n') || ' ', 4),
    line(3, 'note', R[4], c.note || ' ', 2),
    raw(4, 'choice', R[5], choice, 4),
    line(5, 'hint', R[6], hint, 1),
  ])
}

/** S7: listening, with the seconds left. */
export function listenPage(dest: string, secondsLeft: number, demo: boolean, held = false): ScreenSpec {
  return page('listen', [
    line(1, 'dest', R[0], `${demo ? 'DEMO ' : ''}${dest}`, 2),
    line(2, 'title', R[2], held ? `Listening... let go when done (${secondsLeft} s)` : `Listening... tap to stop (${secondsLeft} s)`, 4),
    line(3, 'try', R[3], 'Say it once, as you would on the call', 2),
    line(4, 'try2', R[4], '"found it, rolling back, next in fifteen"', 2),
    line(5, 'hint', R[6], held ? 'release = done' : 'tap = done', 1),
  ])
}

/** S7, after the words came back: what was heard, while Claude formats it. */
export function heardPage(heard: string, demo: boolean): ScreenSpec {
  return page('heard', [
    line(1, 'title', R[0], demoLabel('Formatting with Claude...', demo), 2),
    lines(2, 'body', R[1], 3, `Heard: ${heard}`, 3),
    line(3, 'hint', R[6], ' ', 1),
  ])
}

export interface ResolveText {
  readonly channel: string
  readonly duration: string
  readonly userName: string
  readonly google: boolean
  readonly choice: number
  readonly busy: boolean
}

export const RESOLVE_CHOICES = ['Create both', 'Only resolve', 'Cancel'] as const

/** S8: resolve, with what each part does and where it goes. */
export function resolvePage(r: ResolveText, demo: boolean): ScreenSpec {
  return page('resolve', [
    line(1, 'title', R[0], demoLabel(`Resolve #${r.channel}? ${r.duration}`, demo), 4),
    line(2, 'doc', R[1], r.google ? 'Postmortem draft -> your Google Drive' : 'Google not connected: no doc', 3),
    line(3, 'rev', R[2], r.google ? 'Review: first free 30 min -> your Calendar' : 'Connect Google on the phone page', 3),
    line(4, 'post', R[3], `-> #${r.channel} · as ${r.userName}: Resolved`, 2),
    raw(5, 'choice', R[5], r.busy ? 'Resolving... doc, calendar, Slack' : choiceRow(r.google ? RESOLVE_CHOICES : ['Only resolve', 'Cancel'], r.choice), 4),
    line(6, 'hint', R[6], r.busy ? ' ' : 'swipe = choose · tap = confirm', 1),
  ])
}

/** DEMO never reaches Slack: the line that would carry Slack's reference says so instead. */
export const DEMO_NO_SLACK = 'DEMO · nothing sent to Slack'

/** "Posted in Slack 15:19:42 · link p...654321": the Resolved message as Slack numbered it. */
export function resolvedSlackLine(result: ResolveResult, tz: string | undefined, demo: boolean): string {
  if (!result.posted) return 'Not posted in Slack'
  const ref = slackRef(result.postedTs, tz)
  if (ref) return `Posted in Slack ${ref.time} · link ${ref.link}`
  return demo ? DEMO_NO_SLACK : 'Resolved message posted in Slack'
}

/**
 * S9: what was made, each by the reference its service gave: the Doc's title as Drive stored
 * it, the review slot Calendar stored, the Resolved message's Slack time and link digits. Then
 * that the incident's data is gone.
 */
export function resolvedPage(result: ResolveResult, tz: string | undefined, demo: boolean): ScreenSpec {
  const doc = result.docTitle ?? (result.docUrl ? 'Postmortem draft in your Drive' : ' ')
  return page('resolved', [
    line(1, 'title', R[0], demoLabel(`Resolved · ${result.duration}`, demo), 4),
    line(2, 'doc', R[1], doc, 3),
    line(3, 'rev', R[2], result.review ? `Review ${dayLabel(result.review.start, tz)} ${clock(result.review.start, tz)} on your calendar` : ' ', 3),
    line(4, 'posted', R[3], resolvedSlackLine(result, tz, demo), 3),
    lines(5, 'prob', R[4], 2, result.problems.length > 0 ? `Not done: ${result.problems.join('; ')}` : ' ', 2),
    line(6, 'hint', R[6], 'Data deleted · tap = next incident', 1),
  ])
}

export const FRAME_X = 216
export const FRAME_Y = 4

/** "14:31:07 · as Joshua" and "Slack link p...123456" under Posted: the post as Slack numbered it. */
export function postedLines(ts: string, userName: string, tz: string | undefined, fallbackAt: number, demo: boolean): { detail: string; ref: string } {
  const ref = slackRef(ts, tz)
  return { detail: `${ref?.time ?? clock(fallbackAt, tz)} · as ${userName}`, ref: demo ? DEMO_NO_SLACK : ref ? `Slack link ${ref.link}` : ' ' }
}

/** "Posted", "14:31:07 · as Joshua", "Slack link p...123456": the celebration ring with the words under it. */
export function donePage(word: string, detail: string, frameKey: string, ref = ' '): ScreenSpec {
  const centred = (s: string, perChar: number) => Math.max(0, Math.round(288 - (s.length * perChar) / 2) - 6)
  const text = fitLines(lensText(detail), W, 1)
  const refText = fitLines(lensText(ref), W, 1)
  const wordX = centred(word, 14)
  const lineX = centred(text, 12)
  const refX = centred(refText, 12)
  return page('done', [
    image(1, 'frame', FRAME_X, FRAME_Y, 144, 144, frameKey),
    box(2, 'word', wordX, R[4] - 8, W - wordX, LINE, word, 4),
    box(3, 'detail', lineX, R[5], W - lineX, LINE, text, 2),
    box(4, 'ref', refX, R[6], W - refX, LINE, refText, 2),
  ])
}

export function messagePage(message: string, sub: string, hint: string, demo: boolean): ScreenSpec {
  return page('message', [line(1, 'title', R[0], demoLabel(APP_NAME, demo), 2), lines(2, 'msg', R[1], 2, message, 4), lines(3, 'sub', R[3], 2, sub, 2), line(4, 'hint', R[6], hint, 1)])
}

/** Characters that fit beside the tile, for tests. */
export const BESIDE_CHARS = charsFor(BESIDE)
