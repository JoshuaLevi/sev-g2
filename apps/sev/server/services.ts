// The outside services this server can reach, built from environment variables. A missing
// variable switches that service off with a clear status; nothing else breaks.
import type { OpenRouter } from '@headsup/server/openrouter'
import type { Store } from '@headsup/server/store'
import { createBudgetCheck, type Budget } from './budget'
import { createClaude, DEFAULT_CLAUDE_MODEL } from './claude/claude'
import { realFetch, type Fetch } from './fetch'
import { createGoogleAuth, type GoogleAuth } from './google/oauth'
import { createRecords, type Records } from './records'
import { createSealer, sealKey, type Sealer } from './seal'
import { createSlackAuth, type SlackAuth } from './slack/oauth'

export type Env = Readonly<Record<string, string | undefined>>

export interface Services {
  readonly fetch: Fetch
  /** The raw store, for atomic once-per-tap writes. */
  readonly store: Store
  readonly records: Records
  readonly publicUrl: string | null
  readonly signingSecret: string | null
  readonly slack: SlackAuth | null
  /** Why Slack is off, in words (never a value). */
  readonly slackProblem: string | null
  readonly google: GoogleAuth | null
  readonly ai: OpenRouter | null
  readonly model: string
  /** ok, low or used up, for /api/health (cached 5 minutes). */
  readonly aiBudget: () => Promise<Budget>
}

const value = (env: Env, name: string): string | null => {
  const v = env[name]?.trim()
  return v ? v : null
}

export function createServices(env: Env, store: Store, now: () => number, fetcher: Fetch = realFetch): Services {
  const publicUrl = value(env, 'PUBLIC_URL')?.replace(/\/+$/, '') ?? null
  const seal = sealKey(env.SEV_TOKEN_KEY)
  const sealer: Sealer | null = seal.key ? createSealer(seal.key) : null
  const slackId = value(env, 'SLACK_CLIENT_ID')
  const slackSecret = value(env, 'SLACK_CLIENT_SECRET')
  const googleId = value(env, 'GOOGLE_CLIENT_ID')
  const googleSecret = value(env, 'GOOGLE_CLIENT_SECRET')
  const key = value(env, 'OPENROUTER_API_KEY')
  const slackProblem = !slackId || !slackSecret ? 'Server has no SLACK_CLIENT_ID or SLACK_CLIENT_SECRET' : !publicUrl ? 'Server has no PUBLIC_URL' : !sealer ? (seal.problem ?? 'SEV_TOKEN_KEY is missing') : null
  return {
    fetch: fetcher,
    store,
    records: createRecords(store, now),
    publicUrl,
    signingSecret: value(env, 'SLACK_SIGNING_SECRET'),
    slack: slackProblem === null && slackId && slackSecret && publicUrl && sealer ? createSlackAuth({ clientId: slackId, clientSecret: slackSecret, redirectUri: `${publicUrl}/api/slack/callback` }, store, sealer, now, fetcher) : null,
    slackProblem,
    google: googleId && googleSecret && publicUrl && sealer ? createGoogleAuth({ clientId: googleId, clientSecret: googleSecret, redirectUri: `${publicUrl}/api/google/callback` }, store, sealer, now, fetcher) : null,
    ai: key ? createClaude(key, (url, init) => fetcher(url, init)) : null,
    model: value(env, 'SEV_CLAUDE_MODEL') ?? DEFAULT_CLAUDE_MODEL,
    aiBudget: createBudgetCheck(key, fetcher, now),
  }
}
