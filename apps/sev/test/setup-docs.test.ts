// The setup path must work the first time, tonight: one deployed origin in every file Slack, the
// Hub and the checks read; every command the checklists name exists; every variable they fill is
// in .env.example and in the server's env list; every file they name is there.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OPTIONAL_ENV, REQUIRED_ENV } from '../server/env-list'

const APP = resolve(import.meta.dirname, '..')
const ORIGIN = 'https://headsup-sev.vercel.app'
const read = (file: string) => readFileSync(resolve(APP, file), 'utf8')
const scripts = Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts)
const exampleVars = [...read('.env.example').matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!)
const listedVars = [...Object.values(REQUIRED_ENV).flat(), ...Object.keys(OPTIONAL_ENV)]

/** Every file a wearer, a developer or Slack reads, plus the scripts that default to the server. */
const SURFACE = ['README.md', 'SETUP.md', 'app.json', '.env.example', 'slack-manifest.yml', 'slack-manifest-step1.yml', ...readdirSync(resolve(APP, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`), ...readdirSync(resolve(APP, 'scripts')).filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => `scripts/${f}`)]

describe('one deployed origin', () => {
  it('every vercel.app URL in the docs, manifests, app.json and scripts is the deployed server', () => {
    for (const file of SURFACE) {
      for (const [url] of read(file).matchAll(/https?:\/\/[a-z0-9-]+\.vercel\.app/g)) expect(url, file).toBe(ORIGIN)
    }
  })

  it('Slack, the glasses and the checks all point at it', () => {
    expect(read('slack-manifest.yml')).toContain(`request_url: ${ORIGIN}/api/slack/events`)
    for (const file of ['slack-manifest.yml', 'slack-manifest-step1.yml']) expect(read(file), file).toContain(`- ${ORIGIN}/api/slack/callback`)
    expect((JSON.parse(read('app.json')) as { permissions: Array<{ whitelist?: string[] }> }).permissions.flatMap((p) => p.whitelist ?? [])).toContain(ORIGIN)
    expect(read('.env.example')).toContain(`SEV_URL=${ORIGIN}`)
    for (const file of ['scripts/smoke.ts', 'scripts/smoke-live.ts', 'scripts/measure-slack.ts']) expect(read(file), file).toContain(`'${ORIGIN}'`)
  })
})

describe('the checklists', () => {
  for (const file of ['docs/joshua-tonight.md', 'SETUP.md', 'README.md']) {
    it(`${file}: every npm run script exists, every variable it fills is listed, every file it names is there`, () => {
      const text = read(file)
      for (const [, name] of text.matchAll(/npm run ([a-z][\w:-]*)/g)) expect(scripts, `${file}: npm run ${name}`).toContain(name)
      for (const [, name] of text.matchAll(/env-from-clipboard\.sh sev ([A-Z][A-Z0-9_]*)/g)) {
        expect(exampleVars, `${file}: ${name} in .env.example`).toContain(name)
        expect(listedVars, `${file}: ${name} in server/env-list.ts`).toContain(name)
      }
      // A path is the app's own, or the repo root's (scripts/env-from-clipboard.sh); docs/measured/ holds what a run writes.
      for (const [, path] of text.matchAll(/`(?:apps\/sev\/)?((?:docs|scripts|server|sql)\/[\w./-]+\.\w+|slack-manifest(?:-step1)?\.yml)/g)) if (!path!.startsWith('docs/measured/')) expect(existsSync(resolve(APP, path!)) || existsSync(resolve(APP, '../..', path!)), `${file}: ${path}`).toBe(true)
    })
  }

  it('tonight\'s steps are numbered 1 to n without a gap, and the checks write only in #sev-test', () => {
    const text = read('docs/joshua-tonight.md')
    const numbers = [...text.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]))
    expect(numbers.length).toBeGreaterThanOrEqual(5)
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
    expect(text).toContain('Nothing is written in `#inc-price-feed`')
    // Events go on only after the server runs with the signing secret (the redeploy), and the loop after both.
    const at = (words: string) => {
      const i = text.indexOf(words)
      expect(i, words).toBeGreaterThanOrEqual(0)
      return i
    }
    expect(at('"slack":"ready","events":"ready"')).toBeLessThan(at('pbcopy < apps/sev/slack-manifest.yml'))
    expect(at('pbcopy < apps/sev/slack-manifest.yml')).toBeLessThan(at('**The whole loop, once.**'))
    expect(at('**Two channels.**')).toBeLessThan(at('**The whole loop, once.**'))
  })
})

describe('the env list', () => {
  it('.env.example and server/env-list.ts name the same variables', () => {
    expect([...exampleVars].sort()).toEqual(listedVars.filter((v) => v !== 'PORT').sort())
  })
})
