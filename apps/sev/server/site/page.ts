// The frame every page the server shows shares: home (/), /support, /privacy and the Slack and
// Google sign-in pages. Hi-vis style: the shared tokens and components (shared/style.ts) plus the
// website layout (server/site/style.ts). Static HTML with no script; the only files a page loads
// are this server's own fonts and images (server/site/assets.ts), which SITE_CSP allows and
// nothing else. Every page goes out through sendPage, with SITE_CSP.
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { APP_NAME } from '../../shared/brand'
import { COLOR, PRELOAD_FONTS } from '../../shared/style'
import { SITE_CSS } from './style'

/**
 * Content-Security-Policy for the pages: inline styles, and fonts and images from this server only.
 * No scripts at all. No form-action: the sign-in form's answer is a redirect to Slack or Google,
 * and browsers check form-action against that redirect too.
 */
export const SITE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'"

/**
 * Answers with a page and its policy. The headers are set before the response is made: a header
 * added to the response afterwards (in a middleware after next()) is lost in the Node adapter
 * Vercel runs (test/style.test.ts serves the app through it to check).
 */
export function sendPage(c: Context, html: string, status: ContentfulStatusCode = 200): Response {
  c.header('Content-Security-Policy', SITE_CSP)
  c.header('X-Content-Type-Options', 'nosniff')
  return c.html(html, status)
}

/** Where the social card lives: og:image needs an absolute URL (the deployed server, also in app.json). */
export const PUBLIC_ORIGIN = 'https://headsup-sev.vercel.app'

/** Sev's page on the Even Hub (docs/hub-listing.md). Labelled beta while the listing is a private beta. */
export const HUB_URL = 'https://hub.evenrealities.com/landing?package_id=ai.forgewise.sev'

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** The Hub icon's cadence ring (docs/hub/icon.png, 12 x 12 blocks), inline so the header costs no request. */
export const MARK_PATH = 'M4 0h3v1h-3zM2 1h5v1h-5zM1 2h3v1h-3zM1 3h2v1h-2zM0 4h2v1h-2zM0 5h2v1h-2zM5 5h2v1h-2zM0 6h2v1h-2zM5 6h2v1h-2zM0 7h2v1h-2zM10 7h2v1h-2zM1 8h2v1h-2zM9 8h2v1h-2zM1 9h3v1h-3zM8 9h3v1h-3zM2 10h8v1h-8zM4 11h4v1h-4z'
const MARK = `<svg viewBox="0 0 12 12" width="26" height="26" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><path fill="currentColor" d="${MARK_PATH}"/></svg>`

export type SitePath = '/' | '/support' | '/privacy' | '/connect'

export interface PageOptions {
  /** The page's path, for the canonical link and the current navigation item. */
  readonly path: SitePath
  readonly title: string
  readonly description: string
  /** The HTML inside the hi-vis field under the header (the hero, or the page title), already escaped. */
  readonly head: string
  /** The HTML of <main> after the field, already escaped. */
  readonly main: string
  /** An https README link (already checked), shown in the footer. */
  readonly readme?: string | null
}

function header(path: SitePath): string {
  const home = path === '/' ? '' : '/'
  const item = (href: string, label: string, current: boolean, wide = false) => `<li${wide ? ' class="wide"' : ''}><a href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a></li>`
  return `<header class="site-head field">
<div class="wrap">
<a class="brand" href="/"${path === '/' ? ' aria-current="page"' : ''}>${MARK}<span>${APP_NAME}</span></a>
<nav aria-label="Main"><ul>
${item(`${home}#moment`, 'How it works', false, true)}${item(`${home}#safety`, 'Safety', false, true)}${item(`${home}#setup`, 'Set it up', false)}${item('/support', 'Support', path === '/support')}
</ul></nav>
</div>
</header>`
}

function footer(path: SitePath, readme: string | null | undefined): string {
  const home = path === '/' ? '' : '/'
  return `<footer class="site-foot">
<div class="wrap foot">
<div>
<p class="brand">${MARK}<span>${APP_NAME}</span></p>
<p>An incident session for Slack on the Even G2: the one thing in your incident channel that needs you, answered in one tap or one sentence. Not a pager; never touches your systems.</p>
</div>
<ul>
<li><a href="${HUB_URL}">On Even Hub (beta)</a></li>
<li><a href="${home}#setup">Set it up</a></li>
<li><a href="/support"${path === '/support' ? ' aria-current="page"' : ''}>Support</a></li>
<li><a href="/privacy"${path === '/privacy' ? ' aria-current="page"' : ''}>Privacy</a></li>
<li><a href="${home}#developers">For developers</a></li>${readme ? `\n<li><a href="${escapeHtml(readme)}">README</a></li>` : ''}
</ul>
<p class="small">${APP_NAME} is an independent app for Even G2, in private beta on the Even Hub. It is not affiliated with Even Realities, Slack or Google. Made by Forgewise.</p>
</div>
</footer>`
}

export function sitePage(o: PageOptions): string {
  const preload = PRELOAD_FONTS.map((f) => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin>`).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(o.title)}</title>
<meta name="description" content="${escapeHtml(o.description)}">
<meta name="theme-color" content="${COLOR.vis}">
<meta name="color-scheme" content="light">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${APP_NAME}">
<meta property="og:title" content="${escapeHtml(o.title)}">
<meta property="og:description" content="${escapeHtml(o.description)}">
<meta property="og:url" content="${PUBLIC_ORIGIN}${o.path === '/connect' ? '/' : o.path}">
<meta property="og:image" content="${PUBLIC_ORIGIN}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${APP_NAME}: incident updates in one tap or one sentence, with a stakeholder's question on the Even G2 lens">
<meta name="twitter:card" content="summary_large_image">
${preload}
<style>
${SITE_CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
${header(o.path)}
<main id="main">
<div class="field">
${o.head}
</div>
<div class="stripe" aria-hidden="true"></div>
${o.main}
</main>
${footer(o.path, o.readme)}
</body>
</html>
`
}
