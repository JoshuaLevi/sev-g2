// The glasses side of an app in one call: waits for the Even bridge, keeps a steady beat,
// renders the app's screens with the upgrade-or-rebuild renderer (paced to one text change per
// second, input shown at once), maps gestures, opens the system exit dialog on a double tap
// (review rule), and logs markers the simulator checks read.
//
// Page names and the gesture filter: a tap within 350 ms of a new page is dropped, and "new
// page" means the part of the name before the first "-" changed. Name pages "<kind>-<id>"
// (Work: chat-<id>, brief-<event>, confirm-<kind>): moving between two chats keeps the filter
// and stays an in-place upgrade, while the simulator log still gets a screen=<name> marker per
// chat. A different kind ("chat-1" -> "confirm-reply") counts as a new page.
import { waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { admit, initialFilter, mapHubEvent, markScreenChange, type Gesture, type GestureFilter, type MapOptions } from '../glasses/input'
import { bridgeMic, type MicPort } from '../glasses/mic'
import { createImageSource, type ImageSource } from '../glasses/images'
import { browserDeflate } from '../glasses/png'
import { createRenderer, type PaceOptions, type Renderer, type RenderOptions } from '../glasses/renderer'
import type { ScreenSpec } from '../screens/spec'
import { browserWorker, startHeartbeat } from './heartbeat'
import { createConsoleLogger, describeError, EXIT_MARKER, READY_MARKER, screenMarker, type Logger } from './log'
import { bridgeStore, type KeyValueStore } from './storage'
import { NATIVE_TIMERS_SNIPPET, startNativeTimer, type StartTimer } from './timers'

export { NATIVE_TIMERS_SNIPPET }

export interface GlassesApp {
  screen(now: number): ScreenSpec
  onGesture(gesture: Gesture, now: number): void
  /** Called on every beat (about once a second). */
  onTick?(now: number): void
  /**
   * Something else took the lens or gave it back: another app, the system menu, the exit dialog
   * (the shell reports its own double-tap dialog as "exit"). The simulator sends the menu as
   * FOREGROUND_ENTER and the exit dialog as FOREGROUND_EXIT. Never a gesture.
   */
  onForeground?(state: 'enter' | 'exit', now: number): void
}

export interface ShellContext {
  readonly bridge: EvenAppBridge
  readonly log: Logger
  readonly store: KeyValueStore
  readonly mic: MicPort
  readonly images: ImageSource
  readonly now: () => number
  /**
   * One-shot timer on the browser's own clock; returns its cancel function. Use it for polls,
   * frame animations and request timeouts: SDK 0.0.16 shadow timers stall without bridge traffic.
   */
  readonly startTimer: StartTimer
  /**
   * Draws the current screen soon; cheap when nothing changed. Texts are paced to one change per
   * second unless `immediate`: use that when a loading page gets its data, which is a new page.
   */
  requestRender(options?: RenderOptions): void
  /** Resolves once the current screen is on the glasses. */
  renderNow(): Promise<void>
}

export interface ShellOptions {
  /** Console prefix, for example "[work]". */
  readonly prefix: string
  readonly create: (ctx: ShellContext) => GlassesApp | Promise<GlassesApp>
  readonly beatMs?: number
  /** Text pacing: `priority` lists container names, most important first. `ms: 0` turns it off. */
  readonly pace?: PaceOptions
  /** Deliver a long press as holdStart and its release as holdEnd (off: both stay activity). */
  readonly holds?: boolean
}

type NativeWindow = { __nativeSetInterval?: (fn: () => void, ms: number) => unknown }

/** Pure part of the shell: gesture filtering, exit handling and render bookkeeping. Tested without a bridge. */
export function createDriver(app: GlassesApp, renderer: Renderer, log: Logger, now: () => number, options: MapOptions = {}) {
  let filter: GestureFilter = initialFilter
  let lastScreen = ''
  let paused = false
  let stopped = false

  /** `immediate` after a gesture: the answer to input is never paced. */
  function render(immediate = false): Promise<void> {
    if (paused || stopped) return Promise.resolve()
    const spec = app.screen(now())
    if (spec.name.split('-')[0] !== lastScreen.split('-')[0]) filter = markScreenChange(filter, now())
    return renderer
      .render(spec, { immediate })
      .then(() => {
        if (spec.name !== lastScreen) log.info(screenMarker(spec.name, ''))
        lastScreen = spec.name
      })
      .catch((e: unknown) => log.error(`render failed: ${describeError(e)}`))
  }

  function handle(event: EvenHubEvent): void {
    const gesture = mapHubEvent(event, options)
    if (!gesture || stopped) return
    if (gesture.type === 'exit') {
      stopped = true
      log.info('stopped by the system')
      return
    }
    const at = now()
    const verdict = admit(filter, gesture, at)
    filter = verdict.filter
    if (gesture.type === 'activity' && gesture.foreground) {
      app.onForeground?.(gesture.foreground, at)
      void render(true)
      return
    }
    if (!verdict.pass || gesture.type === 'activity') return
    paused = false
    if (gesture.type === 'doubleTap') {
      app.onForeground?.('exit', at)
      paused = true
      log.info(EXIT_MARKER)
      renderer.exitDialog().catch((e: unknown) => log.error(`exit dialog failed: ${describeError(e)}`))
      return
    }
    app.onGesture(gesture, at)
    void render(true)
  }

  function tick(): void {
    app.onTick?.(now())
    void render()
  }

  return { render, handle, tick }
}

export async function startShell(options: ShellOptions): Promise<void> {
  const log = createConsoleLogger(options.prefix)
  const bridge = await waitForEvenAppBridge()
  const images = createImageSource(browserDeflate())
  const renderer = createRenderer({ bridge, log, loadImage: (key) => images.load(key), startTimer: startNativeTimer, pace: options.pace })
  let driver: ReturnType<typeof createDriver> | null = null
  const ctx: ShellContext = {
    bridge,
    log,
    store: bridgeStore(bridge),
    mic: bridgeMic(bridge),
    images,
    now: Date.now,
    startTimer: startNativeTimer,
    requestRender: (options) => void driver?.render(options?.immediate ?? false),
    renderNow: () => driver?.render() ?? Promise.resolve(),
  }
  const app = await options.create(ctx)
  driver = createDriver(app, renderer, log, Date.now, { holds: options.holds ?? false })
  bridge.onEvenHubEvent((event) => driver!.handle(event))
  await driver.render()
  log.info(READY_MARKER)
  const native = (window as unknown as NativeWindow).__nativeSetInterval
  startHeartbeat(() => driver!.tick(), options.beatMs ?? 1000, { createWorker: browserWorker, nativeSetInterval: native, shadowSetInterval: (fn, ms) => setInterval(fn, ms), now: () => performance.now() })
}
