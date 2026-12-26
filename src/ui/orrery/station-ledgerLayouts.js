// ORRERY composition for the station's Ledger tab (design/frontend/ORRERY.md §6 Station — Ledger).
// The tab's shared grammar (the tape, the ladder, the reading's spine) lives in stationTabsLayouts.js;
// this sheet owns only the reading's plate: the entry under the pointer or focus reads as one card.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

import { KEY } from './houseParts.js';

const STYLE_ID = 'sf-orrery-station-ledger';
const T = 'html body #screens > .sx-berth.orr-station';
// the same warm bone the station tabs' grammar is drawn with (stationTabsLayouts.js)
const BONE = '236 230 216';
// deeper than stationTabsLayouts.js's desktop reading rules (D … .sx-ledger__row > .sx-ledger__read:not([hidden])),
// so same-property overrides win without editing that file
const READ = `html:root ${T.slice(5)} .sx-ledger .sx-ledger__right .sx-ledger__read.fh-plate:not([hidden])`;
// one class deeper than stationTabsLayouts.js's desktop eligibility rules (D … .sx-ledger__right > .dust-em)
const EM = `html:root:not([data-sf-mobile="1"]) ${T.slice(5)} .sx-ledger .sx-ledger__right > .dust-em`;
// the right column itself, one class deeper than stationTabsLayouts.js's desktop rules (D … .sx-ledger > .sx-ledger__right)
const RIGHT = `html:root:not([data-sf-mobile="1"]) ${T.slice(5)} .sx-ledger.sx-ledger > .sx-ledger__right`;

const buildStyles = () => `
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

/* ui-polish-403: the ledger reading wears the promise-scale hairline card (1px bone ~18% / radius 10 /
   faint fill / padded), the factions (ui-polish-401) and contracts (ui-polish-402) grammar. The shade-pool
   ::before that stationTabsLayouts.js paints under the reading stands down; its spine ::after stays.
   Densify radius 8→6 and the padding tightens on short stages. */
${READ} {
  box-sizing:border-box !important; position:relative !important; isolation:isolate;
  background:rgb(${BONE} / .025) !important; border:1px solid rgb(${BONE} / .18) !important;
  border-radius:2px; box-shadow:none !important; padding:16px 18px !important; min-width:0; }
${READ}::before { content:none !important; display:none !important; }
@media (max-height:820px) { ${READ} { border-radius:2px; } }
@media (max-height:460px) { ${READ} { border-radius:2px; } }
@media (max-height:400px) { ${READ} { border-radius:2px; } }
@media (max-width:760px) { ${READ} { border-radius:2px; } }
@media (max-width:820px) { ${READ} { border-radius:2px; } }
@media (max-height:600px) { ${READ} { padding:12px 14px !important; } }
@media (max-height:540px) { ${READ} { padding:10px 12px !important; } }
@media (max-height:460px) { ${READ} { padding:8px 10px !important; } }
@media (max-width:650px) { ${READ} { padding:14px 16px !important; } }
/* a wide desktop reading spans to the stage frame: the card stands off its right edge instead of doubling its hairline */
@media (min-width:1101px) { ${READ} { margin-right:14px !important; } }
/* the tape's leader runs along the kicker line to a fixed end tick (ledgerTape.js): where it does, the kicker keeps
   master's seat (26px down, 12px in) so the leader still clears its last glyph */
@media (min-width:1101px) and (min-height:601px) { ${READ} { padding:25px 18px 16px 11px !important; } }
@media (min-width:1101px) and (max-height:540px) { ${READ} { margin-right:6px !important; } }
/* 651–1100 × ≤640: the reading is one band (figure | what · where) beside the purse; the card gives back the width
   its padding took, so the kicker holds one line and the line keeps its place name */
@media (min-width:651px) and (max-width:1100px) and (max-height:640px) {
  ${READ} { padding:8px 6px 8px 10px !important; column-gap:8px !important; } }
@media (min-width:651px) and (max-width:900px) and (max-height:640px) { ${READ} { padding:8px 4px 8px 8px !important; column-gap:6px !important; } }
/* ui-polish-488: at 1441+ × 721+ the eligibility card kept endingMeter.js's 34ch column, so at 1920×1080 it stood as an
   eight-line island under the tape's left edge with the field beside it empty. It takes the 1101–1440 strip grammar
   (ui-polish-287): one hairline card across the tape and purse, head beside its note, the three gates side by side
   over a quiet rule, the footnote under them. */
@media (min-width:1441px) and (min-height:721px) {
  ${EM} { grid-column:1 / -1; align-self:start; max-width:none; margin:4px 14px 0 0; padding:12px 18px 14px;
    display:grid; grid-template-columns:auto minmax(0, 1fr); column-gap:16px; align-items:baseline; }
  ${EM} .dust-em__note { margin:0; }
  ${EM} .dust-em__rows { grid-column:1 / -1; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:0 28px;
    margin-top:10px; padding-top:10px; border-top:1px solid color-mix(in srgb, var(--dp-ink, #e8e4d8) 12%, transparent); }
  ${EM} .dust-em__row { grid-template-columns:minmax(0, 1fr); row-gap:4px; }
  ${EM} .dust-em__fig { text-align:left; }
  ${EM} .dust-em__foot { grid-column:1 / -1; margin-top:8px; }
}
/* Desktop (1101+ wide × 461+ tall, where the tape and the purse stand side by side): the right column is one framed
   set beside the case board. The tape and the purse start on the board title's line (they rode 4px into the berth
   header), stand the same height with an even gap between them (a stray gap:0 had them butting edge to edge, the
   purse floating 57px lower at 1920), and the column keeps the board's 16px inset from the berth's right edge, so the
   purse and the story card end on one line instead of the purse's rim doubling the berth's. */
@media (min-width:1101px) and (min-height:461px) {
  ${RIGHT} { padding:14px 16px 0 0; box-sizing:border-box; column-gap:16px !important; row-gap:12px !important; }
  ${RIGHT} > .orr-ledger-tape { margin-top:0 !important; }
  ${RIGHT} > .sx-ledger__row > .orr-ledger-purse { align-self:stretch !important; height:auto !important; }
  ${EM} { margin-right:0; margin-top:0; }
}
@media (min-width:1441px) and (min-height:721px) { ${RIGHT} { column-gap:24px !important; row-gap:14px !important; } }
`;

export function injectOrreryStationLedger(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
