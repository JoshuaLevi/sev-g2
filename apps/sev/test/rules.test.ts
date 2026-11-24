// The rules that pick the one card: order, answered threads, skips, stakeholders, the timer.
import { describe, expect, it } from 'vitest'
import { afterUpdate, dueWords, elapsed, nextCadence, nextUpdateAt, snoozeUpdate, withStatus, type Session } from '../shared/incident'
import { MESSAGE_TTL_MS, plainText, type StoredMessage } from '../shared/messages'
import { answered, lastOwnTopLevel, LOOKBACK_MS, pickCards, type RuleInput } from '../shared/rules'

const WEARER = 'U0JOSHUA01'
const MAYA = 'U0MAYASUP1'
const DEV = 'U0DEVTEAM1'
const T0 = Date.UTC(2026, 10, 23, 13, 0, 0)
const ts = (ms: number, n = 1) => `${Math.floor(ms / 1000)}.${String(n).padStart(6, '0')}`
const MIN = 60_000

const session = (o: Partial<Session> = {}): Session => ({ id: 's1', teamId: 'T1', channelId: 'C1', channelName: 'inc-price-feed', userId: WEARER, userName: 'Joshua', status: 'investigating', startedAt: T0, cadenceMin: 15, lastUpdateAt: null, updateSnoozedUntil: null, ...o })
const msg = (at: number, user: string, text: string, o: Partial<StoredMessage> = {}): StoredMessage => ({ ts: ts(at), user, text, threadTs: null, parentUser: null, expiresAt: T0 + MESSAGE_TTL_MS, ...o })
const input = (messages: StoredMessage[], o: Partial<RuleInput> = {}): RuleInput => ({ session: session(), messages, stakeholders: [{ userId: MAYA, name: 'Maya', role: 'Support' }], skipped: new Set(), now: T0 + 5 * MIN, ...o })

describe('rules: the one thing that needs you', () => {
  it('nothing needs you in a quiet channel before the update is due', () => {
    expect(pickCards(input([msg(T0 + MIN, DEV, 'looking at the logs')]))).toEqual([])
  })

  it('order: overdue update, mention, reply under your message, stakeholder question', () => {
    const mine = msg(T0 + MIN, WEARER, 'Investigating the feed')
    const messages = [
      msg(T0 + 2 * MIN, MAYA, 'Customers asking, ETA?'),
      msg(T0 + 3 * MIN, DEV, 'saw a spike at 13:58', { threadTs: mine.ts, parentUser: WEARER }),
      msg(T0 + 4 * MIN, DEV, `<@${WEARER}> can you approve the revert?`),
      mine,
    ]
    const cards = pickCards(input(messages, { now: T0 + 17 * MIN }))
    expect(cards.map((c) => c.kind)).toEqual(['update', 'mention', 'thread', 'question'])
    expect(cards[1]).toMatchObject({ id: `msg:${messages[2]!.ts}`, threadTs: messages[2]!.ts, user: DEV })
    // A reply under your message is answered in that thread, not under itself.
    expect(cards[2]!.threadTs).toBe(mine.ts)
  })

  it('a card goes away once you answer in its thread, or mention the asker at top level', () => {
    const q = msg(T0 + MIN, MAYA, 'Customers asking, ETA?')
    expect(pickCards(input([q]))).toHaveLength(1)
    const reply = msg(T0 + 2 * MIN, WEARER, 'Still investigating', { threadTs: q.ts })
    expect(pickCards(input([q, reply]))).toEqual([])
    const top = msg(T0 + 2 * MIN, WEARER, `<@${MAYA}> about 20 min`)
    expect(answered(q, [q, top], WEARER)).toBe(true)
    // An answer from before the question does not count.
    const early = msg(T0, WEARER, 'Looking', { threadTs: q.ts })
    expect(answered(q, [early], WEARER)).toBe(false)
  })

  it('skip removes a card for this session only', () => {
    const q = msg(T0 + MIN, MAYA, 'ETA?')
    expect(pickCards(input([q], { skipped: new Set([`msg:${q.ts}`]) }))).toEqual([])
  })

  it('questions count from stakeholders only, or from anyone while the list is empty', () => {
    const q = msg(T0 + MIN, DEV, 'is the cache involved?')
    expect(pickCards(input([q]))).toEqual([])
    expect(pickCards(input([q], { stakeholders: [] })).map((c) => c.kind)).toEqual(['question'])
    // No question mark, no card.
    expect(pickCards(input([msg(T0 + MIN, MAYA, 'FYI support has a macro ready')]))).toEqual([])
  })

  it('your own messages and old history never make a card', () => {
    const own = msg(T0 + MIN, WEARER, `<@${WEARER}> note to self?`)
    const old = msg(T0 - LOOKBACK_MS - MIN, MAYA, 'yesterday: any ETA?')
    expect(pickCards(input([own, old]))).toEqual([])
    // A question just before you opened Sev still counts.
    expect(pickCards(input([msg(T0 - 5 * MIN, MAYA, 'anyone on this?')])).map((c) => c.kind)).toEqual(['question'])
  })

  it('a message gets only its highest rank', () => {
    const both = msg(T0 + MIN, MAYA, `<@${WEARER}> ETA?`)
    expect(pickCards(input([both])).map((c) => c.kind)).toEqual(['mention'])
  })

  it('the thread parent is found in stored messages when Slack gave no parent_user_id', () => {
    const mine = msg(T0 + MIN, WEARER, 'Rolling back')
    const reply = msg(T0 + 2 * MIN, DEV, 'revert merged', { threadTs: mine.ts })
    expect(pickCards(input([mine, reply])).map((c) => c.kind)).toEqual(['thread'])
  })
})

