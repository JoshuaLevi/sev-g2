// GET of the website's fonts, lens frames, icons and social card (server/site/sources.ts), from the
// base64 embedded in assets.gen.ts and decoded once. Exact paths only: anything else stays the
// app's JSON 404.
import type { Env, Hono } from 'hono'
import { SITE_ASSETS } from './assets.gen'

/** The same strict policy as the pages: an SVG served here can never run a script. */
const ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'"

export function serveSiteAssets<E extends Env>(app: Hono<E>): void {
  for (const [path, asset] of Object.entries(SITE_ASSETS)) {
    const bytes = Buffer.from(asset.base64, 'base64')
    app.get(path, () =>
      new Response(bytes, {
        headers: { 'Content-Type': asset.type, 'Content-Length': String(bytes.length), 'Cache-Control': 'public, max-age=86400', ETag: `"${asset.sha256.slice(0, 16)}"`, 'Content-Security-Policy': ASSET_CSP, 'X-Content-Type-Options': 'nosniff' },
      }),
    )
  }
}
