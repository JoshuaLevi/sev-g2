// GET /: Sev's one-line promise beside the lens's own captures, then one short section per thing
// Sev does (each with one real lens frame), safety and privacy, the way in through the Even Hub
// beta in five steps (with a slot for the setup video and a real capture of the phone page),
// questions, and the developer path. Static: no device, no user data, nothing from the
// environment except the README, support and video links, each shown only as a plain https link.
// Every number is from the code's constants or the README's Measured table (test/style.test.ts
// checks them). Keep the steps in step with the lens (src/app/controller.ts), the phone page
// (src/phone/page.ts) and the README's jury path. docs/style-guide.md describes the parts.
import { APP_NAME, TAGLINE } from '../shared/brand'
import { CADENCES } from '../shared/incident'
import { MESSAGE_TTL_MS } from '../shared/messages'
import { PRIVACY_PATH } from './privacy-page'
import { escapeHtml, HUB_URL, sitePage } from './site/page'
import { FRAMES, framePath, type LensFrame } from './site/frames'
import { LOOP, STILL } from './site/style'
import { FAQ, httpsLink, SUPPORT_PATH } from './support-page'

export interface HomeOptions {
  /** SEV_README_URL */
  readonly readmeUrl?: string | null
  /** SEV_SUPPORT_URL: the public issue tracker; /support links it. */
  readonly supportUrl?: string | null
  /** SEV_SETUP_VIDEO_URL: the setup video, from a fresh install to the first card. */
  readonly videoUrl?: string | null
}

/** The phone page capture in the set-up section (scripts/site-images.mjs crops it from npm run shot:phone). */
export const PHONE_SHOT = { path: '/phone/setup.webp', width: 390, height: 780 } as const

const lensImg = (name: LensFrame['name'], extra = '') => `<img src="${framePath(name)}" width="576" height="288" alt="${escapeHtml(FRAMES[name].alt)}"${extra}>`

/** One real frame on the lens's black, with a caption that says where it comes from. */
const lens = (name: LensFrame['name'], caption: string) => `<figure class="lens">
<div class="glass">${lensImg(name)}</div>
<figcaption>${caption}</figcaption>
</figure>`

/** The hero: five real frames in the order an incident meets them, with a pause control. */
function heroLoop(): string {
  const frames = LOOP.map((step, i) => lensImg(step.frame, i === STILL ? ' class="still"' : '')).join('\n')
  const marks = LOOP.map((step, i) => `<li${i === STILL ? ' class="still"' : ''}><span class="ring" aria-hidden="true"></span>${escapeHtml(step.label)}</li>`).join('')
  return `<figure class="loop">
<input class="hold" id="hold" type="checkbox" aria-label="Pause the lens loop">
<div class="glass"><div class="frames">
${frames}
</div></div>
<div class="loop-bar">
<ol class="marks" aria-label="The frames, in order">${marks}</ol>
<label class="pause" for="hold" aria-hidden="true"><span class="stop">Pause</span><span class="play">Play</span></label>
</div>
<figcaption>Real captures from the Even Hub simulator: ${APP_NAME} in DEMO with a made-up incident, at the lens's own 576 × 288 pixels.</figcaption>
</figure>`
}

/** A section with one claim, a line of intro, a few points, and one real frame beside them. */
function benefit(id: string, title: string, intro: string, points: readonly string[], frame: string, flip = false): string {
  return `<section class="band" id="${id}" aria-labelledby="${id}-title">
<div class="wrap benefit${flip ? ' flip' : ''}">
<div class="copy">
<h2 id="${id}-title">${title}</h2>
<p class="intro">${intro}</p>
<ul class="points">
${points.map((p) => `<li>${p}</li>`).join('\n')}
</ul>
</div>
${frame}
</div>
</section>`
}

const hours = (ms: number) => `${Math.round(ms / 3_600_000)} hours`

