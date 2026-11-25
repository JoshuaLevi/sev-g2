// The support page at /support: anyone can read it without a device. It links the public issue
// tracker from SEV_SUPPORT_URL (an https link only) and answers what comes up most, in the words
// the lens and the phone page use.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTHING_HEARD as CORE_NOTHING_HEARD } from '@headsup/core/audio/wav'
import { VOICE_BUDGET_USED_UP } from '../server/claude/claude'
import { NOTHING_HEARD } from '../server/support-page'
import { FULL_ENV, setup } from './harness'

const ISSUES = 'https://github.com/example/sev/issues'
const SECRETS = Object.values(FULL_ENV).filter((v) => !v.startsWith('https://') && !v.includes('.apps.googleusercontent.com') && v.length > 10)
const page = async (env: Record<string, string> = {}) => (await (await setup({ ...FULL_ENV, ...env })).app.request('/support')).text()
const APP = resolve(import.meta.dirname, '..')

describe('support page', () => {
  it('answers foreground only, the setup lines, missing cards, Not posted and deletion, without a device', async () => {
    const s = await setup({ ...FULL_ENV, SEV_SUPPORT_URL: ISSUES })
    const res = await s.app.request('/support')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^text\/html/)
    const html = await res.text()
    for (const words of ['<h1>Sev: support</h1>', 'foreground only', 'not a pager', 'Sev · access code needed', 'Sev · not connected', 'Sev · connect Slack again', 'Unlock', 'Continue to Slack', 'inc-', 'stakeholder list', 'Not posted', 'No answer · may already be in Slack', 'never posts twice', 'Advanced, then Go to Sev', 'Your voice never confirms', 'Delete my data', 'href="/privacy"', 'href="/"']) {
      expect(html, words).toContain(words)
    }
    expect(html).not.toMatch(/\b20\d\d\b/)
  })

  it('names the lens texts exactly as the lens shows them', async () => {
    expect(NOTHING_HEARD).toBe(CORE_NOTHING_HEARD)
    const html = await page()
    expect(html).toContain(`Didn&#39;t catch that`)
    expect(html).toContain(VOICE_BUDGET_USED_UP)
    const controller = readFileSync(resolve(APP, 'src/app/controller.ts'), 'utf8')
    for (const lens of ['Sev · access code needed', 'Enter the access code on the phone page', 'Sev · not connected', 'Sev · connect Slack again', 'No answer · may already be in Slack', 'Not posted: ']) expect(controller, lens).toContain(lens)
    const phone = readFileSync(resolve(APP, 'src/phone/page.ts'), 'utf8')
    for (const label of ["'Unlock'", "'Connect Slack'", "'Delete my data'"]) expect(phone, label).toContain(label)
  })

  it('links the issue tracker from SEV_SUPPORT_URL, and warns never to post a token', async () => {
    const html = await page({ SEV_SUPPORT_URL: ISSUES })
    expect(html).toContain(`href="${ISSUES}"`)
    expect(html).toContain('Never post a token, an access code or a message from your incident channel.')
  })

  it('says the link follows at launch while SEV_SUPPORT_URL is unset or not a plain https link', async () => {
    for (const bad of [undefined, '', 'javascript:alert(1)', 'http://plain.example.org', 'https://x.example.org/"><script>']) {
      const html = await page(bad === undefined ? {} : { SEV_SUPPORT_URL: bad })
      expect(html, String(bad)).toContain('The support link follows at launch.')
      expect(html, String(bad)).not.toContain('Open a support request')
      expect(html, String(bad)).not.toContain('<script>')
    }
  })

  it('never shows a key, the access code or anything else from the environment', async () => {
    const html = await page({ SEV_SUPPORT_URL: ISSUES, ACCESS_CODE: 'sev-support-access-code-77', ALLOWED_ORIGINS: 'https://private.example.org' })
    for (const value of [...SECRETS, 'sev-support-access-code-77', 'private.example.org']) expect(html, value).not.toContain(value)
  })
})