describe('the update timer', () => {
  it('is due at start + cadence, restarts on your update, also one typed in Slack', () => {
    const s = session()
    expect(nextUpdateAt(s)).toBe(T0 + 15 * MIN)
    expect(pickCards(input([], { now: T0 + 15 * MIN }))[0]?.kind).toBe('update')
    const updated = afterUpdate(s, T0 + 10 * MIN)
    expect(nextUpdateAt(updated)).toBe(T0 + 25 * MIN)
    const typed = msg(T0 + 12 * MIN, WEARER, 'Update: still on it')
    expect(lastOwnTopLevel(s, [typed])).toBe(T0 + 12 * MIN)
    expect(pickCards(input([typed], { now: T0 + 20 * MIN }))).toEqual([])
    // A reply in a thread is not an update.
    expect(lastOwnTopLevel(s, [msg(T0 + 12 * MIN, WEARER, 'ok', { threadTs: ts(T0) })])).toBeNull()
  })

  it('later (snooze) hides the update card for five minutes', () => {
    const s = snoozeUpdate(session(), T0 + 16 * MIN)
    expect(pickCards(input([], { session: s, now: T0 + 18 * MIN }))).toEqual([])
    expect(pickCards(input([], { session: s, now: T0 + 21 * MIN }))[0]?.kind).toBe('update')
    expect(afterUpdate(s, T0 + 22 * MIN).updateSnoozedUntil).toBeNull()
  })

  it('status moves while open; resolved only through the resolve flow', () => {
    expect(withStatus(session(), 'identified').status).toBe('identified')
    expect(withStatus(session(), 'resolved').status).toBe('investigating')
    expect(afterUpdate(session(), T0, 'mitigated').status).toBe('mitigated')
  })

  it('words for the lens: minutes, then seconds in the last minute', () => {
    expect(dueWords(T0 + 4 * MIN + 1, T0)).toBe('in 5m')
    expect(dueWords(T0 + 42_000, T0)).toBe('in 42s')
    expect(dueWords(T0, T0)).toBe('due now')
    expect(dueWords(T0, T0 + 3 * MIN)).toBe('3m late')
    expect(elapsed(T0, T0 + 48 * MIN)).toBe('48m')
    expect(elapsed(T0, T0 + 125 * MIN)).toBe('2h 05m')
    expect([nextCadence(15), nextCadence(30), nextCadence(60)]).toEqual([30, 60, 15])
  })
})

describe('slack text for the lens', () => {
  it('turns mrkdwn into plain words', () => {
    expect(plainText(`<@${WEARER}> see <https://status.example.com|status page> &amp; <#C1|inc-x> *now*`, { [WEARER]: 'Joshua' })).toBe('@Joshua see status page & #inc-x now')
    expect(plainText('<!here> ETA?')).toBe('@here ETA?')
  })
})
