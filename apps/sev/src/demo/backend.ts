// DEMO (?demo=1): a made-up incident for building and the simulator check, with no server and
// no keys. It runs the same rules, defaults and template as the real path; every page says
// DEMO. The submission video never uses it.
import { afterUpdate, elapsed, nextUpdateAt, snoozeUpdate, withCadence, withStatus, type Session } from '../../shared/incident'
import { MESSAGE_TTL_MS, plainText, tsToMs, type StoredMessage } from '../../shared/messages'
import { lastOwnTopLevel, pickCards } from '../../shared/rules'
import { defaultSettings } from '../../shared/settings'
import { nextWorkingDays } from '../../shared/slots'
import { DEFAULT_TEMPLATE, renderReply, renderUpdate } from '../../shared/template'
import { clock, dayLabel, MINUTE, zonedTime } from '../../shared/time'
import type { ChannelRow, Draft, NowView, Settings, StatusView } from '../../shared/types'
import type { SevBackend } from '../backend'

export const DEMO_USER = { id: 'U0DEMOSAM1', name: 'Sam' }
export const DEMO_PEOPLE: Readonly<Record<string, string>> = { U0DEMOMAYA: 'Maya', U0DEMODEV1: 'Dev', [DEMO_USER.id]: DEMO_USER.name }
/** What the scripted microphone "hears" in DEMO. */
export const DEMO_SPOKEN = 'We found it, a bad config change on the feed, rolling back, next update in fifteen'
export const DEMO_REPLY_SPOKEN = 'About twenty minutes, we are rolling back'

/** Seconds after the session starts that each made-up message arrives. */
const SCRIPT: ReadonlyArray<{ at: number; user: string; text: string; reply?: boolean }> = [
  { at: 3, user: 'U0DEMOMAYA', text: 'Customers asking, ETA?' },
  { at: 6, user: 'U0DEMODEV1', text: 'Error rate on the feed is back to 12% after the 14:02 deploy' },
  { at: 75, user: 'U0DEMODEV1', text: `<@${DEMO_USER.id}> revert is merged, can you confirm in here?` },
]

/** The update falls due this many seconds after the session starts, so the walk sees it. */
export const DEMO_UPDATE_DUE_S = 30

const sleep = (ms: number, wait: (ms: number) => Promise<void>) => wait(ms)
const tsOf = (ms: number, n: number) => `${Math.floor(ms / 1000)}.${String(n).padStart(6, '0')}`

