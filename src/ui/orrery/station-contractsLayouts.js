// ORRERY composition for the station's Missions (contracts) tab (design/frontend/ORRERY.md §6
// Station — Contracts). The tab's shared grammar (the rail, the Hand, the commit verb, the
// dossier's ledger) lives in stationTabsLayouts.js; this sheet owns only what is this screen's
// own: the reading column's last line. The commit word rests IN FLOW under the terms it binds —
// never a pinned band over them (the legacy `#screens .sx-dossier__foot { position: sticky;
// bottom: 0; background: … }` in styles/orbital.css over-painted COLLATERAL / FOLLOW-UP whenever
// the stage shortened, which the ui-bench measured as buried rows). A static foot cannot overlap
// its own reading at any frame of the arrival, and an offer too tall for the stage scrolls
// honestly instead of hiding under the key.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-station-contracts';
const T = 'html body #screens > .sx-berth.orr-station';
// the same warm bone the station tabs' grammar is drawn with (stationTabsLayouts.js)
const BONE = '236 230 216';
// one class deeper than stationTabsLayouts.js selectors, so same-property overrides win ties
const TAB = `${T} .k-panel.sx-ct`;
// the same tab in a desktop window (a phone's mobile sheet owns its own one-scroll column)
const DTAB = 'html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .k-panel.sx-ct';

