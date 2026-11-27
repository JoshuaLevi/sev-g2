// The sign-in pages for a normal browser (Google refuses the Even app's WebView, and Slack's
// OAuth wants a real browser too). Adapted from apps/work/server/connect-page.ts (Cue): one
// form per service that takes the pairing code, plus the result page, in the site's frame
// (server/site/page.ts). Every dynamic value is escaped.
import { APP_NAME } from '../shared/brand'
import { escapeHtml, sitePage } from './site/page'

export { escapeHtml }

/** A sign-in page in the site's frame: the heading and its lead in the hi-vis field, `body` (HTML the caller escaped) in a narrow panel. */
function connectPage(title: string, heading: string, lead: string | null, body: string): string {
  return sitePage({
    path: '/connect',
    title: `${title} · ${APP_NAME}`,
    description: `${APP_NAME}: incident updates on the Even G2, in one tap or one sentence.`,
    head: `<div class="wrap doc-head"><h1>${escapeHtml(heading)}</h1>${lead ? `<p>${escapeHtml(lead)}</p>` : ''}</div>`,
    main: `<div class="wrap"><div class="panel">
${body}
</div></div>`,
  })
}

export type Service = 'slack' | 'google'

const WHY: Readonly<Record<Service, readonly string[]>> = {
  slack: [
    'read messages in the incident channels you follow (public and private channels you are in; never your DMs)',
    'list the channels you are in and their members (to pick an incident channel and stakeholders)',
    'see names, so the lens says "Maya" and not a user id',
    `post as you, only after you confirm the text and the destination on the lens`,
    'add a reaction (:eyes:) when you choose to from the lens menu',
  ],
  google: [
    `create files in Drive (the postmortem draft as a Google Doc; ${APP_NAME} sees only the files it made)`,
    'see when you are free in your calendar (no titles, no people), to find a review slot',
    'create one event on your own calendar (the review slot; nobody is invited)',
  ],
}

const LABEL: Readonly<Record<Service, string>> = { slack: 'Slack', google: 'Google' }

export function connectForm(service: Service, code: string, message: string | null = null): string {
  return connectPage(
    `Connect ${LABEL[service]}`,
    `Connect ${LABEL[service]} to ${APP_NAME}`,
    `Type the code from the ${APP_NAME} phone page. It is filled in when you came from its link.`,
    `${message ? `<p role="alert"><strong>${escapeHtml(message)}</strong></p>\n` : ''}<form method="post" action="/api/${service}/connect">
<label for="code">Code</label>
<input id="code" name="code" autocomplete="one-time-code" maxlength="8" required value="${escapeHtml(code)}" autocapitalize="characters" spellcheck="false">
<button type="submit" class="primary">Continue to ${LABEL[service]}</button>
</form>
<p>${LABEL[service]} asks for these, each for one thing:</p>
<ul>${WHY[service].map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
<p><a href="/privacy">What ${APP_NAME} keeps, and for how long</a></p>`,
  )
}

export function resultPage(service: Service, ok: boolean, title: string, detail: string): string {
  return connectPage(
    title,
    title,
    null,
    ok
      ? `<p class="callout">${escapeHtml(detail)}</p>
<p class="next">You can close this page and look at your glasses.</p>`
      : `<p class="alert">${escapeHtml(detail)}</p>
<p><a class="button primary" href="/api/${service}/connect">Try again</a></p>`,
  )
}
