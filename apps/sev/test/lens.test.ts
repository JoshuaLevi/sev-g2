// Every lens page passes the hardware limits and fits its boxes, also with long names and
// messages; the hierarchy is right (one brightest thing); the menu stays within 10 x 32 bytes.
import { describe, expect, it } from 'vitest'
import { validateSpec } from '@headsup/core/screens/limits'
import type { ScreenSpec, TextSpec } from '@headsup/core/screens/spec'
import type { Session } from '../shared/incident'
import { cadenceRingKey, calmPage, cardPage, channelRowText, CONFIRM_LINES, confirmPage, confirmParts, DEMO_NO_SLACK, donePage, heardPage, listenPage, messagePage, noChannelsPage, noticePage, pickPage, postedLines, quietPage, resolvedPage, resolvePage, SESSION_MENU, setupPage, TILE, updatePage, type Header } from '../src/screens/pages'
import { charsFor, textWidth } from '../src/screens/kit'
import { followNotice } from '../shared/defaults'
import { ACTION_MAX, IMPACT_MAX, spokenFallback } from '../server/claude/format'
import { EVAL_SET } from '../scripts/claude-eval-set'
import { DEFAULT_TEMPLATE, lensDraft, renderReply, renderUpdate } from '../shared/template'
import { lensText } from '../src/screens/kit'

const LONG = 'Supercalifragilistic expialidocious message that keeps going well past what any lens line could ever show at once, and then some more words'
const texts = (spec: ScreenSpec) => spec.containers.filter((c): c is TextSpec => c.kind === 'text' && !c.capture)
const MISSING = /[░▓▀✓✔⏸⏱…]/
const T0 = Date.UTC(2026, 10, 23, 13, 0, 0)
const session: Session = { id: 's', teamId: 'T', channelId: 'C', channelName: 'inc-price-feed-with-a-very-long-channel-name-indeed', userId: 'U', userName: 'Joshua Levi-Supercalifragilistic', status: 'investigating', startedAt: T0 - 23 * 60_000, cadenceMin: 15, lastUpdateAt: null, updateSnoozedUntil: null }
const h: Header = { session, due: T0 + 4 * 60_000, now: T0 }
/** A ts as Slack returns it: 14:31:07 in Amsterdam on the T0 day. */
const SLACK_TS = '1795440667.004211'

function checkFits(spec: ScreenSpec) {
  expect(validateSpec(spec), spec.name).toEqual([])
  for (const t of texts(spec)) {
    const lines = t.content.split('\n')
    const capacity = Math.floor((t.height - 2 * t.padding) / 27)
    expect(lines.length, `${spec.name}/${t.name} lines`).toBeLessThanOrEqual(Math.max(1, capacity))
    for (const line of lines) {
      if (/^ {4,}/.test(line)) expect(textWidth(line), `${spec.name}/${t.name}: "${line}"`).toBeLessThanOrEqual(t.width - 2 * t.padding - 10)
      else expect(line.length, `${spec.name}/${t.name}: "${line}"`).toBeLessThanOrEqual(charsFor(t.width) + 2)
    }
    expect(MISSING.test(t.content), `${spec.name}/${t.name} uses a glyph the font drops`).toBe(false)
  }
}

