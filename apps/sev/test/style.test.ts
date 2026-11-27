// The Hi-vis style (shared/style.ts, docs/style-guide.md): every colour pair the guide promises
// meets WCAG AA, the phone page gets the style before any script runs, the files the public pages
// load are served by the server itself and match the files in the repository, every page allows
// only this server's fonts and images and no script, the lens loop can be paused, and the home
// page's numbers are the code's and the README's.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { handle } from '@hono/node-server/vercel'
import { describe, expect, it } from 'vitest'
import { CADENCES } from '../shared/incident'
import { MESSAGE_TTL_MS } from '../shared/messages'
import { COLOR, FONT_FILES, SHARED_CSS } from '../shared/style'
import { PHONE_SHOT } from '../server/home-page'
import { SITE_ASSETS } from '../server/site/assets.gen'
import { FRAMES } from '../server/site/frames'
import { HUB_URL, PUBLIC_ORIGIN, SITE_CSP } from '../server/site/page'
import { SITE_SOURCES } from '../server/site/sources'
import { LOOP, SITE_CSS, STILL } from '../server/site/style'
import { ARM_MS, HOLD_MS, IDLE_MS, LISTEN_S } from '../src/app/controller'
import { PHONE_CSS } from '../src/phone/style'
import { sevStyle, STYLE_MARKER } from '../vite.config'
import { FULL_ENV, setup } from './harness'

const APP = resolve(import.meta.dirname, '..')

/** WCAG 2 contrast ratio of two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** [foreground, background, what it is]: text needs 4.5:1. */
const TEXT: ReadonlyArray<readonly [string, string, string]> = [
  [COLOR.ink, COLOR.ground, 'body text'],
  [COLOR.ink, COLOR.sheet, 'text on a panel or in a field'],
  [COLOR.ink2, COLOR.ground, 'secondary text'],
  [COLOR.ink2, COLOR.sheet, 'secondary text on a panel'],
  [COLOR.ink, COLOR.vis, 'text in the hi-vis field, a primary button'],
  [COLOR.ink2, COLOR.vis, 'the lead and captions in the hi-vis field'],
  [COLOR.ink, COLOR.visDeep, 'a primary button, pressed'],
  [COLOR.vis, COLOR.ink, 'the ink button in the field, the DEMO badge on the phone'],
  [COLOR.vis, COLOR.inkSoft, 'the ink button in the field, on hover'],
  [COLOR.ink, COLOR.visWash, 'a callout'],
  [COLOR.alarm, COLOR.ground, 'a warning'],
  [COLOR.alarm, COLOR.sheet, 'the armed delete'],
  [COLOR.ink, COLOR.alarmWash, 'an error message'],
]

/** Marks and control edges need 3:1 against what is next to them. */
const UI: ReadonlyArray<readonly [string, string, string]> = [
  [COLOR.line, COLOR.ground, 'a field border, a secondary button'],
  [COLOR.line, COLOR.sheet, 'a field border on a panel, the off switch'],
  [COLOR.ink, COLOR.ground, 'the focus ring, outlines'],
  [COLOR.ink, COLOR.vis, 'the focus ring and the number tiles in the field'],
  [COLOR.vis, COLOR.ink, 'the knob of a switch that is on'],
  [COLOR.alarm, COLOR.sheet, 'the edge of the armed delete'],
  [COLOR.alarm, COLOR.alarmWash, 'the edge of an error message'],
  [COLOR.ink, COLOR.stripe, 'the lines of the reflective stripe'],
]

