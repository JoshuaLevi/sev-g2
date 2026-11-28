// npm run shots:hub -- --session <run folder> [--frame <slot>=<frame>] [--dry-run]
//
// Copies the lens frames of one live session (<run folder>/lens/<frame>.png, the simulator's own
// 576 x 288 RGBA screenshots) into the seven Hub slots of docs/hub-listing.md, refuses any frame
// that is not 576 x 288 or was flattened onto black, prints which slots are filled, and then runs
// npm run check:listing. A slot may name a fallback frame for when its first choice is not there.
// --frame makes one frame a slot's only choice for this run; --dry-run copies nothing.
// Exits 1 when a frame was refused, otherwise with check:listing's own exit code.
//
// The copy checks the format only. Look at every copied frame before you remove "to capture" from
// its row: no DEMO label, no year, and only names of people who gave written consent, by first
// name only (anyone else shows a role or a made-up display name).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseListing } from './listing-lib'
import { describeResults, fillSlots, type ShotSlot, withFrames } from './hub-shots-lib'

const APP = resolve(import.meta.dirname, '..')

/** Each Hub slot, in upload order, and the session frames (first choice first) that show what its row asks for. */
export const SLOTS: readonly ShotSlot[] = [
  { slot: '01-card.png', frames: ['card'], what: "the card of a real mention in the followed channel, with its first reply, before the tap" },
  { slot: '02-confirm-reply.png', frames: ['confirm-reply'], what: "the reply's confirm card, Post selected" },
  { slot: '03-posted.png', frames: ['posted'], what: 'the Posted page right after Post, with "Slack link p..."' },
  { slot: '04-calm.png', frames: ['calm-mid', 'ring-before-due'], what: 'the calm page with the cadence ring partly emptied, a few minutes after an update' },
  { slot: '05-confirm-update.png', frames: ['confirm-update'], what: 'the confirm card of a spoken update, labelled Claude draft' },
  { slot: '06-resolve.png', frames: ['resolve-confirm'], what: 'Menu, Resolve incident, with Google connected' },
  { slot: '07-resolved.png', frames: ['resolved'], what: 'the page after Create both, nothing under "Not done"' },
]

function main(): number {
  const { values } = parseArgs({ options: { session: { type: 'string' }, frame: { type: 'string', multiple: true }, 'dry-run': { type: 'boolean' } } })
  if (!values.session) {
    console.error('usage: npm run shots:hub -- --session <run folder with lens/> [--frame <slot>=<frame>] [--dry-run]')
    return 2
  }
  const lensDir = resolve(values.session, 'lens')
  if (!existsSync(lensDir)) {
    console.error(`no lens folder at ${lensDir}`)
    return 2
  }
  const dryRun = values['dry-run'] === true
  const slots = withFrames(SLOTS, values.frame ?? [])
  const results = fillSlots(slots, lensDir, resolve(APP, 'docs/hub/shots'), dryRun)

  console.log(`Hub shots for Sev from ${lensDir}${dryRun ? ' (dry run, nothing copied)' : ''}`)
  for (const line of describeResults(results, slots, dryRun)) console.log(`  ${line}`)
  const filled = results.filter((r) => r.filled)
  console.log(`${filled.length}/${slots.length} slots filled`)
  const marked = parseListing(readFileSync(resolve(APP, 'docs/hub-listing.md'), 'utf8')).pending
  const toUnmark = filled.filter((r) => marked.includes(`hub/shots/${r.slot}`)).map((r) => r.slot)
  if (toUnmark.length > 0) {
    console.log(`Look at each before you remove "to capture" from its row in docs/hub-listing.md (no DEMO, no year, a name only with written consent and only the first name): ${toUnmark.join(', ')}`)
  }

  console.log('\nnpm run check:listing')
  const check = spawnSync('npm', ['run', '--silent', 'check:listing'], { cwd: APP, stdio: 'inherit' })
  const refused = results.some((r) => r.status === 'refused')
  return refused ? 1 : (check.status ?? 1)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main()
