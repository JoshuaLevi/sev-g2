// The Events API request URL: url_verification, signatures, the 3-second ack, idempotent
// retries, edits and deletes, and that messages from channels nobody follows are never stored.
import { describe, expect, it } from 'vitest'
import { changeOf, handleSlackEvent, STORE_BUDGET_MS } from '../server/slack/events'
import { createRecords } from '../server/records'
import { memoryStore, type Store } from '@headsup/server/store'
import { setup, slackTs, START } from './harness'
import { changed, CHANNEL, deleted, envelope, MAYA, message, OTHER_CHANNEL, signed, SIGNING_SECRET, TEAM, urlVerification, WEARER } from './slack-fixtures'

const msgKeys = async (store: Store) => (await store.list('sev:msg:')).map((r) => r.key)

describe('slack events', () => {
  it('answer url_verification with the challenge, only when signed', async () => {
    const s = await setup()
    const body = JSON.stringify(urlVerification)
    const good = await s.app.request('/api/slack/events', { method: 'POST', headers: signed(body, s.clock.now), body })
    expect(good.status).toBe(200)
    expect(await good.json()).toEqual({ challenge: urlVerification.challenge })
    const bad = await s.app.request('/api/slack/events', { method: 'POST', headers: signed(body, s.clock.now, 'wrong-secret'), body })
    expect(bad.status).toBe(401)
    expect(bad.headers.get('x-slack-no-retry')).toBe('1')
    expect(JSON.stringify(await bad.json())).not.toContain(urlVerification.challenge)
  })

  it('refuse a replayed request and an unsigned one', async () => {
    const s = await setup()
    const body = JSON.stringify(envelope(message({ ts: slackTs(START), text: 'hi' })))
    const old = signed(body, s.clock.now - 6 * 60_000)
    expect((await s.app.request('/api/slack/events', { method: 'POST', headers: old, body })).status).toBe(401)
    expect((await s.app.request('/api/slack/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status).toBe(401)
    expect(s.logs.some((l) => l.includes('stale timestamp'))).toBe(true)
  })

  it('answer 503 without a signing secret, so nothing is trusted', async () => {
    const s = await setup({ ...(await import('./harness')).FULL_ENV, SLACK_SIGNING_SECRET: '' })
    const body = JSON.stringify(urlVerification)
    expect((await s.app.request('/api/slack/events', { method: 'POST', headers: signed(body, s.clock.now), body })).status).toBe(503)
  })

  it('store a followed channel message once, also when Slack retries it', async () => {
    const s = await setup()
    await s.connectSlack()
    expect((await s.follow()).status).toBe(200)
    const e = message({ ts: slackTs(START + 60_000), text: 'Customers asking, ETA?' })
    expect((await s.event(e)).status).toBe(200)
    expect((await s.event(e, { 'X-Slack-Retry-Num': '1', 'X-Slack-Retry-Reason': 'http_timeout' })).status).toBe(200)
    const keys = await msgKeys(s.store)
    expect(keys.filter((k) => k.endsWith(slackTs(START + 60_000)))).toHaveLength(1)
    const stored = await s.store.get<{ text: string; user: string }>(`sev:msg:${TEAM}:${CHANNEL}:${slackTs(START + 60_000)}`)
    expect(stored).toMatchObject({ text: 'Customers asking, ETA?', user: MAYA, threadTs: null })
    expect(s.logs.some((l) => /stored in \d+ ms \(retry 1\)/.test(l))).toBe(true)
    // The log never carries message text.
    expect(s.logs.join('\n')).not.toContain('Customers asking')
  })

  it('drop messages from channels no session follows, in memory', async () => {
    const s = await setup()
    await s.connectSlack()
    await s.follow()
    expect((await s.event(message({ ts: slackTs(START + 1000), text: 'lunch?', channel: OTHER_CHANNEL }))).status).toBe(200)
    expect((await s.event(message({ ts: slackTs(START + 2000), text: 'other team' }), {}, 'T0OTHERTEAM')).status).toBe(200)
    expect((await msgKeys(s.store)).some((k) => k.includes(OTHER_CHANNEL) || k.includes('T0OTHERTEAM'))).toBe(false)
    expect(s.logs.filter((l) => l.includes('dropped (channel not followed)'))).toHaveLength(2)
  })

  it('apply edits and deletes; ignore joins and bots', async () => {
    const s = await setup()
    await s.connectSlack()
    await s.follow()
    const ts = slackTs(START + 5000)
    await s.event(message({ ts, text: 'ETA?' }))
    await s.event(changed(ts, 'ETA for customers?'))
    expect(await s.store.get(`sev:msg:${TEAM}:${CHANNEL}:${ts}`)).toMatchObject({ text: 'ETA for customers?' })
    await s.event(deleted(ts))
    expect(await s.store.get(`sev:msg:${TEAM}:${CHANNEL}:${ts}`)).toBeNull()
    await s.event(message({ ts: slackTs(START + 6000), text: 'joined', subtype: 'channel_join' }))
    await s.event(message({ ts: slackTs(START + 7000), text: 'alert', bot_id: 'B0PAGER' }))
    expect(await msgKeys(s.store)).toEqual([])
  })

  it('keep thread facts: thread_ts and parent_user_id; a root keeps threadTs null', () => {
    const root = changeOf(message({ ts: '1732370000.000100', text: 'root', thread_ts: '1732370000.000100' }) as never)
    expect(root).toMatchObject({ kind: 'put', message: { threadTs: null } })
    const reply = changeOf(message({ ts: '1732370100.000100', text: 'reply', thread_ts: '1732370000.000100', parent_user_id: WEARER }) as never)
    expect(reply).toMatchObject({ kind: 'put', message: { threadTs: '1732370000.000100', parentUser: WEARER } })
  })

  it('answer 503 (Slack retries) when the store is too slow, inside the 3 s budget', async () => {
    const slow: Store = { ...memoryStore(), list: () => new Promise(() => undefined) }
    let now = START
    const logs: string[] = []
    const records = createRecords(slow, () => now)
    const body = JSON.stringify(envelope(message({ ts: slackTs(START), text: 'x' })))
    const started = Date.now()
    const answer = await handleSlackEvent({ signingSecret: SIGNING_SECRET, records, now: () => (now = START + (Date.now() - started)), log: (m) => logs.push(m) }, { rawBody: body, ...headerParts(signed(body, START)), retryNum: undefined })
    expect(answer.status).toBe(503)
    expect(answer.noRetry).toBe(false)
    expect(Date.now() - started).toBeLessThan(STORE_BUDGET_MS + 500)
    expect(logs.some((l) => l.includes('store too slow'))).toBe(true)
  }, 5000)
})

function headerParts(h: Record<string, string>) {
  return { timestamp: h['X-Slack-Request-Timestamp'], signature: h['X-Slack-Signature'] }
}
