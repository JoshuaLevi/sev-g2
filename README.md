# Sev

**Incident updates in one tap or one sentence.**

**Track 1, Messaging & News (main track): Slack.** Also entered in Track 4, AI Assistants & Work, for Claude, Google Drive and Google Calendar.

Sev is an incident session for Slack on the Even Realities G2. You open it yourself when an incident is already running ("open Sev") and pick the incident channel. From then on the lens shows only the one thing that needs you: the status update that is due, a mention, a reply under your message, or a question from a stakeholder. One tap posts a default built from the incident's state. Or you say one sentence, out loud, and Claude puts it in your team's update template. Every post shows where it goes before it goes, and goes out as you. After it is posted, the lens names the message by Slack's own reference, so you can find that exact message in Slack. When you resolve, a postmortem draft lands in Google Drive, a review slot on your calendar and one Resolved message in the channel. The look of the phone page and the website: [`docs/style-guide.md`](apps/sev/docs/style-guide.md).

Folder `apps/sev`, package id `ai.forgewise.sev`, made by Forgewise for the Heads Up hackathon (Even Realities x TVM Ventures x Daos Hub). Server: https://headsup-sev.vercel.app, with [/support](https://headsup-sev.vercel.app/support) and [/privacy](https://headsup-sev.vercel.app/privacy).

## Film

[![Sev, the film](docs/media/sev-poster.png)](docs/media/sev-film.mp4)

## What sets it apart

