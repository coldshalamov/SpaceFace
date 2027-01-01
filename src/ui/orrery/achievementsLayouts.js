// src/ui/orrery/achievementsLayouts.js — the ORRERY composition for the meta-ledger screens this
// unit owns (design/frontend/ORRERY.md §6 Meta): Records Wall (statistics) and Achievements
// (the medal orrery, src/ui/orrery/constellationMedals.js). The statistics composition stands
// here because the unit's one new layout home is this file; the achievements section carries the
// polish the shared constellation sheet (src/ui/orrery/constellationLayouts.js, another lane's
// file) does not. Layout and type only. Records readings sit on pools of shade with soft edges; the
// medal reading wears a promise-scale hairline card; the deeds hang off a ladder rail, the one
// filled shape stays the Lamp Key.
// Scoped to each screen's root (#screens > .k-screen.orr-statistics / .con-achievements) so
// nothing reaches another screen. Injected AFTER statisticsLayouts/constellationLayouts by the
// screens themselves, so these rules win the cascade ties they need.

import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'orr-meta-ledger-layouts';
const BONE = '236 230 216';
const WARM = '248 244 234';

const LABEL = `font-family:var(--dp-face-label, "Archivo"), "Archivo", system-ui, sans-serif; font-stretch:112%; font-weight:650; text-transform:uppercase; font-variation-settings:normal;`;
const READ = `font-family:var(--dp-face-read, "Instrument Sans"), "Instrument Sans", system-ui, sans-serif; font-stretch:100%; font-variation-settings:normal; text-transform:none;`;
const NUMERAL = `font-family:var(--dp-face-numeral, "Archivo"), "Archivo", system-ui, sans-serif; font-stretch:100%; font-weight:250; font-variation-settings:"wght" 250, "wdth" 100;
  font-variant-numeric:tabular-nums lining-nums; letter-spacing:-.01em;`;
const POOL = (inset = '-40px -56px') => `content:""; position:absolute; z-index:-1; inset:${inset}; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .82), rgb(4 6 9 / .6) 58%, rgb(4 6 9 / 0));`;

const S = 'html body #screens > .k-screen.orr-statistics';

