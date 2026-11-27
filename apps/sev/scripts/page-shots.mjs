// npm run shot:pages: the public pages (/, /support, /privacy) and the sign-in pages (the Slack
// and Google code forms, and a result page) at a true 390 px phone width and at 1440 px, full
// length, in headless Chrome (scripts/shot-lib.mjs). Writes demo/verify/page-<name>-<width>.png
// and fails when a page scrolls sideways, has no h1, or did not load Sev's own fonts.
// PAGES_BASE=https://... checks a deployed server; by default a local server on SERVER_PORT
// (default 8897) without .env and with throwaway values shaped like production's (none is a real
// secret), so /privacy says the sign-ins are encrypted and both sign-in forms show, as they do on
// the deployed server. Its store is a temporary file: a shot never touches real keys or data.
// SHOT_WIDTHS=390 shoots one width.
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { portInUse, setProjectRoot, startCommand, stopAll, waitFor } from '@headsup/core/scripts/lib/procs.mjs'
import { fullPage, load, openChrome, ownFaces, pageFacts } from './shot-lib.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
setProjectRoot(ROOT)
const SERVER = Number(process.env.SERVER_PORT ?? 8897)
const DEBUG = Number(process.env.CHROME_DEBUG_PORT ?? 9437)
const BASE = process.env.PAGES_BASE?.trim().replace(/\/$/, '') || null
const OUT = resolve(ROOT, 'demo/verify')
const WIDTHS = (process.env.SHOT_WIDTHS ?? '390,1440').split(',').map(Number).filter((w) => w >= 320)
const PAGES = [
  ['/', 'page-home'],
  ['/support', 'page-support'],
  ['/privacy', 'page-privacy'],
  ['/api/slack/connect?code=K7Q2MX', 'page-connect-slack'],
  ['/api/google/connect?code=K7Q2MX', 'page-connect-google'],
  ['/api/slack/callback?error=access_denied&state=page-shots', 'page-connect-result'],
]

/** Throwaway values shaped like production's, made here and never printed. */
function shotEnv(kvDir) {
  return {
    PORT: String(SERVER),
    SEV_SKIP_DOTENV: '1',
    KV_PATH: join(kvDir, 'kv.json'),
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    PUBLIC_URL: 'https://sev.example.org',
    ACCESS_CODE: `shot-${randomBytes(12).toString('hex')}`,
    SEV_TOKEN_KEY: randomBytes(32).toString('base64'),
    SLACK_CLIENT_ID: '1234567890123.1234567890123',
    SLACK_CLIENT_SECRET: 'page-shots-not-a-secret',
    SLACK_SIGNING_SECRET: 'page-shots-not-a-secret',
    GOOGLE_CLIENT_ID: 'page-shots.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'page-shots-not-a-secret',
    OPENROUTER_API_KEY: '',
    PRIVACY_CONTACT: 'privacy@example.org',
    SEV_SUPPORT_URL: 'https://github.com/example/sev/issues',
    SEV_README_URL: 'https://github.com/example/sev#readme',
    SEV_SETUP_VIDEO_URL: 'https://video.example.org/sev-setup',
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  for (const port of [DEBUG, ...(BASE ? [] : [SERVER])]) if (await portInUse(port)) throw new Error(`port ${port} is in use`)
  let base = BASE
  const kvDir = mkdtempSync(join(tmpdir(), 'sev-shots-kv-'))
  try {
    if (!base) {
      const server = startCommand('server', process.execPath, ['--import', 'tsx', 'server/dev.ts'], shotEnv(kvDir))
      await waitFor('server', async () => (await fetch(`http://127.0.0.1:${SERVER}/api/health`)).ok, 30_000, server)
      base = `http://127.0.0.1:${SERVER}`
    }
    const chrome = await openChrome(DEBUG)
    let failed = 0
    try {
      for (const width of WIDTHS) {
        for (const [path, name] of PAGES) {
          await load(chrome.send, `${base}${path}`, width, width < 600 ? 844 : 900)
          const m = await pageFacts(chrome.send)
          const file = `${name}-${width}.png`
          writeFileSync(resolve(OUT, file), await fullPage(chrome.send, width))
          const fonts = ownFaces(m.fonts)
          const ok = m.inner === width && m.scroll <= width && Boolean(m.h1) && fonts
          if (!ok) failed += 1
          console.log(`${ok ? 'ok  ' : 'FAIL'} ${path} at ${width}: document ${m.scroll} px wide, fonts ${fonts ? 'loaded' : `MISSING (${m.fonts.join(', ')})`}, h1 "${m.h1}" -> demo/verify/${file}`)
        }
      }
    } finally {
      await chrome.close()
    }
    if (failed > 0) throw new Error(`${failed} page shot(s) scroll sideways, have no h1 or miss a font`)
    console.log(`shot:pages passed: no horizontal scroll at ${WIDTHS.join(' and ')} px, Barlow and Barlow Condensed loaded`)
  } finally {
    rmSync(kvDir, { recursive: true, force: true })
  }
}

main()
  .catch((error) => {
    console.error(`shot:pages FAILED: ${error.message}`)
    process.exitCode = 1
  })
  .finally(stopAll)
