// The Sev lens: one incident session, one card at a time. Polls the server every 3 s while a
// card is open (5 s otherwise), shows the one thing that needs you with the smart default
// under it, and never posts without the confirm card (destination, words, Post / Cancel).
// A double tap is the system exit dialog (the shell). Speaking: hold and speak, release to
// finish (holds come from the shell with startShell({ holds: true })), or the "Speak" option
// and a tap to stop; 15 s at most either way.
import { ApiError } from '@headsup/core/app/api'
import type { Gesture } from '@headsup/core/glasses/input'
import { CELEBRATION } from '@headsup/core/glasses/frames'
import type { GlassesApp } from '@headsup/core/app/shell'
import type { Logger } from '@headsup/core/app/log'
import type { ScreenSpec } from '@headsup/core/screens/spec'
import { NOTHING_HEARD } from '@headsup/core/audio/wav'
import { followNotice, replyOptions, updateOptions, type ReplyOption, type UpdateOption } from '../../shared/defaults'
import { elapsed, nextCadence, type Session, type Status } from '../../shared/incident'
import { ago, clock } from '../../shared/time'
import type { CardView, ChannelRow, NowView, PairCode, ResolveResult, StatusView } from '../../shared/types'
import { lensDraft } from '../../shared/template'
import type { SevBackend } from '../backend'
import type { Capture } from './capture'
import { calmPage, cardPage, confirmPage, confirmParts, donePage, heardPage, listenPage, MENU, messagePage, noChannelsPage, NOTICE_CHOICES, NOTICE_REQUIRED, noticePage, pickPage, quietPage, RESOLVE_CHOICES, postedLines, resolvedPage, resolvePage, setupPage, updatePage, type Header } from '../screens/pages'

export const POLL_CARD_MS = 3000
export const POLL_CALM_MS = 5000
export const POLL_SETUP_MS = 4000
export const IDLE_MS = 15_000
export const LISTEN_S = 15
/** A hold shorter than this is not a hold to speak (the simulator's keep-awake nudge is one). */
export const HOLD_SHOW_MS = 400
/** Without an answer for this long, the lens says the server is not answering. */
export const STALE_MS = 15_000
/** A card being read stays on the lens until this long without input (and at least this long on screen). */
export const HOLD_MS = 10_000
/** A confirm card ignores taps this long after it appears: a post goes out as the wearer. */
export const ARM_MS = 700
/** The Posted page stays this long after its ring, long enough to read Slack's reference to the post. */
export const POSTED_HOLD_MS = 2000
const CONFIRMING: ReadonlySet<string> = new Set(['confirm', 'notice', 'resolve'])

type StartTimer = (fn: () => void, ms: number) => () => void

export interface ControllerDeps {
  readonly backend: SevBackend
  readonly capture: (mode: 'update' | 'reply') => Capture
  readonly log: Logger
  readonly later: StartTimer
  readonly requestRender: (options?: { immediate?: boolean }) => void
  readonly now: () => number
  /** A fresh idempotency key per confirm card. */
  readonly newKey?: () => string
  /** Resolves once the current screen is on the glasses (ShellContext.renderNow); the arming window starts then. */
  readonly rendered?: () => Promise<void>
}

interface Pending {
  readonly kind: 'reply' | 'update'
  readonly text: string
  readonly threadTs: string | null
  readonly cardId: string
  readonly status: Status | null
  readonly dest: string
  readonly note: string
  readonly key: string
  /** The words as lens lines in parts; Post is offered only on the last part. */
  readonly parts: readonly (readonly string[])[]
  readonly part: number
  /** The last try failed or got no answer; a tap retries with the same key. */
  readonly retry: boolean
}

type Mode = 'boot' | 'setup' | 'pick' | 'nochannels' | 'notice' | 'session' | 'update' | 'confirm' | 'listen' | 'heard' | 'resolve' | 'resolved' | 'done' | 'message'

interface ListenState {
  readonly mode: 'update' | 'reply'
  readonly card: CardView | null
  readonly startedAt: number
  readonly dest: string
  /** Started by a hold: letting go finishes it. */
  readonly held: boolean
}

const randomKey = (): string => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

const why: Readonly<Record<string, string>> = { mention: 'mentions you:', thread: 'replied to you:', question: 'asks:', update: '' }