/** Safety and privacy, each in a name and plain words. */
const RULES: ReadonlyArray<readonly [string, string]> = [
  ['A tap confirms, never your voice', 'Every post names the channel, the thread and "as" you, shows every word, and waits for a tap on the lens.'],
  ['Your own Slack permissions', `User permissions only. ${APP_NAME} keeps messages of the incident channel you follow, never your direct messages, and posts as you.`],
  ['Your words go to Claude, not the channel', 'Claude gets the sentence you spoke and your own updates. Channel text only when a Slack workspace admin switches it on, checked with Slack.'],
  ['Gone at resolve', `The incident's messages and log are deleted when you resolve or end it, and messages never stay longer than ${hours(MESSAGE_TTL_MS)}.`],
  ['Audio is never stored', 'One spoken sentence, at most 15 seconds, goes to the transcript and is dropped. Silence never reaches a model.'],
  ['Never touches your systems', `No rollback, deploy or paging. ${APP_NAME} reads Slack, and writes only after a tap on the lens.`],
]

/** The questions the home page answers in full; the rest are on /support. */
const HOME_QUESTIONS: readonly string[] = [
  `${APP_NAME} showed nothing when I was paged.`,
  `Can ${APP_NAME} post without me?`,
  'A message in the channel did not become a card.',
  'My incident channel is not in the list.',
  'Google says it has not verified this app.',
  'How do I remove my data?',
]

