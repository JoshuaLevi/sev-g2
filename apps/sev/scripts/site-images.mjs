// npm run site:images: renders the website's raster images in headless Chrome (scripts/shot-lib.mjs):
//   site/og.png               the social card, 1200 x 630, from site/og.html
//   site/apple-touch-icon.png 180 x 180, from site/favicon.svg on the hi-vis field
//   site/phone-setup.webp     the top of the phone page after Unlock and Connect Slack, cropped from
//                             demo/verify/phone-setup-390.png: run npm run shot:phone first
// A quoted "{{file:<path>}}" in og.html becomes a data URI of that file (relative to apps/sev), so the
// render needs no server and no network. Run npm run site:assets after it.
// The same approach as Margin's (apps/risk/scripts/site-images.mjs).
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { portInUse } from '@headsup/core/scripts/lib/procs.mjs'
import { openChrome, waitInPage } from './shot-lib.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEBUG = Number(process.env.CHROME_DEBUG_PORT ?? 9439)
const TYPES = { '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' }
/** The hi-vis field (COLOR.vis in shared/style.ts; test/style.test.ts keeps them equal). */
export const FIELD = '#D4F23C'

const dataUri = (path) => `data:${TYPES[extname(path)] ?? 'application/octet-stream'};base64,${readFileSync(resolve(ROOT, path)).toString('base64')}`
// Comments go first, so they can name the pattern without being filled in.
const inline = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/"\{\{file:([^}"]+)\}\}"/g, (_, path) => `"${dataUri(path)}"`)

async function render(send, html, width, height, out, scale = 1) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
  const { frameTree } = await send('Page.getFrameTree')
  await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
  await waitInPage(send, 'document.fonts.status === "loaded" && [...document.images].every((i) => i.complete && i.naturalWidth > 0)', `${out} to load`)
  // A page shot is far smaller as WebP; the icons and the card stay lossless PNG.
  const webp = out.endsWith('.webp')
  const { data } = await send('Page.captureScreenshot', { format: webp ? 'webp' : 'png', ...(webp ? { quality: 88 } : {}), clip: { x: 0, y: 0, width, height, scale: 1 } })
  writeFileSync(resolve(ROOT, out), Buffer.from(data, 'base64'))
  console.log(`ok   ${out} (${width * scale} x ${height * scale})`)
}

async function main() {
  if (await portInUse(DEBUG)) throw new Error(`port ${DEBUG} is in use`)
  const chrome = await openChrome(DEBUG)
  try {
    await render(chrome.send, inline(readFileSync(resolve(ROOT, 'site/og.html'), 'utf8')), 1200, 630, 'site/og.png')
    const icon = `<!doctype html><style>html,body{margin:0;background:${FIELD}}img{display:block;width:150px;height:150px;margin:15px}</style><img src="${dataUri('site/favicon.svg')}" alt="">`
    await render(chrome.send, icon, 180, 180, 'site/apple-touch-icon.png')
    // The phone shot is 390 CSS px at 2x; keep the header, Unlocked and the Slack step, at the same 2x.
    const phone = `<!doctype html><style>html,body{margin:0;background:${FIELD}}img{display:block;width:390px}</style><img src="${dataUri('demo/verify/phone-setup-390.png')}" alt="">`
    await render(chrome.send, phone, 390, 780, 'site/phone-setup.webp', 2)
  } finally {
    await chrome.close()
  }
}

main().catch((error) => {
  console.error(`site:images FAILED: ${error.message}`)
  process.exitCode = 1
})
