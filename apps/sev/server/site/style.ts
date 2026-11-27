// The website's layout, on top of the shared tokens and components (shared/style.ts): the hi-vis
// field with the header, the reflective stripe under it, the hero and its lens loop, the bands,
// the documents (/support, /privacy), the sign-in panel and the footer. docs/style-guide.md
// explains each part.
import { SHARED_CSS } from '../../shared/style'
import type { LensFrame } from './frames'

/** The hero's lens loop: each real frame, its label, and how long it stays on the lens (s). */
export const LOOP: ReadonlyArray<{ readonly frame: LensFrame['name']; readonly label: string; readonly seconds: number }> = [
  { frame: 'calm', label: 'Calm', seconds: 4 },
  { frame: 'card', label: 'Asked', seconds: 6 },
  { frame: 'confirm-reply', label: 'Confirm', seconds: 5 },
  { frame: 'update-due', label: 'Due', seconds: 5 },
  { frame: 'confirm-update', label: 'Spoken', seconds: 6 },
]

/** The frame the loop rests on without motion: a stakeholder asks, the moment Sev is for. */
export const STILL = 1

const TOTAL = LOOP.reduce((s, step) => s + step.seconds, 0)
const pct = (seconds: number) => `${((seconds / TOTAL) * 100).toFixed(3)}%`

/** Per step: the frame is on the lens, its label is dark and its ring empties, for exactly its time. */
function loopKeyframes(): string {
  let at = 0
  return LOOP.map((step, i) => {
    const from = pct(at)
    const just = pct(at + 0.001)
    at += step.seconds
    const to = pct(at)
    const show = i === 0 ? `@keyframes f${i}{0%{opacity:1}${to}{opacity:0}}` : `@keyframes f${i}{0%{opacity:0}${from}{opacity:1}${to}{opacity:0}}`
    const mark = i === 0 ? `@keyframes m${i}{0%{color:var(--ink)}${to}{color:var(--ink-2)}}` : `@keyframes m${i}{0%{color:var(--ink-2)}${from}{color:var(--ink)}${to}{color:var(--ink-2)}}`
    const ring = i === 0 ? `@keyframes r${i}{0%{--p:100}${to}{--p:0}100%{--p:0}}` : `@keyframes r${i}{0%{--p:0}${from}{--p:0}${just}{--p:100}${to}{--p:0}100%{--p:0}}`
    return `${show}\n${mark}\n${ring}`
  }).join('\n')
}

const LOOP_CSS = `@property --p{syntax:"<number>";inherits:false;initial-value:0}
.loop{position:relative;margin:0;min-width:0}
.glass{padding:4.5% 5%;border-radius:var(--r-lens);background:var(--lens);box-shadow:inset 0 0 0 1px var(--lens-edge)}
.frames{position:relative;aspect-ratio:2/1}
.frames img{position:absolute;inset:0;display:block;width:100%;height:100%;opacity:0}
.frames img.still{opacity:1}
.hold{position:absolute;left:0;bottom:0;width:1px;height:1px;margin:0;opacity:0;pointer-events:none}
.loop-bar{display:flex;align-items:center;gap:var(--s-4);margin-top:var(--s-3)}
.marks{flex:1;display:grid;grid-template-columns:repeat(${LOOP.length},minmax(0,1fr));gap:var(--s-2);margin:0;padding:0;list-style:none;font:600 var(--t-m)/1.1 var(--cond);color:var(--ink-2)}
.marks li{display:flex;align-items:center;gap:8px;min-width:0}
.marks li.still{color:var(--ink)}
.ring{--p:0;flex:none;width:18px;height:18px;border:2px solid var(--ink);border-radius:50%;background:conic-gradient(var(--ink) calc(var(--p) * 1%),transparent 0)}
.marks li.still .ring{--p:100}
.pause{flex:none;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 4px;font:600 var(--t-m)/1 var(--cond);cursor:pointer;user-select:none;-webkit-user-select:none}
.pause::before{content:"";flex:none;width:28px;height:28px;border:2px solid var(--ink);border-radius:var(--r-tag);background:linear-gradient(90deg,transparent 8px,var(--ink) 8px 11px,transparent 11px 13px,var(--ink) 13px 16px,transparent 16px) no-repeat center/24px 12px}
.pause .play{display:none}
.hold:checked~.loop-bar .pause .stop{display:none}
.hold:checked~.loop-bar .pause .play{display:inline}
.hold:checked~.loop-bar .pause::before{border-color:transparent;background:var(--ink);clip-path:polygon(22% 14%,86% 50%,22% 86%)}
.hold:focus-visible~.loop-bar .pause{outline:var(--focus);outline-offset:2px}
.loop figcaption{margin-top:var(--s-2);max-width:44em;font-size:var(--t-s);color:var(--ink-2)}
@media (prefers-reduced-motion:no-preference){
.frames img,.marks li,.ring{animation-duration:${TOTAL}s;animation-iteration-count:infinite;animation-timing-function:step-end}
.ring{animation-timing-function:linear}
${LOOP.map((_, i) => `.frames img:nth-child(${i + 1}){animation-name:f${i}}.marks li:nth-child(${i + 1}){animation-name:m${i}}.marks li:nth-child(${i + 1}) .ring{animation-name:r${i}}`).join('\n')}
.hold:checked~.glass img,.hold:checked~.loop-bar li,.hold:checked~.loop-bar .ring,.loop:hover .frames img,.loop:hover .marks li,.loop:hover .ring{animation-play-state:paused}
}
@media (prefers-reduced-motion:reduce){.pause{display:none}}
@media (forced-colors:active){.ring{border-color:CanvasText;forced-color-adjust:none;background:conic-gradient(Highlight calc(var(--p) * 1%),Canvas 0)}.pause::before{border-color:CanvasText;forced-color-adjust:none}}
${loopKeyframes()}`

