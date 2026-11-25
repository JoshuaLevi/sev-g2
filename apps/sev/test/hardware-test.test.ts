// docs/hardware-test.md is the sheet for the day with real glasses: the count it promises must be
// its own row count, every row needs a result column, Even's review checks must be on it, and
// the lens texts it expects must be texts the app really shows.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const APP = resolve(import.meta.dirname, '..')
const sheet = readFileSync(resolve(APP, 'docs/hardware-test.md'), 'utf8')
const rows = (sheet.split('## Checks')[1] ?? '').split('\n').filter((l) => /^\| \d+ \|/.test(l))
const lensCode = ['src/screens/pages.ts', 'src/app/controller.ts'].map((f) => readFileSync(resolve(APP, f), 'utf8')).join('\n')

describe('hardware test sheet', () => {
  it('promises as many passes as it has rows, numbered 1 to n, each with a result', () => {
    const promised = Number(/prints (\d+)/.exec(sheet)?.[1])
    expect(rows.length).toBe(promised)
    expect(rows.map((r) => Number(/^\| (\d+) \|/.exec(r)![1]))).toEqual(rows.map((_, i) => i + 1))
    for (const row of rows) expect(row.split('|').length - 2, row).toBe(6)
    for (const row of rows) expect(row, row).toMatch(/\| (not run|pass|fail) \|/)
  })

  it("has Even's review checks: 5 minutes locked, the exit dialog, a refused microphone, 2 minutes idle, another app after exit", () => {
    for (const check of ['Five minutes locked (review)', 'Double tap: exit dialog (review)', 'Microphone refused (review)', 'Two minutes idle (review)', 'Conversate after exit (review)']) {
      expect(rows.some((r) => r.includes(check)), check).toBe(true)
    }
  })

  it('expects only lens texts the app shows, and writes test posts only in #sev-test', () => {
    for (const text of ['Sev · access code needed', 'Sev · not connected', 'Follow which incident?', 'The microphone did not open', 'Use the tap defaults, or try again', 'Listening... let go when done', 'Heard: ', 'Posted', 'INC ']) {
      expect(sheet, text).toContain(text.trim())
      expect(lensCode, text).toContain(text)
    }
    for (const row of rows) expect(row, row).not.toContain('#inc-price-feed')
  })
})