export function createController(deps: ControllerDeps): GlassesApp & { boot(): Promise<void>; refresh(): Promise<void> } {
  const { backend, log } = deps
  const demo = backend.demo
  const newKey = deps.newKey ?? randomKey
  let mode: Mode = 'boot'
  let status: StatusView | null = null
  let setupText: [string, string, string] = ['Sev', 'Starting...', ' ']
  let channels: ChannelRow[] = []
  let channelsProblem: string | null = null
  let pairCode: PairCode | null = null
  let noticeFor: ChannelRow | null = null
  let choice = 0
  let busy = false
  let view: NowView | null = null
  let lastOkAt = 0
  let lastProblem: string | null = null
  let option = 0
  /** The card on the lens, and since when: a newer card waits while the wearer is on this one. */
  let shown: { readonly card: CardView; readonly since: number } | null = null
  let pending: Pending | null = null
  let listen: ListenState | null = null
  let capture: Capture | null = null
  let heard = ''
  let resolved: ResolveResult | null = null
  let done = { word: 'Posted', detail: '', ref: ' ', frame: 0 }
  let message = { text: '', sub: '', hint: 'tap = back', back: 'session' as Mode }
  let lastInputAt = deps.now()
  let cancelPoll: (() => void) | null = null
  let cancelTick: (() => void) | null = null
  let shownAt = 0

  const render = (immediate = true) => deps.requestRender({ immediate })
  const session = (): Session | null => view?.session ?? status?.session ?? null
  const tz = (): string | undefined => view?.tz ?? status?.settings.tz

  function go(next: Mode): void {
    const entering = next !== mode
    if (entering) log.info(`mode=${next}`)
    mode = next
    if (entering && CONFIRMING.has(next)) arm()
  }

  /**
   * Starts the 700 ms window in which taps do not count, once the card is really on the lens:
   * a tap meant for the page before, or made before the words were visible, never posts.
   */
  function arm(): void {
    shownAt = Number.POSITIVE_INFINITY
    const started = () => {
      if (shownAt === Number.POSITIVE_INFINITY) shownAt = deps.now()
    }
    if (!deps.rendered) return started()
    render()
    void deps.rendered().then(started, started)
    // A render that never answers must not lock the card.
    deps.later(started, 2000)
  }

  function show(text: string, sub: string, back: Mode, hint = 'tap = back', ms = 0): void {
    message = { text, sub, hint, back }
    go('message')
    render()
    if (ms > 0) {
      deps.later(() => {
        if (mode === 'message' && message.text === text) {
          go(message.back)
          render()
        }
      }, ms)
    }
  }

  // ---------- polling ----------

  function schedule(ms: number): void {
    cancelPoll?.()
    cancelPoll = deps.later(() => void tick(), ms)
  }

  async function tick(): Promise<void> {
    try {
      if (mode === 'setup' || mode === 'boot') await checkStatus()
      else if (session() && mode !== 'resolve' && mode !== 'resolved') await pullNow()
    } catch {
      // pullNow and checkStatus report their own failures.
    }
    const ms = mode === 'setup' ? POLL_SETUP_MS : shown ? POLL_CARD_MS : POLL_CALM_MS
    schedule(ms)
  }

  async function pullNow(): Promise<void> {
    try {
      const fresh = await backend.now()
      view = fresh
      lastOkAt = deps.now()
      lastProblem = fresh.problem
      if (!fresh.session && (mode === 'session' || mode === 'update')) {
        // The session ended elsewhere (resolved on another device, or data deleted).
        await loadChannels()
        return
      }
      keepCard(fresh.card)
      render(false)
    } catch (error: unknown) {
      lastProblem = error instanceof Error ? error.message : 'The Sev server did not answer'
      render(false)
    }
  }

  /** Decides the first page: access code, Slack, an open session, or the channel list. */
  async function checkStatus(): Promise<void> {
    try {
      const access = await backend.access()
      if (!access.ready) return setup('Sev · server locked', access.problem ?? 'The server has no access code', 'Set ACCESS_CODE on the server (SETUP.md)')
      if (!access.admitted) return setup('Sev · access code needed', 'Enter the access code on the phone page', 'Then tap to check again')
      status = await backend.status()
      const s = status.slack
      if (s.state === 'off') return setup('Sev · Slack is not set up', s.problem ?? 'The server has no Slack app keys', 'See SETUP.md, step Slack app')
      if (s.state === 'not-connected' || s.state === 'error') {
        const code = await currentCode()
        return setup(s.state === 'error' ? 'Sev · connect Slack again' : 'Sev · not connected', code ? `Open the phone page, code ${code.code}` : 'Open the phone page', s.problem ?? 'to connect Slack and Google')
      }
      if (status.session) {
        view = null
        go('session')
        await pullNow()
        return
      }
      if (mode === 'setup' || mode === 'boot') await loadChannels()
    } catch (error: unknown) {
      setup('Sev · server not reachable', error instanceof Error ? error.message : 'Cannot reach the Sev server', demo ? ' ' : 'Start it: npm run server (or check VITE_API_URL)')
    }
  }

  /**
   * The code shown on the setup page. Asked once and kept while it has more than a minute
   * left: each new code voids the device's previous one on the server, so asking on every
   * setup poll broke the link the phone page had just shown.
   */
  async function currentCode(): Promise<PairCode | null> {
    if (pairCode && pairCode.expiresAt - deps.now() > 60_000) return pairCode
    pairCode = await backend.code().catch(() => null)
    return pairCode
  }

  function setup(title: string, one: string, two: string): void {
    setupText = [title, one, two]
    go('setup')
    render()
  }

  async function loadChannels(): Promise<void> {
    try {
      channels = await backend.channels()
      channelsProblem = null
    } catch (error: unknown) {
      channels = []
      channelsProblem = error instanceof Error ? error.message : 'Slack did not answer'
    }
    go(channels.length > 0 ? 'pick' : 'nochannels')
    render()
  }

  // ---------- actions ----------

  async function follow(channel: ChannelRow, notice: boolean): Promise<void> {
    busy = true
    render()
    try {
      await backend.start(channel.id, notice)
      view = null
      shown = null
      lastInputAt = deps.now()
      go('session')
      await pullNow()
      schedule(POLL_CARD_MS)
    } catch (error: unknown) {
      show(`Not following #${channel.name}`, error instanceof Error ? error.message : 'Try again', 'pick')
    } finally {
      busy = false
      render()
    }
  }

  function confirmFrom(p: Omit<Pending, 'key' | 'parts' | 'part' | 'retry'>): void {
    pending = { ...p, key: newKey(), parts: confirmParts(p.text), part: 0, retry: false }
    choice = 0
    go('confirm')
    render()
  }

  function destination(card: CardView | null): string {
    const s = session()
    if (!s) return '-> Slack'
    return card ? `-> #${s.channelName} · thread ${card.name ?? 'reply'} · as ${s.userName}` : `-> #${s.channelName} · as ${s.userName}`
  }

  async function sendPending(): Promise<void> {
    const p = pending
    if (!p || busy) return
    busy = true
    render()
    try {
      const result = await backend.post({ cardId: p.cardId, kind: p.kind, text: p.text, threadTs: p.threadTs, status: p.status, idempotencyKey: p.key })
      pending = null
      releaseCard()
      // Slack's own reference to the message (its time to the second, the end of its permalink id).
      const posted = postedLines(result.ts, session()?.userName ?? 'you', tz(), result.at, demo)
      celebrate('Posted', posted.detail, posted.ref)
      void pullNow()
    } catch (error: unknown) {
      // No answer at all: Slack may have it already. A retry sends the same key, so the server
      // answers with that post instead of posting again.
      const unknown = error instanceof ApiError && error.status === 0
      pending = { ...p, retry: true, note: unknown ? 'No answer · may already be in Slack' : `Not posted: ${error instanceof Error ? error.message : 'try again'}` }
      log.warn(`post ${unknown ? 'got no answer' : 'failed'}: ${error instanceof Error ? error.message : 'unknown'}`)
    } finally {
      busy = false
      render()
    }
  }

  function celebrate(word: string, detail: string, ref = ' '): void {
    done = { word, detail, ref, frame: 0 }
    go('done')
    render()
    const step = (i: number) => {
      deps.later(() => {
        if (mode !== 'done') return
        if (i < CELEBRATION.length) {
          done = { ...done, frame: i }
          render()
          step(i + 1)
        } else {
          go('session')
          lastInputAt = deps.now()
          render()
        }
      }, i < CELEBRATION.length ? 220 : POSTED_HOLD_MS)
    }
    step(1)
  }

  async function startListening(m: 'update' | 'reply', card: CardView | null, held = false): Promise<void> {
    capture = deps.capture(m)
    listen = { mode: m, card, startedAt: deps.now(), dest: m === 'reply' ? destination(card) : `${destination(null)} · update`, held }
    // A hold shows the listening page only once it is a real hold; the mic is already open.
    if (!held) {
      go('listen')
      render()
    }
    const ok = await capture.start()
    if (!ok) {
      capture = null
      listen = null
      show('The microphone did not open', 'Use the tap defaults, or try again', 'session')
      return
    }
    const beat = () => {
      cancelTick = deps.later(() => {
        if (mode !== 'listen' || !listen) return
        if (deps.now() - listen.startedAt >= LISTEN_S * 1000) void stopListening()
        else {
          render(false)
          beat()
        }
      }, 1000)
    }
    beat()
  }

  /** A hold on the calm, update or card page: speak an update, or a reply to the card. */
  function holdStart(): void {
    if (capture || (mode !== 'session' && mode !== 'update') || !session()) return
    const card = mode === 'update' ? null : (shown?.card ?? null)
    const reply = card !== null && card.kind !== 'update'
    const startedAt = deps.now()
    void startListening(reply ? 'reply' : 'update', reply ? card : null, true)
    deps.later(() => {
      if (listen?.held && listen.startedAt === startedAt && capture && mode !== 'listen') {
        lastInputAt = deps.now()
        go('listen')
        render()
      }
    }, HOLD_SHOW_MS)
  }

  function holdEnd(): void {
    if (!listen?.held || !capture) return
    if (deps.now() - listen.startedAt < HOLD_SHOW_MS) return cancelListening()
    void stopListening()
  }

  /** Drops the recording without a word: a short hold, or the menu during a hold. */
  function cancelListening(): void {
    cancelTick?.()
    capture?.cancel()
    capture = null
    const wasShown = mode === 'listen'
    listen = null
    if (wasShown) go('session')
  }

  async function stopListening(): Promise<void> {
    cancelTick?.()
    const l = listen
    const c = capture
    capture = null
    if (!l || !c) return
    const got = await c.finish()
    let text: string | null = null
    try {
      if (got.kind === 'none') text = null
      else if (got.kind === 'text') text = got.text
      else {
        heard = '...'
        go('heard')
        render()
        const answer = await backend.transcribe(got.wav)
        text = answer.nothingHeard ? null : answer.text
      }
    } catch (error: unknown) {
      voiceFailed('Speech failed', error)
      return
    }
    if (!text) {
      show(NOTHING_HEARD, 'Nothing was posted', 'session', 'tap = back', 2500)
      return
    }
    heard = text
    go('heard')
    render()
    try {
      const draft = await backend.draft(text, l.mode)
      const note = draft.source === 'claude' ? (demo ? 'DEMO · made-up Claude draft · check it' : 'Claude draft · check before posting') : `Your words as heard · ${draft.problem ?? 'Claude unavailable'}`
      confirmFrom({ kind: l.mode, text: draft.text, threadTs: l.mode === 'reply' ? (l.card?.threadTs ?? null) : null, cardId: l.card?.id ?? 'update', status: l.mode === 'update' ? draft.status : null, dest: l.dest, note })
    } catch (error: unknown) {
      voiceFailed('Could not make a draft', error)
    }
  }

  /** A used-up voice budget is the headline itself; other failures keep their title. */
  function voiceFailed(title: string, error: unknown): void {
    const message = error instanceof Error ? error.message : 'Try again'
    if (message.startsWith('Voice budget used up')) show(message, 'Tap defaults and the menu still work', 'session')
    else show(title, message, 'session')
  }

  async function resolveNow(createBoth: boolean): Promise<void> {
    busy = true
    render()
    try {
      resolved = await backend.resolve({ createDoc: createBoth, createReview: createBoth, idempotencyKey: newKey() })
      view = null
      go('resolved')
    } catch (error: unknown) {
      show('Not resolved', error instanceof Error ? error.message : 'Try again', 'session')
    } finally {
      busy = false
      render()
    }
  }

  async function act(run: () => Promise<unknown>, word: string, sub: string): Promise<void> {
    try {
      await run()
      show(word, sub, 'session', 'tap = back', 1500)
      void pullNow()
    } catch (error: unknown) {
      show('That did not work', error instanceof Error ? error.message : 'Try again', 'session')
    }
  }

  // ---------- options ----------

  function cardOptions(card: CardView): ReplyOption[] {
    const s = session()
    return s ? replyOptions(card, s, deps.now(), tz()) : []
  }

  function updateChoices(): UpdateOption[] {
    const s = session()
    return s && view ? updateOptions(s, view.template, deps.now(), tz()) : []
  }

  function optionLabel(o: ReplyOption | UpdateOption): string {
    return o.kind === 'post' || o.kind === 'text' ? lensDraft(o.kind === 'post' ? o.label : o.text) : o.label
  }

  function onCard(card: CardView, g: Gesture): void {
    const options = cardOptions(card)
    if (g.type === 'swipe') {
      option = (option + (g.dir === 'down' ? 1 : options.length - 1)) % options.length
      // The simulator check navigates by this marker.
      log.info(`option=${options[option]?.kind ?? 'none'}`)
    }
    if (g.type !== 'tap') return
    const o = options[option]
    if (!o) return
    if (o.kind === 'text') confirmFrom({ kind: 'reply', text: o.text, threadTs: card.threadTs, cardId: card.id, status: null, dest: destination(card), note: 'Tap default · no AI' })
    else if (o.kind === 'speak') void startListening('reply', card)
    else void act(() => backend.skip(card.id).then(releaseCard), 'Skipped', 'It stays in Slack')
  }

  function onUpdate(g: Gesture): void {
    const options = updateChoices()
    if (options.length === 0) return
    if (g.type === 'swipe') {
      option = (option + (g.dir === 'down' ? 1 : options.length - 1)) % options.length
      log.info(`option=${options[option]?.kind ?? 'none'}`)
    }
    if (g.type !== 'tap') return
    const o = options[option]!
    if (o.kind === 'post') confirmFrom({ kind: 'update', text: o.text, threadTs: null, cardId: 'update', status: o.status, dest: destination(null), note: o.status === session()?.status ? 'Tap default · no AI' : `Tap default · moves the status to ${o.label.split(':')[0]}` })
    else if (o.kind === 'speak') void startListening('update', null)
    else if (o.kind === 'resolve') openResolve()
    else void act(() => backend.skip('update'), 'Later', 'The update card comes back in 5 min')
  }

  function noticeChoices(): readonly string[] {
    return status?.settings.channelTextToClaude ? NOTICE_REQUIRED : NOTICE_CHOICES
  }

  function openResolve(): void {
    choice = 0
    go('resolve')
    render()
  }

  /**
   * The card being read stays put: while they swiped or tapped in the last 10 s,
   * or the card is on the lens for less than 10 s, a different card (even a higher one, such
   * as the update falling due) waits and only shows in the dots line. Post, Skip, or 10 s
   * without input let it through.
   */
  function keepCard(next: CardView | null): void {
    const now = deps.now()
    if (shown && next?.id === shown.card.id) {
      shown = { card: next, since: shown.since }
      return
    }
    // Still no card: nothing changed, so the option the wearer swiped to stays (the update page
    // opened from calm polls without a card, and every poll used to reset it to the first).
    if (!shown && !next) return
    const onIt = shown !== null && (now - lastInputAt < HOLD_MS || now - shown.since < HOLD_MS)
    if (onIt) return
    shown = next ? { card: next, since: now } : null
    option = 0
  }

  /** The card on the lens is done with (posted or skipped): the next one may show at once. */
  function releaseCard(): void {
    shown = null
  }

  function onMenu(itemId: number): void {
    const s = session()
    const card = shown?.card ?? null
    if (!s) return
    if (itemId === MENU.update) {
      option = 0
      go('update')
    } else if (itemId === MENU.speak) void startListening('update', null)
    else if (itemId === MENU.cadence) void act(() => backend.setCadence(nextCadence(s.cadenceMin)), `Cadence ${nextCadence(s.cadenceMin)} min`, 'Updates are due on the new rhythm')
    else if (itemId === MENU.skip && card) void act(() => backend.skip(card.id).then(releaseCard), 'Skipped', 'It stays in Slack')
    else if (itemId === MENU.react && card?.ts) void act(() => backend.react(card.ts!), 'Reacted :eyes:', `On ${card.name ?? 'the'} message in Slack`)
    else if (itemId === MENU.resolve) openResolve()
    else if (itemId === MENU.switch) void loadChannels()
    else if (itemId === MENU.end) void backend.end().then(loadChannels, (e: unknown) => show('Not ended', e instanceof Error ? e.message : 'Try again', 'session'))
    else if (itemId === MENU.skip || itemId === MENU.react) show('No card open', 'Nothing to skip or react to', 'session', 'tap = back', 1500)
  }

  // ---------- the app ----------

  function header(now: number): Header | null {
    const s = session()
    return s ? { session: s, due: view?.nextUpdateAt ?? null, now } : null
  }

  function freshness(now: number): string {
    if (lastProblem) return lastProblem
    if (lastOkAt > 0 && now - lastOkAt > STALE_MS) return `Server: no answer ${Math.round((now - lastOkAt) / 1000)} s · retrying`
    return ''
  }

  function sessionPage(now: number): ScreenSpec {
    const h = header(now)
    if (!h) return messagePage('No open incident', 'Pick a channel to follow', 'tap = pick', demo)
    const card = shown?.card ?? null
    const fresh = freshness(now)
    if (mode === 'update' || card?.kind === 'update') {
      const options = updateChoices()
      const due = card?.kind === 'update'
      const last = h.session.lastUpdateAt
      const title = due ? last ? `Update due · last one ${ago(last, now)}` : 'Update due · none posted yet' : `Post an update · due ${h.due ? `at ${clock(h.due, tz())}` : 'later'}`
      const o = options[option] ?? options[0]
      return updatePage(h, { title, option: o ? optionLabel(o) : ' ', index: Math.min(option, options.length - 1), count: options.length, fresh }, demo)
    }
    if (card) {
      const options = cardOptions(card)
      const o = options[option] ?? options[0]
      const who = `${card.name ?? 'Someone'}${card.role ? ` (${card.role})` : ''}`
      // A card that waits behind the one being read counts in the dots line.
      const next = view?.card ?? null
      const waiting = next && next.id !== card.id ? (view?.more ?? 0) + 1 : (view?.more ?? 0)
      const due = next?.kind === 'update' ? ' · update due' : ''
      return cardPage(h, { id: card.id, who, why: why[card.kind] ?? '', message: card.text ?? '', option: o ? optionLabel(o) : ' ', index: option, count: options.length, more: waiting, fresh, also: due }, demo)
    }
    if (now - lastInputAt > IDLE_MS && !fresh) return quietPage(h, demo)
    const lastEvent = view?.lastEventAt ? `Slack: last message ${ago(view.lastEventAt, now)}` : 'Slack: following, no messages yet'
    return calmPage(h, tz(), fresh || lastEvent, demo)
  }

  function screen(now: number): ScreenSpec {
    switch (mode) {
      case 'boot':
        return setupPage('Sev', 'Starting...', ' ', demo)
      case 'setup':
        return setupPage(...setupText, demo)
      case 'pick':
        return pickPage(channels, now, demo)
      case 'nochannels':
        return noChannelsPage(status?.settings.prefix ?? 'inc-', channelsProblem, demo)
      case 'notice': {
        const c = noticeFor
        const channelText = status?.settings.channelTextToClaude ?? false
        return noticePage(c?.name ?? '', status?.slack.user ?? 'you', followNotice(status?.slack.user ?? 'You', channelText), choice, busy, demo, noticeChoices())
      }
      case 'session':
      case 'update':
        return sessionPage(now)
      case 'confirm':
        return pending ? confirmPage({ kind: pending.kind, dest: pending.dest, lines: pending.parts[pending.part] ?? [' '], part: pending.part, parts: pending.parts.length, note: pending.note, retry: pending.retry, choice, busy }, demo) : sessionPage(now)
      case 'listen': {
        const left = listen ? Math.max(0, LISTEN_S - Math.floor((now - listen.startedAt) / 1000)) : LISTEN_S
        return listenPage(listen?.dest ?? '-> Slack', left, demo, listen?.held ?? false)
      }
      case 'heard':
        return heardPage(heard, demo)
      case 'resolve': {
        const s = session()
        const google = status?.google.state === 'ready'
        return resolvePage({ channel: s?.channelName ?? '', duration: s ? elapsed(s.startedAt, now) : '', userName: s?.userName ?? 'you', google, choice, busy }, demo)
      }
      case 'resolved':
        return resolved ? resolvedPage(resolved, tz(), demo) : messagePage('Resolved', ' ', 'tap = next', demo)
      case 'done':
        return donePage(done.word, done.detail, CELEBRATION[Math.min(done.frame, CELEBRATION.length - 1)]!, done.ref)
      case 'message':
        return messagePage(message.text, message.sub, message.hint, demo)
    }
  }

  function onGesture(g: Gesture, at: number): void {
    // A hold counts as input only once it is a real hold (see holdStart): a short one, such as
    // the simulator's keep-awake nudge, must not keep the quiet page away or hold a card.
    if (g.type === 'holdStart') return holdStart()
    if (g.type === 'holdEnd') return holdEnd()
    lastInputAt = at
    // The menu during a hold cancels the recording, then does its own thing.
    if (g.type === 'menu' && listen?.held) cancelListening()
    // Only a tap confirms, and not in the first 700 ms: a tap meant for the page before never posts.
    if (g.type === 'tap' && CONFIRMING.has(mode) && at - shownAt < ARM_MS) {
      log.info(`tap ignored: the card arms for ${ARM_MS} ms`)
      return
    }
    if (g.type === 'menu') {
      if (['session', 'update', 'message', 'done'].includes(mode)) onMenu(g.itemId)
      return
    }
    switch (mode) {
      case 'boot':
      case 'setup':
        if (g.type === 'tap') void checkStatus()
        return
      case 'pick': {
        if (g.type !== 'select' && g.type !== 'tap') return
        const c = channels[g.type === 'select' ? g.index : 0]
        if (!c) return
        if (status?.settings.notice ?? true) {
          noticeFor = c
          choice = 0
          go('notice')
        } else void follow(c, false)
        return
      }
      case 'nochannels':
        if (g.type === 'tap') void loadChannels()
        return
      case 'notice':
        if (busy) return
        if (g.type === 'swipe') {
          const count = noticeChoices().length
          choice = (choice + (g.dir === 'down' ? 1 : count - 1)) % count
        } else if (g.type === 'tap' && noticeFor) {
          const picked = noticeChoices()[choice]
          if (picked === 'Cancel') go('pick')
          else void follow(noticeFor, picked === 'Post notice')
        }
        return
      case 'session':
      case 'update': {
        const card = shown?.card ?? null
        if (mode === 'update' || card?.kind === 'update') return onUpdate(g)
        if (card) return onCard(card, g)
        if (g.type === 'tap') {
          option = 0
          go('update')
        }
        return
      }
      case 'confirm':
        if (busy || !pending) return
        // Before the last part a swipe or a tap shows the rest; Post is not there yet.
        if (pending.part < pending.parts.length - 1) {
          if (g.type === 'swipe' && g.dir === 'up') pending = { ...pending, part: Math.max(0, pending.part - 1) }
          else if (g.type === 'swipe' || g.type === 'tap') {
            pending = { ...pending, part: pending.part + 1 }
            if (pending.part === pending.parts.length - 1) arm()
          }
          return
        }
        if (g.type === 'swipe') choice = choice === 0 ? 1 : 0
        else if (g.type === 'tap') {
          if (choice === 0) void sendPending()
          else {
            pending = null
            go('session')
          }
        }
        return
      case 'listen':
        if (g.type === 'tap') void stopListening()
        return
      case 'resolve': {
        if (busy) return
        const google = status?.google.state === 'ready'
        const count = google ? RESOLVE_CHOICES.length : 2
        if (g.type === 'swipe') choice = (choice + (g.dir === 'down' ? 1 : count - 1)) % count
        else if (g.type === 'tap') {
          const picked = google ? RESOLVE_CHOICES[choice] : (['Only resolve', 'Cancel'] as const)[choice]
          if (picked === 'Cancel') go('session')
          else void resolveNow(picked === 'Create both')
        }
        return
      }
      case 'resolved':
        if (g.type === 'tap') {
          resolved = null
          void loadChannels()
        }
        return
      case 'message':
        if (g.type === 'tap') go(message.back === 'message' ? 'session' : message.back)
        return
      case 'heard':
      case 'done':
        return
    }
  }

  return {
    screen,
    onGesture,
    async boot() {
      await checkStatus()
      schedule(mode === 'setup' ? POLL_SETUP_MS : POLL_CARD_MS)
    },
    refresh: () => (session() ? pullNow() : checkStatus()),
  }
}