const FRAME = `.skip{position:absolute;left:12px;top:-80px;z-index:2;padding:12px 16px;border:2px solid var(--ink);background:var(--sheet);color:var(--ink);font-weight:600;text-decoration:none}
.skip:focus{top:12px}
.wrap{max-width:1240px;margin:0 auto;padding-left:clamp(16px,4vw,48px);padding-right:clamp(16px,4vw,48px)}
.field{background:var(--vis)}
.stripe{height:14px;background:var(--stripe);border-top:2px solid var(--ink);border-bottom:2px solid var(--ink)}
.site-head .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 24px;padding-top:10px;padding-bottom:10px}
.brand{display:inline-flex;align-items:center;gap:10px;min-height:44px;font:700 30px/1 var(--cond);text-decoration:none}
.brand svg{flex:none}
.site-head ul{display:flex;flex-wrap:wrap;gap:0 24px;margin:0;padding:0;list-style:none}
.site-head nav a{display:inline-flex;align-items:center;min-height:44px;font:600 19px/1 var(--cond);text-decoration-color:transparent}
.site-head nav a:hover{text-decoration-color:var(--ink)}
.site-head nav a[aria-current]{text-decoration-color:var(--ink);text-decoration-thickness:3px}
body{display:flex;flex-direction:column;min-height:100vh}
main{display:block;flex:1 0 auto}
:not(pre)>code{padding:1px 5px;border:1px solid var(--rule);border-radius:var(--r-tag);background:var(--sheet);font-size:.86em;color:var(--ink)}
.field :not(pre)>code{border-color:var(--ink-2)}
.site-foot{flex:none;margin-top:clamp(64px,8vw,120px);border-top:2px solid var(--ink);background:var(--sheet)}
.foot{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:var(--s-5) clamp(32px,5vw,80px);padding-top:var(--s-6);padding-bottom:var(--s-7)}
.foot p{margin-top:var(--s-2);max-width:34em;font-size:var(--t-s);color:var(--ink-2)}
.foot p.brand{margin-top:0;font-size:30px;color:var(--ink)}
.foot ul{display:flex;flex-wrap:wrap;align-content:flex-start;gap:0 24px;margin:0;padding:0;list-style:none}
.foot ul a{display:inline-flex;align-items:center;min-height:44px;font:600 19px/1 var(--cond)}
.foot .small{grid-column:1/-1;margin-top:0}`

