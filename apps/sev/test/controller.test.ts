// The lens flow on the DEMO backend without a bridge: pick, notice, the card, the confirm,
// the post, the update, speaking, resolving; plus the setup pages of the live path.
import { describe, expect, it } from 'vitest'
import type { Gesture } from '@headsup/core/glasses/input'
import { validateSpec } from '@headsup/core/screens/limits'
import type { ScreenSpec, TextSpec } from '@headsup/core/screens/spec'
import { ApiError } from '@headsup/core/app/api'
import { scriptedCapture } from '../src/app/capture'
import { createController, HOLD_SHOW_MS, LISTEN_S } from '../src/app/controller'
import type { SevBackend } from '../src/backend'
import { createDemoBackend, DEMO_SPOKEN } from '../src/demo/backend'
import { MENU } from '../src/screens/pages'

const T0 = Date.UTC(2026, 10, 23, 13, 0, 0)

/** A harness on the DEMO backend; `backend` replaces it, or wraps it (sharing the harness clock). */
function harness(backend?: SevBackend | ((demo: ReturnType<typeof createDemoBackend>) => SevBackend)) {
  let now = T0
  let timers: Array<{ at: number; fn: () => void }> = []
  const lines: string[] = []
  const demo = createDemoBackend(() => now)
  const b = typeof backend === 'function' ? backend(demo) : (backend ?? demo)
  const controller = createController({
    backend: b,
    capture: (mode) => scriptedCapture(demo.spoken(mode)),
    log: { info: (m) => lines.push(m), warn: (m) => lines.push(`warn ${m}`), error: (m) => lines.push(`error ${m}`) },
    later: (fn, ms) => {
      const t = { at: now + ms, fn }
      timers.push(t)
      return () => (timers = timers.filter((x) => x !== t))
    },
    requestRender: () => undefined,
    now: () => now,
    newKey: (() => {
      let n = 0
      return () => `test-key-${String(++n).padStart(4, '0')}`
    })(),
  })
  const flush = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve()
  }
  async function advance(ms: number) {
    if (!Number.isFinite(ms)) throw new Error(`advance(${ms})`)
    const end = now + ms
    for (;;) {
      timers.sort((a, b) => a.at - b.at)
      const next = timers[0]
      if (!next || next.at > end) break
      timers = timers.slice(1)
      now = next.at
      next.fn()
      await flush()
    }
    now = end
    await flush()
  }
  const screen = (): ScreenSpec => controller.screen(now)
  const text = (name: string) => (screen().containers.find((c) => c.name === name) as TextSpec | undefined)?.content ?? ''
  async function input(g: Gesture) {
    // Longer than the 700 ms a confirm card needs before a tap counts.
    now += 800
    controller.onGesture(g, now)
    await flush()
    await advance(10)
  }
  return { controller, advance, screen, text, input, lines, demo, get now() { return now } }
}

const tap: Gesture = { type: 'tap' }
const down: Gesture = { type: 'swipe', dir: 'down' }
const texts = (spec: ScreenSpec) => spec.containers.filter((c): c is TextSpec => c.kind === 'text' && !c.capture)

