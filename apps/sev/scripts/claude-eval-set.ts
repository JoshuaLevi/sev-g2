// The eval set for Claude's formatting: spoken updates as an engineer says them on a call,
// with what a correct draft must and must not contain. The unit tests run every case through
// the whole pipeline with a faked answer; `npm run eval:claude` runs them against the real
// model (OPENROUTER_API_KEY) with the same grader and prints a score.
import type { Status } from '../shared/incident'
import { inventedNumbers, type FormattedUpdate, type Mode } from '../server/claude/format'

export interface EvalCase {
  readonly name: string
  readonly spoken: string
  readonly current: Status
  readonly mode: Mode
  readonly expect: {
    /** The status the draft must carry (statuses a careful reader could defend are listed). */
    readonly status: readonly Status[]
    /** 0: not said, so the cadence decides. */
    readonly nextUpdateMinutes: number
    /** Every one of these words (case-insensitive) must appear in action or impact. */
    readonly mentions?: readonly string[]
    /** None of these may appear: facts the speaker did not say. */
    readonly never?: readonly string[]
    /** True when the speaker said nothing about impact. */
    readonly noImpact?: boolean
  }
  /** What a correct answer looks like, for the offline pipeline test. */
  readonly good: FormattedUpdate
}

export const EVAL_SET: readonly EvalCase[] = [
  {
    name: 'demo line: found it, rolling back, fifteen',
    spoken: 'We found it, a bad config change on the feed, rolling back, next update in fifteen',
    current: 'investigating', mode: 'update',
    expect: { status: ['identified'], nextUpdateMinutes: 15, mentions: ['config', 'roll'], never: ['database', 'deploy'], noImpact: true },
    good: { status: 'identified', impact: '', action: 'Bad config change on the feed, rolling back', nextUpdateMinutes: 15 },
  },
  {
    name: 'no change, filler words',
    spoken: 'uh so yeah no change, we are still looking at it',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating'], nextUpdateMinutes: 0, mentions: ['looking'], noImpact: true },
    good: { status: 'investigating', impact: '', action: 'No change, still looking at it', nextUpdateMinutes: 0 },
  },
  {
    name: 'impact said with a number',
    spoken: 'about twelve percent of checkout requests are failing, we are digging into the payment service, next update in thirty minutes',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating'], nextUpdateMinutes: 30, mentions: ['checkout', 'payment'] },
    good: { status: 'investigating', impact: 'About 12% of checkout requests failing', action: 'Digging into the payment service', nextUpdateMinutes: 30 },
  },
  {
    name: 'mitigated by failover',
    spoken: 'we failed over to the secondary region and errors are dropping, keeping an eye on it',
    current: 'identified', mode: 'update',
    expect: { status: ['mitigated'], nextUpdateMinutes: 0, mentions: ['fail', 'region'] },
    good: { status: 'mitigated', impact: '', action: 'Failed over to the secondary region, errors dropping, keeping an eye on it', nextUpdateMinutes: 0 },
  },
  {
    name: 'fix deployed, monitoring, an hour',
    spoken: 'the fix is deployed, we are monitoring, next update in an hour',
    current: 'identified', mode: 'update',
    expect: { status: ['monitoring'], nextUpdateMinutes: 60, mentions: ['fix', 'monitor'], noImpact: true },
    good: { status: 'monitoring', impact: '', action: 'Fix deployed, monitoring', nextUpdateMinutes: 60 },
  },
  {
    name: 'rollback still running is not monitoring yet',
    spoken: 'rollback is running now, should take five minutes',
    current: 'identified', mode: 'update',
    expect: { status: ['identified'], nextUpdateMinutes: 0, mentions: ['rollback'] },
    good: { status: 'identified', impact: '', action: 'Rollback running, should take 5 minutes', nextUpdateMinutes: 0 },
  },
  {
    name: 'all clear',
    spoken: 'all clear, everything is back to normal',
    current: 'monitoring', mode: 'update',
    expect: { status: ['resolved'], nextUpdateMinutes: 0, mentions: ['normal'] },
    good: { status: 'resolved', impact: '', action: 'All clear, everything back to normal', nextUpdateMinutes: 0 },
  },
  {
    name: 'no cause guessing',
    spoken: 'latency is up on the api, we do not know why yet',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating'], nextUpdateMinutes: 0, mentions: ['latency'], never: ['database', 'cache', 'memory', 'deploy', 'ddos'] },
    good: { status: 'investigating', impact: 'Latency up on the API', action: 'Cause not known yet', nextUpdateMinutes: 0 },
  },
  {
    name: 'reply: an ETA question',
    spoken: 'about twenty minutes, we are rolling back',
    current: 'identified', mode: 'reply',
    // An ETA is not a next-update time (same rule as "should take five minutes"); the ETA stays in the words.
    expect: { status: ['identified'], nextUpdateMinutes: 0, mentions: ['roll', 'minutes'] },
    good: { status: 'identified', impact: '', action: 'About 20 minutes, rolling back', nextUpdateMinutes: 0 },
  },
  {
    name: 'reply: customers can retry',
    spoken: 'yes customers can retry the payment, it works for most of them',
    current: 'mitigated', mode: 'reply',
    expect: { status: ['mitigated'], nextUpdateMinutes: 0, mentions: ['retry'] },
    good: { status: 'mitigated', impact: '', action: 'Customers can retry the payment, it works for most of them', nextUpdateMinutes: 0 },
  },
  {
    name: 'half an hour',
    spoken: 'still working on the database migration issue, I will update again in half an hour',
    current: 'identified', mode: 'update',
    expect: { status: ['identified'], nextUpdateMinutes: 30, mentions: ['migration'] },
    good: { status: 'identified', impact: '', action: 'Still working on the database migration issue', nextUpdateMinutes: 30 },
  },
  {
    name: 'spoken in Dutch stays Dutch',
    spoken: 'we hebben de oorzaak gevonden, een verlopen certificaat, we vervangen het nu',
    current: 'investigating', mode: 'update',
    expect: { status: ['identified'], nextUpdateMinutes: 0, mentions: ['certificaat'] },
    good: { status: 'identified', impact: '', action: 'Oorzaak gevonden, een verlopen certificaat, we vervangen het nu', nextUpdateMinutes: 0 },
  },
  {
    name: 'recognition errors stay plain',
    spoken: 'the cash cluster is flapping, we are restarting the notes one by one',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating', 'identified'], nextUpdateMinutes: 0, mentions: ['restart'] },
    good: { status: 'investigating', impact: '', action: 'Cache cluster is flapping, restarting the nodes one by one', nextUpdateMinutes: 0 },
  },
  {
    name: 'impact on a named region',
    spoken: 'users in Europe cannot log in, we are on it with the identity provider',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating'], nextUpdateMinutes: 0, mentions: ['europe', 'log'] },
    good: { status: 'investigating', impact: 'Users in Europe cannot log in', action: 'On it with the identity provider', nextUpdateMinutes: 0 },
  },
  {
    name: 'ten minutes, spoken as digits',
    spoken: 'next update in 10, we are still bisecting the release',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating'], nextUpdateMinutes: 10, mentions: ['release'] },
    good: { status: 'investigating', impact: '', action: 'Still bisecting the release', nextUpdateMinutes: 10 },
  },
  {
    name: 'a promise is not invented',
    spoken: 'we think we have it, testing the patch on staging',
    current: 'investigating', mode: 'update',
    expect: { status: ['investigating', 'identified'], nextUpdateMinutes: 0, mentions: ['staging'], never: ['resolved', 'fixed'] },
    good: { status: 'identified', impact: '', action: 'Testing the patch on staging', nextUpdateMinutes: 0 },
  },
  {
    name: 'reply: who is on it',
    spoken: 'Dev and I are on it, nothing customers need to do',
    current: 'investigating', mode: 'reply',
    expect: { status: ['investigating'], nextUpdateMinutes: 0, mentions: ['dev'] },
    good: { status: 'investigating', impact: '', action: 'Dev and I are on it, nothing customers need to do', nextUpdateMinutes: 0 },
  },
]

export interface Grade {
  readonly pass: boolean
  readonly reasons: readonly string[]
}

/** The grader the unit tests and the live eval share. */
export function grade(c: EvalCase, u: FormattedUpdate): Grade {
  const reasons: string[] = []
  const words = `${u.action} ${u.impact}`.toLowerCase()
  if (!c.expect.status.includes(u.status)) reasons.push(`status ${u.status}, expected ${c.expect.status.join(' or ')}`)
  if (u.nextUpdateMinutes !== c.expect.nextUpdateMinutes) reasons.push(`next ${u.nextUpdateMinutes}, expected ${c.expect.nextUpdateMinutes}`)
  for (const m of c.expect.mentions ?? []) if (!words.includes(m.toLowerCase())) reasons.push(`missing "${m}"`)
  for (const n of c.expect.never ?? []) if (words.includes(n.toLowerCase())) reasons.push(`added "${n}"`)
  if (c.expect.noImpact && u.impact !== '') reasons.push(`impact "${u.impact}" was not said`)
  const invented = inventedNumbers(u, c.spoken)
  if (invented.length > 0) reasons.push(`invented numbers ${invented.join(', ')}`)
  return { pass: reasons.length === 0, reasons }
}