const allPages = (demo: boolean): ScreenSpec[] => [
  setupPage('Sev · not connected', 'Open the phone page, code K7M2QX', LONG, demo),
  pickPage(Array.from({ length: 25 }, (_, i) => ({ id: `C${i}`, name: `inc-${LONG.replace(/ /g, '-')}`, isPrivate: i % 2 === 0, created: T0 - i * 3_600_000 })), T0, demo),
  noChannelsPage('inc-', null, demo),
  noChannelsPage('inc-', LONG, demo),
  noticePage(session.channelName, session.userName, followNotice(session.userName), 1, false, demo),
  calmPage(h, 'Europe/Amsterdam', LONG, demo),
  quietPage(h, demo),
  cardPage(h, { id: 'msg:1.1', who: 'Maximiliana Supercalifragilistic (Support)', why: 'replied to you:', message: LONG, option: LONG, index: 2, count: 4, more: 12, fresh: '' }, demo),
  cardPage(h, { id: 'msg:1.2', who: 'Maya (Support)', why: 'asks:', message: 'Customers asking, ETA?', option: 'Still investigating. Next update 14:45.', index: 0, count: 4, more: 0, fresh: LONG }, demo),
  updatePage(h, { title: LONG, option: LONG, index: 6, count: 7, fresh: '' }, demo),
  ...confirmParts(`${LONG} ${LONG}`).map((lines, part, all) => confirmPage({ kind: 'reply', dest: `-> #${session.channelName} · thread Maya · as ${session.userName}`, lines, part, parts: all.length, note: LONG, retry: false, choice: 1, busy: false }, demo)),
  confirmPage({ kind: 'update', dest: '-> #inc-price-feed · as Joshua', lines: confirmParts('Identified · Bad config on the price feed, rolling back · Next update 15:00')[0]!, part: 0, parts: 1, note: 'Claude draft · check before posting', retry: false, choice: 0, busy: true }, demo),
  listenPage(`-> #${session.channelName} · update`, 15, demo),
  heardPage(LONG, demo),
  resolvePage({ channel: session.channelName, duration: '2h 05m', userName: session.userName, google: true, choice: 2, busy: false }, demo),
  resolvePage({ channel: 'inc-x', duration: '48m', userName: 'Joshua', google: false, choice: 0, busy: true }, demo),
  resolvedPage({ ok: true, duration: '48m', docUrl: 'https://docs.google.com/x', docTitle: `Postmortem draft: #${session.channelName} (Mon 23 Nov)`, review: { start: T0 + 86_400_000, link: null }, posted: true, postedTs: SLACK_TS, problems: [LONG, LONG] }, 'Europe/Amsterdam', demo),
  resolvedPage({ ok: true, duration: '48m', docUrl: null, docTitle: null, review: null, posted: false, postedTs: null, problems: [LONG] }, 'Europe/Amsterdam', demo),
  donePage('Posted', `14:31:07 · as ${session.userName}`, 'done-2', demo ? DEMO_NO_SLACK : 'Slack link p...004211'),
  messagePage(LONG, LONG, 'tap = back', demo),
]