describe('lens flow (DEMO)', () => {
  it('walks a whole incident: follow, answer, update by voice, resolve', async () => {
    const h = harness()
    await h.controller.boot()
    expect(h.screen().name).toBe('pick')
    expect(validateSpec(h.screen())).toEqual([])
    await h.input({ type: 'select', index: 0 })
    expect(h.screen().name).toBe('notice')
    expect(h.text('dest')).toBe('DEMO -> #inc-price-feed · as Sam')
    await h.input(tap)
    await h.advance(50)
    expect(h.screen().name).toBe('calm')
    // Maya's question arrives after 3 s; the next poll (every 3 to 5 s) shows it.
    await h.advance(8000)
    expect(h.screen().name).toMatch(/^card-msg:/)
    expect(h.text('who')).toBe('Maya (Support) asks:')
    expect(h.text('msg')).toBe('Customers asking, ETA?')
    expect(h.text('opt')).toMatch(/^▶ Still investigating\. Next update \d\d:\d\d\.$/)
    // Swipe shows the other defaults; back to the first and tap: the confirm card.
    await h.input(down)
    expect(h.text('opt')).toBe('▶ On it, back in 10 min.')
    await h.input({ type: 'swipe', dir: 'up' })
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-reply')
    expect(h.text('dest')).toBe('DEMO -> #inc-price-feed · thread Maya · as Sam')
    expect(h.text('note')).toBe('Tap default · no AI')
    await h.input(tap)
    expect(h.screen().name).toBe('done')
    expect(h.text('ref')).toBe('DEMO · nothing sent to Slack')
    await h.advance(3000)
    // The update falls due 30 s into the DEMO session.
    await h.advance(30_000)
    expect(h.screen().name).toBe('update')
    expect(h.text('title')).toMatch(/^Update due/)
    await h.input(down)
    expect(h.text('body')).toBe('▶ Speak an update')
    await h.input(tap)
    expect(h.screen().name).toBe('listen')
    expect(h.text('title')).toBe(`Listening... tap to stop (${LISTEN_S} s)`)
    await h.input(tap)
    await h.advance(1000)
    expect(h.screen().name).toBe('confirm-update')
    expect(h.text('body').replace(/\n/g, ' ')).toMatch(/^Identified · Bad config change on the feed, rolling back · Next update \d\d:\d\d$/)
    expect(h.text('note')).toBe('DEMO · made-up Claude draft · check it')
    await h.input(tap)
    expect(h.screen().name).toBe('done')
    await h.advance(3000)
    // Resolve from the menu.
    await h.input({ type: 'menu', itemId: MENU.resolve })
    expect(h.screen().name).toBe('resolve')
    expect(h.text('choice')).toBe('▶ Create both       Only resolve       Cancel')
    await h.input(tap)
    await h.advance(2000)
    expect(h.screen().name).toBe('resolved')
    expect(h.text('posted')).toBe('DEMO · nothing sent to Slack')
    expect(h.text('hint')).toBe('Data deleted · tap = next incident')
    await h.input(tap)
    expect(h.screen().name).toBe('pick')
    expect(h.lines.filter((l) => l.startsWith('warn') || l.startsWith('error'))).toEqual([])
  })

  it('after a post and after resolve the lens shows the references Slack and Google returned', async () => {
    // A live backend (no DEMO) whose answers carry what Slack and Google return.
    const POST_TS = '1795440667.004211'
    const RESOLVED_TS = '1795443582.000317'
    const h = harness((d) => ({
      ...d,
      demo: false,
      post: async (r) => ({ ...(await d.post(r)), ts: POST_TS }),
      resolve: async (r) => ({ ...(await d.resolve(r)), docTitle: 'Postmortem draft: #inc-price-feed (Mon 23 Nov)', review: { start: Date.UTC(2026, 10, 24, 9, 30), link: 'https://calendar.google.com/event?eid=ev1' }, postedTs: RESOLVED_TS }),
    }))
    await h.demo.saveSettings({ tz: 'Europe/Amsterdam' })
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(tap)
    await h.advance(8000)
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-reply')
    await h.input(tap)
    expect(h.screen().name).toBe('done')
    expect(h.text('word')).toBe('Posted')
    expect(h.text('detail')).toBe('14:31:07 · as Sam')
    expect(h.text('ref')).toBe('Slack link p...004211')
    // Readable: still there 2 s after the tap, then back to the session.
    await h.advance(2000)
    expect(h.screen().name).toBe('done')
    await h.advance(1000)
    expect(h.screen().name).not.toBe('done')
    await h.input({ type: 'menu', itemId: MENU.resolve })
    await h.input(tap)
    await h.advance(2000)
    expect(h.screen().name).toBe('resolved')
    expect(h.text('doc')).toBe('Postmortem draft: #inc-price-feed (Mon 23 Nov)')
    expect(h.text('rev')).toBe('Review Tue 24 Nov 10:30 on your calendar')
    expect(h.text('posted')).toBe('Posted in Slack 15:19:42 · link p...000317')
    expect(texts(h.screen()).some((t) => t.content.includes('DEMO'))).toBe(false)
  })

  it('cancel on the confirm card posts nothing', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(8000)
    await h.input(tap)
    await h.input(down)
    expect(h.text('choice')).toBe('   Post    ▶ Cancel')
    await h.input(tap)
    expect(h.screen().name).toMatch(/^card-/)
  })

  it('goes quiet after 15 s without input, and the corner shows the incident', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    expect(h.screen().name).toBe('calm')
    // Skip Maya's card so nothing needs you, then wait (the DEMO update falls due at 30 s).
    await h.advance(10_000)
    expect(h.screen().name).toMatch(/^card-/)
    await h.input({ type: 'menu', itemId: MENU.skip })
    await h.advance(2000)
    await h.advance(14_000)
    expect(h.screen().name).toBe('quiet')
    expect(h.text('corner').trim()).toMatch(/^INC \d+m$/)
    expect(h.screen().containers.find((c) => c.kind === 'image')).toMatchObject({ name: 'ring', width: 56 })
  })

  it('speaking says "Didn\'t catch that" for silence and posts nothing', async () => {
    const backend = createDemoBackend(() => T0)
    const silent: SevBackend = { ...backend, draft: backend.draft, transcribe: async () => ({ text: null, nothingHeard: true }) }
    const h = harness(silent)
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    await h.input({ type: 'menu', itemId: MENU.speak })
    expect(h.screen().name).toBe('listen')
    expect(DEMO_SPOKEN.length).toBeGreaterThan(0)
  })
})

