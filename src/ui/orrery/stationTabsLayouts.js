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


/* ================================ ROUND 3: BAR ============================================== */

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

/* ================================ ROUND 10b ================================================= */
/* the Industry key: an absolutely placed grid child takes its grid area as its containing block; the seat is the plate */
${T} .sx-fab-foot { grid-area:auto !important; }


/* the chosen row carries the Hand on every tab (the rail() amber bead + beam): the old bone
   cursors made missions, factions and the ledger read as separate selection languages
   (fresh-eyes 2026-11-15); STATION_STANDARD §4 now pins one grammar */

/* ================================ ROUND 5: BAR ============================================== */

/* ================================ ROUND 6: MISSIONS ========================================= */
/* fh2-u-journey-acts fix: the dispatch sublabel is visible again — it no longer carries
   the act (the Posted-here header is the only act producer), so nothing prints twice. */


/* ================================ ROUND 6: BAR ============================================== */

/* every ladder row keeps the arm's room whatever its own sheet said */
${T} :is(.sx-ind__list .sx-ind-row) { padding-left:44px !important; }

/* ================================ ROUND 7: MISSIONS ========================================= */

/* ================================ ROUND 7: BAR ============================================== */
/* the stage direction says nothing the keys do not */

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
${T} :is(.sx-ind__list .sx-ind-row)::after,
${T} :is(.sx-ind__list .sx-ind-row)::before { translate:none !important; scale:none !important; }
/* C5: a short screen fits its column: the TAB LEAD hint folds (the key carries the verb) and the contacts close up */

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

/* ================================ ROUND 13: MISSIONS ======================================== */

/* ================================ ROUND 12: INDUSTRY ======================================== */
/* the spine belongs to the scroller's own box: the cursor maps to the same box, so they share a top and an end */
${T} .sx-ind__list { background:${SPINE(7, .55)}, ${BAND(7, '0 0 / 100% 100%', .31)} !important; }
/* the group's shared tier on its header, after the process word */
${T} .sx-ind-process__head .sx-ind-process__tier { margin-left:10px; color:rgb(${BONE} / .62) !important; letter-spacing:.12em; }
${T} .sx-ind-process__head .sx-ind-process__tier::before { content:"·  "; color:rgb(${BONE} / .4); }

/* ================================ ROUND 12: BAR ============================================= */

/* ================================ ROUND 13b: MISSIONS ======================================= */

/* ================================ ROUND 13: BAR ============================================= */
/* N3: at 720 the leads keep room under the key so the spine's fade ends inside the box */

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

/* ================================ THE 960 BERTH: INDUSTRY, FACTIONS, BAR ======================= */
/* at ≤1100 wide the berth head keeps its vitals, so a short screen leaves each tab ~190px (960×540);
   every tab's working parts stand inside that body instead of falling under the foot rail */
@media (min-width:651px) and (max-width:1100px) and (max-height:800px), (max-width:1100px) and (max-height:600px) {
  /* Industry: the ladder's head reads in two lines (the process, then why it is shut) */
  ${D} .sx-ind-process__head .sx-ind-process__block { display:block !important; margin:2px 0 0 !important; }
  ${D} .sx-ind-process__head .sx-ind-process__block::before { content:none !important; }
}
/* at 651–760 that column is under 120px whatever the face's size, so the portrait (and the arc drawn on it) stands down
   and her words and the replies take the stage's whole width; the ladder still names her */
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
`;

export function injectOrreryStationTabs(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
