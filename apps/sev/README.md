# Sev

**Incident updates in one tap or one sentence.**

Sev is an incident session on the Even Realities G2. You open it yourself when an incident is already running ("open Sev"), pick the incident channel in Slack, and from then on the lens shows only the one thing that needs you: the status update that is due, a mention, a reply under your message, or a question from a stakeholder. One tap posts a default built from the incident state. Or you say one sentence, out loud, and Claude puts it in your team's update template. Every post shows where it goes before it goes, and goes out as you. When you resolve, a postmortem draft lands in Google Drive and a review slot on your calendar.

## Sev on your G2

Five steps from the Hub beta to the first card. The same steps, with the setup video once it is out, are on https://headsup-sev.vercel.app; the common questions are on https://headsup-sev.vercel.app/support.

1. **Install it from the Hub beta.** With an invitation, open the Even app, go to Me > Beta tester and install Sev.
2. **Open it on the glasses.** Choose Sev in the glasses menu. The first time, the lens says `Sev · access code needed` and `Enter the access code on the phone page`.
3. **Unlock it on the phone page.** In the Even app, open Sev. Type the access code that came with your invitation under Access code and tap Unlock. The lens then says `Sev · not connected`, with a short code for the next step.
4. **Connect Slack.** Tap Connect Slack, open the link in Safari (the code is filled in), tap Continue to Slack and Allow. Sev asks only for your own user permissions and posts as you only after you confirm on the lens. Connect Google too for the postmortem draft in Drive and the review slot on your calendar.
5. **Follow your incident.** On the lens, tap your `inc-` channel, then `Post notice` or `No notice`. When a colleague writes `@you ETA?`, the card is on the lens within seconds: swipe to a reply, check `-> #channel · as you`, tap `Post`. Or hold the touchpad and say one sentence.