const STATISTICS = `
/* the stage becomes a two-column composition: the wall of deeds and readings, the career
   instrument pinned beside it. statisticsLayouts.js owns the frame (padding, foot, short-frame
   bands); this sheet owns the split. */
${S} > .sf-statistics.k-stage.orr-statistics__stage {
  max-width:min(1560px, 100%) !important;
  display:grid !important;
  grid-template-columns:minmax(0, 1fr) clamp(280px, 23vw, 400px) !important;
  column-gap:clamp(30px, 3.4vw, 76px) !important;
  align-items:start !important;
  /* a tall scroll folds out at its foot instead of slicing the last row mid-glyph
     (the authored pattern of this sheet's own short-frame bands) */
  -webkit-mask-image:linear-gradient(180deg, #000 0, #000 calc(100% - 44px), transparent 100%) !important;
  mask-image:linear-gradient(180deg, #000 0, #000 calc(100% - 44px), transparent 100%) !important;
}
${S} .orr-statistics__wall { min-width:0; position:relative; z-index:1; }

/* the witnessed deeds: rungs hanging off a ladder rail, each by when it happened */
${S} .orr-statistics__rungs { list-style:none; margin:0 0 clamp(20px, 3vh, 40px); padding:0 0 0 24px; position:relative; }
${S} .orr-statistics__rungs::before { content:""; position:absolute; left:3px; top:12px; bottom:12px; width:1.5px; background:rgb(${BONE} / .4); }
${S} .orr-statistics__rung { position:relative; margin:0 0 clamp(16px, 2.4vh, 30px); }
${S} .orr-statistics__rung:last-child { margin-bottom:0; }
${S} .orr-statistics__rung::before { content:""; position:absolute; left:-21px; top:.6em; width:10px; height:1.5px; background:rgb(${BONE} / .6); }
${S} .orr-statistics__rung-title { margin:0; ${READ} font-weight:600; font-size:clamp(16px, min(1.05vw, 1.9vh), 20px); line-height:1.25; color:rgb(${WARM}); }
${S} .orr-statistics__rung-text { margin:3px 0 0; ${READ} font-size:clamp(13.5px, .82vw, 16.5px); line-height:1.4; color:rgb(${BONE} / .86); max-width:58ch; }
${S} .orr-statistics__rung-meta { margin:7px 0 0; ${LABEL} font-size:12px; letter-spacing:.18em; color:rgb(${BONE} / .78); }

/* the sheet under the deeds keeps its own groups (styled by statisticsLayouts.js); only its
   footing moves off the wall's last rung */
${S} .orr-statistics__sheet { margin:0; padding:0; }

/* a fresh ledger: one voice, then the scale of what would be counted */
${S} .orr-statistics__empty { margin:clamp(4px, 1vh, 10px) 0 0; max-width:52ch; }
${S} .orr-statistics__promise-scale { list-style:none; margin:clamp(18px, 3vh, 34px) 0 0; padding:0;
  max-width:min(680px, 100%); display:flex; flex-direction:column;
  /* framed as one card so the scale stops reading as loose rules. The frame's first alphas
     (.18/.025) vanished against the lit backdrop (bench 2026-11-14: the player read bare
     hairlines over a void) — the card wears the house E0 face, which registers. */
  border:1px solid rgb(${BONE} / .3); border-radius:2px;
  background:var(--sf-face, rgb(8 11 16 / .8));
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5));
  overflow:hidden; }
/* each reading the ledger will keep, ruled like the rows it becomes: the name, what it counts */
${S} .orr-statistics__promise-word { display:grid; grid-template-columns:clamp(96px, 8vw, 120px) minmax(0, 1fr); align-items:baseline;
  column-gap:clamp(14px, 2vw, 32px); padding:clamp(10px, 1.5vh, 16px) clamp(14px, 1.6vw, 22px); }
${S} .orr-statistics__promise-word + .orr-statistics__promise-word { border-top:1px solid rgb(${BONE} / .16); }
${S} .orr-statistics__promise-name { ${LABEL} font-size:12.5px; letter-spacing:.22em; color:rgb(${BONE} / .9);
  display:inline-flex; align-items:center; }
${S} .orr-statistics__promise-counts { ${READ} font-size:clamp(13.5px, min(.9vw, 1.7vh), 16px); line-height:1.4; font-weight:500; color:rgb(${BONE} / .78); }
/* Wide ledgers read the empty scale as one card: the note spans its rows and each row carries a quiet state tag. */
@media (min-width:641px) {
  ${S} .orr-statistics__empty, ${S} .orr-statistics__promise-scale { max-width:min(760px, 100%); }
  ${S} .orr-statistics__promise-word { grid-template-columns:clamp(96px, 8vw, 120px) minmax(0, 1fr) auto; }
  ${S} .orr-statistics__promise-word::after { content:"Not yet"; align-self:center; ${LABEL} font-size:12px; letter-spacing:.12em;
    color:rgb(${BONE} / .7); padding:2px 8px; border:1px solid rgb(${BONE} / .3); border-radius:999px; background:rgb(${BONE} / .08); white-space:nowrap; }
}
/* Phones keep the same state tag: the name and "Not yet" share the top line, and what the reading
   counts runs the full card width under them instead of squeezing into a second column. */
@media (max-width:640px) {
  ${S} .orr-statistics__promise-word { grid-template-columns:minmax(0, 1fr) auto; row-gap:6px; align-items:center; }
  ${S} .orr-statistics__promise-counts { grid-column:1 / -1; grid-row:2; }
  ${S} .orr-statistics__promise-word::after { content:"Not yet"; grid-column:2; grid-row:1; ${LABEL} font-size:12px; letter-spacing:.12em;
    color:rgb(${BONE} / .7); padding:2px 8px; border:1px solid rgb(${BONE} / .3); border-radius:999px; background:rgb(${BONE} / .08); white-space:nowrap; }
}
@media (max-height:460px) {
  ${S} .orr-statistics__promise-scale { margin-top:8px; }
  ${S} .orr-statistics__promise-word { padding:4px clamp(12px, 1.6vw, 18px); }
  ${S} .orr-statistics__promise-counts { font-size:12px; line-height:1.25; }
}

/* the career instrument: the hero reading, the short facts ruled under it */
${S} .orr-statistics__career { position:sticky; top:0; min-width:0; display:flex; flex-direction:column;
  gap:clamp(4px, .8vh, 10px); padding:clamp(6px, 1.2vh, 16px) 0 clamp(12px, 2vh, 28px); }
${S} .orr-statistics__career::before { ${POOL('-8% -18% -12% -26%')} }
${S} .orr-statistics__hero { display:flex; flex-direction:column; gap:clamp(4px, .8vh, 10px); }
${S} .orr-statistics__hero-label { ${LABEL} font-size:12px; letter-spacing:.24em; color:rgb(${BONE} / .82); }
${S} .orr-statistics__hero-n { margin:0; ${NUMERAL} font-size:clamp(52px, min(4.4vw, 8.5vh), 92px); line-height:.9; color:var(--dp-phos, #dfeeff);
  text-shadow:0 0 14px rgb(143 203 255 / .22); white-space:nowrap; }
${S} .orr-statistics__hero-u { ${LABEL} font-size:clamp(12px, .66vw, 14px); letter-spacing:.18em; color:rgb(${BONE} / .82); margin-left:10px; }
${S} .orr-statistics__hero-rule { height:1.5px; margin:clamp(8px, 1.4vh, 18px) 0 clamp(4px, .8vh, 10px);
  background:linear-gradient(90deg, rgb(${BONE} / .42), rgb(${BONE} / 0)); }
${S} .orr-statistics__facts { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; }
${S} .orr-statistics__fact { display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:baseline; column-gap:18px;
  padding:clamp(5px, .7vh, 9px) 0; border-top:1px solid rgb(${BONE} / .2); }
${S} .orr-statistics__fact:first-child { border-top:0; padding-top:0; }
${S} .orr-statistics__fact-w { ${LABEL} font-size:12px; letter-spacing:.18em; color:rgb(${BONE} / .8); }
${S} .orr-statistics__fact-n { ${NUMERAL} font-size:clamp(19px, 1.5vw, 27px); line-height:1.05; color:var(--dp-phos, #dfeeff);
  text-shadow:0 0 14px rgb(143 203 255 / .2); white-space:nowrap; }

/* narrow frames: one column; the career instrument condenses to a band over the wall —
   the width axis and tracking absorb the squeeze, the 12px floor holds */
@media (max-width:1100px) {
  ${S} > .sf-statistics.k-stage.orr-statistics__stage { grid-template-columns:minmax(0, 1fr) !important; row-gap:clamp(10px, 1.6vh, 20px) !important; }
  ${S} .orr-statistics__career { position:static; padding:0 0 clamp(6px, 1vh, 12px); }
  ${S} .orr-statistics__career::before { inset:-10% -12% -18% -8%; }
  ${S} .orr-statistics__hero { flex-direction:row; align-items:baseline; column-gap:clamp(14px, 2vw, 28px); }
  ${S} .orr-statistics__hero-n { font-size:clamp(38px, 5.4vw, 62px); }
  ${S} .orr-statistics__hero-rule { display:none; }
  ${S} .orr-statistics__facts { flex-direction:row; flex-wrap:wrap; column-gap:clamp(16px, 2.2vw, 36px); row-gap:2px; }
  ${S} .orr-statistics__fact { display:inline-flex; align-items:baseline; column-gap:9px; border-top:0; padding:0; }
  ${S} .orr-statistics__fact-n { font-size:clamp(16px, 1.7vw, 22px); }
}
`;

