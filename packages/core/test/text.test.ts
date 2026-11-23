import { describe, expect, it } from 'vitest'
import { wrap } from '../src/screens/text'

describe('wrap', () => {
  it('keeps text that fits on one row', () => {
    expect(wrap('Insert blind basket', 34, 2)).toEqual(['Insert blind basket'])
  })

  it('breaks between words', () => {
    expect(wrap('Clear the area and lay out your tools within reach.', 34, 2)).toEqual(['Clear the area and lay out your', 'tools within reach.'])
  })

  it('ends the last row with an ellipsis after a whole word when text is left', () => {
    expect(wrap('one two three four five six seven eight', 10, 2)).toEqual(['one two', 'three...'])
  })

  it('cuts a word that is longer than a row', () => {
    expect(wrap('abcdefghijklmnop', 8, 1)).toEqual(['abcdefgh'])
    expect(wrap('abcdefghijklmnop more', 8, 1)).toEqual(['abcde...'])
  })

  it('returns no rows for empty text', () => {
    expect(wrap('   ', 34, 2)).toEqual([])
  })
})

describe('layout rows', () => {
  it('stacks seven 40 px rows without overlap, inside the 288 px screen', async () => {
    const { LINE_HEIGHT, ROWS } = await import('../src/screens/layout')
    const tops = Object.values(ROWS)
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
    for (let i = 1; i < tops.length; i += 1) expect(tops[i]! - tops[i - 1]!).toBeGreaterThanOrEqual(LINE_HEIGHT)
    expect(tops.at(-1)! + LINE_HEIGHT).toBeLessThanOrEqual(288)
  })
})