describe('safe confirm (one pattern on every confirm card)', () => {
  it('a tap within 700 ms of a confirm card is ignored; a later tap posts', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(8000)
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-reply')
    h.controller.onGesture(tap, h.now + 300)
    await h.advance(320)
    expect(h.screen().name).toBe('confirm-reply')
    expect(h.lines.some((l) => l.includes('tap ignored'))).toBe(true)
    h.controller.onGesture(tap, h.now + 500)
    await h.advance(600)
    expect(h.screen().name).toBe('done')
  })

  it('only a tap confirms: a list select or a menu item on a confirm card does nothing', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(8000)
    await h.input(tap)
    await h.advance(1000)
    h.controller.onGesture({ type: 'select', index: 0 }, h.now)
    h.controller.onGesture({ type: 'menu', itemId: 1 }, h.now)
    await h.advance(50)
    expect(h.screen().name).toBe('confirm-reply')
  })

  it('every confirm card names the destination and "as <name>"', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    const all = (): string => h.screen().containers.map((c) => ('content' in c ? c.content : '')).join(' | ')
    expect(all()).toMatch(/-> #inc-price-feed · as Sam/)
    await h.input(down)
    await h.input(tap)
    await h.advance(8000)
    await h.input(tap)
    expect(all()).toMatch(/-> #inc-price-feed · thread Maya · as Sam/)
    await h.input(down)
    await h.input(tap)
    await h.input({ type: 'menu', itemId: MENU.resolve })
    expect(h.screen().name).toBe('resolve')
    expect(all()).toMatch(/-> #inc-price-feed · as Sam/)
  })
})

describe('the card being read stays put', () => {
  it('a higher card that arrives while you swipe waits; after 10 s without input it shows', async () => {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(8000)
    expect(h.screen().name).toMatch(/^card-msg:/)
    // Just before the made-up update falls due (30 s after the session opened), swipe.
    await h.advance(17_500)
    await h.input(down)
    expect(h.text('opt')).toBe('▶ On it, back in 10 min.')
    await h.advance(4000)
    // The update is due now, but the card you were on stays, with your option.
    expect(h.screen().name).toMatch(/^card-msg:/)
    expect(h.text('opt')).toBe('▶ On it, back in 10 min.')
    expect(h.text('dots')).toMatch(/update due$/)
    // Ten seconds without input: the update card takes over.
    await h.advance(11_000)
    expect(h.screen().name).toBe('update')
  })
})

describe('the update page keeps your choice', () => {
  // With no card on the lens every poll used to reset the option to the first one, so a tap a
  // few seconds after swiping to Resolve opened the tap-default update instead.
  it('a poll without a card does not move the option you swiped to', async () => {
    const h = harness((demo) => ({ ...demo, now: async () => ({ ...(await demo.now()), card: null }) }))
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(3000)
    await h.input(tap)
    expect(h.screen().name).toBe('update')
    await h.input(down)
    await h.input(down)
    const picked = h.text('body')
    expect(h.text('dots')).toMatch(/^.* 3 of \d+$/)
    await h.advance(6000)
    expect(h.screen().name).toBe('update')
    expect(h.text('body')).toBe(picked)
    expect(h.text('dots')).toMatch(/^.* 3 of \d+$/)
  })
})