export function homePage(options: HomeOptions = {}): string {
  const readme = httpsLink(options.readmeUrl)
  const video = httpsLink(options.videoUrl)
  const support = httpsLink(options.supportUrl)
  const videoSlot = video
    ? `<p class="slot"><a href="${escapeHtml(video)}">Watch the setup</a>: a fresh install, the phone page, Slack connected and the first card on the lens, in under two minutes.</p>`
    : '<p class="slot">A short video of these five steps follows at launch.</p>'
  const rules = RULES.map(([name, words]) => `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(words)}</dd></div>`).join('\n')
  const questions = FAQ.filter(([q]) => HOME_QUESTIONS.includes(q))
    .map(([q, a]) => `<div><h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p></div>`)
    .join('\n')
  const cadences = `${CADENCES.slice(0, -1).join(', ')} or ${CADENCES[CADENCES.length - 1]}`

  const head = `<div class="wrap hero">
<div class="hero-copy">
<h1>${APP_NAME}</h1>
<p class="promise">${TAGLINE}.</p>
<p class="lead">An incident session for Slack on the Even G2. Open it when you are paged: the lens shows the one thing that needs you, and your answer goes out as you after a tap.</p>
<div class="actions">
<a class="button primary" href="#setup">Set it up</a>
<a class="go" href="${HUB_URL}">On Even Hub (beta)</a>
</div>
<p class="fine">Private beta: with an invitation, install it in the Even app under Me &gt; Beta tester.</p>
</div>
${heroLoop()}
</div>`

  const main = `${benefit(
    'moment',
    'Only the one thing that needs you',
    `${APP_NAME} follows one Slack incident channel and shows one card at a time, picked by fixed rules, not by AI. Everything else stays in Slack.`,
    [
      '<strong>In this order:</strong> the update that is due, a message that mentions you, a reply under one of your messages, a question from someone on your stakeholder list.',
      '<strong>A reply is ready under it,</strong> built from the incident&#39;s state. Swipe for another one, or say your own.',
      '<strong>The card stays put while you read.</strong> A newer one waits up to 10 seconds.',
    ],
    lens('card', 'Simulator capture, DEMO: Maya from Support asks for an ETA, with the default reply under her question.'),
  )}
${benefit(
    'confirm',
    'Nothing posts until you tap',
    'Before every post the lens shows where it goes and every word of it. Then one tap, and it goes out as you, with your own Slack permissions.',
    [
      '<strong>The destination first:</strong> the channel, the thread and &quot;as&quot; your name.',
      '<strong>Only a tap confirms,</strong> never your voice, and not in the first 0.7 seconds after the card appears. A double tap posts once.',
      '<strong>Check it in Slack.</strong> After the post the lens shows the time Slack gave the message, to the second, and the last six digits of its link, for example <code>14:31:07 · as Joshua</code> and <code>Slack link p...004211</code>.',
    ],
    lens('confirm-reply', 'Simulator capture, DEMO: the confirm card for the reply, with the channel, the thread, &quot;as Sam&quot; and the words.'),
    true,
  )}
${benefit(
    'cadence',
    'Do I owe an update? One glance.',
    `The update falls due from your last top-level message in the channel, typed in Slack or posted through ${APP_NAME}. A ring on the lens empties over your cadence of ${cadences} minutes.`,
    [
      '<strong>When it is due,</strong> the update is the first card: a default from the incident&#39;s state, each later status, or Later (5 min).',
      '<strong>Quiet in between.</strong> After 15 seconds without input only the incident&#39;s age and a small ring stay in the corner.',
    ],
    lens('calm', 'Simulator capture, DEMO: the calm page, with the next update, &quot;Nothing needs you&quot; and the cadence ring.'),
  )}
${benefit(
    'speak',
    'Say it once. Claude does the template.',
    'Hold the touchpad and say one sentence, the way you would say it on the bridge call. Claude puts it in your team&#39;s update template, and the confirm card shows the draft before anything posts.',
    [
      '<strong>Your words, kept:</strong> a number you did not say makes the lens fall back to your words as heard.',
      '<strong>17 of 17</strong> spoken-update sentences passed the eval, with a median of 1.97 s from Claude Opus 5.5 via OpenRouter. They were typed; a real room is still to be tested.',
    ],
    lens('confirm-update', 'Simulator capture, DEMO: a spoken update as a Claude draft in the team template, labelled as made up in DEMO.'),
    true,
  )}
${benefit(
    'resolve',
    'Resolve from the lens',
    `When the fix is out, choose Resolve incident in the lens menu and tap Create both. ${APP_NAME} writes the draft, books the review, posts one message, and forgets the incident.`,
    [
      '<strong>A postmortem draft in Google Drive:</strong> the timeline from your own updates, with a short summary and questions for the review by Claude, never a root cause.',
      '<strong>A 30-minute review slot</strong> on your own calendar, the first free one, with nobody invited.',
      '<strong>One Resolved message</strong> in the channel. The lens then names each one as the service stored it: the Doc&#39;s title, the review time, the Slack reference.',
    ],
    lens('resolve', 'Simulator capture, DEMO: the resolve card, before Create both.'),
  )}

<section class="band" id="safety" aria-labelledby="safety-title">
<div class="wrap">
<h2 id="safety-title">Safe by default</h2>
<p class="intro">${APP_NAME} reads one channel and writes only what you confirm. It is an incident session you open yourself, not a pager: Even Hub apps run in the foreground only.</p>
<dl class="rules">
${rules}
</dl>
<p class="more">What ${APP_NAME} reads, writes and keeps, and for how long: <a href="${PRIVACY_PATH}">Privacy</a>.</p>
</div>
</section>

<section class="band" id="get" aria-labelledby="setup">
<div class="wrap setup">
<div class="head">
<h2 id="setup">${APP_NAME} on your G2</h2>
<p class="intro">${APP_NAME} is in private beta on the Even Hub. Five steps, from the beta to the first card on your lens.</p>
<div class="need">
<h3>What you need</h3>
<p><strong>Even Realities G2</strong> and the Even app on your phone.</p>
<p><strong>The ${APP_NAME} beta</strong> on the Even Hub, and the access code that comes with the invitation.</p>
<p><strong>Slack:</strong> your own account in the workspace of the incident channel.</p>
<p><strong>Google, if you like:</strong> for the postmortem draft and the review slot.</p>
</div>
${videoSlot}
<p class="hub"><a href="${HUB_URL}">${APP_NAME} on Even Hub (beta)</a></p>
</div>
<div class="body">
<ol class="steps">
<li><strong>Install it from the Hub beta.</strong> ${APP_NAME} is in private beta on the Even Hub. With an invitation, open the Even app, go to Me &gt; Beta tester and install ${APP_NAME}.${support ? ` No invitation yet? Ask through the <a href="${SUPPORT_PATH}">support page</a>.` : ''}</li>
<li><strong>Open it on the glasses.</strong> Choose ${APP_NAME} in the glasses menu. The first time, the lens says <code>${APP_NAME} · access code needed</code> and <code>Enter the access code on the phone page</code>.</li>
<li><strong>Unlock it on the phone page.</strong> In the Even app, open ${APP_NAME}: its page on the phone is where you connect and set things up. Type the access code that came with your invitation under Access code and tap Unlock. The lens then says <code>${APP_NAME} · not connected</code>, with a short code for the next step.</li>
<li><strong>Connect Slack.</strong> Tap Connect Slack, open the link in Safari (the code is filled in), tap Continue to Slack and Allow. ${APP_NAME} asks only for your own user permissions: it reads the incident channel you follow, never your direct messages, and posts as you only after you confirm on the lens. Connect Google too if you want the postmortem draft in Drive and a review slot on your calendar.</li>
<li><strong>Follow your incident.</strong> On the lens, tap your incident channel (names starting with <code>inc-</code>), then Post notice or No notice. When a colleague writes <code>@you ETA?</code>, the card is on the lens within seconds. Swipe to a reply, check <code>-&gt; #channel · as you</code>, and tap Post. Or hold the touchpad and say one sentence.</li>
</ol>
<figure class="phone-shot">
<img src="${PHONE_SHOT.path}" width="${PHONE_SHOT.width}" height="${PHONE_SHOT.height}" alt="${APP_NAME}'s phone page after Unlock: 1 Slack, with the sign-in code, Open the Slack sign-in and Copy link, then 2 Google">
<figcaption>The phone page after Unlock and a tap on Connect Slack (steps 3 and 4). A real capture of the page, from a test server.</figcaption>
</figure>
</div>
</div>
</section>

<section class="band" id="questions" aria-labelledby="questions-title">
<div class="wrap">
<h2 id="questions-title">Questions</h2>
<div class="faq">
${questions}
</div>
<p class="more">More answers, and where to ask: <a href="${SUPPORT_PATH}">Support</a>.</p>
</div>
</section>

<section class="band" id="developers" aria-labelledby="developers-title">
<div class="wrap"><div class="dev">
<h2 id="developers-title">For developers</h2>
<p>This is the ${APP_NAME} server: the app runs on the glasses through the Even Hub and talks only to it.</p>
<p><strong>Without any account (DEMO, made-up data).</strong> In the repository root run <code>npm install</code>, then in <code>apps/sev</code> run <code>npm run verify:sim</code>. It starts the dev server and the official Even Hub simulator and walks a whole incident; every page says DEMO and nothing leaves the machine.</p>
<p><strong>With your own server and Slack workspace.</strong> Create the Slack app from <code>slack-manifest-step1.yml</code>, put its keys on the server, switch events on with <code>slack-manifest.yml</code>, then <code>npm run smoke:live</code> proves the whole loop once in a test channel: a mention becomes a card, and a double tap on Post replies once in the thread. Every step, in order, is in <code>apps/sev/SETUP.md</code>.</p>
</div></div>
</section>`

  return sitePage({
    path: '/',
    title: `${APP_NAME}: incident updates on the Even G2`,
    description: `${TAGLINE}. ${APP_NAME} shows the one Slack message that needs you on the Even G2 lens, and posts your answer as you after a tap.`,
    head,
    main,
    readme,
  })
}
