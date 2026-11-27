// The phone page (the Even app shows it under the glasses view): access code, connect Slack
// and Google, incident channels, stakeholders, the team template, the rhythm, the switches,
// what Sev keeps, and "Delete my data". No secret is ever shown here.
import { APP_NAME, TAGLINE } from '../../shared/brand'
import { CADENCES } from '../../shared/incident'
import { DEFAULT_TEMPLATE, renderUpdate, templateProblems } from '../../shared/template'
import { clock } from '../../shared/time'
import type { ChannelRow, MemberRow, PairCode, Settings, StatusView } from '../../shared/types'
import type { AccessView } from '@headsup/server/access'
import type { SevBackend } from '../backend'
import { button, el, link, section, toggle } from './dom'

export const REFRESH_MS = 6000

const SAMPLE = { status: 'identified', impact: 'Prices stale for some users', action: 'Bad config on the price feed, rolling back', next: '15:00' } as const

export interface PhonePage {
  refresh(): Promise<void>
}

export function mountPhonePage(root: HTMLElement, backend: SevBackend, now: () => number): PhonePage {
  let status: StatusView | null = null
  let access: AccessView | null = null
  let code: PairCode | null = null
  let problem: string | null = null
  let saved: string | null = null
  let channels: ChannelRow[] | null = null
  let membersOf: string | null = null
  let members: MemberRow[] = []
  let editing = false
  let deleteArmed = false
  const codeInput = el('input', { class: 'text', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Access code' })
  const template = el('textarea', { class: 'text', rows: '3', spellcheck: 'false' })
  const preview = el('p', { class: 'muted' })
  const prefix = el('input', { class: 'text', autocapitalize: 'off', spellcheck: 'false' })
  for (const input of [codeInput, template, prefix]) {
    input.addEventListener('focus', () => (editing = true))
    input.addEventListener('blur', () => (editing = false))
  }
  template.addEventListener('input', () => {
    const problems = templateProblems(template.value)
    preview.textContent = problems.length > 0 ? problems[0]! : `Preview: ${renderUpdate(template.value, SAMPLE)}`
  })

  async function act(run: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await run()
      saved = done
      problem = null
    } catch (error: unknown) {
      problem = error instanceof Error ? error.message : 'That did not work'
      saved = null
    }
    await refresh(true)
  }

  const save = (change: Partial<Settings>, done = 'Saved') => act(() => backend.saveSettings(change), done)

  async function ensureCode(): Promise<void> {
    if (code && code.expiresAt - now() > 60_000) return
    try {
      code = await backend.code()
    } catch (error: unknown) {
      problem = error instanceof Error ? error.message : 'No code'
    }
    draw()
  }

  function codeBlock(service: 'slack' | 'google'): HTMLElement {
    const label = service === 'slack' ? 'Connect Slack' : 'Connect Google'
    if (!code) return el('div', { class: 'row' }, button(label, () => void ensureCode(), 'primary'))
    const url = service === 'slack' ? code.slackUrl : code.googleUrl
    return el(
      'div',
      {},
      el('p', {}, `${service === 'slack' ? 'Slack' : 'Google'} sign-in needs a normal browser. Open this link in Safari or on a computer; the code is filled in:`),
      el('p', {}, el('code', { class: 'code' }, code.code), ` valid until ${clock(code.expiresAt)}, works once`),
      url ? el('div', { class: 'row' }, link(`Open the ${service === 'slack' ? 'Slack' : 'Google'} sign-in`, url), button('Copy link', () => void navigator.clipboard?.writeText(url))) : el('p', { class: 'warn' }, 'The server has no PUBLIC_URL yet (SETUP.md).'),
    )
  }

  function accessSection(): HTMLElement | null {
    if (!access || access.admitted) return null
    if (!access.ready) return section('Access code', el('p', { class: 'warn' }, `This ${APP_NAME} server is locked: ${access.problem ?? 'it has no access code'}. Set ACCESS_CODE on the server (SETUP.md), then open this page again.`))
    return section(
      'Access code',
      el('p', {}, `This ${APP_NAME} server only works for devices that know its access code. Type it once.`),
      codeInput,
      el('div', { class: 'row' }, button('Unlock', () => void act(async () => backend.admit(codeInput.value.trim()).then(() => (codeInput.value = '')), 'Unlocked'), 'primary')),
    )
  }

  function slackSection(s: StatusView): HTMLElement {
    const slack = s.slack
    if (slack.state === 'off') return section('1 · Slack', el('p', { class: 'warn' }, `Slack is not set up on the server: ${slack.problem ?? 'see SETUP.md'}.`))
    if (slack.state === 'ready') return section('1 · Slack', el('p', {}, `Connected as ${slack.user ?? 'you'} in ${slack.team ?? 'your workspace'}.`), el('p', { class: 'muted' }, `Permissions: ${slack.scopes.join(', ') || 'none listed'}. Sev posts only what you confirm on the lens, as you.`), el('div', { class: 'row' }, button('Disconnect Slack', () => void act(() => backend.disconnectSlack(), 'Slack disconnected'))))
    return section('1 · Slack', slack.problem ? el('p', { class: 'warn' }, slack.problem) : null, el('p', { class: 'muted' }, 'Sev reads only the incident channel you follow, and posts as you after you confirm on the lens. No DMs.'), codeBlock('slack'))
  }

  function googleSection(s: StatusView): HTMLElement {
    const g = s.google
    if (g.state === 'off') return section('2 · Google (after the incident)', el('p', { class: 'muted' }, 'Not set up on the server: the postmortem draft and the review slot are off. Slack works without it.'))
    if (g.state === 'ready') return section('2 · Google (after the incident)', el('p', {}, 'Connected: the postmortem draft goes to your Drive (Sev sees only files it made), the review slot to your own calendar (free/busy only, nobody invited).'), el('div', { class: 'row' }, button('Disconnect Google', () => void act(() => backend.disconnectGoogle(), 'Google disconnected'))))
    return section('2 · Google (after the incident)', g.problem ? el('p', { class: 'warn' }, g.problem) : null, el('p', { class: 'muted' }, 'For the postmortem draft in Drive and a 30-minute review slot on your calendar when you resolve.'), codeBlock('google'))
  }

  function channelsSection(s: StatusView): HTMLElement {
    if (!editing) prefix.value = s.settings.prefix
    return section(
      '3 · Incident channels',
      el('p', { class: 'muted' }, 'The lens lists channels you are in whose name starts with this (newest first).'),
      prefix,
      el('div', { class: 'row' }, button('Save prefix', () => void save({ prefix: prefix.value }), 'primary')),
    )
  }

  function stakeholderSection(s: StatusView): HTMLElement {
    const current = s.settings.stakeholders
    const list = el('ul', { class: 'people' }, ...current.map((p) => el('li', {}, `${p.name} · ${p.role} `, button('Remove', () => void save({ stakeholders: current.filter((x) => x.userId !== p.userId) })))))
    const pickChannel = el('select', { class: 'text' }, el('option', { value: '' }, 'Pick a channel to choose people from'), ...(channels ?? []).map((c) => el('option', { value: c.id }, `#${c.name}`)))
    pickChannel.addEventListener('change', () => {
      membersOf = pickChannel.value || null
      members = []
      if (membersOf) void backend.members(membersOf).then((m) => ((members = m), draw()), (e: unknown) => ((problem = e instanceof Error ? e.message : 'No members'), draw()))
    })
    if (membersOf) pickChannel.value = membersOf
    const role = el('input', { class: 'text', placeholder: 'Role label, e.g. Support or Exec', value: 'Support' })
    const rows = members.filter((m) => !current.some((c) => c.userId === m.userId)).map((m) => el('li', {}, `${m.name} `, button('Add', () => void save({ stakeholders: [...current, { userId: m.userId, name: m.name, role: role.value.trim() || 'Stakeholder' }] }))))
    return section(
      '4 · Stakeholders',
      el('p', { class: 'muted' }, current.length === 0 ? 'No one picked yet: questions (a "?") from anyone in the channel make a card.' : 'Questions (a "?") from these people make a card; mentions of you and replies to your messages always do.'),
      current.length > 0 ? list : null,
      channels === null ? el('div', { class: 'row' }, button('Choose people', () => void backend.channels().then((c) => ((channels = c), draw()), (e: unknown) => ((problem = e instanceof Error ? e.message : 'No channels'), draw())))) : el('div', {}, pickChannel, role, el('ul', { class: 'people' }, ...rows)),
    )
  }

  function templateSection(s: StatusView): HTMLElement {
    if (!editing) {
      template.value = s.settings.template
      preview.textContent = `Preview: ${renderUpdate(s.settings.template, SAMPLE)}`
    }
    return section(
      '5 · Team template',
      el('p', { class: 'muted' }, 'Placeholders: {status} {impact} {action} {next}. Parts between " · " with nothing said are left out. A tap default and a spoken update both use it.'),
      template,
      preview,
      el('div', { class: 'row' }, button('Save template', () => void save({ template: template.value }), 'primary'), button('Reset', () => void save({ template: DEFAULT_TEMPLATE }, 'Template reset'))),
    )
  }

  function rhythmSection(s: StatusView): HTMLElement {
    const cadence = el('select', { class: 'text' }, ...CADENCES.map((m) => el('option', { value: String(m) }, `Update every ${m} min`)))
    cadence.value = String(s.settings.cadence)
    cadence.addEventListener('change', () => void save({ cadence: Number(cadence.value) as Settings['cadence'] }))
    const hours = el('select', { class: 'text' }, ...[[8, 16], [9, 17], [10, 18]].map(([a, b]) => el('option', { value: `${a}-${b}` }, `Review slots ${a}:00-${b}:00`)))
    hours.value = `${s.settings.workStart}-${s.settings.workEnd}`
    hours.addEventListener('change', () => {
      const [a, b] = hours.value.split('-').map(Number)
      void save({ workStart: a, workEnd: b })
    })
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return section(
      '6 · Rhythm',
      cadence,
      hours,
      el('p', { class: 'muted' }, `Time zone: ${s.settings.tz}. `, zone !== s.settings.tz ? button(`Use ${zone}`, () => void save({ tz: zone })) : ''),
    )
  }

  function switchesSection(s: StatusView): HTMLElement {
    return section(
      '7 · Switches',
      toggle('Post a one-line notice when I start following a channel', s.settings.notice, false, (on) => void save({ notice: on })),
      el('p', { class: 'muted' }, 'Tells your colleagues that messages that mention you or ask a question show on your glasses.'),
      toggle('Workspace admin: allow incident-channel text in the postmortem draft', s.settings.channelTextToClaude, false, (on) => void save({ channelTextToClaude: on })),
      el('p', { class: 'muted' }, "Off by default. When on, the channel's messages from the session go to Claude (via OpenRouter, providers that do not keep or train on prompts) to write the draft. Only switch it on if you administer the workspace and your team agreed. Spoken updates only ever send your own words."),
    )
  }

  function dataSection(): HTMLElement {
    return section(
      '8 · What Sev keeps',
      el('ul', {}, el('li', {}, 'Your Slack user token and Google sign-in, encrypted on the server, never on the glasses or this page.'), el('li', {}, 'For the channel you follow only: each message (sender, text up to 500 characters, time, thread) for 24 hours, deleted at once when you resolve.'), el('li', {}, 'Your own posted updates and status changes during the session, for the postmortem draft; deleted at resolve.'), el('li', {}, 'Audio is never kept: it goes to the transcript and is dropped.'), el('li', {}, 'Nothing is used to train any model.')),
      // Two taps instead of window.confirm, which a WebView may not show.
      el('div', { class: 'row' }, button(deleteArmed ? 'Tap again: delete tokens, session and settings' : 'Delete my data', () => {
        if (!deleteArmed) {
          deleteArmed = true
          draw()
          return
        }
        deleteArmed = false
        void act(() => backend.deleteData(), 'Your data is deleted')
      }, deleteArmed ? 'armed' : 'plain')),
    )
  }

  function draw(): void {
    if (editing) return
    const s = status
    const parts: Array<HTMLElement | null> = [
      el('header', { class: 'top' }, el('div', { class: 'top-row' }, el('h1', {}, APP_NAME), backend.demo ? el('span', { class: 'badge' }, 'DEMO') : null), el('p', {}, `${TAGLINE}. An incident session you open yourself: Sev is not a pager and never touches your systems.`)),
      problem ? el('p', { class: 'warn', role: 'alert' }, problem) : null,
      saved ? el('p', { class: 'muted', role: 'status' }, saved) : null,
      accessSection(),
      ...(s && (!access || access.admitted) ? [slackSection(s), googleSection(s), channelsSection(s), stakeholderSection(s), templateSection(s), rhythmSection(s), switchesSection(s), dataSection()] : []),
    ]
    root.replaceChildren(...parts.filter((p): p is HTMLElement => p !== null))
  }

  async function refresh(force = false): Promise<void> {
    if (editing && !force) return
    try {
      access = await backend.access()
      if (access.admitted) {
        const before = status
        status = await backend.status()
        // A code is used up once a service connected: fetch a fresh one next time.
        if (before && (before.slack.state !== status.slack.state || before.google.state !== status.google.state)) code = null
      }
    } catch (error: unknown) {
      problem = error instanceof Error ? error.message : `Cannot reach the ${APP_NAME} server`
    }
    draw()
  }

  void refresh()
  return { refresh: () => refresh() }
}
