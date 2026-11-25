# Sev: Even Hub listing kit

Everything the Hub portal asks for, ready to paste. `npm run check:listing` checks it: the text lengths, every screenshot and the icon, and that the privacy and support pages answer. Before a deploy, `LISTING_BASE=http://localhost:8796 npm run check:listing` (with `npm run server` running) checks the two pages on the local server.

The listing stays a private beta until the publisher gives a new go to submit it publicly.

## Texts

| Field | Value | Where it comes from |
| --- | --- | --- |
| Package id | `ai.forgewise.sev` | `app.json` (fixed since the first upload) |
| Name | Sev | `app.json` `name` (at most 20 characters, no "Even") |
| Tagline | Incident updates in one tap or one sentence | `app.json` `tagline` (at most 50) |
| Store description | [`hub/description.txt`](hub/description.txt) | at most 1024; `npx evenhub update --description-file docs/hub/description.txt` sets it without the portal |
| Developer | Forgewise | `app.json` `author` |
| Languages | English | `app.json` `supported_languages` |

## Category, tags and environment

| Field | Choice | Why |
| --- | --- | --- |
| Category | Productivity; if the portal has a Work or Business category, that one | An incident session for on-call work. The portal's category list was not read for this kit: pick the closest. |
| Tags | slack, incident, on-call, voice, claude | What it is, where it posts, how you use it |
| Environment | Office; second choice City | The Hub puts the lens shots on its own stock photos. Sev's moments are at the desk with the screen shared, and away from it on call. |

## Screenshots

Six lens captures from the simulator's DEMO walk (`npm run verify:sim`, 576 x 288, the only image the Hub takes). DEMO pages carry a small DEMO label; the shots from the hardware day, taken against production with the real workspace, replace these files under the same names. Run the check again after. In this order:

| # | Screen | File |
| --- | --- | --- |
| 1 | cover: a stakeholder asks for an ETA, with the default reply under it | ![Card: Maya (Support) asks for an ETA](screens/demo-card.png) |
| 2 | The confirm card: the channel, the thread and "as you", every word that will be posted | ![Confirm card for the reply](screens/demo-confirm-reply.png) |
| 3 | The calm page: status, age, the next update and the cadence ring | ![Calm page with the cadence ring](screens/demo-calm.png) |
| 4 | Update due: the default update and the other statuses | ![Update due](screens/demo-update-due.png) |
| 5 | A spoken update as Claude's draft in the team template, before Post | ![Confirm card with Claude's draft](screens/demo-confirm-update.png) |
| 6 | Resolve: the postmortem draft to Drive, the review slot to the calendar, one message in the channel | ![Resolve card](screens/demo-resolve.png) |

Cover choice (for the publisher): the card is the proposal, because it is the moment Sev exists for: one question, one tap. Alternatives: the confirm card (proof that nothing posts unseen) or the calm page (the ring).

## Icon

![Sev icon: a countdown ring with its emptied arc and a centre dot](hub/icon.png)

`hub/icon.png`: 24 x 24, drawn on a 12 x 12 grid of 2 x 2 blocks, every visible pixel opaque `#F4F4F4`, the rest transparent (the rule of `evenhub create --icon`). The cadence ring of the lens: the arc that has emptied since your last update, around a centre dot. `npx evenhub update --icon docs/hub/icon.png` sets it.

## Links

- Privacy: https://headsup-sev.vercel.app/privacy
- Support: https://headsup-sev.vercel.app/support (the page links the GitHub issues of the public repo from `SEV_SUPPORT_URL`; until that is set it says the link follows at launch)
- Store page, once public: https://hub.evenrealities.com/landing?package_id=ai.forgewise.sev

## Permissions (from app.json)

| Permission | What the wearer reads |
| --- | --- |
| network | Talks only to the Sev server, which reaches Slack, Google and OpenRouter (speech and Claude) for you. |
| g2-microphone | Records one spoken update or reply, only after you choose Speak (Listening shows on the lens, up to 15 s). The audio goes to the Sev server for a transcript and is never kept. |

## Privacy and terms wizard

The portal's wizard generates the privacy and terms PDF. The publisher fills in the contact fields: the wizard asks for a telephone number and shows the contact email publicly. The answers below follow the server's [`/privacy`](../server/privacy-page.ts) page; `test/listing.test.ts` keeps the numbers equal to the code.

| Question | Answer |
| --- | --- |
| Personal data collected | A random device id; your Slack and Google sign-ins, encrypted (AES-256-GCM); your phone page settings (channel prefix, stakeholders, template, cadence, time zone); for the one incident channel you follow, each message (sender, text up to 500 characters, time, thread) for at most 24 hours; your own posted updates, replies and status changes during the incident; Slack display names for at most 1 hour; a record of each confirmed post for 24 hours, so a second tap never posts twice. |
| Audio | One spoken update or reply (at most 15 seconds) goes to OpenRouter for a transcript and is never stored. Silence never reaches a model. |
| Shared with | Slack (reads the channel you follow, posts what you confirm, as you), Google Drive and Calendar (one doc and one event, on your own account), OpenRouter (the transcript, and Claude gets your own words; other people's messages only when a Slack workspace admin allows it; data collection denied), Supabase (storage) and Vercel (hosting). Nothing is sold; no analytics, ads or tracking; not used to train any model. |
| Deletion | Resolving or ending an incident deletes its messages and log at once. Delete my data on the phone page removes your sign-ins (and revokes them), settings and sessions. You can also remove access at Google and in Slack's app management. |
| Payments | None. |
| Children | Not directed at children. |
