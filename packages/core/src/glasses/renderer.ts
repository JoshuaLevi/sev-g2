// The only module that writes to the glasses.
//   first page              -> createStartUpPageContainer (once), rebuild as fallback
//   texts or brightness     -> textContainerUpgrade (fast, no flicker)
//   only an image key       -> updateImageRawData (animation frames)
//   anything else, or menu  -> rebuildPageContainer
// All bridge calls run one at a time. When pages pile up while a call is in
// flight, only the newest pending page is applied: a countdown never lags
// behind a queue of stale frames.
// Pacing: at most one text container changes per second (BUILD-RULES: two texts changing
// every second stalled the bridge while a menu was open). When one update changes several
// texts, the one that waited longest goes first (ties: the priority list, then page order),
// the rest follow on later beats. Input (`immediate`), new pages and new page names are
// never paced: what the wearer does shows at once.
import { ImageRawDataUpdateResult, StartUpPageCreateResult } from '@evenrealities/even_hub_sdk'
import { describeError, type Logger } from '../app/log'
import { validateSpec } from '../screens/limits'
import type { ImageSpec, ScreenSpec, TextSpec } from '../screens/spec'
import type { BridgePort } from './bridge-port'
import { toImageUpdate, toRebuildPage, toStartUpPage, toTextUpgrade } from './sdk-page'

/** Exit with the system confirmation dialog. Mode 0 (silent) fails store review on a root page. */
const EXIT_WITH_DIALOG = 1

export type UpdatePlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'upgrade'; readonly texts: readonly TextSpec[]; readonly images: readonly ImageSpec[] }
  | { readonly kind: 'rebuild' }

export interface RenderOptions {
  /** Skip pacing: the page answers a gesture. */
  readonly immediate?: boolean
}

export interface Renderer {
  /** Resolves once this page (or a newer one) is on the glasses; a paced page may still owe texts, sent on later beats. */
  render(spec: ScreenSpec, options?: RenderOptions): Promise<void>
  exitDialog(): Promise<void>
}

export interface PaceOptions {
  /** Least time between two paced text upgrades. 0 turns pacing off. Default 1000. */
  readonly ms?: number
  /** Text container names, most important first; names not listed follow in page order. */
  readonly priority?: readonly string[]
}

export interface RendererDeps {
  readonly bridge: BridgePort
  readonly log: Logger
  /** Encoded image bytes (PNG) for an image key. */
  readonly loadImage: (key: string) => Promise<Uint8Array>
  /** Per-call limits; a host answer that never comes must not freeze the queue. */
  readonly timeouts?: Partial<Record<'text' | 'page' | 'image', number>>
  /**
   * Starts a one-shot timer and returns its cancel function. SDK 0.0.16 replaces setTimeout with
   * host-driven shadow timers that stall without bridge traffic, exactly when a call hangs, so
   * main.ts passes the browser's own setTimeout saved in index.html before the SDK loads.
   */
  readonly startTimer?: (fn: () => void, ms: number) => () => void
  readonly pace?: PaceOptions
  /** Clock for pacing. Default Date.now. */
  readonly now?: () => number
}

const defaultTimer = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms)
  return () => clearTimeout(id)
}

export const DEFAULT_TIMEOUTS = { text: 2500, page: 4000, image: 5000 } as const
export const DEFAULT_PACE_MS = 1000
const SLOW_CALL_MS = 1500

/** A bridge call that got no answer in time. The page state on the glasses is then unknown. */
export class BridgeTimeout extends Error {}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The page without the parts that can change in place. */
function skeleton(spec: ScreenSpec): unknown {
  return {
    ...spec,
    name: '',
    containers: spec.containers.map((c) => {
      if (c.kind === 'text') return { ...c, content: '', brightness: 0 }
      if (c.kind === 'image') return { ...c, imageKey: '' }
      return c
    }),
  }
}

/** Pure: the cheapest set of bridge calls that turns `prev` into `next`. */
export function planUpdate(prev: ScreenSpec, next: ScreenSpec): UpdatePlan {
  if (same({ ...prev, name: '' }, { ...next, name: '' })) return { kind: 'none' }
  if (!same(skeleton(prev), skeleton(next))) return { kind: 'rebuild' }
  const changed = next.containers.filter((c, i) => !same(c, prev.containers[i]))
  return {
    kind: 'upgrade',
    texts: changed.filter((c): c is TextSpec => c.kind === 'text'),
    images: changed.filter((c): c is ImageSpec => c.kind === 'image'),
  }
}

type Job = { kind: 'render'; spec: ScreenSpec; immediate: boolean; waiters: Array<{ resolve: () => void; reject: (e: unknown) => void }> } | { kind: 'exit'; resolve: () => void; reject: (e: unknown) => void }

