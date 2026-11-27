# Sev on real G2 glasses: hardware test

Thirteen checks on a real G2 with an R1 ring, the Sev beta installed from the Even Hub and the deployed server. Five of them (3, 4, 5, 6 and 7) are what Even's reviewers try on every app, from the Hub's Beta Testing and App Submission pages. Three (8, 9 and 11) answer what the README's Honest limits still call untried on glasses: hold to speak, the ring as the confirm, and a long session with the phone locked.

Fill in **Result** with `pass` or `fail` for each row, and a few words in **Notes** for anything surprising. The sheet is done when every row says pass: `grep -cE '\| pass \|' docs/hardware-test.md` prints 13. A fail gets an issue and a fix before the row is run again.

## Before you start

- G2 and R1 paired with the phone; the Even app signed in with the account that has the Sev beta invitation.
- The deployed server is ready: `curl -s https://headsup-sev.vercel.app/api/health` shows `"slack":"ready","events":"ready","google":"ready"`, and `npm run smoke:live` passed (docs/joshua-tonight.md).
- The second account at hand on a laptop or another phone, in `#sev-test`.
- Test posts go to `#sev-test`, never to `#inc-price-feed`: on the phone page set the channel prefix to `sev-` for this sheet, and back to `inc-` after.
- Nobody else's voice in the room for rows 1-12; row 13 wants a normal room on purpose.

## Checks

| # | Check | How | Pass when | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | Install from the beta | Even app: Me > Beta tester > Sev > Install. Then open the glasses menu. | Sev is in the glasses menu and opens to a Sev page within 10 s. | not run | |
| 2 | First run, fresh | A phone that never had Sev, or Delete my data first. Open Sev; on the phone page type the access code > Unlock > Connect Slack > open the link in Safari > Continue to Slack > Allow. | The lens first says `Sev · access code needed`; after Unlock `Sev · not connected` and `Open the phone page, code` with the code; after Allow it shows `Follow which incident?` with `#sev-test` within 10 s, without reopening Sev. | not run | |
| 3 | Five minutes locked (review) | Follow `#sev-test` (No notice), lock the phone, wait 5 full minutes. In minute 4 the second account writes `@you ETA?`. Unlock. | Sev is still open on the same session, and the card for the mention is on the lens within 10 s of unlocking (or already was). | not run | |
| 4 | Double tap: exit dialog (review) | On the calm page, double tap a temple. Choose Cancel; double tap again and choose Exit. | The system's exit dialog appears; Cancel returns to the same page; Exit closes Sev. | not run | |
| 5 | Microphone refused (review) | Refuse the microphone when the Even app asks the first time (or switch it off for Sev), then hold the touchpad on the calm page. | The lens says `The microphone did not open` and `Use the tap defaults, or try again`; a tap on the calm page still posts the default after its confirm card. | not run | |
| 6 | Two minutes idle (review) | Leave the glasses untouched on the calm page for 2 minutes, then tap once. | The quiet page (`INC` and the small ring in the corner) comes after 15 s; the tap brings the full page back within 2 s. | not run | |
| 7 | Conversate after exit (review) | Exit Sev through the exit dialog. Start Conversate and speak a sentence; then start Navigate. | Both start and work without restarting the glasses or the Even app; Conversate transcribes the sentence (Sev let go of the microphone). | not run | |
| 8 | Hold to speak | On the calm page, hold the touchpad and say "We found it, a bad config change on the feed, rolling back, next update in fifteen", then let go. Then tap once and hold within half a second. | The hold shows `Listening... let go when done (15 s)`, letting go shows `Heard: ...` and then Claude's draft on the confirm card. Tap-then-hold opens the system menu and Sev starts no recording. Write down what the lens showed. | not run | |
| 9 | Post with the R1 ring | On a confirm card, scroll the ring to Cancel and back, then press the ring on `Post`. | Scrolling moves the choice without posting; the press posts once (one reply in Slack), and the lens shows `Posted`. | not run | |
| 10 | Text pacing | Watch the calm page for a minute (the ring and the minutes), then post once. | No flicker or half-drawn page; text changes at most about once a second; the `Posted` page is readable at once. | not run | |
| 11 | A long session, phone locked | Start Sev with the phone unlocked, follow `#sev-test`, lock the phone. The second account writes a mention every 10 minutes for 60 minutes. | Every mention reaches the lens as a card within 10 s while the phone stays locked. If the lens freezes, write down after how long: the README then says to keep the phone screen on. | not run | |
| 12 | The Slack loop on the glasses | The second account writes `@you ETA?` in `#sev-test`; start a stopwatch. On the card swipe to `On it, back in 10 min.`, tap, check `-> #sev-test · thread <name> · as <you>`, tap `Post`, then tap again at once. | The card is on the lens within 5 s; the reply is in the thread, as you, exactly once; the card is gone. The `Posted` page shows `Slack link p...` and six digits: Copy link on the reply in Slack has the same digits at the end of its `p` number. Then menu > Resolve incident > `Create both`: a Google Doc in Drive with the title the lens shows, the review event at the time the lens shows, one message in `#sev-test` whose link ends in the digits after `Posted in Slack`. | not run | |
| 13 | Voice in a real room | 10 spoken updates in a normal room: 5 by the wearer, 5 by a second person wearing the glasses. Write each sentence down first; mostly status changes with a next-update time. Cancel every card. | No draft adds a number, name or cause that was not said; at least 9 of 10 drafts keep the sentence's meaning; silence gives `Didn't catch that`. | not run | |

## After

- Put the channel prefix back to `inc-` on the phone page.
- Copy the Notes that matter into the README's Honest limits (rows 8, 9 and 11) and the Measured table (rows 12 and 13).
- `npm run measure:slack` against production gives the numbers for row 12 at scale.
