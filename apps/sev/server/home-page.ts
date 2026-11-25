// GET /: Sev on your G2 for wearers, in five steps from the Hub beta to the first card, with a slot
// for the setup video, then the developer path. Static: no device, no user data, nothing from the
// environment except the README, support and video links, each shown only as a plain https link.
// Keep the steps in step with the lens (src/app/controller.ts), the phone page (src/phone/page.ts)
// and the README's "Sev on your G2".
import { APP_NAME, TAGLINE } from '../shared/brand'
import { escapeHtml, htmlPage } from './connect-page'
import { PRIVACY_PATH } from './privacy-page'
import { httpsLink, SUPPORT_PATH } from './support-page'

export interface HomeOptions {
  /** SEV_README_URL */
  readonly readmeUrl?: string | null
  /** SEV_SUPPORT_URL: the public issue tracker; /support links it. */
  readonly supportUrl?: string | null
  /** SEV_SETUP_VIDEO_URL: the setup video, from a fresh install to the first card. */
  readonly videoUrl?: string | null
}

export function homePage(options: HomeOptions = {}): string {
  const readme = httpsLink(options.readmeUrl)
  const video = httpsLink(options.videoUrl)
  const support = httpsLink(options.supportUrl)
  const videoSlot = video
    ? `<p class="slot"><a href="${escapeHtml(video)}">Watch the setup</a>: a fresh install, the phone page, Slack connected and the first card on the lens, in under two minutes.</p>`
    : '<p class="slot">A short video of these five steps follows at launch.</p>'
  return htmlPage(
    'Incident updates on the glasses',
    `<h1>${APP_NAME}</h1>
<p><strong>${TAGLINE}.</strong></p>
<p>${APP_NAME} is an incident session on Even Realities G2 glasses that you open yourself when you are paged. It follows one Slack incident channel and shows only the one thing that needs you: the update that is due, a mention, a reply to your message, or a stakeholder's question. One tap posts a default from the incident's state, or you say one sentence and Claude puts it in your team's template. Every post shows where it goes and goes out as you, after you confirm. When you resolve, a postmortem draft goes to Google Drive and a review slot to your calendar.</p>
<p><a href="#setup">Set it up</a> · <a href="${SUPPORT_PATH}">Support</a> · <a href="${PRIVACY_PATH}">Privacy</a> · <a href="#developers">For developers</a>${readme ? ` · <a href="${escapeHtml(readme)}">README</a>` : ''}</p>

<h2 id="setup">${APP_NAME} on your G2</h2>
${videoSlot}
<ol>
<li><strong>Install it from the Hub beta.</strong> ${APP_NAME} is in private beta on the Even Hub. With an invitation, open the Even app, go to Me &gt; Beta tester and install ${APP_NAME}.${support ? ` No invitation yet? Ask through the <a href="${SUPPORT_PATH}">support page</a>.` : ''}</li>
<li><strong>Open it on the glasses.</strong> Choose ${APP_NAME} in the glasses menu. The first time, the lens says <code>${APP_NAME} · access code needed</code> and <code>Enter the access code on the phone page</code>.</li>
<li><strong>Unlock it on the phone page.</strong> In the Even app, open ${APP_NAME}: its page on the phone is where you connect and set things up. Type the access code that came with your invitation under Access code and tap Unlock. The lens then says <code>${APP_NAME} · not connected</code>, with a short code for the next step.</li>
<li><strong>Connect Slack.</strong> Tap Connect Slack, open the link in Safari (the code is filled in), tap Continue to Slack and Allow. ${APP_NAME} asks only for your own user permissions: it reads the incident channel you follow, never your direct messages, and posts as you only after you confirm on the lens. Connect Google too if you want the postmortem draft in Drive and a review slot on your calendar.</li>
<li><strong>Follow your incident.</strong> On the lens, tap your incident channel (names starting with <code>inc-</code>), then Post notice or No notice. When a colleague writes <code>@you ETA?</code>, the card is on the lens within seconds. Swipe to a reply, check <code>-&gt; #channel · as you</code>, and tap Post. Or hold the touchpad and say one sentence.</li>
</ol>

<h2>Safe by default</h2>
<p>Nothing is posted without a confirm card that names the channel, the thread and "as you"; only a tap confirms, never your voice. Only your own words go to Claude unless a workspace admin allows channel text. Resolving deletes the incident's messages and log, and Delete my data on the phone page removes the rest. ${APP_NAME} never touches your systems: no rollback, deploy or paging. Even Hub apps run in the foreground only, so ${APP_NAME} works while it is open on the glasses and never pages you.</p>

<h2 id="developers">For developers</h2>
<p>This is the ${APP_NAME} server: the app runs on the glasses through the Even Hub and talks only to it.</p>
<p><strong>Without any account (DEMO, made-up data).</strong> In the repository root run <code>npm install</code>, then in <code>apps/sev</code> run <code>npm run verify:sim</code>. It starts the dev server and the official Even Hub simulator and walks a whole incident; every page says DEMO and nothing leaves the machine.</p>
<p><strong>With your own server and Slack workspace.</strong> Create the Slack app from <code>slack-manifest-step1.yml</code>, put its keys on the server, switch events on with <code>slack-manifest.yml</code>, then <code>npm run smoke:live</code> proves the whole loop once in a test channel: a mention becomes a card, and a double tap on Post replies once in the thread. Every step, in order, is in <code>apps/sev/SETUP.md</code>.</p>`,
  )
}