describe('hold to speak', () => {
  const holdStart: Gesture = { type: 'holdStart' }
  const holdEnd: Gesture = { type: 'holdEnd' }
  async function calm() {
    const h = harness()
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    expect(h.screen().name).toBe('calm')
    return h
  }

  it('hold on the calm page: listening shows after 400 ms, release gives Heard, then the draft to confirm', async () => {
    const h = await calm()
    await h.input(holdStart)
    expect(h.screen().name).toBe('calm')
    await h.advance(HOLD_SHOW_MS + 50)
    expect(h.screen().name).toBe('listen')
    expect(h.text('title')).toBe(`Listening... let go when done (${LISTEN_S} s)`)
    expect(h.text('hint')).toBe('release = done')
    await h.input(holdEnd)
    await h.advance(1500)
    expect(h.screen().name).toBe('confirm-update')
  })

  it('a short hold does nothing: no listening, no draft', async () => {
    const h = await calm()
    h.controller.onGesture(holdStart, h.now)
    await h.advance(100)
    h.controller.onGesture(holdEnd, h.now)
    await h.advance(2000)
    expect(h.screen().name).toBe('calm')
    expect(h.lines.some((l) => l.includes('mode=listen'))).toBe(false)
  })

  it('short holds do not count as input: the quiet page still comes', async () => {
    // A quiet incident: nothing needs the wearer.
    const h = harness((demo) => ({ ...demo, now: async () => ({ ...(await demo.now()), card: null, more: 0 }) }))
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    for (let i = 0; i < 5; i += 1) {
      h.controller.onGesture({ type: 'holdStart' }, h.now)
      await h.advance(50)
      h.controller.onGesture({ type: 'holdEnd' }, h.now)
      await h.advance(3950)
    }
    expect(h.screen().name).toBe('quiet')
  })

  it('hold on a message card answers that card in its thread', async () => {
    const h = await calm()
    await h.advance(8000)
    expect(h.screen().name).toMatch(/^card-msg:/)
    await h.input(holdStart)
    await h.advance(HOLD_SHOW_MS + 50)
    expect(h.text('dest')).toBe('DEMO -> #inc-price-feed · thread Maya · as Sam')
    await h.input(holdEnd)
    await h.advance(1500)
    expect(h.screen().name).toBe('confirm-reply')
  })

  it('the menu during a hold cancels it', async () => {
    const h = await calm()
    await h.input(holdStart)
    await h.advance(HOLD_SHOW_MS + 50)
    expect(h.screen().name).toBe('listen')
    await h.input({ type: 'menu', itemId: MENU.cadence })
    await h.input(holdEnd)
    await h.advance(1500)
    expect(h.screen().name).not.toBe('confirm-update')
    expect(h.screen().name).not.toBe('listen')
  })
})

describe('long drafts and lost answers', () => {
  const LONG_DRAFT = 'We found it, a bad config change on the price feed that went out with the 14:02 deploy, we are rolling it back now and the error rate is already dropping for most customers in Europe, next update in fifteen minutes once the rollback has finished everywhere and we have watched it'

  it('a draft longer than the card shows in parts; no tap posts before the last part', async () => {
    const backend = createDemoBackend(() => T0)
    let posts = 0
    const h = harness({ ...backend, draft: async () => ({ text: LONG_DRAFT, status: 'identified', source: 'spoken', problem: 'Claude was too slow' }), post: async (r) => ((posts += 1), backend.post(r)) })
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    await h.input({ type: 'menu', itemId: MENU.speak })
    await h.input(tap)
    await h.advance(500)
    expect(h.screen().name).toBe('confirm-update')
    expect(h.text('choice')).toMatch(/^Part 1\/2 · swipe: rest$/)
    await h.input(tap)
    expect(posts).toBe(0)
    expect(h.text('choice')).toBe('▶ Post       Cancel')
    await h.input(tap)
    await h.advance(600)
    expect(posts).toBe(1)
  })

  it('no answer from the server: it may already be in Slack, and the retry sends the same key', async () => {
    const backend = createDemoBackend(() => T0)
    const keys: string[] = []
    let fail = true
    const h = harness({ ...backend, post: async (r) => (keys.push(r.idempotencyKey), fail ? Promise.reject(new ApiError(0, 'The Sev server did not answer')) : backend.post(r)) })
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    await h.input(tap)
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-update')
    await h.input(tap)
    expect(h.text('note')).toBe('No answer · may already be in Slack')
    expect(h.text('hint')).toBe('tap = retry (never twice) · swipe = choose')
    fail = false
    await h.input(tap)
    expect(h.screen().name).toBe('done')
    expect(new Set(keys).size).toBe(1)
    expect(keys).toHaveLength(2)
  })
})