const A = 'html body #screens > .k-screen.con-achievements';

const ACHIEVEMENTS = `
/* achievements polish over constellationLayouts.js (kept here so that shared sheet stays owned by
   the research lane): the reading column's earned rim already carries the date, so nothing else
   in the column needs to. */
/* ui-polish-396: the reading column wears the promise-scale hairline card (1px bone / radius 10 /
   padded) the other readings wear (#898-#907), in place of the unbound shade pool that
   read as a bare Newgrounds plate; densify takes the radius 8 -> 6 on short and narrow frames.
   The first alphas (.18/.025) vanished against the lit backdrop — the Records Wall finding —
   so the card wears the house E0 face like the statistics sheet (bench 2026-11-15). */
${A} > .con-medal-read { box-sizing:border-box; padding:16px 18px;
  border:1px solid rgb(${BONE} / .3); border-radius:2px;
  background:var(--sf-face, rgb(8 11 16 / .8));
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5)); }
${A} > .con-medal-read::before { content:none; display:none; }
@media (max-height:820px) { ${A} > .con-medal-read { border-radius:2px; } }
@media (max-height:460px) { ${A} > .con-medal-read { border-radius:2px; } }
@media (max-height:400px) { ${A} > .con-medal-read { border-radius:2px; } }
/* short bands (651x461, 960x500): the card's padding would push its foot and head toward the title;
   trim the padding so the plate stays clear of ACHIEVEMENTS */
@media (max-height:519px) { ${A} > .con-medal-read { padding:10px 14px; } }
/* the 290px reading column of the 561-1000 bands: a slimmer inline pad keeps a two-word name on one line */
@media (min-width:561px) and (max-width:1000px) { ${A} > .con-medal-read { padding-inline:12px; } }
@media (max-width:760px) { ${A} > .con-medal-read { border-radius:2px; } }
@media (max-width:560px) { ${A} > .con-medal-read { padding:14px 16px; } }
/* the count figure pairs its numeral with its "of" word on one baseline */
${A} .con-medal-read__figure { align-items:baseline; }
/* the category words and their ruler are one row that never scrolls down, so the kit's foot fade only
   dimmed the counts, and its mask clipped what stood past the row's edge: ALL's "0/40", centred
   under a short word at the row's start, lost its 0 at 960x540 (as Help does for its one-row hang) */
${A} .k-hang.con-filters { -webkit-mask-image:none !important; mask-image:none !important; }

/* ── Frontend pass (2026-11-26) ───────────────────────────────────────────────────────────────────
   The reading stood its seal in the left half of the card and its words under it, so the right half
   stood empty at every size (242px of 538 at 1920x1080, 149px of 360 at 1440x900). From 1200px wide
   the card has the room, and seal and words stand side by side: the seal takes a little over a third
   of the card (it is sized in container units against the card, which is its own size container)
   and the words take the rest. Narrower, and in the one-column phone layout, the words stack as
   before. The five rows are fixed (kicker, name, line, figure, status): the seal spans them, an
   unused one is nothing tall, and the words carry their own air. */
@media (min-width: 1200px) {
  ${A} > .con-medal-read { container-type:inline-size; }
  ${A} > .con-medal-read:has(> .con-medal-read__dial) {
    display:grid; grid-template-columns:auto minmax(0, 1fr); grid-template-rows:repeat(5, auto);
    column-gap:18px; row-gap:0; align-items:center; align-content:center; }
  ${A} > .con-medal-read > .con-medal-read__dial {
    grid-column:1; grid-row:1 / span 5; align-self:center; --ms:min(clamp(150px, 12vw, 280px), 36cqw);
    width:var(--ms); height:var(--ms); margin:0 !important; }
  ${A} > .con-medal-read > :not(.con-medal-read__dial) { grid-column:2; min-width:0; }
  ${A} > .con-medal-read > :not(.con-medal-read__dial) + :not(.con-medal-read__dial) { margin-top:clamp(6px, 1.1vh, 14px) !important; }
}

/* Short densify 561–699: constellationCssSource only lifts the category row onto its own foot
   line when height ≥520, so a short window in this band (600/640/651×461) keeps filters beside
   Back and clips CAREER off the right edge (offR 76/36/25). Tighten gap, tracking and the hang's
   left margin so all five words clear without the extra foot row that would crush the stage. */
@media (min-width:561px) and (max-width:699px) and (max-height:519px) {
  ${A} .k-hang.con-filters { margin-left:clamp(6px, 1vw, 14px) !important; min-width:0; flex:1 1 0;
    overflow-x:auto !important; overflow-y:hidden !important; overscroll-behavior-x:contain;
    scrollbar-width:thin; scroll-padding-inline:10px; }
  /* The ruler and its counts share the full text width inside the existing navigation scroller. */
  ${A} .con-filters__scale { min-width:max-content; }
  ${A} .con-filters .k-words { gap:clamp(5px, .9vw, 10px) !important; padding:0 2px !important; }
  ${A} .con-filters .k-words > li { flex:none; }
  ${A} .con-filters .k-word { font-size:12px !important; letter-spacing:.04em !important; font-stretch:100% !important;
    min-height:26px; scroll-margin-inline:10px; }
  ${A} .con-filters .k-word:focus-visible { outline:2px solid var(--dp-hand, #f2b950) !important; outline-offset:-2px; }
  /* the reading's card leaves the 150px dial floor no head room under the title here; a 120px dial keeps it clear */
  ${A} .con-medal-read__dial { width:120px; height:120px; --ms:120px; }
}
/* No raster face beneath the cut. Silver is available, enamel denotes
   a held medal, and the amber outer gauge continues to show progress. */
${A} .con-medal, ${A} .con-medal-read__dial { --stamp:#c0ced2; --metal:#6e8794; }
${A} .con-medal[data-state="going"] { --stamp:#f5eddd; }
${A} :is(.con-medal,.con-medal-read__dial)[data-state="earned"] { --stamp:#ffe29a; --metal:#e2a34b; }
${A} .con-medal:is(:hover,:focus-visible,[aria-current="true"]) { --stamp:#fff1cb; --metal:#ffc358; }
${A} .con-medal.is-dim:not(:hover,:focus-visible,[aria-current="true"]) { --stamp:#8296a1; --metal:#425563; }
${A} :is(.con-medal__face,.con-medal-read__dial) .con-medal__glyph:has(.con-medal__emblem) {
  position:absolute; inset:16%; width:auto; height:auto; transform:none; opacity:1; }
${A} .con-medal__emblem :is(.con-emblem__core,.con-emblem__ring,.con-emblem__seal) { stroke:var(--stamp); }
${A} .con-medal__emblem .con-emblem__dot { fill:var(--stamp); }
${A} .con-medal__face .con-medal__emblem .con-emblem__core { stroke-width:3; }
${A} .con-medal__body { background:linear-gradient(140deg,#273e4c,#0b151f 65%); box-shadow:inset 0 0 0 1px var(--metal); }
${A} .con-medal__dial .con-medal__ghostband { stroke-width:1px; stroke:#a9c6de40; }
${A} .con-medal-read__dial { --stamp:#f7e9ca; }
${A} .con-medal-read__dial > .con-medal__body {
  background:radial-gradient(circle at center,#142531 0 54%,#080f17 55% 57%,transparent 58%),
    repeating-conic-gradient(#121e2b99 0deg 1deg,transparent 1deg 6deg),
    linear-gradient(135deg,#f3e4bf,#708390 32%,#273845 50%,#8dabb9 74%,#475767);
  box-shadow:inset 0 0 0 2px #101b22,inset 0 0 0 3px var(--metal),0 3px 12px #000a; }
${A} .con-medal-read__dial[data-state] .con-medal__glyph:has(.con-medal__emblem) { inset:20%; opacity:1; }
${A} .con-medal-read__dial .con-emblem__core { stroke-width:2.4; }
${A} .con-medal-read__dial[data-state="earned"] .con-medal__body {
  background:radial-gradient(circle,#102635 0 54%,#091016 55% 57%,transparent 58%),
    repeating-conic-gradient(#44250488 0deg 1deg,transparent 1deg 6deg),
    linear-gradient(135deg,#fff6be,#bf7617 32%,#60320a 50%,#ffda76 74%,#8c4114); }
@media (min-height:620px) and (min-width:1001px) {
  ${A} > .con-medal-read:has(> .con-medal-read__dial) { display:flex; align-items:flex-start; flex-direction:column; gap:8px; padding:clamp(18px,2vw,36px); }
  ${A} > .con-medal-read > .con-medal-read__dial { --ms:clamp(124px,min(13vw,22vh),248px); width:var(--ms); height:var(--ms); margin:0 0 16px !important; align-self:flex-start; }
  ${A} > .con-medal-read > .con-medal-read__dial:has(.con-medal-read__rim) { margin:0 0 36px 22px !important; }
}
`;

const CSS = STATISTICS + ACHIEVEMENTS;

export function injectMetaLedgerLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  const existing = doc.getElementById(STYLE_ID);
  if (existing) {
    // Statistics may have installed this shared sheet before the constellation sidecar loaded.
    // Reusing the node must still honor the caller's post-sidecar cascade ordering.
    if (doc.head.lastElementChild !== existing) doc.head.appendChild(existing);
    return;
  }
  ensureStyle(doc, STYLE_ID, CSS);
}