describe('lens pages', () => {
  it('fit the limits with long content, live and DEMO', () => {
    allPages(false).forEach(checkFits)
    allPages(true).forEach(checkFits)
  })

  it('DEMO says so on every page that has text', () => {
    for (const page of allPages(true)) expect(texts(page).some((t) => t.content.includes('DEMO')), page.name).toBe(true)
    for (const page of allPages(false)) expect(texts(page).some((t) => t.content.includes('DEMO')), page.name).toBe(false)
  })

  it('the card: header dim, the message brightest, the sender tile beside the words, the default under it', () => {
    const page = cardPage(h, { id: 'msg:1.2', who: 'Maya (Support)', why: 'asks:', message: 'Customers asking, ETA?', option: 'Still investigating. Next update 14:45.', index: 0, count: 4, more: 2, fresh: '' }, false)
    const byName = Object.fromEntries(texts(page).map((t) => [t.name, t]))
    expect(byName.head!.content).toBe('#inc-price-feed-with-a... · 23m · update in 4m')
    expect(byName.head!.brightness).toBe(2)
    expect(byName.msg!.content).toBe('Customers asking, ETA?')
    expect(byName.msg!.brightness).toBe(4)
    expect(byName.opt!.content).toBe('▶ Still investigating. Next update 14:45.')
    expect(byName.dots!.content).toBe('●○○○ 1 of 4 · +2 waiting')
    expect(byName.hint!.brightness).toBe(1)
    expect(texts(page).filter((t) => t.brightness === 4)).toHaveLength(1)
    const tile = page.containers.find((c) => c.kind === 'image')!
    expect(tile).toMatchObject({ x: TILE.x, width: 96, imageKey: 'initials-MA' })
    expect(page.menu).toBe(SESSION_MENU)
  })

  it('the confirm card names the destination and "as" before every post', () => {
    const page = confirmPage({ kind: 'reply', dest: '-> #inc-price-feed · thread Maya · as Joshua', lines: confirmParts('Still investigating. Next update 14:45.')[0]!, part: 0, parts: 1, note: 'Tap default · no AI', retry: false, choice: 0, busy: false }, false)
    const byName = Object.fromEntries(texts(page).map((t) => [t.name, t.content]))
    expect(byName.dest).toBe('-> #inc-price-feed · thread Maya · as Joshua')
    expect(byName.choice).toBe('▶ Post       Cancel')
  })

  it('the quiet page is one small corner value beside a 56 px cadence ring', () => {
    const page = quietPage(h, false)
    expect(texts(page)).toHaveLength(1)
    expect(texts(page)[0]!).toMatchObject({ x: 290, width: 222, brightness: 2 })
    expect(texts(page)[0]!.content.trim()).toBe('INC 23m')
    expect(page.containers.find((c) => c.kind === 'image')).toMatchObject({ x: 520, y: 0, width: 56, height: 56, imageKey: 'ring-56-counting-267-4' })
  })

  it('the calm page has a 128 px cadence ring at (440,41); rows 1-3 make room, row 4 stays empty', () => {
    const page = calmPage(h, 'Europe/Amsterdam', 'Slack: last message 2 min ago', false)
    const ring = page.containers.find((c) => c.kind === 'image')!
    expect(ring).toMatchObject({ x: 440, y: 41, width: 128, height: 128, imageKey: 'ring-128-counting-267-4' })
    for (const t of texts(page).filter((t) => t.y >= 41 && t.y < 169)) expect(t.width, t.name).toBeLessThanOrEqual(432)
    expect(texts(page).some((t) => t.y === 164)).toBe(false)
  })

  it('the ring key follows whole minutes and the state: counting, due in the first minute, then late', () => {
    const MIN = 60_000
    const due = T0 + 4 * MIN
    const key = (now: number) => cadenceRingKey({ session, due, now }, 128)
    expect(key(due - 4 * MIN)).toBe('ring-128-counting-267-4')
    expect(key(due - 4 * MIN + 30_000)).toBe('ring-128-counting-267-4')
    expect(key(due - 3 * MIN + 1)).toBe('ring-128-counting-200-3')
    expect(key(due - 20_000)).toBe('ring-128-counting-67-1')
    expect(key(due)).toBe('ring-128-due-0-0')
    expect(key(due + 59_000)).toBe('ring-128-due-0-0')
    expect(key(due + MIN)).toBe('ring-128-late-0-')
    // A cadence of 60: 40 minutes left is two thirds of the ring.
    expect(cadenceRingKey({ session: { ...session, cadenceMin: 60 }, due: T0 + 40 * MIN, now: T0 }, 56)).toBe('ring-56-counting-667-40')
    // At most one image per minute: 60 one-second steps give at most two keys.
    expect(new Set(Array.from({ length: 60 }, (_, i) => key(due - 10 * MIN + i * 1000))).size).toBeLessThanOrEqual(2)
  })

  it('the Posted page names the post by Slack\'s own reference: its time to the second and its link digits', () => {
    const posted = postedLines(SLACK_TS, 'Joshua', 'Europe/Amsterdam', T0, false)
    expect(posted).toEqual({ detail: '14:31:07 · as Joshua', ref: 'Slack link p...004211' })
    const page = donePage('Posted', posted.detail, 'done-4', posted.ref)
    const byName = Object.fromEntries(texts(page).map((t) => [t.name, t]))
    expect(byName.word!.content).toBe('Posted')
    expect(byName.detail!.content).toBe('14:31:07 · as Joshua')
    expect(byName.ref!.content).toBe('Slack link p...004211')
    checkFits(page)
    // No ts from Slack: the server clock's minute, and no reference at all rather than a made-up one.
    expect(postedLines('', 'Joshua', 'Europe/Amsterdam', T0 + 31 * 60_000, false)).toEqual({ detail: '14:31 · as Joshua', ref: ' ' })
    // DEMO never reaches Slack and says so.
    expect(postedLines(SLACK_TS, 'Sam', 'Europe/Amsterdam', T0, true).ref).toBe('DEMO · nothing sent to Slack')
  })

  it('the resolved page shows the Doc title Drive stored, the review slot and the Resolved message in Slack', () => {
    const result = { ok: true as const, duration: '48m', docUrl: 'https://docs.google.com/document/d/doc123/edit', docTitle: 'Postmortem draft: #inc-price-feed (Mon 23 Nov)', review: { start: Date.UTC(2026, 10, 24, 9, 30), link: null }, posted: true, postedTs: SLACK_TS, problems: [] }
    const page = resolvedPage(result, 'Europe/Amsterdam', false)
    const byName = Object.fromEntries(texts(page).map((t) => [t.name, t.content]))
    expect(byName.title).toBe('Resolved · 48m')
    expect(byName.doc).toBe('Postmortem draft: #inc-price-feed (Mon 23 Nov)')
    expect(byName.rev).toBe('Review Tue 24 Nov 10:30 on your calendar')
    expect(byName.posted).toBe('Posted in Slack 14:31:07 · link p...004211')
    expect(byName.hint).toBe('Data deleted · tap = next incident')
    checkFits(page)
    // What failed says so, and nothing stands in for a reference a service did not give.
    const failed = resolvedPage({ ...result, docUrl: null, docTitle: null, review: null, posted: false, postedTs: null, problems: ['Not posted: Slack said ratelimited'] }, 'Europe/Amsterdam', false)
    const f = Object.fromEntries(texts(failed).map((t) => [t.name, t.content]))
    expect([f.doc, f.rev, f.posted, f.prob]).toEqual([' ', ' ', 'Not posted in Slack', 'Not done: Not posted: Slack said ratelimited'])
    expect(Object.fromEntries(texts(resolvedPage({ ...result, postedTs: null }, 'Europe/Amsterdam', false)).map((t) => [t.name, t.content])).posted).toBe('Resolved message posted in Slack')
    expect(Object.fromEntries(texts(resolvedPage({ ...result, postedTs: null }, 'Europe/Amsterdam', true)).map((t) => [t.name, t.content])).posted).toBe(DEMO_NO_SLACK)
  })

  it('the menu fits: at most 10 items of at most 32 bytes', () => {
    expect(SESSION_MENU.length).toBeLessThanOrEqual(10)
    for (const item of SESSION_MENU) expect(new TextEncoder().encode(item.label).length).toBeLessThanOrEqual(32)
  })

  it('channel rows fit the list limit in bytes', () => {
    const row = channelRowText({ id: 'C1', name: 'inc-édge-feed-ünïcode-'.repeat(5), isPrivate: true, created: T0 - 3 * 60_000 }, T0)
    expect(new TextEncoder().encode(row).length).toBeLessThanOrEqual(63)
    expect(channelRowText({ id: 'C1', name: 'inc-price-feed', isPrivate: false, created: T0 - 3 * 60_000 }, T0)).toBe('#inc-price-feed · opened 3m ago')
  })
})

