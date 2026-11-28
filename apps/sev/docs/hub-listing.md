# Sev: Even Hub listing kit

Everything the Hub portal asks for, ready to paste or upload. `npm run check:listing` checks the kit: every text against its limit, the seven shots, the icon, and the privacy and support pages on the production host. It must pass before you submit. `LISTING_BASE=http://localhost:8796 npm run check:listing` (with `npm run server` running) checks the two pages on a local server before a deploy.

## Submit checklist

**Status: waiting for the seven lens shots.** Every other field below has its final value or file. The shots come from a live incident session against production (the slots under [Screenshots](#screenshots) say what each must show). Before the portal:

1. **The shots.** Run one live incident session in the simulator against production, in the test incident channel (the lens shows its name). Save each frame with the simulator's own screenshot (`GET /api/screenshot/glasses` on the automation port: 576 x 288 RGBA, never flattened onto black) as `<run folder>/lens/<frame>.png`, with the frame names in [`scripts/hub-shots.ts`](../scripts/hub-shots.ts). `npm run shots:hub -- --session <run folder>` then copies each frame into its slot in `docs/hub/shots/`, refuses one that is not 576 x 288 or was flattened onto black, says which slots are filled and runs `npm run check:listing`. Look at each copied frame, then remove "to capture" from its row.
2. **Support link.** Set `SEV_SUPPORT_URL` (the public issue tracker, once the repo is public) and `PRIVACY_CONTACT` (the contact email you give the wizard) on production and redeploy. Until then `npm run check:listing` fails on the support page, which still says the link follows at launch.
3. **A way in for Even's reviewer.** Sev lets a device in only with the server's access code, and Connect Slack works only in a workspace that may install the Sev Slack app (Public Distribution is off, so only the developer's own workspace). Decide how the reviewer gets in: the access code plus an invitation to that workspace, or Public Distribution (SETUP.md). The code never goes into a public text.
4. **The build.** The 0.1.2 build (Slack's and Google's references on the Posted and Resolved pages) is on the beta channel. It stays current while nothing the lens is built from (`app.json`, `src/`, `shared/`, `packages/core`) changed after the commit that set it. Otherwise raise `version` in `app.json` (a version uploads once), pack as for the betas (`VITE_API_URL=https://headsup-sev.vercel.app npm run pack`, localhost left out of the packed whitelist) and run `npx evenhub upload sev.ehpk -m "$(cat docs/hub/release-notes.txt)"`.

`npm run check:listing` passes once steps 1 and 2 are done; steps 3 and 4 it cannot see.

In the portal, in the order it asks (the store listing as the portal showed it):

| # | Portal field | Value or file |
| --- | --- | --- |
| 1 | Name, tagline, icon (set when the app was made: check them) | `app.json` `name` and `tagline`; `docs/hub/icon.png`. While the app is unpublished, `npx evenhub update` sets them from the terminal |
| 2 | Cover and screenshots | the seven files in `docs/hub/shots/`, selected in name order; `01-card.png` becomes the cover |
| 3 | Environment | Office (second choice City) |
| 4 | Category | Productivity |
| 5 | Description | `docs/hub/description.txt`, pasted as it is |
| 6 | Tags | slack, incident, on-call, voice, claude |
| 7 | Privacy and terms: contact | Developer name Forgewise; contact email, telephone and address are the publisher's own (the email is shown on the app page) |
| 8 | Privacy and terms: permissions | network and g2-microphone, with the texts under [Permissions](#permissions-from-appjson) |
| 9 | Privacy and terms: data collection | the rows under [Privacy and terms wizard](#privacy-and-terms-wizard), except Shared with |
| 10 | Privacy and terms: third-party services | the Shared with row under [Privacy and terms wizard](#privacy-and-terms-wizard) |
| 11 | Privacy and support links, if asked | under [Links](#links) |
| 12 | Select build | the version uploaded in step 4 (its release notes: `docs/hub/release-notes.txt`) |
| 13 | Submit for review | |

## Texts

| Field | Value | Where it comes from |
| --- | --- | --- |
| Package id | `ai.forgewise.sev` | `app.json` (fixed since the first upload) |
| Name | Sev | `app.json` `name` (at most 20 characters, no "Even") |
| Tagline | Incident updates in one tap or one sentence | `app.json` `tagline` (at most 50) |
| Store description | [`hub/description.txt`](hub/description.txt) | at most 1024, the limit `evenhub pack` sets for app.json's description (the portal would take more) |
| Release notes | [`hub/release-notes.txt`](hub/release-notes.txt) | the upload changelog, at most 500: what the app does, as Even asks of a first version |
| Developer | Forgewise | `app.json` `author` |
| Languages | English | `app.json` `supported_languages` |

## Category, tags and environment

| Field | Choice | Why |
| --- | --- | --- |
| Category | Productivity | An incident session for on-call work. The portal's list: AI, Lifestyle, Productivity, Health, Entertainment, Education, Music, Travel, Utilities. |
| Tags | slack, incident, on-call, voice, claude | What it is, where it posts, how you use it (the portal takes up to 5) |
| Environment | Office; second choice City | The Hub lays the lens shots over its own stock photo. Sev's moments are at the desk with the screen shared, and away from it on call. |

## Screenshots

Seven slots, in upload order, each a real lens frame from the official simulator running Sev against the production server with the real Slack workspace and Google account. No DEMO frame (the made-up walk in `screens/` never goes into the listing), no year, and a name only for someone who gave written consent, and then only their first name; anyone else who writes to the wearer shows a role or a made-up display name. The wearer's own name may show where the lens says "as" (it is the wearer's post).

| # | Screen | File | What must fill it |
| --- | --- | --- | --- |
| 1 | cover: a message that needs you, with the default reply under it | ![Card: someone asks for an ETA, the default reply under it](hub/shots/01-card.png) | to capture: a real mention in the followed channel ("what's the ETA on the fix?"), the card with its first reply, before the tap |
| 2 | The confirm card: the channel, the thread and "as you", every word that will be posted | ![Confirm: the channel, the thread, as you, the reply, Post](hub/shots/02-confirm-reply.png) | to capture: the reply's confirm card, Post selected |
| 3 | Posted, with Slack's own time and link digits | ![Posted: the time and as you, Slack link digits](hub/shots/03-posted.png) | to capture: the Posted page right after Post, showing "Slack link p..." |
| 4 | The calm page: status, age, the next update and the cadence ring | ![Calm: Nothing needs you, the next update, the cadence ring](hub/shots/04-calm.png) | to capture: the calm page with the ring partly emptied |
| 5 | A spoken update as Claude's draft in the team template, before Post | ![Confirm: Claude's draft of the spoken update, every word, Post](hub/shots/05-confirm-update.png) | to capture: hold, one spoken sentence, release: the confirm card labelled Claude draft |
| 6 | Resolve: the postmortem draft to Drive, the review slot to the calendar, one message in the channel | ![Resolve: postmortem draft to your Google Drive, review to your Calendar, Create both](hub/shots/06-resolve.png) | to capture: Menu, Resolve incident, with Google connected |
| 7 | Resolved: the Doc's title as Drive stored it, the review slot Calendar stored, the Resolved post's Slack time and link | ![Resolved: the Doc, the review slot, posted in Slack](hub/shots/07-resolved.png) | to capture: the page after Create both, with nothing under "Not done" |

Cover choice: the card, because it is the moment Sev exists for: one question, one tap. Other real frames that may swap in from the same session: Update due, Listening, the quiet corner.

## Icon

![Sev icon: a countdown ring with its emptied arc and a centre dot](hub/icon.png)

`hub/icon.png`: 24 x 24, drawn on a 12 x 12 grid of 2 x 2 blocks, every visible pixel opaque `#F4F4F4`, the rest transparent (the rule of `evenhub create --icon`). The cadence ring of the lens: the arc that has emptied since your last update, around a centre dot. `npx evenhub update --icon docs/hub/icon.png` sets it.

## Links

- Privacy: https://headsup-sev.vercel.app/privacy
- Support: https://headsup-sev.vercel.app/support (links the GitHub issues of the public repo from `SEV_SUPPORT_URL`; until that is set it says the link follows at launch)
- Store page, once public: https://hub.evenrealities.com/landing?package_id=ai.forgewise.sev

## Permissions (from app.json)

| Permission | What the wearer reads |
| --- | --- |
| network | Talks only to the Sev server, which reaches Slack, Google and OpenRouter (speech and Claude) for you. |
| g2-microphone | Records one spoken update or reply, only after you choose Speak (Listening shows on the lens, up to 15 s). The audio goes to the Sev server for a transcript and is never kept. |

## Privacy and terms wizard

The portal's wizard generates the privacy and terms PDF. The publisher fills in the contact fields: the wizard asks for a telephone number and shows the contact email publicly. The answers below follow the server's [`/privacy`](../server/privacy-page.ts) page; `test/listing.test.ts` keeps the numbers equal to the code. The IP hash comes from the shared rate limits ([`access.ts`](../../../packages/server/src/access.ts)).

| Question | Answer |
| --- | --- |
| Personal data collected | A random device id; your Slack and Google sign-ins, encrypted (AES-256-GCM); your phone page settings (channel prefix, stakeholders, template, cadence, time zone); for the one incident channel you follow, each message (sender, text up to 500 characters, time, thread) for at most 24 hours; your own posted updates, replies and status changes during the incident; Slack display names for at most 1 hour; a record of each confirmed post for 24 hours, so a second tap never posts twice. For rate limits, a short hash of the IP address (never the address itself). |
| Audio | One spoken update or reply (at most 15 seconds) goes to OpenRouter for a transcript and is never stored. Silence never reaches a model. |
| Shared with | Slack (reads the channel you follow, posts what you confirm, as you), Google Drive and Calendar (one doc and one event, on your own account), OpenRouter (the transcript, and Claude gets your own words; other people's messages only when a Slack workspace admin allows it; data collection denied), Supabase (storage) and Vercel (hosting). Nothing is sold; no analytics, ads or tracking; not used to train any model. |
| Deletion | Resolving or ending an incident deletes its messages and log at once. Delete my data on the phone page removes your sign-ins (and revokes them), settings and sessions. You can also remove access at Google and in Slack's app management. |
| Payments | None. |
| Children | Not directed at children. |