const HOME = `.hero{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,5vw,80px);align-items:center;padding-top:clamp(8px,3vw,40px);padding-bottom:clamp(36px,5vw,64px)}
.hero h1{font-size:var(--t-4xl);line-height:.78;letter-spacing:-.012em;margin-left:-.04em}
.promise{margin-top:clamp(16px,2vw,28px);max-width:11em;font:700 clamp(32px,1.9vw + 22px,50px)/1.02 var(--cond);text-wrap:balance}
.lead{margin-top:var(--s-4);max-width:31em;font-size:var(--t-l);line-height:1.45;color:var(--ink-2)}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-3) var(--s-5);margin-top:var(--s-5)}
.field .button.primary{background:var(--ink);border-color:var(--ink);color:var(--vis);font-size:21px;padding:12px 26px;min-height:52px}
.field .button.primary:hover{background:var(--ink-soft)}
.field .button.primary:active{background:var(--ink)}
.go{display:inline-flex;align-items:center;min-height:44px;font:600 19px/1.2 var(--cond)}
.fine{margin-top:var(--s-3);max-width:31em;font-size:var(--t-s);color:var(--ink-2)}
${LOOP_CSS}
.band{padding-top:clamp(64px,8vw,120px)}
.band h2{max-width:16em;font-size:var(--t-3xl);line-height:1;text-wrap:balance}
.intro{margin-top:var(--s-4);max-width:34em;font-size:var(--t-l);line-height:1.45;color:var(--ink-2)}
.benefit{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,5vw,80px);align-items:center}
.benefit.flip>.copy{order:2}
.points{margin:var(--s-5) 0 0;padding:0;list-style:none}
.points li{padding:var(--s-3) 0;border-top:1px solid var(--rule);color:var(--ink-2)}
.points li:first-child{border-top:2px solid var(--ink)}
.points strong{color:var(--ink)}
.points code{white-space:nowrap}
.lens{margin:0;min-width:0}
.lens .glass img{display:block;width:100%;height:auto;aspect-ratio:2/1}
.lens figcaption{margin-top:var(--s-3);max-width:44em;font-size:var(--t-s);color:var(--ink-2)}
.rules{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 clamp(24px,3vw,48px);margin:var(--s-6) 0 0}
.rules>div{padding:var(--s-4) 0 var(--s-5);border-top:2px solid var(--ink)}
.rules dt{font:700 var(--t-l)/1.15 var(--cond)}
.rules dd{margin:var(--s-2) 0 0;color:var(--ink-2)}
.more{margin-top:var(--s-4);font:600 19px/1.3 var(--cond)}
.setup{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,5vw,80px);align-items:start}
.setup .head{position:sticky;top:24px}
.setup h2{scroll-margin-top:24px}
.need{margin-top:var(--s-5);padding:var(--s-4) var(--s-4) var(--s-2);border:2px solid var(--ink);border-radius:var(--r-control);background:var(--sheet)}
.need h3{font-size:var(--t-l)}
.need p{padding:var(--s-2) 0;border-top:1px solid var(--rule);font-size:var(--t-s);color:var(--ink-2)}
.need h3+p{margin-top:var(--s-2);border-top:0}
.need strong{color:var(--ink)}
.slot{margin-top:var(--s-4);font-size:var(--t-s);color:var(--ink-2)}
.slot a,.hub a{font-weight:600;color:var(--ink)}
.hub{margin-top:var(--s-3);font:600 19px/1.3 var(--cond)}
ol.steps{margin:0;padding:0;list-style:none;counter-reset:step}
ol.steps>li{counter-increment:step;position:relative;padding:var(--s-5) 0 var(--s-5) 64px;border-top:1px solid var(--rule);color:var(--ink-2)}
ol.steps>li:first-child{border-top:0;padding-top:0}
ol.steps>li::before{content:counter(step);position:absolute;left:0;top:20px;display:grid;place-items:center;width:44px;height:44px;border:2px solid var(--ink);border-radius:var(--r-tag);background:var(--vis);color:var(--ink);font:700 26px/1 var(--cond)}
ol.steps>li:first-child::before{top:-4px}
ol.steps>li>strong:first-child{display:block;margin-bottom:6px;font:700 var(--t-xl)/1.1 var(--cond);color:var(--ink)}
ol.steps code{white-space:nowrap}
.phone-shot{margin:var(--s-5) 0 0 64px}
.phone-shot img{display:block;width:100%;max-width:340px;height:auto;border:2px solid var(--ink);border-radius:20px}
.phone-shot figcaption{margin-top:var(--s-3);max-width:28em;font-size:var(--t-s);color:var(--ink-2)}
.faq{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 clamp(32px,5vw,80px);margin-top:var(--s-6)}
.faq>div{padding:var(--s-4) 0 var(--s-5);border-top:1px solid var(--rule)}
.faq>div:nth-child(-n+2){border-top:2px solid var(--ink)}
.faq h3{font-size:var(--t-xl);line-height:1.1}
.faq p{margin-top:var(--s-2);color:var(--ink-2)}
.dev{padding-top:var(--s-6);border-top:1px solid var(--rule)}
.dev>*{max-width:46em}
.dev p{margin-top:var(--s-4);color:var(--ink-2)}
.dev strong{color:var(--ink)}`