describe('the confirm card shows every word it posts', () => {
  const words = (text: string) => lensText(lensDraft(text)).split(/\s+/).filter(Boolean).join(' ')
  const shown = (text: string) => confirmParts(text).flat().join(' ').split(/\s+/).filter(Boolean).join(' ')
  const drafts = [
    ...EVAL_SET.map((c) => (c.mode === 'reply' ? renderReply({ action: c.good.action, impact: c.good.impact, next: '15:00' }) : renderUpdate(DEFAULT_TEMPLATE, { status: c.good.status, impact: c.good.impact, action: c.good.action, next: '15:00' }))),
    // The longest a Claude update can be, and the longest the words as spoken can be.
    renderUpdate(DEFAULT_TEMPLATE, { status: 'investigating', impact: 'impact '.repeat(20).slice(0, IMPACT_MAX).trim(), action: 'rolling back the price feed config '.repeat(6).slice(0, ACTION_MAX).trim(), next: '15:00' }),
    spokenFallback('we found it '.repeat(40), 'identified').action,
    'averyveryverylongwordwithoutanyspacesthatdoesnotfitononelensline at all',
  ]

  it('every eval draft and the longest drafts keep every word: no "..." and no word lost', () => {
    for (const text of drafts) {
      const parts = confirmParts(text)
      const max = charsFor(576)
      expect(shown(text), text).toBe(words(text).replace(new RegExp(`(\\S{${max}})(?=\\S)`, 'g'), '$1 '))
      for (const lines of parts) {
        expect(lines.length).toBeLessThanOrEqual(CONFIRM_LINES)
        for (const l of lines) expect(l.endsWith('...') && !text.includes('...'), `"${l}"`).toBe(false)
      }
    }
  })

  it('a draft longer than the card is split, and Post appears only on the last part', () => {
    const text = spokenFallback('we found it '.repeat(40), 'identified').action
    const parts = confirmParts(text)
    expect(parts.length).toBeGreaterThan(1)
    const page = (part: number) => confirmPage({ kind: 'update', dest: '-> #inc-x · as Joshua', lines: parts[part]!, part, parts: parts.length, note: 'Your words as heard', retry: false, choice: 0, busy: false }, false)
    const choiceOf = (p: ScreenSpec) => texts(p).find((t) => t.name === 'choice')!.content
    expect(choiceOf(page(0))).toBe(`Part 1/${parts.length} · swipe: rest`)
    expect(choiceOf(page(0))).not.toContain('Post')
    expect(choiceOf(page(parts.length - 1))).toBe('▶ Post       Cancel')
    for (let i = 0; i < parts.length; i += 1) checkFits(page(i))
  })

  it('after no answer it says the post may already be in Slack and that a retry never posts twice', () => {
    const page = confirmPage({ kind: 'reply', dest: '-> #inc-x · as Joshua', lines: ['Still investigating.'], part: 0, parts: 1, note: 'No answer · may already be in Slack', retry: true, choice: 0, busy: false }, false)
    expect(texts(page).find((t) => t.name === 'hint')!.content).toBe('tap = retry (never twice) · swipe = choose')
  })
})
