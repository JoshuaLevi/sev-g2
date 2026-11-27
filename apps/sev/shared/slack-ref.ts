// Slack's own reference to a message Sev posted, short enough for one lens line, so a viewer
// can find that exact message in Slack. Both parts come only from the ts Slack returned for the
// post (chat.postMessage), nothing is made up: the message's time to the second (the whole
// seconds of the ts), and the last digits of its permalink id. Slack's permalink is
// https://<workspace>.slack.com/archives/<channel>/p<ts without the dot> (a thread reply adds
// ?thread_ts=... after it), so "Copy link" on the message shows the same digits.
// Pure: used by the lens and its tests.
import { clockSeconds } from './time'

/** How many digits of the permalink id the lens shows (the ts's sub-second part). */
export const REF_DIGITS = 6
const TS = /^(\d{6,12})\.(\d{1,8})$/

export interface SlackRef {
  /** "14:31:07": the message's time in Slack, to the second. */
  readonly time: string
  /** "p...123456": the end of the message's permalink id. */
  readonly link: string
}

/** "1764081067.123456" -> "p1764081067123456", the id at the end of the message's permalink; null for anything that is not a Slack ts. */
export function permalinkId(ts: string | null | undefined): string | null {
  const m = typeof ts === 'string' ? TS.exec(ts) : null
  return m ? `p${m[1]}${m[2]}` : null
}

/** The reference for a ts Slack returned; null without one, so the lens never shows an invented reference. */
export function slackRef(ts: string | null | undefined, tz?: string): SlackRef | null {
  const id = permalinkId(ts)
  if (!id) return null
  const seconds = Number(TS.exec(ts!)![1])
  return { time: clockSeconds(seconds * 1000, tz), link: `p...${id.slice(-REF_DIGITS)}` }
}