- **It answers "do I owe an update?" at a glance.** The update falls due from your last top-level message in the channel, typed in Slack or posted through Sev, and a ring on the lens empties over your cadence (15, 30 or 60 minutes).
- **One card at a time, by fixed rules, not by AI.** Overdue update first, then mentions, replies under your messages, then stakeholder questions ([Which card comes first](#which-card-comes-first)). During an incident you can predict what the lens will show.
- **It writes as you, and never on its own.** Every post shows the channel, the thread, "as <you>" and every word, then waits for a tap that does not count in its first 700 ms. One key per confirm card means a double tap posts once.
- **Every write can be checked where it landed.** The lens shows the time Slack gave your message, to the second, and the last six digits of its permalink id. After resolve it shows the Doc title Drive stored, the review time Calendar stored and the Resolved message's Slack reference. Only values the services returned, never a made-up one.
- **Claude gets your words, not the channel's.** It formats the sentence you spoke and writes the postmortem summary from your own updates. A number you did not say makes the lens fall back to your words as heard.
- **It closes the incident and forgets it.** Resolve writes the draft, books 30 free minutes on your own calendar with nobody invited, posts once, and deletes the incident's data. Sev never touches your systems.

## The jury path, end to end

What you need: a G2 with the Even app, the Sev beta from our Even Hub invite, a Slack workspace (your own, or our invitation to Forgewise), the access code from our submission notes, a second Slack account (or another juror) to write the mention, and any Google account for the resolve. The Sev Slack app is publicly distributable (not listed in the Slack Marketplace), so *Connect Slack* installs it in your own workspace; a team with its own server makes its own app from the manifest ([SETUP.md](apps/sev/SETUP.md)).

1. **Install and join.** In the Even app go to Me > Beta tester and install Sev. In your workspace (or in Forgewise after accepting the invitation) create a channel whose name starts with `inc-`, for example `#inc-<your name>`, so your test stays apart from other jurors'.
2. **Unlock.** Open Sev on the glasses: the lens says `Sev · access code needed`. In the Even app, open Sev's phone page, type the access code and tap **Unlock**. The lens says `Sev · not connected` with a short code.
3. **Connect Slack and Google.** On the phone page tap **Connect Slack**, open the link in Safari (the code is filled in), **Continue to Slack** and **Allow**: only user permissions, and Sev posts only what you confirm. Then **Connect Google** and sign in. Google first shows "Google hasn't verified this app" because Sev has not been through Google's review yet: tap **Advanced**, then **Go to Sev (unsafe)**, and allow the three things Sev asks for (create files in Drive, of which Sev sees only its own; see when you are busy, without titles or people; create events on your own calendar).
4. **Follow the incident.** On the lens, `Follow which incident?`: tap your `inc-` channel, then `No notice`. The calm page shows the channel, `Nothing needs you` and the cadence ring.
5. **Answer a mention.** From the second account write `@you ETA?` in that channel. Within about 5 s the lens shows `<name> mentions you:` and the message, with a default reply under it. Swipe for another reply, tap, check `-> #inc-<your name> · thread <name> · as <you>`, tap `Post`.
6. **Check it in Slack.** The lens shows `Posted`, `<hh:mm:ss> · as <you>` and `Slack link p...<six digits>`. In Slack the reply is in the thread, posted as you, once. On the reply choose Copy link: the number after `/p` ends in the same six digits.
7. **Speak an update.** Hold the touchpad on the calm page, say "We found it, a bad config change on the feed, rolling back, next update in fifteen" and let go. The lens shows `Heard: ...`, then Claude's draft on the confirm card, for example `Identified · Bad config change on the feed, rolling back · Next update <time>`. Tap `Post`.
8. **Resolve.** Open the menu (tap, then hold) > Resolve incident > `Create both`. The lens shows `Resolved · <duration>`, the Doc's title, `Review <day> <time> on your calendar` and `Posted in Slack <hh:mm:ss> · link p...<six digits>`. Check each where it landed: a Google Doc with that title in your Drive, a 30-minute `Postmortem review` event at that time on your calendar with nobody invited, and one Resolved message in the channel that links the Doc by the same title and whose link ends in those digits.
9. **Delete.** Phone page > **Delete my data** removes your tokens (revoked), settings and sessions from the Sev server. Google's side: https://myaccount.google.com/permissions.

No glasses or accounts? The same flow runs in the simulator with a made-up incident, labelled DEMO on every page, with nothing sent to Slack:

```bash
npm install                      # in the repo root
cd apps/sev
npm run dev                      # http://localhost:5196
npx evenhub-simulator "http://localhost:5196/?demo=1" --automation-port 9396 --no-aid
```

Maya asks for an ETA after 3 s, the update falls due after 30 s, Speak plays a scripted sentence. `npm run verify:sim` walks the whole thing and saves screenshots in `demo/verify/`.

## Measured

What has really been run, and what has not. Each row names its method.

| What | How | Result |
| --- | --- | --- |
| A live session with a teammate, from the lens | the Even Hub simulator against the production server, in a real Slack workspace and the wearer's own Google account; filmed | one session of 56 min: a spoken update became a Claude draft (status Identified) and one tap posted it; the teammate's real mention became a card and one tap posted the reply in his thread (tap default, no AI); a second spoken update (Monitoring); Resolve from the lens made the postmortem Doc in Drive, a review slot in Calendar and one Resolved message. Every post went out once, and each Posted card names the same Slack link digits as Slack's own permalink |
| The live Slack loop: a mention from a second account becomes a card, a double Post tap makes one threaded reply as the wearer | `npm run smoke:live` against the production server, in `#sev-test` (never in the filmed channel) | passed, one run: the mention became a card on the server (a person wrote it, so that step is not timed), and the double tap made one threaded reply as the wearer 1,369 ms after the tap |
| A live resolve | one resolve against the production server with Google connected, sent through the device API (not from the lens) | 10.2 s, one run: a Google Doc in Drive, a review slot in Calendar and one Resolved message in Slack |
| A spoken update formatted by Claude (Opus 5.5 via OpenRouter) | `npm run eval:claude`: 17 spoken updates, graded on status, next update time, words kept and nothing invented; output in `docs/measured/claude-eval.json` | 17 of 17 pass; p50 1.97 s, p95 2.51 s; about $0.005 per update (925 prompt and 48 output tokens, measured with OpenRouter's usage accounting) |
| Tests | `npm test` in `apps/sev` | runs 253 tests, all green: Slack signatures against Slack's own test vector, events in Slack's documented payloads, two taps at once post once, the eval set, every lens page against the display limits |
| The whole lens flow | `npm run verify:sim` in the Even Hub simulator (DEMO) | walks follow, answer, speak and resolve, with screenshots |

**Not run yet**

- **Real G2 hardware.** Everything on the lens so far ran in the Even Hub simulator (0.9.5) only, not on glasses. The sheet for that day is [docs/hardware-test.md](apps/sev/docs/hardware-test.md): 13 checks, among them Even's review checks, the R1 ring, hold to speak and a 60-minute session with the phone locked, all marked not run.
- **The Slack loop at scale.** `npm run measure:slack` (10-20 mentions, p50 and p95) has not run; the numbers above are single runs.
- **Voice in a real room.** The eval used typed sentences of spoken updates; row 13 of the hardware sheet tests 10 spoken in a room.

The lens waits at most 6 s for Claude, then offers your words as spoken. An earlier eval run scored 16 of 17 on "about twenty minutes": the prompt now says an ETA is not a next-update time.

## Tracks and judging

- **Track 1, Messaging & News: Slack (main track).** Sev reads the incident channel you follow through the Slack Events API, picks the one card that needs you, and posts your updates and replies with your own user token, each confirmed on the lens and named by Slack's reference afterwards.
- **Track 4, AI Assistants & Work: Claude, Google Drive, Google Calendar (second track).** Claude (via OpenRouter) formats a spoken update and writes the postmortem summary; the draft goes to Drive; the review slot goes to Calendar.

| Criterion | Weight | Where Sev answers it |
| --- | --- | --- |
| Usefulness on G2 | 30% | On call away from the desk, on the call, while sharing your screen ([The moment](#the-moment)). One thing at a time, by fixed rules ([Which card comes first](#which-card-comes-first)). The cadence ring on the calm and quiet pages answers "do I owe an update?" at a glance. |
| Read and write | 25% | Read: Slack Events API to the card (`server/slack/events.ts`, `shared/rules.ts`). Write: your reply or update posted as you with `chat.postMessage` after the confirm (`server/incidents.ts`), and its Slack reference on the lens (`shared/slack-ref.ts`); at resolve a Google Doc in Drive, an event in Calendar and one Resolved message, each shown on the lens as the service returned it (`server/google/`). Claude via OpenRouter turns one spoken sentence into the team template (`server/claude/format.ts`). |
| Technical execution | 20% | `npm test` in `apps/sev` runs 253 tests; `npm run verify:sim` walks a whole incident in the simulator; a live session with a teammate from the lens (two spoken updates, a thread reply, resolve to Drive and Calendar), plus a scripted Slack loop and resolve on production ([Measured](#measured)). |
| UX for display and voice | 15% | One card, the default under it, a 128 px ring that empties over the update cadence, brightness for hierarchy, a 15 s quiet page ([What is on the lens](#what-is-on-the-lens)). Voice: one sentence, `Heard: ...`, then Claude's draft on the confirm card; silence says `Didn't catch that`. |
| Business potential and safety | 10% | Every post confirmed with destination and "as <name>", taps ignored for 700 ms after a confirm card appears, only your own words to Claude unless a Slack workspace admin (checked with Slack) allows channel text, data deleted at resolve, never touches your systems ([Safety and privacy](#safety-and-privacy)). For on-call rotations on plain Slack, next to incident.io or Rootly or without them ([Users and rollout](#users-and-rollout)). |

## The moment

You open Sev when you are paged; it doesn't page you. Even Hub apps run only in the foreground and get no alerts while closed, so PagerDuty, your phone or a colleague tells you first. Then you say "open Sev", tap the incident channel and lock the phone. From then on the lens shows only the one thing that needs you.

**1. Away from your desk, on call.** You are walking back from lunch, at the coffee bar, at the school gate. The page comes in; your laptop is in your bag. Support asks in `#inc-price-feed` "Customers asking, ETA?". On the lens: `Maya (Support) asks:` and her question. You swipe to `On it, back in 10 min.`, check `-> #inc-price-feed · thread Maya · as Joshua` and tap `Post`. Maya has her answer in the thread before you are near a keyboard.

**2. On the call, walking in.** You join the bridge call on your phone with earbuds and walk into the building. The update timer runs out: `Update due · last one 15m ago`. You hold the touchpad and say it once, to the call, then let go: "We found it, a bad config change on the feed, rolling back, next update in fifteen." Your colleagues hear it, and the lens shows Claude's draft in your team's template: `Identified · Bad config change on the feed, rolling back · Next update 15:00`. One tap and it is in Slack too.

**3. At your desk, sharing your screen.** Your hands are in the terminal and your screen is shared on the call, so opening Slack would be a context switch and would put the whole channel on everyone's screen. Another stakeholder asks for an ETA; you glance, tap, and keep typing. When the fix is out, menu > Resolve incident: a postmortem draft in Google Drive, a review slot on your calendar, one message in the channel, and the incident's data is deleted.

Each interruption is a two-second glance and one tap, or one sentence you were going to say on the call anyway.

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
| Posted | a short ring, `Posted`, `14:31:07 · as Joshua`, `Slack link p...004211`: the time Slack gave the message to the second and the last six digits of its permalink id, both from the `ts` Slack returned (Copy link on the message ends its `p` number with the same digits); about 2.7 s, then back to the session | the menu still works |
| Speak | hold on the calm, update or card page: `Listening... let go when done (15 s)`, then `Heard: ...`, then the Claude draft on the confirm card. Or the `Speak` option, then `Listening... tap to stop (15 s)` | letting go (or a tap) or 15 s stops; a hold under 400 ms does nothing; silence says `Didn't catch that` |
| Resolve | `Resolve #inc-price-feed? 48m`, `Postmortem draft -> your Google Drive`, `Review: first free 30 min -> your Calendar`, `-> #inc-price-feed · as Joshua: Resolved` | `Create both / Only resolve / Cancel` |
| Resolved | `Resolved · 48m`; the Doc's title as Drive stored it, `Postmortem draft: #inc-price-feed (<day>)`; `Review <day> 10:30 on your calendar`, at the start Calendar stored; `Posted in Slack 15:19:42 · link p...000317` for the Resolved message; `Data deleted · tap = next incident`. A part that failed says `Not done: <why>`, and a reference a service did not return is left out, never filled in | tap: the next incident |

If Slack refuses a post, the confirm card stays with Slack's words (`Not posted: Slack said ratelimited`) and a tap retries; the same idempotency key means a second tap never posts twice. A stale connection says so (`Server: no answer 20 s · retrying`, `Slack sign-in was revoked, connect Slack again`). The menu (tap, then hold) has: Post update / status, Speak update, Cadence 15 / 30 / 60, Skip this card, React :eyes:, Resolve incident, Switch channel, End without doc. In DEMO the Posted and Resolved pages say `DEMO · nothing sent to Slack` where the Slack reference would be.

## Which card comes first

Fixed rules, no AI (`shared/rules.ts`):

1. the update is overdue: now is past your last top-level message in the channel (through Sev or typed in Slack) plus the cadence;
2. a message that @mentions you;
3. a reply in a thread under one of your messages;
4. a question (it has a "?") from someone on your stakeholder list, or from anyone while that list is empty.

A card goes away when you answer in its thread (Sev sees your own message), when you mention the asker in a top-level message after it, or when you tap Skip. Oldest first within each rank; `+2 waiting` says how many more.

The card you are reading stays put. If you swiped or tapped in the last 10 s, or the card arrived less than 10 s ago, a newer card waits, even a higher one such as the update falling due; the dots line says `+1 waiting · update due`. It shows after you post, skip, or leave the lens alone for 10 s.

## What Sev promises, and the test for each

Each row points to the code and to one test you can run in `apps/sev` with the command shown; `test/docs.test.ts` fails when a command finds no test or a file is missing.

| Promise | Where in the code | Test that fails if it breaks | Command |
| --- | --- | --- | --- |
| Nothing posts without a confirm card, and a tap in its first 700 ms on the lens does not count | `src/app/controller.ts` | a tap within 700 ms of a confirm card is ignored | `npx vitest run -t "a tap within 700 ms of a confirm card is ignored"` |
| Every confirm card names the destination and "as <name>" | `src/screens/pages.ts` | every confirm card names the destination | `npx vitest run -t "every confirm card names the destination"` |
| You never post a word you did not see: no "...", Post only on the last part | `src/screens/pages.ts` | every eval draft and the longest drafts keep every word; a draft longer than the card shows in parts | `npx vitest run -t "every eval draft and the longest drafts keep every word"` and `npx vitest run -t "a draft longer than the card shows in parts"` |
| A double tap, or two taps at the same moment, posts once | `server/incidents.ts`, `packages/server/src/once.ts` | two taps at the same moment with one key post once | `npx vitest run -t "two taps at the same moment with one key post once"` |
| After a post the lens names the message by Slack's own reference: its time to the second and the last digits of its permalink id, from the ts Slack returned, and none without one | `shared/slack-ref.ts`, `src/screens/pages.ts` | is the message time to the second and the last digits of its permalink id; the Posted page names the post by Slack | `npx vitest run -t "is the message time to the second and the last digits of its permalink id"` and `npx vitest run -t "the Posted page names the post by Slack"` |
| After resolve the lens shows the Doc title Drive stored, the start Calendar stored and the Resolved message's Slack reference; a value a service did not return is never made up | `server/incidents.ts`, `server/google/drive.ts`, `server/google/calendar.ts` | after a post and after resolve the lens shows the references Slack and Google returned; without a stored name or start in Google | `npx vitest run -t "after a post and after resolve the lens shows the references Slack and Google returned"` and `npx vitest run -t "without a stored name or start in Google"` |
| Channel text reaches Claude only when a Slack workspace admin or owner allows it, checked with `users.info` | `server/incidents.ts`, `server/claude/postmortem.ts` | the admin switch for channel text needs a Slack workspace admin; includes channel text only with the admin switch on | `npx vitest run -t "the admin switch for channel text needs a Slack workspace admin"` and `npx vitest run -t "includes channel text only with the admin switch on"` |
| A number you did not say never posts: the draft falls back to your words | `server/claude/format.ts` | a number the speaker did not say | `npx vitest run -t "a number the speaker did not say"` |
| Only requests signed by Slack are trusted, checked against Slack's own test vector | `server/slack/verify.ts` | match the documented example | `npx vitest run -t "match the documented example"` |
| A Slack retry stores a message once | `server/slack/events.ts` | store a followed channel message once | `npx vitest run -t "store a followed channel message once"` |
| The incident's data is gone at resolve; Delete my data leaves nothing of the device | `server/incidents.ts`, `server/records.ts` | makes the doc from your own posts only; delete my data revokes the token | `npx vitest run -t "makes the doc from your own posts only"` and `npx vitest run -t "delete my data revokes the token"` |
| Audio is never kept | `server/routes/device.ts` | audio is never kept | `npx vitest run -t "audio is never kept"` |
| Hold to speak: listening after 400 ms, letting go finishes, a short hold does nothing | `src/app/controller.ts`, `packages/core/src/glasses/input.ts` | hold on the calm page; a short hold does nothing | `npx vitest run -t "hold on the calm page"` and `npx vitest run -t "a short hold does nothing"` |
| Every lens page fits the display limits, live and DEMO | `src/screens/pages.ts` | fit the limits with long content | `npx vitest run -t "fit the limits with long content"` |
| The live check passes against a server that is set up right: a mention becomes a card, a double tap replies once, nothing is written in the filmed channel (it passed once against production, see [Measured](#measured)) | `scripts/live-lib.ts` | passes the whole loop in #sev-test; never writes in the filmed channel | `npx vitest run -t "passes the whole loop in #sev-test"` and `npx vitest run -t "never writes in the filmed channel"` |
| Slack events are answered within 3 s on Vercel, every time | `server/slack/events.ts`, `scripts/smoke.ts` | the one live run passed; many runs: live run pending (`npm run measure:slack`) | live run pending |
| Any Google account can connect for the postmortem and review, a personal Gmail account included | `server/google/oauth.ts` | the External project is published and a live resolve made a Doc and an event; a sign-in with a personal Gmail account is still to be tried: live run pending | live run pending |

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

- `shared/`: the pure rules used by server, lens and DEMO: `rules.ts` (the card), `defaults.ts` (what a tap posts), `template.ts` (the team template), `incident.ts` (status, cadence, timer), `slots.ts` (the review slot), `slack-ref.ts` (Slack's reference to a message for the lens).
- `server/slack/`: `verify.ts` (signatures), `events.ts` (the request URL), `oauth.ts`, `api.ts` (Web API with Slack's errors in words, Retry-After).
- `server/claude/`: `format.ts` (prompt, JSON schema, checks), `claude.ts` (Claude via OpenRouter), `postmortem.ts`; `scripts/claude-eval-set.ts` holds 17 spoken updates with a grader.
- `server/incidents.ts`: follow, the card, post, speak, resolve, delete. `server/records.ts`: one store key per item, with expiry.
- `src/`: the lens controller (`src/app/controller.ts`), the pages (`src/screens/pages.ts`), the phone page (`src/phone/page.ts`), DEMO (`src/demo/backend.ts`).
- Setup, keys and deploy: [SETUP.md](apps/sev/SETUP.md). Slack app: [slack-manifest.yml](apps/sev/slack-manifest.yml). `npm run smoke:live` proves the Slack loop once the app exists.
- Even Hub listing: [docs/hub-listing.md](apps/sev/docs/hub-listing.md) (`npm run check:listing`). On real glasses: [docs/hardware-test.md](apps/sev/docs/hardware-test.md).

Why this shape: the Events API answers inside Slack's 3 seconds because the webhook does one store write and nothing else (names are looked up when the glasses ask). A retry writes the same key (team, channel, ts), so it is idempotent. One backfill of 15 messages per session keeps Sev within Slack's Tier 1 limit for distributed apps. No Socket Mode: the server is one serverless function. The lens's references come from the answers it already gets (`ts` from `chat.postMessage`, `name` from the Drive upload, `start` from the Calendar insert), so proving each write costs no extra call.

## Safety and privacy

The server's own privacy page says the same for anyone, without a sign-in: https://headsup-sev.vercel.app/privacy (Google's consent screen links it).

**Sev never touches your systems.** No rollback, deploy, scaling, runbook or paging action exists in the code. Sev communicates; you fix things at the keyboard.

**Writes**
- Nothing is ever posted automatically. Every post shows the channel, the thread and "as <your name>" first, then waits for a tap on `Post`. Only a tap confirms, never your voice, and a confirm card ignores taps for its first 700 ms, so a tap meant for the page before never posts.
- An idempotency key per confirm card, claimed atomically on the server: a double tap, two taps at once or a retry never posts twice. When the server does not answer, the card does not say "Not posted": it says `No answer · may already be in Slack`, and the retry sends the same key, so the server answers with that post instead of posting again.
- The card shows every word it will post. A draft too long for the card comes in parts, and Post appears only on the last one.
- After a post the lens shows Slack's reference to the message, so you can check the write itself in Slack, not only the words.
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

**Google**: `drive.file` sees only the files Sev made; `calendar.freebusy` sees when you are busy, not what; `calendar.events.owned` creates the one review event on your own calendar, with nobody invited. Sev never asks for Gmail, Tasks or full Drive access, and its Google project is its own, so these three permissions are all it can ever ask for.

## Honest limits

- **Not on real glasses yet.** Every lens page so far ran in the Even Hub simulator only; [docs/hardware-test.md](apps/sev/docs/hardware-test.md) is the sheet for the first day on a G2.
- **Foreground only, not a pager.** Sev cannot wake up for an incident; you open it after you were paged. Even's own notification mirror may show a Slack mention in the background, read-only.
- **Keep the session open.** Start Sev with the phone unlocked, then lock it. Reports say a session started cold with the phone locked can freeze after about a minute; a session started in the foreground holds. Test a 60-minute session on your hardware before you rely on it; if it freezes, keep the phone screen on during an incident.
- **Latency**: a Slack message reaches the lens in the time of Slack's event plus the next poll (every 3 s with a card open, 5 s otherwise). Spoken updates add a transcript and a Claude call: in our eval of 17 spoken updates Claude drafted each in 1.6 to 2.5 s (median 1.97 s), about half a cent each. The lens waits at most 6 s for Claude and then offers your words as spoken.
- **The Slack reference is short on purpose.** The lens shows the message's time to the second and six digits of its permalink id, not the whole link: enough to tell two messages apart in a channel, small enough for one line. The time is in the time zone set on the phone page.
- **Slack**: user scopes `channels:history` and `groups:history` let the app receive messages from every channel you are in; Sev stores only the one you follow and drops the rest in memory. Slack needs an `https` URL for sign-in and events, so the Slack part runs on the deployed server, not on `localhost`.
- **Google**: Sev's Google project is External and published, but Google has not reviewed it yet, so the sign-in first shows Google's "hasn't verified this app" screen (Advanced, then Go to Sev). It asks only for `drive.file` and two Calendar scopes, none on Google's restricted list. Slack works without Google.
- **Not built**: the head-nod reaction (the :eyes: reaction is in the menu instead), invitations for the review, several incidents at once, and anything outside Slack, Drive and Calendar (PagerDuty, Opsgenie, incident.io, status pages).
- **Hold to speak** is proven in simulator 0.9.5, where a long press and its release reach the app; on the glasses it is not tried yet (row 8 of [docs/hardware-test.md](apps/sev/docs/hardware-test.md)). A hold within 500 ms of a tap is the system menu gesture (tap, then hold), so Sev leaves that one alone. The `Speak` option stays as the fallback.

## Users and rollout

Sev is for incident commanders and on-call engineers whose team runs incidents in plain Slack, with or without incident.io or Rootly next to it. During an incident your screen is shared on the call or your laptop is in your bag, and Slack on a phone shows the whole channel instead of the one thing that needs you.

Rollout in three steps: the Even Hub beta with one Slack app per workspace; a Slack App Directory listing that reads through an invited bot, so Sev sees only the channels it is invited to; then PagerDuty and Opsgenie, once Even Hub can bring an app to the front when a page arrives. Slack's API terms are met as they stand (no training on Slack data, no bulk export, the least data kept, installed by the workspace), the scopes are narrow, every post is confirmed, and resolving deletes the incident's data.

## Feature requests

1. **Even Hub: an "urgent open" intent.** A server, with the wearer's permission, brings a Hub app to the foreground. Today an incident app can never be opened by the page itself.
2. **Even Hub: a documented keep-alive for long foreground sessions with the phone locked.** An incident lasts 30 to 90 minutes.
3. **Even Hub: confirming with the R1 ring as its own, reliable event.** A post goes out as you; a ring press that is always a confirm (and never a scroll) would make that one tap unmistakable.
4. **Slack: user tokens limited to chosen channels.** `channels:history` covers every public channel the user is in, even though Sev needs one.
5. **Slack: a `user_mention` event** (like `app_mention`, for the authorizing user), so an app need not receive every channel message to find mentions of you.

## Repository layout

- [`apps/sev`](apps/sev): Sev itself, the G2 app and its server.
- [`packages/core`](packages/core): our shared glasses library. [`packages/server`](packages/server): our shared backend kit.
- From the root: `npm ci`, then `npm test`, `npm run typecheck` and `npm run build`.

## Built with

- Even Realities: the Even Hub SDK (`@evenrealities/even_hub_sdk` 0.0.16), the Even Hub CLI and the Even Hub simulator
- Slack: Web API and Events API, OAuth v2 with a user token
- Anthropic Claude (Opus 5.5) through OpenRouter for spoken updates and the postmortem summary; speech to text through OpenRouter (`google/gemini-3.1-flash-lite`)
- Google Drive API and Google Calendar API
- Supabase (one key-value table) and Vercel (one function, Paris region)
- TypeScript, Vite, Hono and `@hono/node-server`, Vitest, tsx

Sev stands on code that is not new. `packages/core` is our glasses library (shell, renderer, gestures, frames, microphone, the countdown ring), extracted from our earlier Even Hub app Next. `packages/server` is our backend kit (access code, pairing, sealing, the atomic store, once-per-tap writes, the OpenRouter client), shared by our Even Hub apps. The Google sign-in, Drive and Calendar code, the time helpers and the fake HTTP for tests are adapted from our own Google code in another of our apps. What is Sev's own lives in `apps/sev`.