const DOCS = `.doc-head{padding-top:clamp(16px,3vw,40px);padding-bottom:clamp(32px,4vw,56px)}
.doc-head h1{font-size:clamp(56px,5vw + 28px,112px);line-height:.88;text-wrap:balance}
.doc-head p{margin-top:var(--s-4);max-width:36em;font-size:var(--t-l);color:var(--ink-2)}
.doc{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:clamp(32px,5vw,80px);align-items:start;padding-top:clamp(40px,5vw,72px)}
.doc aside{position:sticky;top:24px}
.box{padding:var(--s-5);border:2px solid var(--ink);border-radius:var(--r-control);background:var(--sheet)}
.box h2{font-size:var(--t-2xl)}
.box p,.box li{color:var(--ink-2)}
.box p{margin-top:var(--s-3)}
.box ul{margin:var(--s-3) 0 0;padding-left:20px}
.box li{margin:var(--s-2) 0}
.box strong{color:var(--ink)}
.box .button{margin-top:var(--s-4)}
.box+.toc{margin-top:var(--s-6)}
.toc h2{font-size:var(--t-l)}
.toc ul{margin:var(--s-3) 0 0;padding:0;list-style:none}
.toc li{border-top:1px solid var(--rule)}
.toc a{display:flex;align-items:center;min-height:44px;padding:4px 0;font:600 var(--t-m)/1.2 var(--cond);text-decoration-color:transparent}
.toc a:hover{text-decoration-color:var(--ink)}
.prose{max-width:42em}
.prose>h2{margin-top:var(--s-7);padding-top:var(--s-3);border-top:2px solid var(--ink);font-size:var(--t-2xl);scroll-margin-top:24px}
.prose>h2:first-child{margin-top:0}
.prose>p.first{margin-top:0;font-size:var(--t-l);line-height:1.45;color:var(--ink)}
.prose>p,.prose>ul{margin-top:var(--s-3);color:var(--ink-2)}
.prose ul{padding-left:20px}
.prose li{margin:var(--s-2) 0}
.prose strong{color:var(--ink)}
.qa{padding:var(--s-4) 0 var(--s-5);border-top:1px solid var(--rule);scroll-margin-top:24px}
.prose>h2+.qa{margin-top:var(--s-3);border-top:0}
.qa h3{font-size:var(--t-xl);line-height:1.1}
.qa p{margin-top:var(--s-2);color:var(--ink-2)}
.panel{max-width:520px;margin-top:clamp(32px,5vw,64px)}
.panel>*+*{margin-top:var(--s-4)}
.panel form{padding:var(--s-5);border:2px solid var(--ink);border-radius:var(--r-control);background:var(--sheet)}
.panel label{display:block;font:700 var(--t-l)/1.2 var(--cond)}
.panel input{display:block;width:100%;min-height:64px;margin-top:var(--s-2);padding:10px 14px;border:2px solid var(--ink);border-radius:var(--r-control);background:var(--sheet);color:var(--ink);font:700 30px/1.2 var(--mono);letter-spacing:.18em;text-transform:uppercase}
.panel button{width:100%;margin-top:var(--s-4);min-height:56px;font-size:22px}
.panel>p,.panel>ul{color:var(--ink-2)}
.panel ul{padding-left:20px}
.panel li{margin:var(--s-2) 0}
.panel .next,.panel>p.alert,.panel>p.callout{color:var(--ink)}
.panel .next{font-weight:600}`

const NARROW = `@media (max-width:959px){
.hero,.benefit,.setup,.doc,.foot{grid-template-columns:minmax(0,1fr)}
.benefit.flip>.copy{order:0}
.setup .head,.doc aside{position:static}
.rules{grid-template-columns:repeat(2,minmax(0,1fr))}
.faq{grid-template-columns:minmax(0,1fr)}
.faq>div:nth-child(2){border-top-width:1px;border-top-color:var(--rule)}
}
@media (max-width:559px){
.site-head .wide{display:none}
.hero h1{font-size:clamp(104px,34vw,160px)}
.rules{grid-template-columns:minmax(0,1fr)}
.marks{font-size:var(--t-s);gap:4px}
.marks li{flex-direction:column;align-items:flex-start;gap:6px}
.loop-bar{align-items:flex-end;gap:var(--s-2)}
.pause span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
ol.steps>li{padding-left:56px}
ol.steps code{white-space:normal}
.phone-shot{margin-left:0}
}`

/** Tokens, shared components and the website layout, for each page's <style>. */
export const SITE_CSS = `${SHARED_CSS}\n${FRAME}\n${HOME}\n${DOCS}\n${NARROW}`
