// Routes without a device secret: the Slack Events API request URL (checked by Slack's
// signature), and the Slack and Google sign-in pages for a normal browser (pairing code,
// one-time OAuth state).
import { Hono, type Context } from 'hono'
import type { Pairing } from '@headsup/server/pairing'
import { connectForm, resultPage, type Service } from '../connect-page'
import { describe } from '../errors'
import { createLimiter } from '../limits'
import { sendPage } from '../site/page'
import type { Services } from '../services'
import { handleSlackEvent } from '../slack/events'

export interface PublicDeps {
  readonly services: Services
  readonly pairing: Pairing
  readonly now: () => number
  readonly log: (message: string) => void
}

const clientKey = (c: Context): string => c.req.header('x-real-ip')?.trim() || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local'

export function publicRoutes(deps: PublicDeps) {
  const app = new Hono()
  const codeTries = createLimiter(12, 10 * 60_000, deps.now)
  const { services } = deps

  app.post('/api/slack/events', async (c) => {
    // The raw body, before any parsing: the signature covers the exact bytes.
    const answer = await handleSlackEvent(
      { signingSecret: services.signingSecret, records: services.records, now: deps.now, log: deps.log },
      { rawBody: await c.req.text(), timestamp: c.req.header('x-slack-request-timestamp'), signature: c.req.header('x-slack-signature'), retryNum: c.req.header('x-slack-retry-num') },
    )
    if (answer.noRetry) c.header('x-slack-no-retry', '1')
    return c.json(answer.body, answer.status)
  })

  const ready = (service: Service): string | null =>
    service === 'slack' ? (services.slack ? null : `Slack is not set up: ${services.slackProblem ?? 'see SETUP.md'}`) : services.google ? null : 'Google is not set up: the server needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_URL and SEV_TOKEN_KEY (see SETUP.md).'

  for (const service of ['slack', 'google'] as const) {
    app.get(`/api/${service}/connect`, (c) => sendPage(c, connectForm(service, (c.req.query('code') ?? '').slice(0, 8))))

    app.post(`/api/${service}/connect`, async (c) => {
      const problem = ready(service)
      if (problem) return sendPage(c, resultPage(service, false, `${service === 'slack' ? 'Slack' : 'Google'} is not set up`, problem), 503)
      if (!codeTries.allow(clientKey(c))) return sendPage(c, connectForm(service, '', 'Too many tries. Wait ten minutes and use a fresh code.'), 429)
      const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
      const code = typeof form.code === 'string' ? form.code : ''
      const deviceId = await deps.pairing.redeem(code, deps.now())
      if (!deviceId) return sendPage(c, connectForm(service, '', 'That code is not valid. Codes last 10 minutes and work once; get a fresh one on the phone page.'), 400)
      return c.redirect(service === 'slack' ? await services.slack!.start(deviceId) : await services.google!.start(deviceId), 302)
    })
  }

  app.get('/api/slack/callback', async (c) => {
    if (!services.slack) return sendPage(c, resultPage('slack', false, 'Slack is not set up', ready('slack') ?? ''), 503)
    const error = c.req.query('error')
    if (error) return sendPage(c, resultPage('slack', false, 'Not connected', error === 'access_denied' ? 'You did not allow access. Nothing was saved.' : `Slack said: ${error}`), 400)
    const code = c.req.query('code')
    const state = c.req.query('state')
    if (!code || !state) return sendPage(c, resultPage('slack', false, 'Not connected', 'The link from Slack was incomplete.'), 400)
    try {
      const { connection } = await services.slack.finish(code, state)
      deps.log('slack connected for a device')
      return sendPage(c, resultPage('slack', true, 'Slack is connected', `Connected as ${connection.userName} in ${connection.team}. Pick an incident channel on your glasses.`))
    } catch (e: unknown) {
      return sendPage(c, resultPage('slack', false, 'Not connected', describe(e)), 400)
    }
  })

  app.get('/api/google/callback', async (c) => {
    if (!services.google) return sendPage(c, resultPage('google', false, 'Google is not set up', ready('google') ?? ''), 503)
    const error = c.req.query('error')
    if (error) return sendPage(c, resultPage('google', false, 'Not connected', error === 'access_denied' ? 'You did not allow access. Nothing was saved.' : `Google said: ${error}`), 400)
    const code = c.req.query('code')
    const state = c.req.query('state')
    if (!code || !state) return sendPage(c, resultPage('google', false, 'Not connected', 'The link from Google was incomplete.'), 400)
    try {
      await services.google.finish(code, state)
      deps.log('google connected for a device')
      return sendPage(c, resultPage('google', true, 'Google is connected', 'Postmortem drafts go to your Drive and review slots to your calendar.'))
    } catch (e: unknown) {
      return sendPage(c, resultPage('google', false, 'Not connected', describe(e)), 400)
    }
  })

  return app
}
