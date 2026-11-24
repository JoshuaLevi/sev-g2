// The smart defaults and the team template: what one tap posts, without AI.
import { describe, expect, it } from 'vitest'
import { followNotice, replyOptions, updateOptions } from '../shared/defaults'
import type { Session } from '../shared/incident'
import type { Card } from '../shared/rules'
import { applySettings, defaultSettings } from '../shared/settings'
import { DEFAULT_TEMPLATE, lensDraft, renderReply, renderUpdate, templateProblems, usableTemplate } from '../shared/template'

const T0 = Date.UTC(2026, 10, 23, 13, 30, 0) // 14:30 in Amsterdam
const TZ = 'Europe/Amsterdam'
const session = (o: Partial<Session> = {}): Session => ({ id: 's1', teamId: 'T1', channelId: 'C1', channelName: 'inc-price-feed', userId: 'U1', userName: 'Joshua', status: 'investigating', startedAt: T0 - 23 * 60_000, cadenceMin: 15, lastUpdateAt: null, updateSnoozedUntil: null, ...o })
const card: Card = { id: 'msg:1.1', kind: 'question', ts: '1.1', threadTs: '1.1', user: 'U2', text: 'ETA?', at: T0 }

describe('smart defaults', () => {
  it('reply options follow the status and the cadence', () => {
    const options = replyOptions(card, session(), T0, TZ)
    expect(options.map((o) => o.kind)).toEqual(['text', 'text', 'speak', 'skip'])
    expect(options[0]).toMatchObject({ text: 'Still investigating. Next update 14:45.' })
    expect(options[1]).toMatchObject({ text: 'On it, back in 10 min.' })
    expect(replyOptions(card, session({ status: 'identified', cadenceMin: 30 }), T0, TZ)[0]).toMatchObject({ text: 'Cause found, working on the fix. Next update 15:00.' })
  })

  it('update options: no change first, then speak, later statuses, resolve, later', () => {
    const options = updateOptions(session(), DEFAULT_TEMPLATE, T0, TZ)
    expect(options.map((o) => o.kind)).toEqual(['post', 'speak', 'post', 'post', 'post', 'resolve', 'snooze'])
    expect(options[0]).toMatchObject({ status: 'investigating', text: '*Investigating* · No change, still investigating · Next update 14:45' })
    expect(options.filter((o) => o.kind === 'post').map((o) => (o as { status: string }).status)).toEqual(['investigating', 'identified', 'mitigated', 'monitoring'])
    // From Mitigated only Monitoring is left before resolve.
    expect(updateOptions(session({ status: 'mitigated' }), DEFAULT_TEMPLATE, T0, TZ).filter((o) => o.kind === 'post')).toHaveLength(2)
  })

  it('the channel notice says what Sev does and that every reply is confirmed', () => {
    expect(followNotice('Joshua')).toBe('Joshua follows this channel on Sev (smart glasses): mentions, replies to Joshua and questions show on the lens; replies are confirmed first.')
    expect(followNotice('Joshua', true)).toMatch(/^Admin setting: messages here may go into a Claude-written postmortem draft\. Joshua follows/)
  })
})

describe('team template', () => {
  it('fills the placeholders and drops parts with nothing in them', () => {
    const fields = { status: 'identified', impact: '', action: 'Bad config on the price feed, rolling back', next: '15:00' } as const
    expect(renderUpdate(DEFAULT_TEMPLATE, fields)).toBe('*Identified* · Bad config on the price feed, rolling back · Next update 15:00')
    expect(renderUpdate(DEFAULT_TEMPLATE, { ...fields, impact: 'Prices stale for some users' })).toBe('*Identified* · Prices stale for some users · Bad config on the price feed, rolling back · Next update 15:00')
    expect(renderUpdate('[{status}] Impact: {impact}\nNext: {action}\nNext update: {next}', { ...fields, next: '' })).toBe('[Identified] Impact:\nNext: Bad config on the price feed, rolling back')
    expect(lensDraft('*Identified* · x')).toBe('Identified · x')
  })

  it('a thread reply is the words plus the next update time', () => {
    expect(renderReply({ action: 'About 20 minutes, we are rolling back.', impact: '', next: '15:00' })).toBe('About 20 minutes, we are rolling back. Next update 15:00.')
  })

  it('refuses a template that would lose your words, and falls back to the default', () => {
    expect(templateProblems('{status} only')).toEqual(['Include {action}: it carries what you said'])
    expect(templateProblems('{status} {action} {eta}')[0]).toContain('{eta}')
    expect(templateProblems('x'.repeat(301) + '{action}')[0]).toContain('300')
    expect(usableTemplate('{status} only')).toBe(DEFAULT_TEMPLATE)
  })
})

describe('settings from the phone page', () => {
  it('accepts valid changes and names the first problem', () => {
    const base = defaultSettings()
    expect(applySettings(base, { prefix: '#INC-', cadence: 30, notice: false })).toMatchObject({ ok: true, settings: { prefix: 'inc-', cadence: 30, notice: false } })
    expect(applySettings(base, { cadence: 20 })).toEqual({ ok: false, error: 'Cadence is 15, 30 or 60 minutes' })
    expect(applySettings(base, { stakeholders: [{ userId: 'U0MAYASUP1', name: 'Maya', role: 'Support' }, { userId: 'U0MAYASUP1', name: 'dup' }] })).toMatchObject({ ok: true, settings: { stakeholders: [{ userId: 'U0MAYASUP1', role: 'Support' }] } })
    expect(applySettings(base, { stakeholders: [{ userId: 'not-an-id' }] })).toMatchObject({ ok: false })
    expect(applySettings(base, { tz: 'Mars/Olympus' })).toEqual({ ok: false, error: 'Unknown time zone' })
    expect(applySettings(base, { workStart: 17, workEnd: 9 })).toMatchObject({ ok: false })
    expect(applySettings(base, { channelTextToClaude: 'yes' })).toMatchObject({ ok: false })
  })
})
