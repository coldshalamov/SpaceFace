// Shipworks-only composition rules (the station dock host) that the shared sheet
// (`src/ui/orrery/shipworksLayouts.js`) does not carry. That sheet is read by THE SHIP screen
// too (ship/shipScreen.js shares the stage), so dock-only refinements live here rather than
// growing the shared file. Same scope key, one style block, injected once.
import { ensureStyle } from '../kit/style.js';

import { KEY, QUIET } from './houseParts.js';

const STYLE_ID = 'sf-orrery-station-shipworks';
// The shared sheet's own scope: the station berth's shipworks panel only.
const W = 'html body #screens > .sx-berth.orr-station .sx-sw';
const BONE = '236 230 216';
// deeper than shipworksLayouts.js's same-shaped chooser head rules (W carries one #screens and no :root),
// so the chooser's two-line head wins without editing that file
const WX = 'html:root:root:root body #screens#screens > .sx-berth.orr-station .sx-sw';

const buildStyles = () => `
/* the Record ledger (the Record verb swaps it in for the band's detail): ten static readings on
   the band rows' hairline, at the condensed register the readouts ladder already uses — the
   kit's 34px interactive row token and its pointer cursor do not apply to a static reading */
${W} .sx-sw-record { margin-top:8px !important; }
${W} .sx-sw-record .sx-sw-band__label { margin:0 0 2px !important; }
${W} .sx-sw-record__grid { row-gap:0 !important; }
/* the stats column's kit rows are fixed-width flex: restore the two-ended ledger read
   (name left, figure right on the hairline) at the condensed register the readouts ladder
   already uses — the kit's 34px interactive row token and pointer cursor are not a reading */
${W} .sx-sw-record__grid .k-row { min-height:0 !important; padding:2px 0 !important; cursor:default; line-height:1.15;
  display:flex !important; justify-content:space-between !important; align-items:baseline !important; width:100% !important;
  column-gap:12px; border-top-color:rgb(${BONE} / .1); }
${W} .sx-sw-record__grid .k-row__name { flex:0 1 auto !important; letter-spacing:.12em !important; font-size: 12px !important; }
${W} .sx-sw-record__grid .k-row__num { flex:none !important; font-size: 12px !important; color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }
/* the open Record verb reads lit-bone against its rest .8, the way the mode words say which is open */
${W} .sx-sw-verb.is-active { color:rgb(248 244 234) !important; }
/* the roster column is a fixed ~236px rail at every window width, so the row's role line wraps
   against the flag column: condense it on the width axis and tracking (ORRERY §3.4's sanctioned
   squeeze — the 12px floor holds) so "STARTER SCOUT · T0" spends two lines, not three, between
   the tab words and the hero numeral's fixed seat */
${W} .sx-sw-row .k-row__sub { font-stretch:94%; font-variation-settings:"wdth" 94, "wght" 650 !important; letter-spacing:.09em !important; line-height:1.25 !important; }
${W} .sx-sw-row .sx-sw-row__flag { font-variation-settings:"wdth" 94, "wght" 650 !important; letter-spacing:.14em !important; }
/* hover and focus-visible lean the tick in and brighten the name; active press snaps tick to amber */
${W} .sx-sw-row:not(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true']):is(:hover, :focus-visible)::before {
  left:2px !important; width:11px !important; height:2px !important; background:rgb(${BONE} / .45) !important; box-shadow:0 0 8px rgb(${BONE} / .45) !important;
}
${W} .sx-sw-row:is(:hover, :focus-visible) .k-row__name { color:rgb(255 250 240) !important; text-shadow:0 0 10px rgb(255 250 236 / .3); }
${W} .sx-sw-row:active::before {
  background:var(--dp-hand, #f2b950) !important; box-shadow:0 0 8px rgb(242 185 80 / .55) !important;
}
/* fh2 first buy: the one row a new pilot can afford wears a quiet "Start here" tag in the
   metrics line — 12px, hand-lit bone-amber, no animation (the shared sheet owns the chip's
   shape; the dock host owns this emphasis) */
${W} .sx-modrow__chip.is-first-buy { font-size:12px !important; line-height:1.15; letter-spacing:.1em; color:var(--dp-hand, #f2b950) !important; animation:none !important; }


/* Fitted ranks share the Swarm face and pips, compact enough for the berth inspector.
   The panel is a section of the circuit plate like the Bomb rack block under it: no box of
   its own on the side card's ground, the band label's type scale, and the rack's 18px gap
   before the hull identity heading below it (that heading keeps margin:0 as the circuit's
   first child in station.css, so this margin is the whole separation). */
${W} .sx-rig-fit { margin:0 0 18px; padding:0; background:transparent; border:0; box-shadow:none; }
${W} .sx-rig-fit__heading { margin:0 0 6px; font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-rig-fit__cards { display:flex; flex-wrap:wrap; gap:6px; }
${W} .sx-rig-card { display:flex; align-items:center; gap:8px; padding:6px; min-width:150px; border:1px solid var(--pc); background:#20242c; color:#f6f4ee; cursor:default; animation:none; box-shadow:none; }
${W} .sx-rig-card:hover { transform:none; box-shadow:none; }
${W} .sx-rig-card .pc__art { width:48px; height:48px; margin:0; flex:none; }
${W} .sx-rig-card__body { display:flex; flex-direction:column; gap:4px; }
${W} .sx-rig-card .pc__name { font-size:14px; }
${W} .sx-rig-card .pc__pips { margin:0; }
${W} .sx-rig-card__rank { font-size:12px; color:#d4d7df; margin:0; }
${W} .sx-rig-fit__best { margin-top:10px; }
${W} .sx-rig-fit__best .sx-rig-fit__heading { margin:0 0 4px; }
${W} .sx-rig-fit__best .k-rows { margin:0; }
${W} .sx-rig-fit__best .k-row__sub { display:block; margin-top:2px; font-size:12px !important; line-height:1.25; color:rgb(${BONE} / .62) !important; }
${W} .sx-rig-fit__complete { font-size:12px; color:rgb(${BONE} / .62); margin:0; line-height:1.3; }
${WX}:not(.is-choosing) .sx-sw-circuit > :is(.sx-sw-circuit__identity,.sx-sw-circuit__legend,.sx-sw-circuit__flows,.sx-sw-circuit__core) { display:none !important; }
${WX} .sx-sw-stats-fold summary { padding:12px 0; min-height:44px; font-weight:700; cursor:pointer; }
@layer base {
${KEY(`${WX}:not(.is-choosing) .sx-rig-fit > .sx-rig-fit__open:first-child`)}
${QUIET(`${WX}.is-choosing .sx-rig-fit > .sx-rig-fit__open:first-child`)}
${WX} .sx-rig-fit__open { margin-bottom:10px !important; width:100% !important; min-height:44px !important; white-space:normal !important; }
${WX}:not(.is-choosing) .sx-rig-fit > .sx-rig-fit__open:first-child { min-height:50px !important; color:#110f0a !important; font:400 18px/1.1 var(--dp-face-stencil) !important; text-transform:uppercase !important; }
${QUIET(`${WX} .sx-sw-preset--save`)}
${WX} .sx-sw-preset--save::before { display:none !important; }
${WX} .sx-sw-preset--save > span { color:inherit !important; }
}
${W}.orr-sw--jig > .sx-sw__side > .sx-sw-circuit > .sx-rig-fit { display:block !important; }

/* A short stage shrinks the fit dial and stands its words down (the shared sheet); the same systems then
   read as a legend under it, in the arc's order: lit where a module is fitted (the stock drive counts),
   dim where the slot stands empty, the Hand's amber on the system being fitted. */
${W} .sx-sw-circuit__legend { display:none; }
@media (max-height:800px) {
  ${W} .sx-sw-circuit__legend { display:flex; flex-wrap:wrap; gap:3px 14px; margin:6px 0 0 !important; padding:0; list-style:none;
    font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:12px; letter-spacing:.12em; text-transform:uppercase; }
  ${W} .sx-sw-circuit__legend > li { display:flex; align-items:baseline; gap:5px; color:rgb(${BONE} / .48); }
  ${W} .sx-sw-circuit__legend > li.is-lit { color:rgb(248 244 234); }
  ${W} .sx-sw-circuit__legend > li.is-selected { color:var(--dp-hand, #f2b950); }
  ${W} .sx-sw-circuit__legend > li > .k-38 { font-size:12px; letter-spacing:.04em; text-transform:none; color:rgb(${BONE} / .5); }
}
/* The side card's folds. While its ranks and their keys outrun a short stage (726px of content in 539px at
   1280x720 with two rank keys on offer) the card scrolls, and its rim dissolves at whichever end has more
   beyond it — the flags are the roster rail's (shipworks.js syncSideFold). Before, the dial's legend was cut
   mid-glyph at the rim with nothing to say the column continued. The card is a plate, not a list: the fold is
   its own panel colour laid over the rim, so the hairline and the key faces above it stay whole. In the one
   band that moves the card under the main column it stands down (the card is not a block there). */
${W} > .sx-sw__side::after, ${WX} > .sx-sw__side::before { content:"" !important; position:sticky; z-index:4; display:block !important;
  height:36px; pointer-events:none; opacity:0; transition:opacity var(--dp-d-cut, 80ms) linear; }
${WX} > .sx-sw__side::before { top:0; margin-bottom:-36px;
  background:linear-gradient(180deg, rgb(255 255 255 / .043), rgb(255 255 255 / .02)), rgb(20 20 22);
  -webkit-mask-image:linear-gradient(180deg, #000 30%, transparent); mask-image:linear-gradient(180deg, #000 30%, transparent); }
${W} > .sx-sw__side::after { bottom:0; margin-top:-36px;
  background:linear-gradient(180deg, rgb(20 20 22 / 0), rgb(20 20 22 / .94) 64%, rgb(20 20 22 / 1)); }
${WX} > .sx-sw__side[data-fold-head="1"]::before, ${W} > .sx-sw__side[data-fold-foot="1"]::after { opacity:1; }
html.sf-reduce-motion ${W} > .sx-sw__side::after, html.sf-reduce-motion ${WX} > .sx-sw__side::before { transition:none; }

/* Rename: the name's own field is an underline with a pencil at its end (the tab sheet draws the line;
   the flat sheet leaves it out of its boxed inputs). The line warms under the pointer and lights amber
   in focus; the placeholder reads as an invitation, not as a greyed value. */
${W} .sx-sw__nameplate .sx-sw__nameEdit { padding-right:24px !important;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16' fill='none' stroke='%23f2b950' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M11.1 2.3l2.6 2.6-8.2 8.2-3.2.6.6-3.2z'/%3E%3Cpath d='M9.8 3.6l2.6 2.6'/%3E%3C/svg%3E") no-repeat right 2px center / 16px 16px !important; }
${W} .sx-sw__nameplate .sx-sw__nameEdit::placeholder { color:rgb(${BONE} / .82) !important; opacity:1 !important; }
${W} .sx-sw__nameplate .sx-sw__nameEdit:is(:focus, :focus-visible)::placeholder { color:var(--dp-hand-dim, #8a6b3a) !important; }

/* ---- the parts list is an index ---------------------------------------------------------------- */
/* A row prints one line per thing: thumb and name, what the part is, its sheet deltas, its risk, its key.
   The sentences it used to print in full ride in .sx-modrow__long (out of sight, still in the row for
   readers), and the side plate prints them for the row the pointer is on or focus is in. The instrument's
   head (identity, dial, legend) stands down for that moment and keeps its height, so nothing moves under
   the pointer; the ranks above and the rack below stay where they are, and the head is back the moment
   the pointer leaves the list. A reading taller than the head's room takes the ranks' and the rack's too. */
${W} .sx-modrow__long { position:absolute; width:1px; height:1px; margin:-1px; padding:0; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
${W} .sx-reading { display:block; }
${W} .sx-sw-circuit { position:relative; }
${W} .sx-sw-reading { display:none; position:absolute; left:0; right:0; top:var(--sw-reading-top, 0px); bottom:var(--sw-reading-bottom, 0px); overflow:hidden; }
${W} .sx-sw-circuit.is-reading > .sx-sw-reading { display:block; }
${W} .sx-sw-circuit.is-reading > :not(.sx-sw-reading):not(.sx-rig-fit):not(.sx-sw-rack) { visibility:hidden !important; }
${W} .sx-sw-circuit.is-reading-all > :not(.sx-sw-reading) { visibility:hidden !important; }
${W} .sx-sw-circuit.is-reading-all > .sx-sw-reading { top:0; bottom:0; }
${W} .sx-sw-reading__name { margin:0 0 7px; font-size:clamp(16px,1vw,20px); font-weight:750; line-height:1.2; color:#ffcf5c; }
${W} .sx-sw-reading .sx-reading { margin:0 0 6px; }
${W} .sx-sw-reading .sx-reading--copy { font-size:clamp(14px,.84vw,16px); line-height:1.32; color:rgb(${BONE} / .96); }
${W} .sx-sw-reading .sx-reading--figures { font-size:14px; line-height:1.32; color:#bde6ff; font-variant-numeric:tabular-nums; }
${W} .sx-sw-reading .sx-reading--note { font-size:14px; line-height:1.32; color:rgb(${BONE} / .82); }
${W} .sx-sw-reading .sx-reading--is-refusal,
${W} .sx-sw-reading .sx-reading--is-advice { color:var(--dp-hand, #f2b950); }
/* the row being read wears the flat system's chosen mark: a gold edge on its rail over a flat gold tint */
${W} .sx-chooser__list .sx-modrow.is-reading { background:rgb(242 185 80 / .09) !important; box-shadow:inset 2px 0 0 var(--dp-hand, #f2b950) !important; }
${W} .sx-chooser__list .sx-modrow.is-reading .sx-modrow__name { color:#fffaf0 !important; }
${W} .sx-chooser__list .sx-modrow.is-reading::before { background:var(--dp-hand, #f2b950) !important; box-shadow:0 0 8px rgb(242 185 80 / .55) !important; }
/* a slot's callout says its part's whole name: a second line, never an ellipsis */
${W} .orr-sw-node .orr-sw-node__name { white-space:normal !important; overflow:visible !important; text-overflow:clip !important;
  overflow-wrap:anywhere; line-height:1.15 !important; }
/* the chooser's head is two lines: the hardpoint as its heading with the part count at the line's end, then the
   live sheet strip, and the first group's label close under it. (A kicker, a "Rig · Parts N" title and wide gaps
   took 190px before the first part row at 720p.) */
${WX} .sx-chooser__head .sx-chooser__title { flex:1 0 100%; display:flex !important; align-items:baseline; justify-content:space-between; gap:12px;
  margin:12px 0 0 !important; letter-spacing:.1em !important; }
${WX} .sx-chooser__head .sx-chooser__title::after { content:none !important; }
${WX} .sx-chooser__count { flex:none; margin-left:12px; letter-spacing:.08em !important; line-height:1.5; color:rgb(${BONE} / .6) !important; white-space:nowrap; }
${WX} .sx-chooser__head:has(> .sx-chooser__title) { margin-bottom:10px !important; }
${WX} .sx-chooser__head:has(> .sx-chooser__title) .sf-rig__strip {
  padding-block:7px !important; margin:0 !important; text-wrap:pretty; }
/* Keep the shop's live quote on a line of its own above the three gauges. */
${WX} .sf-rig__strip:has(.sf-rig__reading) {
  display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px 3px;
  background-size:100% 2px; font-size:clamp(14px,.82vw,16px); line-height:1.2; }
${WX} .sf-rig__status { grid-column:1 / -1; color:#b8f9fa; overflow-wrap:anywhere; }
${WX} .sf-rig__reading { color:#d2d4d8; font-size:14px; font-weight:500; }
${WX} .sf-rig__reading strong { display:block; margin-top:2px; color:#fff9e7; font-weight:750; text-wrap:balance; }
${WX} .sx-chooser__panel > .sx-chooser__kicker { margin-top:12px !important; }

/* ---- purchase rationale & pinned savings goal (CONTENT-MID-SHELF-GOAL) ------------------------ */
/* Each chooser row shows a concise reason to want the part without hovering; full reading stays on
   the side plate when hovered or focused. */
${W} .sx-modrow .sx-modrow__why { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
  margin-top:2px; font-size:12px !important; line-height:1.3 !important; color:rgb(${BONE} / .8) !important; white-space:normal !important; }
${W} .sx-modrow .sx-modrow__act { display:flex !important; flex-wrap:wrap; align-items:center; gap:6px 12px; }
${W} .sx-sw-side__why { margin:8px 0 6px; font-size:12.5px; line-height:1.35; color:rgb(${BONE} / .86); }
${W} .sx-sw-side__sig { display:block; margin-top:5px; font-size:12px; line-height:1.3; color:rgb(${BONE} / .72); }
${W} .sx-sw-side__sig b { color:var(--dp-hand, #f2b950); font-weight:650; letter-spacing:.04em; text-transform:uppercase; }
${W} .sx-buybar { flex-wrap:wrap; align-items:center; gap:8px 14px !important; }

/* Subtle pin mark on the For Sale rail when a yard hull is the active savings goal. */
${W} .sx-sw-row.is-goal .sx-sw-row__price { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-row.is-goal .sx-sw-row__price::before { content:"\\25C6\\00a0"; font-size:12px; vertical-align:1px; color:var(--dp-hand, #f2b950); }

/* Toggle beside Buy: bone outline at rest, filled amber diamond rail when saving for this item. */
${W} .sx-goal__toggle { appearance:none; display:inline-flex !important; align-items:center; gap:6px;
  min-height:26px !important; height:auto !important; padding:3px 8px !important; margin:0 !important;
  border:1px solid rgb(${BONE} / .28) !important; border-radius:2px !important; background:transparent !important;
  box-shadow:none !important; font-family:var(--dp-face-label, "Archivo") !important; font-stretch:106%;
  font-size:12px !important; font-weight:650 !important; letter-spacing:.1em !important; text-transform:uppercase !important;
  color:rgb(${BONE} / .78) !important; cursor:pointer; white-space:nowrap; }
${W} .sx-goal__toggle::before { content:"\\25C7"; font-size:12px; line-height:1; color:rgb(${BONE} / .6); }
${W} .sx-goal__toggle::after { display:none !important; }
${W} .sx-goal__toggle:is(:hover, :focus-visible) { border-color:var(--dp-hand, #f2b950) !important; color:rgb(255 250 240) !important; outline:none !important;
  box-shadow:0 0 0 1px rgb(242 185 80 / .35) !important; }
${W} .sx-goal__toggle.is-pinned,
${W} .sx-goal__toggle[aria-pressed="true"] { border-color:var(--dp-hand, #f2b950) !important;
  background:rgb(242 185 80 / .14) !important; color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-goal__toggle.is-pinned::before,
${W} .sx-goal__toggle[aria-pressed="true"]::before { content:"\\25C6"; color:var(--dp-hand, #f2b950); }

/* Pinned goal gauge under the Rig title / credits and inside the side plate. Zero height when empty. */
${W} .sx-goal-slot { flex:1 0 100%; min-width:0; }
${W} .sx-goal-slot:empty { display:none !important; }
${W} .sx-chooser__head .sx-goal-slot { margin-top:8px; }
${W} .sx-sw-circuit > .sx-goal-slot { margin:0 0 12px; }
${W} .sx-sw__side > .sx-goal-slot { margin:0 0 12px; }
${W} .sx-goal { position:relative; display:flex; flex-direction:column; gap:5px; padding:7px 10px 8px;
  border:1px solid rgb(242 185 80 / .38); border-left:2px solid var(--dp-hand, #f2b950); border-radius:2px;
  background:linear-gradient(90deg, rgb(242 185 80 / .1), rgb(${BONE} / .02)); font-variant-numeric:tabular-nums; }
${W} .sx-goal.is-reach { border-color:rgb(143 203 255 / .5); border-left-color:var(--dp-ice, #8fcbff);
  background:linear-gradient(90deg, rgb(143 203 255 / .12), rgb(${BONE} / .02)); }
${W} .sx-goal__row { display:flex; align-items:center; gap:8px; min-width:0; }
${W} .sx-goal__mark { flex:none; width:6px; height:6px; transform:rotate(45deg); background:var(--dp-hand, #f2b950);
  box-shadow:0 0 8px rgb(242 185 80 / .5); }
${W} .sx-goal.is-reach .sx-goal__mark { background:var(--dp-ice, #8fcbff); box-shadow:0 0 8px rgb(143 203 255 / .55); }
${W} .sx-goal__copy { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:1px; }
${W} .sx-goal__line { font-size:12.5px; font-weight:650; line-height:1.25; color:rgb(255 250 240); overflow-wrap:anywhere; }
${W} .sx-goal.is-reach .sx-goal__line { color:var(--dp-ice, #8fcbff); }
${W} .sx-goal__meta { font-size:12px; line-height:1.2; color:rgb(${BONE} / .68); }
${W} .sx-goal__clear { flex:none; appearance:none; min-height:24px !important; height:auto !important; padding:2px 6px !important;
  border:0 !important; border-radius:2px !important; background:transparent !important; box-shadow:none !important;
  font-family:var(--dp-face-label, "Archivo") !important; font-size:12px !important; font-weight:650 !important;
  letter-spacing:.1em !important; text-transform:uppercase !important; color:rgb(${BONE} / .62) !important; cursor:pointer; }
${W} .sx-goal__clear::before, ${W} .sx-goal__clear::after { display:none !important; }
${W} .sx-goal__clear:is(:hover, :focus-visible) { color:rgb(255 250 240) !important; outline:1px solid rgb(${BONE} / .45) !important; }
${W} .sx-goal__meter { display:block; height:2px; width:100%; background:rgb(${BONE} / .16); overflow:hidden; }
${W} .sx-goal__meter > i { display:block; height:100%; background:var(--dp-hand, #f2b950); }
${W} .sx-goal.is-reach .sx-goal__meter > i { background:var(--dp-ice, #8fcbff); }

@media (pointer:coarse) {
  ${W} .sx-goal__toggle, ${W} .sx-goal__clear { min-height:44px !important; padding-inline:10px !important; }
}
`;

export function injectOrreryStationShipworks(doc) {
  ensureStyle(doc, STYLE_ID, buildStyles);
}
