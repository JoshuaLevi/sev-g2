// The README says how many tests `npm test` runs in apps/sev. This keeps that number honest:
// `vitest list` collects every test without running one, and each "runs N tests" in the README
// must name that count (this test included). The same check as Margin's.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const APP = resolve(import.meta.dirname, '..')
/** The vitest CLI: the workspace root in the monorepo, or the app itself elsewhere. */
const VITEST = [resolve(APP, 'node_modules/vitest/vitest.mjs'), resolve(APP, '../../node_modules/vitest/vitest.mjs')].find((p) => existsSync(p))

describe('README test count', () => {
  it('names the number of tests vitest collects in apps/sev', () => {
    expect(VITEST, 'the vitest CLI').toBeTruthy()
    const listed = JSON.parse(execFileSync(process.execPath, [VITEST!, 'list', '--json'], { cwd: APP, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as unknown[]
    const stated = [...readFileSync(resolve(APP, 'README.md'), 'utf8').matchAll(/runs (\d+) tests/g)].map((m) => Number(m[1]))
    expect(stated.length, 'the README names a test count').toBeGreaterThan(0)
    for (const n of stated) expect(n, `README says ${n}, vitest collects ${listed.length}`).toBe(listed.length)
  }, 60_000)
})
