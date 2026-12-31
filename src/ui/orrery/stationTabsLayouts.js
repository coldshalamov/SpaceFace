// ORRERY composition for the station's list-and-reading tabs (design/frontend/ORRERY.md §6 Station):
// Missions (contracts), Bar, Factions, Industry, Ledger. They share one grammar with the Market's
// Ladder: the offers stand on a ruled rail with a tick each and the shared notched Hand at the chosen
// one; the reading beside it has no panel (a pool of shade), its figure in warm white, its terms as
// a ledger of caps and values; the one verb that commits rests in bone and lights amber where the
// player reaches. It styles the tabs' existing nodes (checks read their classes) and pins nothing.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { SCROLL_EXTENT_CSS } from './scrollExtent.js';

const STYLE_ID = 'sf-orrery-station-tabs';
const T = 'html body #screens > .sx-berth.orr-station';
// the desktop berth only: a phone on its side is also short and narrow, but it lays the berth out as one page
const D = 'html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station';
const BONE = '236 230 216';
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;';
const HAND = 'clip-path:polygon(0 0, 100% 50%, 0 100%, 26% 50%) !important;';
// the Industry plate's "Goes into" keys: deeper than the flat sheet (stationFlatLayouts.js carries eight :roots
// and six #screens), so the band's keys keep their own shape
const TI = 'html:root:root:root:root:root:root:root:root:root body #screens#screens#screens#screens#screens#screens#screens > .sx-berth.orr-station .sx-fab';
// WEIGHT (owner 2026-09-25: no thin wireframe): a spine is a 2px line over a 7px faint band (left edge at x);
// minor ticks are 1.5px, row ticks 2px. `pos` is the layer's position / size.
const SPINE = (x, a = .55, pos = '0 0 / 100% 100%') => `linear-gradient(90deg, transparent ${x}px, rgb(${BONE} / ${a}) ${x}px, rgb(${BONE} / ${a}) ${x + 2}px, transparent ${x + 2}px) ${pos} no-repeat`;
const BAND = (x, pos = '0 0 / 100% 100%', a = .27) => `linear-gradient(90deg, transparent ${x - 2.5}px, rgb(${BONE} / ${a}) ${x - 2.5}px, rgb(${BONE} / ${a}) ${x + 4.5}px, transparent ${x + 4.5}px) ${pos} no-repeat`;
/** The rail of light down a list, a tick on every row, the Hand on the chosen one. */
const rail = (list, row, chosen) => `
${T} ${list} { background:${SPINE(7)}, ${BAND(7)},
    repeating-linear-gradient(180deg, rgb(${BONE} / .34) 0 1.5px, transparent 1.5px 8px) 4px 0 / 6px 100% no-repeat !important; }
${T} ${row} { ${PLAIN} position:relative !important; padding-left:44px !important; }
${T} ${row}::after { display:none !important; }
${T} ${row}::before { content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:50% !important; width:8px !important; height:2px !important;
  margin:0 !important; background:rgb(${BONE} / .55) !important; box-shadow:none !important; transform:none !important; clip-path:none !important; border:0 !important; }
${T} ${row}:is(${chosen})::before { translate:none !important; scale:none !important; left:31px !important; width:5px !important; height:5px !important; margin-top:-2.5px !important; clip-path:none !important; border-radius:50% !important; background:var(--dp-hand-hot, #ffd98c) !important;
  box-shadow:0 0 6px 1px rgb(255 217 140 / .7) !important; filter:none !important; }
${T} ${list}:is(:focus-within, :hover) ${row}:is(${chosen})::before { background:var(--dp-hand-hot, #ffd98c) !important; filter:drop-shadow(0 0 7px rgb(255 217 140 / .75)); }
${T} ${row}:is(${chosen})::after { content:"" !important; display:block !important; position:absolute !important; left:7px !important; top:50% !important; width:26px !important; height:2px !important; margin:-1px 0 0 !important;
  translate:none !important; scale:none !important; rotate:none !important;
  clip-path:none !important; background:linear-gradient(90deg, var(--dp-hand-hot, #ffd98c) 0 3px, var(--dp-hand, #f2b950) 3px) !important; opacity:1; box-shadow:0 0 5px 1px rgb(242 185 80 / .45); pointer-events:none; border:0 !important; box-shadow:none !important; transform:none !important; border-radius:0 !important; }
${T} ${list}:is(:focus-within, :hover) ${row}:is(${chosen})::after { background:var(--dp-hand-hot, #ffd98c) !important; }
${T} ${row}:focus-visible { outline:2px solid var(--dp-ink, #e8e2d4) !important; outline-offset:-2px !important; }`;
/** A verb that commits: a bone word at the reading's weight; amber where the player reaches it. */
const commit = (sel) => `
${T} ${sel} { ${PLAIN} min-height:0 !important; min-width:0 !important; height:auto !important; border-radius:0 !important; padding:8px 2px 12px !important;
  font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125% !important; font-variation-settings:"wdth" 125, "wght" 800 !important;
  font-size:22px !important; letter-spacing:.1em !important; text-transform:uppercase; color:rgb(248 244 234) !important; }
${T} ${sel}::before, ${T} ${sel}::after { display:none !important; }
${T} ${sel}:not(:disabled):is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; outline:none !important; text-shadow:0 0 22px rgb(255 217 140 / .4);
  background-image:linear-gradient(90deg, var(--dp-hand, #f2b950), rgb(242 185 80 / 0)) !important; background-size:100% 2px !important;
  background-position:0 100% !important; background-repeat:no-repeat !important; }
${T} ${sel}:disabled { color:rgb(${BONE} / .45) !important; }`;
/** A small verb: a word with its notch. */
const word = (sel) => `
${T} ${sel} { ${PLAIN} ${LABEL} min-height:0 !important; min-width:0 !important; height:auto !important; padding:3px 0 !important; font-size: 12px !important;
  letter-spacing:.16em !important; color:rgb(248 244 234) !important; }
${T} ${sel}::after { display:none !important; }
${T} ${sel}::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${T} ${sel}:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }`;

