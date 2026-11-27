// The privacy page at /privacy, public: Google's consent screen, the phone page and the README
// link to it. The numbers come from the constants the code uses, so the page cannot drift
// from what the server does. In the site's document layout (server/site/page.ts): the short
// version and the sections beside the full text.
import { ONCE_KEEP_MS } from '@headsup/server/once'
import { APP_NAME } from '../shared/brand'
import { MAX_TEXT, MESSAGE_TTL_MS } from '../shared/messages'
import { BACKFILL } from './incidents'
import { NAME_TTL_MS } from './records'
import { escapeHtml, sitePage } from './site/page'

export const PRIVACY_PATH = '/privacy'

const hours = (ms: number) => `${Math.round(ms / 3_600_000)} hours`
const hour = (ms: number) => (Math.round(ms / 3_600_000) === 1 ? '1 hour' : hours(ms))

export interface PrivacyFacts {
  /** Whether Slack and Google tokens are sealed with SEV_TOKEN_KEY on this server. */
  readonly encrypted: boolean
  /** PRIVACY_CONTACT: who answers questions and deletion requests for this server. */
  readonly contact: string | null
}

export function privacyPage(facts: PrivacyFacts): string {
  const contact = facts.contact ? `<a href="mailto:${escapeHtml(facts.contact)}">${escapeHtml(facts.contact)}</a>` : 'the person who runs this server'
  const sealed = facts.encrypted
    ? 'Your Slack sign-in and your Google sign-in are encrypted with AES-256-GCM before they reach the database; the key lives only in the server environment. They never reach the glasses or the phone page.'
    : 'This server has no encryption key set (a local test setup), so it refuses to connect Slack or Google without its key; nothing is stored unencrypted.'
  return sitePage({
    path: PRIVACY_PATH,
    title: `Privacy · ${APP_NAME}`,
    description: `What ${APP_NAME} reads, writes and keeps, for how long, and who else sees it.`,
    head: `<div class="wrap doc-head"><h1>${APP_NAME}: privacy</h1><p>What ${APP_NAME} reads, writes and keeps, for how long, and who else sees it.</p></div>`,
    main: `<div class="wrap doc">
<aside>
<div class="box">
<h2>In short</h2>
<ul>
<li><strong>Reads</strong> the one incident channel you follow, never your direct messages.</li>
<li><strong>Writes</strong> only after a tap on the lens, as you.</li>
<li><strong>Keeps</strong> the incident's messages for ${hours(MESSAGE_TTL_MS)} at most, and deletes them when you resolve.</li>
<li><strong>Never stores</strong> audio, and never sells or trains on your data.</li>
</ul>
</div>
<nav class="toc" aria-label="Sections on this page">
<h2>On this page</h2>
<ul>
<li><a href="#reads">What ${APP_NAME} reads</a></li>
<li><a href="#writes">What ${APP_NAME} writes, always after a tap on the lens</a></li>
<li><a href="#stored">What is stored, and for how long</a></li>
<li><a href="#encryption">Encryption</a></li>
<li><a href="#others">Who else sees it</a></li>
<li><a href="#delete">Disconnect and delete</a></li>
</ul>
</nav>
</aside>
<div class="prose">
<p class="first">${APP_NAME} is an Even Realities G2 app for an incident you are handling: it follows one Slack incident channel, shows the one thing that needs you on the glasses, and posts only what you confirm on the lens, as you. After the incident it can put a postmortem draft in your Google Drive and a review slot on your calendar. This page says what it reads, what it writes, what it keeps and for how long, and who else sees it.</p>

<h2 id="reads">What ${APP_NAME} reads</h2>
<ul>
<li><strong>Slack</strong>: messages in the incident channel you follow, through Slack's Events API, and the last ${BACKFILL} messages of that channel once when you start following it. Slack sends messages from every channel you are in; ${APP_NAME} keeps only the incident channel you follow and drops the rest in memory. Never your direct messages.</li>
<li><strong>Google Calendar</strong>: free/busy only (when you are busy in the next three working days, without titles or people), to find a slot for the review.</li>
<li><strong>Google Drive</strong>: only the files ${APP_NAME} made (the drive.file permission); nothing else in your Drive.</li>
</ul>

<h2 id="writes">What ${APP_NAME} writes, always after a tap on the lens</h2>
<ul>
<li><strong>Slack</strong>: the update or reply you confirmed, posted as you in the incident channel or its thread; an :eyes: reaction if you choose it from the menu; a one-line notice when you start following a channel (a switch on the phone page); one message with the links when you resolve.</li>
<li><strong>Google Drive</strong>: one Google Doc per resolved incident, the postmortem draft.</li>
<li><strong>Google Calendar</strong>: one event on your own calendar, the review slot, with nobody invited.</li>
</ul>

<h2 id="stored">What is stored, and for how long</h2>
<ul>
<li><strong>Your glasses</strong>: a random device id and a hash of its secret; the access code only as a fingerprint; your phone page settings.</li>
<li><strong>Slack and Google sign-ins</strong>: until you disconnect them or use Delete my data (then they are deleted, and revoked at Slack and Google).</li>
<li><strong>Messages of the incident channel you follow</strong>: sender, text up to ${MAX_TEXT} characters, time and thread, for at most ${hours(MESSAGE_TTL_MS)}; deleted at once when you resolve or end the incident.</li>
<li><strong>The session log</strong>: your own posted updates, replies and status changes, the source of the postmortem draft; deleted when you resolve or end the incident.</li>
<li><strong>Names</strong>: Slack display names for at most ${hour(NAME_TTL_MS)}, so the lens says a name, not an id.</li>
<li><strong>Taps</strong>: a record that a confirmed post or resolve was carried out (so a second tap never posts twice), for ${hours(ONCE_KEEP_MS)}.</li>
<li><strong>Audio is never stored.</strong> A spoken update (at most 15 seconds) goes to the transcript and is dropped. Silence never reaches a model.</li>
</ul>

<h2 id="encryption">Encryption</h2>
<p>${sealed} Connections to the server, Slack, Google and OpenRouter use HTTPS.</p>

<h2 id="others">Who else sees it</h2>
<ul>
<li><strong>OpenRouter</strong>: the recording of a spoken update, for the transcript; and Claude (via OpenRouter) gets <strong>your own words</strong>: the sentence you spoke, to put it in your team's template, and your own posted updates and status changes, for the postmortem summary. Messages of other people in the channel go to Claude only when a Slack workspace admin or owner switched that on (the server checks with Slack); the channel is then told when you start following it. Every call asks OpenRouter for providers that do not collect or train on data.</li>
<li><strong>Slack and Google</strong>: the writes above, on your own account.</li>
<li><strong>Hosting</strong>: the server runs as Vercel functions and stores its data in a Supabase database.</li>
</ul>
<p>No data is sold or used for ads or analytics, and it is not used to train any model. ${APP_NAME} never touches your systems: no rollback, deploy or paging.</p>

<h2 id="delete">Disconnect and delete</h2>
<p>On the phone page: <strong>Disconnect Slack</strong>, <strong>Disconnect Google</strong>, or <strong>Delete my data</strong> (your sign-ins, sessions, settings and tap records, all at once). You can also remove ${APP_NAME}'s access at Google (https://myaccount.google.com/permissions) and in Slack (your workspace's app management). Questions: ${contact}.</p>
<p><a href="/">Set up ${APP_NAME}</a> · <a href="/support">Support</a></p>
</div>
</div>`,
  })
}