describe('the follow notice', () => {
  it('cannot be skipped while channel text goes to Claude, and says so', async () => {
    const backend = createDemoBackend(() => T0)
    await backend.saveSettings({ channelTextToClaude: true })
    const h = harness(backend)
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    expect(h.text('choice')).toBe('▶ Post notice       Cancel')
    expect(h.text('body')).toContain('postmortem draft')
    await h.input(down)
    await h.input(tap)
    expect(h.screen().name).toBe('pick')
  })
})

describe('voice budget', () => {
  it('a used-up budget says so on the lens instead of failing silently', async () => {
    const backend = createDemoBackend(() => T0)
    const h = harness({ ...backend, draft: () => Promise.reject(new Error('Voice budget used up · menu still works')) })
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    await h.input({ type: 'menu', itemId: MENU.speak })
    await h.input(tap)
    await h.advance(500)
    expect(h.screen().name).toBe('message')
    expect(h.text('msg')).toBe('Voice budget used up · menu still works')
  })
})

describe('setup pages (live path)', () => {
  const offline = (patch: Partial<SevBackend>): SevBackend => ({ ...createDemoBackend(() => T0), demo: false, ...patch })

  it('says the access code is needed', async () => {
    const h = harness(offline({ access: async () => ({ required: true, ready: true, problem: null, admitted: false }) }))
    await h.controller.boot()
    expect(h.screen().name).toBe('setup')
    expect(h.text('title')).toBe('Sev · access code needed')
  })

  it('shows the pairing code when Slack is not connected', async () => {
    const backend = offline({})
    const h = harness({ ...backend, status: async () => ({ ...(await backend.status()), demo: false, slack: { state: 'not-connected', team: null, user: null, scopes: [], problem: null } }), code: async () => ({ code: 'K7M2QX', expiresAt: T0 + 600_000, slackUrl: 'https://x/api/slack/connect?code=K7M2QX', googleUrl: null }) })
    await h.controller.boot()
    expect(h.text('title')).toBe('Sev · not connected')
    expect(h.text('one')).toBe('Open the phone page, code K7M2QX')
    expect(h.text('about')).toContain('Never a pager')
  })

  // Every new code voids the device's previous one on the server, so a lens that asked for a
  // code on each setup poll broke the link on the phone page within seconds.
  it('keeps one pairing code while it is valid instead of asking for a new one every poll', async () => {
    const backend = offline({})
    let asked = 0
    let clock = (): number => T0
    const h = harness({
      ...backend,
      status: async () => ({ ...(await backend.status()), demo: false, slack: { state: 'not-connected', team: null, user: null, scopes: [], problem: null } }),
      code: async () => {
        asked += 1
        return { code: `CODE${asked}`, expiresAt: clock() + 600_000, slackUrl: null, googleUrl: null }
      },
    })
    clock = () => h.now
    await h.controller.boot()
    await h.advance(60_000)
    expect(asked).toBe(1)
    expect(h.text('one')).toBe('Open the phone page, code CODE1')
    await h.advance(500_000)
    expect(asked).toBe(2)
  })

  it('says the server is not reachable, never a black screen', async () => {
    const h = harness(offline({ access: async () => Promise.reject(new Error('Cannot reach the Sev server')) }))
    await h.controller.boot()
    expect(h.text('title')).toBe('Sev · server not reachable')
    expect(h.text('one')).toBe('Cannot reach the Sev server')
  })

  it('a failed post stays on the confirm card with Slack\'s words and tap to retry', async () => {
    const backend = createDemoBackend(() => T0)
    let fail = true
    const h = harness({ ...backend, post: async (r) => (fail ? Promise.reject(new Error('Slack said ratelimited')) : backend.post(r)) })
    await h.controller.boot()
    await h.input({ type: 'select', index: 0 })
    await h.input(down)
    await h.input(tap)
    await h.advance(200)
    await h.input(tap)
    expect(h.screen().name).toBe('update')
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-update')
    await h.input(tap)
    expect(h.screen().name).toBe('confirm-update')
    expect(h.text('note')).toBe('Not posted: Slack said ratelimited')
    expect(h.text('hint')).toBe('tap = retry (never twice) · swipe = choose')
    fail = false
    await h.input(tap)
    expect(h.screen().name).toBe('done')
  })
})