describe('the Hi-vis colours', () => {
  it.each(TEXT)('%s on %s (%s) reaches 4.5:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(UI)('%s next to %s (%s) reaches 3:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3)
  })

  it('keeps hi-vis a fill, never text on the ground, and no purple anywhere', () => {
    expect(contrast(COLOR.vis, COLOR.ground)).toBeLessThan(3)
    for (const hex of Object.values(COLOR)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      expect(b! > g! + 24 && r! > g! + 24, `${hex} is purple`).toBe(false)
    }
  })

  it('uses each colour from the tokens: the favicon and the image script draw with the same hex', () => {
    const favicon = readFileSync(resolve(APP, 'site/favicon.svg'), 'utf8')
    expect(favicon).toContain(`fill="${COLOR.vis}"`)
    expect(favicon).toContain(`fill="${COLOR.ink}"`)
    expect(readFileSync(resolve(APP, 'scripts/site-images.mjs'), 'utf8')).toContain(`FIELD = '${COLOR.vis}'`)
    for (const [name, hex] of Object.entries(COLOR)) expect(SHARED_CSS, name).toContain(hex)
  })
})

describe('the phone page style', () => {
  it('is put into index.html at its marker, before any script, by the Vite plugin', () => {
    const html = readFileSync(resolve(APP, 'index.html'), 'utf8')
    expect(html.split(STYLE_MARKER)).toHaveLength(2)
    const transform = sevStyle().transformIndexHtml as (html: string) => string
    const out = transform(html)
    expect(out).not.toContain(STYLE_MARKER)
    expect(out).toContain(`<style>\n${PHONE_CSS}</style>`)
    expect(out.indexOf('<style>')).toBeLessThan(out.indexOf('<script'))
    expect(PHONE_CSS.startsWith(SHARED_CSS)).toBe(true)
    // Pinch zoom stays allowed.
    expect(html).not.toMatch(/user-scalable=no|maximum-scale=1/)
  })

  it('loads its fonts from the app package, so the Even app needs no network for them', () => {
    for (const path of Object.values(FONT_FILES)) {
      expect(existsSync(resolve(APP, 'public', path.slice(1))), path).toBe(true)
      expect(SHARED_CSS).toContain(`url(${path})`)
    }
    for (const licence of ['LICENSE-barlow.txt', 'LICENSE-barlow-condensed.txt']) expect(existsSync(resolve(APP, 'public/fonts', licence)), licence).toBe(true)
  })

  it('stops all motion for reduced motion and keeps controls visible in forced colours', () => {
    expect(SHARED_CSS).toContain('@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important')
    expect(SHARED_CSS).toContain('@media (forced-colors:active)')
  })
})

describe('the files the public pages load', () => {
  it('match the files in the repository (run npm run site:assets after changing one)', () => {
    expect(Object.keys(SITE_ASSETS).sort()).toEqual(Object.keys(SITE_SOURCES).sort())
    for (const [path, asset] of Object.entries(SITE_ASSETS)) {
      const bytes = readFileSync(resolve(APP, asset.from))
      expect(asset.from, path).toBe(SITE_SOURCES[path])
      expect(createHash('sha256').update(bytes).digest('hex'), `${path} from ${asset.from}`).toBe(asset.sha256)
      expect(Buffer.from(asset.base64, 'base64').equals(bytes), path).toBe(true)
    }
  })

  it('cover every font, every lens frame in docs/screens the site shows, the icons, the social card and the phone capture', () => {
    const paths = Object.keys(SITE_ASSETS)
    for (const font of Object.values(FONT_FILES)) expect(paths).toContain(font)
    for (const frame of Object.values(FRAMES)) {
      expect(paths).toContain(`/lens/${frame.name}.png`)
      expect(frame.file.startsWith('docs/screens/'), frame.file).toBe(true)
      // A real 576 x 288 lens frame: the PNG header says so.
      const png = readFileSync(resolve(APP, frame.file))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], frame.file).toEqual([576, 288])
    }
    for (const path of ['/favicon.svg', '/apple-touch-icon.png', '/og.png', PHONE_SHOT.path]) expect(paths).toContain(path)
  })

  it('are served by the server with their type and their own strict policy, and nothing else is', async () => {
    const s = await setup()
    for (const [path, asset] of Object.entries(SITE_ASSETS)) {
      const res = await s.app.request(path)
      expect(res.status, path).toBe(200)
      expect(res.headers.get('content-type'), path).toBe(asset.type)
      expect(res.headers.get('cache-control'), path).toContain('max-age')
      expect(res.headers.get('content-security-policy'), path).toBe("default-src 'none'; style-src 'unsafe-inline'")
      expect(res.headers.get('x-content-type-options'), path).toBe('nosniff')
      expect(Buffer.from(await res.arrayBuffer()).toString('base64'), path).toBe(asset.base64)
    }
    for (const path of ['/lens/unknown.png', '/fonts/', '/favicon.ico', '/site/og.html', '/phone/setup.png']) {
      const res = await s.app.request(path)
      expect(res.status, path).toBe(404)
      expect(res.headers.get('content-type'), path).toMatch(/^application\/json/)
    }
  })
})