const buildStyles = () => `
/* BAR in the same narrow, tall desktop window: the 360px rail left the reading a ~190px strip, so the contact's
   name set one syllable a line ("Capt / ain") and the reply and questions fell out of sight. The rail and the reading
   share the width, each contact's role stands under the name, and the portrait sits beside the name. */
@media (max-width:650px) and (min-height:601px), (max-width:650px) and (max-height:600px) {
  ${D} .k-panel.sx-bar { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; column-gap:16px !important; }
  ${D} .sx-bar__rows .sx-bar-row { display:block !important; }
  ${D} .sx-bar-row__role { display:block !important; margin-top:1px !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; max-width:100% !important; }
  ${D} .sx-bar__stage .sx-talk { padding-left:0 !important; }
  ${D} .sx-talk__head { display:grid !important; grid-template-columns:minmax(0, 1fr) 56px !important; column-gap:10px !important; align-items:start !important; }
  ${D} .sx-talk__head > .sx-talk__id { display:contents !important; }
  ${D} .sx-talk__head .sx-talk__role { grid-column:1 !important; grid-row:1 !important; margin:0 0 4px !important; }
  ${D} .sx-talk__name { grid-column:1 !important; grid-row:2 !important; margin:0 !important; font-size:20px !important; line-height:1.15 !important; overflow-wrap:normal !important; word-break:normal !important; hyphens:none !important; }
  ${D} .sx-talk__head .sx-talk__memory { grid-column:1 / -1 !important; grid-row:3 !important; font-size:13.5px !important; line-height:1.4 !important; max-width:none !important; margin-top:8px !important; }
  ${D} .sx-talk__reply, ${D} .sx-talk__reply.is-said { font-size:14px !important; line-height:1.45 !important; max-width:none !important; margin-top:10px !important; }
  ${D} .sx-talk__head > .sx-talk__avatar { grid-column:2 !important; grid-row:1 / span 2 !important; align-self:center !important; position:relative !important; inset:auto !important; width:56px !important; height:56px !important; max-height:none !important; }
}
/* …and under 481 two halves cut the roles and the questions: the contacts stand over the reading, each scrolling.
   The reading gets two thirds, its questions settle at the foot, and the whole reading scrolls as one. */
@media (max-width:480px) and (min-height:601px) {
  ${D} .k-panel.sx-bar { grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:minmax(0, 1fr) minmax(0, 2fr) !important; row-gap:8px !important; }
  ${D} .sx-bar__stage .sx-talk { display:flex !important; flex-direction:column !important; min-height:100% !important; }
  ${D} .sx-bar__stage .sx-talk__choices { margin-top:auto !important; padding-top:6px !important; padding-bottom:2px !important; }
  ${D} .sx-bar__stage .sx-talk__choices > li .sx-choice { padding-top:7px !important; padding-bottom:7px !important; }
  ${D} .k-panel.sx-bar > * { grid-column:1 !important; grid-row:auto !important; min-height:0 !important; }
  ${D} .sx-bar__hang { overflow-y:auto !important; overscroll-behavior:contain; padding-top:0 !important; }
  ${D} .sx-bar__rows .sx-bar-row { padding-top:3px !important; padding-bottom:3px !important; }
  ${D} .sx-bar__stage { padding-top:0 !important; }
  ${D} .sx-bar__stage .sx-talk > * + * { margin-top:6px !important; }
  ${D} .sx-talk__head .sx-talk__memory { margin-top:4px !important; }
  ${D} .sx-talk__head > .sx-talk__avatar { width:44px !important; height:44px !important; }
}
/* …the reading there is ~174px tall, so the contact's opener pushed the second and third questions out of sight and an
   answer pushed out the rest: a tap read as doing nothing. The role (already on the contact's row) and the key hint step
   aside, the portrait shrinks beside the name, and once a question is answered the answer stands in for the opener. */
@media (max-width:480px) and (min-height:601px) {
  ${D} .sx-bar__stage .sx-talk__head { align-self:stretch !important; row-gap:0 !important; grid-template-rows:minmax(26px, auto) auto !important; }
  ${D} .sx-bar__stage .sx-talk__head .sx-talk__role, ${D} .sx-bar__stage .sx-talk__keys { display:none !important; }
  ${D} .sx-bar__stage .sx-talk__name { grid-row:1 !important; align-self:center !important; }
  ${D} .sx-bar__stage .sx-talk__head > .sx-talk__avatar { grid-row:1 !important; width:26px !important; height:26px !important; margin:0 !important; transform:none !important; }
  ${D} .sx-bar__stage .sx-talk__head .sx-talk__memory { grid-row:2 !important; }
  ${D} .sx-bar__stage .sx-talk__choices > li .sx-choice { padding-top:4px !important; padding-bottom:4px !important; }
  ${D} .sx-bar__stage .sx-talk:has(.sx-talk__reply.is-said) .sx-talk__memory { display:none !important; }
}


/* the standing scale (Factions and Missions) */
${T} .orr-standing { margin-top:10px; max-width:600px; }

/* ================================ INDUSTRY ================================================== */
${T} .sx-ind__list { position:relative; }
${T} .sx-ind-process__head { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .62) !important; padding-left:26px !important; margin:0 0 6px !important; white-space:normal !important; }
${T} .sx-ind-process + .sx-ind-process { margin-top:18px !important; }
${rail('.sx-ind-process__items', '.sx-ind-process__items .sx-ind-row', '.is-active, [aria-selected="true"]')}
${T} .sx-ind-process__items > li { display:block !important; }
${T} .sx-ind-process__items .sx-ind-row { display:flex !important; padding:6px 0 6px 26px !important; min-height:0 !important; height:auto !important; width:100% !important; text-align:left; }
${T} .sx-ind-row__process { display:none !important; }
${T} .sx-ind-row__body { gap:1px !important; }
${T} .sx-ind-row__name, ${T} .sx-ind-row__name:is(.k-good, .k-signal, .k-bad) { font-family:var(--dp-face-body, "Instrument Sans") !important; font-size:13px !important; font-weight:560;
  letter-spacing:.02em !important; text-transform:none !important; color:rgb(${BONE} / .86) !important; }
${T} .sx-ind-row:is(.is-active, [aria-selected="true"]) .sx-ind-row__name { color:rgb(250 247 238) !important; }
${T} .sx-ind-process__items .sx-ind-row:is(:hover, :focus-visible) .sx-ind-row__name { color:rgb(255 250 240) !important; text-shadow:0 0 10px rgb(255 250 236 / .3); }
${T} .sx-ind-process__items .sx-ind-row:not(.is-active, [aria-selected="true"]):is(:hover, :focus-visible)::before { left:2px !important; width:11px !important; height:2px !important; background:rgb(248 244 234) !important; box-shadow:0 0 8px rgb(${BONE} / .45) !important; }
${T} .sx-ind-process__items .sx-ind-row:active::before { background:var(--dp-hand, #f2b950) !important; box-shadow:0 0 8px rgb(242 185 80 / .55) !important; }

${T} .sx-ind-row__tier { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
/* the reading: the chain is the instrument; the inputs a ledger under it; Fabricate the Lamp Key */
${T} .sx-fab { padding-right:0 !important; max-width:780px; }
${T} .sx-fab > * + * { margin-top:10px !important; }
${T} .sx-fab-head__cat, ${T} .sx-fab-col-k { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .6) !important; }
${T} .sx-fab-head__name { margin-top:6px !important; }
${T} .sx-fab-head__name .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; color:inherit !important; }
${T} .sx-fab-head__name .sf-entity-link:is(:hover, :focus-visible) { text-decoration:underline 1px rgb(${BONE} / .45) !important; text-underline-offset:6px; outline:none !important; }
${T} .sx-fab-head__desc { font-size:13px !important; color:rgb(${BONE} / .78) !important; max-width:60ch; }
${T} .orr-ind-chain { height:clamp(150px, 22vh, 190px); margin:16px 0 4px !important; }
${T} .sx-fab-heroes { display:none !important; }
${T} .sx-fab-col-k { margin-top:12px !important; }
${T} .sx-fab-inputs { ${PLAIN} max-width:560px !important; margin-top:6px !important; }
${T} .sx-fab-in { ${PLAIN} display:grid !important; grid-template-columns:minmax(0, 1fr) auto auto; column-gap:18px; align-items:baseline; padding:5px 0 !important; min-height:0 !important; }
${T} .sx-fab-in__name, ${T} .sx-fab-in__name.k-bad { font-size:13px !important; color:rgb(248 244 234) !important; }
${T} .sx-fab-in.is-missing .sx-fab-in__name { color:rgb(${BONE} / .78) !important; }
${T} .sx-fab-in__name .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; color:inherit !important; }
${T} .sx-fab-in__name .sf-entity-link:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${T} .sx-fab-in__q, ${T} .sx-fab-in__q.k-bad { font-size:13px !important; color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }
${T} .sx-fab-in.is-missing .sx-fab-in__q { color:rgb(${BONE} / .8) !important; }
${T} .sx-fab-in__q .k-62 { color:rgb(${BONE} / .55) !important; }
${T} .sx-fab-in__q { display:none !important; }
${T} .sx-fab-in { grid-template-columns:minmax(0, 1fr) auto; }
${word('.sx-fab-in__source')}
${T} .sx-fab-notes { ${PLAIN} gap:4px 18px !important; margin-top:8px !important; }
${T} .sx-fab-note, ${T} .sx-fab-note.k-bad { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
${T} .sx-fab-status, ${T} .sx-fab-status:is(.k-good, .k-signal, .k-bad) { font-size:12.5px !important; color:rgb(${BONE} / .72) !important; }
${T} .sx-fab-foot { ${PLAIN} margin-top:16px !important; }
${T} .sx-fab-build.orr-lampkey { padding:0 26px 0 20px !important; min-height:44px !important; font-size:15px !important; letter-spacing:.14em !important; color:#1c1406 !important;
  background:none !important; background-image:none !important; text-shadow:none !important; border:0 !important; box-shadow:none !important; border-radius:0 !important; }
${T} .sx-fab-build.orr-lampkey:is(:hover, :focus-visible, :active) { color:#1c1406 !important; background-image:none !important; text-shadow:none !important; }
${T} .sx-fab-build.orr-lampkey:disabled { color:rgb(${BONE} / .55) !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-fab > * + * { margin-top:6px !important; }
  ${T} .sx-fab-head__name { font-size:26px !important; }
  ${T} .orr-ind-chain { height:clamp(120px, 20vh, 150px); margin:8px 0 0 !important; }
  ${T} .sx-fab-in { padding:3px 0 !important; }
  ${T} .sx-fab-build.orr-lampkey { min-height:38px !important; font-size:13.5px !important; }
  ${T} .sx-ind-process__items .sx-ind-row { padding-top:4px !important; padding-bottom:4px !important; }
  ${T} .sx-ind-process + .sx-ind-process { margin-top:10px !important; }
}

/* ================================ BAR ======================================================= */
/* who is here, on the ladder */
${T} .sx-bar__rail > .k-caps, ${T} .sx-bar__leads > .k-caps { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .72) !important; padding-left:26px !important; }
${rail('.sx-bar__rows', '.sx-bar__rows .sx-bar-row', '.is-active, [aria-selected="true"], [aria-current="true"]')}
${T} .sx-bar__rows { border:0 !important; box-shadow:none !important; clip-path:none !important; }
${T} .sx-bar__rows > li { display:block !important; }
${T} .sx-bar__rows .sx-bar-row { ${PLAIN} display:flex !important; flex-direction:column !important; align-items:flex-start !important; gap:2px !important; padding:7px 0 7px 26px !important;
  min-height:0 !important; height:auto !important; width:100% !important; text-align:left; font-family:var(--dp-face-body, "Instrument Sans") !important; font-size:13px !important;
  font-weight:560 !important; font-variation-settings:normal !important; letter-spacing:.02em !important; text-transform:none !important; color:rgb(${BONE} / .86) !important; }
${T} .sx-bar__rows .sx-bar-row::after { display:none !important; }
${T} .sx-bar__rows .sx-bar-row:is(.is-active, [aria-selected="true"]) { color:rgb(250 247 238) !important; }
${T} .sx-bar__rows .sx-bar-row:is(:hover, :focus-visible) { color:rgb(255 250 240) !important; outline:none !important; }
${T} .sx-bar-row__role { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
/* the contact's record: a drawn pip (empty, half, full; a short red bar when strained) before the name */
${T} .sx-bar-row__mark { display:inline-block; width:7px; height:7px; margin:0 8px 2px 0; border:1.5px solid currentColor; border-radius:50%;
  vertical-align:middle; opacity:.72; box-sizing:content-box; }
${T} .sx-bar-row__mark[data-mark="remembered"] { background:linear-gradient(90deg, currentColor 50%, transparent 50%); }
${T} .sx-bar-row__mark[data-mark="established"] { background:currentColor; }
${T} .sx-bar-row__mark[data-mark="strained"] { width:8px; height:2px; border:0; border-radius:1px; background:var(--dp-danger, #ff5038); opacity:1; }
/* leads and intel: ledgers, and words that go */
${T} .sx-bar__leads > .k-caps { margin-top:18px !important; }
${T} .sx-lead__rows, ${T} .sx-intel__rows, ${T} .sx-bar__foot { ${PLAIN} }
${T} .sx-lead { ${PLAIN} display:grid !important; grid-template-columns:minmax(0, 1fr) auto; column-gap:12px; align-items:baseline; padding:6px 0 6px 26px !important; min-height:0 !important; }
${T} .sx-lead__body { display:flex !important; flex-direction:column; gap:1px; min-width:0; overflow:visible; }
${T} .sx-lead__t { display:block !important; font-size:12.5px !important; line-height:1.3; color:rgb(248 244 234) !important; white-space:normal !important; overflow:visible !important;
  text-overflow:clip !important; max-width:none !important; }
${T} .sx-lead__t .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; color:inherit !important; }
${T} .sx-lead__t .sf-entity-link:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${T} .sx-lead__s { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
${word('.sx-lead__go')}
${word('.sx-bar__log')}
${T} .sx-bar__foot { padding-left:26px !important; margin-top:6px !important; }
${T} .sx-intel { ${PLAIN} display:grid !important; grid-template-columns:76px minmax(0, 1fr); column-gap:12px; align-items:baseline; padding:5px 0 5px 26px !important; min-height:0 !important; }
${T} .sx-intel .k-row__name { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
${T} .sx-intel .k-row__sub { font-size:12px !important; color:rgb(${BONE} / .82) !important; }
${T} .sx-bar__leads .sx-muted { font-size:12.5px !important; color:rgb(${BONE} / .6) !important; padding-left:26px; }
/* the talk: the portrait is the cinema behind the words; the waveform breathes under the name */
${T} .sx-bar__stage { position:relative; overflow:hidden auto; }
${T} .sx-bar__stage .sx-talk { position:relative; display:block !important; padding-right:0 !important; min-height:100%; }
${T} .sx-bar__stage .sx-talk > * + * { margin-top:14px !important; }
${T} .sx-talk__head { display:block !important; }
${T} .sx-talk__id { position:relative; z-index:2; max-width:min(52%, 620px); }
${T} .sx-talk__id > * + * { margin-top:10px !important; }
${T} .sx-talk__role { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .6) !important; }
${T} .sx-talk__name { font-size:clamp(34px, 4.6vh, 52px) !important; line-height:.95 !important; margin-top:6px !important; }
${T} .orr-bar-wave { width:210px; margin:12px 0 0 !important; }
${T} .sx-talk__memory { font-size:12.5px !important; color:rgb(${BONE} / .62) !important; max-width:44ch; }
${T} .sx-talk__avatar { position:absolute !important; z-index:1; right:-6% !important; top:-4% !important; width:min(58%, 760px) !important; height:auto !important; aspect-ratio:1; pointer-events:none; }
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { width:100% !important; height:100% !important; object-fit:cover; border-radius:0 !important; border:0 !important;
  -webkit-mask-image:radial-gradient(ellipse 58% 60% at 52% 46%, #000 34%, transparent 72%); mask-image:radial-gradient(ellipse 58% 60% at 52% 46%, #000 34%, transparent 72%); }
${T} .sx-talk__reply { position:relative; z-index:2; font-size:17px !important; line-height:1.45 !important; max-width:46ch !important; color:rgb(248 244 234) !important; margin-top:22px !important;
  text-shadow:0 0 18px rgb(0 0 0 / .8); }
${T} .sx-talk__choices { position:relative; z-index:2; ${PLAIN} display:flex !important; flex-direction:column; align-items:flex-start; gap:6px; margin-top:22px !important; }
${T} .sx-talk__choices > li { display:block; }
${T} .sx-choice { ${PLAIN} ${LABEL} min-height:0 !important; min-width:0 !important; height:auto !important; padding:4px 0 !important; font-size:12px !important; letter-spacing:.16em !important;
  color:rgb(${BONE} / .86) !important; text-align:left; text-shadow:0 0 14px rgb(0 0 0 / .8); }
${T} .sx-choice::after { display:none !important; }
${T} .sx-choice::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${T} .sx-choice:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${T} .sx-choice:is(:hover, :focus-visible)::before { color:var(--dp-hand, #f2b950) !important; }
${T} .sx-talk .sx-muted { font-size:12.5px !important; color:rgb(${BONE} / .6) !important; }
${T} .sx-bar-offer { ${PLAIN} position:relative; z-index:2; padding:0 !important; max-width:52%; }
${T} .sx-bar-offer__verb, ${T} .sx-bar-offer .k-word { ${PLAIN} ${LABEL} font-size:12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important; padding:4px 0 !important; min-height:0 !important; }
${T} .sx-bar-offer__verb::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${T} .sx-bar-offer__verb:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${T} .sx-bar-offer__stakes, ${T} .sx-bar-offer__state, ${T} .sx-bar-offer__warning, ${T} .sx-bar-offer__blocker { font-size:12.5px !important; color:rgb(${BONE} / .75) !important; }
${T} .sx-bar-offer__chips { ${PLAIN} }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-bar__stage .sx-talk > * + * { margin-top:8px !important; }
  ${T} .sx-talk__name { font-size:30px !important; }
  ${T} .sx-talk__reply { font-size:14.5px !important; margin-top:12px !important; }
  ${T} .sx-talk__choices { margin-top:12px !important; gap:2px; }
  ${T} .sx-talk__avatar { width:min(60%, 520px) !important; right:-8% !important; top:-6% !important; }
  ${T} .sx-bar__leads > .k-caps { margin-top:8px !important; }
  ${T} .sx-lead, ${T} .sx-intel { padding-top:3px !important; padding-bottom:3px !important; }
  ${T} .sx-lead__s { display:none !important; }
  ${T} .sx-bar__leads > .k-caps { margin-top:10px !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top:4px !important; padding-bottom:4px !important; }
}

/* ================================ ROUND 2: INDUSTRY ========================================= */
/* the reading is four bands: the words, the chain taking every free pixel, the needs and the key, and at the
   foot what the output goes into (row 10) */
${T} .sx-fab { display:grid !important; grid-template-rows:auto auto auto minmax(140px, 1fr) auto auto auto auto auto auto; height:100%; align-content:stretch; }
${T} .sx-fab-head__cat { grid-row:1; }
${T} .sx-fab-head__name { grid-row:2; }
${T} .sx-fab-head__desc { grid-row:3; }
${T} .orr-ind-chain { grid-row:4; }
${T} .sx-fab-col-k { grid-row:5; }
${T} .sx-fab-inputs { grid-row:6; }
${T} .sx-fab-notes { grid-row:7; }
${T} .sx-fab-status { grid-row:8; }
${T} .sx-fab-foot { grid-row:9; }
${T} .sx-fab > .sx-muted { grid-row:6; }
/* "Goes into": the ladder's next rung at the foot of the plate. Each is a key to that blueprint: name, what it
   takes per run, and its state in the ladder's own words. As many columns as fit (two at 1280), four rows, then it
   scrolls; a long name or state truncates inside its key instead of spilling. */
${T} .sx-fab-into { grid-row:10; align-self:end; margin-top:14px !important; min-height:0; padding-top:10px;
  border-top:1px solid rgb(${BONE} / .14); }
${T} .sx-fab-into__k { margin:0; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:12px;
  letter-spacing:.16em; text-transform:uppercase; color:rgb(${BONE} / .6); }
${T} .sx-fab-into__n { color:rgb(${BONE} / .45); letter-spacing:.06em; }
${TI} .sx-fab-into__list { display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:4px 8px; margin:8px 0 0; padding:0;
  list-style:none; max-height:176px; overflow:auto; scrollbar-width:thin; }
${TI} .sx-fab-into__list > li { min-width:0; margin:0; }
${TI} .sx-fab-into__row { display:flex !important; align-items:center !important; gap:8px !important; width:100% !important; min-height:40px !important;
  padding:0 12px !important; text-align:left !important; font-family:var(--dp-face-read, "Archivo") !important; font-size:13px !important;
  font-weight:520 !important; letter-spacing:0 !important; cursor:pointer; color:rgb(${BONE} / .92) !important; }
${TI} .sx-fab-into__name { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
${TI} .sx-fab-into__qty { flex:none; color:rgb(${BONE} / .55); font-size:12px; font-variant-numeric:tabular-nums; }
${TI} .sx-fab-into__why { flex:0 1 auto; min-width:0; margin-left:auto; overflow:hidden; text-overflow:ellipsis; font-size:12px; white-space:nowrap; color:rgb(${BONE} / .55); }
${TI} .sx-fab-into__row.is-blocked .sx-fab-into__why { color:rgb(242 185 80 / .82); }
${TI} .sx-fab-into__thumb { flex:none; width:22px !important; height:22px !important; margin:0 !important; }
${T} .sx-fab > * + * { margin-top:0 !important; }
${T} .sx-fab-head__name { margin-top:4px !important; }
${T} .sx-fab-head__desc { margin-top:8px !important; }
/* the chain keeps its own height (the clamp below) and sits centred in the row that takes the free pixels:
   on a tall plate the air falls evenly above and below it, between the words and the "Goes into" band */
${T} .orr-ind-chain { height:auto !important; min-height:140px; margin:10px 0 6px !important; align-self:center; }
${T} .sx-fab-heroes { display:none !important; }
${T} .sx-fab-col-k { margin-top:4px !important; }
/* needs: one line per material -- the name, the count, the way to source it */
${T} .sx-fab-inputs { margin-top:2px !important; }
${T} .sx-fab-in { grid-template-columns:minmax(0, 1fr) auto auto !important; column-gap:16px !important; padding:3px 0 !important; }
${T} .sx-fab-in__q { display:inline-block !important; color:var(--dp-phos, #dfeeff) !important; font-size:12.5px !important; }
${T} .sx-fab-in.is-missing .sx-fab-in__q { color:rgb(${BONE} / .85) !important; }
${T} .sx-fab-in.is-missing .sx-fab-in__source { order:3; }
${T} .sx-fab-notes { margin-top:4px !important; }
${T} .sx-fab-status { margin-top:8px !important; }
/* System reduced motion can disable the entrance animation without setting the in-game class. */

  html.sf-reduce-motion ${T} .orr-ind-chain .orr-chain__rise { animation:none !important; opacity:1 !important; }

${T} .sx-fab-foot { margin-top:12px !important; align-self:end; }
/* the ladder: the reason only on the chosen row; the tier alone on the rest */
${T} .sx-ind-row:not(.is-active, [aria-selected="true"]) .sx-ind-row__why { display:none !important; }
${T} .sx-ind-row__tier { font-size: 12px !important; color:rgb(${BONE} / .45) !important; }
${T} .sx-ind-row:is(.is-active, [aria-selected="true"]) .sx-ind-row__tier { color:rgb(${BONE} / .6) !important; }
${T} .sx-ind-process__items .sx-ind-row { padding-top:5px !important; padding-bottom:5px !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-fab { grid-template-rows:auto auto auto minmax(100px, 1fr) auto auto auto auto auto auto; }
  ${T} .orr-ind-chain { min-height:100px; margin:4px 0 2px !important; }
  ${T} .sx-fab-head__desc { display:none !important; }
  ${T} .sx-fab-notes { display:none !important; }
  ${T} .sx-fab-status { margin-top:4px !important; font-size: 12px !important; }
  ${T} .sx-fab-foot { margin-top:6px !important; }
  ${T} .sx-ind-process__items .sx-ind-row { padding-top:3px !important; padding-bottom:3px !important; }
}

/* ================================ ROUND 2: BAR ============================================== */
/* the portrait is the full height of the bay, its face kept, only its edges dissolved; the words sit against it */
${T} .sx-talk__avatar { right:-3% !important; top:-2% !important; width:auto !important; height:104% !important; aspect-ratio:1 !important; max-height:none !important; }
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { -webkit-mask-image:radial-gradient(ellipse 50% 50% at 52% 46%, #000 60%, transparent 84%) !important; mask-image:radial-gradient(ellipse 50% 50% at 52% 46%, #000 60%, transparent 84%) !important; }
@media (min-width:1500px) {
  ${T} .sx-bar__stage .sx-talk { padding-left:clamp(0px, calc(100% - 1100px), 300px) !important; }
}
/* the character's own words are the line; the stage direction steps back once spoken */
${T} .sx-talk__memory { font-size:17px !important; line-height:1.45 !important; color:rgb(248 244 234) !important; max-width:40ch !important; text-shadow:0 0 18px rgb(0 0 0 / .8); }
${T} .sx-talk__reply.is-said { font-size:17px !important; }
/* the waveform spans the name; each bar carries its bloom */
${T} .orr-bar-wave { width:min(100%, 460px) !important; height:24px !important; gap:4px !important; }
${T} .orr-bar-wave .orr-wave__bar { width:2px; box-shadow:0 0 5px 1px rgb(236 230 216 / .3); }
/* what you can ask is its own short ladder: a rail, sentence case, a bone cursor on the first reply */
${T} .sx-talk__choices { padding-left:0 !important; gap:2px !important;
  background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .24) 7px, rgb(${BONE} / .24) 8px, transparent 8px) 0 0 / 100% 100% no-repeat,
    repeating-linear-gradient(180deg, rgb(${BONE} / .2) 0 1px, transparent 1px 8px) 4px 0 / 4px 100% no-repeat !important; }
${T} .sx-talk__choices > li { position:relative; }
${T} .sx-choice { ${PLAIN} font-family:var(--dp-face-body, "Instrument Sans") !important; font-stretch:100% !important; font-variation-settings:normal !important; font-weight:500 !important;
  font-size:15px !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(${BONE} / .88) !important; padding:6px 0 6px 26px !important; min-height:0 !important; }
${T} .sx-choice::before { all:unset !important; content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:50% !important; width:8px !important; height:1px !important;
  background:rgb(${BONE} / .38) !important; }
${T} .sx-talk__choices > li:first-child .sx-choice::before { left:2px !important; width:11px !important; height:14px !important; margin-top:-7px !important; ${HAND} background:var(--dp-hand, #f2b950) !important; }
${T} .sx-choice:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${T} .sx-choice:is(:hover, :focus-visible)::before { background:var(--dp-hand, #f2b950) !important; }
${T} .sx-choice:focus-visible::before { left:2px !important; width:11px !important; height:14px !important; margin-top:-7px !important; ${HAND} }
/* a short screen: one row per contact, and each lead on one line with its pay */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-bar__rows .sx-bar-row { flex-direction:row !important; justify-content:flex-start !important; align-items:baseline !important; gap:10px !important; padding-top:4px !important; padding-bottom:4px !important; text-align:left !important; }
  ${T} .sx-lead__body { display:contents !important; }
  ${T} .sx-lead { grid-template-columns:minmax(0, 1fr) auto auto !important; column-gap:12px !important; }
  ${T} .sx-lead__s { display:block !important; font-family:var(--dp-face-numeral, "Archivo") !important; font-size:12px !important; letter-spacing:0 !important; text-transform:none !important;
    color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; }
  ${T} .sx-talk__avatar { height:100% !important; right:-6% !important; top:0 !important; }
  ${T} .sx-talk__memory { font-size:14px !important; }
  ${T} .sx-talk__reply.is-said { font-size:14px !important; }
  ${T} .sx-choice { font-size:13.5px !important; padding-top:4px !important; padding-bottom:4px !important; }
}


/* ================================ ROUND 3: BAR ============================================== */
/* the mask sits on the face: a tight oval, solid through the head and shoulders, gone before the photo's own room shows */
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { -webkit-mask-image:radial-gradient(ellipse 40% 54% at 61% 47%, #000 50%, transparent 86%) !important;
  mask-image:radial-gradient(ellipse 40% 54% at 61% 47%, #000 50%, transparent 86%) !important; }
/* the portrait comes in from the edge so the face meets the words; nothing pads the words away from it */
${T} .sx-talk__avatar { right:8% !important; }
@media (min-width:1500px) { ${T} .sx-bar__stage .sx-talk { padding-left:0 !important; } }
/* leads hang on the same rail as everything else on the tab: title, pay as a numeral, the verb */
${rail('.sx-lead__rows', '.sx-lead__rows .sx-lead', '.is-chosen-never')}
${T} .sx-lead { display:grid !important; grid-template-columns:minmax(0, 1fr) auto auto !important; column-gap:12px !important; align-items:baseline !important; padding:6px 0 6px 26px !important; }
${T} .sx-lead__body { display:contents !important; }
${T} .sx-lead__s { display:block !important; font-family:var(--dp-face-numeral, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 500 !important; font-weight:500 !important;
  font-size:12.5px !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(248 244 234) !important; font-variant-numeric:tabular-nums; text-align:right; }
/* the choices carry no rest cursor: the mark answers the pointer or the focus, in bone, so the contacts' Hand stays the one Hand */
${T} .sx-talk__choices > li:first-child .sx-choice::before { left:4px !important; width:8px !important; height:1px !important; margin-top:0 !important; clip-path:none !important; background:rgb(${BONE} / .38) !important; }
${T} .sx-choice:is(:hover, :focus-visible) { color:rgb(255 250 240) !important; text-shadow:0 0 14px rgb(0 0 0 / .8), 0 0 12px rgb(255 250 236 / .3) !important; }
${T} .sx-talk__choices > li .sx-choice:is(:hover, :focus-visible)::before { left:2px !important; width:11px !important; height:14px !important; margin-top:-7px !important; ${HAND} background:rgb(248 244 234) !important; }
${T} .sx-bar-offer__verb:is(:hover, :focus-visible) { color:rgb(255 250 240) !important; }
${T} .sx-lead__go:is(:hover, :focus-visible) { color:rgb(255 250 240) !important; }
/* the waveform is as wide as the name (bar.js sizes the host off the glyph run) */
${T} .orr-bar-wave { width:auto !important; max-width:100%; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  /* a short screen: intel yields (the Missions tab holds the same facts); a lead's verb is its chevron */
  ${T} .sx-intel__head, ${T} .sx-intel__rows, ${T} .sx-intel__head + .sx-muted { display:none !important; }
  ${T} .sx-lead { column-gap:8px !important; }
  ${T} .sx-lead__go { font-size:0 !important; letter-spacing:0 !important; }
  ${T} .sx-lead__go::before { font-size:14px !important; }
}

/* ================================ ROUND 4: MISSIONS ========================================= */
/* the chosen row carries the Hand like every other tab (amber bead + beam, the rail() base):
   the old bone light cursor made missions read as a third selection language next to shipworks'
   amber notch and market's bar (fresh-eyes 2026-11-15: "three idioms in one suite") */

/* ================================ ROUND 3: INDUSTRY ========================================= */
/* At the 651px edge the split-work column leaves the chain at 319px, below its authored
   minimum. Bound this tab's gutter by the shared rhythm so the stage retains drawable width. */
@media (min-width:651px) and (max-width:800px) and (min-height:461px) and (max-height:800px) {
  ${T} .sx-ind { column-gap:calc(var(--dp-rhythm) - 2px) !important; }
}
/* the chain is the reading: the needs ledger under it says nothing the drawing does not, so it yields while the chain stands */
${T} .sx-fab:has(.orr-chain:not(.is-off)) .sx-fab-inputs, ${T} .sx-fab:has(.orr-chain:not(.is-off)) .sx-fab-col-k { display:none !important; }
${T} .sx-ind-row__tier { font-size: 12px !important; color:rgb(${BONE} / .6) !important; }
${T} .sx-ind-row__qty { color:rgb(${BONE} / .45); font-variant-numeric:tabular-nums; margin-left:6px; font-weight:500; }
/* a disabled Lamp Key keeps its void (a kit rule on fh-key had hidden the pseudo, leaving a slab) */
${T} .orr-lampkey:disabled::after { display:block !important; }
@media (min-width:1500px) {
  /* on a wide screen the chain takes the stage: a ring you can read the verb in, the beams with room to run */
  ${T} .sx-fab { max-width:none !important; }
  ${T} .orr-ind-chain { height:clamp(220px, 36vh, 360px) !important; }
}

/* ================================ ROUND 4: INDUSTRY ========================================= */
/* the one verb stands under the product it makes (the chain places it); the fab is its frame */
${T} .sx-fab { position:relative !important; padding-top:0 !important; }
${T} .sx-fab-foot { position:absolute !important; left:var(--fab-foot-x, 0) !important; top:var(--fab-foot-y, auto) !important; margin:0 !important; z-index:2; }
${T} .sx-fab-status { margin-top:8px !important; }
/* a per-run yield is a reading: it clears the gate */
${T} .sx-ind-row__qty { color:rgb(${BONE} / .54) !important; }
/* the ladder's band word and the stage's eyebrow share a size and a line */
${T} .sx-ind-process__head, ${T} .sx-fab-head__cat { font-size: 12px !important; line-height:1.2 !important; }
${T} .sx-fab-head__cat { margin-top:0 !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-fab-foot { left:auto !important; right:0 !important; top:auto !important; bottom:0 !important; }
}

/* the Ladder's light cursor on every scrolling rail */
${SCROLL_EXTENT_CSS}
${T} :is(.sx-ind__list)[data-overflow="0"] { -webkit-mask-image:none !important; mask-image:none !important; }

/* ================================ ROUND 5: MISSIONS ========================================= */

/* ================================ ROUND 5: FACTIONS ========================================= */
/* the scale is as wide as the reading (measured live); no cap */
${T} .orr-standing { max-width:none !important; }

/* ================================ ROUND 4: BAR ============================================== */
/* the world dims and softens under the portrait, so the face is the brightest thing on the right and the hull a shape behind the shoulder */
${T} .sx-talk__avatar { -webkit-mask-image:none !important; mask-image:none !important; }
${T} .sx-talk__avatar::before { content:""; position:absolute; inset:-6%; z-index:0; pointer-events:none;
  background:radial-gradient(ellipse 50% 66% at 61% 47%, rgb(6 8 11 / .82), rgb(6 8 11 / .66) 44%, rgb(6 8 11 / .3) 66%, rgb(6 8 11 / 0) 82%);
  -webkit-backdrop-filter:blur(6px) brightness(.55) saturate(.7); backdrop-filter:blur(6px) brightness(.55) saturate(.7);
  -webkit-mask-image:radial-gradient(ellipse 50% 66% at 61% 47%, #000 40%, transparent 82%); mask-image:radial-gradient(ellipse 50% 66% at 61% 47%, #000 40%, transparent 82%); }
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { position:relative; z-index:1; opacity:1 !important;
  -webkit-mask-image:radial-gradient(ellipse 40% 54% at 61% 47%, #000 44%, transparent 90%) !important; mask-image:radial-gradient(ellipse 40% 54% at 61% 47%, #000 44%, transparent 90%) !important; }
/* the words sit on the eyeline on a tall screen: the column drops so name and face share one axis */
@media (min-width:1500px) and (min-height:900px) {
  ${T} .sx-talk__id { padding-top:clamp(0px, calc((100vh - 900px) * .85), 150px) !important; }
}
/* the leads ladder has the width of its titles at 1920; a title never wraps (INSPECT holds the full one) */
@media (min-width:1500px) { ${T} .sx-bar { grid-template-columns:560px minmax(0, 1fr) !important; } }
${T} .sx-lead__t { display:block !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; min-width:0 !important; }
${T} .sx-lead__t .sf-entity-link { white-space:nowrap !important; }
/* the replies are focus plates: dissolved glass, a numeral key at the left, the cursor answering pointer or focus */
${T} .sx-talk__choices { background:none !important; counter-reset:sx-reply; gap:4px !important; }
${T} .sx-talk__choices > li { counter-increment:sx-reply; }
${T} .sx-choice { display:block !important; width:min(100%, 52ch) !important; text-align:left !important; padding:9px 22px 9px 44px !important; color:rgb(${BONE} / .9) !important;
  background:linear-gradient(90deg, rgb(6 8 11 / .58), rgb(6 8 11 / .42) 55%, rgb(6 8 11 / 0)) !important; }
${T} .sx-choice::after { content:counter(sx-reply) !important; display:block !important; position:absolute !important; left:12px !important; top:50% !important; bottom:auto !important; transform:translateY(-50%) !important;
  width:12px !important; height:auto !important; text-align:center !important; ${LABEL} font-size: 12px !important; letter-spacing:0 !important; color:rgb(${BONE} / .55) !important; background:none !important; box-shadow:none !important; }
${T} .sx-choice::before { left:30px !important; }
${T} .sx-talk__choices > li:first-child .sx-choice::before { left:30px !important; }
${T} .sx-choice:is(:hover, :focus-visible) { background:linear-gradient(90deg, rgb(12 15 20 / .78), rgb(12 15 20 / .55) 55%, rgb(12 15 20 / 0)) !important; }
${T} .sx-choice:is(:hover, :focus-visible)::after { color:rgb(248 244 234) !important; }
${T} .sx-talk__choices > li .sx-choice:is(:hover, :focus-visible)::before { left:28px !important; }
/* the folded facts: the board's count rides the verb */
${T} .sx-bar__intel { display:none !important; }
${T} .sx-bar__log-n { font-family:var(--dp-face-numeral, "Archivo") !important; font-size: 12px !important; letter-spacing:.04em !important; color:rgb(${BONE} / .72) !important; font-variant-numeric:tabular-nums; }
/* the small caps clear the legibility gate */
${T} .sx-bar-row__role { font-size: 12px !important; color:rgb(${BONE} / .68) !important; }
${T} .orr-bar-wave { height:24px !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-choice { padding:5px 18px 5px 40px !important; }
  ${T} .sx-choice::after { left:10px !important; }
  ${T} .sx-choice::before { left:27px !important; }
  ${T} .sx-talk__choices > li:first-child .sx-choice::before { left:27px !important; }
}

/* ================================ ROUND 10b ================================================= */
/* the Industry key: an absolutely placed grid child takes its grid area as its containing block; the seat is the plate */
${T} .sx-fab-foot { grid-area:auto !important; }
/* the Bar's reply plates share one width; the leads column keeps its titles at 1280 */
${T} .sx-talk__choices { align-items:stretch !important; max-width:min(100%, 52ch); }
${T} .sx-talk__choices > li { display:block !important; width:100%; }
${T} .sx-choice { width:100% !important; }
@media (max-width:1499px) { ${T} .sx-bar { grid-template-columns:360px minmax(0, 1fr) !important; } }


/* the chosen row carries the Hand on every tab (the rail() amber bead + beam): the old bone
   cursors made missions, factions and the ledger read as separate selection languages
   (fresh-eyes 2026-11-15); STATION_STANDARD §4 now pins one grammar */

/* ================================ ROUND 5: BAR ============================================== */
/* the face is whole: the solid region reaches past the temple, the world dims under the whole head */
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { -webkit-mask-image:radial-gradient(ellipse 47% 58% at 56% 47%, #000 54%, transparent 90%) !important; mask-image:radial-gradient(ellipse 47% 58% at 56% 47%, #000 54%, transparent 90%) !important; }
${T} .sx-talk__avatar::before { inset:-10%; background:radial-gradient(ellipse 60% 76% at 56% 47%, rgb(6 8 11 / .92), rgb(6 8 11 / .82) 44%, rgb(6 8 11 / .5) 64%, rgb(6 8 11 / 0) 84%);
  -webkit-backdrop-filter:blur(8px) brightness(.38) saturate(.6); backdrop-filter:blur(8px) brightness(.38) saturate(.6);
  -webkit-mask-image:radial-gradient(ellipse 60% 76% at 56% 47%, #000 42%, transparent 84%); mask-image:radial-gradient(ellipse 60% 76% at 56% 47%, #000 42%, transparent 84%); }
/* the name in the numeral voice: thin, bright, expensive; the shell's one heavy word keeps its rank */
${T} .sx-talk__name { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 250 !important; font-weight:250 !important;
  font-size:clamp(48px, 6.6vh, 70px) !important; letter-spacing:-.01em !important; line-height:.95 !important; }
/* the leads stand at the foot of the ladder column on a tall screen; the reply keys never share their band */
@media (min-height:801px), (max-width:650px) and (min-height:601px) {
  ${T} .sx-bar__hang { display:flex !important; flex-direction:column !important; }
  ${T} .sx-bar__leads { margin-top:auto !important; padding-bottom:4px; }
}
/* a reply hangs off a short scale: a tick per reply, the current one a bone chevron at rest */
${T} .sx-choice::before { left:30px !important; width:1px !important; height:12px !important; margin-top:-6px !important; top:50% !important; background:rgb(${BONE} / .42) !important; clip-path:none !important; }
${T} .sx-talk__choices > li:first-child .sx-choice::before { left:30px !important; width:1px !important; height:12px !important; margin-top:-6px !important; clip-path:none !important; background:rgb(${BONE} / .42) !important; }
${T} .sx-talk__choices > li .sx-choice.is-current::before, ${T} .sx-talk__choices > li .sx-choice:is(:hover, :focus-visible)::before { left:26px !important; width:10px !important; height:13px !important; margin-top:-6.5px !important; ${HAND} background:rgb(248 244 234) !important; }
${T} .sx-choice.is-current { color:rgb(255 250 240) !important; }
${T} .sx-choice.is-current::after { color:rgb(248 244 234) !important; }
/* the verb never vanishes: INSPECT stays a word at 720 */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-lead__go { font-size: 12px !important; letter-spacing:.14em !important; }
  ${T} .sx-lead__go::before { font-size: 12px !important; }
}
/* glass under the words: the crate wall behind the ladder dissolves into tone */
${T} .sx-bar__hang { position:relative; isolation:isolate; }
${T} .sx-bar__hang::before { content:""; position:absolute; z-index:-1; left:-40px; right:-30px; top:-10px; bottom:-10px; pointer-events:none;
  background:radial-gradient(ellipse 70% 60% at 40% 45%, rgb(6 8 11 / .72), rgb(6 8 11 / .5) 55%, rgb(6 8 11 / 0) 85%); }
${T} .sx-talk__id { isolation:isolate; }
${T} .sx-talk__id::before { content:""; position:absolute; z-index:-1; left:-60px; right:-40px; top:-30px; bottom:-40px; pointer-events:none;
  background:radial-gradient(ellipse 70% 70% at 40% 50%, rgb(6 8 11 / .6), rgb(6 8 11 / .4) 55%, rgb(6 8 11 / 0) 85%); }

/* ================================ ROUND 6: MISSIONS ========================================= */
/* fh2-u-journey-acts fix: the dispatch sublabel is visible again — it no longer carries
   the act (the Posted-here header is the only act producer), so nothing prints twice. */

/* every rail's words and sub-lines keep their new left edge */
${T} :is(.sx-bar__rail, .sx-bar__leads) > .k-caps, ${T} .sx-bar__foot, ${T} .sx-bar__leads .sx-muted { padding-left:44px !important; }

/* ================================ ROUND 6: BAR ============================================== */
/* LEADS at the foot of the ladder column at every size; the contacts tighten (role inline) so the ladder ends above the replies */
${T} .sx-bar__hang { display:flex !important; flex-direction:column !important; }
${T} .sx-bar__leads { margin-top:auto !important; padding-bottom:4px; }
${T} .sx-bar__rows .sx-bar-row { flex-direction:row !important; justify-content:flex-start !important; align-items:baseline !important; gap:10px !important; padding-top:5px !important; padding-bottom:5px !important; text-align:left !important; }
/* the ladder's top line meets the dialogue's top line on a tall screen */
@media (min-width:1500px) and (min-height:900px) {
  ${T} .sx-bar__hang { padding-top:clamp(0px, calc((100vh - 900px) * .85), 150px) !important; }
}
/* the name clears the face: a size that ends short of the feather; the portrait holds its place at three quarters of the width */
${T} .sx-talk__name { font-size:clamp(44px, 5.8vh, 60px) !important; }
${T} .sx-talk__avatar { right:5% !important; }
/* the dim layer dissolves inside its own bounds: no edge ever reaches full alpha */
${T} .sx-talk__avatar::before { -webkit-mask-image:radial-gradient(ellipse 42% 60% at 56% 47%, #000 40%, transparent 84%); mask-image:radial-gradient(ellipse 42% 60% at 56% 47%, #000 40%, transparent 84%);
  background:radial-gradient(ellipse 42% 60% at 56% 47%, rgb(6 8 11 / .92), rgb(6 8 11 / .82) 42%, rgb(6 8 11 / .5) 62%, rgb(6 8 11 / 0) 84%); }
/* the replies hang off a spine: ticks cross it, the current reply is a light cursor on it, no triangle */
${T} .sx-talk__choices { background:linear-gradient(90deg, transparent 30px, rgb(${BONE} / .22) 30px, rgb(${BONE} / .22) 31px, transparent 31px) 0 8px / 100% calc(100% - 16px) no-repeat !important; padding:8px 0 !important; }
${T} .sx-choice::before, ${T} .sx-talk__choices > li:first-child .sx-choice::before { left:27px !important; width:8px !important; height:2px !important; margin-top:0 !important; top:50% !important; clip-path:none !important; background:rgb(${BONE} / .42) !important; }
${T} .sx-talk__choices > li .sx-choice.is-current::before, ${T} .sx-talk__choices > li .sx-choice:is(:hover, :focus-visible)::before { left:29px !important; width:4px !important; height:18px !important; margin-top:-9px !important; clip-path:none !important;
  background:rgb(255 250 240) !important; box-shadow:0 0 6px 1px rgb(248 244 234 / .55) !important; }
/* the keys read as keys */
${T} .sx-choice::after { font-size:12px !important; color:rgb(${BONE} / .7) !important; }
${T} .sx-talk__keys, ${T} .sx-bar__keys { ${LABEL} font-size: 12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .5) !important; margin:8px 0 0 !important; }
${T} .sx-talk__keys { padding-left:44px; }
${T} .sx-bar__keys { padding-left:44px !important; }
/* one target per lead: the title, its price, and the Inspect verb sit in strictly disjoint static
   columns so Inspect never overlaps/buries the credit value in any rest, hover, or focus state */
${T} .sx-lead { display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; column-gap:10px !important; align-items:center !important; position:relative !important; }
${T} .sx-lead__body { display:flex !important; flex-direction:row !important; align-items:baseline !important; justify-content:space-between !important; gap:8px !important; min-width:0 !important; }
${T} .sx-lead__t { white-space:normal !important; overflow:visible !important; text-overflow:clip !important; min-width:0 !important; }
${T} .sx-lead__t .sf-entity-link { white-space:normal !important; }
${T} .sx-lead__s { flex:none !important; white-space:nowrap !important; visibility:visible !important; }
${T} .sx-lead__go { position:static !important; inset:auto !important; left:auto !important; right:auto !important; top:auto !important; bottom:auto !important; transform:none !important; opacity:1 !important; pointer-events:auto !important; visibility:visible !important; flex:none !important; }
${T} .sx-lead:is(:hover, :focus-within) .sx-lead__go { opacity:1 !important; pointer-events:auto !important; }
${T} .sx-lead:is(:hover, :focus-within) .sx-lead__s { visibility:visible !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) { ${T} .sx-lead__t { font-size:12px !important; } }

/* every ladder row keeps the arm's room whatever its own sheet said */
${T} :is(.sx-bar__rows .sx-bar-row, .sx-lead__rows .sx-lead, .sx-ind__list .sx-ind-row) { padding-left:44px !important; }

/* ================================ ROUND 7: MISSIONS ========================================= */

/* ================================ ROUND 7: BAR ============================================== */
/* one column: the contacts open their pitch on a tall screen and the leads follow at a fixed gap, so one spine reads from HERE TONIGHT to the board */
@media (min-width:1500px) and (min-height:900px) {
  ${T} .sx-bar__leads { margin-top:44px !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top:11px !important; padding-bottom:11px !important; }
  ${T} .sx-talk__choices > li .sx-choice { padding-top:13px !important; padding-bottom:13px !important; }
}
/* the reply spine and its ticks at rest light */
${T} .sx-talk__choices { background:${SPINE(30, .55, '0 8px / 100% calc(100% - 16px)')}, ${BAND(30, '0 8px / 100% calc(100% - 16px)')} !important; }
${T} .sx-choice::before, ${T} .sx-talk__choices > li:first-child .sx-choice::before { background:rgb(${BONE} / .55) !important; }
/* the reply keys are keys, not list numbers: dim unless current */
${T} .sx-choice::after { font-size: 12px !important; font-weight:600 !important; color:rgb(${BONE} / .55) !important; }
${T} .sx-choice.is-current::after { color:rgb(248 244 234) !important; }
/* the stage direction says nothing the keys do not */
/* the feather ends at the hairline; the world under it is deep; the portrait fades before the tab rail */
${T} .sx-talk__avatar :is(img, canvas, .sx-portrait) { -webkit-mask-image:radial-gradient(ellipse 47% 58% at 56% 47%, #000 62%, transparent 86%) !important; mask-image:radial-gradient(ellipse 47% 58% at 56% 47%, #000 62%, transparent 86%) !important; }
${T} .sx-talk__avatar::before { background:radial-gradient(ellipse 42% 60% at 56% 47%, rgb(6 8 11 / .94), rgb(6 8 11 / .9) 56%, rgb(6 8 11 / .55) 68%, rgb(6 8 11 / 0) 84%); }
${T} .sx-talk__avatar { -webkit-mask-image:linear-gradient(180deg, #000 76%, transparent 95%) !important; mask-image:linear-gradient(180deg, #000 76%, transparent 95%) !important; }
/* a lead's price is a reading on the column's edge; the first lead is current at rest */
${T} .sx-lead__rows .sx-lead { margin-right:0 !important; }
${T} .sx-lead__s { font-family:var(--dp-face-numeral, "Archivo") !important; font-variation-settings:"wdth" 100, "wght" 300 !important; font-weight:300 !important; font-size:15px !important; color:rgb(${BONE} / .85) !important; }
${T} .sx-lead__rows .sx-lead.is-current::before { left:6px !important; top:5px !important; bottom:5px !important; width:4px !important; height:auto !important; margin:0 !important; background:rgb(255 250 240) !important; box-shadow:0 0 6px 1px rgb(248 244 234 / .55) !important; }
${T} .sx-lead__rows .sx-lead.is-current .sx-lead__t { color:rgb(248 244 234) !important; }
${T} .sx-bar__leadkeys { margin-top:6px !important; }

/* ================================ ROUND 5: INDUSTRY ========================================= */
/* the chain has the height of a hero instrument at 1920 (ring r≈130) and drops toward the stage's centre */
${T} .orr-ind-chain { height:clamp(240px, 42vh, 420px) !important; margin-top:clamp(0px, 3vh, 36px); }
/* In a short wide berth the reason above the ring and the Fabricate key below it share the
   same narrow stage. Lift the chain and its key together so the reason, disabled explanation,
   and action remain visible without changing the button's live/disabled semantics. */
@media (min-width:1101px) and (min-height:641px) and (max-height:800px) {
  /* Keep the dial compact and reserve real flow space for its action and live queue status. */
  ${T} .sx-fab { display:block !important; height:auto !important; }
  ${T} .orr-ind-chain { height:max(180px, calc(var(--orr-chain-input-count, 1) * 70px + 40px)) !important; margin:0 0 28px !important; }
  ${T} .sx-fab > .sx-fab-foot { position:static !important; transform:none !important; margin:12px 0 0 !important; }
}
/* the block note under the reason; the disabled key's outline is enough */
${T} .orr-chain__blocknote { ${LABEL} font-size: 12px !important; letter-spacing:.14em !important; color:rgb(${BONE} / .55) !important; }
${T} .orr-chain__verb > .orr-chain__blocknote::before { content:"" !important; }
${T} .sx-fab-foot .orr-lampkey:disabled { color:rgb(${BONE} / .45) !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::after { display:none !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::before { background:transparent !important; }
/* the ladder ends on a whole rung: the fold is a rung deep; the extent cursor rides at rest light */
${T} .sx-ind__list[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 46px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 46px), transparent) !important; }
${T} .sx-ind__list > .orr-extent::before { opacity:.55 !important; }

/* ================================ ROUND 6: INDUSTRY ========================================= */
${T} .sx-fab-foot .orr-lampkey:disabled { color:rgb(${BONE} / .66) !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::after { display:block !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::before { background:rgb(${BONE} / .36) !important; }
${T} .orr-chain__label.is-below { z-index:2; }
${T} .orr-chain__process.is-blocked { font-size:12px !important; letter-spacing:.06em !important; opacity:.6; }
${T} .orr-chain__blocknote { display:block; margin-top:6px; }

/* ================================ ROUND 8: MISSIONS ========================================= */

/* ================================ ROUND 8: BAR ============================================== */
/* one lit cursor at rest: the replies; the leads' current row waits at a third until Tab lands on it */
${T} .sx-lead__rows .sx-lead.is-current::before { opacity:.35; }
${T} .sx-lead__rows:focus-within .sx-lead.is-current::before { opacity:1; }
${T} .sx-lead__rows .sx-lead.is-current .sx-lead__t { color:rgb(${BONE} / .88) !important; }
${T} .sx-bar__leadkeys { opacity:.55; }
${T} .sx-bar__leads:focus-within .sx-bar__leadkeys { opacity:1; }
/* the Hand's run meets its bead; the pivot is a ring on the spine; the name column gives the arm room */
${T} .sx-bar__rows .sx-bar-row:is(.is-active, .is-selected, [aria-selected="true"])::after { width:27px !important; background:linear-gradient(90deg, rgb(255 217 140 / 0) 0 1px, var(--dp-hand-hot, #ffd98c) 1px 4px, var(--dp-hand, #f2b950) 4px) !important; }
${T} .sx-bar__rows .sx-bar-row, ${T} .sx-lead__rows .sx-lead { padding-left:52px !important; }
${T} .sx-bar__rows .sx-bar-row:is(.is-active, .is-selected, [aria-selected="true"])::before { left:33px !important; }
/* the world under the portrait's feather: a wash reaching 320px left of the face */
${T} .sx-talk__avatar::before { inset:-10% -10% -10% -44%; background:radial-gradient(ellipse 50% 60% at 62% 47%, rgb(6 8 11 / .94), rgb(6 8 11 / .9) 50%, rgb(6 8 11 / .6) 66%, rgb(6 8 11 / 0) 84%);
  -webkit-mask-image:radial-gradient(ellipse 50% 60% at 62% 47%, #000 44%, transparent 84%); mask-image:radial-gradient(ellipse 50% 60% at 62% 47%, #000 44%, transparent 84%); }
/* the tall screen's columns start nearer the content's top: the eyeline padding halves and the pitch grows */
@media (min-width:1500px) and (min-height:900px) {
  ${T} .sx-talk__id { padding-top:clamp(0px, calc((100vh - 900px) * .45), 84px) !important; }
  ${T} .sx-bar__hang { padding-top:clamp(0px, calc((100vh - 900px) * .45), 84px) !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top:14px !important; padding-bottom:14px !important; }
}
/* one spine through the break: the contacts' foot hint sits beside the spine */
${T} .sx-bar__hang { background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .16) 7px, rgb(${BONE} / .16) 8.5px, transparent 8.5px) 0 0 / 100% 100% no-repeat; }
/* three sizes of one voice: hints, section labels, the verb */
${T} .sx-bar__keys, ${T} .sx-talk__keys { font-size: 12px !important; font-weight:500 !important; color:rgb(${BONE} / .45) !important; }
${T} .sx-bar__log { color:rgb(248 244 234) !important; }
/* a lead's title clamps with a dissolved edge before its price at 720 */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-lead__t { white-space:nowrap !important; overflow:hidden !important; -webkit-mask-image:linear-gradient(90deg, #000 calc(100% - 24px), transparent) !important; mask-image:linear-gradient(90deg, #000 calc(100% - 24px), transparent) !important; }
  ${T} .sx-bar { grid-template-columns:340px minmax(0, 1fr) !important; }
}
/* the trace under the spoken line */
${T} .orr-bar-wave { margin-top:8px !important; margin-bottom:2px !important; }

/* ================================ ROUND 9: MISSIONS ========================================= */


/* ================================ ROUND 7: INDUSTRY ========================================= */
/* the key is centred on the product's axis at every size */
${T} .sx-fab-foot { transform:translateX(-50%) !important; }
@media (min-width:1101px) and (min-height:641px) and (max-height:800px) {
  /* Keep the authored centered alignment while lifting the action clear of the short stage edge. */
  ${T} .sx-fab-foot { transform:translate(-50%, -4px) !important; }
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-fab-foot { left:var(--fab-foot-x, 0) !important; right:auto !important; top:var(--fab-foot-y, auto) !important; bottom:auto !important; }
}
/* the ladder's extent cursor is quieter than the instrument */
${T} .sx-ind__list > .orr-extent::before { opacity:.4 !important; }

/* ================================ ROUND 8: INDUSTRY ========================================= */
${T} .sx-fab-foot .orr-lampkey:disabled { opacity:1 !important; color:rgb(${BONE} / .5) !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::before { background:transparent !important; box-shadow:none !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::after { display:none !important; }
${T} .sx-ind .orr-extent::before, ${T} .sx-ind__list .orr-extent::before, ${T} .sx-fab .orr-extent::before { opacity:.4 !important; }

/* ================================ ROUND 10: MISSIONS ======================================== */

/* ================================ ROUND 9: BAR ============================================== */
/* the old comb is gone; the voice lives on the portrait */
${T} .orr-bar-wave { display:none !important; }
${T} .sx-bar__stage { position:relative !important; }
/* B1: the Hand touches its bead — the row paints no lamp of its own; the arm runs spine to bead centre */
${T} .sx-bar__rows .sx-bar-row.fh-key--legend, ${T} .sx-bar__rows .sx-bar-row.is-active { background:none !important; background-image:none !important; box-shadow:none !important; }
${T} .sx-bar__rows .sx-bar-row:is(.is-active, .is-selected, [aria-selected="true"])::after { display:block !important; left:7px !important; width:29px !important; opacity:1 !important; visibility:visible !important; z-index:2; clip-path:none !important;
  background:linear-gradient(90deg, var(--dp-hand-hot, #ffd98c) 0 3px, var(--dp-hand, #f2b950) 3px) !important; }
/* B2: the leads' marker sleeps at rest (a third of the focus cursor's lift, no bloom) and wakes when Tab lands */
${T} .sx-lead__rows .sx-lead.is-current::before { opacity:1 !important; background:rgb(${BONE} / .42) !important; box-shadow:none !important; }
${T} .sx-lead__rows:focus-within .sx-lead.is-current::before { background:rgb(255 250 240) !important; box-shadow:0 0 6px 1px rgb(248 244 234 / .55) !important; }
/* B3: one spine at one rest light from the first contact to the last lead; the lists keep their ticks only */
${T} .sx-bar__hang { background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .36) 7px, rgb(${BONE} / .36) 8.5px, transparent 8.5px) 0 0 / 100% 100% no-repeat !important;
  -webkit-mask-image:linear-gradient(180deg, transparent, #000 40px, #000 calc(100% - 40px), transparent) !important; mask-image:linear-gradient(180deg, transparent, #000 40px, #000 calc(100% - 40px), transparent) !important; }
${T} .sx-bar__rows, ${T} .sx-lead__rows { background:repeating-linear-gradient(180deg, rgb(${BONE} / .34) 0 1.5px, transparent 1.5px 8px) 4px 0 / 6px 100% no-repeat !important; }
/* B4: three hints, one voice */
${T} .sx-talk__keys, ${T} .sx-bar__keys, ${T} .sx-bar__leadkeys { font-size: 12px !important; letter-spacing:.14em !important; color:rgb(119 112 104) !important; opacity:1 !important; }
${T} .sx-bar__leads:focus-within .sx-bar__leadkeys { color:rgb(${BONE} / .6) !important; }
/* the ladder's prices stop short of the dialogue column */
@media (min-width:1500px) { ${T} .sx-bar__rows .sx-bar-row, ${T} .sx-lead__rows .sx-lead { max-width:528px !important; } }
/* B5: a short screen gives LEADS its air */
@media (min-width:651px) and (max-height:800px), (max-height:600px) { ${T} .sx-bar__leads > .k-caps { margin-top:30px !important; } }

/* ================================ ROUND 9: INDUSTRY ========================================= */
/* the ladder's rungs carry their state in light: makeable full with a long tick, short of stock at 70%, facility-blocked at 45% */
${T} .sx-ind-process__items .sx-ind-row.is-ready:not(.is-active, [aria-selected="true"])::before { width:14px !important; background:rgb(${BONE} / .85) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-materials .sx-ind-row__why { display:inline !important; }
${T} .sx-ind-process__head .sx-ind-process__count { margin-left:10px; color:rgb(${BONE} / .45) !important; letter-spacing:.12em; }
${T} .sx-ind-process__head .sx-ind-process__block { margin-left:10px; color:rgb(${BONE} / .66) !important; letter-spacing:.12em; }
${T} .sx-ind-process__head .sx-ind-process__block::before { content:"·  "; color:rgb(${BONE} / .4); }
/* why a ladder is shut is its own line under the head: run on, it wrapped mid-list at 1366 and led its
   second line with a stray dot */
${T} .sx-ind-process__head .sx-ind-process__block { display:block !important; margin:3px 0 0 !important; }
${T} .sx-ind-process__head .sx-ind-process__block::before { content:none !important; }
/* every head reads Label · T1 · 0 of 7 ready, with or without a tier (Assemble had no dot) */
${T} .sx-ind-process__head .sx-ind-process__count::before { content:"·  "; color:rgb(${BONE} / .4); }
/* the ladder ends on a whole rung: the fold is a rung deep and an overflowing list keeps that much
   pad, so at scroll end the fade lands on empty column and the last module reads whole (RC-49) */
${T} .sx-ind__list[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 24px), transparent) !important; mask-image:linear-gradient(180deg, #000 calc(100% - 24px), transparent) !important; padding-bottom:24px !important; }

/* ================================ ROUND 11: MISSIONS ======================================== */
/* the hold's commit stretch is a ghost of the track, not a second head in the trace's amber */
${T} .orr-lampkey .orr-lampkey__commit { stroke:rgb(${BONE} / .7) !important; stroke-width:1 !important; }
${T} .orr-lampkey .orr-lampkey__commit-bloom { display:none !important; }

/* ================================ ROUND 9: FACTIONS ========================================= */
/* while a relation set shows, a bystander's name is no brighter than its ghosted emblem; a related name lifts */
${T} .orr-crestorbit.has-relations .orr-crest:not(.is-related):not(.is-chosen) .orr-crest__name { opacity:.85 !important; }
${T} .orr-crestorbit.has-relations .orr-crest.is-related .orr-crest__name { color:rgb(${BONE} / .86) !important; }


/* ================================ ROUND 10: INDUSTRY ======================================== */
/* the ladder's state light clears the contrast floor: blocked 55%, short 70%, sub-labels 45%; the chosen rung under the Hand at its state + 25% */
${T} .sx-ind-process__items .sx-ind-row .sx-ind-row__tier { color:rgb(${BONE} / .5) !important; }
${T} .sx-ind-process__head .sx-ind-process__count { color:rgb(${BONE} / .62) !important; }
/* one spine for the whole ladder, drawn once at 40%; the group lists keep their ticks; the extent cursor retires (the window ends on a whole rung) */
${T} .sx-ind__list { position:relative !important; }
/* (the spine is the scroller's own background since round 12: it cannot scroll away and shares the cursor's box) */
${T} .sx-ind-process__items { background:repeating-linear-gradient(180deg, rgb(${BONE} / .34) 0 1.5px, transparent 1.5px 8px) 4px 0 / 6px 100% no-repeat !important; }
/* (the ladder's light cursor rides the one spine again: see ROUND 11) */
@media (max-width:1280px) { ${T} .sx-ind-process__head { white-space:normal !important; } ${T} .sx-ind-process__head .sx-ind-process__count, ${T} .sx-ind-process__head .sx-ind-process__block { margin-left:8px; } }

/* ================================ ROUND 10: BAR ============================================= */
/* every chosen-row arm on every rail: the kit's individual translate/scale never apply */
${T} :is(.sx-bar__rows .sx-bar-row, .sx-lead__rows .sx-lead, .sx-ind__list .sx-ind-row)::after,
${T} :is(.sx-bar__rows .sx-bar-row, .sx-lead__rows .sx-lead, .sx-ind__list .sx-ind-row)::before { translate:none !important; scale:none !important; }
/* the spine is its own layer with its own fade: the column's content is never masked (labels and keys stay whole) */
${T} .sx-bar__hang { background:none !important; -webkit-mask-image:none !important; mask-image:none !important; }
${T} .sx-bar__hang::after { content:""; position:absolute; left:7px; top:0; bottom:0; width:1.5px; background:rgb(${BONE} / .36); pointer-events:none; z-index:0;
  -webkit-mask-image:linear-gradient(180deg, transparent, #000 40px, #000 calc(100% - 40px), transparent); mask-image:linear-gradient(180deg, transparent, #000 40px, #000 calc(100% - 40px), transparent); }
/* C4: three hints, one voice; the leads' hint lifts only with the same condition that lights the leads' marker */
${T} .sx-bar__hang .sx-bar__keys, ${T} .sx-bar__hang .sx-bar__leadkeys, ${T} .sx-talk .sx-talk__keys { font-size: 12px !important; letter-spacing:.16em !important; color:rgb(119 112 104) !important; opacity:1 !important; }
${T} .sx-bar__leads:focus-within .sx-bar__leadkeys { color:rgb(119 112 104) !important; }
${T} .sx-bar__leads:has(.sx-lead__rows:focus-within) .sx-bar__leadkeys { color:rgb(${BONE} / .6) !important; }
/* C5: a short screen fits its column: the TAB LEAD hint folds (the key carries the verb) and the contacts close up */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-bar__hang .sx-bar__leadkeys { display:none !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top:6px !important; padding-bottom:6px !important; min-height:0 !important; }
}

${T} .sx-ind__list[data-snapped="1"] { -webkit-mask-image:none !important; mask-image:none !important; }

/* ================================ ROUND 10: FACTIONS ======================================== */
/* a short screen's tier words keep their gaps */
@media (min-width:651px) and (max-height:800px), (max-height:600px) { ${T} .orr-standing text.orr-standing__name, ${T} svg.orr-svg.is-compact text.orr-standing__name { letter-spacing:.04em !important; } }


/* ================================ ROUND 12: MISSIONS ======================================== */
/* FEATURED sits on the type line, so the row tick stays on the title like every other row */

/* ================================ ROUND 11: INDUSTRY ======================================== */
/* the state light lives on the words, not on the row (a row's opacity dimmed its own Hand and compounded into its sub-line) */
${T} .sx-ind-process__items .sx-ind-row { opacity:1 !important; }
${T} .sx-ind-process__items .sx-ind-row.is-blocked .sx-ind-row__name { color:rgb(${BONE} / .6) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-materials .sx-ind-row__name { color:rgb(${BONE} / .72) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-ready .sx-ind-row__name { color:rgb(250 247 238) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-blocked:is(.is-active, [aria-selected="true"]) .sx-ind-row__name { color:rgb(250 247 238 / .82) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-materials:is(.is-active, [aria-selected="true"]) .sx-ind-row__name { color:rgb(250 247 238 / .95) !important; }
${T} .sx-ind-process__items .sx-ind-row .sx-ind-row__tier, ${T} .sx-ind-process__items .sx-ind-row .sx-ind-row__qty { color:rgb(${BONE} / .52) !important; }
${T} .sx-ind-process__items .sx-ind-row:is(.is-active, [aria-selected="true"]) .sx-ind-row__tier { color:rgb(${BONE} / .66) !important; }
/* every rung not ready says why on its own line (the header carries the group's shared reason) */
${T} .sx-ind-process__items .sx-ind-row:is(.is-materials, .is-blocked) .sx-ind-row__why { display:inline !important; }
/* the why-line carries the state light: a locked rung reads "idle hardware" (the lamp driven down,
   ORRERY §3.3) so LOCKED names itself as a distinct state — fresh-eyes 2026-11-15 read the old
   uniform grey murk as one undifferentiated disabled mass */
/* the lamp driven up to 4.5:1 on the rung's dark ground: the old --dp-lamp-dim measured 3.85:1 (bench
   station-industry, both sizes) */
${T} .sx-ind-process__items .sx-ind-row.is-blocked .sx-ind-row__why { color:rgb(242 185 80 / .74) !important; }
${T} .sx-ind-process__items .sx-ind-row.is-materials .sx-ind-row__why { color:rgb(${BONE} / .62) !important; }
/* the ladder's light cursor rides the one spine: a 3px bar at 60% with an end tick */
${T} .sx-ind__list .orr-extent { display:block !important; }
${T} .sx-ind__list .orr-extent::before { left:6px !important; width:4px !important; background:rgb(${BONE} / .45) !important; box-shadow:none !important; opacity:1 !important; }
${T} .sx-ind__list .orr-extent::after { content:""; position:absolute; left:3px; width:10px; height:2px; top:calc(var(--orr-ext-top, 0px) + var(--orr-ext-h, 0px) - 2px); background:rgb(${BONE} / .6); }
${T} .sx-ind__list[data-overflow="0"] .orr-extent::after { display:none; }

/* ================================ ROUND 11: BAR ============================================= */
/* K1: the Hand stops at its bead's rim (the core stays on top) and carries a bloom */
${T} .sx-bar__rows .sx-bar-row:is(.is-active, .is-selected, [aria-selected="true"])::after { width:26px !important; box-shadow:0 0 3px 1px rgb(242 185 80 / .28) !important; }
/* K2: one 1px spine from the first heading to twelve px under the board key; the leads' marker opaque and asleep */
${T} .sx-bar__hang::after { left:4px !important; width:8px !important; background:${SPINE(3, .55)}, ${BAND(3)} !important; top:var(--bar-spine-top, 0px) !important; bottom:auto !important; height:var(--bar-spine-h, 100%) !important;
  -webkit-mask-image:linear-gradient(180deg, transparent, #000 16px, #000 calc(100% - 16px), transparent) !important; mask-image:linear-gradient(180deg, transparent, #000 16px, #000 calc(100% - 16px), transparent) !important; }
${T} .sx-lead__rows .sx-lead.is-current::before { background:rgb(124 120 112) !important; }
/* K5: every lead title at full light (the marker alone says current); at 720 a long title takes a second line */
${T} .sx-lead__rows .sx-lead .sx-lead__t, ${T} .sx-lead__rows .sx-lead.is-current .sx-lead__t { color:rgb(248 244 234) !important; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${T} .sx-lead__t { white-space:normal !important; -webkit-mask-image:none !important; mask-image:none !important; overflow:visible !important; max-width:222px !important; }
  ${T} .sx-lead__t .sf-entity-link { white-space:normal !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top:4px !important; padding-bottom:4px !important; }
  ${T} .sx-bar__leads { padding-bottom:16px !important; }
}

/* ================================ ROUND 13: MISSIONS ======================================== */

/* ================================ ROUND 12: INDUSTRY ======================================== */
/* the spine belongs to the scroller's own box: the cursor maps to the same box, so they share a top and an end */
${T} .sx-ind__list { background:${SPINE(7, .55)}, ${BAND(7, '0 0 / 100% 100%', .31)} !important; }
/* the group's shared tier on its header, after the process word */
${T} .sx-ind-process__head .sx-ind-process__tier { margin-left:10px; color:rgb(${BONE} / .62) !important; letter-spacing:.12em; }
${T} .sx-ind-process__head .sx-ind-process__tier::before { content:"·  "; color:rgb(${BONE} / .4); }

/* ================================ ROUND 12: BAR ============================================= */
/* the lead marker paints above the spine; one tick weight: every row tick one pixel on a whole pixel */
${T} .sx-lead__rows .sx-lead.is-current::before { z-index:1 !important; }
${T} :is(.sx-bar__rows .sx-bar-row, .sx-lead__rows .sx-lead)::before { height:2px !important; margin-top:0 !important; top:round(down, 50%, 1px) !important; }
/* the contacts' minor ticks are phased so one lands on the Hand's row, never 2px under it */
${T} .sx-bar__rows { background:linear-gradient(180deg, rgb(${BONE} / .34) 0 1.5px, transparent 1.5px) 4px var(--bar-tick-y, 0px) / 6px 8px repeat-y !important; }
/* one rhythm down the rail on a tall screen: the contacts at the leads' kind of pitch */
@media (min-width:1500px) and (min-height:900px) { ${T} .sx-bar__rows .sx-bar-row { padding-top:8px !important; padding-bottom:8px !important; } }

/* ================================ ROUND 13b: MISSIONS ======================================= */

/* ================================ ROUND 13: BAR ============================================= */
/* N1: the Hand's arm and bead on one whole row: the arm one pixel on it, the bead's five rows centred on it */
${T} .sx-bar__rows .sx-bar-row:is(.is-active, [aria-selected="true"], [aria-current="true"])::after { top:var(--bar-arm-y, round(down, 50%, 1px)) !important; margin-top:0 !important; height:2px !important; }
${T} .sx-bar__rows .sx-bar-row:is(.is-active, [aria-selected="true"], [aria-current="true"])::before { top:calc(var(--bar-arm-y, round(down, 50%, 1px)) - 2px) !important; margin-top:0 !important; width:6px !important; height:6px !important; }
/* N2: the key hints at the label size: 11px caps about 5:1 */
${T} .sx-bar__hang .sx-bar__keys, ${T} .sx-bar__hang .sx-bar__leadkeys, ${T} .sx-talk .sx-talk__keys { font-size: 12px !important; letter-spacing:.12em !important; color:rgb(138 132 122) !important; }
/* N3: at 720 the leads keep room under the key so the spine's fade ends inside the box */
/* N4: one rhythm on a tall screen: the section break closes to about 60px */
@media (min-width:1500px) and (min-height:900px) { ${T} .sx-bar__leads { margin-top:28px !important; } }

/* ================================ ROUND 13: INDUSTRY ======================================== */
/* a list that fits reports that it fits: the screen's snap already ends on whole rungs, so no bottom pad */
${T} .sx-ind__list { padding-bottom:0 !important; }
/* one separator grammar on the header: a dot before the count when the tier leads it */
${T} .sx-ind-process__head .sx-ind-process__tier + .sx-ind-process__count::before { content:"·  "; color:rgb(${BONE} / .4); }
/* every rung's tick (and the Hand) hangs on its name's line, not the middle of a two-line rung */
${T} .sx-ind-process__items .sx-ind-row::before, ${T} .sx-ind-process__items .sx-ind-row::after { top:var(--ind-name-y, 14.5px) !important; }
/* an augment rung says what it consumes, in the sub-line's voice, after its name (under it on every desktop height: beside the
   name at 801+ tall it ran past the ladder column and was cut, bench 2026-11-14) */
${T} .sx-ind-row__name .sx-ind-row__from { margin-left:12px; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-variation-settings:"wght" 600, "wdth" 112;
  font-size: 12px; letter-spacing:.14em; text-transform:uppercase; color:rgb(${BONE} / .52) !important; }
@media (min-width:651px), (max-height:600px) { ${T} .sx-ind-row__name .sx-ind-row__from { display:block; margin-left:0; margin-top:2px; } ${T} .sx-ind-process__items .sx-ind-row { --ind-name-y:12.5px; } }
/* phone: the consumed module keeps the rung's one line by drawing in its tracking, so the ladder head stays in view */
@media (max-width:650px) and (min-height:601px) { ${T} .sx-ind-row__name .sx-ind-row__from { margin-left:8px; letter-spacing:.05em; font-stretch:100%; font-variation-settings:"wght" 600, "wdth" 100; } }

/* ================================ WEIGHT: THE BAND LIFTS WHERE THE PLAYER IS ========================== */
/* a ladder under the pointer or holding focus lifts its band (~.27 -> .38 bone) and its line */
/* the reply spine repaints over each reply's veil, so it reads as one band from the first reply to the last */
${T} .sx-talk__choices .sx-choice { background:${SPINE(30)}, ${BAND(30)}, linear-gradient(90deg, rgb(6 8 11 / .58), rgb(6 8 11 / .42) 55%, rgb(6 8 11 / 0)) !important; }
${T} .sx-talk__choices .sx-choice:is(:hover, :focus-visible) { background:${SPINE(30, .62)}, ${BAND(30, '0 0 / 100% 100%', .38)}, linear-gradient(90deg, rgb(12 15 20 / .78), rgb(12 15 20 / .55) 55%, rgb(12 15 20 / 0)) !important; }
/* Industry: the hovered rung says where the hand is: its name lifts and a light segment stands on the spine beside it */
${T} .sx-ind-process__items .sx-ind-row:is(:hover, :focus-visible):not(.is-active, [aria-selected="true"]) .sx-ind-row__name { color:rgb(248 244 234 / .9) !important; }
${T} .sx-ind-process__items .sx-ind-row:is(:hover, :focus-visible):not(.is-active, [aria-selected="true"]) .sx-ind-row__tier { color:rgb(${BONE} / .72) !important; }
${T} .sx-ind-process__items .sx-ind-row:is(:hover, :focus-visible):not(.is-active, [aria-selected="true"])::before { left:6.5px !important; width:3px !important; top:4px !important; height:calc(100% - 8px) !important; margin:0 !important;
  background:rgb(${BONE} / .7) !important; box-shadow:0 0 6px rgb(${BONE} / .35) !important; }
/* a disabled FABRICATE is an unlit lamp: the key's field in bone near a third, the verb in bone on it (lampKey.js;
   other tabs read the same library rule directly, so no cross-tab selectors here) */
${T} .sx-fab-foot .orr-lampkey:disabled { color:rgb(${BONE} / .9) !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::before { background:rgb(${BONE} / .3) !important; }
${T} .sx-fab-foot .orr-lampkey:disabled::after { display:none !important; }
${T} .sx-bar__hang:is(:hover, :focus-within)::after { background:${SPINE(3, .62)}, ${BAND(3, '0 0 / 100% 100%', .38)} !important; }

/* ================================ THE 960 BERTH: INDUSTRY, FACTIONS, BAR ======================= */
/* at ≤1100 wide the berth head keeps its vitals, so a short screen leaves each tab ~190px (960×540);
   every tab's working parts stand inside that body instead of falling under the foot rail */
@media (min-width:651px) and (max-width:1100px) and (max-height:800px), (max-width:1100px) and (max-height:600px) {
  /* Industry: the ladder's head reads in two lines (the process, then why it is shut) */
  ${D} .sx-ind-process__head .sx-ind-process__block { display:block !important; margin:2px 0 0 !important; }
  ${D} .sx-ind-process__head .sx-ind-process__block::before { content:none !important; }
  /* Bar: the name is one line; the words stop short of the voice arc and its reply dial */
  ${D} .sx-talk__name { font-size:24px !important; line-height:1.05 !important; white-space:nowrap !important; }
  ${D} .sx-talk__id { max-width:calc(100% - 330px) !important; }
  /* her portrait stands at the bay's right edge and no taller than 300px, so the arc keeps clear of her words */
  ${D} .sx-talk__avatar { height:min(104%, 300px) !important; right:-4% !important; }
  ${D} .sx-talk__memory { font-size:13px !important; line-height:1.4 !important; max-width:none !important; }
  ${D} .sx-talk__reply { max-width:calc(100% - 330px) !important; }
}
/* Bar in a short laptop window (801–1100 × 461–600, e.g. 960×540): the stage is ~160px, so her words take two
   lines (the arc and its dial still clear them) and the reply scale closes up; all three replies read without a scroll */
@media (min-width:801px) and (max-width:1100px) and (min-height:461px) and (max-height:600px) {
  ${D} .sx-talk__id { max-width:calc(100% - 250px) !important; }
  ${D} .sx-talk__id > * + * { margin-top:4px !important; }
  ${D} .sx-talk__memory { line-height:1.3 !important; }
  ${D} .sx-talk__choices { padding-top:0 !important; margin-top:2px !important; gap:0 !important; }
  ${D} .sx-talk__choices > li .sx-choice { padding-top:2px !important; padding-bottom:2px !important; line-height:16px !important; }
}
/* Bar in a landscape phone (801–1100 × ≤460, e.g. 844×390): the stage is ~410px and the 330px reserve above left
   her words a 46px column ("Hull / Ghost / Capt…" one letter a line). The portrait steps down to 140px as it does in the
   narrow window, the words keep the ~210px the face leaves, and the name may wrap to two lines. */
@media (min-width:801px) and (max-width:1100px) and (max-height:460px) {
  ${D} .sx-talk__avatar { width:140px !important; height:140px !important; right:-2% !important; top:0 !important; }
  ${D} .sx-talk__id { max-width:calc(100% - 200px) !important; }
  ${D} .sx-talk__reply { max-width:calc(100% - 200px) !important; }
  ${D} .sx-talk__name { white-space:normal !important; font-size:20px !important; }
}
/* …and in a narrow window (651–800 × ≤800): the 330px reserve left her words a 38px column ("HUL / L / GHO / ST");
   the portrait steps down to 140px so the words keep ~170px clear of the arc's reply dial, and the arc follows the smaller face */
@media (min-width:651px) and (max-width:800px) and (max-height:800px) {
  ${D} .sx-talk__avatar { width:140px !important; height:140px !important; right:-2% !important; top:0 !important; }
  ${D} .sx-talk__id { max-width:calc(100% - 200px) !important; }
  ${D} .sx-talk__reply { max-width:calc(100% - 200px) !important; }
  ${D} .sx-talk__name { white-space:normal !important; }
}
/* at 651–760 that column is under 120px whatever the face's size, so the portrait (and the arc drawn on it) stands down
   and her words and the replies take the stage's whole width; the ladder still names her */
@media (min-width:651px) and (max-width:760px) and (max-height:800px) {
  ${D} .sx-talk__avatar { display:none !important; }
  ${D} :is(.sx-talk__id, .sx-talk__reply) { max-width:none !important; }
}
@media (max-width:1100px) and (max-height:640px) {
  /* Industry: every material keeps room for its name, count and wrapped Source verb.
     Dense recipes extend the existing scrollable stage instead of crushing the input labels. */
  ${D} .sx-fab-head__cat { display:none !important; }
  ${D} .sx-fab-head__name { font-size:20px !important; margin-top:0 !important; }
  ${D} .sx-fab { grid-template-rows:auto auto auto minmax(0, 1fr) auto auto auto auto auto !important; height:auto !important; min-height:100%; padding-bottom:48px !important; }
  ${D} .orr-ind-chain { height:max(170px, calc(var(--orr-chain-input-count, 2) * 88px + 20px)) !important; min-height:0 !important; margin:-10px 0 0 !important; }
  /* the chain's right side is one column -- why it cannot run, what a run makes, the key -- since the
     reason's twelve o'clock slot and the key's place under the product both fall outside a 190px body */
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) { left:auto !important; right:0 !important; top:-12px !important; width:auto !important; max-width:46% !important; white-space:normal !important; overflow-wrap:anywhere !important; text-align:right !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb { align-items:flex-end !important; text-align:right !important; }
  ${D} .orr-ind-chain .orr-chain__reason { font-size:17px !important; letter-spacing:.12em !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) :is(.orr-chain__verb, .orr-chain__verb > *) { white-space:normal !important; overflow-wrap:anywhere !important; font-size:12px !important; line-height:14px !important; letter-spacing:.1em !important; }
  ${D} .orr-ind-chain .orr-chain__verb > .orr-chain__wayout { margin-top:2px !important; }
  /* a way-out that wraps keeps both lines inside its outline, balanced and set right like the note above it */
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb > .orr-chain__wayout { max-width:15em !important; margin-left:auto !important; margin-top:0 !important; padding:0 10px !important; line-height:13px !important; text-align:right !important; text-wrap:balance; overflow-wrap:normal !important; word-break:keep-all !important; hyphens:none !important; }
  ${D} .orr-ind-chain .orr-chain__reason-leader { display:none !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-below { transform:translate(136px, -50px) !important; width:auto !important; text-align:left !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-below :is(.orr-chain__qty, .orr-chain__unit) { text-align:left !important; }
  ${D} .orr-ind-chain .orr-chain__qty { font-size:30px !important; line-height:1 !important; }
  ${D} .sx-fab:has(.orr-chain.is-blocked) .sx-fab-status { display:none !important; }
  ${D} .sx-fab-foot { left:auto !important; right:0 !important; top:auto !important; bottom:0 !important; transform:none !important; }
  /* The label's own height centres it on its input node even when the source verb wraps. */
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) { transform:translateY(calc(16px - 50%)); max-width:46% !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__name { font-size:13px !important; line-height:15px !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__count { font-size:12px !important; line-height:14px !important; margin:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__verb { line-height:14px !important; margin:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__verb > * { font-size:12px !important; line-height:14px !important; padding:0 !important; min-height:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .sx-fab-build.orr-lampkey { min-height:34px !important; font-size:13px !important; }
  /* the authority's watermark stands behind your standing, as it does on a wide screen */
  ${D} .orr-standing { margin-top:-4px !important; max-width:none !important; }
  /* Bar: the replies stay on glass under her line */
  ${D} .sx-bar__stage .sx-talk > * + * { margin-top:6px !important; }
  ${D} .sx-talk__id > * + * { margin-top:4px !important; }
  ${D} .sx-talk__choices { margin-top:6px !important; }
  ${D} .sx-choice { font-size:13px !important; padding-top:3px !important; padding-bottom:3px !important; }
  ${D} .sx-talk__keys { display:none !important; }
}
/* Industry fab-chain at 651–1100 × ≤640: the short-body tuck above parks the product's
   "1 · REFINED METALS per run" with translate(136px), which fits a wider reading but at
   801–960-wide the stage is only ~429–553px — the unit hangs ~33–60px past stage right under
   NEEDS REFINERY / Iron Ore / REFINE. Keep it within the stage width and below the reason/action block, with enough
   separation for its multiline route button. The unit may wrap inside its own column. */
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${D} .orr-ind-chain .orr-chain__label.is-below { transform:translate(72px, -20px) !important; width:auto !important; max-width:38% !important; text-align:left !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-below :is(.orr-chain__qty, .orr-chain__unit) { text-align:left !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-below .orr-chain__unit { max-width:100% !important; line-height:1.15 !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) { max-width:42% !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb > .orr-chain__wayout { max-width:12em !important; }
  /* the input's Source in market and the ring's way out are station buttons here, so they read as buttons:
     no chevron cap (STATION_STANDARD section 5), inset off their own border, and a wrapped label breaks
     between words instead of a cramped centred pair. Side padding 7px and letter-spacing .04em keep
     "SOURCE IN MARKET" on one line from ~1024w (the 149px box was 2.5px short at 9px / .06em).
     text-wrap:balance + word-break:keep-all are omitted — they forced a 54px 3-line stack at ≤91px
     and ran into the next input. Normal wrapping stays on 1–2 lines and keeps the 760–1100 look. */
  /* Name and count share one text flow so "Iron Ore 0/1" (and a wrapped "Composite Alloys 0/1")
     stay compact. The node pitch is capped by chain width here (~60–80px), and a stacked name,
     count and 2–3 line button already exceeded it. */
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) { display:block !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) :is(.orr-chain__name, .orr-chain__count) { display:inline !important; font-size:12px !important; line-height:14px !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__count { margin-left:.5em !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__verb { display:block !important; margin-top:2px !important; }
  /* the yard word ("yard holds 32") is its own line under the count: in the shared name/count flow it
     ran straight on from "short" with no gap and read as "SHORTYARD HOLDS 32"; the 12px name's own space was too thin, so "Iron Ore" read as "IronOre" (ui-polish-532) */
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__yard { display:block !important; margin-top:1px !important; line-height:14px !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__name { word-spacing:.14em !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__verb > .orr-chain__source { display:block !important; box-sizing:border-box; width:fit-content !important; max-width:100% !important; min-height:0 !important; margin-top:0 !important; padding:5px 7px !important; line-height:14px !important; text-align:left !important; white-space:normal !important; overflow-wrap:normal !important; letter-spacing:.04em !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb > .orr-chain__wayout { padding:5px 7px !important; line-height:14px !important; text-align:left !important; letter-spacing:.04em !important; }
  ${D} .orr-ind-chain .orr-chain__verb > :is(.orr-chain__source, .orr-chain__wayout)::before { content:none !important; }
}
/* Tightest short-desktop Industry rows (651–759 × ≤640): 2-line Source buttons with 5px
   padding were still ~40px and overlapped the next name. 2px vertical padding keeps the
   inset treatment and a 2-line cap at ≤26–32px. */
@media (min-width:651px) and (max-width:759px) and (max-height:640px) {
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) .orr-chain__verb > .orr-chain__source { padding:2px 7px !important; line-height:13px !important; }
}
/* Node pitch is otherwise capped at 52*sc (~60px at 670w, ~82px at 800w), which a
   compact name/count plus a 2–3 line Source button still exceeds. Raise the cap
   and give the scrollable chain enough height so every Source button in this
   band clears the next input, including Pelican's longer names. 900w+ already clears. */
@media (min-width:651px) and (max-width:899px) and (max-height:640px) {
  ${D} .orr-ind-chain { --orr-chain-pitch-cap: 112px; height:max(196px, calc(var(--orr-chain-input-count, 2) * 116px + 20px)) !important; min-height:max(196px, calc(var(--orr-chain-input-count, 2) * 116px + 20px)) !important; }
}

/* After a trade, the TRADE CLEARED line (~480px) stood over the comms words, ~340px from the right edge,
   so on every tab but the Market (which #446 handles in marketLayouts.js) it ran off the right edge, and at
   651–1100 wide it pushed the whole berth sideways: the page scrolled and "HELIOS STATION" lost its first
   letters. It now ends just left of COMMS, above the destination words, on a solid strip so it reads over a scrolled list.
   The destination words also fit: at 801–900 × 461–800 the rail takes the row's free width (it was capped
   and cut MISSIONS … LEDGER); 651–800 × 461–800 is left to #451's foot rules in stationLayouts.js
   (the receipt hangs off the foot there); at 901–999 the words close up so LEDGER is not cut. Desktop only. */
@media (min-width:801px) and (max-height:800px) {
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt { left:auto !important; right:calc(100% + 24px) !important; bottom:calc(100% - 4px) !important; max-width:none !important; padding:0 !important; }
}
/* ≤460 tall the destination words ride level with the comms box, so the line (and its strip, 5px below the text) sits 12px over it,
   clear of the words; at +2px the strip blanked the top half of MARKET … LEDGER while it showed (Code Work review) */
@media (min-width:801px) and (max-height:460px) {
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt { bottom:calc(100% + 12px) !important; }
}
/* 651–800 × 461–800 is #451's foot (stationLayouts.js): there the receipt hangs off the foot above UNDOCK, so neither the strip nor
   the click-through below applies (Code Work review, master merge) */
@media (max-width:650px) and (max-height:800px), (min-width:801px) and (max-height:800px), (max-height:460px) {
  /* it now stands over list rows for its 3.6s, so clicks go through it to the row beneath (Code Work review) */
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt { pointer-events:none !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt::before { left:-36px !important; right:-36px !important; top:-5px !important; bottom:-5px !important;
    background:linear-gradient(90deg, rgb(7 8 10 / 0), rgb(7 8 10 / .92) 32px, rgb(7 8 10 / .92) calc(100% - 32px), rgb(7 8 10 / 0)) !important; }
}
@media (min-width:801px) and (max-width:900px) and (min-height:461px) and (max-height:800px) {
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops { column-gap:12px !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .of-facility-rail { max-width:none !important; flex:1 1 auto !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .sx-dock__group--nav { gap:0 5px !important; padding-left:2px !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .sx-tile { padding:4px 1px !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .sx-tile__label { letter-spacing:0 !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .sx-comms { margin-left:0 !important; display:flex !important; flex-direction:column !important; align-items:flex-start !important; align-self:center !important; gap:0 !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops :is(.sx-comms__toggle, .sxb-help) { letter-spacing:.06em !important; min-height:0 !important; padding-block:0 !important; line-height:18px !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-launch > .so-icon { display:none !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-launch { gap:10px !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-launch__label { font-size:18px !important; letter-spacing:.08em !important; }
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt { bottom:calc(100% + 16px) !important; }
  /* the stacked COMMS/HELP box is taller, so #446's Market line (100% − 4px) fell onto the destination words and took their
     clicks; on the Market too it rides 16px over the box (one class more than #446's rule, which is injected later) (Code Work review) */
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:has(.sx-mkt.orr-market) .sxb-ops .sx-comms > .sx-receipt { bottom:calc(100% + 16px) !important; }
}
@media (min-width:651px) and (max-width:800px) and (max-height:460px) {
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station:not(:has(.sx-mkt.orr-market)) .sxb-ops .sx-receipt { left:0 !important; right:auto !important; bottom:calc(100% + 60px) !important; max-width:none !important; padding:0 !important; }
}
@media (min-width:901px) and (max-width:999px) and (max-height:800px) {
  html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sxb-ops .sx-dock__group--nav { gap:0 6px !important; }
}
/* Industry at 720×800-class (651–900 wide, 641–800 tall): #501's side-by-side station signs gave the body
   ~330px, but the chain kept its 42vh (336px) and ran past the stage, so FABRICATE, seated under the
   product's "per run", fell off the body's foot. The chain stands 264px tall and the
   run's count takes the short-body 30px size: the key clears the foot's fade and the reason still clears the title. */
@media (min-width:651px) and (max-width:900px) and (min-height:641px) and (max-height:800px) {
  ${D} .orr-ind-chain { height:264px !important; min-height:0 !important; }
  ${D} .orr-ind-chain .orr-chain__qty { font-size:30px !important; line-height:1 !important; }
}
/* At 700×461 the variable-height remedy was pinned over the output node and
   the translated product reading ran into the stage fade. Let those existing DOM
   readings reserve their own rows around the drawing; the stage remains the one
   detail scroller, with its terminal action above the 20px fold at maximum scroll. */
@media (min-width:651px) and (max-width:800px) and (min-height:461px) and (max-height:640px) {
  ${D} .sx-ind__stage { padding-bottom:24px !important; scroll-padding-block:12px 24px; }
  ${D} .sx-fab { --orr-ind-flow-readings:1; display:flex !important; flex-direction:column; gap:0;
    height:auto !important; min-height:100%; min-width:0; box-sizing:border-box; padding-bottom:0 !important; }
  ${D} .sx-fab > .orr-ind-chain { flex:none; margin:12px 0 !important; --orr-chain-pitch-cap: 112px; height:max(196px, calc(var(--orr-chain-input-count, 2) * 116px + 20px)) !important; min-height:max(196px, calc(var(--orr-chain-input-count, 2) * 116px + 20px)) !important; }
  ${D} .sx-fab > :is(.sx-fab-chain-reason, .sx-fab-chain-output) {
    position:static !important; inset:auto !important; transform:none !important; flex:none;
    width:auto !important; max-width:100% !important; min-width:0; align-self:stretch;
    white-space:normal !important; overflow-wrap:anywhere !important; text-align:left !important;
  }
  ${D} .sx-fab > .sx-fab-chain-reason { align-items:flex-start; gap:4px; margin:8px 0 0 !important; }
  ${D} .sx-fab-chain-reason .orr-chain__reason { font-size:17px !important; line-height:1.2 !important;
    white-space:normal !important; overflow-wrap:anywhere !important; text-align:left !important; }
  ${D} .sx-fab-chain-reason .orr-chain__verb { max-width:100%; margin:0 !important; text-align:left !important; }
  ${D} .sx-fab-chain-reason .orr-chain__blocknote { font-size:12px !important; line-height:1.3 !important; white-space:normal !important; }
  ${D} .sx-fab-chain-reason .orr-chain__wayout { min-height:28px !important; max-width:100% !important;
    margin:6px 0 0 !important; padding:5px 7px !important; box-sizing:border-box;
    font-size:12px !important; line-height:14px !important; letter-spacing:.04em !important;
    white-space:normal !important; text-align:left !important; }
  ${D} .sx-fab-chain-reason .orr-chain__wayout::before { content:none !important; }
  ${D} .sx-fab-chain-reason .orr-chain__wayout:focus-visible { outline:2px solid var(--dp-hand, #f2b950) !important; outline-offset:-2px !important; }
  ${D} .sx-fab > .sx-fab-chain-output { flex-direction:row; align-items:baseline; gap:12px; margin:0 !important; }
  ${D} .sx-fab-chain-output .orr-chain__qty { font-size:30px !important; line-height:1 !important; text-align:left !important; }
  ${D} .sx-fab-chain-output .orr-chain__unit { min-width:0; font-size:12px !important; line-height:1.3 !important;
    white-space:normal !important; overflow-wrap:anywhere !important; text-align:left !important; }
  ${D} .sx-fab > .sx-fab-foot { position:static !important; inset:auto !important; transform:none !important;
    align-self:stretch; margin:12px 0 0 !important; }
}
/* Taller narrow windows retain the reason above the process ring. */
@media (min-width:651px) and (max-width:800px) and (min-height:641px) and (max-height:800px) {
  ${D} .orr-ind-chain { height:296px !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) { top:4px !important; width:min(320px, calc(100% - 40px)) !important; max-width:none !important; transform:translateX(-50%) !important; }
  ${D} .orr-ind-chain .orr-chain__reason { white-space:normal !important; overflow-wrap:anywhere !important; }
  ${D} .orr-ind-chain .orr-chain__label.is-left:not(:has(> .orr-chain__reason)) :is(.orr-chain__name, .orr-chain__count, .orr-chain__verb, .orr-chain__verb > *) { max-width:100% !important; box-sizing:border-box; white-space:normal !important; overflow-wrap:anywhere !important; }
}
/* Industry fab-chain on short desktops (1101+ wide, <=800 tall: 1280x720, 1366x768): the reason block hangs
   ~88px over a 180px chain, so NEEDS REFINERY rose past the stage's top edge and was cut in half. It stands in
   the blueprint head's right corner instead, set right like the <=1100 column, clear of the ring and product. */
@media (min-width:1101px) and (max-height:800px) {
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) { left:auto !important; right:0 !important; top:-52px !important; width:auto !important; max-width:42% !important; white-space:normal !important; text-align:right !important; align-items:flex-end !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb { align-items:flex-end !important; text-align:right !important; }
  ${D} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb > .orr-chain__wayout { margin-left:auto !important; }
  ${D} .orr-ind-chain .orr-chain__reason-leader { display:none !important; }
}

/* ===================== craft-critic journey2 — appended last to win ties ===================== */
/* F2 — a missing market quote is a state, not a numeral. The em dash at display weight painted
   a solid slab beside "YOU PAY · ONE UNIT NOW"; the slot now carries "SOLD OUT" at label size
   (or a thin dim dash for a sell-side no-quote), and the caption dims with it. */
html body #screens > .sx-berth.orr-station .sx-mkt.orr-market .sx-mkt__hero .k-hero__n .sx-mkt__hero-na {
  display: inline-block; font: 650 15px/1.15 var(--dp-face-label, "Archivo") !important;
  font-variation-settings: "wdth" 100, "wght" 650 !important; letter-spacing: .22em !important;
  text-transform: uppercase !important; color: rgb(${BONE} / .62) !important; text-shadow: none !important;
}
html body #screens > .sx-berth.orr-station .sx-mkt.orr-market .sx-mkt__hero.sx-mkt__hero--na .k-hero__w { color: rgb(${BONE} / .42) !important; }
/* F3 — the contacts ladder ran single-line rows inside a 360px column and the "· NEW ARRIVAL"
   badge hard-clipped mid-word (a width defect the critic photographed at 1280×720, but it bit
   at every height in the 1101–1499px band). The rail widens to 400px across the band, and the
   role dissolves to an ellipsis rather than ever cutting a glyph. */
@media (min-width:1101px) and (max-width:1499px) {
  ${T} .sx-bar { grid-template-columns: 400px minmax(0, 1fr) !important; }
}
@media (max-width:1499px) {
  ${T} .sx-bar__rows .sx-bar-row .sx-bar-row__role { min-width: 0 !important; max-width: 100% !important; overflow: hidden !important; white-space: nowrap !important; text-overflow: ellipsis !important; }
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  /* F4 — the board verb used to sit under the hang's fold with the third lead. At ≤800px the
     hang's rhythm shortens (shallower leads margin, tighter row pitch, the keys hint stands
     down) so the whole column — three leads and the foot — clears at rest, and the fade mask
     that was eating the foot is retired. */
  ${T} .sx-bar__hang { -webkit-mask-image: none !important; mask-image: none !important; }
  ${T} .sx-bar__leads { margin-top: 10px !important; }
  ${T} .sx-bar__leads > .k-caps { margin-top: 0 !important; }
  ${T} .sx-bar__rail > .k-caps + .k-words, ${T} .sx-bar__leads > .k-caps + .k-rows { margin-top: 6px !important; }
  ${T} .sx-bar__rows { row-gap: 0 !important; }
  ${T} .sx-bar__rows .sx-bar-row { padding-top: 2px !important; padding-bottom: 2px !important; line-height: 1.3 !important; }
  ${T} .sx-bar__keys { display: none !important; }
  ${T} .sx-lead { padding-top: 2px !important; padding-bottom: 2px !important; }
  ${T} .sx-bar__foot { margin-top: 8px !important; padding-top: 7px !important; padding-bottom: 4px !important;
    background: linear-gradient(0deg, rgb(${BONE} / .14), rgb(${BONE} / .14)) 0 0 / 100% 1px no-repeat !important; }
}
`;

export function injectOrreryStationTabs(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
