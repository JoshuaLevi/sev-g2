// The two public pages: / says what Sev is; /privacy says what Sev reads, writes and keeps.
// Google's consent screen links /privacy, so it must answer without a device.
import { describe, expect, it } from 'vitest'
import { FULL_ENV, setup } from './harness'

const SECRETS = Object.values(FULL_ENV).filter((v) => !v.startsWith('https://') && !v.includes('.apps.googleusercontent.com') && v.length > 10)

describe('public pages', () => {
  it('/privacy answers without a device and says what Sev reads, writes, keeps and sends', async () => {
    const s = await setup({ ...FULL_ENV, PRIVACY_CONTACT: 'privacy@forgewise.ai' })
    const r = await s.app.request('/privacy')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/html')
    const html = await r.text()
    for (const words of [
      'the incident channel you follow',
      '24 hours',
      '500 characters',
      'Drive',
      'only the files Sev made',
      'free/busy',
      'one event on your own calendar',
      'Claude',
      'your own words',
      'workspace admin',
      'Audio is never stored',
      'Delete my data',
      'https://myaccount.google.com/permissions',
      'AES-256-GCM',
      'privacy@forgewise.ai',
      'not used to train',
    ]) expect(html, words).toContain(words)
    for (const secret of SECRETS) expect(html).not.toContain(secret)
  })

  it('/privacy without a contact names the person who runs the server, and says so when tokens are not encrypted', async () => {
    const s = await setup({ ...FULL_ENV, SEV_TOKEN_KEY: '' })
    const html = await (await s.app.request('/privacy')).text()
    expect(html).toContain('the person who runs this server')
    expect(html).toContain('refuses to connect Slack or Google without its key')
  })

  it('/ walks a wearer through five steps from the Hub beta to the first card, before the developer path', async () => {
    const s = await setup({ ...FULL_ENV, SEV_SUPPORT_URL: 'https://example.test/sev/issues' })
    const html = await (await s.app.request('/')).text()
    const steps = html.split('<h2 id="setup">Sev on your G2</h2>')[1]!.split('</ol>')[0]!
    expect([...steps.matchAll(/<li>/g)]).toHaveLength(5)
    for (const words of ['Me &gt; Beta tester', 'Sev · access code needed', 'Enter the access code on the phone page', 'Sev · not connected', 'Unlock', 'Connect Slack', 'Continue to Slack', 'inc-', 'Post notice or No notice', 'tap Post']) expect(steps, words).toContain(words)
    expect(html.indexOf('id="setup"')).toBeLessThan(html.indexOf('id="developers"'))
    expect(html).toContain('npm run smoke:live')
    expect(html).toContain('href="/support"')
    expect(html).toContain('Ask through the <a href="/support">support page</a>')
    expect(html).not.toMatch(/\b20\d\d\b/)
  })

  it('/ has a slot for the setup video: the link from SEV_SETUP_VIDEO_URL, or a line that it follows at launch', async () => {
    const video = 'https://example.test/sev/setup.mp4'
    expect(await (await (await setup({ ...FULL_ENV, SEV_SETUP_VIDEO_URL: video })).app.request('/')).text()).toContain(`<a href="${video}">Watch the setup</a>`)
    for (const bad of [undefined, 'http://example.test/v.mp4', 'javascript:alert(1)']) {
      const html = await (await (await setup(bad === undefined ? FULL_ENV : { ...FULL_ENV, SEV_SETUP_VIDEO_URL: bad })).app.request('/')).text()
      expect(html, String(bad)).toContain('A short video of these five steps follows at launch.')
      expect(html, String(bad)).not.toContain('Watch the setup')
      expect(html, String(bad)).not.toContain('No invitation yet?')
    }
  })

  it('/ is a short page: what Sev is, a link to /privacy and, when set, the README', async () => {
    const s = await setup({ ...FULL_ENV, SEV_README_URL: 'https://example.test/sev/README.md' })
    const r = await s.app.request('/')
    expect(r.status).toBe(200)
    const html = await r.text()
    expect(html).toContain('Incident updates in one tap or one sentence')
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('href="https://example.test/sev/README.md"')
    for (const secret of SECRETS) expect(html).not.toContain(secret)
    const plain = await (await (await setup()).app.request('/')).text()
    expect(plain).toContain('href="/privacy"')
    expect(plain).not.toContain('README.md"')
  })

  it('a README link that is not https is left out, and an unknown path still answers JSON 404', async () => {
    const s = await setup({ ...FULL_ENV, SEV_README_URL: 'javascript:alert(1)' })
    expect(await (await s.app.request('/')).text()).not.toContain('javascript:')
    const missing = await s.app.request('/nope')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ ok: false, error: 'not found' })
  })
})
