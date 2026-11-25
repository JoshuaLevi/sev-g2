// The Slack loop through the real routes with faked Slack: connect (OAuth v2, user scopes),
// pick a channel (one backfill of 15), the card from an event, the post as the user in the
// right thread, idempotency, rate limits, a revoked token, reactions and deleting data.
import { describe, expect, it } from 'vitest'
import { pcmToWav } from '@headsup/core/audio/wav'
import { createSealer } from '../server/seal'
import { completion, form, slackError, slackOk } from './fake-http'
import { FULL_ENV, setup, slackTs, START } from './harness'
import { CHANNEL, DEV, MAYA, message, TEAM, USER_TOKEN, WEARER } from './slack-fixtures'

const idem = (n: number) => `idem-key-${String(n).padStart(4, '0')}`

describe('connect slack', () => {
  it('runs OAuth v2 with user scopes only and keeps the token sealed on the server', async () => {
    const s = await setup()
    const { code } = (await (await s.post('/api/me/code')).json()) as { code: string; slackUrl: string }
    const form1 = await s.app.request(`/api/slack/connect?code=${code}`)
    expect(await form1.text()).toContain('post as you, only after you confirm')
    const redirect = await s.app.request('/api/slack/connect', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `code=${code}` })
    expect(redirect.status).toBe(302)
    const url = new URL(redirect.headers.get('location')!)
    expect(url.origin + url.pathname).toBe('https://slack.com/oauth/v2/authorize')
    expect(url.searchParams.get('user_scope')).toBe('channels:history,groups:history,channels:read,groups:read,users:read,chat:write,reactions:write')
    expect(url.searchParams.get('scope')).toBeNull()
    expect(url.searchParams.get('redirect_uri')).toBe('https://sev.example.test/api/slack/callback')
    const done = await s.app.request(`/api/slack/callback?code=slack-oauth-code&state=${url.searchParams.get('state')}`)
    expect(done.status).toBe(200)
    expect(await done.text()).toContain('Connected as Joshua in Forgewise Test')
    // The code exchange: oauth.v2.access with the client credentials and the same redirect.
    expect(form(s.http.to('oauth.v2.access')[0])).toEqual({ client_id: FULL_ENV.SLACK_CLIENT_ID, client_secret: FULL_ENV.SLACK_CLIENT_SECRET, code: 'slack-oauth-code', redirect_uri: 'https://sev.example.test/api/slack/callback' })
    const saved = await s.store.get<{ token: string; userId: string }>(`sev:slack:${s.device}`)
    expect(saved?.userId).toBe(WEARER)
    expect(saved?.token).not.toContain(USER_TOKEN)
    expect(createSealer(Buffer.from(FULL_ENV.SEV_TOKEN_KEY, 'base64')).open(saved!.token)).toBe(USER_TOKEN)
    const status = (await (await s.get('/api/me/status')).json()) as { slack: { state: string; user: string; team: string } }
    expect(status.slack).toMatchObject({ state: 'ready', user: 'Joshua', team: 'Forgewise Test' })
    expect(JSON.stringify(status)).not.toContain(USER_TOKEN)
    // The state works once.
    expect((await s.app.request(`/api/slack/callback?code=again&state=${url.searchParams.get('state')}`)).status).toBe(400)
  })

  it('refuses a grant without every scope, and a denied consent', async () => {
    const s = await setup()
    s.http.on('oauth.v2.access', { json: { ok: true, authed_user: { id: WEARER, scope: 'chat:write', access_token: USER_TOKEN, token_type: 'user' }, team: { id: TEAM, name: 'x' } } })
    const answer = await s.connectSlack()
    expect(answer.status).toBe(400)
    expect(await answer.text()).toContain('missing: channels:history')
    expect((await s.app.request('/api/slack/callback?error=access_denied&state=x')).status).toBe(400)
  })

  it('says Slack is off when the app keys are missing', async () => {
    const s = await setup({ ...FULL_ENV, SLACK_CLIENT_ID: '' })
    const status = (await (await s.get('/api/me/status')).json()) as { slack: { state: string; problem: string } }
    expect(status.slack).toMatchObject({ state: 'off', problem: 'Server has no SLACK_CLIENT_ID or SLACK_CLIENT_SECRET' })
  })
})

