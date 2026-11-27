# Sev style guide: Hi-vis

Sev's phone page and website look like the kit of an incident: the hi-vis yellow-green of a responder's vest, a reflective stripe under it, signage type in a condensed face, and one black object, the lens, where the green light of the G2 shows what Sev does. Everything Sev says about itself is shown with real lens frames; the rest stays plain so the lens can carry it.

Two colours have a job and nothing else has a hue. **Hi-vis marks what needs you**: the field at the top of every page, the one primary action, the number of a step. **Alarm red marks a problem**: a refusal, an error, the armed delete.

| Phone page, DEMO | Website, 1440 px | Website, 390 px | Sign-in page, 390 px |
| --- | --- | --- | --- |
| ![The phone page in DEMO: Sev and the DEMO badge in the hi-vis field, the reflective stripe, then 1 Slack connected as Sam, 2 Google connected, 3 Incident channels with the inc- prefix](style/phone-demo-390.webp) | ![The website's first screen at 1440 px: Sev, the promise, the lead, Set it up and On Even Hub (beta), and the lens loop with its five steps and the pause control](style/site-home-1440.webp) | ![The same first screen at 390 px, stacked, with the lens in the first screen](style/site-home-390.webp) | ![Connect Slack to Sev: the code field with the code filled in, Continue to Slack, and what Slack asks for](style/site-connect-390.webp) |

## Where it lives

| What | File |
| --- | --- |
| Tokens and shared components (one source for both surfaces) | [`shared/style.ts`](../shared/style.ts) |
| Phone page layout; put into `index.html` at `<!-- sev:style -->`, before any script, by the Vite plugin in [`vite.config.ts`](../vite.config.ts) | [`src/phone/style.ts`](../src/phone/style.ts) |
| Website frame (head, navigation, footer, `sendPage` with the page policy) | [`server/site/page.ts`](../server/site/page.ts) |
| Website layout: the hero and its lens loop, the bands, the documents, the sign-in panel | [`server/site/style.ts`](../server/site/style.ts) |
| The pages: `/`, `/support`, `/privacy`, the Slack and Google sign-in pages | [`server/home-page.ts`](../server/home-page.ts), [`server/support-page.ts`](../server/support-page.ts), [`server/privacy-page.ts`](../server/privacy-page.ts), [`server/connect-page.ts`](../server/connect-page.ts) |
| The real lens frames the website shows, with their alt text (the words on each frame) | [`server/site/frames.ts`](../server/site/frames.ts), from [`docs/screens`](screens) |
| Fonts: Barlow 400 and 600, Barlow Condensed 600 and 700; latin subset, SIL Open Font License | [`public/fonts/`](../public/fonts) |
| Favicon, touch icon, social card and its source, the phone page capture | [`site/`](../site) |
| Every file the website serves besides HTML, embedded for the Vercel function (generated) | `npm run site:assets` writes `server/site/assets.gen.ts` from [`server/site/sources.ts`](../server/site/sources.ts); served by [`server/site/assets.ts`](../server/site/assets.ts) |
| Checks: every colour pair below, the style in `index.html`, the embedded files in step with the repository, the page policy through the Node adapter Vercel runs, the pause control, the numbers on the home page | [`test/style.test.ts`](../test/style.test.ts) |
| Screenshots | `npm run shot:pages` (website at 390 and 1440 px), `npm run shot:phone` (phone page at 390 px; `SHOT_WIDTH=320` and `SHOT_WIDTHS=320` check the narrowest phone), into `demo/verify/` |
| Raster images | `npm run site:images` (social card, touch icon, and the phone page capture cropped from `npm run shot:phone`), then `npm run site:assets` |

## Colour

Light only (`color-scheme: light`): one look means one set of states to check, and the lens frames are already dark. Ratios are WCAG 2 contrast ratios on the exact hex values.

| Token | Hex | Role | Contrast |
| --- | --- | --- | --- |
| `--ground` | `#EEF0EE` | The ground: a cool light grey, like the whiteboard in the incident room | |
| `--sheet` | `#FFFFFF` | Fields, panels you read or type in, the footer | |
| `--ink` | `#121614` | Text, outlines, the focus ring. Never pure black: pure black is the lens | 15.9:1 on ground, 18.3:1 on sheet, 14.4:1 on hi-vis |
| `--ink-soft` | `#2A302D` | The ink button in the hi-vis field, on hover | hi-vis on it 10.6:1 |
| `--ink-2` | `#474F4A` | Secondary text, captions, the lead in the field | 7.4:1 on ground, 8.5:1 on sheet, 6.7:1 on hi-vis |
| `--rule` | `#D2D7D4` | Hairlines between rows; decoration only | |
| `--line` | `#78817C` | Borders of fields and secondary buttons, the off switch | 3.5:1 on ground, 4.0:1 on sheet |
| `--vis` | `#D4F23C` | Hi-vis, as a fill: the field at the top, the primary button, step numbers, the knob of a switch that is on | ink on it 14.4:1; on ground only 1.1:1, so never text |
| `--vis-deep` | `#C5E52A` | The primary button, pressed | ink on it 12.7:1 |
| `--vis-wash` | `#F3FBD0` | Behind a note that needs you (a callout, Slack connected) | ink on it 17.0:1 |
| `--alarm` | `#B3261E` | A problem, as text and thin marks: a warning, the armed delete | 5.7:1 on ground, 6.5:1 on sheet |
| `--alarm-wash` | `#FBE9E7` | Behind an error message, with a 4 px alarm edge | ink on it 15.6:1, the edge 5.6:1 |
| `--stripe` | `#C3C8C5` | The reflective stripe under the field, between two ink lines; decoration only | the ink lines 10.8:1 |
| `--lens` | `#000000` | The lens behind real frames; nowhere else | |
| `--lens-edge` | `#2E3431` | A hairline round the lens | |

- Hi-vis is a **fill, never text**. In the field the text is ink; the primary action in the field is the reverse, hi-vis on ink.
- Links are ink with a 1 px `--ink-2` underline that thickens to 2 px on hover; the current page in the navigation has a 3 px underline. Hi-vis is never a link colour.
- No other hue: no purple, no blue links, no green for "done" (the lens is the only green). A third state (off, not set up) is told by shape and words, in `--line` and `--ink-2`.
- Every pair in this table is a test in `test/style.test.ts`; a new pair goes there first.

## Type

| Face | Use | Why |
| --- | --- | --- |
| Barlow Condensed 700, 600 | 700 for the name, headings, step numbers and the DEMO badge; 600 for buttons, navigation and the loop's labels | Drawn after road and safety signage: tall, narrow, readable at a glance and from a distance, like the words on a vest or a sign |
| Barlow 400, 600 | Body, help, captions, field text | The same family's text face: plain and open at small sizes, with the same rounded-square shapes |
| `ui-monospace` | Only for codes a person types or reads back (the pairing code, the access code field, the template) and the lens texts quoted in the steps | Tells I from l and 0 from O |

The fallbacks `Sev Sans Fallback` and `Sev Condensed Fallback` are Arial and Arial Narrow with size and line metrics matched to Barlow, so text does not jump when the faces arrive (`font-display: swap`).

| Token | Size | Use |
| --- | --- | --- |
| `--t-xs` | 13 px | The floor for anything to read |
| `--t-s` | 15 px | Captions, help under a control, the fine print |
| `--t-m` | 17 px | Body and UI; every field (iOS zooms below 16 px) |
| `--t-l` | 20 px | Website lead paragraphs, rule names |
| `--t-xl` | 26 px | Step titles, questions, phone section headings |
| `--t-2xl` | 34 px | Document section headings, the side boxes |
| `--t-3xl` | 38-60 px, fluid | Website section headings |
| `--t-4xl` | 112-232 px, fluid | The name on the home page |
| phone `h1` | 60 px | The name in the phone page's field |

- Condensed only for headings, labels and buttons, never for a paragraph. Body line height 1.5; headings 0.78-1.1.
- No italics: emphasis is weight 600 in `--ink`.
- Times and counts use tabular figures (`font-variant-numeric: tabular-nums`).
- Reading width 31-42 em; captions stop at 44 em.

## Space, radius, elevation

- Spacing steps: 4, 8, 12, 16, 24, 32, 48, 64, 96 px (`--s-1` to `--s-9`).
- Radius family, by role: tags 3 px, controls 6 px, the lens 12 px, and 20 px for the phone page capture, like a phone's screen. Square-ish on purpose: kit, not cushions.
- No drop shadows and no colour gradients (CSS gradients only draw small marks: the select arrow, the rings, the pause icon). Things are grouped by space, 1 px hairlines and 2 px ink rules; the 2 px ink border is reserved for what you act on or must read (the need box, the side boxes, the sign-in form, the phone capture).
- The field and the stripe are the one decoration: every page opens with the hi-vis field and closes it with the stripe (2 px ink, 14 px stripe grey, 2 px ink).

## Components

**Buttons.** Primary: hi-vis fill, 2 px ink border, ink text in Barlow Condensed, 6 px radius, 48 px tall; one per section or card (*Unlock*, *Open the Slack sign-in*, *Save prefix*, *Continue to Slack*, *Open a support request*). In the hi-vis field the primary is the reverse: ink fill, hi-vis text (*Set it up*). Secondary: sheet with a `--line` border (*Disconnect Slack*, *Copy link*, *Reset*, *Choose people*). Armed: the second tap of *Delete my data*, alarm border and alarm text. Hover darkens the border to ink; press flattens. Never a pill.

**Numbered sections and steps.** A 36-44 px square tile in hi-vis with a 2 px ink border and the number in Barlow Condensed 700. On the phone page the title keeps its exact text (`3 · Incident channels`): the number goes into the tile and ` · ` stays for screen readers. On the website the five set-up steps use the same tile.

**The field** (`.field`, `header.top` on the phone). Hi-vis from edge to edge behind the header and the page's title or hero, closed by the reflective stripe. Ink text, `--ink-2` for the lead.

**Switches** (`label.switch`). A real checkbox with `role="switch"`, drawn as a 50 x 30 track with a square-ish 6 px radius: sheet with a `--line` knob when off, ink with a hi-vis knob when on; the knob slides 180 ms. The label text sits right of it in weight 600, its help under it; the whole label is the target (44 px or more). Disabled at 45 % opacity. In Windows High Contrast it falls back to the system checkbox.

**Fields.** Sheet fill, `--line` border (ink on hover), 6 px radius, 48 px tall, 17 px text. Selects draw their arrow in CSS. The sign-in code field is larger: 64 px, monospace, spaced capitals, ink border.

**Callout and alert.** A callout is the hi-vis wash with a 4 px ink edge on the left (a note that needs you); an alert is the alarm wash with a 4 px alarm edge (an error, a refusal). The phone page's saved message is the same shape on sheet.

**DEMO badge.** Barlow Condensed 700 in a 3 px tag with a 2 px ink border; in the phone page's field it is the reverse, hi-vis on ink. Every DEMO page and every DEMO frame keeps it.

**Lens frame** (`figure.lens > .glass > img`). A real 576 x 288 frame from `docs/screens` on black, 4.5-5 % padding, the lens radius, a 1 px edge. Shown near its native size so the lens text reads 1:1 from 960 px, at most the column width below. Always a caption that says it is a simulator capture in DEMO and what it shows; the alt text is the words on the frame (`server/site/frames.ts`, the one place to update when `docs/screens` changes).

**Lens loop** (the home page's hero). The five frames in the order an incident meets them: *Calm*, *Asked*, *Confirm*, *Due*, *Spoken*. Hard cuts like the lens itself (no cross-fade), 4-6 s each. Under the lens each step has a small ring that empties over its time on the lens, like the cadence ring on the glasses; the current label is ink, the rest `--ink-2`. A *Pause* control (a real checkbox, keyboard and screen reader reachable) and hover hold it. CSS only, no script.

**Benefit section** (`.benefit`, home). One claim as a heading, one line of intro, two or three points on hairline rows under a 2 px ink rule (a bold lead-in, then plain words), and one real lens frame beside them; every other section puts the frame on the left (`.flip`). One idea per section: what needs you, the confirm, the cadence, the spoken update, the resolve.

**Safety rules** (`dl.rules`). Six short rules in three columns from 960 px (two from 560 px, one below), each under a 2 px ink rule: a name in Barlow Condensed and plain words.

**Questions** (`.faq`, `.qa`). Two columns of short answers from 960 px, one below; a hairline above each. No accordions: every answer is readable and findable with search. The home page shows six; `/support` shows all, with a side list to jump to each.

**Documents** (`/support`, `/privacy`). The title in the field, then a side column (a boxed summary or the way to ask for help, and *On this page*) that stays in view from 960 px, and the text with section headings under 2 px ink rules.

**Sign-in panel** (`.panel`). The code form in a boxed sheet, the primary button full width, then what the service asks for and a link to privacy. The result page says what happened in a callout (connected) or an alert (not connected, with *Try again*).

## Motion

- The home page's one moving piece is the lens loop (above). Everything else is a 150-180 ms colour or position change on hover, press or a switch.
- With reduced motion every animation and transition stops: the loop stands still on the *Asked* frame (a stakeholder asks, the moment Sev is for) with its label marked, and the pause control is hidden because nothing moves.
- Nothing is hidden until it animates: every page is complete without motion and without script.

## Accessibility

- WCAG AA contrast for every pair above (tested). Focus: a 3 px ink outline 2 px outside the element, on everything that takes focus, also in the hi-vis field.
- Tap targets: buttons 48 px (44 px in the people list); switches, navigation, footer and side-list links 44 px.
- `lang="en"`, a skip link on the website, one `h1` per page, headings in order, `aria-current` in the navigation, `role="switch"` on switches, `role="alert"` on errors and `role="status"` on the phone page's saved message.
- A pause control for the only looping animation; `prefers-reduced-motion` stops all of it; `forced-colors` keeps switches, rings and the pause icon visible.
- No sideways scroll at 320 px (long words and URLs wrap); `npm run shot:pages` and `npm run shot:phone` fail on it.
- Pinch zoom is allowed on the phone page.

## Phone page and website

| | Phone page (Even app WebView) | Website |
| --- | --- | --- |
| Width | 360-430 px, one column of at most 528 px | 320 px up to 1240 px content, 5/7 splits from 960 px |
| Structure | The field with the name and the DEMO badge, then a section per setup step, numbered in a tile (`1 · Slack` stays the text, so the README and the home page can name it) | Home: the promise and the lens loop, one section per thing Sev does, safety, the way in through the Even Hub beta (five steps and a real capture of the phone page), questions, the developer path. Documents (`/support`, `/privacy`) and the sign-in pages in the same frame |
| Fonts | From the app package (`public/fonts`), no network | From the server itself (`/fonts`, the same files) |
| Style arrives | In `index.html`, before the script | Inline in each page; `sendPage` sends the policy that allows only this server's fonts and images and no script, before the page is made |
| Imagery | None: the glasses are on your face | Real lens frames only, captioned as simulator captures in DEMO, and one real capture of the phone page; the favicon is the Hub icon's cadence ring |
| The way in | Already installed | The hero's primary action leads to the set-up section; *On Even Hub (beta)* links Sev's Hub page (`HUB_URL` in `server/site/page.ts`) as a secondary link. Drop "(beta)" only when the listing is public |

## Do and don't

- Do show the lens with real frames from `docs/screens`, captioned as simulator captures. Don't mock up a lens screen, a Slack screen, a store badge, a rating or a user count. A drawn example has to say it is an example.
- Do keep every DEMO label. Don't present DEMO data as real.
- Do say "Even Hub (beta)" until the listing is public. Don't promise a public install.
- Do quote numbers from the code's constants and the README's *Measured* table, with how they were measured; `test/style.test.ts` checks the ones on the home page. Don't round them up or drop "typed" or "in the simulator".
- Do put Slack first: it is the main track. Google and Claude come after the incident is answered.
- Do use hi-vis once per section for what needs you. Don't use it for decoration, text or links, and don't put a hi-vis button on the hi-vis field.
- Don't use italics, pills, letter-spaced labels over sections, gradients, glows, shadows, emoji or stock photos. Don't use faces of people. No dates or years on any page.
- Don't drift into a dark developer-tool look (no dark ground, no terminal type outside a code a person types) or a paper-and-serif look (no serif, no cream).

## Adding a page

1. Build its field content (`head`) and `main` with the classes above and call `sitePage({ path, title, description, head, main })` from `server/site/page.ts`; escape everything dynamic with `escapeHtml`.
2. Answer with `sendPage(c, html, status)`, so the page policy and `nosniff` go out with it. Never add the policy in a middleware after `next()`: the Node adapter Vercel runs drops it.
3. A new image or font goes in the repository first, then into `server/site/sources.ts`, then `npm run site:assets`.
4. `npm run shot:pages`, look at both widths, and run `npm test`.
