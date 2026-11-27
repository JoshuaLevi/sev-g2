// Sev's "Hi-vis" style, in one place: the tokens (colour, type, space, radius) and the components
// both surfaces share (buttons, fields, switches, the DEMO badge, callouts). The phone page gets
// this CSS through vite.config.ts (inlined into index.html), the server's pages through
// server/site/page.ts. docs/style-guide.md explains each value; test/style.test.ts checks every
// colour pair the guide promises against WCAG AA.
//
// The faces are Barlow and Barlow Condensed (SIL Open Font License), latin subset, served from
// /fonts on both surfaces: public/fonts for the phone page, server/site/assets.gen.ts for the
// server.

/** Every colour Sev uses. Hi-vis yellow-green marks what needs you; alarm red marks a problem; nothing else has a hue. */
export const COLOR = {
  /** The ground: a cool light grey, like a whiteboard in the incident room. */
  ground: '#EEF0EE',
  /** Fields and the panels you type into. */
  sheet: '#FFFFFF',
  /** Text, outlines, the focus ring. Never pure black: pure black is the lens. */
  ink: '#121614',
  /** The ink button in the hi-vis field, on hover. */
  inkSoft: '#2A302D',
  /** Secondary text. */
  ink2: '#474F4A',
  /** Hairlines between rows; decoration only. */
  rule: '#D2D7D4',
  /** Borders of controls (fields, secondary buttons, the off switch): 3:1 or more on ground and sheet. */
  line: '#78817C',
  /** Hi-vis yellow-green: the field at the top of every page, the primary action, the number of a step. A fill, never text. */
  vis: '#D4F23C',
  /** The primary action when pressed. */
  visDeep: '#C5E52A',
  /** Behind a note that needs you (the DEMO notice, the admin switch). */
  visWash: '#F3FBD0',
  /** A problem: a refusal, an error, the armed delete. Text and thin marks only. */
  alarm: '#B3261E',
  /** Behind an error message. */
  alarmWash: '#FBE9E7',
  /** The retroreflective stripe under the field; decoration only. */
  stripe: '#C3C8C5',
  /** The lens: real frames are green on pure black. */
  lens: '#000000',
  /** A hairline round the lens, so its corners read on any ground. */
  lensEdge: '#2E3431',
} as const

/** The four files, self-hosted, by served path. */
export const FONT_FILES = {
  regular: '/fonts/barlow-latin-400-normal.woff2',
  semibold: '/fonts/barlow-latin-600-normal.woff2',
  condensed: '/fonts/barlow-condensed-latin-600-normal.woff2',
  condensedBold: '/fonts/barlow-condensed-latin-700-normal.woff2',
} as const

// Fallbacks measured against Arial (web-designer's fallback.mjs), so text does not jump when the faces arrive.
const FONTS = `@font-face{font-family:"Barlow";src:url(${FONT_FILES.regular}) format("woff2");font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:"Barlow";src:url(${FONT_FILES.semibold}) format("woff2");font-weight:600;font-style:normal;font-display:swap}
@font-face{font-family:"Barlow Condensed";src:url(${FONT_FILES.condensed}) format("woff2");font-weight:600;font-style:normal;font-display:swap}
@font-face{font-family:"Barlow Condensed";src:url(${FONT_FILES.condensedBold}) format("woff2");font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:"Sev Sans Fallback";src:local("Arial"),local("Liberation Sans"),local("Arimo"),local("Helvetica");size-adjust:92.75%;ascent-override:107.81%;descent-override:21.56%;line-gap-override:0%}
@font-face{font-family:"Sev Condensed Fallback";src:local("Arial Narrow"),local("Arial"),local("Liberation Sans"),local("Helvetica");size-adjust:78.14%;ascent-override:127.98%;descent-override:25.6%;line-gap-override:0%}`

const TOKENS = `:root{color-scheme:light;
--ground:${COLOR.ground};--sheet:${COLOR.sheet};--ink:${COLOR.ink};--ink-soft:${COLOR.inkSoft};--ink-2:${COLOR.ink2};--rule:${COLOR.rule};--line:${COLOR.line};
--vis:${COLOR.vis};--vis-deep:${COLOR.visDeep};--vis-wash:${COLOR.visWash};--alarm:${COLOR.alarm};--alarm-wash:${COLOR.alarmWash};--stripe:${COLOR.stripe};--lens:${COLOR.lens};--lens-edge:${COLOR.lensEdge};
--sans:"Barlow","Sev Sans Fallback",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
--cond:"Barlow Condensed","Sev Condensed Fallback","Arial Narrow",system-ui,sans-serif;
--mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
--t-xs:13px;--t-s:15px;--t-m:17px;--t-l:20px;--t-xl:26px;--t-2xl:34px;--t-3xl:clamp(38px,2.4vw + 26px,60px);--t-4xl:clamp(112px,13vw + 40px,232px);
--s-1:4px;--s-2:8px;--s-3:12px;--s-4:16px;--s-5:24px;--s-6:32px;--s-7:48px;--s-8:64px;--s-9:96px;
--r-tag:3px;--r-control:6px;--r-lens:12px;
--tap:48px;--focus:3px solid var(--ink);
--ease:cubic-bezier(.2,.7,.2,1)}`