describe('the incident loop', () => {
  async function following() {
    const s = await setup()
    await s.connectSlack()
    s.http.on('conversations.history', () =>
      slackOk({ messages: [{ type: 'message', user: MAYA, text: 'Prices look stale, anyone on this?', ts: slackTs(START - 120_000) }, { type: 'message', subtype: 'channel_join', user: DEV, text: 'joined', ts: slackTs(START - 200_000) }, { type: 'message', bot_id: 'B1', text: 'alert', ts: slackTs(START - 300_000) }] }),
    )
    return s
  }

  it('lists incident channels by prefix, newest first', async () => {
    const s = await following()
    const { channels } = (await (await s.get('/api/me/channels')).json()) as { channels: Array<{ name: string }> }
    expect(channels.map((c) => c.name)).toEqual(['inc-price-feed', 'inc-checkout'])
    expect(form(s.http.to('users.conversations')[0])).toMatchObject({ types: 'public_channel,private_channel', exclude_archived: 'true' })
    expect(s.http.to('users.conversations')[0]!.headers.authorization).toBe(`Bearer ${USER_TOKEN}`)
  })

  it('follows with one backfill of 15, keeps people only, and posts the notice only when asked', async () => {
    const s = await following()
    expect((await s.follow(CHANNEL, false)).status).toBe(200)
    expect(form(s.http.to('conversations.history')[0])).toEqual({ channel: CHANNEL, limit: '15' })
    expect(s.http.to('chat.postMessage')).toHaveLength(0)
    const keys = (await s.store.list('sev:msg:')).map((r) => r.key)
    expect(keys).toEqual([`sev:msg:${TEAM}:${CHANNEL}:${slackTs(START - 120_000)}`])
    const now = (await (await s.get('/api/me/now')).json()) as { card: { kind: string; name: string; role: string | null; text: string } }
    expect(now.card).toMatchObject({ kind: 'question', name: 'Maya', text: 'Prices look stale, anyone on this?' })
    // A new session with the notice: one top-level message, as the user.
    await s.post('/api/me/end')
    await s.follow(CHANNEL, true)
    const notice = form(s.http.to('chat.postMessage')[0])
    expect(notice.channel).toBe(CHANNEL)
    expect(notice.text).toContain('Joshua follows this channel on Sev')
    expect(notice.thread_ts).toBeUndefined()
  })

  it('a question you already answered in its thread before following is not a card again', async () => {
    const s = await following()
    // The backfill has no thread replies; Slack lists who replied on the parent (reply_users).
    s.http.on('conversations.history', () =>
      slackOk({ messages: [
        { type: 'message', user: MAYA, text: 'ETA for customers?', ts: slackTs(START - 60_000), thread_ts: slackTs(START - 60_000), reply_count: 1, reply_users: [WEARER] },
        { type: 'message', user: DEV, text: 'Is the feed back?', ts: slackTs(START - 90_000), thread_ts: slackTs(START - 90_000), reply_count: 1, reply_users: [MAYA] },
      ] }),
    )
    await s.follow()
    const now = (await (await s.get('/api/me/now')).json()) as { card: { id: string; text: string } | null; more: number }
    expect(now.card).toMatchObject({ id: `msg:${slackTs(START - 90_000)}`, text: 'Is the feed back?' })
    expect(now.more).toBe(0)
  })

  it('picking the channel you already follow keeps the session and its log', async () => {
    const s = await following()
    const first = (await (await s.follow()).json()) as { session: { id: string } }
    const again = (await (await s.follow()).json()) as { session: { id: string } }
    expect(again.session.id).toBe(first.session.id)
    expect(s.http.to('conversations.history')).toHaveLength(1)
  })

  it('refuses a channel you are not in, and junk ids', async () => {
    const s = await following()
    expect((await s.follow('C0NOTMINE1')).status).toBe(409)
    expect((await s.follow('../etc')).status).toBe(400)
  })

  it('an event becomes the card; one tap posts the reply as you, in its thread, once', async () => {
    const s = await following()
    await s.put('/api/me/settings', { stakeholders: [{ userId: MAYA, name: 'Maya', role: 'Support' }] })
    await s.follow()
    s.clock.now += 60_000
    const qts = slackTs(s.clock.now)
    await s.event(message({ ts: qts, text: `<@${WEARER}> customers asking, ETA?` }))
    const now = (await (await s.get('/api/me/now')).json()) as { card: { id: string; threadTs: string; role: string; kind: string; text: string }; more: number }
    // A mention outranks the older stakeholder question from the backfill.
    expect(now.card).toMatchObject({ id: `msg:${qts}`, kind: 'mention', threadTs: qts, role: 'Support', text: '@Joshua customers asking, ETA?' })
    expect(now.more).toBe(1)
    const body = { cardId: now.card.id, kind: 'reply', text: 'Still investigating. Next update 14:15.', threadTs: qts, status: null, idempotencyKey: idem(1) }
    const first = await s.post('/api/me/post', body)
    expect(first.status).toBe(200)
    const sent = form(s.http.to('chat.postMessage').at(-1))
    expect(sent).toEqual({ channel: CHANNEL, text: 'Still investigating. Next update 14:15.', thread_ts: qts, unfurl_links: 'false', unfurl_media: 'false' })
    expect(s.http.to('chat.postMessage').at(-1)!.headers.authorization).toBe(`Bearer ${USER_TOKEN}`)
    // A second tap with the same key posts nothing.
    const again = (await (await s.post('/api/me/post', body)).json()) as { duplicate: boolean }
    expect(again.duplicate).toBe(true)
    expect(s.http.to('chat.postMessage')).toHaveLength(1)
    // The card is gone at once (Sev keeps its own post before the event arrives).
    const after = (await (await s.get('/api/me/now')).json()) as { card: { id: string } | null }
    expect(after.card?.id).not.toBe(`msg:${qts}`)
  })

  it('two taps at the same moment with one key post once (an atomic claim, not read-then-write)', async () => {
    const s = await following()
    await s.follow()
    // Slack takes a moment, so both taps are inside the server before either post is done.
    s.http.on('chat.postMessage', async () => {
      await new Promise((done) => setTimeout(done, 30))
      return slackOk({ channel: CHANNEL, ts: slackTs(s.clock.now, 777) })
    })
    const body = { cardId: 'update', kind: 'update', text: 'No change, still investigating', threadTs: null, status: null, idempotencyKey: idem(9) }
    const [a, b] = await Promise.all([s.post('/api/me/post', body), s.post('/api/me/post', body)])
    const results = (await Promise.all([a.json(), b.json()])) as Array<{ ts: string; duplicate: boolean }>
    expect(s.http.to('chat.postMessage')).toHaveLength(1)
    expect(results.map((r) => r.duplicate).sort()).toEqual([false, true])
    expect(results[0]!.ts).toBe(results[1]!.ts)
  })

  it('two resolve taps at the same moment resolve once', async () => {
    const s = await following()
    await s.follow()
    s.http.on('chat.postMessage', async (call) => {
      await new Promise((done) => setTimeout(done, 30))
      return slackOk({ channel: CHANNEL, ts: slackTs(s.clock.now, 778), message: { text: new URLSearchParams(call.body).get('text') } })
    })
    const body = { createDoc: false, createReview: false, idempotencyKey: idem(10) }
    const [a, b] = await Promise.all([s.post('/api/me/resolve', body), s.post('/api/me/resolve', body)])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(s.http.to('chat.postMessage').filter((c) => form(c).text?.startsWith('*Resolved*'))).toHaveLength(1)
  })

  it('an update posts top-level, moves the status and restarts the timer', async () => {
    const s = await following()
    await s.follow()
    s.clock.now += 16 * 60_000
    const due = (await (await s.get('/api/me/now')).json()) as { card: { kind: string } }
    expect(due.card.kind).toBe('update')
    const r = await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: '*Identified* · Bad config · Next update 14:31', threadTs: null, status: 'identified', idempotencyKey: idem(2) })
    expect(r.status).toBe(200)
    expect(form(s.http.to('chat.postMessage').at(-1)).thread_ts).toBeUndefined()
    const now = (await (await s.get('/api/me/now')).json()) as { session: { status: string; lastUpdateAt: number }; nextUpdateAt: number; card: { kind: string } | null }
    expect(now.session.status).toBe('identified')
    // Slack's ts of our own post (whole seconds plus a counter) restarts the timer.
    expect(Math.abs(now.nextUpdateAt - (s.clock.now + 15 * 60_000))).toBeLessThan(1000)
    expect(now.card?.kind).not.toBe('update')
  })

  it('escapes Slack control characters in what it posts', async () => {
    const s = await following()
    await s.follow()
    await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'p95 < 200 ms & <!channel>', threadTs: null, status: null, idempotencyKey: idem(3) })
    expect(form(s.http.to('chat.postMessage').at(-1)).text).toBe('p95 &lt; 200 ms &amp; &lt;!channel&gt;')
  })

  it('a rate limit comes back as 429 with Slack words and Retry-After, nothing marked posted', async () => {
    const s = await following()
    await s.follow()
    s.http.on('chat.postMessage', () => new Response('', { status: 429, headers: { 'Retry-After': '3' } }))
    const r = await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'x', threadTs: null, status: null, idempotencyKey: idem(4) })
    expect(r.status).toBe(429)
    expect(r.headers.get('retry-after')).toBe('3')
    expect(await r.json()).toMatchObject({ error: 'Slack said ratelimited', code: 'ratelimited' })
    // Nothing was posted, so the same key may try again, and then it posts once.
    s.http.on('chat.postMessage', () => slackOk({ channel: CHANNEL, ts: slackTs(s.clock.now, 901) }))
    const retry = await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'x', threadTs: null, status: null, idempotencyKey: idem(4) })
    expect(retry.status).toBe(200)
    expect(((await retry.json()) as { duplicate: boolean }).duplicate).toBe(false)
  })

  it('a revoked token marks Slack so every screen says connect again', async () => {
    const s = await following()
    await s.follow()
    s.http.on('chat.postMessage', slackError('token_revoked'))
    const r = await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'x', threadTs: null, status: null, idempotencyKey: idem(5) })
    expect(r.status).toBe(409)
    const now = (await (await s.get('/api/me/now')).json()) as { problem: string }
    expect(now.problem).toBe('Slack sign-in was revoked, connect Slack again')
    const status = (await (await s.get('/api/me/status')).json()) as { slack: { state: string } }
    expect(status.slack.state).toBe('error')
  })

  it('speech with the OpenRouter credit used up answers in words, and the menu still works', async () => {
    const s = await following()
    await s.follow()
    s.http.on('openrouter.ai', { status: 402, json: {} })
    // Half a second of a loud tone, so the silence gate lets it through to the model.
    const pcm = new Uint8Array(16_000)
    const view = new DataView(pcm.buffer)
    for (let i = 0; i < 8000; i += 1) view.setInt16(i * 2, Math.round(8000 * Math.sin(i / 5)), true)
    const r = await s.app.request('/api/me/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${s.secret}`, 'Content-Type': 'audio/wav' }, body: pcmToWav(pcm) as unknown as BodyInit })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: 'Voice budget used up · menu still works' })
    // A tap default still posts.
    expect((await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'No change', threadTs: null, status: null, idempotencyKey: idem(11) })).status).toBe(200)
  })

  it('audio is never kept: a spoken update leaves no new key in the store', async () => {
    const s = await following()
    await s.follow()
    s.http.on('openrouter.ai', completion('we found it, rolling back'))
    const before = (await s.store.list('')).map((r) => r.key).sort()
    const pcm = new Uint8Array(16_000)
    const view = new DataView(pcm.buffer)
    for (let i = 0; i < 8000; i += 1) view.setInt16(i * 2, Math.round(8000 * Math.sin(i / 5)), true)
    const r = await s.app.request('/api/me/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${s.secret}`, 'Content-Type': 'audio/wav' }, body: pcmToWav(pcm) as unknown as BodyInit })
    expect(await r.json()).toMatchObject({ text: 'we found it, rolling back' })
    expect((await s.store.list('')).map((x) => x.key).sort()).toEqual(before)
  })

  it('validates posts: thread for replies, length, key', async () => {
    const s = await following()
    await s.follow()
    expect((await s.post('/api/me/post', { kind: 'reply', text: 'x', threadTs: null, idempotencyKey: idem(6) })).status).toBe(400)
    expect((await s.post('/api/me/post', { kind: 'update', text: 'x'.repeat(2001), idempotencyKey: idem(7) })).status).toBe(400)
    expect((await s.post('/api/me/post', { kind: 'update', text: 'x', idempotencyKey: 'short' })).status).toBe(400)
    expect(s.http.to('chat.postMessage')).toHaveLength(0)
  })

  it('the admin switch for channel text needs a Slack workspace admin or owner, checked on the server', async () => {
    const s = await following()
    const asUser = (admin: boolean) =>
      s.http.on('users.info', (call) => {
        const id = new URLSearchParams(call.body).get('user')
        return slackOk({ user: { id, profile: { display_name: id === WEARER ? 'Joshua' : 'Maya' }, is_admin: admin, is_owner: false, is_primary_owner: false } })
      })
    asUser(false)
    const refused = await s.put('/api/me/settings', { channelTextToClaude: true })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ error: 'Only a Slack workspace admin or owner can switch this on' })
    expect(form(s.http.to('users.info').at(-1))).toEqual({ user: WEARER })
    asUser(true)
    expect((await s.put('/api/me/settings', { channelTextToClaude: true })).status).toBe(200)
    // Switching it off never needs the check.
    asUser(false)
    expect((await s.put('/api/me/settings', { channelTextToClaude: false })).status).toBe(200)
  })

  it('with channel text going to Claude, following always posts the notice, and the notice says so', async () => {
    const s = await following()
    s.http.on('users.info', () => slackOk({ user: { id: WEARER, profile: { display_name: 'Joshua' }, is_owner: true } }))
    await s.put('/api/me/settings', { channelTextToClaude: true })
    await s.follow(CHANNEL, false)
    const notice = form(s.http.to('chat.postMessage').at(-1))
    expect(notice.text).toContain('Joshua follows this channel on Sev')
    expect(notice.text).toContain('Claude-written postmortem draft')
  })

  it('without Slack connected the admin switch cannot be turned on', async () => {
    const s = await setup()
    const r = await s.put('/api/me/settings', { channelTextToClaude: true })
    expect(r.status).toBe(409)
  })

  it('reacts with :eyes:, sets status and cadence, skips and snoozes', async () => {
    const s = await following()
    await s.follow()
    const ts = slackTs(START - 120_000)
    expect((await s.post('/api/me/react', { ts })).status).toBe(200)
    expect(form(s.http.to('reactions.add')[0])).toEqual({ channel: CHANNEL, timestamp: ts, name: 'eyes' })
    expect(((await (await s.post('/api/me/incident-status', { status: 'mitigated' })).json()) as { session: { status: string } }).session.status).toBe('mitigated')
    expect((await s.post('/api/me/incident-status', { status: 'resolved' })).status).toBe(400)
    expect(((await (await s.post('/api/me/cadence', { minutes: 30 })).json()) as { session: { cadenceMin: number } }).session.cadenceMin).toBe(30)
    await s.post('/api/me/skip', { cardId: `msg:${ts}` })
    expect(((await (await s.get('/api/me/now')).json()) as { card: unknown }).card).toBeNull()
    s.clock.now += 31 * 60_000
    expect(((await (await s.get('/api/me/now')).json()) as { card: { kind: string } }).card.kind).toBe('update')
    await s.post('/api/me/skip', { cardId: 'update' })
    expect(((await (await s.get('/api/me/now')).json()) as { card: unknown }).card).toBeNull()
  })

  it('stakeholder picking lists channel members with names, without you and bots', async () => {
    const s = await following()
    s.http.on('conversations.members', () => slackOk({ members: [WEARER, MAYA, DEV, 'U0BOTBOT01'] }))
    s.http.on('users.info', (call) => {
      const id = new URLSearchParams(call.body).get('user')
      if (id === 'U0BOTBOT01') return slackOk({ user: { id, name: 'pagerbot', is_bot: true } })
      return slackOk({ user: { id, profile: { display_name: id === MAYA ? 'Maya' : 'Dev' } } })
    })
    const { members } = (await (await s.get(`/api/me/members?channel=${CHANNEL}`)).json()) as { members: Array<{ name: string }> }
    expect(members.map((m) => m.name)).toEqual(['Dev', 'Maya'])
  })

  it('delete my data revokes the token and leaves no key of this device', async () => {
    const s = await following()
    await s.follow()
    await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'x', threadTs: null, status: null, idempotencyKey: idem(8) })
    s.http.on('auth.revoke', () => slackOk({ revoked: true }))
    expect((await s.app.request('/api/me/data', { method: 'DELETE', headers: { Authorization: `Bearer ${s.secret}` } })).status).toBe(200)
    expect(s.http.to('auth.revoke')).toHaveLength(1)
    const left = (await s.store.list('sev:')).map((r) => r.key)
    expect(left.filter((k) => k.includes(s.device))).toEqual([])
    expect(left.filter((k) => k.startsWith('sev:msg:'))).toEqual([])
  })
})
