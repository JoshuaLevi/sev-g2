// The README's "Claims and proof" table must match the code: every named file exists, and
// every `npx vitest run -t "<pattern>"` finds a real test, so a judge's command never runs zero tests.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const APP = resolve(import.meta.dirname, '..')
const readme = readFileSync(resolve(APP, 'README.md'), 'utf8')
const section = readme.split('## Claims and proof')[1]?.split('\n## ')[0] ?? ''
const rows = section.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Claim') && !l.startsWith('| ---'))

/** Every static it('...') title in the test files. */
const titles = readdirSync(resolve(APP, 'test'))
  .filter((f) => f.endsWith('.test.ts'))
  .flatMap((f) => [...readFileSync(resolve(APP, 'test', f), 'utf8').matchAll(/\bit\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]!.replace(/\\(['"])/g, '$1')))

describe('README claims and proof', () => {
  it('has a row per claim', () => {
    expect(rows.length).toBeGreaterThanOrEqual(9)
  })

  it('every test command finds a test, and every file it names exists', () => {
    for (const row of rows) {
      for (const [, pattern] of row.matchAll(/-t "([^"]+)"/g)) {
        expect(pattern, 'patterns are plain words, so -t matches them literally').toMatch(/^[\w\s,:'<>@#/-]+$/)
        expect(titles.some((t) => new RegExp(pattern!).test(t)), `no test matches -t "${pattern}"`).toBe(true)
      }
      for (const [, file] of row.matchAll(/`((?:server|shared|src|scripts|test)\/[\w./-]+\.(?:ts|mjs))`/g)) expect(existsSync(resolve(APP, file!)), file).toBe(true)
      for (const [, file] of row.matchAll(/`(packages\/[\w./-]+\.ts)`/g)) expect(existsSync(resolve(APP, '../..', file!)), file).toBe(true)
    }
  })

  it('a claim without a passing local test says NOT RUN YET', () => {
    for (const row of rows) if (!row.includes('-t "')) expect(row, row).toContain('NOT RUN YET')
  })
})