export function createDemoBackend(now: () => number, wait: (ms: number) => Promise<void> = async () => undefined): SevBackend & { readonly spoken: (mode: 'update' | 'reply') => string } {
  let settings: Settings = { ...defaultSettings(Intl.DateTimeFormat().resolvedOptions().timeZone), stakeholders: [{ userId: 'U0DEMOMAYA', name: 'Maya', role: 'Support' }] }
  let session: Session | null = null
  let own: StoredMessage[] = []
  const skipped = new Set<string>()
  let seq = 1
  /** When the wearer opened the DEMO session: the made-up messages arrive relative to it. */
  let openedAt = now()

  const channels: ChannelRow[] = [
    { id: 'C0DEMOFEED', name: 'inc-price-feed', isPrivate: false, created: now() - 3 * MINUTE },
    { id: 'G0DEMOPAY1', name: 'inc-checkout', isPrivate: true, created: now() - 2 * 60 * MINUTE },
  ]

  function scripted(): StoredMessage[] {
    return SCRIPT.filter((m) => now() >= openedAt + m.at * 1000).map((m, i) => ({ ts: tsOf(openedAt + m.at * 1000, 100 + i), user: m.user, text: m.text, threadTs: null, parentUser: null, expiresAt: openedAt + MESSAGE_TTL_MS }))
  }

  const status = (): StatusView => ({
    demo: true,
    slack: { state: 'ready', team: 'DEMO workspace', user: DEMO_USER.name, scopes: ['channels:history', 'groups:history', 'channels:read', 'groups:read', 'users:read', 'chat:write', 'reactions:write'], problem: null },
    google: { state: 'ready', email: 'you@demo.example', problem: null },
    ai: true,
    settings,
    session,
  })

  const open = (): Session => {
    if (!session) throw new Error('No open incident: pick a channel first')
    return session
  }

  const backend: SevBackend & { readonly spoken: (mode: 'update' | 'reply') => string } = {
    demo: true,
    spoken: (mode) => (mode === 'reply' ? DEMO_REPLY_SPOKEN : DEMO_SPOKEN),
    access: async () => ({ required: false, ready: true, problem: null, admitted: true }),
    admit: async () => ({ required: false, ready: true, problem: null, admitted: true }),
    status: async () => status(),
    code: async () => ({ code: 'DEMO42', expiresAt: now() + 10 * MINUTE, slackUrl: null, googleUrl: null }),
    channels: async () => {
      await sleep(150, wait)
      return channels
    },
    async start(channelId, notice) {
      const channel = channels.find((c) => c.id === channelId) ?? channels[0]!
      // The made-up incident runs almost a cadence already, so the update falls due DEMO_UPDATE_DUE_S in.
      openedAt = now()
      const startedAt = openedAt - (15 * 60 - DEMO_UPDATE_DUE_S) * 1000
      session = { id: `demo-${seq++}`, teamId: 'T0DEMO', channelId: channel.id, channelName: channel.name, userId: DEMO_USER.id, userName: DEMO_USER.name, status: 'investigating', startedAt, cadenceMin: 15, lastUpdateAt: null, updateSnoozedUntil: null }
      own = notice ? [{ ts: tsOf(startedAt, 1), user: DEMO_USER.id, text: 'Sam follows this channel on Sev', threadTs: null, parentUser: null, expiresAt: openedAt + MESSAGE_TTL_MS }] : []
      skipped.clear()
      return session
    },
    async now(): Promise<NowView> {
      const base = { demo: true, template: DEFAULT_TEMPLATE, tz: settings.tz, serverNow: now(), problem: null } as const
      if (!session) return { ...base, session: null, card: null, more: 0, nextUpdateAt: null, lastEventAt: null }
      // The notice is not an update: the made-up timer keeps its own due time.
      const messages = [...scripted(), ...own.filter((m) => m.ts !== tsOf(session!.startedAt, 1))]
      const cards = pickCards({ session, messages, stakeholders: settings.stakeholders, skipped, now: now() })
      const first = cards[0] ?? null
      const card = first ? { ...first, text: first.text === null ? null : plainText(first.text, DEMO_PEOPLE), name: first.user ? (DEMO_PEOPLE[first.user] ?? 'Someone') : null, role: settings.stakeholders.find((s) => s.userId === first.user)?.role ?? null } : null
      const newest = messages.reduce((n, m) => Math.max(n, tsToMs(m.ts)), 0)
      return { ...base, session, card, more: Math.max(0, cards.length - 1), nextUpdateAt: nextUpdateAt(session, lastOwnTopLevel(session, messages)), lastEventAt: newest || null }
    },
    async post(request) {
      const s = open()
      await sleep(400, wait)
      const ts = tsOf(now(), 500 + seq++)
      own = [...own, { ts, user: DEMO_USER.id, text: request.text, threadTs: request.threadTs, parentUser: null, expiresAt: now() + MESSAGE_TTL_MS }]
      if (request.kind === 'update') session = afterUpdate(s, now(), request.status ?? s.status)
      return { ok: true, ts, at: now(), duplicate: false }
    },
    react: async () => sleep(200, wait),
    setStatus: async (st) => (session = withStatus(open(), st)),
    setCadence: async (minutes) => (session = withCadence(open(), minutes)),
    async skip(cardId) {
      if (cardId === 'update') session = snoozeUpdate(open(), now())
      else skipped.add(cardId)
      return open()
    },
    transcribe: async () => ({ text: DEMO_SPOKEN, nothingHeard: false }),
    async draft(text, mode): Promise<Draft> {
      const s = open()
      await sleep(900, wait)
      const next = clock(now() + 15 * MINUTE, settings.tz)
      // Made up like the rest of DEMO: the answer a careful Claude gives for the scripted sentence.
      if (mode === 'reply') return { text: renderReply({ action: text === DEMO_REPLY_SPOKEN ? 'About 20 minutes, rolling back' : text, impact: '', next }), status: s.status, source: 'claude', problem: null }
      const known = text === DEMO_SPOKEN
      return { text: renderUpdate(settings.template, { status: known ? 'identified' : s.status, impact: '', action: known ? 'Bad config change on the feed, rolling back' : text, next }), status: known ? 'identified' : s.status, source: 'claude', problem: null }
    },
    async resolve() {
      const s = open()
      await sleep(1500, wait)
      const day = nextWorkingDays(now(), 1, settings.tz)[0]!
      // Nothing reaches Slack in DEMO, so there is no Slack reference to show (postedTs null).
      const result = { ok: true as const, duration: elapsed(s.startedAt, now()), docUrl: 'https://docs.google.com/document/d/DEMO', docTitle: `Postmortem draft: #${s.channelName} (${dayLabel(s.startedAt, settings.tz)})`, review: { start: zonedTime(day, 10, 0, settings.tz), link: null }, posted: true, postedTs: null, problems: [] }
      session = null
      own = []
      return result
    },
    end: async () => {
      session = null
      own = []
    },
    async saveSettings(change) {
      settings = { ...settings, ...change }
      return settings
    },
    members: async () => [
      { userId: 'U0DEMODEV1', name: 'Dev' },
      { userId: 'U0DEMOMAYA', name: 'Maya' },
    ],
    disconnectSlack: async () => undefined,
    disconnectGoogle: async () => undefined,
    deleteData: async () => {
      session = null
      own = []
    },
  }
  return backend
}
