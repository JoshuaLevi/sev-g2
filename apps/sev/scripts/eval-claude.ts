// npm run eval:claude: the eval set of spoken updates against the real model (Claude via
// OpenRouter, OPENROUTER_API_KEY), graded with the same grader as the unit tests. About $0.08
// per run (about half a cent per case). Prints each case, the score and p50/p95, writes
// docs/measured/claude-eval.json, and fails under 15 passing cases.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClaude, DEFAULT_CLAUDE_MODEL, formatSpoken, FORMAT_TIMEOUT_MS } from '../server/claude/claude'
import { EVAL_SET, grade } from './claude-eval-set'
import { percentile } from './measure-slack-lib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (existsSync(resolve(ROOT, '.env'))) process.loadEnvFile(resolve(ROOT, '.env'))
const key = process.env.OPENROUTER_API_KEY?.trim()
if (!key) {
  console.error('OPENROUTER_API_KEY is not set (see SETUP.md)')
  process.exit(2)
}
const model = process.env.SEV_CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL
const ai = createClaude(key)
const PASS_AT = 15
const cases: Array<{ name: string; ms: number; pass: boolean; reasons: readonly string[] }> = []
for (const c of EVAL_SET) {
  const started = performance.now()
  const result = await formatSpoken(ai, model, c.spoken, c.current, c.mode)
  const ms = Math.round(performance.now() - started)
  const g = result.source === 'claude' ? grade(c, result.update) : { pass: false, reasons: [`no Claude draft: ${result.problem}`] }
  cases.push({ name: c.name, ms, pass: g.pass, reasons: g.reasons })
  console.log(`${g.pass ? 'pass' : 'FAIL'}  ${String(ms).padStart(5)} ms  ${c.name}${g.pass ? '' : `: ${g.reasons.join('; ')}`}`)
}
const passed = cases.filter((c) => c.pass).length
const times = cases.map((c) => c.ms)
const summary = { model, passed, total: cases.length, p50Ms: percentile(times, 50), p95Ms: percentile(times, 95), slowestMs: Math.max(...times), lensWaitsMs: FORMAT_TIMEOUT_MS }
console.log(`\n${model}: ${passed} of ${cases.length} pass; p50 ${summary.p50Ms} ms, p95 ${summary.p95Ms} ms, slowest ${summary.slowestMs} ms (the lens waits ${FORMAT_TIMEOUT_MS} ms)`)
const out = resolve(ROOT, 'docs/measured/claude-eval.json')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, `${JSON.stringify({ summary, cases }, null, 2)}\n`)
console.log(`written ${out}`)
process.exitCode = passed >= PASS_AT ? 0 : 1
