// Builds an app server for Vercel with the Build Output API (version 3): one bundled Node.js
// function that answers every path. Each app's vercel.json runs it as the build command:
//   node ../../packages/server/scripts/vercel-build.mjs        (app dir = the working directory)
//   node packages/server/scripts/vercel-build.mjs apps/odds    (app dir as an argument)
// The entry is <app>/server/vercel-entry.ts. esbuild bundles it with the app and the @headsup
// workspace packages, because Vercel does not compile the TypeScript those packages export.
import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const appDir = resolve(process.argv[2] ?? process.cwd())
const entry = resolve(appDir, 'server/vercel-entry.ts')
if (!existsSync(entry)) {
  console.error(`vercel-build: no server/vercel-entry.ts in ${appDir}`)
  process.exit(1)
}
const out = resolve(appDir, '.vercel/output')
const fn = resolve(out, 'functions/index.func')

await rm(out, { recursive: true, force: true })
await mkdir(fn, { recursive: true })
await build({
  entryPoints: [entry],
  outfile: resolve(fn, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Bundled CommonJS dependencies may call require(); give the ES module one.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'warning',
})
await writeFile(resolve(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true }, null, 2))
await writeFile(resolve(out, 'config.json'), JSON.stringify({ version: 3, routes: [{ src: '/(.*)', dest: '/index' }] }, null, 2))
console.log(`vercel-build: ${out} ready`)
