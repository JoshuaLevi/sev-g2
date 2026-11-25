# Proposals for packages/core, packages/server and the repo root

Found while building Sev. None of these were changed from this app; each has a workaround here.

1. **`scripts/new-app.py` makes a server without the access gate.** `vercel-check.mjs` expects `/api/me/access`, `requireAccess` and `limitNewDevices`, which the skeleton's `server/app.ts` lacks. Sev wired them by hand as Cue does (`server/app.ts`). Proposal: the skeleton writes the same `app.ts` as Cue and Sev.
2. Done: **`scripts/env-from-clipboard.sh all`** now covers `sev` and `tilt` too. Before that, Sev's SETUP copied `OPENROUTER_API_KEY` and `ACCESS_CODE` from `apps/work/.env` with `grep` (never shown).
3. **Root `README.md` and `docs/SETUP.md`** list the other apps only. Proposal: one row for Sev in each table (Tracks 1 + 4; variables in `apps/sev/SETUP.md`; ports 5196, 8796, 9396), added when this branch merges, so parallel branches do not collide on the same table.
4. **A pairing-code sign-in page and Google OAuth in `packages/server`.** Sev copies Cue's `server/google/oauth.ts`, `api.ts`, `drive.ts`, the connect page and `server/fetch.ts` (`ServiceError`, `withTimeout`), and adds token sealing (AES-256-GCM, `server/seal.ts`). With one shared copy (scopes and the sealer as parameters) both apps would keep tokens encrypted at rest.
5. **Lens text helpers in `@headsup/core/screens/text`**: `textWidth`, `alignRight`, `fitBytes`, `lensText`, `choiceRow`, `dots` are now copied in Cue, Margin and Sev (`src/screens/kit.ts`). Same as Cue's notes 8 and 10.
6. **`OpenRouter.chat` reports a refused request as the string `OpenRouter error 400`.** Sev retries a structured-output request with plain JSON when that exact message comes back (`server/claude/claude.ts`). A `status` field on the failed `ChatResult` would make that check exact.
7. **The Hub listing check and the page check are copies of Margin's.** `scripts/listing-lib.ts`, `scripts/check-listing.mjs` and `scripts/page-shots.mjs` are the same as in `apps/risk` with Sev's names and ports. Proposal: one copy in `packages/core/scripts/` (the app name, ports and links as parameters), used by every app that ships to the Hub.
