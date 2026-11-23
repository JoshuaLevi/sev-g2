// Everything Sev keeps, one key per item (the store has no atomic append: two writers on one
// list would lose an item). Every message and follow carries expiresAt; reads drop and delete
// what has expired, and resolving an incident deletes its keys at once.
//   sev:follow:<team>:<channel>:<device>   this device follows this channel (24 h, refreshed)
//   sev:msg:<team>:<channel>:<ts>          one message of a followed channel (24 h)
//   sev:session:<device>                   the open incident session
//   sev:log:<session>:<at>-<n>             the wearer's own posts and status changes
//   sev:skip:<session>:<card>              a card the wearer skipped
//   sev:posted:<device>:<key>              an idempotency key: this post already happened
//   sev:user:<team>:<user>                 a Slack display name (1 h)
//   sev:settings:<device>                  phone page settings
import type { Store } from '@headsup/server/store'
import type { LogEntry, Session } from '../shared/incident'
import { MESSAGE_TTL_MS, type StoredMessage } from '../shared/messages'
import { defaultSettings } from '../shared/settings'
import type { ResolveResult, Settings } from '../shared/types'

export const FOLLOW_TTL_MS = 24 * 60 * 60_000
export const NAME_TTL_MS = 60 * 60_000
export const POSTED_TTL_MS = 24 * 60 * 60_000

export const keys = {
  followPrefix: (team: string, channel: string) => `sev:follow:${team}:${channel}:`,
  follow: (team: string, channel: string, device: string) => `sev:follow:${team}:${channel}:${device}`,
  msgPrefix: (team: string, channel: string) => `sev:msg:${team}:${channel}:`,
  msg: (team: string, channel: string, ts: string) => `sev:msg:${team}:${channel}:${ts}`,
  session: (device: string) => `sev:session:${device}`,
  logPrefix: (session: string) => `sev:log:${session}:`,
  skipPrefix: (session: string) => `sev:skip:${session}:`,
  skip: (session: string, card: string) => `sev:skip:${session}:${card}`,
  postedPrefix: (device: string) => `sev:posted:${device}:`,
  posted: (device: string, key: string) => `sev:posted:${device}:${key}`,
  user: (team: string, user: string) => `sev:user:${team}:${user}`,
  settings: (device: string) => `sev:settings:${device}`,
} as const

export interface Follow {
  readonly deviceId: string
  readonly sessionId: string
  readonly expiresAt: number
}

export interface Posted {
  readonly ts: string
  readonly at: number
  readonly expiresAt: number
  /** A resolve answers the same result again. */
  readonly result?: ResolveResult
}

export function createRecords(store: Store, now: () => number) {
  /** Live values under a prefix; expired ones are deleted on the way (best effort). */
  async function live<T extends { expiresAt: number }>(prefix: string): Promise<Array<{ key: string; value: T }>> {
    const rows = await store.list<T>(prefix)
    const t = now()
    const expired = rows.filter((r) => !(r.value?.expiresAt > t))
    // A handful per read keeps a request fast; the rest go on later reads or at resolve.
    await Promise.all(expired.slice(0, 20).map((r) => store.delete(r.key).catch(() => undefined)))
    return rows.filter((r) => r.value?.expiresAt > t)
  }

  return {
    async followers(team: string, channel: string): Promise<Follow[]> {
      return (await live<Follow>(keys.followPrefix(team, channel))).map((r) => r.value)
    },
    follow: (team: string, channel: string, follow: Follow) => store.set(keys.follow(team, channel, follow.deviceId), follow),
    unfollow: (team: string, channel: string, device: string) => store.delete(keys.follow(team, channel, device)),

    async messages(team: string, channel: string): Promise<StoredMessage[]> {
      return (await live<StoredMessage>(keys.msgPrefix(team, channel))).map((r) => r.value)
    },
    putMessage: (team: string, channel: string, message: StoredMessage) => store.set(keys.msg(team, channel, message.ts), message),
    deleteMessage: (team: string, channel: string, ts: string) => store.delete(keys.msg(team, channel, ts)),
    async deleteMessages(team: string, channel: string): Promise<number> {
      const rows = await store.list(keys.msgPrefix(team, channel))
      await Promise.all(rows.map((r) => store.delete(r.key)))
      return rows.length
    },
    messageExpiry: () => now() + MESSAGE_TTL_MS,

    session: (device: string) => store.get<Session>(keys.session(device)),
    setSession: (device: string, session: Session) => store.set(keys.session(device), session),
    deleteSession: (device: string) => store.delete(keys.session(device)),

    async log(session: Session, entry: LogEntry): Promise<void> {
      // at plus a short random part: two entries in the same millisecond never collide.
      await store.set(`${keys.logPrefix(session.id)}${String(entry.at).padStart(15, '0')}-${Math.random().toString(36).slice(2, 6)}`, entry)
    },
    async logEntries(sessionId: string): Promise<LogEntry[]> {
      return (await store.list<LogEntry>(keys.logPrefix(sessionId))).map((r) => r.value).sort((a, b) => a.at - b.at)
    },

    skip: (sessionId: string, card: string) => store.set(keys.skip(sessionId, card), { at: now() }),
    async skipped(sessionId: string): Promise<Set<string>> {
      const prefix = keys.skipPrefix(sessionId)
      return new Set((await store.list(prefix)).map((r) => r.key.slice(prefix.length)))
    },

    async posted(device: string, key: string): Promise<Posted | null> {
      const p = await store.get<Posted>(keys.posted(device, key))
      return p && p.expiresAt > now() ? p : null
    },
    markPosted: (device: string, key: string, ts: string, result?: ResolveResult) => store.set(keys.posted(device, key), { ts, at: now(), expiresAt: now() + POSTED_TTL_MS, ...(result ? { result } : {}) } satisfies Posted),

    async cachedName(team: string, user: string): Promise<string | null> {
      const hit = await store.get<{ name: string; at: number }>(keys.user(team, user))
      return hit && now() - hit.at < NAME_TTL_MS ? hit.name : null
    },
    cacheName: (team: string, user: string, name: string) => store.set(keys.user(team, user), { name, at: now() }),

    async settings(device: string, tz?: string): Promise<Settings> {
      const saved = await store.get<Partial<Settings>>(keys.settings(device))
      return { ...defaultSettings(tz), ...(saved ?? {}) }
    },
    saveSettings: (device: string, settings: Settings) => store.set(keys.settings(device), settings),

    /** Every key of one session (logs, skips), the session itself and this device's follow. */
    async deleteSessionData(device: string, session: Session): Promise<void> {
      const rows = [...(await store.list(keys.logPrefix(session.id))), ...(await store.list(keys.skipPrefix(session.id)))]
      await Promise.all(rows.map((r) => store.delete(r.key)))
      await store.delete(keys.follow(session.teamId, session.channelId, device))
      await store.delete(keys.session(device))
    },

    async deleteByPrefix(prefix: string): Promise<number> {
      const rows = await store.list(prefix)
      await Promise.all(rows.map((r) => store.delete(r.key)))
      return rows.length
    },
  }
}

export type Records = ReturnType<typeof createRecords>
