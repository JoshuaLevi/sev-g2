# Sev: setup, in order

Everything Sev needs, in the order that works: the Slack app needs the deployed URL, and the deployed URL needs the keys. Values go into `apps/sev/.env` (git-ignored) without showing on screen, and the same values into the Vercel project. `npm run check:setup` lists every variable as ok, MISSING or optional, never the value.

Put a copied value into `.env` unseen (from the repo root; prints only the length, then clears the clipboard):

```bash
scripts/env-from-clipboard.sh sev <VARIABLE>
```

| # | What | Variables | Check (in `apps/sev`) |
| --- | --- | --- | --- |
| 1 | Two local secrets | `SEV_TOKEN_KEY`, `ACCESS_CODE` (`PUBLIC_URL` may stay empty locally: the server uses http://localhost:8796) | `npm run check:setup` |
| 2 | OpenRouter (existing key) | `OPENROUTER_API_KEY`, optional `SEV_CLAUDE_MODEL` | `npm run smoke:openrouter`, `npm run smoke:claude`, `npm run eval:claude` |
| 3 | Supabase table `kv_sev` (existing project) | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_KV_TABLE=kv_sev` (Vercel only) | `/api/health` |
| 4 | Vercel project `headsup-sev`, region Paris | `PUBLIC_URL` and all of the above | `curl https://headsup-sev.vercel.app/api/health` |
| 5 | Slack workspace (free) | - | - |
| 6 | Slack app from the manifest (see the checklist below) | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET` | `npm run smoke:slack` |
| 7 | Install the app | `SLACK_USER_TOKEN` (local only), optional `SLACK_TEST_CHANNEL` | `npm run smoke:slack`, optional `npm run smoke:slack-post` |
| 8 | Google OAuth client "Sev server" | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `npm run smoke:google` |
| 9 | Glasses build on the Even Hub | `VITE_API_URL` at build time | the phone page |

## Slack checklist (Joshua, about 10 minutes)

Everything else is in place: Sev runs on https://headsup-sev.vercel.app with Google, Claude and the access code. Only Slack is missing. Commands run from the repo root; none shows a secret. Sev's Slack app has no bot: it acts with the user token of whoever connects, so there is no bot token to copy.

1. **Workspace.** https://slack.com/get-started#/createnew > your email > the code from the mail > name it `Forgewise`. Create the channel `inc-price-feed` and join it (the same channel the DEMO, the README and the film show). Invite the colleague who agreed to be filmed.
2. **App, step 1.** `pbcopy < apps/sev/slack-manifest-step1.yml`, then https://api.slack.com/apps?new_app=1 > **From a manifest** > `Forgewise` > Next > tab **YAML** > select all, paste > Next > **Create**.
3. **The three values**, on the app's **Basic Information** page under App Credentials. For each: click Copy (or Show, then Copy), then run its command:
   - Client ID: `scripts/env-from-clipboard.sh sev SLACK_CLIENT_ID`
   - Client Secret: `scripts/env-from-clipboard.sh sev SLACK_CLIENT_SECRET`
   - Signing Secret: `scripts/env-from-clipboard.sh sev SLACK_SIGNING_SECRET`
4. **Vercel.** Tell Claude the three Slack values are in `.env`; it sets them on Vercel and redeploys. (Fallback by hand: the same three on project `headsup-sev`, Settings > Environment Variables, Production and Preview, Sensitive, then Deployments > the latest > Redeploy.)
5. **Event URL.** Back in the app: **App Manifest** (left menu) > `pbcopy < apps/sev/slack-manifest.yml` > select all, paste > **Save Changes**. If Slack offers **Verify** next to the request URL, click it. Event Subscriptions must say **Verified**.
6. **Install.** **OAuth & Permissions** > **Install to Forgewise** > Allow. Copy the **User OAuth Token** > `scripts/env-from-clipboard.sh sev SLACK_USER_TOKEN` (only for the check below; the server never reads it).
7. **Check.** `cd apps/sev && npm run smoke:slack`. It only reads, against production, and must show only `ok` lines: the server has the Slack keys and the signing secret, Slack accepts the client id, secret and redirect URL, the signing secret in `.env` is the one on Vercel, and the user token has every scope. A `FIX` line says what to redo.
8. **Glasses.** On Sev's phone page: **Connect Slack** > open the link in Safari > Allow. On the lens, tap `#inc-price-feed`. A colleague writes `@Joshua ETA?` and the card is on the lens within a few seconds.

Optional: create and join `#sev-test`, put `SLACK_TEST_CHANNEL=sev-test` in `apps/sev/.env`, and `npm run smoke:slack-post` posts one harmless test message there as you, to see how a post made through Sev looks. Not in `#inc-price-feed`, so the filmed channel stays clean.

## 1. Two local secrets

```bash
cd apps/sev
# Encrypts the Slack and Google tokens at rest (32 random bytes, base64). Never shown.
openssl rand -base64 32 | tr -d '\n' | pbcopy && ../../scripts/env-from-clipboard.sh sev SEV_TOKEN_KEY
# The access code: reuse the one the other apps use, copied from Cue's .env without showing it
# (or make a new one: openssl rand -base64 18 | tr -d '\n' | pbcopy && ../../scripts/env-from-clipboard.sh sev ACCESS_CODE).
grep -q '^ACCESS_CODE=' .env 2>/dev/null || grep '^ACCESS_CODE=' ../work/.env >> .env
```

Keep `SEV_TOKEN_KEY` in your password manager too: a new key makes every stored token unreadable (devices then connect Slack and Google again).

## 2. OpenRouter (speech and Claude)

The existing key works: one key covers speech to text and Claude.

```bash
grep -q '^OPENROUTER_API_KEY=' .env 2>/dev/null || grep '^OPENROUTER_API_KEY=' ../work/.env >> .env
npm run smoke:openrouter     # the key, its limit, the speech model is listed
npm run smoke:claude         # anthropic/claude-opus-5.5 is listed, one formatted update, and how long it took
npm run eval:claude          # 17 spoken updates against the real model, graded; about $0.08 a run
```

Claude runs as `anthropic/claude-opus-5.5` on OpenRouter with low effort and a JSON schema. Measured: 17 of 17 eval cases pass, median 1.9 s and slowest 2.2 s per draft (the lens waits 6 s), about $0.005 per spoken update (925 prompt and 48 output tokens; OpenRouter routed it to Claude Platform on AWS). If `smoke:claude` says the model is not listed or takes more than 6 s, set `SEV_CLAUDE_MODEL=anthropic/claude-sonnet-5.5` (the model Cue uses) in `.env` and on Vercel, and run `eval:claude` again. Privacy settings at https://openrouter.ai/settings/privacy apply (Sev also sends `provider.data_collection: deny` on every call).

## 3. Supabase table

In the Supabase project the other apps use (the SQL editor: https://supabase.com/dashboard/project/_/sql/new, pick the project), run `apps/sev/sql/kv_sev.sql`:

```sql
create table if not exists public.kv_sev (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table public.kv_sev enable row level security;
grant select, insert, update, delete on table public.kv_sev to service_role;
```

Row level security is on with no policies, so only the service role key (server only) reads it. New Supabase projects do not grant tables to the API roles by themselves, hence the grant. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are the same values the other apps use (Project Settings > API); `SUPABASE_KV_TABLE=kv_sev`. These three go on Vercel only; locally Sev uses `.data/kv.json`.

## 4. Vercel project

1. https://vercel.com/new > import the `heads-up` repo. Project name `headsup-sev` (the Slack manifest and `app.json` use `https://headsup-sev.vercel.app`; another name means editing both). Root Directory `apps/sev`, Framework Preset **Other**, Build/Output/Install empty (they come from `vercel.json`), "Include files outside the root directory" on.
2. Settings > Functions > Function Region: **Paris (cdg1)**.
3. Settings > Environment Variables, on Production and Preview, mark secrets Sensitive (optional and not secret: `PRIVACY_CONTACT`, the address on `/privacy`, and `SEV_README_URL`, an https link the home page `/` shows): `SEV_TOKEN_KEY`, `ACCESS_CODE`, `OPENROUTER_API_KEY`, `PUBLIC_URL=https://headsup-sev.vercel.app`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_KV_TABLE=kv_sev`, and `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` once step 8 is done. The Slack three come in step 6.
4. Deploy. The first deploy of a new project goes to Production.
5. While Deployment Protection is still on: `vercel curl https://headsup-sev.vercel.app/api/health` must show `"access":{"required":true,"ready":true,"problem":null}`. The same answer says `"aiBudget":"ok"` (or `low`, `used up`) from the OpenRouter key's limit, without the amount; when it is used up the lens says `Voice budget used up · menu still works` and the tap defaults keep posting. Only then Settings > Deployment Protection > off for this project: Slack, Google and the glasses cannot reach a protected URL.

`npm run vercel:check` builds the same bundle locally and proves the access rule (no keys needed).

## 5. Slack workspace

A free workspace is enough (apps and the Events API work on the free plan; at most 10 apps, 90 days of history): https://slack.com/get-started#/createnew. Use your own, or a new test workspace. Create two channels and join both:

- `#inc-price-feed`: the incident channel for the demo and the film (any name starting with `inc-` shows on the lens);
- `#sev-test` (optional): where `npm run smoke:slack-post` posts its one test message.

For the video: a second real person in the workspace (Support role) who agrees in writing to be on camera.

## 6. Slack app from the manifest

1. https://api.slack.com/apps > **Create New App** > **From a manifest** > pick the workspace.
2. Paste `apps/sev/slack-manifest-step1.yml` (YAML tab): the full manifest without the `event_subscriptions:` block, for this first create. Slack checks the request URL at once, and the server can answer only after it has the signing secret. Next > Create.
3. Basic Information > App Credentials: copy each value and run, in `apps/sev`:
   ```bash
   ../../scripts/env-from-clipboard.sh sev SLACK_CLIENT_ID
   ../../scripts/env-from-clipboard.sh sev SLACK_CLIENT_SECRET
   ../../scripts/env-from-clipboard.sh sev SLACK_SIGNING_SECRET
   ```
   Add the same three on Vercel (Sensitive) and redeploy.
4. App Manifest (left menu) > paste the **whole** `slack-manifest.yml` > Save. Slack sends a signed `url_verification` to `https://headsup-sev.vercel.app/api/slack/events`; Event Subscriptions then shows **Verified**.
5. Check from the Mac: `npm run smoke:slack` (a signed challenge answered within 3 s, an unsigned request refused). `npm run smoke:slack` checks the client id and secret.

What the manifest asks for, each for one thing: `channels:history`, `groups:history` (message events and one backfill of 15 from the incident channel you follow, public or private), `channels:read`, `groups:read` (your channels and their members, for the pick list and stakeholders), `users:read` (names), `chat:write` (post as you, after the confirm), `reactions:write` (the :eyes: from the menu). User scopes only: no bot user, no DM scope, no Socket Mode, no token rotation. User events `message.channels` and `message.groups` arrive only for channels you are in.

Slack only accepts `https` for redirect and request URLs, so Slack sign-in and events need the deployed URL. Locally (`npm run server`) everything else works, and DEMO needs nothing.

## 7. Install the app and post one test message

1. The app's OAuth & Permissions page > **Install to Workspace** > Allow.
2. Copy the **User OAuth Token** (`xoxp-...`), then `../../scripts/env-from-clipboard.sh sev SLACK_USER_TOKEN`. Add `SLACK_TEST_CHANNEL=sev-test` to `.env`. Both are only for the smoke test; the server never reads them.
3. `npm run smoke:slack`: the token's user and workspace, its scopes, the number of `inc-` channels you are in, and one message in `#sev-test`: "Sev smoke test: this checks that Sev can post as you in this channel. Safe to delete." Look in Slack whether a post through a user token carries an app label; the README says what you see.

## 8. Google OAuth client "Sev server"

Our deployment uses Sev's own External project `heads-up-sev` (next section), so any Google account can connect. The first client lived in `heads-up-work` (Internal, shared with Cue); the steps below make such an Internal client again, for a team that only signs in with its own Workspace accounts:

1. https://console.cloud.google.com/auth/clients?project=heads-up-work > **Create client** > Web application, name `Sev server`. Authorized redirect URIs: `https://headsup-sev.vercel.app/api/google/callback` and `http://localhost:8796/api/google/callback`. Create.
2. https://console.cloud.google.com/auth/scopes?project=heads-up-work > Add or remove scopes: make sure these three are in the list (add `calendar.freebusy`; the other two are there for Cue): `https://www.googleapis.com/auth/drive.file` (the postmortem draft, Sev sees only its own files), `https://www.googleapis.com/auth/calendar.freebusy` (when you are busy, no titles), `https://www.googleapis.com/auth/calendar.events.owned` (one review event on your own calendar). Save.
3. Copy the client id and secret: `../../scripts/env-from-clipboard.sh sev GOOGLE_CLIENT_ID`, same for `GOOGLE_CLIENT_SECRET`; add both on Vercel and redeploy.
4. `PUBLIC_URL=https://headsup-sev.vercel.app npm run smoke:google`: the client is accepted and the redirect URI to register. After you connect Google on the phone page it also checks free/busy and Drive, read-only.

An Internal project admits only accounts of its Workspace. Slack works without Google; resolve then says "Google is not connected" and only posts the resolved message.

### Sev's own Google project, so jurors can connect Google

Done for our deployment: project `heads-up-sev`, External, In production, not verified; its client is in `apps/sev/.env` and on Vercel, and `npm run smoke:google` accepts it. The steps below are for making it again. An Internal consent screen admits only accounts of our Workspace, and the user type belongs to the whole project, so switching `heads-up-work` to External would also expose Cue's restricted Gmail scopes. Sev therefore gets its own project (https://support.google.com/cloud/answer/15549945):

1. https://console.cloud.google.com/projectcreate, name `heads-up-sev` (the forgewise.ai organisation is fine).
2. Enable https://console.cloud.google.com/apis/library/calendar-json.googleapis.com and https://console.cloud.google.com/apis/library/drive.googleapis.com for that project.
3. Google Auth Platform > Get started: app name `Sev`, support email, Audience **External**, contact email. Branding: home page (the repo README), privacy policy URL.
4. Data Access > Add or remove scopes: `drive.file`, `calendar.freebusy`, `calendar.events.owned`. Note under which heading each lands (non-sensitive or sensitive); none is restricted (https://support.google.com/cloud/answer/13464325).
5. Clients > Create client > Web application `Sev server`, the same two redirect URIs as above.
6. Audience > **Publish app** (In production). With only non-sensitive scopes there is no warning screen and no verification (https://support.google.com/cloud/answer/13463073); with a sensitive one, users see the unverified-app screen and the project admits at most 100 new users until it is verified (https://support.google.com/cloud/answer/7454865).
7. The client id swap: `../../scripts/env-from-clipboard.sh sev GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with the new values, the same on Vercel, redeploy. Devices that connected Google before connect again (the old refresh tokens belong to the old client).
8. Check: `npm run smoke:google`, then one sign-in from a personal Gmail account through the phone page.

## 9. Glasses build

1. `app.json` > `permissions` > `network.whitelist` already lists `https://headsup-sev.vercel.app` and `http://localhost:8796`.
2. `VITE_API_URL=https://headsup-sev.vercel.app npm run pack` makes `sev.ehpk`.
3. Upload on the Even Hub as package `ai.forgewise.sev` (fixed after the first upload), name `Sev`, then `npx evenhub promote <version> --to beta`.
4. On the phone page: the access code > Unlock, **Connect Slack** (open the link in Safari, Allow), **Connect Google**, then set the stakeholders (Choose people > `#inc-price-feed` > Add Maya as Support) and the template.

## The Slack loop, end to end (the go/no-go check)

On the deployed server with the beta build:

1. Open Sev with the phone unlocked; it shows `Follow which incident?`. Tap `#inc-price-feed`, then `Post notice` (or `No notice`).
2. From the second account in Slack: `@Joshua ETA?` in `#inc-price-feed`. Start a stopwatch. The card should be on the lens within 5 s (Slack's event plus one 3-5 s poll). In the Vercel logs: `slack event stored in <ms> ms` (well under 3000).
3. Tap, `Post`: the reply is in the thread, as you. The card is gone.
4. Wait for the update timer (or tap the calm page), Speak, say a sentence, check the Claude draft on the confirm card, Post.
5. Menu > Resolve incident > Create both: a Google Doc, a review slot, one Slack message with both, and `This incident's data is deleted`.

## Optional: let jurors connect their own Slack workspace

The app is internal to your workspace until you distribute it. Slack app > **Manage Distribution** > go through the checklist (the redirect URL is https, no hard-coded information) > **Activate Public Distribution**. This does not list Sev on the Slack Marketplace. Anyone with the deployed server's access code can then connect their own workspace from the phone page; installing it is their organisation's explicit authorization (Slack API terms). As a distributed app outside the Marketplace, `conversations.history` falls under Slack's Tier 1 (1 request a minute); Sev makes one backfill per session, so it stays inside.

## Hardware check before filming

A 60-minute session on the real G2 with a beta build: open Sev with the phone unlocked, follow a channel, lock the phone, and post from Slack every few minutes. If the lens freezes, keep the phone screen on during an incident (and say so in the README).

## Running locally

| | Port |
| --- | --- |
| Server (`npm run server`) | http://localhost:8796 |
| Glasses page (`npm run dev`) | http://localhost:5196 (`?demo=1` for DEMO) |
| Simulator automation (`npm run simulate`) | 9396 |

`npm test`, `npm run typecheck`, `npm run build`, `npm run verify:sim` (DEMO walk with screenshots in `demo/verify/`; `SIM_QUERY= npm run verify:sim` checks the first launch of the live path).
