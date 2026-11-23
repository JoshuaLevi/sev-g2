// npm run eval:claude: the eval set of spoken updates against the real model (Claude via
// OpenRouter, OPENROUTER_API_KEY), graded with the same grader as the unit tests. About $0.08
// per run (about half a cent per case). Prints each case and the score; fails under 15 passing cases.
import { existsSync } from 'node:fs'
import { createClaude, DEFAULT_CLAUDE_MODEL, formatSpoken } from '../server/claude/claude'
import { EVAL_SET, grade } from './claude-eval-set'

if (existsSync('.env')) process.loadEnvFile('.env')
const key = process.env.OPENROUTER_API_KEY?.trim()
if (!key) {
  console.error('OPENROUTER_API_KEY is not set (see SETUP.md)')
  process.exit(2)
}
const model = process.env.SEV_CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL
const ai = createClaude(key)
const PASS_AT = 15
let passed = 0
const times: number[] = []
for (const c of EVAL_SET) {
  const started = performance.now()
  const result = await formatSpoken(ai, model, c.spoken, c.current, c.mode)
  const ms = Math.round(performance.now() - started)
  times.push(ms)
  const g = result.source === 'claude' ? grade(c, result.update) : { pass: false, reasons: [`no Claude draft: ${result.problem}`] }
  if (g.pass) passed += 1
  console.log(`${g.pass ? 'pass' : 'FAIL'}  ${String(ms).padStart(5)} ms  ${c.name}${g.pass ? '' : `: ${g.reasons.join('; ')}`}`)
}
times.sort((a, b) => a - b)
console.log(`\n${model}: ${passed} of ${EVAL_SET.length} pass; median ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms (the lens waits 6000 ms)`)
process.exitCode = passed >= PASS_AT ? 0 : 1
