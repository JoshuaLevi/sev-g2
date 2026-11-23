// Sev: glasses entry. The shell (packages/core) handles the bridge, the beat, gestures, the
// exit dialog and text pacing (one text change per second; answers to input go at once); this
// file picks the backend (the Sev server, or DEMO with ?demo=1), builds the lens controller
// and mounts the phone page in the same WebView.
import { withRingImages } from '@headsup/core/art/ring'
import { startShell } from '@headsup/core/app/shell'
import { sleepNative, startNativeInterval } from '@headsup/core/app/timers'
import type { KeyValueStore } from '@headsup/core/app/storage'
import { connectApi, type Api } from './api'
import { micCapture, scriptedCapture } from './app/capture'
import { createController } from './app/controller'
import { httpBackend, type SevBackend } from './backend'
import { LOG_PREFIX } from './config'
import { createDemoBackend } from './demo/backend'
import { mountPhonePage, REFRESH_MS } from './phone/page'

const params = new URLSearchParams(location.search)
const demo = params.get('demo') === '1'

/** Registers with the server on first use and again after a failure, so a server that is down at launch is retried. */
function lazyApi(connect: () => Promise<Api>): Api {
  let pending: Promise<Api> | null = null
  const api = (): Promise<Api> => {
    pending ??= connect().catch((error: unknown) => {
      pending = null
      throw error
    })
    return pending
  }
  return {
    get: async (path) => (await api()).get(path),
    post: async (path, body) => (await api()).post(path, body),
    put: async (path, body) => (await api()).put(path, body),
    del: async (path) => (await api()).del(path),
    upload: async (path, bytes, type) => (await api()).upload(path, bytes, type),
    bytes: async (path) => (await api()).bytes(path),
  }
}

function mountPhone(backend: SevBackend): void {
  const root = document.getElementById('app')
  if (!root) return
  const phone = mountPhonePage(root, backend, Date.now)
  startNativeInterval(() => {
    if (document.visibilityState === 'visible') void phone.refresh()
  }, REFRESH_MS)
}

/** ?phone=1: the phone page alone in a normal browser (its own device, secret in this browser). */
function browserStore(): KeyValueStore {
  return {
    get: async (key) => {
      try {
        return localStorage.getItem(`sev.${key}`)
      } catch {
        return null
      }
    },
    set: async (key, value) => {
      try {
        localStorage.setItem(`sev.${key}`, value)
      } catch {
        // Private browsing: this tab is a new device next time.
      }
    },
  }
}

// DEMO needs no bridge for the phone page, so it shows at once (also in a plain browser).
const demoBackend = demo ? createDemoBackend(Date.now, sleepNative) : null
if (demoBackend) mountPhone(demoBackend)

if (!demo && params.get('phone') === '1') mountPhone(httpBackend(lazyApi(() => connectApi(browserStore()))))
else
  void startShell({
    prefix: LOG_PREFIX,
    // Hold and speak, release to finish (a hold right after a tap stays the system menu).
    holds: true,
    pace: { priority: ['msg', 'opt', 'body', 'title', 'choice', 'state', 'head', 'next', 'who', 'dots', 'note', 'fresh', 'corner', 'dest', 'hint'] },
    create: async (ctx) => {
      const backend: SevBackend = demoBackend ?? httpBackend(lazyApi(() => connectApi(ctx.store)))
      ctx.log.info(demo ? 'mode=demo' : 'mode=live')
      const controller = createController({
        backend,
        capture: (mode) => (demoBackend ? scriptedCapture(demoBackend.spoken(mode)) : micCapture(ctx.mic)),
        log: ctx.log,
        later: ctx.startTimer,
        requestRender: ctx.requestRender,
        rendered: ctx.renderNow,
        now: ctx.now,
      })
      if (!demoBackend) mountPhone(backend)
      // Wait briefly for the first answer so the first page is the real one, not a loading page.
      await Promise.race([controller.boot(), sleepNative(2500)])
      // The cadence ring is drawn on demand from its key (at most one new image a minute).
      return { ...controller, screen: (now: number) => withRingImages(ctx.images, controller.screen(now)) }
    },
  })
