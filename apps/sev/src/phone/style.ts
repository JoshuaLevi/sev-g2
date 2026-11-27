// The phone page's own layout, on top of the shared tokens and components (shared/style.ts).
// vite.config.ts inlines both into index.html, so the page is styled before any script runs.
// Built for the Even app's WebView: 360-430 px wide, one column, every control at least 48 px tall.
import { SHARED_CSS } from '../../shared/style'

/** The reading column; the hi-vis field runs edge to edge behind it. */
const COLUMN = 528

const PHONE = `html{background:var(--ground)}
#app{padding:0 var(--s-4) var(--s-8)}
#app>*{max-width:${COLUMN}px;margin-left:auto;margin-right:auto}
#app>header.top{max-width:none;margin:0 calc(-1 * var(--s-4)) 30px;padding:var(--s-5) max(var(--s-4),calc((100% + 2 * var(--s-4) - ${COLUMN}px) / 2)) var(--s-5);background:var(--vis);border-bottom:2px solid var(--ink);box-shadow:0 12px 0 var(--stripe),0 14px 0 var(--ink)}
.top-row{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3)}
.top h1{font-size:60px;line-height:.9;letter-spacing:-.005em}
.top p{margin-top:var(--s-3);max-width:30em}
.top .badge{background:var(--ink);border-color:var(--ink);color:var(--vis)}
#app>p[role="alert"],#app>p[role="status"]{margin-top:var(--s-4)}
#app>p[role="status"]{padding:var(--s-3) var(--s-4);border-left:4px solid var(--ink);background:var(--sheet);color:var(--ink)}
section{margin-top:var(--s-5);padding-top:var(--s-5);border-top:1px solid var(--rule)}
#app>section:first-of-type{border-top:0;padding-top:var(--s-2)}
section h2{display:flex;align-items:center;gap:var(--s-3);margin-bottom:var(--s-3);font-size:var(--t-xl)}
section h2 .n{display:inline-grid;place-items:center;flex:none;width:36px;height:36px;border:2px solid var(--ink);border-radius:var(--r-tag);background:var(--vis);font-size:22px;line-height:1;font-variant-numeric:tabular-nums}
section>p,section>ul,section>div,section>label,section>input,section>select,section>textarea{margin-top:var(--s-3)}
section>h2+*{margin-top:0}
section div:not(.row)>*+*{margin-top:var(--s-3)}
section p{max-width:34em}
section ul{padding-left:20px}
section li+li{margin-top:var(--s-2)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-2) var(--s-3)}
code.code{display:inline-block;margin-right:var(--s-1);padding:6px 10px;border:2px solid var(--ink);border-radius:var(--r-tag);background:var(--sheet);font:700 24px/1 var(--mono);letter-spacing:.14em}
ul.people{list-style:none;margin:var(--s-3) 0 0;padding:0}
ul.people li{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);margin:0;padding:var(--s-2) 0;border-top:1px solid var(--rule);overflow-wrap:anywhere}
ul.people li:first-child{border-top:0}
ul.people button{flex:none;min-height:44px;padding:8px 14px}
section label.switch+p{margin-top:0;padding-left:62px;font-size:var(--t-s)}
section .muted{font-size:var(--t-s)}
`

/** Fonts, tokens, shared components and the phone layout: everything index.html inlines. */
export const PHONE_CSS = `${SHARED_CSS}\n${PHONE}`