/** Pure: `next` with every changed text except `keep` left as it is in `prev` (same skeleton). */
export function holdTexts(prev: ScreenSpec, next: ScreenSpec, keep: string): ScreenSpec {
  return { ...next, containers: next.containers.map((c, i) => (c.kind === 'text' && c.name !== keep ? (prev.containers[i] ?? c) : c)) }
}

export function createRenderer({ bridge, log, loadImage, timeouts, startTimer = defaultTimer, pace = {}, now = Date.now }: RendererDeps): Renderer {
  /** What is really on the glasses. Only advanced after the host accepted a page. */
  let applied: ScreenSpec | null = null
  const limit = { ...DEFAULT_TIMEOUTS, ...timeouts }
  const paceMs = pace.ms ?? DEFAULT_PACE_MS
  const priority = pace.priority ?? []
  /** How much earlier than `paceMs` the next text may go: 15 %, so one change per beat still holds. */
  const paceSlack = Math.round(paceMs * 0.15)
  /** When the last paced or unpaced text upgrade went out. */
  let lastTextAt = -Infinity
  /** Since when each changed text has waited for its turn, by container name. */
  const waiting = new Map<string, number>()
  /** The newest page asked for, redrawn by the follow-up timer so held texts arrive without a new render call. */
  let latest: ScreenSpec | null = null
  let followUp: (() => void) | null = null

  function timed<T>(label: string, kind: keyof typeof DEFAULT_TIMEOUTS, call: Promise<T>): Promise<T> {
    const started = Date.now()
    let cancel: () => void = () => undefined
    const timeout = new Promise<never>((_, reject) => {
      cancel = startTimer(() => reject(new BridgeTimeout(`${label} got no answer in ${limit[kind]} ms`)), limit[kind])
    })
    return Promise.race([call, timeout]).then(
      (value) => {
        cancel()
        const took = Date.now() - started
        if (took > SLOW_CALL_MS) log.info(`slow bridge call ${label} ${took} ms`)
        return value
      },
      (error: unknown) => {
        cancel()
        throw error
      },
    )
  }
  const queue: Job[] = []
  let pumping = false

  async function pushImage(image: ImageSpec): Promise<void> {
    try {
      const bytes = await loadImage(image.imageKey)
      const result = await timed('updateImageRawData', 'image', bridge.updateImageRawData(toImageUpdate(image, bytes)))
      if (result !== ImageRawDataUpdateResult.success) log.warn(`image "${image.name}" (${image.imageKey}): ${result}`)
    } catch (error: unknown) {
      // The texts carry the meaning; a missing frame never blocks the flow.
      if (error instanceof BridgeTimeout) throw error
      log.warn(`image "${image.name}" skipped: ${describeError(error)}`)
    }
  }

  async function pushImages(images: readonly ImageSpec[]): Promise<void> {
    for (const image of images) await pushImage(image)
  }

  const imagesOf = (spec: ScreenSpec): ImageSpec[] => spec.containers.filter((c): c is ImageSpec => c.kind === 'image')

  async function rebuild(spec: ScreenSpec): Promise<void> {
    const ok = await timed('rebuildPageContainer', 'page', bridge.rebuildPageContainer(toRebuildPage(spec)))
    if (!ok) throw new Error(`rebuildPageContainer refused page "${spec.name}"`)
    applied = spec
    await pushImages(imagesOf(spec))
  }

  async function create(spec: ScreenSpec): Promise<void> {
    const result = await timed('createStartUpPageContainer', 'page', bridge.createStartUpPageContainer(toStartUpPage(spec)))
    if (result === StartUpPageCreateResult.success) {
      applied = spec
      return pushImages(imagesOf(spec))
    }
    // After a WebView reload the startup page already exists and create is refused:
    // take it over with a rebuild so the wearer never sees a dead screen.
    log.warn(`createStartUpPageContainer returned code ${result}, trying rebuildPageContainer`)
    const ok = await timed('rebuildPageContainer', 'page', bridge.rebuildPageContainer(toRebuildPage(spec)))
    if (!ok) throw new Error(`createStartUpPageContainer failed with code ${result} and the rebuild fallback was refused`)
    applied = spec
    await pushImages(imagesOf(spec))
  }

  async function upgrade(spec: ScreenSpec, texts: readonly TextSpec[], images: readonly ImageSpec[]): Promise<void> {
    for (const t of texts) {
      if (!(await timed('textContainerUpgrade', 'text', bridge.textContainerUpgrade(toTextUpgrade(t))))) {
        log.warn(`textContainerUpgrade refused "${t.name}", rebuilding instead`)
        return rebuild(spec)
      }
    }
    applied = spec
    await pushImages(images)
  }

  function scheduleFollowUp(ms: number): void {
    if (followUp) return
    followUp = startTimer(() => {
      followUp = null
      if (latest) void render(latest, false).catch(() => undefined)
    }, Math.max(0, ms))
  }

  const rank = (name: string): number => {
    const i = priority.indexOf(name)
    return i < 0 ? priority.length : i
  }

  /** One text now (the one that waited longest), the others on later beats. */
  async function pacedUpgrade(prev: ScreenSpec, spec: ScreenSpec, texts: readonly TextSpec[], images: readonly ImageSpec[]): Promise<void> {
    const at = now()
    for (const name of [...waiting.keys()]) if (!texts.some((t) => t.name === name)) waiting.delete(name)
    for (const t of texts) if (!waiting.has(t.name)) waiting.set(t.name, at)
    // Heartbeat renders arrive about once a second but a little early or late, and the follow-up
    // timer can be throttled in a background WebView. Without slack a beat 20 ms early skips a
    // whole second, so held texts crawled in at one per two seconds (22 Nov, Cue's brief).
    const wait = lastTextAt + paceMs - paceSlack - at
    if (wait > 0) {
      // Too soon for any text: images (a new candle, a frame) go now, the texts at the next turn.
      scheduleFollowUp(wait)
      if (images.length === 0) return
      return upgrade(holdTexts(prev, spec, ''), [], images)
    }
    const order = (t: TextSpec) => [waiting.get(t.name) ?? at, rank(t.name), spec.containers.indexOf(t)] as const
    const first = [...texts].sort((a, b) => {
      const [wa, ra, ia] = order(a)
      const [wb, rb, ib] = order(b)
      return wa - wb || ra - rb || ia - ib
    })[0]!
    waiting.delete(first.name)
    lastTextAt = at
    if (texts.length > 1) scheduleFollowUp(paceMs)
    return upgrade(texts.length > 1 ? holdTexts(prev, spec, first.name) : spec, [first], images)
  }

  async function apply(spec: ScreenSpec, immediate: boolean): Promise<void> {
    const violations = validateSpec(spec)
    if (violations.length > 0) throw new Error(`page "${spec.name}" breaks hardware limits: ${violations.map((v) => `${v.code} (${v.detail})`).join(', ')}`)
    if (applied === null) {
      waiting.clear()
      return create(spec)
    }
    const plan = planUpdate(applied, spec)
    if (plan.kind === 'rebuild') {
      waiting.clear()
      return rebuild(spec)
    }
    if (plan.kind !== 'upgrade') return
    const unpaced = immediate || paceMs <= 0 || plan.texts.length === 0 || applied.name !== spec.name
    if (!unpaced) return pacedUpgrade(applied, spec, plan.texts, plan.images)
    waiting.clear()
    if (plan.texts.length > 0) lastTextAt = now()
    return upgrade(spec, plan.texts, plan.images)
  }

  async function exit(): Promise<void> {
    if (!(await timed('shutDownPageContainer', 'page', bridge.shutDownPageContainer(EXIT_WITH_DIALOG)))) throw new Error('shutDownPageContainer(1) was refused')
  }

  async function pump(): Promise<void> {
    if (pumping) return
    pumping = true
    while (queue.length > 0) {
      const job = queue.shift()!
      if (job.kind === 'exit') {
        await exit().then(job.resolve, job.reject)
        continue
      }
      try {
        await apply(job.spec, job.immediate)
        job.waiters.forEach((w) => w.resolve())
      } catch (error: unknown) {
        if (error instanceof BridgeTimeout) {
          // Unknown state on the glasses: forget it, so the next page is drawn in full.
          applied = null
          log.warn(`${error.message}; the next page is rebuilt in full`)
          job.waiters.forEach((w) => w.resolve())
        } else {
          job.waiters.forEach((w) => w.reject(error))
        }
      }
    }
    pumping = false
  }

  function render(spec: ScreenSpec, immediate: boolean): Promise<void> {
    latest = spec
    return new Promise<void>((resolve, reject) => {
      const last = queue.at(-1)
      if (last?.kind === 'render') {
        last.spec = spec
        last.immediate ||= immediate
        last.waiters.push({ resolve, reject })
      } else {
        queue.push({ kind: 'render', spec, immediate, waiters: [{ resolve, reject }] })
      }
      void pump()
    })
  }

  return {
    render: (spec, options) => render(spec, options?.immediate ?? false),
    exitDialog() {
      // Held texts wait for the app: nothing is drawn under the system dialog by the follow-up.
      followUp?.()
      followUp = null
      latest = null
      return new Promise<void>((resolve, reject) => {
        queue.push({ kind: 'exit', resolve, reject })
        void pump()
      })
    },
  }
}
