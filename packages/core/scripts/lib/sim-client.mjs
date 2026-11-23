// HTTP client for the simulator automation API (evenhub-simulator --automation-port).
import { sleep } from './procs.mjs'


/** How often a wait nudges the simulator with a no-op long press (see waitForMarker). */
const NUDGE_MS = 4000

/** `prefix` is the app's console prefix, for example "[work]"; markers are matched after it. */
export function createSimClient(baseUrl, { prefix = '[app]' } = {}) {
  const APP_PREFIX = prefix
  /** Every console entry seen so far, in order. */
  const seen = []
  let sinceId = -1

  async function request(path, init) {
    const response = await fetch(`${baseUrl}${path}`, init)
    if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${path} -> ${response.status} ${await response.text()}`)
    return response
  }

  async function poll() {
    const query = sinceId < 0 ? '' : `?since_id=${sinceId}`
    const { entries } = await (await request(`/api/console${query}`)).json()
    const fresh = entries.filter(entry => entry.id > sinceId)
    fresh.forEach(entry => (sinceId = Math.max(sinceId, entry.id)))
    seen.push(...fresh)
    return fresh
  }

  return {
    seen,
    poll,
    ping: async () => (await (await request('/api/ping')).text()).includes('pong'),
    input: action => request('/api/input', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }),
    screenshot: async () => Buffer.from(await (await request('/api/screenshot/glasses')).arrayBuffer()),

    /** Index into `seen`: markers are only matched after this point. */
    mark: () => seen.length,

    /** Waits for an app log line (after `from`) that contains `marker`. Returns the entry. */
    async waitForMarker(marker, timeoutMs, from = 0) {
      const deadline = Date.now() + timeoutMs
      let nudged = Date.now()
      for (;;) {
        // WebKit freezes the page while the Mac screen is locked unless input arrives. A long
        // press and its release reach an app as "activity" (or, for an app that asked for holds,
        // as a hold far shorter than any it acts on), so it keeps the page running without
        // changing what the app does. The release goes too: a real press always ends.
        if (Date.now() - nudged > NUDGE_MS) {
          nudged = Date.now()
          await this.input('long_press').catch(() => undefined)
          await this.input('long_press_release').catch(() => undefined)
        }
        await poll()
        const hit = seen.slice(from).find(entry => entry.message.includes(`${APP_PREFIX} ${marker}`))
        if (hit) return hit
        if (Date.now() > deadline) throw new Error(`no "${marker}" in the console within ${timeoutMs} ms`)
        await sleep(150)
      }
    },

    /**
     * Waits for exactly this page: "screen=session " with the trailing space, so "session" does
     * not also match "session-alert". Page names are logged as screen=<name> <detail>.
     */
    waitForScreen(name, timeoutMs, from = 0) {
      return this.waitForMarker(`screen=${name} `, timeoutMs, from)
    },

    /** The app's last console lines, for a failure message: where did the walk go off track? */
    appLines(count = 25) {
      return seen
        .filter(entry => String(entry.message).includes(APP_PREFIX))
        .slice(-count)
        .map(entry => `  ${entry.level}: ${entry.message}`)
    },

    /** Console entries that must fail the run: errors, uncaught exceptions, rejections, app warnings. */
    problems() {
      return seen.filter(entry => {
        const message = String(entry.message)
        if (entry.level === 'error' || /\[uncaught\]|unhandled/i.test(message)) return true
        return entry.level === 'warn' && message.includes(APP_PREFIX)
      })
    },
  }
}
