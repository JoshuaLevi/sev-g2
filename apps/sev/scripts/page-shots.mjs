// npm run shot:pages: the public pages (/, /support, /privacy) at a true 390 px phone width, in
// headless Chrome over the DevTools protocol (Emulation.setDeviceMetricsOverride: a plain
// --window-size keeps the layout at least 500 px wide). Writes demo/verify/page-*.png and fails
// when a page scrolls sideways (document width over 390 px).
// PAGES_BASE=https://... checks a deployed server; by default a local server on SERVER_PORT
// (default 8897) without .env and with its own store: these pages show nothing from the
// environment except links. The same approach as Margin's page check (apps/risk).
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { portInUse, setProjectRoot, sleep, startCommand, stopAll, waitFor } from '@headsup/core/scripts/lib/procs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
setProjectRoot(ROOT)
const SERVER = Number(process.env.SERVER_PORT ?? 8897)
const DEBUG = Number(process.env.CHROME_DEBUG_PORT ?? 9437)
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = process.env.PAGES_BASE?.trim().replace(/\/$/, '') || null
const OUT = resolve(ROOT, 'demo/verify')
const WIDTH = 390
const PAGES = [['/', 'page-home'], ['/support', 'page-support'], ['/privacy', 'page-privacy']]

async function main() {
  mkdirSync(OUT, { recursive: true })
  for (const port of [DEBUG, ...(BASE ? [] : [SERVER])]) if (await portInUse(port)) throw new Error(`port ${port} is in use`)
  let base = BASE
  if (!base) {
    // The links are examples, so the pages show every slot filled.
    const env = { PORT: String(SERVER), SEV_SKIP_DOTENV: '1', KV_PATH: join(ROOT, '.data', 'page-shots-kv.json'), SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', SEV_SUPPORT_URL: 'https://github.com/example/sev/issues', SEV_README_URL: 'https://github.com/example/sev#readme', SEV_SETUP_VIDEO_URL: 'https://example.org/sev-setup.mp4' }
    const server = startCommand('server', process.execPath, ['--import', 'tsx', 'server/dev.ts'], env)
    await waitFor('server', async () => (await fetch(`http://127.0.0.1:${SERVER}/api/health`)).ok, 30_000, server)
    base = `http://127.0.0.1:${SERVER}`
  }
  const profile = mkdtempSync(join(tmpdir(), 'sev-chrome-'))
  const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${DEBUG}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
  let failed = 0
  try {
    let target = null
    for (let i = 0; i < 60 && !target; i += 1) {
      await sleep(250)
      target = await fetch(`http://127.0.0.1:${DEBUG}/json/list`).then((r) => r.json()).then((list) => list.find((t) => t.type === 'page')).catch(() => null)
    }
    if (!target) throw new Error('headless Chrome did not open a page')
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((done, fail) => ((ws.onopen = done), (ws.onerror = fail)))
    let id = 0
    const pending = new Map()
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data))
      if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg)
    }
    const send = (method, params = {}) =>
      new Promise((done, fail) => {
        id += 1
        pending.set(id, (msg) => (msg.error ? fail(new Error(`${method}: ${msg.error.message}`)) : done(msg.result)))
        ws.send(JSON.stringify({ id, method, params }))
      })
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true })
    for (const [path, name] of PAGES) {
      await send('Page.navigate', { url: `${base}${path}` })
      await sleep(1500)
      const { result } = await send('Runtime.evaluate', { expression: 'JSON.stringify({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, h1: document.querySelector("h1")?.textContent ?? null })', returnByValue: true })
      const m = JSON.parse(result.value)
      const metrics = await send('Page.getLayoutMetrics')
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height: Math.ceil(metrics.cssContentSize.height), scale: 1 } })
      writeFileSync(resolve(OUT, `${name}.png`), Buffer.from(data, 'base64'))
      const ok = m.inner === WIDTH && m.scroll <= WIDTH && m.h1
      if (!ok) failed += 1
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${path}: viewport ${m.inner} px, document ${m.scroll} px wide, h1 "${m.h1}" -> demo/verify/${name}.png`)
    }
    ws.close()
  } finally {
    chrome.kill('SIGKILL')
    rmSync(profile, { recursive: true, force: true })
  }
  if (failed > 0) throw new Error(`${failed} page(s) scroll sideways at ${WIDTH} px`)
  console.log(`shot:pages passed: no horizontal scroll at ${WIDTH} px`)
}

main()
  .catch((error) => {
    console.error(`shot:pages FAILED: ${error.message}`)
    process.exitCode = 1
  })
  .finally(stopAll)
