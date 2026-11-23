// Slack request signatures: the known vector from Slack's documentation, the five-minute
// window, and constant-length comparison of the header.
import { describe, expect, it } from 'vitest'
import { slackSignature, verifySlackRequest } from '../server/slack/verify'

// The worked example on https://docs.slack.dev/authentication/verifying-requests-from-slack
const DOC_SECRET = '8f742231b10e8888abcd99yyyzzz85a5'
const DOC_TS = '1531420618'
const DOC_BODY = 'token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c'
const DOC_SIGNATURE = 'v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503'

describe('slack signatures', () => {
  it('match the documented example', () => {
    expect(slackSignature(DOC_SECRET, DOC_TS, DOC_BODY)).toBe(DOC_SIGNATURE)
    expect(verifySlackRequest({ secret: DOC_SECRET, timestamp: DOC_TS, signature: DOC_SIGNATURE, rawBody: DOC_BODY, now: Number(DOC_TS) * 1000 + 30_000 })).toEqual({ ok: true })
  })

  it('refuse a changed body, a wrong secret and a wrong or short header', () => {
    const base = { secret: DOC_SECRET, timestamp: DOC_TS, signature: DOC_SIGNATURE, rawBody: DOC_BODY, now: Number(DOC_TS) * 1000 }
    expect(verifySlackRequest({ ...base, rawBody: `${DOC_BODY}x` })).toEqual({ ok: false, reason: 'bad signature' })
    expect(verifySlackRequest({ ...base, secret: 'another-secret' })).toEqual({ ok: false, reason: 'bad signature' })
    expect(verifySlackRequest({ ...base, signature: 'v0=abc' })).toEqual({ ok: false, reason: 'bad signature' })
    expect(verifySlackRequest({ ...base, signature: undefined })).toEqual({ ok: false, reason: 'missing headers' })
    expect(verifySlackRequest({ ...base, timestamp: 'yesterday' })).toEqual({ ok: false, reason: 'missing headers' })
  })

  it('refuse requests older or newer than five minutes (replay)', () => {
    const base = { secret: DOC_SECRET, timestamp: DOC_TS, signature: DOC_SIGNATURE, rawBody: DOC_BODY }
    expect(verifySlackRequest({ ...base, now: (Number(DOC_TS) + 301) * 1000 })).toEqual({ ok: false, reason: 'stale timestamp' })
    expect(verifySlackRequest({ ...base, now: (Number(DOC_TS) - 301) * 1000 })).toEqual({ ok: false, reason: 'stale timestamp' })
    expect(verifySlackRequest({ ...base, now: (Number(DOC_TS) + 299) * 1000 }).ok).toBe(true)
  })
})
