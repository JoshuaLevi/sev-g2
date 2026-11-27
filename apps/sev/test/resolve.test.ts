// Resolve: the Google sign-in with Sev's three scopes, the postmortem draft in Drive (built
// from the session log, channel text only with the admin switch), the review slot from
// freeBusy on your own calendar, one Slack message with both links, then the data is gone.
import { describe, expect, it } from 'vitest'
import { createSealer } from '../server/seal'
import { completion, form, slackOk } from './fake-http'
import { FULL_ENV, setup, slackTs, START, type Harness } from './harness'
import { CHANNEL, MAYA, message, TEAM, WEARER } from './slack-fixtures'

const ACCESS = 'ya29.ACCESS-not-real'
const REFRESH = '1//REFRESH-not-real'
const DOC_URL = 'https://docs.google.com/document/d/doc123/edit'
const DOC_TITLE = 'Postmortem draft: #inc-price-feed (Mon 23 Nov)'
/** The ts Slack gives the Resolved message in the first test. */
const RESOLVED_TS = '1795443582.000317'

async function connectGoogle(s: Harness) {
  s.http.on('oauth2.googleapis.com/token', { json: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events.owned', token_type: 'Bearer' } })
  const { code } = (await (await s.post('/api/me/code')).json()) as { code: string }
  const redirect = await s.app.request('/api/google/connect', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `code=${code}` })
  const url = new URL(redirect.headers.get('location')!)
  return { url, done: await s.app.request(`/api/google/callback?code=google-code&state=${url.searchParams.get('state')}`) }
}

async function incident() {
  const s = await setup()
  await s.connectSlack()
  const { done } = await connectGoogle(s)
  expect(done.status).toBe(200)
  await s.follow()
  s.clock.now += 5 * 60_000
  await s.event(message({ ts: slackTs(s.clock.now), text: 'Customers asking, ETA? secret-channel-words' }))
  await s.post('/api/me/post', { cardId: 'x', kind: 'reply', text: 'Still investigating. Next update 14:20.', threadTs: slackTs(s.clock.now), status: null, idempotencyKey: 'idem-reply-0001' })
  s.clock.now += 10 * 60_000
  await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: '*Identified* · Bad config, rolling back · Next update 14:30', threadTs: null, status: 'identified', idempotencyKey: 'idem-upd-00001' })
  s.clock.now += 33 * 60_000
  s.http.on('www.googleapis.com/calendar/v3/freeBusy', { json: { kind: 'calendar#freeBusy', calendars: { primary: { busy: [{ start: '2026-11-24T08:00:00Z', end: '2026-11-24T09:30:00Z' }] } } } })
  // As Google answers: Calendar echoes the stored start in the event's own zone, Drive the stored name.
  s.http.on('www.googleapis.com/calendar/v3/calendars/primary/events', { json: { id: 'ev1', htmlLink: 'https://calendar.google.com/event?eid=ev1', start: { dateTime: '2026-11-24T10:30:00+01:00', timeZone: 'Europe/Amsterdam' } } })
  s.http.on('www.googleapis.com/upload/drive/v3/files', { json: { id: 'doc123', name: DOC_TITLE, webViewLink: DOC_URL } })
  s.http.on('openrouter.ai', completion('{"summary":"The price feed served stale prices; the commander identified a bad config and rolled it back.","impact":"Not stated in the updates","questions":["How did the config change pass review?"]}'))
  return s
}

describe('google sign-in', () => {
  it('asks for drive.file, calendar.freebusy and calendar.events.owned, offline, and seals the tokens', async () => {
    const s = await setup()
    const { url, done } = await connectGoogle(s)
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events.owned')
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('redirect_uri')).toBe('https://sev.example.test/api/google/callback')
    expect(done.status).toBe(200)
    const saved = await s.store.get<{ refreshToken: string; accessToken: string }>(`sev:google:${s.device}`)
    expect(JSON.stringify(saved)).not.toContain(REFRESH)
    expect(JSON.stringify(saved)).not.toContain(ACCESS)
    expect(createSealer(Buffer.from(FULL_ENV.SEV_TOKEN_KEY, 'base64')).open(saved!.refreshToken)).toBe(REFRESH)
    const status = (await (await s.get('/api/me/status')).json()) as { google: { state: string } }
    expect(status.google.state).toBe('ready')
  })
})