/** Every page a browser can open on the server, with the env of a deployed one. */
const PAGES = ['/', '/support', '/privacy', '/api/slack/connect?code=K7Q2MX', '/api/google/connect', '/api/slack/callback?error=access_denied&state=x']

describe('every page', () => {
  it('allows only this server fonts and images and no script, and links only files the server serves', async () => {
    const s = await setup({ ...FULL_ENV, SEV_SUPPORT_URL: 'https://example.test/sev/issues', SEV_README_URL: 'https://example.test/sev#readme' })
    expect(SITE_CSP).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'")
    for (const page of PAGES) {
      const res = await s.app.request(page)
      expect(res.headers.get('content-type'), page).toMatch(/^text\/html/)
      expect(res.headers.get('content-security-policy'), page).toBe(SITE_CSP)
      expect(res.headers.get('x-content-type-options'), page).toBe('nosniff')
      const html = await res.text()
      expect(html, page).not.toContain('<script')
      expect(html, page).not.toMatch(/\b20\d\d\b/)
      const local = [...html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)].map((m) => m[1]!).filter((p) => /\.(png|svg|webp|woff2)$/.test(p))
      expect(local.length, page).toBeGreaterThan(0)
      for (const path of local) expect(Object.keys(SITE_ASSETS), `${page} -> ${path}`).toContain(path)
      expect(html, page).not.toMatch(/(?:src|href)="https?:\/\/[^"]*\.(png|svg|webp|woff2|css|js)"/)
      // One h1, a skip link, the language, and every image with words for it.
      expect(html.match(/<h1[\s>]/g), page).toHaveLength(1)
      expect(html, page).toContain('<html lang="en">')
      expect(html, page).toContain('<a class="skip" href="#main">')
      for (const [, alt] of html.matchAll(/<img [^>]*alt="([^"]*)"/g)) expect(alt, page).not.toBe('')
    }
  })

  it('keep the policy through the Node adapter Vercel runs (a header added after the response is made is lost there)', async () => {
    const s = await setup()
    const server = createServer(handle(s.app))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      for (const page of PAGES) {
        const res = await fetch(`${base}${page}`)
        await res.arrayBuffer()
        expect(res.headers.get('content-security-policy'), page).toBe(SITE_CSP)
        expect(res.headers.get('x-content-type-options'), page).toBe('nosniff')
      }
      const font = await fetch(`${base}${FONT_FILES.regular}`)
      await font.arrayBuffer()
      expect(font.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'")
      expect(font.headers.get('content-type')).toBe('font/woff2')
    } finally {
      server.close()
    }
  })

  it('point link previews at the social card on the deployed server, and name the favicon', async () => {
    const html = await (await (await setup()).app.request('/')).text()
    expect(html).toContain(`<meta property="og:image" content="${PUBLIC_ORIGIN}/og.png">`)
    expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
    expect(html).toContain(`<meta name="theme-color" content="${COLOR.vis}">`)
  })
})

