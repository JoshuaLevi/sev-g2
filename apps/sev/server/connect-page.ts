// The sign-in pages for a normal browser (Google refuses the Even app's WebView, and Slack's
// OAuth wants a real browser too). Adapted from apps/work/server/connect-page.ts (Cue): one
// form per service that takes the pairing code, plus the result page. Every dynamic value is escaped.
import { APP_NAME } from '../shared/brand'

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** A plain page in Sev's style (connect, privacy, home); `body` is HTML the caller escaped. */
export function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · ${APP_NAME}</title>
<style>
:root{--bg:#f6f6f3;--panel:#fff;--text:#161616;--muted:#5d5d5d;--accent:#1f6f47;--line:#d9d9d4}
@media (prefers-color-scheme: dark){:root{--bg:#111;--panel:#1b1b1b;--text:#ececec;--muted:#a0a0a0;--accent:#7fd6a4;--line:#333}}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}
main{max-width:460px;margin:0 auto;padding:32px 16px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:20px}
h1{font-size:22px;margin:0 0 8px}p{margin:8px 0;color:var(--muted)}
input{width:100%;box-sizing:border-box;font:600 26px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;padding:12px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--text)}
button{margin-top:14px;width:100%;font:600 16px system-ui;padding:12px;border-radius:10px;border:0;background:var(--accent);color:#fff}
@media (prefers-color-scheme: dark){button{color:#0f2418}}
ul,ol{color:var(--muted);padding-left:20px}
h2{font-size:18px;margin:22px 0 6px}li{margin:4px 0}
dt{font-weight:600;margin:14px 0 2px}dd{margin:0;color:var(--muted)}
code{font:14px ui-monospace,Menlo,monospace;overflow-wrap:anywhere}a{color:var(--accent);overflow-wrap:anywhere}
.slot{border:1px dashed var(--line);border-radius:10px;padding:12px 14px}
</style></head><body><main><div class="card">${body}</div></main></body></html>`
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
  return htmlPage(
    `Connect ${LABEL[service]}`,
    `<h1>Connect ${LABEL[service]} to ${APP_NAME}</h1>
<p>Type the code from the ${APP_NAME} phone page.</p>
${message ? `<p role="alert"><strong>${escapeHtml(message)}</strong></p>` : ''}
<form method="post" action="/api/${service}/connect">
<label for="code">Code</label>
<input id="code" name="code" autocomplete="one-time-code" maxlength="8" required value="${escapeHtml(code)}" autocapitalize="characters" spellcheck="false">
<button type="submit">Continue to ${LABEL[service]}</button>
</form>
<p>${LABEL[service]} asks for these, each for one thing:</p>
<ul>${WHY[service].map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`,
  )
}

export function resultPage(service: Service, ok: boolean, title: string, detail: string): string {
  return htmlPage(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p>${ok ? '<p>You can close this page and look at your glasses.</p>' : `<p><a href="/api/${service}/connect">Try again</a></p>`}`)
}
