// The station's Ledger tab (design/frontend/ORRERY.md, section 6): the one stylesheet that dresses it, on
// desktop and phone. The parts it borrows keep their own small sheets: the entry list (shipLedgerPanel.js,
// shared with the Codex), the tape (ledgerTape.js) and the story progress meter (endingMeter.js).
//
// Every rule below weighs the same: the scope plus a :where(), so a later rule wins over an earlier one and
// nothing needs to be repeated or forced. Add a rule after the ones it should beat. The few !important left
// answer an !important of a shared sheet, a [hidden], or a colour the screen writes inline.
import { ensureStyle } from '../kit/style.js';
import { KEY } from './houseParts.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-station-ledger';
// one scope for the tab, and the same scope on a desktop or a phone only
const F = '#screens #sx-panel .k-panel.sx-ledger';
const D = `:where(html:not([data-sf-mobile="1"])) ${F}`;
const P = `:where(html[data-sf-mobile="1"]) ${F}`;

// the page a pilot with no receipts gets instead: one card and the house's one key, both on the house layer
const T = 'html body #screens > .sx-berth.orr-station';
const FIRST = `
@layer base {
${KEY(`${T} .sx-ledger .sx-ledger-first > button`)}
${T} .sx-ledger > .sx-ledger-first {
  grid-column:1/-1; align-self:center; box-sizing:border-box; width:min(100%, 530px); max-height:100%; overflow:auto;
  padding:clamp(18px,4vh,44px); background:linear-gradient(115deg,#10161ef5,#080b10db);
  border:1px solid #faf1da36; border-left:4px solid #f7b83d; box-shadow:inset 0 2px #fff1, 0 12px 40px #0006;
}
${T} #sx-panel .sx-ledger-first > p { color:#f7b83d !important; margin:0; font-weight:700; }
${T} .sx-ledger-first > h2 { margin:12px 0 22px !important; color:#f6f1e4 !important; font:400 clamp(26px,4vw,48px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; }
${T} .sx-ledger .sx-ledger-first > button { min-height:48px !important; font:400 19px/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#100e09 !important; cursor:pointer; }
}
${T} .sx-ledger-progress summary { padding:16px 0 8px; cursor:pointer; font-weight:700; }
`;