const buildStyles = () => `
/* ui-polish-402: the contract dossier wears the promise-scale hairline card (1px bone ~18% / radius 10 /
   faint fill / padded), the factions reading's grammar (ui-polish-401). The shade-pool ::before that
   stationTabsLayouts.js paints under the dossier stands down. One class deeper than that sheet
   (.k-panel.sx-ct .sx-dossier) so the override wins without editing it. Densify radius 8→6 and the
   padding tightens on short stages, where the dossier is its own scroll column. */
${TAB} .sx-dossier {
  box-sizing:border-box !important; isolation:isolate;
  background:rgb(${BONE} / .025) !important; border:1px solid rgb(${BONE} / .18) !important;
  border-radius:2px; box-shadow:none !important; padding:16px 18px !important;
  /* the card stands off the stage frame's right edge instead of doubling its hairline */
  margin-right:14px !important; }
${TAB} .sx-dossier::before { content:none !important; display:none !important; }
@media (max-height:820px) { ${TAB} .sx-dossier { border-radius:2px; } }
@media (max-width:820px) { ${TAB} .sx-dossier { border-radius:2px; } }
@media (max-height:400px) { ${TAB} .sx-dossier { border-radius:2px; } }
@media (max-height:600px) { ${TAB} .sx-dossier { padding:12px 14px !important; } }
@media (max-height:540px) { ${TAB} .sx-dossier { padding:6px 8px !important; margin-right:6px !important; } }
/* a phone's one-scroll sheet: the card keeps its width so the title holds one line and ACCEPT its first-paint seat */
@media (max-width:650px) { ${TAB} .sx-dossier { padding:8px 8px 10px !important; margin-right:0 !important; } }
/* the commit under its terms: in flow, unplated, nothing over-paints the reading. The retired sticky band's
   rightward fade mask (stationTabsLayouts.js) stands down with it: a mask clips to the foot's box, so it cut
   the key's resting hold ring (9px outside the key) down to its right edge, a stray ')' beside Accept. */
${TAB} .sx-dossier__foot { position: static !important; bottom: auto !important; background: none !important;
  z-index: auto !important; padding-block: 0 !important; -webkit-mask-image: none !important; mask-image: none !important; }
/* A short, mid-width berth leaves too little width for the dossier's two columns.
   Keep the reading and its final action in one independently scrolling column. */
@media (min-width:801px) and (max-width:900px) and (max-height:460px) {
  ${DTAB} .sx-dossier { grid-template-columns:minmax(0, 1fr) !important;
    grid-template-rows:none !important; grid-auto-rows:max-content !important; row-gap:0 !important;
    overflow-x:hidden !important; overflow-y:auto !important; }
  ${DTAB} .sx-dossier > * { grid-column:1 !important; grid-row:auto !important; order:0 !important; width:auto !important; }
  ${DTAB} .sx-dossier > .sx-dossier__foot { margin:8px 0 0 !important; }
  ${DTAB} .sx-dossier__terms > li { grid-template-columns:max-content minmax(0, 1fr) !important; }
  ${DTAB} .sx-dossier__terms > li > .k-62 { overflow-wrap:normal !important; }
}
/* short desktop stages (1080/900 with the arrival notice band mounted): the reading, verb last,
   keeps its air above the stage's foot — margins the shell's band media did not close */
@media (min-width:1101px) and (min-height:801px) and (max-height:1140px) {
  ${TAB} .orr-ct-scales { margin-top: 8px !important; }
  ${TAB} .sx-dossier__terms > li { padding: 5px 0 !important; }
  ${TAB} .sx-dossier__foot { margin-top: 12px !important; }
}
/* a narrow desktop window 601–660 tall (420×601) leaves the board 66px: the 22px ladder gap under POSTED HERE and the 16px
   fade left the only job row in view half-faded. The gap closes to 4px and the fade to 6px, so that row reads whole */
@media (max-width:480px) and (min-height:601px) and (max-height:660px) {
  ${DTAB} .sx-ct__hang > .sx-ct__board { padding-top: 4px !important; }
  ${DTAB} .sx-ct__hang { -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 6px), transparent) !important;
    mask-image: linear-gradient(180deg, #000 calc(100% - 6px), transparent) !important; }
}
/* the payouts are one column: every job's price ("1,963 cr") stands right-aligned at the row's end, level with
   the title's last line, in tabular figures, so the eye runs down the prices like a ledger. The older tab sheet
   ran each price inline after its title, so the numbers zig-zagged with the title lengths. */
${TAB} .sx-ct__rows .sx-ct-row:has(> .sx-ct-row__rew) { display:grid !important; grid-template-columns:minmax(0, 1fr) max-content !important;
  column-gap:14px !important; align-items:end !important; align-items:last baseline !important; }
${TAB} .sx-ct__rows .sx-ct-row > .sx-ct-row__title { grid-column:1 !important; grid-row:1 !important; display:block !important; min-width:0; }
${TAB} .sx-ct__rows .sx-ct-row > .sx-ct-row__rew { grid-column:2 !important; grid-row:1 !important; display:block !important;
  justify-self:end !important; text-align:right !important; margin:0 !important; white-space:nowrap !important; font-variant-numeric:tabular-nums !important; }
/* The posted list and Yours share a column. Its continuation cue owns the gap
   between them, so it never covers a payout. Keep the gap at the scroll end. */
${DTAB} .sx-ct__hang > .sx-ct__board + .orr-extent--foot {
  position:static !important; align-self:flex-end !important; flex:none !important;
  margin:4px 0 0 !important; padding:0 !important; min-height:24px; }
${DTAB} .sx-ct__hang > .sx-ct__board:not([data-overflow="1"]) + .orr-extent--foot { display:none !important; }
${DTAB} .sx-ct__hang > .sx-ct__board[data-overflow="1"] + .orr-extent--foot + .sx-ct__yours {
  margin-top:0 !important; padding-top:4px !important; }
/* The chart reserves its caption band when laying out the SVG. Seat the
   reading in that band, independent of the frame's height and old offsets. */
@media (min-width:1101px) {
  ${DTAB} .sx-dossier > .orr-ct-route:not(.is-tether) {
    display:grid !important; grid-template-rows:minmax(0, 1fr) minmax(var(--orr-route-caption-height), auto); }
  ${DTAB} .sx-dossier > .orr-ct-route:not(.is-tether) > .orr-route__caption {
    position:static !important; grid-row:2; align-self:center; justify-content:center !important;
    min-width:0; margin:0 !important; padding:4px 8px; text-align:center; white-space:normal !important; }
}
/* a tall desktop stage: the open job takes the stage's whole height. The card reaches the stage's foot and the
   route chart fills the card's right column, so no dead band sits under the job (the card stopped where the
   chart's fixed height ended, ~140px above the foot at 1920x1080). The reading column keeps its rows packed at
   the top; the free height goes to one last row the chart spans. */
@media (min-width:1101px) and (min-height:801px) {
  ${DTAB} .sx-ct__dossier > .sx-dossier { min-height:100% !important; grid-template-rows:repeat(17, auto) minmax(max-content, 1fr) !important; }
  ${DTAB} .sx-dossier > .orr-ct-route { height:auto !important; min-height:clamp(380px, 52vh, 560px); align-self:stretch !important; }
  /* the card reads terms at the top and the action at its foot: Accept takes the last row, level with the chart's
     route reading, so the job's height is one composed card, not a 430px hole under a key at mid-height. The row
     is never shorter than the key, so a job with long terms pushes the key down, never up over them. */
  ${DTAB} .sx-dossier > .sx-dossier__foot { grid-row:18 !important; align-self:end !important; }
}
/* a mid desktop (1101-1799 wide, so 1536x864, 1600x900 and 1680x1050 too): the chart's column was a 300-370px
   sliver beside a reading column with 150-200px of air at its right, so the full-height chart was a small dial
   with colliding names in a tall empty glass. The two halves share the card. */
@media (min-width:1101px) and (max-width:1799px) and (min-height:801px) {
  ${DTAB} .sx-ct__dossier > .sx-dossier { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; }
  /* the consequence scales are a 520-wide drawing fitted to the column; in a half-card column it draws at
     .8-.9, so its 12px words would read at ~10px. They are set larger here to land near 12px on screen. */
  ${DTAB} .orr-ct-scales text:is(.orr-ct-scale__end, .orr-ct-scale__key, .orr-ct-scale__word) { font-size:14px !important; }
}
/* a short desktop stage (1101+ wide, 641–800 tall): the same whole-height card, as a head over a body. The
   head — the job's kind, title and client — runs across both columns; under it the reading stands left and the
   route chart right, its glass from under the head to the card's foot, so no 100-140px dead band sits under the
   card at 1366x768 or 1280x720. Accept closes the reading at its column's foot, as on a tall stage: it sat in
   the card's top right corner (9px from its edge) over a glass that began a third of the way down, and the
   reading's lower 40% stood empty. Under 641 the stage is too short to promise a long reading its foot, so
   the key keeps the top of the chart's column (stationTabsLayouts.js). Its route reading sits inside the glass. */
@media (min-width:1101px) and (min-height:641px) and (max-height:800px) {
  ${DTAB} .sx-dossier > :is(.k-caps, .sx-dossier__title, .sx-dossier__client) { grid-column:1 / -1 !important; }
  ${DTAB} .sx-dossier > .sx-dossier__foot { grid-row:18 !important; grid-column:1 !important; align-self:end !important; margin:12px 0 0 !important; }
  /* the terms take a row's breathing room now that the reading no longer has to out-run the foot */
  ${DTAB} .sx-dossier__terms > li { padding-block:4px !important; }
}
@media (min-width:1101px) and (max-height:800px) {
  ${DTAB} .sx-ct__dossier > .sx-dossier { min-height:100% !important; grid-template-rows:repeat(17, auto) minmax(0, 1fr) !important; }
  ${DTAB} .sx-dossier > .orr-ct-route { grid-row:4 / 19 !important; height:auto !important; min-height:clamp(206px, calc(37vh - 34px), 266px);
    align-self:stretch !important; margin-bottom:0 !important; }
}
/* 1300+ wide and short (1366x768): the chart's column was ~290px, so the taller glass held the same small dial.
   The card's halves share the width; the short reading (scales capped at 400px) fits its half whole. */
@media (min-width:1300px) and (max-height:800px) {
  ${DTAB} .sx-ct__dossier > .sx-dossier { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; }
}
/* a hyphenated code in a Yours title or line ("47-A") holds one line (contracts.js keepCodesWhole) */
${TAB} .sx-nobr { white-space:nowrap; }
/* the consequence scales' unpainted parts (the svg carries classes only, no colour literals):
   the risk band is the bone track under the lit stretch; the blade is bone, threat-red at the
   high stops — red stays threat only (ORRERY.md §3.3) */
${TAB} .orr-ct-scale__band { stroke: rgb(${BONE} / .27); }
${TAB} .orr-ct-scale__blade rect { fill: rgb(248 244 234); }
${TAB} .orr-ct-scale__blade.is-high rect { fill: var(--dp-danger, #ff5038); }
`;

export function injectOrreryStationContracts(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
