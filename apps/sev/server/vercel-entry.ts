// Node.js entry for Vercel. packages/server/scripts/vercel-build.mjs bundles this file, the app
// and the @headsup workspace packages into one ES module (Build Output API). Vercel functions
// have no lasting disk: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (table kv_sev), or the
// store falls back to /tmp and is lost between function instances.
import { handle } from '@hono/node-server/vercel'
import { accessNotice } from '@headsup/server/access'
import { storeFromEnv } from '@headsup/server/store'
import { createApp } from './app'

// Without a valid ACCESS_CODE every device route answers 503; say so once in the function log.
const notice = accessNotice(process.env)
if (notice) console.warn(`[sev] ${notice}`)

export default handle(createApp({ store: storeFromEnv(process.env, '/tmp/sev-kv.json'), env: process.env, now: Date.now, log: (message: string) => console.info(`[sev] ${message}`) }))
