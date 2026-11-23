// Local server: loads .env (never committed), file store in .data/, port 8796, PUBLIC_URL
// http://localhost:8796 unless set. verify-sim sets
// SEV_SKIP_DOTENV=1 and its own KV_PATH so a check never touches real keys or data.
import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { accessNotice } from '@headsup/server/access'
import { storeFromEnv } from '@headsup/server/store'
import { createApp } from './app'

if (existsSync('.env') && process.env.SEV_SKIP_DOTENV !== '1') process.loadEnvFile('.env')
const port = Number(process.env.PORT ?? 8796)
const store = storeFromEnv(process.env, process.env.KV_PATH ?? '.data/kv.json')
const log = (message: string) => console.info(`[sev] ${message}`)
// Locally the sign-in pages default to this server, so the Google client's localhost redirect works without PUBLIC_URL.
const env = { ...process.env, PUBLIC_URL: process.env.PUBLIC_URL?.trim() || `http://localhost:${port}` }
const app = createApp({ store, env, now: Date.now, log })
const notice = accessNotice(process.env)
if (notice) log(notice)
const server = serve({ fetch: app.fetch, port }, () => log(`server on http://localhost:${port}`))
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close()
    process.exit(0)
  })
}
