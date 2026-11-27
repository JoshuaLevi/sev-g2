// The lens's reference to a Slack message comes only from the ts Slack returned: the time to the
// second, and digits a viewer finds again at the end of the message's permalink id.
import { describe, expect, it } from 'vitest'
import { permalinkId, REF_DIGITS, slackRef } from '../shared/slack-ref'

/** 23 Nov, 13:31:07 UTC = 14:31:07 in Amsterdam, with a sub-second part as Slack sends it. */
const TS = '1795440667.004211'

describe('the Slack reference on the lens', () => {
  it('is the message time to the second and the last digits of its permalink id', () => {
    expect(permalinkId(TS)).toBe('p1795440667004211')
    expect(slackRef(TS, 'Europe/Amsterdam')).toEqual({ time: '14:31:07', link: 'p...004211' })
    expect(slackRef(TS, 'UTC')).toEqual({ time: '13:31:07', link: 'p...004211' })
    const digits = slackRef(TS, 'UTC')!.link.replace('p...', '')
    expect(digits).toHaveLength(REF_DIGITS)
    expect(permalinkId(TS)!.endsWith(digits)).toBe(true)
  })

  it('takes the whole seconds of the ts, never rounding up to the next second', () => {
    expect(slackRef('1795440667.999999', 'UTC')!.time).toBe('13:31:07')
    expect(slackRef('1795440667.000001', 'UTC')!.time).toBe('13:31:07')
  })

  it('shows no reference without a real Slack ts', () => {
    for (const ts of ['', ' ', 'abc', '1795440667', '1795440667.', '.004211', '1795440667.004211.1', null, undefined]) {
      expect(slackRef(ts, 'UTC'), String(ts)).toBeNull()
      expect(permalinkId(ts), String(ts)).toBeNull()
    }
  })
})
