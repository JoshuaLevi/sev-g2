// npm run check:listing: checks the app's Even Hub listing kit (docs/hub-listing.md, docs/hub/)
// before it goes into the portal. Passing means every portal field in the kit is ready:
// - name and tagline (app.json) and the store description (docs/hub/description.txt) within 20,
//   50 and 1024 characters and without a year; app.json's own description (it is packed) too;
// - every permission text within 300 characters, the release notes (docs/hub/release-notes.txt,
//   the upload changelog) within 500;
// - seven screenshots, each a 576 x 288 PNG with the lens black transparent, the cover first
//   (a slot still marked "to capture" fails until its frame is in place);
// - the icon 24 x 24 in 2 x 2 blocks of opaque #F4F4F4 on transparent;
// - the privacy and support pages answering 200 with a page that names the app, and /support
//   linking the public issue tracker.
//
// LISTING_BASE=http://localhost:<port> checks the two pages on another server (a local one before
// a deploy) with the same paths. Exits 1 when anything failed, after printing every result.
// The same script in apps/work, apps/risk and apps/sev; apps/tilt has it as check-listing.ts.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { iconProblems, LIMITS, limitProblems, onBase, parseListing, SHOT_COUNT, shotProblems, SUPPORT_LINK_MISSING, textProblems } from './listing-lib.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LISTING = resolve(ROOT, 'docs/hub-listing.md')
const DESCRIPTION = resolve(ROOT, 'docs/hub/description.txt')
const RELEASE_NOTES = resolve(ROOT, 'docs/hub/release-notes.txt')
const BASE = process.env.LISTING_BASE?.trim() || null
const TIMEOUT_MS = 15_000

let failed = 0
const report = (ok, what) => {
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
}
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')
const count = (text) => [...text.trim()].length
const why = (problems) => (problems.length ? ` · ${problems.join('; ')}` : '')

const app = JSON.parse(readFileSync(resolve(ROOT, 'app.json'), 'utf8'))
const description = read(DESCRIPTION)
const fields = { name: app.name ?? '', tagline: app.tagline ?? '', description }
const texts = textProblems(fields)
report(texts.length === 0, `texts: name ${count(fields.name)}/${LIMITS.name}, tagline ${count(fields.tagline)}/${LIMITS.tagline}, store description ${count(description)}/${LIMITS.description}${why(texts)}`)
// app.json's own description is packed into the .ehpk, so it must fit too.
const packed = textProblems({ ...fields, description: app.description ?? '' }).filter((p) => p.startsWith('description'))
report(packed.length === 0, `app.json description ${count(app.description ?? '')}/${LIMITS.description}${why(packed)}`)
for (const permission of app.permissions ?? []) {
  const problems = limitProblems(`the ${permission.name} text`, permission.desc ?? '', LIMITS.permission)
  report(problems.length === 0, `permission ${permission.name}: ${count(permission.desc ?? '')}/${LIMITS.permission}${why(problems)}`)
}
const notes = read(RELEASE_NOTES)
const noteProblems = limitProblems('release notes', notes, LIMITS.changelog)
report(noteProblems.length === 0, `release notes (docs/hub/release-notes.txt): ${count(notes)}/${LIMITS.changelog}${why(noteProblems)}`)

const listing = parseListing(readFileSync(LISTING, 'utf8'))
const fromListing = (p) => resolve(dirname(LISTING), p)
report(listing.shots.length === SHOT_COUNT, `${listing.shots.length} screenshots listed, ${SHOT_COUNT} wanted`)
for (const shot of listing.shots) {
  const file = fromListing(shot)
  if (!existsSync(file)) {
    report(false, `${shot}: ${listing.pending.includes(shot) ? 'to capture (its row says what fills it)' : 'missing'}`)
    continue
  }
  const problems = shotProblems(readFileSync(file))
  report(problems.length === 0, `${shot}: ${problems.length ? problems.join('; ') : '576x288, lens black transparent'}`)
}
const coverFirst = listing.cover !== null && listing.cover === listing.shots[0]
report(coverFirst, `cover: ${listing.cover ?? 'none marked'}${listing.cover && !coverFirst ? ' is not the first shot (the portal makes the first one the cover)' : ''}`)

const iconFile = listing.icon ? fromListing(listing.icon) : null
const icon = iconFile && existsSync(iconFile) ? iconProblems(readFileSync(iconFile)) : ['icon missing']
report(icon.length === 0, `icon ${listing.icon ?? '(none listed)'}${icon.length ? `: ${icon.join('; ')}` : ': 24x24, 2x2 blocks, #F4F4F4 on transparent'}`)

/** GET a page; `more` may name a problem in its body. */
async function answers(label, url, more = () => null) {
  if (!url) return report(false, `${label} URL: none in ## Links`)
  const target = onBase(url, BASE)
  try {
    const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
    const type = res.headers.get('content-type') ?? ''
    const body = await res.text()
    const problems = [body.includes(app.name) ? null : `page does not name ${app.name}`, more(body)].filter((p) => p !== null)
    report(res.status === 200 && type.startsWith('text/html') && problems.length === 0, `${label} ${target}: ${res.status} ${type.split(';')[0]}${problems.length ? `, ${problems.join(', ')}` : ''}`)
  } catch (error) {
    report(false, `${label} ${target}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
await answers('privacy', listing.privacyUrl)
await answers('support', listing.supportUrl, (body) => (body.includes(SUPPORT_LINK_MISSING) ? `no public issue tracker linked yet (set ${app.name.toUpperCase()}_SUPPORT_URL and redeploy)` : null))

console.log(failed === 0 ? 'check-listing passed' : `check-listing FAILED (${failed})`)
process.exitCode = failed === 0 ? 0 : 1
