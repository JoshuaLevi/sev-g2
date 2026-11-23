// npm run check:setup: says which environment variables are set (never their values).
import { existsSync } from 'node:fs'
import { envReport } from '@headsup/server/env'
import { sealKey } from './seal'
import { OPTIONAL_ENV, REQUIRED_ENV } from './env-list'

if (existsSync('.env')) process.loadEnvFile('.env')
const report = envReport(process.env, { required: REQUIRED_ENV, optional: OPTIONAL_ENV, pairs: [['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'], ['SLACK_USER_TOKEN', 'SLACK_TEST_CHANNEL']] })
for (const line of report.lines) console.log(line)
// A set but malformed key is as bad as a missing one; say why without the value.
const seal = sealKey(process.env.SEV_TOKEN_KEY)
if (process.env.SEV_TOKEN_KEY && seal.problem) console.log(`WARNING  ${seal.problem}`)
const url = process.env.PUBLIC_URL?.trim() ?? ''
if (url && !url.startsWith('https://')) console.log('note     PUBLIC_URL is not https: Slack only accepts https redirect and request URLs, so Slack sign-in and events need the deployed URL (SETUP.md)')
process.exitCode = report.missing === 0 && !(process.env.SEV_TOKEN_KEY && seal.problem) ? 0 : 1