describe('the home page', () => {
  it('leads to the set-up section first, and links the Hub page as a beta', async () => {
    const html = await (await (await setup()).app.request('/')).text()
    const hero = html.slice(html.indexOf('<h1>'), html.indexOf('class="loop"'))
    expect(hero).toContain('<a class="button primary" href="#setup">Set it up</a>')
    expect(hero).toContain(`<a class="go" href="${HUB_URL}">On Even Hub (beta)</a>`)
    expect(hero.indexOf('href="#setup"')).toBeLessThan(hero.indexOf(HUB_URL))
    // Slack (Track 1) comes first: the lead names it before anything else Sev talks to.
    const lead = /<p class="lead">([^<]*)<\/p>/.exec(html)?.[1] ?? ''
    expect(lead).toContain('Slack')
    expect(lead).not.toMatch(/Google|Claude/)
  })

  it('shows only real lens frames, each captioned as a simulator capture in DEMO', async () => {
    const html = await (await (await setup()).app.request('/')).text()
    const frames = [...html.matchAll(/<img src="\/lens\/([\w-]+)\.png"[^>]*alt="([^"]*)"/g)]
    expect(frames.length).toBeGreaterThanOrEqual(LOOP.length + 5)
    for (const [, name, alt] of frames) {
      const frame = FRAMES[name as keyof typeof FRAMES]
      expect(frame, name).toBeDefined()
      expect(alt).toBe(frame!.alt.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
      expect(alt, name).toMatch(/^DEMO/)
    }
    const captions = [...html.matchAll(/<figure class="lens">[\s\S]*?<figcaption>([^<]*)<\/figcaption>/g)].map((m) => m[1]!)
    expect(captions.length).toBe(5)
    for (const caption of captions) expect(caption).toMatch(/^Simulator capture, DEMO: /)
    expect(html).toContain('Real captures from the Even Hub simulator')
  })

  it('has a pause control for the lens loop, and stands still on one frame with reduced motion', async () => {
    const html = await (await (await setup()).app.request('/')).text()
    expect(html).toContain('<input class="hold" id="hold" type="checkbox" aria-label="Pause the lens loop">')
    expect(html).toContain('<label class="pause" for="hold"')
    expect(html.match(/<img src="\/lens\/[\w-]+\.png" width="576" height="288" alt="[^"]*" class="still">/g)).toHaveLength(1)
    expect(html).toContain(`<img src="/lens/${LOOP[STILL]!.frame}.png" width="576" height="288"`)
    // Every animation lives inside the no-preference block; reduced motion hides the pause control.
    const motion = SITE_CSS.indexOf('@media (prefers-reduced-motion:no-preference){')
    expect(motion).toBeGreaterThan(-1)
    expect(SITE_CSS.slice(0, motion)).not.toMatch(/animation-name/)
    expect(SITE_CSS).toContain('@media (prefers-reduced-motion:reduce){.pause{display:none}}')
    expect(SITE_CSS).toContain('.hold:checked~.glass img')
  })

  it('says only numbers the code and the README hold', async () => {
    const html = await (await (await setup()).app.request('/')).text()
    // The confirm card's 700 ms, the card hold, the quiet page, the longest recording, the cadences.
    expect(html).toContain(`the first ${ARM_MS / 1000} seconds after the card appears`)
    expect(html).toContain(`A newer one waits up to ${HOLD_MS / 1000} seconds.`)
    expect(html).toContain(`After ${IDLE_MS / 1000} seconds without input`)
    expect(html).toContain(`at most ${LISTEN_S} seconds`)
    expect(html).toContain(`your cadence of ${CADENCES.slice(0, -1).join(', ')} or ${CADENCES.at(-1)} minutes`)
    expect(html).toContain(`never stay longer than ${MESSAGE_TTL_MS / 3_600_000} hours`)
    // The Claude eval: the measured file, the README's Measured table and the page agree.
    const measured = JSON.parse(readFileSync(resolve(APP, 'docs/measured/claude-eval.json'), 'utf8')) as { summary: { passed: number; total: number; p50Ms: number } }
    const { passed, total, p50Ms } = measured.summary
    const p50 = `${(p50Ms / 1000).toFixed(2)} s`
    expect(readFileSync(resolve(APP, 'README.md'), 'utf8')).toContain(`${passed} of ${total} pass; p50 ${p50}`)
    expect(html).toContain(`<strong>${passed} of ${total}</strong> spoken-update sentences passed the eval, with a median of ${p50}`)
  })
})
