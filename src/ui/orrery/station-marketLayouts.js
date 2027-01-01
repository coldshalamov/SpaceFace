// The station's Market tab: the one stylesheet that dresses it, on a desktop, in a small window and on a phone.
//
// On the left the goods, one line each, with what each costs against its usual price. On the right the good you
// picked, in the order a trader asks: what is it, what does it cost, where does it sell, what will I earn, does it
// fit, how many, Buy or Sell.
//
// Every Market rule is written here and nowhere else, and every one weighs the same: the scope below plus a
// :where(), so a later rule wins over an earlier one and nothing is repeated or forced. The !important left here
// each answer an !important of the lamp key's own drawing or of the house keys.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { fitUnits } from './houseParts.js';

const STYLE_ID = 'sf-orrery-station-market';
const M = '#screens #sx-panel .k-panel.sx-mkt';
// a touch phone scrolls the whole tab in the shell's own body
const P = `:where(html[data-sf-mobile="1"]) ${M}`;
const D = `:where(html:not([data-sf-mobile="1"])) ${M}`;
const PHONE = '@media (max-width:960px), (max-height:540px) and (pointer:coarse)';

const buildStyles = () => fitUnits(`
@layer base {
  ${M} :where(.sx-mkt-title .sf-entity-link:focus-visible) {
    outline:2px solid #fff8e7 !important; outline-offset:1px !important; box-shadow:0 0 0 6px #070b10 !important;
  }
  ${M} :where(.sx-mkt-row:focus-visible) { outline:2px solid #ffefd0 !important; outline-offset:-4px !important; box-shadow:inset 0 0 0 5px #090e14 !important; }
  ${M} :where(.sx-mkt-row[aria-selected="true"]:focus-visible) { outline-color:#17130c !important; outline-offset:-5px !important; box-shadow:none !important; }
}

/* ==== the tab: the list of goods and the good you picked ==== */
${M} {
  --mk-plate:rgb(8 10 13 / .87); --mk-ink:#f6f1e4; --mk-dim:rgb(243 234 214 / .74); --mk-rule:rgb(243 234 214 / .14);
  --mk-lamp:#f7b83d; --mk-dark:#110f0a; --mk-good:#a8e0b0; --mk-bad:var(--dp-danger-hot, #ff8a70);
  --mk-read:var(--dp-face-read, "Instrument Sans"), sans-serif; --mk-pad:clamp(14px, 1.6vw, 26px); --mk-row:clamp(40px, 5.4vh, 60px); --mk-head:32px;
  display:grid; grid-template-columns:minmax(0, 40fr) minmax(0, 60fr); grid-template-rows:minmax(0, 1fr); grid-template-areas:none;
  gap:clamp(14px, 1.4vw, 28px); height:100%; min-height:0; padding:0; background:none; font-family:var(--mk-read); font-variant-numeric:tabular-nums; color:var(--mk-ink);
}
${M} :where(ul) { list-style:none; margin:0; padding:0; }
${M} :where(p, h2) { margin:0; }

/* ==== the goods ==== */
${M} :where(.sx-mkt__list) {
  grid-area:auto; min-width:0; min-height:0; height:auto; box-sizing:border-box; overflow:hidden; padding:16px 0 12px;
  background:var(--mk-plate); border:0; border-radius:0; box-shadow:0 18px 40px rgb(0 0 0 / .45);
}
${M} :where(.sx-mkt-browser) { display:grid; grid-template-columns:minmax(0, 1fr); grid-template-rows:auto auto minmax(0, 1fr) auto; gap:10px; height:100%; min-height:0; }
${M} :where(.sx-mkt-browser > *) { min-width:0; }
${M} :where(.sx-mkt-browser__mode) { display:none; }
${M} :where(.sx-mkt-browser__filters) { display:flex; flex-flow:row wrap; gap:2px 16px; padding:0 20px; }
${M} :where(.sx-mkt-filter) {
  min-height:32px; margin:0; padding:0; background:none; border:0; border-bottom:3px solid transparent; border-radius:0; box-shadow:none;
  font:700 15px/1.2 var(--mk-read); letter-spacing:0; text-transform:none; white-space:nowrap; color:var(--mk-dim); cursor:pointer;
}
${M} :where(.sx-mkt-filter:is(:hover, :focus-visible)) { color:#fff; }
${M} :where(.sx-mkt-filter[aria-pressed="true"]) { color:var(--mk-lamp); border-bottom-color:var(--mk-lamp); }
${M} :where(.sx-mkt-search) {
  box-sizing:border-box; justify-self:stretch; height:38px; margin:0 20px; padding:0 10px; background:rgb(243 234 214 / .07); border:0;
  border-bottom:2px solid rgb(243 234 214 / .3); border-radius:0; box-shadow:none; font:500 15px/1 var(--mk-read); letter-spacing:0; color:var(--mk-ink);
}
${M} :where(.sx-mkt-search)::placeholder { color:var(--mk-dim); opacity:1; }
${M} :where(.sx-mkt-search:focus) { border-bottom-color:var(--mk-lamp); outline:none; }

/* the list starts and ends on a whole row; what it leaves is said under it */
${M} :where(.sx-mkt-browser__rail) {
  align-self:start; max-height:100%; max-height:calc(var(--mk-head) + round(down, 100% - var(--mk-head), var(--mk-row)));
  overflow:hidden auto; overscroll-behavior:contain; scrollbar-width:thin; scroll-padding-top:var(--mk-head); scroll-snap-type:y mandatory;
}
${M} :where(.sx-mkt-table) { width:100%; table-layout:fixed; border-collapse:collapse; border-spacing:0; }
${M} :where(.sx-mkt-table th) {
  position:sticky; top:0; z-index:2; box-sizing:border-box; height:var(--mk-head); padding:0 0 0 8px; background:rgb(10 12 15); border:0; box-shadow:inset 0 -1px 0 var(--mk-rule);
  font:600 14px/1.2 var(--mk-read); letter-spacing:0; text-align:right; text-transform:none; white-space:nowrap; color:var(--mk-dim);
}
${M} :where(.sx-mkt-table th:nth-child(1)) { padding-left:20px; text-align:left; }
${M} :where(.sx-mkt-table th:is(:nth-child(2), :nth-child(3))) { width:clamp(56px, 4.6vw, 88px); }
${M} :where(.sx-mkt-table th:nth-child(4)) { width:clamp(84px, 6.4vw, 112px); padding-right:20px; }
${M} :where(.sx-mkt-unit) { opacity:.72; }
${M} :where(.sx-mkt-row) { height:var(--mk-row); scroll-snap-align:start; cursor:pointer; }
${M} :where(.sx-mkt-row td) {
  box-sizing:border-box; height:var(--mk-row); padding:0 0 0 8px; background:none; border:0; border-bottom:1px solid var(--mk-rule);
  font:500 15px/1.2 var(--mk-read); letter-spacing:0; text-align:right; white-space:nowrap; vertical-align:middle; color:var(--mk-dim);
}
${M} :where(.sx-mkt-row td:last-child) { padding-right:20px; }
${M} :where(.sx-mkt-row > .sx-mkt-row__price) { font-weight:700; color:var(--mk-ink); }
${M} :where(.sx-mkt-row > .is-good) { font-weight:700; color:var(--mk-good); }
${M} :where(.sx-mkt-row > .is-bad) { font-weight:700; color:var(--mk-bad); }
${M} :where(.sx-mkt-row > .sx-mkt-row__name) { position:relative; padding-left:20px; overflow:hidden; text-align:left; }
${M} :where(.sx-mkt-row__name > *) { vertical-align:middle; }
${M} :where(.sx-mkt-row__commodity) { display:inline-block; }
${M} :where(.sx-mkt-row__thumb) { --sf-thumb-size:24px; width:24px; height:24px; vertical-align:middle; }
${M} :where(.sx-mkt-row__name svg) { width:24px; height:24px; }
${M} :where(.sx-mkt-row__text) { display:inline-block; box-sizing:border-box; width:calc(100% - 24px); padding-left:9px; }
${M} :where(.sx-mkt-row__text > *) { display:block; overflow:hidden; text-overflow:ellipsis; }
${M} :where(.sx-mkt-row__title) { font:600 15px/1.2 var(--mk-read); color:var(--mk-ink); }
${M} :where(.sx-mkt-row__flag) { color:var(--mk-lamp); }
${M} :where(.sx-mkt-row__under) { font:500 14px/1.15 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt-row__under > * + *) { margin-left:8px; }
${M} :where(.sx-mkt-row__profit) { color:var(--mk-good); }
${M} :where(.sx-mkt-row:hover td) { background:rgb(243 234 214 / .08); }
/* the good you picked is lit, and so is everything printed on it */
${M} :where(.sx-mkt-row[aria-selected="true"] td) { background:var(--mk-lamp); border-bottom-color:var(--mk-lamp); color:var(--mk-dark); }
${M} :where(.sx-mkt-row[aria-selected="true"] td *) { color:var(--mk-dark); }
/* the row the keys or the pad stand on: a frame inside its own edge, never cut by the list's */
${M} :where(.sx-mkt-row:focus-visible) { outline:3px solid #fff6dc; outline-offset:-3px; }
${M} :where(.sx-mkt-row[aria-selected="true"]:focus-visible) { outline-color:var(--mk-dark) !important; outline-offset:-6px; }
${M} :where(.sx-mkt-browser__empty) { padding:14px 20px; font:500 15px/1.4 var(--mk-read); color:var(--mk-dim); }
${M} :where(.orr-extent:not(.orr-extent--foot), .sx-mkt__stage > .orr-extent) { display:none; }
${M} :where(.sx-mkt-browser__rail + .orr-extent--foot) { position:static; justify-self:end; margin:0 20px 0 0; }
${M} :where(.sx-mkt-browser__rail:not([data-overflow="1"]) + .orr-extent--foot) { display:none; }

/* ==== the good you picked: the words, the ticket and its two keys share one column of the plate ==== */
${M} :where(.sx-mkt__stage) {
  grid-area:auto; position:relative; box-sizing:border-box; display:grid; align-content:start; align-items:start; min-width:0; min-height:0; height:auto;
  grid-template-columns:minmax(0, 1.22fr) minmax(236px, 1fr); grid-template-rows:none; grid-auto-rows:max-content;
  grid-template-areas:"dealer dealer" "lot lot" "terms qty" "terms total" "note note" "keys keys" "offer offer" "more more";
  gap:clamp(9px, 1.5vh, 20px) clamp(18px, 2.2vw, 40px); margin:0; padding:clamp(14px, 2vh, 26px) var(--mk-pad) 0; overflow:hidden auto; scrollbar-width:thin;
  background:var(--mk-plate); border:0; border-radius:0; box-shadow:0 18px 40px rgb(0 0 0 / .45);
}
${M} :where(.sx-mkt__console, .sx-mkt__trade, .sx-trade) { display:contents; }
${M} :where(.sx-mkt__dealer:empty, .sx-mkt__decision:empty, .sx-mkt__surveys:empty, .sx-mkt__more:not(:has(.sx-route-row))) { display:none; }

${M} :where(.sx-mkt__dealer) { grid-area:dealer; display:flex; align-items:center; gap:16px; min-width:0; }
${M} :where(.sx-mkt__dealer img) { flex:none; width:clamp(64px, 6.6vw, 124px); aspect-ratio:1; object-fit:cover; border-left:3px solid var(--mk-lamp); }
${M} :where(.sx-mkt__dealer b) { display:block; font:400 15px/1.2 var(--dp-face-stencil); text-transform:uppercase; color:var(--mk-lamp); }
${M} :where(.sx-mkt__dealer p) { margin-top:5px; font:600 clamp(16px, 1.5vw, 24px)/1.25 var(--mk-read); color:var(--mk-ink); }

${M} :where(.sx-mkt__analysis) { grid-area:lot; display:block; min-width:0; min-height:0; padding:0; overflow:visible; }
${M} :where(.sx-mkt__quote) { display:grid; grid-template-columns:auto minmax(0, 1fr) auto; align-items:center; gap:6px 20px; min-width:0; }
${M} :where(.sx-mkt__quote > *) { grid-column:1 / -1; min-width:0; }
${M} :where(.sx-mkt__quote > .sx-mkt__specimen) { grid-area:1 / 1 / 3 / 2; width:clamp(76px, 7.4vw, 128px); aspect-ratio:1; background:none; border:0; box-shadow:none; }
${M} :where(.sx-mkt__specimen .sf-thumb) {
  --sf-thumb-size:100%; display:grid; place-items:center; box-sizing:border-box; width:100%; height:100%; border:0; border-radius:0; box-shadow:none;
  background:radial-gradient(circle at 50% 38%, rgb(247 184 61 / .24), rgb(243 234 214 / .05) 70%);
}
${M} :where(.sx-mkt__specimen .sf-thumb__img) { width:88%; height:88%; }
${M} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { grid-area:1 / 2; align-self:end; font:600 15px/1.2 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt__quote > .sx-mkt-title) {
  grid-area:2 / 2; align-self:start; font:400 clamp(28px, 3.3vw, 56px)/.94 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:0;
  text-transform:uppercase; overflow-wrap:break-word; color:var(--mk-ink);
}
${M} :where(.sx-mkt-title .sf-entity-link) { padding:0; font:inherit; text-transform:inherit; text-decoration:none; color:inherit; }
${M} :where(.sx-mkt-title .sf-entity-link:hover) { text-decoration:underline 2px var(--mk-lamp); text-underline-offset:6px; }
/* the price is the biggest thing on the plate, and it says what it is a price for */
${M} :where(.sx-mkt__quote > .sx-mkt__hero) { grid-area:1 / 3 / 3 / 4; text-align:right; }
${M} :where(.sx-mkt__price) { font:400 clamp(42px, 5vw, 88px)/.9 var(--dp-face-stencil); color:var(--mk-lamp); white-space:nowrap; }
${M} :where(.sx-mkt__unit) { margin-top:4px; font:600 15px/1.2 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt__hero--na .sx-mkt__price) { font-size:clamp(20px, 1.8vw, 30px); color:var(--mk-dim); }
${M} :where(.sx-mkt__stage :is(.is-bad, .is-loss)) { color:var(--mk-bad); }
${M} :where(.sx-mkt__stage .is-lit) { color:var(--mk-lamp); }
${M} :where(.sx-mkt__stage :is(.is-good, .is-gain)) { color:var(--mk-good); }
${M} :where(.sx-mkt-tracked, .sx-mkt-disposition) { padding:8px 12px; background:rgb(247 184 61 / .1); box-shadow:inset 4px 0 0 var(--mk-lamp); font:500 15px/1.4 var(--mk-read); color:var(--mk-ink); }

/* what this dock's price has done: opened by the pilot who wants it */
${M} :where(summary) { width:max-content; max-width:100%; padding:6px 0; font:700 15px/1.2 var(--mk-read); letter-spacing:0; text-transform:none; color:var(--mk-dim); cursor:pointer; }
${M} :where(summary:is(:hover, :focus-visible)) { color:#fff; }
${M} :where(details:not([open]) > :not(summary)) { display:none; }
${M} :where(.sx-market-history p) { margin:0 0 6px; font:500 15px/1.4 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-market-history .sx-mkt-cause) { color:var(--mk-ink); }
/* the analyst's words left the screen; the pages that check the figures still read them */
${M} :where(.sx-mkt-drivers, .sx-market-history .sx-mkt-essay, .sx-market-history .sx-mkt-cone-read, .sx-market-history .sx-mkt-chart-key, .sx-mkt-readouts, .so-trade-breakdown, .so-route-disclosure:has(> .sx-mkt__pulse), .sx-adboard) { display:none; }
${M} :where(.sx-mkt-chain__flow)::after { content:". "; }
${M} :where(.sx-mkt-instrument) { margin:10px 0 14px; padding:0 74px 0 44px; }
${M} :where(.sx-mkt-instrument__plot) { position:relative; height:clamp(88px, 13vh, 170px); background:rgb(243 234 214 / .045); border-bottom:2px solid rgb(243 234 214 / .24); }
${M} :where(.sx-mkt-instrument__plot:focus-visible) { outline:2px solid var(--mk-lamp); outline-offset:3px; }
${M} :where(.sx-mkt-chart) { position:absolute; inset:0; display:block; width:100%; height:100%; overflow:visible; }
${M} :where(.sx-mkt-avg) { stroke:rgb(243 234 214 / .42); stroke-width:1; }
${M} :where(.of-chart-area) { fill:rgb(247 184 61 / .1); stroke:none; }
${M} :where(.sx-mkt-line) { fill:none; stroke:var(--mk-lamp); stroke-width:2; }
${M} :where(.sx-mkt-now) { stroke:rgb(243 234 214 / .3); stroke-width:1; }
${M} :where(.sx-mkt-cone) { fill:rgb(243 234 214 / .09); stroke:none; }
${M} :where(.sx-mkt-forecast) { stroke:rgb(243 234 214 / .6); stroke-width:1.5; }
${M} :where(.sx-mkt-instrument__y, .sx-mkt-instrument__avg, .sx-mkt-instrument__tick) { position:absolute; font:500 14px/1 var(--mk-read); white-space:nowrap; color:var(--mk-dim); transform:translateY(-50%); }
${M} :where(.sx-mkt-instrument__y) { right:calc(100% + 8px); }
${M} :where(.sx-mkt-instrument__y--max) { top:7px; }
${M} :where(.sx-mkt-instrument__y--min) { top:calc(100% - 7px); }
${M} :where(.sx-mkt-instrument__avg) { left:8px; margin-top:-10px; }
${M} :where(.sx-mkt-instrument__tick) { left:calc(100% + 8px); color:var(--mk-ink); }
${M} :where(.sx-mkt-instrument__tick--buy) { margin-top:-8px; }
${M} :where(.sx-mkt-instrument__tick--sell) { margin-top:8px; }
${M} :where(.sx-mkt-instrument__dot) { position:absolute; width:8px; height:8px; margin:-4px 0 0 -4px; border-radius:50%; background:#fff; }
${M} :where(.sx-mkt-instrument__cursor) { position:absolute; inset:0; pointer-events:none; }
${M} :where(.sx-mkt-instrument__cursor > i) { position:absolute; top:0; bottom:0; left:var(--cx, 0%); width:1px; background:rgb(255 255 255 / .5); }
${M} :where(.sx-mkt-instrument__cursor > b) { position:absolute; left:calc(var(--cx, 0%) + 10px); top:4px; padding:4px 8px; background:rgb(8 10 13); font:600 14px/1.2 var(--mk-read); white-space:nowrap; }
${M} :where(.sx-mkt-instrument__cursor.is-left > b) { left:auto; right:calc(100% - var(--cx, 0%) + 10px); }
${M} :where(.sx-mkt-instrument__live) { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }

/* the wash's receipt, the pilot's trading skills, and a survey this dock will buy */
${M} :where(.sx-mkt__surveys) { display:grid; gap:8px; margin-bottom:10px; }
${M} :where(.sx-mkt-survey) { padding:9px 14px; background:none; border:2px solid rgb(243 234 214 / .4); border-radius:0; font:700 15px/1.3 var(--mk-read); text-align:left; text-transform:none; color:var(--mk-ink); cursor:pointer; }
${M} :where(.sx-mkt-survey:is(:hover, :focus-visible)) { background:var(--mk-ink); color:var(--mk-dark); }
${M} :where(.sx-mkt-skill) { font:600 14px/1.5 var(--mk-read); }
${M} :where(.sx-mkt-ledger__k) { margin:6px 0 2px; font:600 14px/1.3 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-kv) { display:flex; justify-content:space-between; gap:6px 16px; padding:5px 0; border-top:1px solid var(--mk-rule); font:500 15px/1.35 var(--mk-read); }

/* ==== the ticket ==== */
${M} :where(.sx-mkt-terms) { grid-area:terms; min-width:0; border-bottom:1px solid var(--mk-rule); }
${M} :where(.sx-mkt-term) { display:grid; grid-template-columns:clamp(78px, 6.6vw, 112px) minmax(0, 1fr); align-items:baseline; gap:0 12px; padding:clamp(6px, 1vh, 12px) 0; border-top:1px solid var(--mk-rule); }
${M} :where(.sx-mkt-term__k) { font:500 15px/1.3 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt-term__v) { display:block; min-width:0; font:650 clamp(15px, 1.15vw, 20px)/1.3 var(--mk-read); color:var(--mk-ink); }
${M} :where(.sx-mkt-term__v b) { font-weight:700; color:var(--mk-lamp); white-space:nowrap; }
${M} :where(.sx-mkt-term__sub) { font:500 14px/1.3 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt-term.is-gain .sx-mkt-term__v) { color:var(--mk-good); }
${M} :where(.sx-mkt-term.is-loss .sx-mkt-term__v) { color:var(--mk-bad); }
${M} :where(.sx-mkt-term__n) { white-space:nowrap; }
/* the hold, a tooth to a slot: full, taken by this trade, freed by it */
${M} :where(.sx-mkt-pips) { display:inline-flex; gap:2px; margin-right:9px; vertical-align:-1px; }
${M} :where(.sx-mkt-pips i) { width:8px; height:14px; background:rgb(243 234 214 / .16); }
${M} :where(.sx-mkt-pips i.is-full) { background:rgb(243 234 214 / .72); }
${M} :where(.sx-mkt-pips i.is-new) { background:var(--mk-lamp); }
${M} :where(.sx-mkt-pips i.is-freed) { background:none; box-shadow:inset 0 0 0 1px var(--mk-good); }

${M} :where(.sx-qty) { grid-area:qty; display:grid; grid-template-columns:42px minmax(48px, 1fr) 42px minmax(58px, auto); gap:6px; min-width:0; }
${M} :where(.sx-qty__k) { grid-column:1 / -1; font:500 15px/1.2 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-qty__b, .sx-qty__max) {
  height:42px; min-height:0; margin:0; padding:0 10px; background:rgb(243 234 214 / .08); border:2px solid rgb(243 234 214 / .34); border-radius:0; box-shadow:none;
  font:700 15px/1 var(--mk-read); letter-spacing:0; text-transform:none; white-space:nowrap; color:var(--mk-ink); cursor:pointer;
}
${M} :where(.sx-qty__b) { padding:0; font-size:22px; }
${M} :where(:is(.sx-qty__b, .sx-qty__max):is(:hover, :focus-visible)) { background:var(--mk-ink); color:var(--mk-dark); }
${M} :where(.sx-trade__repeat) { grid-column:1 / -1; }
${M} :where(.sx-qty__in) {
  box-sizing:border-box; width:100%; height:42px; padding:0 6px; background:rgb(243 234 214 / .05); border:2px solid rgb(243 234 214 / .34); border-radius:0; box-shadow:none;
  font:400 21px/1 var(--dp-face-stencil); text-align:center; color:var(--mk-ink); cursor:ew-resize;
}
${M} :where(.sx-qty__in:focus) { border-color:var(--mk-lamp); outline:none; }

${M} :where(.so-trade-total) { grid-area:total; align-self:end; display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:0 14px; padding-bottom:clamp(2px, .8vh, 10px); }
${M} :where(.so-trade-total > span) { font:500 15px/1.2 var(--mk-read); color:var(--mk-dim); }
${M} :where(.so-trade-total > strong) { font:400 clamp(26px, 2.3vw, 38px)/1.05 var(--dp-face-stencil); white-space:nowrap; color:var(--mk-ink); }

${M} :where(.sx-trade__note) { grid-area:note; padding:8px 12px; background:rgb(247 184 61 / .1); box-shadow:inset 4px 0 0 var(--mk-lamp); font:600 15px/1.4 var(--mk-read); color:var(--mk-ink); }
${M} :where(.sx-trade__usemax) { margin-left:6px; padding:0; background:none; border:0; border-bottom:2px solid var(--mk-lamp); font:700 15px/1.2 var(--mk-read); text-transform:none; color:var(--mk-lamp); cursor:pointer; }

/* Buy and Sell stand at the plate's foot, whatever scrolls behind them */
${M} :where(.sx-trade__words) {
  grid-area:keys; position:sticky; bottom:0; z-index:3; display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); gap:14px;
  margin:0 calc(var(--mk-pad) * -1); padding:2px var(--mk-pad) clamp(12px, 1.8vh, 22px); background:rgb(9 11 14);
}
${M} :where(.sx-trade__words > li) { display:block; min-width:0; }
${M} :where(.sx-trade__go) {
  box-sizing:border-box; justify-content:center; width:100%; height:clamp(48px, 6.7vh, 74px) !important; min-height:0 !important; margin:0; padding:0 16px; border-radius:2px;
  background:none; border:2px solid rgb(243 234 214 / .4); box-shadow:none; font:400 22px/1 var(--dp-face-stencil); font-size:clamp(20px, 1.9vw, 32px) !important;
  letter-spacing:0; text-transform:uppercase !important; text-align:center; color:var(--mk-ink); cursor:pointer;
}
${M} :where(.sx-trade__go.orr-lampkey) { font-family:var(--dp-face-stencil) !important; font-variation-settings:normal !important; font-stretch:normal !important; }
${M} :where(.sx-trade__go .orr-lampkey__rim) { display:none; }
${M} :where(.sx-trade__go:disabled) { cursor:not-allowed; }
${M} :where(.sx-trade__go:not(.orr-lampkey):is(:hover, :focus-visible)) { background:var(--mk-ink); color:var(--mk-dark); }
${M} :where(.sx-trade-empty) { grid-area:note; font:500 15px/1.4 var(--mk-read); color:var(--mk-dim); }

/* a choice the dock puts to you, and the runs worth taking from here */
${M} :where(.sx-mkt__decision) { grid-area:offer; display:grid; gap:12px; padding-bottom:12px; }
${M} :where(.sx-decision > p) { margin:0 0 8px; font:500 15px/1.4 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-decision__opt) { display:block; box-sizing:border-box; width:100%; min-height:0; margin:0 0 8px; padding:9px 14px; background:none; border:2px solid rgb(243 234 214 / .34); border-radius:0; box-shadow:none; text-align:left; text-transform:none; color:var(--mk-ink); cursor:pointer; }
${M} :where(.sx-decision__opt:is(:hover, :focus-visible)) { background:rgb(243 234 214 / .1); border-color:var(--mk-ink); }
${M} :where(.sx-decision__opt .k-row__name) { display:block; font:650 15px/1.3 var(--mk-read); color:var(--mk-ink); }
${M} :where(.sx-decision__opt .k-row__sub) { display:block; font:500 14px/1.4 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-mkt__more) { grid-area:more; min-width:0; padding-bottom:14px; }
${M} :where(.sx-route-row) { display:grid; grid-template-columns:minmax(0, 1fr) max-content max-content; align-items:center; gap:4px 14px; padding:9px 0; border-top:1px solid var(--mk-rule); }
${M} :where(.sx-route-row__body) { display:grid; justify-items:start; gap:3px; min-width:0; }
${M} :where(.sx-route-row__t) { font:650 15px/1.3 var(--mk-read); }
${M} :where(.sx-route-row__t .sf-entity-link) { padding:0; font:inherit; text-decoration:none; color:inherit; }
${M} :where(.sx-route-row__sub) { font:500 14px/1.4 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sx-route-row__s) { font:400 20px/1 var(--dp-face-stencil); white-space:nowrap; }
${M} :where(.sx-route-row__key) { min-height:34px; padding:0 12px; background:none; border:2px solid rgb(243 234 214 / .34); border-radius:0; font:700 14px/1 var(--mk-read); letter-spacing:0; text-transform:none; white-space:nowrap; color:var(--mk-ink); cursor:pointer; }
${M} :where(.sx-route-row__key:is(:hover, :focus-visible)) { background:var(--mk-ink); color:var(--mk-dark); }

/* nothing here to trade, or the lot has gone */
${M} :where(.sf-state) { grid-column:1 / -1; display:block; padding:0; background:none; border:0; }
${M} :where(.sf-state__glyph, .sf-state__word) { display:none; }
${M} :where(.sf-state__head) { margin:0 0 8px; font:400 clamp(20px, 1.7vw, 30px)/1.1 var(--dp-face-stencil); letter-spacing:0; text-transform:uppercase; color:var(--mk-ink); }
${M} :where(.sf-state__fills) { margin:0 0 14px; max-width:52ch; font:500 15px/1.5 var(--mk-read); color:var(--mk-dim); }
${M} :where(.sf-state__verb) { min-height:44px; padding:0 20px; background:none; border:2px solid rgb(243 234 214 / .42); border-radius:0; font:700 15px/1 var(--mk-read); text-transform:none; color:var(--mk-ink); cursor:pointer; }
${M} :where(.sf-state__verb:is(:hover, :focus-visible)) { background:var(--mk-ink); color:var(--mk-dark); }

/* ==== arrival: the list and the good settle in; a price tick replays nothing ==== */
@keyframes sf-mkt-row-in { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
@keyframes sf-mkt-quote-in { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:none; } }
${M} :where(.sx-mkt-row) { animation:sf-mkt-row-in .3s var(--dp-ease-out, ease-out) backwards; animation-delay:calc(min(var(--sf-i, 0), 12) * 20ms); }
${M} :where(.sx-mkt__quote.is-arriving > *, .sx-mkt__decision.is-arriving > *) { animation:sf-mkt-quote-in .34s var(--dp-ease-out, ease-out) backwards; }
:where(html.sf-reduce-motion) ${M} :where(.sx-mkt-row, .sx-mkt__quote > *, .sx-mkt__decision > *) { animation:none; }

/* ==== a short window: the trader steps back so the ticket stands above the keys ==== */
@media (max-height:639px) {
  ${D} :where(.sx-mkt__dealer) { display:none; }
  ${D} :where(.sx-mkt__quote > .sx-mkt__specimen) { width:62px; }
  ${D} :where(.sx-mkt__price) { font-size:42px; }
}
/* ==== a small window: the ticket's answers run the width, the amount and the total share a line ==== */
@media (max-width:1099px) {
  ${D} :where(.sx-mkt__stage) { grid-template-columns:minmax(0, 1.3fr) minmax(0, 1fr); grid-template-areas:"dealer dealer" "lot lot" "terms terms" "qty total" "note note" "keys keys" "offer offer" "more more"; }
  ${D} :where(.so-trade-total) { flex-direction:column; align-items:flex-end; }
  ${D} :where(.sx-mkt__quote) { column-gap:14px; }
}
/* ==== a window hardly taller than a hand: the goods keep three rows, the ticket scrolls behind its two keys ==== */
/* The intermediate split view can surrender thumbnails before truncating
   the goods the player is choosing. Keep the large image on the quote. */
@media (min-width:761px) and (max-width:959px) {
  ${D} { grid-template-columns:minmax(0,46fr) minmax(0,54fr); }
  ${D} :where(.sx-mkt-row__name > :not(.sx-mkt-row__text)) { display:none; }
  ${D} :where(.sx-mkt-row__text) { width:100%; padding-left:0; }
  ${D} :where(.sx-mkt-row__text > *) { display:block; white-space:normal; font-size:14px; line-height:1.12; }
  ${D} :where(.sx-mkt-browser__filters) { gap:4px 12px; }
  ${D} :where(.sx-mkt__list) { padding-inline:0; }
}
@media (min-width:761px) and (max-height:540px) {
  ${D} { grid-template-columns:minmax(0, 46fr) minmax(0, 54fr); }
  ${D} :where(.sx-mkt__list) { padding:6px 0; }
  ${D} :where(.sx-mkt-row__name > :not(.sx-mkt-row__text)) { display:none; }
  ${D} :where(.sx-mkt-row__text) { width:100%; padding-left:0; }
  ${D} :where(.sx-mkt-browser) { grid-template-rows:auto minmax(0, 1fr); gap:6px; }
  ${D} :where(.sx-mkt-browser__filters) { flex-wrap:nowrap; overflow:auto hidden; scrollbar-width:none; }
  ${D} :where(.sx-mkt-search, .sx-mkt-browser__rail + .orr-extent--foot) { display:none; }
  ${D} :where(.sx-mkt__stage) { grid-template-columns:minmax(0, 1fr) auto; grid-template-areas:"lot lot" "qty total" "note note" "terms terms" "keys keys" "offer offer" "more more"; gap:6px 16px; padding-top:8px; }
  ${D} :where(.sx-market-history, .sx-qty__k) { display:none; }
  ${D} :where(.sx-qty) { grid-template-columns:38px minmax(44px, 1fr) 38px auto; }
  ${D} :where(.sx-qty__b, .sx-qty__max, .sx-qty__in) { height:36px; }
  ${D} :where(.so-trade-total) { align-self:center; padding:0; }
  ${D} :where(.so-trade-total > strong) { font-size:20px; }
  ${D} :where(.sx-mkt__quote > .sx-mkt__specimen) { width:52px; }
  ${D} :where(.sx-mkt__quote > .sx-mkt-title) { font-size:24px; }
  ${D} :where(.sx-mkt__price) { font-size:36px; }
  ${D} :where(.sx-mkt-term) { padding-block:4px; }
  ${D} :where(.sx-trade__words) { padding-bottom:8px; }
  ${D} :where(.sx-trade__go) { height:44px !important; }
}
/* ==== a narrow window: the list over the ticket, one scroll ==== */
@media (max-width:760px) {
  ${D} { display:block; overflow:hidden auto; }
  ${D} :where(.sx-mkt__list) { margin-bottom:14px; }
  ${D} :where(.sx-mkt-browser) { height:auto; }
  ${D} :where(.sx-mkt-browser__rail) { max-height:calc(var(--mk-head) + 4 * var(--mk-row)); }
  ${D} :where(.sx-mkt__stage) { overflow:visible; }
}

/* ==== a phone: the shell's body is the one scroll, a list of a few rows stands over the ticket, the keys ride its foot ==== */
${PHONE} {
  ${P} { --mk-row:46px; --mk-pad:14px; display:flex; flex-direction:column; gap:10px; height:auto; overflow:visible; }
  ${P} :where(.sx-mkt__list, .sx-mkt__stage) { flex:none; align-self:stretch; height:auto; max-height:none; overflow:visible; box-shadow:none; }
  ${P} :where(.sx-mkt__list) { padding:8px 0; }
  ${P} :where(.sx-mkt-browser) { height:auto; gap:6px; }
  ${P} :where(.sx-mkt-browser__filters) { flex-wrap:nowrap; gap:0 18px; padding:0 14px; overflow:auto hidden; scrollbar-width:none; }
  ${P} :where(.sx-mkt-filter) { min-height:44px; }
  ${P} :where(.sx-mkt-search) { height:44px; margin:0 14px; font-size:16px; }
  ${P} :where(.sx-mkt-browser__rail) { max-height:calc(var(--mk-head) + 4 * var(--mk-row)); }
  ${P} :where(.sx-mkt-table th:nth-child(1), .sx-mkt-row > .sx-mkt-row__name) { padding-left:14px; }
  ${P} :where(.sx-mkt-table th:nth-child(4), .sx-mkt-row td:last-child) { padding-right:14px; }
  ${P} :where(.sx-mkt-table th:is(:nth-child(2), :nth-child(3))) { width:52px; }
  ${P} :where(.sx-mkt-table th:nth-child(4)) { width:80px; }
  ${P} :where(.sx-mkt__stage) { grid-template-columns:minmax(0, 1fr); grid-template-areas:"lot" "qty" "total" "terms" "note" "keys" "offer" "more"; gap:10px; padding-top:10px; }
  ${P} :where(.sx-mkt__dealer) { display:none; }
  ${P} :where(.sx-mkt__quote) { column-gap:12px; }
  ${P} :where(.sx-mkt__quote > .sx-mkt__specimen) { width:60px; }
  ${P} :where(.sx-mkt__quote > .sx-mkt-title) { font-size:26px; }
  ${P} :where(.sx-mkt__price) { font-size:42px; }
  ${P} :where(.sx-qty) { grid-template-columns:48px minmax(56px, 1fr) 48px minmax(72px, auto); }
  ${P} :where(.sx-qty__k) { display:none; }
  ${P} :where(.sx-qty__b, .sx-qty__max, .sx-qty__in) { height:46px; }
  ${P} :where(.sx-trade__words) { gap:10px; padding-block:6px 10px; }
  ${P} :where(.sx-trade__go) { height:48px !important; }
  ${P} :where(summary, .sx-route-row__key, .sx-trade__usemax) { min-height:44px; }
  ${P} :where(summary) { display:flex; align-items:center; box-sizing:border-box; }
}
/* on its side the phone sets them beside each other: the list waits while the ticket scrolls */
@media (orientation:landscape) and (min-width:640px) and (max-height:540px) {
  ${P} { display:grid; grid-template-columns:minmax(280px, 42%) minmax(0, 1fr); grid-template-rows:auto; align-items:start; }
  ${P} :where(.sx-mkt__list) { position:sticky; top:0; padding:0 0 4px; }
  ${P} :where(.sx-mkt-browser) { gap:2px; }
  ${P} :where(.sx-mkt-browser__filters) {
    padding-inline:9px 24px; scroll-padding-inline:9px 24px; scroll-snap-type:x proximity;
    mask-image:linear-gradient(90deg,black calc(100% - 22px),transparent);
  }
  ${P} :where(.sx-mkt-filter) { scroll-snap-align:start; }
  /* Keep the quote's full illustration. In the order book those 32px belong to the name. */
  ${P} :where(.sx-mkt-row__name > :not(.sx-mkt-row__text)) { display:none; }
  ${P} :where(.sx-mkt-row__text) { width:100%; padding-left:0; }
  ${P} :where(.sx-mkt-row__text > *) {
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; white-space:normal;
    line-height:1.14; font-size:14px;
  }
  ${P} :where(.sx-mkt-table th:nth-child(1), .sx-mkt-row > .sx-mkt-row__name) { padding-left:9px; }
  ${P} :where(.sx-mkt-table th:nth-child(4), .sx-mkt-row td:last-child) { padding-right:8px; }
  ${P} :where(.sx-mkt-table th:nth-child(4)) { width:72px; }
  ${P} :where(.sx-mkt-table th:is(:nth-child(2), :nth-child(3))) { width:48px; }
  ${P} :where(.sx-mkt-table th) { padding-left:3px; font-size:13px; }

  ${P} :where(.sx-mkt-search) { display:none; }
  ${P} :where(.sx-mkt-browser__rail) { max-height:calc(var(--mk-head) + 3 * var(--mk-row)); }
  /* how many to trade comes before the small print, above the keys; the price history waits for the phone upright */
  ${P} :where(.sx-mkt__stage) { grid-template-columns:minmax(0, 1fr) auto; grid-template-areas:"lot lot" "qty total" "note note" "terms terms" "keys keys" "offer offer" "more more"; padding-top:10px; gap:6px 16px; }
  ${P} :where(.sx-market-history) { display:none; }
  ${P} :where(.so-trade-total) { flex-direction:column; align-items:flex-end; align-self:center; padding:0; }
  ${P} :where(.so-trade-total > strong) { font-size:22px; }
  ${P} :where(.sx-mkt__quote > .sx-mkt-title) { font-size:22px; }
  ${P} :where(.sx-mkt__price) { font-size:36px; }
  ${P} :where(.sx-mkt-term) { padding-block:4px; }
}
`) + `
@media (orientation:landscape) and (min-width:640px) and (max-width:759px) and (max-height:540px) {
  ${P} { column-gap:12px; }
  ${P} :where(.sx-mkt__stage) { column-gap:6px; padding-inline:6px; }
  ${P} :where(.sx-mkt__quote) { column-gap:6px; row-gap:3px; }
  ${P} :where(.sx-mkt__quote > .sx-mkt__specimen) { width:44px; }
  ${P} :where(.sx-mkt__quote > .sx-mkt-title) { font-size:18px; line-height:1.04; }
  ${P} :where(.sx-mkt__quote > .sx-mkt-cat-inline) { font-size:13px; }
  ${P} :where(.sx-mkt__price) { font-size:28px; }
  ${P} :where(.sx-qty) { grid-template-columns:44px minmax(44px,1fr) 44px 50px; gap:4px; }
  ${P} :where(.sx-qty > *) { min-width:0; }
  ${P} :where(.so-trade-total > strong) { font-size:18px; }
  ${P} :where(.sx-mkt-browser__rail) { max-height:calc(var(--mk-head) + 2 * var(--mk-row)); }
  ${P} :where(.sx-qty__b, .sx-qty__max) { padding-inline:4px; }
  ${P} :where(.sx-mkt-table th:nth-child(4)) { width:65px; }
}
/* On a shallow ticket put the order beside its total before scrolling into trade notes. */
@media (orientation:landscape) and (max-height:490px) and (min-width:640px) {
  ${M} :where(.sx-mkt__stage) {
    grid-template-areas:"lot lot" "qty total" "note note" "keys keys" "terms terms" "offer offer" "more more";
    row-gap:4px; padding-top:5px; scroll-padding-bottom:60px;
  }
  ${M} :where(.sx-trade__words) { padding-block:5px; gap:8px; border-top:1px solid var(--mk-rule); }
  ${M} :where(.sx-trade__go) { min-height:44px; }
}
/* one stroke from the traded row to the count that changed; it is drawn over the whole station (stationApp.js) */
#screens .orr-mkt-stroke { position:absolute; z-index:5; height:2px; margin:0; background:#ffd98c; transform-origin:0 50%; pointer-events:none; }
`;

export function injectStationMarketLayouts(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
