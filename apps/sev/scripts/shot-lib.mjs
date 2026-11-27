// Headless Chrome over the DevTools protocol, for npm run shot:pages, shot:phone and site:images.
// Emulation.setDeviceMetricsOverride gives a true phone width (a plain --window-size keeps the
// layout at least 500 px wide). No Puppeteer or Playwright: Chrome and a WebSocket are enough.
// The same helper as Margin's (apps/risk/scripts/shot-lib.mjs).
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sleep } from '@headsup/core/scripts/lib/procs.mjs'

export const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** Starts headless Chrome on `debugPort` and connects to its first page. Await close() when done. */
export async function openChrome(debugPort) {
  const profile = mkdtempSync(join(tmpdir(), 'sev-chrome-'))
  const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' })
  const exited = new Promise((done) => chrome.once('exit', done))
  // Chrome may still write to its profile for a moment after the kill: wait for the exit, then retry.
  const close = async () => {
    chrome.kill('SIGKILL')
    await Promise.race([exited, sleep(2_000)])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  try {
    let target = null
    for (let i = 0; i < 60 && !target; i += 1) {
      await sleep(250)
      target = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
        .then((r) => r.json())
        .then((list) => list.find((t) => t.type === 'page'))
        .catch(() => null)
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
    return {
      send,
      close: async () => {
        ws.close()
        await close()
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}

/** Evaluates an expression in the page and returns its JSON-serialisable value. */
export async function evaluate(send, expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (exceptionDetails) throw new Error(`page script failed: ${exceptionDetails.text}`)
  return result.value
}

/** Waits until `expression` is truthy in the page, or throws after `timeoutMs`. */
export async function waitInPage(send, expression, what, timeoutMs = 15_000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (await evaluate(send, `Boolean(${expression})`).catch(() => false)) return
    await sleep(200)
  }
  throw new Error(`timed out waiting for ${what}`)
}

/** Sets the viewport (a phone is mobile with touch, a desktop is not), navigates, and lets fonts settle. */
export async function load(send, url, width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 600 })
  await send('Page.navigate', { url })
  await sleep(400)
  await waitInPage(send, 'document.readyState === "complete" && document.fonts.status === "loaded"', `${url} to load`)
}

/** The whole page as a PNG buffer, at the current width. */
export async function fullPage(send, width) {
  const metrics = await send('Page.getLayoutMetrics')
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.ceil(metrics.cssContentSize.height), scale: 1 } })
  return Buffer.from(data, 'base64')
}

/**
 * What every page must pass: the viewport is what was asked, nothing scrolls sideways, there is
 * an h1, and Sev's own faces (Barlow, Barlow Condensed) loaded rather than a fallback.
 */
export async function pageFacts(send) {
  return JSON.parse(
    await evaluate(
      send,
      'document.fonts.ready.then(() => JSON.stringify({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, h1: document.querySelector("h1")?.textContent ?? null, fonts: [...new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")))] }))',
    ),
  )
}

/** True when both of Sev's faces are among the loaded fonts. */
export const ownFaces = (fonts) => fonts.includes('Barlow') && fonts.includes('Barlow Condensed')
