// npm run check:listing: checks Sev's Even Hub listing kit before it goes into the
// portal or `evenhub update`. Name, tagline (app.json) and store description (docs/hub/description.txt)
// within the pack limits of 20, 50 and 1024 characters and without a year; every screenshot in
// docs/hub-listing.md a 576 x 288 PNG, with one marked as the cover; the icon 24 x 24 in 2 x 2
// blocks of opaque #F4F4F4 on transparent; and the privacy and support URLs answering 200.
//
// LISTING_BASE=http://localhost:8796 checks the two URLs on another server (a local one before a
// deploy) with the same paths. Exits 1 when any check failed, after printing every result.
// The same check as Margin's (apps/risk/scripts/check-listing.mjs).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { iconProblems, onBase, parseListing, pngInfo, SHOT, textProblems } from './listing-lib.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LISTING = resolve(ROOT, 'docs/hub-listing.md')
const DESCRIPTION = resolve(ROOT, 'docs/hub/description.txt')
const BASE = process.env.LISTING_BASE?.trim() || null
const TIMEOUT_MS = 15_000

let failed = 0
const report = (ok, what) => {
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
}

const app = JSON.parse(readFileSync(resolve(ROOT, 'app.json'), 'utf8'))
const description = existsSync(DESCRIPTION) ? readFileSync(DESCRIPTION, 'utf8').trim() : ''
const fields = { name: app.name ?? '', tagline: app.tagline ?? '', description }
const texts = textProblems(fields)
report(texts.length === 0, `texts: name ${[...fields.name].length}/20, tagline ${[...fields.tagline].length}/50, store description ${[...description].length}/1024${texts.length ? ` · ${texts.join('; ')}` : ''}`)
// app.json's own description is packed into the .ehpk, so it must fit too.
const packed = textProblems({ ...fields, description: app.description ?? '' }).filter((p) => p.startsWith('description'))
report(packed.length === 0, `app.json description ${[...(app.description ?? '')].length}/1024${packed.length ? ` · ${packed.join('; ')}` : ''}`)

const listing = parseListing(readFileSync(LISTING, 'utf8'))
const fromListing = (p) => resolve(dirname(LISTING), p)
report(listing.shots.length > 0, `${listing.shots.length} screenshots listed`)
for (const shot of listing.shots) {
  const file = fromListing(shot)
  const info = existsSync(file) ? pngInfo(readFileSync(file)) : null
  report(info?.width === SHOT.width && info?.height === SHOT.height, `${shot}: ${info ? `${info.width}x${info.height} PNG` : 'missing or not a PNG'}`)
}
report(listing.cover !== null && listing.shots.includes(listing.cover), `cover: ${listing.cover ?? 'none marked'}`)

const iconFile = listing.icon ? fromListing(listing.icon) : null
const icon = iconFile && existsSync(iconFile) ? iconProblems(readFileSync(iconFile)) : ['icon missing']
report(icon.length === 0, `icon ${listing.icon ?? '(none listed)'}${icon.length ? `: ${icon.join('; ')}` : ': 24x24, 2x2 blocks, #F4F4F4 on transparent'}`)

async function answers(label, url) {
  if (!url) return report(false, `${label} URL: none in ## Links`)
  const target = onBase(url, BASE)
  try {
    const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
    const type = res.headers.get('content-type') ?? ''
    const body = await res.text()
    const named = body.includes(app.name)
    report(res.status === 200 && type.startsWith('text/html') && named, `${label} ${target}: ${res.status} ${type.split(';')[0]}${named ? '' : `, page does not name ${app.name}`}`)
  } catch (error) {
    report(false, `${label} ${target}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
await answers('privacy', listing.privacyUrl)
await answers('support', listing.supportUrl)

console.log(failed === 0 ? 'check-listing passed' : `check-listing FAILED (${failed})`)
process.exitCode = failed === 0 ? 0 : 1