const BASE = `*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--ink);font:400 var(--t-m)/1.5 var(--sans);font-kerning:normal;-webkit-font-smoothing:antialiased;overflow-wrap:break-word}
h1,h2,h3{margin:0;font-family:var(--cond);font-weight:700;color:var(--ink);line-height:1.05;letter-spacing:0}
p{margin:0}
strong{font-weight:600}
a{color:inherit;text-decoration-line:underline;text-decoration-color:var(--ink-2);text-decoration-thickness:1px;text-underline-offset:3px}
a:hover{text-decoration-color:currentColor;text-decoration-thickness:2px}
:focus-visible{outline:var(--focus);outline-offset:2px}
code{font:.9em/1.4 var(--mono);overflow-wrap:anywhere}
.num,time{font-variant-numeric:tabular-nums}
.muted{color:var(--ink-2)}
.warn{color:var(--alarm);font-weight:600}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
button,.button{appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);min-height:var(--tap);padding:10px 18px;border:2px solid var(--line);border-radius:var(--r-control);background:var(--sheet);color:var(--ink);font:600 19px/1.1 var(--cond);letter-spacing:.01em;text-align:center;text-decoration:none;cursor:pointer;touch-action:manipulation;transition:border-color .15s var(--ease),background-color .15s var(--ease)}
button:hover,.button:hover{border-color:var(--ink)}
button:active,.button:active{background:var(--ground)}
button.primary,.button.primary{background:var(--vis);border-color:var(--ink);color:var(--ink)}
button.primary:active,.button.primary:active{background:var(--vis-deep)}
button.armed{border-color:var(--alarm);color:var(--alarm)}
button:disabled{opacity:.5;cursor:not-allowed}
.badge{display:inline-flex;align-items:center;min-height:26px;padding:2px 8px;border:2px solid var(--ink);border-radius:var(--r-tag);background:var(--sheet);color:var(--ink);font:700 var(--t-s)/1 var(--cond);letter-spacing:.06em;white-space:nowrap}
label.switch{display:flex;align-items:flex-start;gap:12px;min-height:44px;padding:8px 0;font-weight:600;cursor:pointer}
label.switch input{appearance:none;-webkit-appearance:none;flex:none;width:50px;height:30px;margin:0;border:2px solid var(--line);border-radius:var(--r-control);background:radial-gradient(circle at center,var(--line) 0 8px,transparent 8.5px) no-repeat 2px 50%/22px 22px,var(--sheet);cursor:inherit;transition:background-position .18s var(--ease),background-color .18s var(--ease),border-color .18s var(--ease)}
label.switch input:checked{border-color:var(--ink);background:radial-gradient(circle at center,var(--vis) 0 8px,transparent 8.5px) no-repeat 24px 50%/22px 22px,var(--ink)}
label.switch input:focus-visible{outline:var(--focus);outline-offset:2px}
label.switch span{padding-top:3px}
label.switch.off{opacity:.45;cursor:not-allowed}
input.text,textarea.text,select.text{display:block;width:100%;min-height:var(--tap);margin-top:var(--s-2);padding:11px 14px;border:2px solid var(--line);border-radius:var(--r-control);background-color:var(--sheet);color:var(--ink);font:400 var(--t-m)/1.3 var(--sans)}
textarea.text{font:15px/1.45 var(--mono)}
input.text::placeholder,textarea.text::placeholder{color:var(--ink-2)}
select.text{appearance:none;-webkit-appearance:none;padding-right:42px;background-image:linear-gradient(45deg,transparent 50%,var(--ink) 50%),linear-gradient(135deg,var(--ink) 50%,transparent 50%);background-position:calc(100% - 22px) 52%,calc(100% - 16px) 52%;background-size:6px 6px;background-repeat:no-repeat}
input.text:hover,textarea.text:hover,select.text:hover{border-color:var(--ink)}
.callout{padding:var(--s-3) var(--s-4);border-left:4px solid var(--ink);background:var(--vis-wash)}
.alert,p[role="alert"]{padding:var(--s-3) var(--s-4);border-left:4px solid var(--alarm);background:var(--alarm-wash);color:var(--ink)}
@media (forced-colors:active){label.switch input{appearance:auto;-webkit-appearance:auto;background:none}.badge,button.primary,.button.primary{border-color:CanvasText}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`

/** Fonts, tokens and the shared components, for a <style> element. */
export const SHARED_CSS = `${FONTS}\n${TOKENS}\n${BASE}`

/** The files a page should preload: the body face and the heading face. */
export const PRELOAD_FONTS: readonly string[] = [FONT_FILES.regular, FONT_FILES.condensedBold]
