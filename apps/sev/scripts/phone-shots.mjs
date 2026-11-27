// npm run shot:phone: the phone page (src/phone/page.ts) at a true 390 px phone width, in headless
// Chrome (scripts/shot-lib.mjs), in the states a wearer meets:
//   demo/verify/phone-access-390.png       a new device on a server with an access code: Access code, Unlock
//   demo/verify/phone-setup-390.png        after Unlock and a tap on Connect Slack: the code and the sign-in link
//   demo/verify/phone-demo-390.png         DEMO (?demo=1): Slack and Google connected, every setting, the switches
//   demo/verify/phone-demo-delete-390.png  DEMO after one tap on Delete my data: the armed second tap
// It starts its own server (SERVER_PORT, default 8898; no .env, a temporary store, throwaway values
// shaped like production's, none printed) and Vite (WEB_PORT, default 5297) pointed at it. Fails
// when a state scrolls sideways or Sev's own fonts did not load.
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { portInUse, setProjectRoot, startCommand, stopAll, waitFor } from '@headsup/core/scripts/lib/procs.mjs'
import { evaluate, fullPage, load, openChrome, ownFaces, pageFacts, waitInPage } from './shot-lib.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
setProjectRoot(ROOT)
const SERVER = Number(process.env.SERVER_PORT ?? 8898)
const WEB = Number(process.env.WEB_PORT ?? 5297)
const DEBUG = Number(process.env.CHROME_DEBUG_PORT ?? 9438)
const OUT = resolve(ROOT, 'demo/verify')
/** SHOT_WIDTH=320 checks the narrowest phone; the files then end in -320. */
const WIDTH = Number(process.env.SHOT_WIDTH ?? 390)
const named = (name) => (WIDTH === 390 ? name : name.replace(/-390$/, `-${WIDTH}`))

/** A section's heading text, as the page draws it ("1 · Slack" keeps its words). */
const heading = (words) => `[...document.querySelectorAll("section h2")].some((h) => h.textContent.includes(${JSON.stringify(words)}))`
const click = (label) => `[...document.querySelectorAll("button, a.button")].find((b) => b.textContent === ${JSON.stringify(label)})?.click()`

async function main() {
  mkdirSync(OUT, { recursive: true })
  for (const port of [SERVER, WEB, DEBUG]) if (await portInUse(port)) throw new Error(`port ${port} is in use`)
  const kvDir = mkdtempSync(join(tmpdir(), 'sev-phone-kv-'))
  const accessCode = `shot-${randomBytes(12).toString('hex')}`
  try {
    const env = {
      PORT: String(SERVER),
      SEV_SKIP_DOTENV: '1',
      KV_PATH: join(kvDir, 'kv.json'),
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      PUBLIC_URL: 'https://sev.example.org',
      ACCESS_CODE: accessCode,
      SEV_TOKEN_KEY: randomBytes(32).toString('base64'),
      SLACK_CLIENT_ID: '1234567890123.1234567890123',
      SLACK_CLIENT_SECRET: 'phone-shots-not-a-secret',
      SLACK_SIGNING_SECRET: 'phone-shots-not-a-secret',
      GOOGLE_CLIENT_ID: 'phone-shots.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'phone-shots-not-a-secret',
      OPENROUTER_API_KEY: '',
    }
    const server = startCommand('server', process.execPath, ['--import', 'tsx', 'server/dev.ts'], env)
    await waitFor('server', async () => (await fetch(`http://127.0.0.1:${SERVER}/api/health`)).ok, 30_000, server)
    const vite = resolve(dirname(createRequire(resolve(ROOT, 'package.json')).resolve('vite/package.json')), 'bin/vite.js')
    const web = startCommand('dev server', process.execPath, [vite, '--port', String(WEB), '--strictPort'], { VITE_API_URL: `http://localhost:${SERVER}` })
    await waitFor('dev server', async () => (await fetch(`http://localhost:${WEB}/`)).ok, 30_000, web)

    const chrome = await openChrome(DEBUG)
    let failed = 0
    const shoot = async (shot, what) => {
      const name = named(shot)
      const m = await pageFacts(chrome.send)
      writeFileSync(resolve(OUT, `${name}.png`), await fullPage(chrome.send, WIDTH))
      const fonts = ownFaces(m.fonts)
      const ok = m.inner === WIDTH && m.scroll <= WIDTH && fonts
      if (!ok) failed += 1
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: document ${m.scroll} px wide, fonts ${fonts ? 'loaded' : `MISSING (${m.fonts.join(', ')})`} -> demo/verify/${name}.png`)
    }
    try {
      await load(chrome.send, `http://localhost:${WEB}/?phone=1`, WIDTH, 844)
      await waitInPage(chrome.send, heading('Access code'), 'the access code section')
      await shoot('phone-access-390', 'a new device: the access code')

      // The throwaway code goes in the way a wearer types it; it is never printed.
      await evaluate(chrome.send, `(() => { const input = document.querySelector('input[placeholder="Access code"]'); input.value = ${JSON.stringify(accessCode)}; ${click('Unlock')} })()`)
      await waitInPage(chrome.send, heading('Slack'), 'the Slack section after Unlock')
      await evaluate(chrome.send, click('Connect Slack'))
      await waitInPage(chrome.send, 'document.querySelector("code.code")', 'the sign-in code')
      await evaluate(chrome.send, 'document.activeElement?.blur()')
      await shoot('phone-setup-390', 'unlocked, Connect Slack tapped: the code and the sign-in link')

      await load(chrome.send, `http://localhost:${WEB}/?demo=1`, WIDTH, 844)
      await waitInPage(chrome.send, heading('What Sev keeps'), 'the DEMO page')
      await shoot('phone-demo-390', 'DEMO: connected, every setting')
      await evaluate(chrome.send, click('Delete my data'))
      await waitInPage(chrome.send, 'document.querySelector("button.armed")', 'the armed delete')
      await evaluate(chrome.send, 'document.activeElement?.blur()')
      await shoot('phone-demo-delete-390', 'DEMO: Delete my data armed')
    } finally {
      await chrome.close()
    }
    if (failed > 0) throw new Error(`${failed} state(s) scroll sideways or miss a font`)
    console.log(`shot:phone passed: no horizontal scroll at ${WIDTH} px, Barlow and Barlow Condensed loaded`)
  } finally {
    rmSync(kvDir, { recursive: true, force: true })
  }
}

main()
  .catch((error) => {
    console.error(`shot:phone FAILED: ${error.message}`)
    process.exitCode = 1
  })
  .finally(stopAll)