The Sev Slack app lives in our workspace Forgewise: [Try it as a juror](#try-it-as-a-juror) says how to join it, and [SETUP.md](SETUP.md) runs your own server with your own app. Privacy: https://headsup-sev.vercel.app/privacy.

Folder `apps/sev`, package id `ai.forgewise.sev`, made by Forgewise. Heads Up hackathon (Even Realities x TVM Ventures x Daos Hub).

## Tracks

- **Track 1, Messaging & News: Slack** (main track). Sev reads the incident channel you follow through the Slack Events API and posts your updates and replies with your own user token.
- **Track 4, AI Assistants & Work: Claude, Google Drive, Google Calendar.** Claude (via OpenRouter) formats a spoken update and writes the postmortem summary; the draft goes to Drive; the review slot goes to Calendar.

## Judging map

| Criterion | Weight | Where Sev answers it |
| --- | --- | --- |
| Usefulness on G2 | 30% | On call away from the desk, on the call, while sharing your screen ([The moment](#the-moment)). One thing at a time, by fixed rules ([Which card comes first](#which-card-comes-first)). The cadence ring on the calm and quiet pages answers "do I owe an update?" at a glance. |
| Read and write | 25% | Read: Slack Events API to the card (`server/slack/events.ts`, `shared/rules.ts`). Write: your reply or update posted as you with `chat.postMessage` after the confirm (`server/incidents.ts`); at resolve a Google Doc in Drive and an event in Calendar (`server/google/`). Claude via OpenRouter turns one spoken sentence into the team template (`server/claude/format.ts`). |
| Technical execution | 20% | `npm test` in `apps/sev` runs 209 tests (Slack signatures with Slack's own test vector, events in Slack's documented payloads, two taps at once post once, the eval set, every lens page against the display limits). `npm run verify:sim` walks a whole incident in the simulator. The live numbers and how they were taken: [Measured](#measured). |
| UX for display and voice | 15% | One card, the default under it, a 128 px ring that empties over the update cadence, brightness for hierarchy, a 15 s quiet page ([What is on the lens](#what-is-on-the-lens)). Voice: one sentence, `Heard: ...`, then Claude's draft on the confirm card; silence says `Didn't catch that`. |
| Business potential and safety | 10% | Every post confirmed with destination and "as <name>", taps ignored for 700 ms after a confirm card appears, only your own words to Claude unless a Slack workspace admin (checked with Slack) allows channel text, data deleted at resolve, never touches your systems ([Safety and privacy](#safety-and-privacy)). For on-call rotations on plain Slack, next to incident.io or Rootly or without them. |

## What Sev promises, and the test for each

Each row points to the code and to one test you can run in `apps/sev` with the command shown; `test/docs.test.ts` fails when a command finds no test or a file is missing.

| Promise | Where in the code | Test that fails if it breaks | Command |
| --- | --- | --- | --- |
| Nothing posts without a confirm card, and a tap in its first 700 ms on the lens does not count | `src/app/controller.ts` | a tap within 700 ms of a confirm card is ignored | `npx vitest run -t "a tap within 700 ms of a confirm card is ignored"` |
| Every confirm card names the destination and "as <name>" | `src/screens/pages.ts` | every confirm card names the destination | `npx vitest run -t "every confirm card names the destination"` |
| You never post a word you did not see: no "...", Post only on the last part | `src/screens/pages.ts` | every eval draft and the longest drafts keep every word; a draft longer than the card shows in parts | `npx vitest run -t "every eval draft and the longest drafts keep every word"` and `npx vitest run -t "a draft longer than the card shows in parts"` |
| A double tap, or two taps at the same moment, posts once | `server/incidents.ts`, `packages/server/src/once.ts` | two taps at the same moment with one key post once | `npx vitest run -t "two taps at the same moment with one key post once"` |
| Channel text reaches Claude only when a Slack workspace admin or owner allows it, checked with `users.info` | `server/incidents.ts`, `server/claude/postmortem.ts` | the admin switch for channel text needs a Slack workspace admin; includes channel text only with the admin switch on | `npx vitest run -t "the admin switch for channel text needs a Slack workspace admin"` and `npx vitest run -t "includes channel text only with the admin switch on"` |
| A number you did not say never posts: the draft falls back to your words | `server/claude/format.ts` | a number the speaker did not say | `npx vitest run -t "a number the speaker did not say"` |
| Only requests signed by Slack are trusted, checked against Slack's own test vector | `server/slack/verify.ts` | match the documented example | `npx vitest run -t "match the documented example"` |
| A Slack retry stores a message once | `server/slack/events.ts` | store a followed channel message once | `npx vitest run -t "store a followed channel message once"` |
| The incident's data is gone at resolve; Delete my data leaves nothing of the device | `server/incidents.ts`, `server/records.ts` | makes the doc from your own posts only; delete my data revokes the token | `npx vitest run -t "makes the doc from your own posts only"` and `npx vitest run -t "delete my data revokes the token"` |
| Audio is never kept | `server/routes/device.ts` | audio is never kept | `npx vitest run -t "audio is never kept"` |
| Hold to speak: listening after 400 ms, letting go finishes, a short hold does nothing | `src/app/controller.ts`, `packages/core/src/glasses/input.ts` | hold on the calm page; a short hold does nothing | `npx vitest run -t "hold on the calm page"` and `npx vitest run -t "a short hold does nothing"` |
| Every lens page fits the display limits, live and DEMO | `src/screens/pages.ts` | fit the limits with long content | `npx vitest run -t "fit the limits with long content"` |
| Slack events are answered within 3 s on Vercel | `server/slack/events.ts`, `scripts/smoke.ts` | live run pending: `npm run smoke:slack` once the Slack app exists | live run pending |
| The live loop: mention to card, tap to Slack, double tap posts once | `scripts/measure-slack.ts` | live run pending: `npm run measure:slack` once the Slack app exists | live run pending |
| The live check passes against a server that is set up right: a mention becomes a card, a double tap replies once, nothing is written in the filmed channel | `scripts/live-lib.ts` | passes the whole loop in #sev-test; never writes in the filmed channel | `npx vitest run -t "passes the whole loop in #sev-test"` and `npx vitest run -t "never writes in the filmed channel"` |
| Any Google account can connect for the postmortem and review | `server/google/oauth.ts` | live run pending: the External project is live and Google accepts its client (`npm run smoke:google`); a sign-in with a personal Gmail account is still to be tried | live run pending |

## Measured

Only numbers we measured; each row names its method and script.

| What | Method | Runs | p50 | p95 | Cost |
| --- | --- | --- | --- | --- | --- |
| A spoken update formatted by Claude (Opus 5.5 via OpenRouter) | `npm run eval:claude`: 17 spoken updates, graded on status, next update time, words kept and nothing invented; output in `docs/measured/claude-eval.json` | 17 of 17 pass | 1.97 s | 2.51 s | about $0.005 per update (one call measured with OpenRouter's usage accounting: 925 prompt and 48 output tokens) |
| Slack mention to card on the lens | `npm run measure:slack`: 10-20 mentions from a second Slack account, the card polled at the lens's own rhythm | live run pending: needs the live workspace | | | free |
| Post tap to reply in Slack | the same runs | live run pending | | | free |
| A double tap posts once | the same runs send every Post twice with one key; a unit test reproduces two taps at once | unit test passes; live run pending | | | |

The lens waits at most 6 s for Claude, then offers your words as spoken. An earlier eval run scored 16 of 17 on "about twenty minutes": the prompt now says an ETA is not a next-update time.

## The moment

You open Sev when you are paged; it doesn't page you. Even Hub apps run only in the foreground and get no alerts while closed, so PagerDuty, your phone or a colleague tells you first. Then you say "open Sev", tap the incident channel and lock the phone. From then on the lens shows only the one thing that needs you.

**1. Away from your desk, on call.** You are walking back from lunch, at the coffee bar, at the school gate. The page comes in; your laptop is in your bag. Support asks in `#inc-price-feed` "Customers asking, ETA?". On the lens: `Maya (Support) asks:` and her question. You swipe to `On it, back in 10 min.`, check `-> #inc-price-feed · thread Maya · as Joshua` and tap `Post`. Maya has her answer in the thread before you are near a keyboard.

**2. On the call, walking in.** You join the bridge call on your phone with earbuds and walk into the building. The update timer runs out: `Update due · last one 15m ago`. You hold the touchpad and say it once, to the call, then let go: "We found it, a bad config change on the feed, rolling back, next update in fifteen." Your colleagues hear it, and the lens shows Claude's draft in your team's template: `Identified · Bad config change on the feed, rolling back · Next update 15:00`. One tap and it is in Slack too.

**3. At your desk, sharing your screen.** Your hands are in the terminal and your screen is shared on the call, so opening Slack would be a context switch and would put the whole channel on everyone's screen. Another stakeholder asks for an ETA; you glance, tap, and keep typing. When the fix is out, menu > Resolve incident: a postmortem draft in Google Drive, a review slot on your calendar, one message in the channel, and the incident's data is deleted.

Each interruption is a two-second glance and one tap, or one sentence you were going to say on the call anyway.

## Users and rollout

Sev is for incident commanders and on-call engineers whose team runs incidents in plain Slack, with or without incident.io or Rootly next to it. During an incident your screen is shared on the call or your laptop is in your bag, and Slack on a phone shows the whole channel instead of the one thing that needs you.

Rollout in three steps: the Even Hub beta with one Slack app per workspace; a Slack App Directory listing that reads through an invited bot, so Sev sees only the channels it is invited to; then PagerDuty and Opsgenie, once Even Hub can bring an app to the front when a page arrives. Slack's API terms are met as they stand (no training on Slack data, no bulk export, the least data kept, installed by the workspace), the scopes are narrow, every post is confirmed, and resolving deletes the incident's data.

## What is on the lens

| Page | What it shows | Input |
| --- | --- | --- |
| Not connected | `Sev · not connected`, `Open the phone page, code K7M2QX` | tap checks again |
| Pick | `Follow which incident?` and your `inc-` channels, newest first | ring or swipe moves, tap follows |
| Notice | `-> #inc-price-feed · as Joshua` and the one-line notice for the channel | `Post notice / No notice / Cancel` |
| Calm | `#inc-price-feed · Investigating · 23m`, `Next update 14:45 (in 4m)`, `Nothing needs you`, and a 128 px cadence ring: the lit arc empties over the cadence with the minutes left in the middle; when the update is due it turns into a disc with `0`, then a lit `LATE` disc | tap: post an update; menu: more |
| Quiet | after 15 s without input: `INC 23m` in the corner beside a 56 px cadence ring | any input shows everything |
| Card | `Maya (Support) asks:`, `Customers asking, ETA?`, her initials tile, `▶ Still investigating. Next update 14:45.` | swipe: `On it, back in 10 min.`, `Speak a reply`, `Skip`; tap chooses |
| Update due | `Update due · last one 15m ago`, `▶ No change, still investigating. Next 15:00` | swipe: `Speak an update`, each later status (`Identified: Cause identified, working on the fix`, then Mitigated and Monitoring), `Resolved: close the incident`, `Later (5 min)` |
| Confirm | `-> #inc-price-feed · thread Maya · as Joshua`, every word that will be posted (no word dropped and no `...`: a long draft shows as `Part 1/2 · swipe: rest`, and `▶ Post   Cancel` comes only on the last part), and what it is: `Claude draft · check before posting`, `Your words as heard · <why>` or `Tap default · no AI` | before every post, no exceptions; only a tap confirms, and not in the first 700 ms after the card is on the lens |
| Speak | hold on the calm, update or card page: `Listening... let go when done (15 s)`, then `Heard: ...`, then the Claude draft on the confirm card. Or the `Speak` option, then `Listening... tap to stop (15 s)` | letting go (or a tap) or 15 s stops; a hold under 400 ms does nothing; silence says `Didn't catch that` |
| Resolve | `Resolve #inc-price-feed? 48m`, `Postmortem draft -> your Google Drive`, `Review: first free 30 min -> your Calendar`, `-> #inc-price-feed · as Joshua: Resolved` | `Create both / Only resolve / Cancel` |
| Resolved | `Resolved · 48m`, the Doc's title as Drive stored it (`Postmortem draft: #inc-price-feed (Mon 23 Nov)`), `Review Tue 24 Nov 10:30 on your calendar` (the start Calendar stored), `Posted in Slack 15:19:42 · link p...000317` for the Resolved message, `Data deleted · tap = next incident` | tap: the next incident |

After a post the lens shows a short ring, `Posted`, `14:31:07 · as Joshua` and `Slack link p...004211`: the time Slack gave the message, to the second, and the last six digits of its permalink id, both from the `ts` Slack returned. Copy link on that message in Slack ends its `p` number with the same digits. If Slack refuses, the confirm card stays with Slack's words (`Not posted: Slack said ratelimited`) and a tap retries; the same idempotency key means a second tap never posts twice. A stale connection says so (`Server: no answer 20 s · retrying`, `Slack sign-in was revoked, connect Slack again`). The menu (tap, then hold) has: Post update / status, Speak update, Cadence 15 / 30 / 60, Skip this card, React :eyes:, Resolve incident, Switch channel, End without doc.

## Which card comes first

Fixed rules, no AI (`shared/rules.ts`):

1. the update is overdue: now is past your last top-level message in the channel (through Sev or typed in Slack) plus the cadence;
2. a message that @mentions you;
3. a reply in a thread under one of your messages;
4. a question (it has a "?") from someone on your stakeholder list, or from anyone while that list is empty.

A card goes away when you answer in its thread (Sev sees your own message), when you mention the asker in a top-level message after it, or when you tap Skip. Oldest first within each rank; `+2 waiting` says how many more.

The card you are reading stays put. If you swiped or tapped in the last 10 s, or the card arrived less than 10 s ago, a newer card waits, even a higher one such as the update falling due; the dots line says `+1 waiting · update due`. It shows after you post, skip, or leave the lens alone for 10 s.

## Try it in 2 minutes (simulator, no accounts)

```bash
npm install                      # in the repo root
cd apps/sev
npm run dev                      # http://localhost:5196
npx evenhub-simulator "http://localhost:5196/?demo=1" --automation-port 9396 --no-aid
```

A made-up incident runs: Maya asks for an ETA after 3 s, the update falls due after 30 s, Speak plays a scripted sentence. Every page says DEMO. `npm run verify:sim` walks the whole thing and saves screenshots in `demo/verify/`.

## Try it as a juror

With an invitation to our Slack workspace Forgewise, your own Google account and a G2. You need the Sev beta from the Even Hub invite, the Slack invitation and the access code from our submission notes.

**Slack**

1. Accept the invitation to the Forgewise Slack workspace. Create a channel whose name starts with `inc-`, for example `#inc-<your name>`, so your test stays apart from other jurors'.
2. Open Sev on the glasses. On the phone page (the Even app, under the glasses view) type the access code, tap **Unlock**, then **Connect Slack**, open the link in Safari and allow Sev. Sev asks only for user scopes; it posts only what you confirm.
3. On the glasses, tap your `inc-` channel, then `No notice`.
4. From a second account (or another juror) write in that channel: `@you ETA?`. Within about 5 s the card shows on the lens. Tap, tap `Post`: the reply is in the thread, as you.

**Google (after the incident)**

5. On the phone page tap **Connect Google**, open the link in Safari and sign in with any Google account, a personal Gmail address included. Google first shows "Google hasn't verified this app": Sev has not been through Google's review yet. Tap **Advanced**, then **Go to Sev (unsafe)**. Google then lists the three things Sev asks for: create files in Drive (Sev sees only the files it made), see when you are busy (no titles, no people), and create events on your own calendar. Allow all three.
6. On the glasses: menu > Resolve incident > `Create both`. A Google Doc `Postmortem draft: #inc-price-feed` appears in your Drive, a 30-minute `Postmortem review` event in the first free slot of the next three working days (nobody is invited), and one message in your channel with both.
7. Phone page > **Delete my data** removes your tokens and sessions from the Sev server. To revoke access on Google's side as well: https://myaccount.google.com/permissions.

Sev never asks for Gmail, Tasks or full Drive access. Its Google project is its own (not shared with our other apps), so these three permissions are all it can ever ask for.

The Sev Slack app is installed in Forgewise only (no Public Distribution), so jurors use it there. A team that runs its own server makes its own app from the manifest ([SETUP.md](SETUP.md)).

## How it works

```
 Slack workspace                                Even G2  <-BLE->  Even app (iPhone)
   #inc-price-feed                                                 WebView: Sev lens + phone page
      |  Events API (user events,                                      |  every 3-5 s: GET /api/me/now
      |  message.channels / .groups)                                   |  device secret + access code
      v                                                                v
 +----------------------------------- Sev server (Hono, one Vercel function, cdg1) ----------------+
 |  POST /api/slack/events                                                                         |
 |    signature (v0 HMAC-SHA256, raw body, 5 min) -> followed channel? -> one store write -> 200    |
 |  /api/me/*  now (rules pick the card) . post (chat.postMessage as you, idempotent) . draft       |
 |             transcribe . react . status . cadence . resolve . delete my data                    |
 |  /api/slack/connect + callback (OAuth v2, user scopes)  /api/google/connect + callback          |
 +---------+-------------------+---------------------------+----------------------+---------------+
           |                   |                           |                      |
     Slack Web API       OpenRouter                   Google Drive          Supabase kv_sev
     (user token,        speech to text;              (drive.file: the      (tokens sealed with
      sealed at rest)    Claude formats one            postmortem draft)    AES-256-GCM; messages
                         spoken update and the        Google Calendar       of the followed channel,
                         postmortem summary           (freebusy + one       24 h; the session log)
                                                       event, no invites)
```

- `shared/`: the pure rules used by server, lens and DEMO: `rules.ts` (the card), `defaults.ts` (what a tap posts), `template.ts` (the team template), `incident.ts` (status, cadence, timer), `slots.ts` (the review slot).
- `server/slack/`: `verify.ts` (signatures), `events.ts` (the request URL), `oauth.ts`, `api.ts` (Web API with Slack's errors in words, Retry-After).
- `server/claude/`: `format.ts` (prompt, JSON schema, checks), `claude.ts` (Claude via OpenRouter), `postmortem.ts`; `scripts/claude-eval-set.ts` holds 17 spoken updates with a grader.
- `server/incidents.ts`: follow, the card, post, speak, resolve, delete. `server/records.ts`: one store key per item, with expiry.
- `src/`: the lens controller (`src/app/controller.ts`), the pages (`src/screens/pages.ts`), the phone page (`src/phone/page.ts`), DEMO (`src/demo/backend.ts`).
- Setup, keys and deploy: [SETUP.md](SETUP.md). Slack app: [slack-manifest.yml](slack-manifest.yml). `npm run smoke:live` proves the Slack loop once the app exists.
- Even Hub listing: [docs/hub-listing.md](docs/hub-listing.md) (`npm run check:listing`). On real glasses: [docs/hardware-test.md](docs/hardware-test.md).

Why this shape: the Events API answers inside Slack's 3 seconds because the webhook does one store write and nothing else (names are looked up when the glasses ask). A retry writes the same key (team, channel, ts), so it is idempotent. One backfill of 15 messages per session keeps Sev within Slack's Tier 1 limit for distributed apps. No Socket Mode: the server is one serverless function.

## Safety and privacy

The server's own privacy page says the same for anyone, without a sign-in: https://headsup-sev.vercel.app/privacy (Google's consent screen links it).

**Sev never touches your systems.** No rollback, deploy, scaling, runbook or paging action exists in the code. Sev communicates; you fix things at the keyboard.

**Writes**
- Nothing is ever posted automatically. Every post shows the channel, the thread and "as <your name>" first, then waits for a tap on `Post`. Only a tap confirms, never your voice, and a confirm card ignores taps for its first 700 ms, so a tap meant for the page before never posts.
- An idempotency key per confirm card, claimed atomically on the server: a double tap, two taps at once or a retry never posts twice. When the server does not answer, the card does not say "Not posted": it says `No answer · may already be in Slack`, and the retry sends the same key, so the server answers with that post instead of posting again.
- The card shows every word it will post. A draft too long for the card comes in parts, and Post appears only on the last one.
- The :eyes: reaction is the only other write, and only from the menu.
- A one-line notice (on by default, a phone page switch) tells your colleagues that messages that mention you or ask a question show on your glasses, and that every reply is confirmed.

**What goes to Claude, and why**
- By default only your own words: the sentence you spoke (to format it) and your own posted updates and status changes (for the postmortem summary). The current status goes along so Claude keeps it unless your words change it.
- Channel messages from other people never go to Claude, unless a workspace admin switches on "allow incident-channel text in the postmortem draft" on the phone page (off by default, explained there). The server asks Slack (`users.info`) whether you are a workspace admin or owner before the switch may go on, and while it is on, following a channel always posts the notice, which says so first.
- Claude is told never to add a fact, number, name, cause, time or promise you did not say, and never to guess a root cause. Sev checks the answer: a number in the draft that you did not say makes the lens show your words as spoken instead, with `Your words as heard · Claude added a number you did not say`.
- Requests go through OpenRouter with `provider.data_collection: deny` (only providers that neither keep nor train on prompts). Anthropic's commercial terms say it does not train on customer content.

**Slack's API terms** (slack.com/terms-of-service/api): no Slack data is used to train any model; no bulk export (Sev reads one channel you chose, 15 messages back at most); data is kept to the minimum (below); an app used outside your own organisation needs the installing organisation's explicit authorization, which is the workspace install, plus the admin switch above for channel text. The terms do not forbid sending a message to an LLM for inference; they forbid training. Sev sends your own words, not your colleagues', unless your admin chose otherwise.

**What Sev keeps**
- Your Slack user token and Google sign-in, encrypted on the server with AES-256-GCM; never on the glasses or the phone page.
- For the channel you follow only: each message (sender, text up to 500 characters, time, thread) for 24 hours. Events from any other channel are dropped in memory and never stored.
- Your own posts and status changes during the session (the postmortem's source).
- Resolve deletes the session, its log and the channel's messages at once. `Delete my data` on the phone page removes tokens (and revokes them), settings and sessions.
- Audio is never kept: the recording goes to the transcript call and is dropped. Silence never reaches a model (a level gate answers `Didn't catch that`).

**Access**: every device route needs a device admitted with the deployment's access code; the webhook accepts only requests with a valid Slack signature under five minutes old.

**Google**: `drive.file` sees only the files Sev made; `calendar.freebusy` sees when you are busy, not what; `calendar.events.owned` creates the one review event on your own calendar, with nobody invited.

## Honest limits

- **Foreground only, not a pager.** Sev cannot wake up for an incident; you open it after you were paged. Even's own notification mirror may show a Slack mention in the background, read-only.
- **Keep the session open.** Start Sev with the phone unlocked, then lock it. Reports say a session started cold with the phone locked can freeze after about a minute; a session started in the foreground holds. Test a 60-minute session on your hardware before you rely on it; if it freezes, keep the phone screen on during an incident.
- **Latency**: a Slack message reaches the lens in the time of Slack's event plus the next poll (every 3 s with a card open, 5 s otherwise). Spoken updates add a transcript and a Claude call: in our eval of 17 spoken updates Claude drafted each in 1.6 to 2.5 s (median 1.97 s), about half a cent each. The lens waits at most 6 s for Claude and then offers your words as spoken.
- **Slack**: user scopes `channels:history` and `groups:history` let the app receive messages from every channel you are in; Sev stores only the one you follow and drops the rest in memory. Slack needs an `https` URL for sign-in and events, so the Slack part runs on the deployed server, not on `localhost`.
- **Google**: Sev's Google project is External and published, but Google has not reviewed it yet, so the sign-in first shows Google's "hasn't verified this app" screen (Advanced, then Go to Sev). It asks only for `drive.file` and two Calendar scopes, none on Google's restricted list. Slack works without Google.
- **Not built**: the head-nod reaction (the :eyes: reaction is in the menu instead), invitations for the review, several incidents at once, and anything outside Slack, Drive and Calendar (PagerDuty, Opsgenie, incident.io, status pages).
- **Hold to speak** is proven in simulator 0.9.5, where a long press and its release reach the app; on the glasses it is not tried yet (row 8 of [docs/hardware-test.md](docs/hardware-test.md)). A hold within 500 ms of a tap is the system menu gesture (tap, then hold), so Sev leaves that one alone. The `Speak` option stays as the fallback.

## Feature requests

1. **Even Hub: an "urgent open" intent.** A server, with the wearer's permission, brings a Hub app to the foreground. Today an incident app can never be opened by the page itself.
2. **Even Hub: a documented keep-alive for long foreground sessions with the phone locked.** An incident lasts 30 to 90 minutes.
3. **Even Hub: confirming with the R1 ring as its own, reliable event.** A post goes out as you; a ring press that is always a confirm (and never a scroll) would make that one tap unmistakable.
4. **Slack: user tokens limited to chosen channels.** `channels:history` covers every public channel the user is in, even though Sev needs one.
5. **Slack: a `user_mention` event** (like `app_mention`, for the authorizing user), so an app need not receive every channel message to find mentions of you.

## Built with

- Even Hub SDK 0.0.16 and the Even Hub simulator
- TypeScript, Vite, Hono, Vitest
- Slack Web API and Events API (OAuth v2, user token)
- Claude (Opus 5.5) via OpenRouter; speech to text via OpenRouter
- Google Drive API and Google Calendar API
- Supabase (one key-value table) and Vercel (one function, Paris region)
- The shared Heads Up kit in this repo, used by all four of our apps (Sev, Cue, Margin, Tilt): `packages/core` (lens shell, renderer, gestures, frames, mic, the countdown ring) and `packages/server` (access code, pairing, atomic store, once-per-tap writes, OpenRouter client). Google sign-in, Drive and Calendar code adapted from Cue (`apps/work`)
