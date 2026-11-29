// Every variable the server reads; check-setup.ts, .env.example and SETUP.md follow this list.
export const ENV_GROUPS = {
  slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'],
  'server (tokens at rest)': ['SEV_TOKEN_KEY'],
  'openrouter (speech and Claude)': ['OPENROUTER_API_KEY'],
  google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
} as const

export const REQUIRED_ENV: Readonly<Record<string, readonly string[]>> = ENV_GROUPS

/** Read when set; the app works without them. What happens without each one, for check:setup. */
export const OPTIONAL_ENV: Readonly<Record<string, string>> = {
  PUBLIC_URL: 'the local server http://localhost:8796; on Vercel required: https://headsup-sev.vercel.app (Slack needs https)',
  ACCESS_CODE: 'every device may use this server; required on Vercel, at least 12 characters',
  JURY_ACCESS_CODE: 'no second code; set one (at least 12 characters) for the jury and remove it after the judging',
  PRIVACY_CONTACT: 'the privacy page names "the person who runs this server" instead of an address',
  SEV_README_URL: 'the home page links no README (an https link to it)',
  SEV_SUPPORT_URL: '/support says the support link follows at launch (an https link to the public issue tracker)',
  SEV_SETUP_VIDEO_URL: 'the home page says the setup video follows at launch (an https link to it)',
  SEV_CLAUDE_MODEL: 'Claude Opus 5.5 (anthropic/claude-opus-5.5)',
  SLACK_USER_TOKEN: 'only for npm run smoke:slack: the User OAuth Token from the Slack app page',
  SLACK_TEST_CHANNEL: 'only for npm run smoke:slack-post and smoke:live: the test channel (id or name, default sev-test)',
  MEASURE_SENDER_TOKEN: 'only for npm run smoke:live and measure:slack: the second Slack account\'s user token for the Sev app',
  MEASURE_CHANNEL: 'only for npm run measure:slack: the test channel (default sev-test, never inc-price-feed)',
  SEV_URL: 'only for npm run smoke:slack, smoke:live and measure:slack: the server they check (default https://headsup-sev.vercel.app)',
  MEASURE_RUNS: 'only for npm run measure:slack: 10-20 mentions (default 12)',
  SUPABASE_URL: 'local file store in .data/ (needed on Vercel)',
  SUPABASE_SERVICE_ROLE_KEY: 'goes with SUPABASE_URL; server only',
  SUPABASE_KV_TABLE: 'Supabase table for Sev: kv_sev (sql/kv_sev.sql)',
  ALLOWED_ORIGINS: 'extra browser origins for CORS, comma separated',
  PORT: 'local server port 8796',
}