const buildStyles = () => `
/* the tab */
${F} {
  grid-template-rows:minmax(0,1fr); overflow:hidden; grid-template-columns:minmax(0, 560px) minmax(0, 1fr); column-gap:clamp(28px, 4vw, 72px);
  display:block; position:relative;
}
${F}:where(:has(.st-ledger-empty:not([hidden]))) { grid-template-rows:auto auto auto auto auto; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} { display:grid; grid-template-columns:minmax(0, 43fr) minmax(0, 57fr); column-gap:clamp(14px, calc(1.4 * var(--rvw, 1vw)), 28px); align-items:start; }
}
@media (max-width:760px) {
  ${F} { overflow:auto; }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} { overflow:hidden auto; overscroll-behavior:contain; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} { padding-bottom:24px; overflow:hidden auto; overscroll-behavior:contain; mask-image:linear-gradient(180deg, #000 calc(100% - 24px), transparent); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} { flex-direction:column; display:flex; gap:14px; height:auto; overflow:visible; }
}

/* the book: title, words, status */
${F} :where(.st-ledger) { color:var(--so-ink); height:100%; }
${F} > :where(.st-ledger) {
  padding:26px; flex-direction:column; align-items:stretch; justify-content:flex-start; grid-column:1; gap:12px; min-height:0; overflow:auto;
  max-width:min(560px, 46%); display:block;
}
${F} :where(.st-sub-h) {
  margin:0; font:500 32px/1.2 var(--so-display); grid-column:1; font-stretch:125%; font-family:var(--dp-face-display, "Archivo");
  letter-spacing:.005em; line-height:1; font-variation-settings:"wdth" 125, "wght" 800; font-size:clamp(28px, 3.4vh, 40px); font-weight:800;
  color:rgb(248 244 234);
}
${F} :where(.st-ledger-empty) { line-height:1.6; font-size:15px; grid-column:1; grid-row:4; align-self:start; }
${F} :where(.st-ledger-intro) { grid-column:1; font-family:var(--dp-face-body, "Instrument Sans"); margin-top:8px; font-weight:400; }
${F} :where(.st-ledger-status) {
  grid-column:1; font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; margin-top:14px;
  font-size:12px; font-weight:650;
}
${F} :where(.st-ledger-empty:not([hidden])) {
  font-family:var(--dp-face-body, "Instrument Sans"); flex:none; height:auto; font-weight:400; font-size:13px; position:relative; min-height:0;
}
${F}:where(:has(.st-ledger-empty:not([hidden]))) :where(.st-ledger-status) { display:none; }
${F} :where(.st-ledger-empty:not([hidden]))::before { display:none; }
@media (min-width:901px) and (min-height:641px) {
  ${F} > :where(.st-ledger) { padding:14px 16px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} > :where(.st-ledger) :where(.st-sub-h) { font-size:24px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.st-ledger > .st-sub-h) {
    font:400 clamp(28px, calc(2.7 * var(--rvw, 1vw)), 48px)/1 var(--dp-face-stencil); letter-spacing:0; text-transform:uppercase; margin:0 0 12px;
    color:#f6f1e4;
  }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D}:where(:has(.st-ledger-list:not([hidden]))) :where(.st-ledger-intro, .st-ledger-story) { display:none; }
  ${D} :where(.st-ledger-status) { margin-top:8px; }
}
@media (min-width:651px) and (max-width:1000px) and (min-height:801px) {
  ${F} > :where(.st-ledger) { max-width:none; }
}
@media (max-width:760px) {
  ${F} > :where(.st-ledger) { height:auto; overflow:visible; }
}
@media (min-width:521px) and (max-width:650px) {
  ${F} > :where(.st-ledger) { max-width:none; }
}
@media (max-width:520px) {
  ${F} > :where(.st-ledger) { max-width:none; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} > :where(.st-ledger) { max-width:40%; padding-top:20px; padding-bottom:0; display:flex; gap:0; height:auto; min-height:100%; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} > :where(.st-ledger) { max-width:34%; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(.st-ledger) { padding-bottom:0; }
}

/* the case board */
${F} :where(.st-ledger-board-empty) {
  font-weight:500; font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); font-size:14px;
}
${F} :where(.st-ledger-board-head) { text-wrap:balance; }
${F} :where(.st-ledger-board-head.fh-key) { align-content:center; }

/* the entries */
${F} :where(.st-ledger-list) {
  margin:4px 0; display:flex; flex-direction:column; gap:0; grid-column:1; min-height:0; overflow:hidden auto;
  -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 20px), transparent); grid-row:4; margin-top:14px; max-height:min(46vh, 520px);
  background:none;
}
${F} :where(.st-ledger-entry[aria-selected="true"]) { color:var(--k-text-live); }
${F} :where(.st-ledger-list .st-ledger-entry)::before {
  position:absolute; top:50%; margin:0; border:0; left:4px; width:8px; height:2px; background:rgb(236 230 216 / .55); content:none; display:none;
}
${F} :where(.st-ledger-list .st-ledger-entry:is([aria-selected="true"]))::before {
  left:31px; width:5px; height:5px; margin-top:-2.5px; box-shadow:0 0 6px 1px rgb(255 217 140 / .7); border-radius:50%;
}
${F} :where(.st-ledger-list .st-ledger-entry:is([aria-selected="true"]))::after {
  pointer-events:none; position:absolute; left:7px; top:50%; margin:-1px 0 0; rotate:none;
  background:linear-gradient(90deg, var(--dp-hand-hot, #ffd98c) 0 3px, var(--dp-hand, #f2b950) 3px); border:0; border-radius:0;
}
${F} :where(.st-ledger-list .st-ledger-entry:focus-visible) { outline:2px solid var(--dp-ink, #e8e2d4) !important; outline-offset:-2px !important; }
${F} :where(.st-ledger-entry) { display:block; border:0; border-image:none; height:auto; }
${F} :where(.st-ledger-list .st-ledger-entry) { position:relative; padding:8px 10px; border-bottom:1px solid rgb(154 198 218 / .12); border-radius:2px; }
${F} :where(.st-ledger-cycle) {
  font-stretch:112%; font-variant-numeric:tabular-nums; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
  font-weight:650; font-size:12px;
}
${F} :where(.st-ledger-type) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); border-image:none; background:none; font-variation-settings:"wdth" 112, "wght" 650;
  padding:0; font-weight:650; text-align:left; font-size:12px; display:none;
}
${F} :where(.st-ledger-annotation) { font-size:12px; color:rgb(236 230 216 / .66); }
${F} :where(.st-ledger-evidence-btn) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); padding:3px 0; font-variation-settings:"wdth" 112, "wght" 650; min-height:0;
  font-weight:650; height:auto;
}
${F} :where(.st-ledger-evidence-btn)::before { content:"› "; color:rgb(236 230 216 / .55); }
${F} :where(.st-ledger-evidence-btn:is(:hover, :focus-visible)) { outline:none; }
${F} :where(.st-ledger-entry-body) { row-gap:2px; grid-template-columns:auto minmax(0, 1fr); column-gap:12px; grid-template-areas:"time line" "note note"; }
${F} :where(.st-ledger-line) { line-height:1.4; font-size:13.5px; min-width:0; display:flex; justify-content:space-between; gap:14px; color:rgb(236 230 216 / .8); }
${F} :where(.st-ledger-list > li) { min-height:0; flex:none; }
${F} :where(.st-ledger-list .st-ledger-entry[aria-selected="true"])::before { background:rgb(248 244 234); }
${F} :where(.st-ledger-list:is(:focus-within, :hover) .st-ledger-entry[aria-selected="true"])::before { background:rgb(255 250 240); }
${F} :where(.st-ledger-entry[aria-selected="true"] .st-ledger-line) { color:rgb(248 244 234); }
${F} :where(.st-ledger-list .st-ledger-entry[aria-selected="true"])::after { box-shadow:0 0 6px 1px rgb(248 244 234 / .5); width:18px; height:2px; }
${F} :where(.st-ledger-line .sx-ledger__item) { min-width:0; overflow:visible; overflow-wrap:anywhere; text-overflow:clip; white-space:normal; }
${F} :where(.st-ledger-line .sx-ledger__fig) {
  flex:none; font-variant-numeric:tabular-nums; font-weight:500; color:rgb(236 230 216 / .85); font-family:var(--dp-face-numeral, "Archivo");
}
${F} :where(.st-ledger-entry[aria-selected="true"] .sx-ledger__fig) { color:rgb(248 244 234); }
${F} :where(.st-ledger-list .st-ledger-entry)::after { translate:none; scale:none; }
${F} :where(.st-ledger-list .st-ledger-entry)::before { translate:none; scale:none; }
${F} :where(.st-ledger-list .st-ledger-entry)::after { display:none; content:none; }
${F} :where(.st-ledger-list .st-ledger-entry:is(:hover, :focus-visible)) { background:rgb(158 220 233 / .08); box-shadow:inset 2px 0 0 rgb(158 220 233 / .68); }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.st-ledger-list) { max-height:min(34vh, 250px); }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.st-ledger-list .st-ledger-entry) { padding-top:6px; padding-bottom:6px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} :where(.st-ledger-entry-body) { grid-template-columns:minmax(0, 1fr); column-gap:0; grid-template-areas:"time" "line" "note"; row-gap:1px; }
  ${D} :where(.st-ledger-list .st-ledger-entry) { padding-top:4px; padding-bottom:4px; }
  ${D} :where(.st-ledger-cycle) { white-space:normal; overflow-wrap:anywhere; }
  ${D} :where(.st-ledger-line) { font-size:12.5px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.st-ledger-entry-body) { grid-template-columns:minmax(0, 1fr); grid-template-areas:"time" "line" "note"; row-gap:3px; }
}

/* the pages and keys */
${F} :where(.st-ledger-nav) { grid-column:1; gap:0 18px; background:none; border:0; border-image:none; margin-top:10px; padding-left:0; }
${F} :where(.st-ledger-nav [data-ledger-page]) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); padding:3px 0; font-variation-settings:"wdth" 112, "wght" 650; min-height:0;
  font-weight:650; height:auto;
}
${F} :where(.st-ledger-nav [data-ledger-page])::before { content:"› "; color:rgb(236 230 216 / .55); }
${F} :where(.st-ledger-nav [data-ledger-page]:is(:hover, :focus-visible)) { outline:none; }
${F} :where(.sx-ledger__keys) {
  font-stretch:112%; font-size:12px; font-weight:650; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
  margin-top:8px; padding-left:44px;
}
${F} :where(.st-ledger-nav[hidden]) { margin-top:0; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-ledger__keys) { margin-top:4px; display:block !important; }
}
${F}:where(:has(.st-ledger-empty:not([hidden]))) :where(.sx-ledger__keys) { display:none !important; }
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-ledger__keys) { display:none !important; }
}

/* an evidence page */
${F} :where(.sx-ledger__read,.sx-ledger .st-ledger-detail) { grid-row:auto; padding:26px; }
${F} :where(.st-ledger-detail) { grid-column:2; align-self:start; padding:0; background:none; border:0; border-image:none; }

/* the right column: tape, reading, purse */
/* the reading settles when it comes back to the column, never on a change of entry */
@keyframes sx-ledger-read-settle { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:none; } }
${F} :where(.sx-ledger__read.is-settle) { animation:sx-ledger-read-settle 140ms var(--dp-ease-out,ease-out) both; }
${F} :where(.sx-ledger__read) {
  grid-column:2; align-self:start; position:relative; isolation:isolate; padding-right:0; border-radius:2px; border:1px solid rgb(154 198 218 / .32);
  background:linear-gradient(90deg, #f2b950 0 28px, rgb(158 220 233 / .48) 28px 140px, rgb(158 220 233 / .14) 140px 100%) top left / 100% 2px no-repeat, repeating-linear-gradient(0deg, rgb(158 220 233 / .012) 0 1px, transparent 1px 3px), radial-gradient(120% 90% at 18% 0%, rgb(24 54 74 / .34), transparent 62%), linear-gradient(160deg, rgb(11 24 35 / .95) 0%, rgb(7 16 24 / .97) 100%);
  box-shadow:inset 0 1px 0 rgb(208 238 250 / .14), inset 0 -2px 0 rgb(2 6 10 / .85), 0 12px 28px rgb(0 0 0 / .58);
}
${F} :where(.sx-ledger__read)::before {
  position:absolute; z-index:-1; pointer-events:none;
  background:radial-gradient(closest-side, rgb(7 8 10 / .8), rgb(7 8 10 / .6) 60%, rgb(7 8 10 / 0)); content:""; inset:-24px -60px -40px -40px;
}
${F} :where(.sx-ledger__read-kicker) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-size:12px; font-weight:650;
}
${F} :where(.sx-ledger__read-hero) {
  background:none; border:0; border-image:none; padding:0; display:flex !important; flex-direction:row; gap:10px; align-items:baseline;
}
${F} :where(.sx-ledger__read-num) {
  font-family:var(--dp-face-numeral, "Archivo"); font-weight:250; font-variation-settings:"wdth" 100, "wght" 250; letter-spacing:-.02em; line-height:1;
  font-size:clamp(64px, 8.6vh, 96px); color:#f3d178;
}
${F} :where(.sx-ledger__read-unit) {
  font-stretch:112%; text-transform:uppercase; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
  font-weight:650; font-size:12px; color:rgb(236 230 216 / .66); letter-spacing:.14em;
}
${F} :where(.sx-ledger__read-hand) { max-width:52ch; color:rgb(236 230 216 / .72); }
${F} > :where(.sx-ledger__right) {
  right:0; display:flex; flex-direction:column; min-width:0; position:absolute; top:0; overflow:hidden;
  left:calc(min(560px, 46%) + clamp(28px, 4vw, 72px)); bottom:0; gap:0;
}
${F} :where(.sx-ledger__right > .orr-ledger-tape) { flex:none; margin-top:-4px; height:clamp(230px, 32vh, 360px); z-index:2; }
${F} :where(.sx-ledger__read)::after {
  content:""; position:absolute; top:0; pointer-events:none; height:100%; left:-2px; width:8px;
  background:linear-gradient(90deg, transparent 3px, rgb(236 230 216 / 0.5) 3px, rgb(236 230 216 / 0.5) 5px, transparent 5px) 0 0 / 100% 100% no-repeat, linear-gradient(90deg, transparent 0.5px, rgb(236 230 216 / 0.27) 0.5px, rgb(236 230 216 / 0.27) 7.5px, transparent 7.5px) 0 0 / 100% 100% no-repeat;
}
${F} :where(.sx-ledger__row) { display:flex; min-width:0; align-items:flex-start; gap:40px; }
${F} :where(.sx-ledger__row > .sx-ledger__read) { flex:1 1 auto; min-width:0; padding-left:0; }
${F} :where(.orr-ledger-purse) {
  flex:none; isolation:isolate; margin-left:auto; margin-top:10px; width:280px; height:236px; margin-right:-6px;
  border:1px solid rgb(154 198 218 / .32); padding:8px 10px;
}
${F} :where(.orr-ledger-purse)::before {
  content:""; position:absolute; z-index:-1; inset:-16px; border-radius:50%; pointer-events:none;
  background:radial-gradient(circle, rgb(6 8 11 / .8), rgb(6 8 11 / .6) 50%, rgb(6 8 11 / 0) 74%);
}

/* the book: title, words, status (later rules) */
${F} :where(.st-panel, .orr-ledger-tape, .orr-ledger-purse, .dust-em, .st-ledger-empty, .st-ledger-board-head)::before { background-image:none; }

/* the right column: tape, reading, purse (later rules) */
${F} :where(.sx-ledger__read.fh-plate) { padding-left:12px; }
${F} :where(.sx-ledger__read-num.orr-counter .orr-counter__digit) { width:.56em; }
${F} :where(.orr-ledger-tape) { border:1px solid rgb(154 198 218 / .32); }
${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) {
  border:1px solid rgb(236 230 216 / .18); background:rgb(236 230 216 / .025); box-shadow:none; padding:16px 18px;
}
${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden]))::before { content:none; display:none; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.orr-ledger-purse) { margin-top:0; width:220px; height:172px; }
  ${F} :where(.sx-ledger__row) { gap:20px; }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} :where(.sx-ledger__right > .orr-ledger-tape) { grid-column:1; grid-row:1; }
  ${D} :where(.sx-ledger__right > .sx-ledger__row) { display:contents; }
  ${D} :where(.sx-ledger__row > .sx-ledger__read) { grid-row:2; grid-column:1 / -1; }
}
@media (max-height:600px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:12px 14px; }
}
@media (max-height:540px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:10px 12px; }
}
@media (max-height:460px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:8px 10px; }
}
@media (min-width:1101px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { margin-right:14px; }
}
@media (min-width:1101px) and (max-height:540px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { margin-right:6px; }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} :where(.sx-ledger__right > .sx-ledger__row) { display:contents; }
  ${D} :where(.sx-ledger__row > .sx-ledger__read) { grid-row:2; grid-column:1 / -1; }
  ${D} :where(.sx-ledger__right > .dust-em) {
    grid-column:1 / -1; align-self:start; max-width:none; margin:0 16px 0 0; padding:8px 14px; display:grid; grid-template-columns:auto minmax(0, 1fr);
    column-gap:14px; align-items:baseline;
  }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} :where(.sx-ledger__right > .dust-em) {
    max-width:none; grid-column:1 / -1; align-self:start; display:grid; grid-template-columns:auto minmax(0, 1fr); column-gap:16px;
    align-items:baseline;
  }
}
@media (min-width:1101px) and (min-height:461px) {
  ${D} :where(.sx-ledger__right > .dust-em) { margin-top:0; margin-right:0; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-ledger__right > .orr-ledger-tape) { grid-column:1; grid-row:1; height:176px; margin-top:-6px; }
}
@media (min-width:1101px) and (min-height:461px) {
  ${D} > :where(.sx-ledger__right) > :where(.orr-ledger-tape) { margin-top:0; }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} :where(.sx-ledger__right > .orr-ledger-tape) { grid-column:1; grid-row:1; height:clamp(140px, calc(100vh - 568px), 172px); }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-ledger__right > .orr-ledger-tape .orr-ltape__leader) { display:none; }
  ${D} :where(.sx-ledger__right:has(> .sx-ledger__row > .sx-ledger__read[hidden]) > .orr-ledger-tape) { grid-row:1 / 3; align-self:stretch; height:auto; }
  ${D} :where(.sx-ledger__right > .sx-ledger__row) { display:contents; }
  ${D} :where(.sx-ledger__row > .sx-ledger__read:not([hidden])) {
    grid-row:2; grid-column:1; grid-template-rows:auto auto auto; row-gap:0; z-index:3; grid-template-columns:auto minmax(0, 1fr); display:grid;
    margin-top:-44px;
  }
  ${D} :where(.sx-ledger__read > .sx-ledger__read-kicker) { grid-column:1 / -1; grid-row:1; }
  ${D} :where(.sx-ledger__read-num) { font-size:30px; }
  ${D} :where(.sx-ledger__read-hand) { display:none; }
}
@media (min-width:651px) and (max-width:1000px) and (min-height:801px) {
  ${F} > :where(.sx-ledger__right) { position:relative; left:auto; top:auto; bottom:auto; overflow:visible; width:100%; margin-top:18px; }
  ${F} :where(.sx-ledger__right > .sx-ledger__row) { gap:32px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} :where(.sx-ledger__read-num) { font-size:24px; }
  ${D} :where(.sx-ledger__read-unit) { letter-spacing:.1em; white-space:normal; overflow-wrap:anywhere; }
}
@media (min-width:521px) and (max-width:650px) {
  ${F} > :where(.sx-ledger__right) { position:relative; left:auto; top:auto; bottom:auto; overflow:visible; width:100%; margin-top:18px; }
}
@media (max-width:650px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:14px 16px; }
}
@media (min-width:1101px) and (min-height:601px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:25px 18px 16px 11px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:8px 6px 8px 10px; column-gap:8px; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${F} :where(.sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])) { padding:8px 4px 8px 8px; column-gap:6px; }
}
@media (max-width:520px) {
  ${F} > :where(.sx-ledger__right) { position:relative; left:auto; top:auto; bottom:auto; overflow:visible; width:100%; margin-top:18px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} > :where(.sx-ledger__right) {
    bottom:auto; grid-template-rows:auto minmax(0, 1fr); grid-template-columns:minmax(0, 1fr) 220px; display:grid; left:calc(40% + 22px);
  }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} > :where(.sx-ledger__right) {
    grid-template-columns:minmax(0, 1fr) 230px; grid-template-rows:auto minmax(0, 1fr); align-content:start; display:grid; overflow:visible;
    bottom:auto;
  }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} > :where(.sx-ledger__right) { grid-template-columns:minmax(0, 1fr) 280px; grid-template-rows:auto minmax(0, 1fr); align-content:start; display:grid; }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} > :where(.sx-ledger__right) { left:calc(34% + 22px); column-gap:6px; grid-template-columns:minmax(0, 1fr) 200px; }
}
@media (min-width:1101px) and (min-height:461px) {
  ${D} > :where(.sx-ledger__right) { padding:14px 16px 0 0; row-gap:12px; column-gap:16px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} > :where(.sx-ledger__right) { position:relative; inset:auto; gap:clamp(12px, calc(1.8 * var(--rvh, 1vh)), 20px); width:auto; height:auto; }
}
@media (max-width:520px) {
  ${F} :where(.sx-ledger__right > .sx-ledger__row) { flex-direction:column; align-items:stretch; gap:16px; }
}
@media (min-width:521px) and (max-width:650px) {
  ${F} :where(.sx-ledger__right > .sx-ledger__row) { gap:24px; }
}
@media (max-width:520px) {
  ${F} :where(.sx-ledger__row > .sx-ledger__read) { align-self:stretch; }
  ${F} :where(.sx-ledger__row > .orr-ledger-purse) { align-self:center; margin:0; }
}
@media (min-width:1101px) and (min-height:461px) {
  ${D} > :where(.sx-ledger__right) > :where(.sx-ledger__row) > :where(.orr-ledger-purse) { height:auto; align-self:stretch; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-ledger__row > .orr-ledger-purse) { grid-column:2; grid-row:1 / 3; align-self:stretch; min-height:150px; width:auto; height:auto; margin:0; }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} :where(.sx-ledger__row > .orr-ledger-purse) { grid-column:2; grid-row:1; }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} :where(.sx-ledger__row > .orr-ledger-purse) { grid-column:2; grid-row:1; width:auto; margin:0; min-height:clamp(140px, calc(100vh - 568px), 172px); }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} :where(.sx-ledger__row > .orr-ledger-purse) { min-height:0; }
  ${D} :where(.sx-ledger__right:has(> .sx-ledger__row > .sx-ledger__read[hidden]) > .sx-ledger__row > .orr-ledger-purse) { min-height:150px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(.sx-ledger__right) { position:relative; inset:auto; width:100%; gap:6px; overflow:visible; }
  ${P} :where(.sx-ledger__right > .orr-ledger-tape) { height:196px; margin:0; }
  ${P} :where(.sx-ledger__right > .sx-ledger__row) { flex-direction:column; align-items:stretch; gap:12px; }
  ${P} :where(.sx-ledger__row > .sx-ledger__read) { width:100%; }
  ${P} :where(.sx-ledger__read)::before { inset:-12px -16px; }
  ${P} :where(.sx-ledger__read-num) { font-size:52px; }
  ${P} :where(.sx-ledger__row > .orr-ledger-purse) { align-self:center; width:240px; height:190px; margin:0 0 8px; }
}

/* story progress */
${F} :where(.dust-em) { border:1px solid rgb(154 198 218 / .32); }

/* the book: title, words, status (later rules) */
${F} :where(.st-panel, .orr-ledger-tape, .orr-ledger-purse, .dust-em, .st-ledger-empty, .st-ledger-board-head) {
  border-radius:2px; border-color:rgb(255 255 255 / .13); background:var(--dp-fin-sheen), var(--dp-flat-panel); box-shadow:var(--dp-fin-plate);
}
${F} :where(.st-panel) { background:transparent; box-shadow:none; border:0; }
${F} :where(.st-ledger > .st-ledger-empty) { max-width:none; padding:0; background:transparent; box-shadow:none; border:0; }
@media (min-width:1100px) and (min-height:640px) {
  ${D} > :where(.st-ledger) {
    height:auto; overflow:hidden auto; padding:clamp(18px, calc(3 * var(--rvh, 1vh)), 32px) clamp(20px, calc(2.2 * var(--rvw, 1vw)), 36px);
    max-width:none; background:rgb(8 10 13 / .87); border-radius:0; box-shadow:0 18px 40px rgb(0 0 0 / .45); position:relative; inset:auto; width:auto;
    max-height:100%;
  }
}

/* the right column: tape, reading, purse (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.orr-ledger-tape, .orr-ledger-purse) { margin:0; border:0; border-radius:0; background:rgb(8 10 13 / .87); box-shadow:0 18px 40px rgb(0 0 0 / .45); }
}

/* story progress (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.dust-em) {
    border:0; border-radius:0; background:rgb(8 10 13 / .87); box-shadow:0 18px 40px rgb(0 0 0 / .45); margin:0;
    padding:clamp(14px, calc(2.2 * var(--rvh, 1vh)), 24px) clamp(18px, calc(1.8 * var(--rvw, 1vw)), 30px);
  }
  ${D} :where(.dust-em__head) { font:400 20px/1.1 var(--dp-face-stencil); letter-spacing:0; color:#f7b83d; }
  ${D} :where(.dust-em__fig) { white-space:nowrap; font:400 clamp(16px, calc(1.22 * var(--rvw, 1vw)), 24px)/1.1 var(--dp-face-stencil); color:#f6f1e4; }
  ${D} :where(.dust-em__bar) { height:6px; border-radius:0; }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__note) { margin:0; }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__row) { grid-template-columns:minmax(0, 1fr); row-gap:4px; }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__fig) { text-align:left; }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__foot) { grid-column:1 / -1; }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__note) { margin:0; }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__rows) {
    grid-column:1 / -1; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:0 18px; margin-top:6px; padding-top:6px;
    border-top:1px solid color-mix(in srgb, var(--dp-ink, #e8e4d8) 12%, transparent);
  }
}
@media (min-width:1441px) and (min-height:721px) {
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__rows) {
    margin-top:10px; padding-top:10px; gap:0 28px; grid-column:1 / -1; grid-template-columns:repeat(3, minmax(0, 1fr));
    border-top:1px solid color-mix(in srgb, var(--dp-ink, #e8e4d8) 12%, transparent);
  }
}
@media (min-width:1101px) and (max-width:1440px) and (min-height:461px) {
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__row) { grid-template-columns:minmax(0, 1fr); }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__fig) { text-align:left; }
  ${D} :where(.sx-ledger__right > .dust-em .dust-em__foot) { grid-column:1 / -1; margin-top:5px; font-size:12px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.dust-em__note, .dust-em__label, .dust-em__foot) { font-size:15px; }
}

/* small parts */
${F} :where(.k-row) { font-size:13px; transition:background-color 120ms ease-out; background-image:none; }
${F} :where(.st-ledger button) { font-size:12px; }
${F} :where(.sx-ledger__read > * + *) { margin-top:calc(16px * var(--k-s)); }

/* the right column: tape, reading, purse (later rules) */
${F} :where(.sx-ledger__read-line) { max-width:52ch; line-height:1.5; font-size:14px; color:rgb(236 230 216 / .8); margin-top:8px; }
${F} :where(.sx-ledger__read-title) {
  font-family:var(--dp-face-body, "Instrument Sans"); letter-spacing:0; font-weight:500; color:rgb(248 244 234); margin-top:8px; font-size:20px;
  display:block;
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-ledger__read-title) { margin-top:4px; font-size:17px; }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-ledger__read > .sx-ledger__read-hero) { grid-column:1; grid-row:2 / 4; align-self:center; margin:0; }
  ${D} :where(.sx-ledger__read > .sx-ledger__read-title) {
    grid-column:2; grid-row:2; align-self:end; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.2; margin:0;
    font-size:14.5px;
  }
  ${D} :where(.sx-ledger__read > .sx-ledger__read-line) {
    white-space:nowrap; grid-column:2; grid-row:3; align-self:start; overflow:hidden; text-overflow:ellipsis; font-size:12.5px; margin:0;
    line-height:1.3;
  }
}
@media (min-width:651px) and (max-width:900px) and (max-height:640px) {
  ${D} :where(.sx-ledger__read > .sx-ledger__read-title) { max-width:100%; font-size:13.5px; }
  ${D} :where(.sx-ledger__read > .sx-ledger__read-line) { max-width:100%; font-size:12px; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-ledger__read-title) { font-size:18px; }
}

/* small parts (later rules) */
${F} :where(.k-word.fh-key)::after { display:none; }
${F} :where(.k-row:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"])) {
  border-bottom-color:transparent; background:var(--dp-fin-sheen), rgb(242 185 80 / .14); box-shadow:inset 0 1px 0 rgb(255 236 196 / .18);
}
${F} :where(:is(.fh-legend, .k-caps, .k-62, dt, th):not(.k-word, button, h1, h2, h3, h4, h5, h6, [class*="__name"], [class*="-name"], strong, b)) {
  color:rgb(242 240 234 / .64) !important;
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.st-ledger > p) { line-height:1.45; font-size:16px; color:rgb(243 234 214 / .84) !important; }
}

/* the case board (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.st-ledger-board > p:not(.st-ledger-board-head)) { font-size:15px; color:rgb(243 234 214 / .8) !important; }
}

/* small parts (later rules) */
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} > :where(.st-ledger) > :where(*) { flex:none; }
}

/* the entries (later rules) */
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.st-ledger-list) { margin:6px 0 0; max-height:none; flex:1 1 auto; }
}

/* small parts (later rules) */
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} :where(.orr-ltape__purse text.orr-ltape__net-key) { letter-spacing:.06em; transform:translateY(-3px); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(*) { flex:none; height:auto; min-width:0; max-width:100%; max-height:none; }
}

${FIRST}`;

export function injectOrreryStationLedger(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
