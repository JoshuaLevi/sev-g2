// No secret value reaches an answer, a header or a log line, also when every service fails.
import { describe, expect, it } from 'vitest'
import { FULL_ENV, setup, slackTs, START } from './harness'
import { message, USER_TOKEN } from './slack-fixtures'

const SECRETS = [FULL_ENV.SLACK_CLIENT_SECRET, FULL_ENV.SLACK_SIGNING_SECRET, FULL_ENV.SEV_TOKEN_KEY, FULL_ENV.OPENROUTER_API_KEY, FULL_ENV.GOOGLE_CLIENT_SECRET, USER_TOKEN]

describe('secrets', () => {
  it('stay out of answers and logs when every service fails', async () => {
    const s = await setup()
    await s.connectSlack()
    await s.follow()
    await s.event(message({ ts: slackTs(START + 1000), text: 'ETA?' }))
    s.http.on(/./, { status: 500, json: { ok: false, error: 'fatal_error', message: 'boom' } })
    const answers: string[] = []
    const record = async (r: Response) => answers.push(`${r.status} ${JSON.stringify([...r.headers])} ${await r.text()}`)
    await record(await s.get('/api/me/status'))
    await record(await s.get('/api/me/now'))
    await record(await s.get('/api/me/channels'))
    await record(await s.get('/api/me/members?channel=C0INCFEED1'))
    await record(await s.post('/api/me/post', { cardId: 'update', kind: 'update', text: 'x', threadTs: null, status: null, idempotencyKey: 'idem-secret-01' }))
    await record(await s.post('/api/me/react', { ts: slackTs(START + 1000) }))
    await record(await s.post('/api/me/draft', { text: 'we found it', mode: 'update' }))
    await record(await s.post('/api/me/resolve', { createDoc: true, createReview: true, idempotencyKey: 'idem-secret-02' }))
    await record(await s.app.request('/api/health'))
    await record(await s.app.request('/api/slack/connect', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=WRONG1' }))
    await record(await s.app.request('/api/slack/callback?code=x&state=y'))
    const everything = [...answers, ...s.logs].join('\n')
    for (const secret of SECRETS) expect(everything.includes(secret), 'a secret leaked').toBe(false)
  })
})
