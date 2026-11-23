// Local proof of the Vercel bundle: builds it with vercel-build.mjs, imports the function in a
// plain Node http server (the same (req, res) call Vercel makes) and expects 200 from
// /api/health and 401 from /api/me/status without a device secret. Then it proves the access
// gate on the same bundle, as Vercel runs it (VERCEL=1): without ACCESS_CODE a registered device
// gets 503 and /api/health says why; with a code (made here, never printed) it gets 403 until it
// is admitted. An app that encrypts user data (DATA_ENCRYPTION_KEY, Cue) gets a made-up key for
// the gated run and must report it in /api/health without showing it. No keys needed; Supabase
// is switched off, so the store is the bundle's /tmp file.
//   npm run vercel:check        (in an app folder)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const appDir = resolve(process.argv[2] ?? process.cwd())
const here = dirname(fileURLToPath(import.meta.url))
execFileSync(process.execPath, [resolve(here, 'vercel-build.mjs'), appDir], { stdio: 'inherit' })

const bundle = pathToFileURL(resolve(appDir, '.vercel/output/functions/index.func/index.mjs')).href

/** Imports a fresh copy of the bundle (it reads process.env at import) and serves it on a free port. */
async function serve(tag) {
  const handler = (await import(`${bundle}?${tag}`)).default
  const server = createServer((req, res) => handler(req, res))
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

function expect(ok, what) {
  if (!ok) throw new Error(what)
}

async function register(base) {
  const { secret } = await (await fetch(`${base}/api/devices`, { method: 'POST' })).json()
  return { Authorization: `Bearer ${secret}` }
}

const servers = []
try {
  const plain = await serve('plain')
  servers.push(plain)
  const health = await fetch(`${plain.base}/api/health`)
  const body = await health.text()
  const me = await fetch(`${plain.base}/api/me/status`)
  console.log(`vercel-check: GET /api/health -> ${health.status} ${body}`)
  console.log(`vercel-check: GET /api/me/status without a secret -> ${me.status}`)
  expect(health.status === 200 && me.status === 401, 'unexpected status')

  // As on Vercel, without ACCESS_CODE: locked.
  for (const name of ['ACCESS_CODE', 'DATA_ENCRYPTION_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) delete process.env[name]
  process.env.VERCEL = '1'
  const locked = await serve('locked')
  servers.push(locked)
  const lockedHealth = await (await fetch(`${locked.base}/api/health`)).json()
  const lockedMe = await fetch(`${locked.base}/api/me/status`, { headers: await register(locked.base) })
  console.log(`vercel-check: VERCEL=1 without ACCESS_CODE -> access ${JSON.stringify(lockedHealth.access)}, a device gets ${lockedMe.status}`)
  expect(lockedHealth.access?.ready === false && lockedMe.status === 503, 'the bundle does not fail closed on Vercel without ACCESS_CODE')

  // As on Vercel, with a code: 403 until the device is admitted.
  const code = randomBytes(18).toString('base64')
  const dataKey = randomBytes(32).toString('base64')
  process.env.ACCESS_CODE = code
  process.env.DATA_ENCRYPTION_KEY = dataKey
  const gated = await serve('gated')
  servers.push(gated)
  const gatedHealth = await (await fetch(`${gated.base}/api/health`)).text()
  const auth = await register(gated.base)
  const before = await fetch(`${gated.base}/api/me/status`, { headers: auth })
  const admit = await fetch(`${gated.base}/api/me/access`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
  const after = await fetch(`${gated.base}/api/me/status`, { headers: auth })
  console.log(`vercel-check: VERCEL=1 with ACCESS_CODE -> a device gets ${before.status}, admission ${admit.status}, then ${after.status}`)
  expect(JSON.parse(gatedHealth).access?.ready === true && !gatedHealth.includes(code) && !gatedHealth.includes(dataKey), 'health is wrong or shows a secret')
  const data = JSON.parse(gatedHealth).data
  if (data) {
    console.log(`vercel-check: VERCEL=1 with DATA_ENCRYPTION_KEY -> data ${JSON.stringify(data)}`)
    expect(data.encrypted === true && data.ready === true, 'the bundle does not encrypt user data with the key set')
    expect(lockedHealth.data?.ready === false, 'the bundle does not fail closed on Vercel without DATA_ENCRYPTION_KEY')
  }
  expect(before.status === 403 && admit.status === 200 && after.status === 200, 'the access gate does not behave as expected')
  console.log('vercel-check passed')
} catch (error) {
  console.error(`vercel-check FAILED: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  for (const s of servers) s.close()
  // The app may hold timers or keep-alive sockets; the check is done either way.
  process.exit(process.exitCode ?? 0)
}
