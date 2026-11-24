// The home page at /: what Sev is, with links to the privacy page and the README. Nothing secret.
import { APP_NAME, TAGLINE } from '../shared/brand'
import { escapeHtml, htmlPage } from './connect-page'
import { PRIVACY_PATH } from './privacy-page'

/** `readmeUrl`: SEV_README_URL, shown only when it is an https link. */
export function homePage(readmeUrl: string | null): string {
  const readme = readmeUrl && /^https:\/\/[^\s"'<>]+$/.test(readmeUrl) ? `<a href="${escapeHtml(readmeUrl)}">README</a> · ` : ''
  return htmlPage(
    APP_NAME,
    `<h1>${APP_NAME}</h1>
<p><strong>${TAGLINE}.</strong></p>
<p>${APP_NAME} is an incident session on Even Realities G2 glasses that you open yourself when you are paged. It follows one Slack incident channel and shows only the one thing that needs you: the update that is due, a mention, a reply to your message, or a stakeholder's question. One tap posts a default from the incident's state, or you say one sentence and Claude puts it in your team's template. Every post shows where it goes and goes out as you, after you confirm. When you resolve, a postmortem draft goes to Google Drive and a review slot to your calendar.</p>
<p>This is the ${APP_NAME} server; the app runs on the glasses through the Even Hub.</p>
<p>${readme}<a href="${PRIVACY_PATH}">Privacy</a></p>`,
  )
}