describe('resolve', () => {
  it('makes the doc from your own posts only, a review slot, one Slack message, and deletes the session', async () => {
    const s = await incident()
    s.http.on('slack.com/api/chat.postMessage', () => slackOk({ channel: CHANNEL, ts: RESOLVED_TS }))
    const r = await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-resolve-01' })
    expect(r.status).toBe(200)
    const result = (await r.json()) as { duration: string; docUrl: string; docTitle: string; review: { start: number; link: string }; posted: boolean; postedTs: string; problems: string[] }
    expect(result).toMatchObject({ duration: '48m', docUrl: DOC_URL, docTitle: DOC_TITLE, posted: true, problems: [] })
    // What the lens shows comes from the services' answers: the start Calendar stored, the ts Slack gave the Resolved message.
    expect(result.review).toEqual({ start: Date.parse('2026-11-24T10:30:00+01:00'), link: 'https://calendar.google.com/event?eid=ev1' })
    expect(result.postedTs).toBe(RESOLVED_TS)

    // Claude saw the session log, not the channel's words.
    const prompt = JSON.stringify(s.http.json(s.http.to('openrouter.ai').at(-1)).messages)
    expect(prompt).toContain('Bad config, rolling back')
    expect(prompt).not.toContain('secret-channel-words')

    // Drive: a multipart upload that becomes a Google Doc.
    const upload = s.http.to('upload/drive/v3/files')[0]!
    expect(upload.url).toContain('fields=id,name,webViewLink')
    expect(upload.headers['content-type']).toMatch(/^multipart\/related; boundary=sev-/)
    expect(upload.body).toContain('"mimeType":"application/vnd.google-apps.document"')
    expect(upload.body).toContain('Postmortem draft: #inc-price-feed')
    expect(upload.body).toContain('To be written by the team in the review. Sev never guesses a cause.')
    expect(upload.headers.authorization).toBe(`Bearer ${ACCESS}`)

    // Calendar: freeBusy over the next three working days, then the first free 30 min (Tue 10:30 Amsterdam).
    const fb = s.http.json(s.http.to('calendar/v3/freeBusy')[0])
    expect(fb).toMatchObject({ timeMin: '2026-11-24T08:00:00.000Z', timeMax: '2026-11-26T16:00:00.000Z', timeZone: 'Europe/Amsterdam', items: [{ id: 'primary' }] })
    const insert = s.http.to('calendars/primary/events')[0]!
    expect(insert.url).toContain('sendUpdates=none')
    const event = s.http.json(insert)
    expect(event).toMatchObject({ summary: 'Postmortem review: #inc-price-feed', start: { dateTime: '2026-11-24T09:30:00.000Z' }, end: { dateTime: '2026-11-24T10:00:00.000Z' } })
    expect('attendees' in event).toBe(false)
    expect(String(event.description)).toContain(DOC_URL)

    // Slack: one top-level message with both.
    const last = form(s.http.to('chat.postMessage').at(-1))
    expect(last.channel).toBe(CHANNEL)
    expect(last.thread_ts).toBeUndefined()
    expect(last.text).toBe(`*Resolved* after 48m. Doc: <${DOC_URL}|${DOC_TITLE}>. Review: Tue 24 Nov 10:30 (on Joshua's calendar; invites to follow).`)

    // Gone: session, log, follow and the channel's messages.
    const left = (await s.store.list('sev:')).map((x) => x.key)
    expect(left.filter((k) => k.startsWith('sev:msg:') || k.startsWith('sev:log:') || k.startsWith('sev:follow:') || k.startsWith('sev:session:'))).toEqual([])
    // The same tap again answers the same result and posts nothing more.
    const posts = s.http.to('chat.postMessage').length
    expect(((await (await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-resolve-01' })).json()) as { docUrl: string }).docUrl).toBe(DOC_URL)
    expect(s.http.to('chat.postMessage')).toHaveLength(posts)
  })

  it('without a stored name or start in Google\'s answer, nothing is made up: the slot asked for, a plain Doc link', async () => {
    const s = await incident()
    s.http.on('www.googleapis.com/calendar/v3/calendars/primary/events', { json: { id: 'ev1' } })
    s.http.on('www.googleapis.com/upload/drive/v3/files', { json: { id: 'doc123', webViewLink: DOC_URL } })
    s.http.on('slack.com/api/chat.postMessage', () => slackOk({ channel: CHANNEL }))
    const result = (await (await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-resolve-08' })).json()) as { docTitle: string | null; review: { start: number; link: string | null }; posted: boolean; postedTs: string | null }
    expect(result).toMatchObject({ docTitle: null, review: { start: Date.parse('2026-11-24T09:30:00.000Z'), link: null }, posted: true, postedTs: null })
    expect(form(s.http.to('chat.postMessage').at(-1)).text).toContain(`Postmortem draft: <${DOC_URL}|Google Doc>.`)
  })

  it('includes channel text only with the admin switch on', async () => {
    const s = await incident()
    // Only a workspace admin or owner may switch it on; Slack says the wearer is an admin.
    s.http.on('users.info', () => slackOk({ user: { id: WEARER, profile: { display_name: 'Joshua' }, is_admin: true } }))
    expect((await s.put('/api/me/settings', { channelTextToClaude: true })).status).toBe(200)
    await s.post('/api/me/resolve', { createDoc: true, createReview: false, idempotencyKey: 'idem-resolve-02' })
    const prompt = JSON.stringify(s.http.json(s.http.to('openrouter.ai').at(-1)).messages)
    expect(prompt).toContain('secret-channel-words')
    expect(prompt).toContain("included by the workspace admin's choice")
  })

  it('only resolve: no Google calls, still the Slack message, still deleted', async () => {
    const s = await incident()
    const google = s.http.calls.filter((c) => c.url.includes('googleapis.com')).length
    const result = (await (await s.post('/api/me/resolve', { createDoc: false, createReview: false, idempotencyKey: 'idem-resolve-03' })).json()) as { docUrl: string | null; posted: boolean }
    expect(result).toMatchObject({ docUrl: null, posted: true })
    expect(s.http.calls.filter((c) => c.url.includes('googleapis.com'))).toHaveLength(google)
    expect(form(s.http.to('chat.postMessage').at(-1)).text).toBe('*Resolved* after 48m.')
    expect(await s.store.get(`sev:session:${s.device}`)).toBeNull()
  })

  it('a failed Drive upload is named, the rest still happens; without Claude the doc keeps the timeline', async () => {
    const s = await incident()
    s.http.on('upload/drive/v3/files', { status: 403, json: { error: { status: 'PERMISSION_DENIED' } } })
    s.http.on('openrouter.ai', { status: 500, json: {} })
    const result = (await (await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-resolve-04' })).json()) as { problems: string[]; review: unknown; posted: boolean }
    expect(result.problems).toEqual(['Claude wrote no summary; the doc has the timeline', 'Drive access denied (PERMISSION_DENIED)'])
    expect(result.review).not.toBeNull()
    expect(result.posted).toBe(true)
  })

  it('a full calendar is said plainly', async () => {
    const s = await incident()
    s.http.on('calendar/v3/freeBusy', { json: { calendars: { primary: { busy: [{ start: '2026-11-24T00:00:00Z', end: '2026-11-27T00:00:00Z' }] } } } })
    const result = (await (await s.post('/api/me/resolve', { createDoc: false, createReview: true, idempotencyKey: 'idem-resolve-05' })).json()) as { problems: string[] }
    expect(result.problems).toEqual(['No free 30 minutes in the next three working days'])
  })

  it('resolve without Google connected says so and still closes', async () => {
    const s = await setup()
    await s.connectSlack()
    await s.follow()
    const result = (await (await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-resolve-06' })).json()) as { problems: string[]; posted: boolean }
    expect(result.problems).toEqual(['Google is not connected'])
    expect(result.posted).toBe(true)
  })
})

describe('the session data', () => {
  it('a second device on the same channel keeps the messages when the first resolves', async () => {
    const a = await incident()
    // A second device of the same wearer follows the same channel in the same store.
    const reg = (await (await a.app.request('/api/devices', { method: 'POST' })).json()) as { deviceId: string }
    await a.store.set(`sev:follow:${TEAM}:${CHANNEL}:${reg.deviceId}`, { deviceId: reg.deviceId, sessionId: 'other', expiresAt: a.clock.now + 3600_000 })
    await a.post('/api/me/resolve', { createDoc: false, createReview: false, idempotencyKey: 'idem-resolve-07' })
    expect((await a.store.list(`sev:msg:${TEAM}:${CHANNEL}:`)).length).toBeGreaterThan(0)
    expect(WEARER && MAYA && START).toBeTruthy()
  })
})
