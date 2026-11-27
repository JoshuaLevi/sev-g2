// GET /support: where a wearer asks for help, and answers to what comes up most. The link comes
// from SEV_SUPPORT_URL (the public issue tracker), shown only as a plain https link; without it
// the page says the link follows at launch. Static, like /privacy: no device, no user data.
// Keep the answers in step with the lens texts (src/app/controller.ts, src/screens/pages.ts),
// the phone page (src/phone/page.ts) and SETUP.md. The home page shows some of the same answers.
import { APP_NAME } from '../shared/brand'
import { VOICE_BUDGET_USED_UP } from './claude/claude'
import { PRIVACY_PATH } from './privacy-page'
import { escapeHtml, sitePage } from './site/page'

export const SUPPORT_PATH = '/support'
/** What the lens says after silence (NOTHING_HEARD in packages/core, kept equal by test/support.test.ts). */
export const NOTHING_HEARD = "Didn't catch that"

/** An https URL without quotes, spaces or angle brackets, else null: nothing from the environment goes into a page raw. */
export function httpsLink(url: string | null | undefined): string | null {
  const value = url?.trim() ?? ''
  return /^https:\/\/[^\s"'<>]+$/.test(value) ? value : null
}

/** [question, answer]: plain text, escaped where it is shown. */
export const FAQ: ReadonlyArray<readonly [string, string]> = [
  [
    `${APP_NAME} showed nothing when I was paged.`,
    `Even Hub apps run in the foreground only and get no alerts while closed, so ${APP_NAME} cannot wake up for an incident. Your pager, your phone or a colleague tells you first; then you open ${APP_NAME} on the glasses and pick the incident channel. It is an incident session, not a pager.`,
  ],
  [
    `The lens says "${APP_NAME} · access code needed" or "${APP_NAME} · not connected".`,
    `Open ${APP_NAME}'s phone page in the Even app. "Access code needed": type the access code that came with your invitation and tap Unlock. "Not connected": tap Connect Slack, open the link in Safari (the code is filled in), tap Continue to Slack and Allow. The lens moves on by itself within a few seconds.`,
  ],
  [
    `The lens says "${APP_NAME} · connect Slack again".`,
    'Slack no longer accepts the sign-in: it was revoked, or the app was removed from the workspace. On the phone page tap Connect Slack again. Nothing is posted while it says so.',
  ],
  [
    'My incident channel is not in the list.',
    `The lens lists the channels you are a member of whose name starts with the prefix on the phone page (inc- unless you changed it), newest first. Join the channel in Slack, or change the prefix on the phone page.`,
  ],
  [
    'A message in the channel did not become a card.',
    `${APP_NAME} shows only what needs you, by fixed rules: the update that is due, a message that mentions you, a reply under one of your messages, and a question (with a "?") from someone on your stakeholder list, or from anyone while that list is empty. Everything else stays in Slack. A newer card waits up to 10 seconds while you are reading one.`,
  ],
  [
    'The card says "Not posted".',
    `Slack refused the post, and the card says why in Slack's words. A tap retries with the same key, so a retry never posts twice. "No answer · may already be in Slack" means the server did not answer in time: look in Slack first; a retry still posts at most once.`,
  ],
  [
    `The lens says "${NOTHING_HEARD}" or "${VOICE_BUDGET_USED_UP}".`,
    `"${NOTHING_HEARD}": speak after the lens shows Listening, at most 15 seconds, then let go. "${VOICE_BUDGET_USED_UP}": spoken updates are paused on this server. In both cases the tap defaults and the menu keep working: they need no voice.`,
  ],
  [
    'Google says it has not verified this app.',
    `${APP_NAME}'s Google project has not been through Google's review yet. Tap Advanced, then Go to ${APP_NAME}. Google then lists the three things ${APP_NAME} asks for: create files in Drive (it sees only the files it made), see when you are busy (no titles, no people), and create events on your own calendar. Slack works without Google.`,
  ],
  [
    `Can ${APP_NAME} post without me?`,
    'No. Every post shows the channel, the thread and "as" your name first, and waits for a tap on Post on the lens. Your voice never confirms, and a tap in the first 0.7 seconds after the card appears does not count.',
  ],
  [
    'How do I remove my data?',
    `On the phone page, Delete my data removes your Slack and Google sign-ins (and revokes them), your settings and your sessions at once. Resolving an incident already deletes its messages and log. You can also remove ${APP_NAME} at https://myaccount.google.com/permissions and in your Slack workspace's app management.`,
  ],
]

export interface SupportOptions {
  /** SEV_SUPPORT_URL: the public issue tracker. */
  readonly supportUrl?: string | null
}

export function supportPage(options: SupportOptions = {}): string {
  const link = httpsLink(options.supportUrl)
  const contact = link
    ? `<p><a class="button primary" href="${escapeHtml(link)}">Open a support request</a></p>
<p>On ${APP_NAME}'s public issue tracker. Say what the lens showed and what you did just before. Never post a token, an access code or a message from your incident channel.</p>`
    : '<p>The support link follows at launch. Until then, the answers below cover what comes up most.</p>'
  const toc = FAQ.map(([q], i) => `<li><a href="#q${i + 1}">${escapeHtml(q)}</a></li>`).join('\n')
  const faq = FAQ.map(([q, a], i) => `<div class="qa" id="q${i + 1}"><h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p></div>`).join('\n')
  return sitePage({
    path: SUPPORT_PATH,
    title: `Support · ${APP_NAME}`,
    description: `Help with ${APP_NAME} on the Even G2: where to ask, and answers to what comes up most.`,
    head: `<div class="wrap doc-head"><h1>${APP_NAME}: support</h1><p>Help with ${APP_NAME} on Even Realities G2 glasses: incident updates in Slack, in one tap or one sentence.</p></div>`,
    main: `<div class="wrap doc">
<aside>
<div class="box">
<h2>Ask for help</h2>
${contact}
</div>
<nav class="toc" aria-label="Questions on this page">
<h2>On this page</h2>
<ul>
${toc}
</ul>
</nav>
</aside>
<div class="prose">
<h2 id="questions">Questions that come up</h2>
${faq}
<p class="more"><a href="/#setup">Set up ${APP_NAME}</a> · <a href="${PRIVACY_PATH}">Privacy</a></p>
</div>
</div>`,
  })
}
