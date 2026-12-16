// UI polish overlay for the Pause screen (design/frontend/ORRERY.md §6 Pause).
// The composition lives in screenLayouts.js + deckplate/screens.js (PAUSE); this sheet raises
// title/brief/ladder contrast, gives the foot real keycap boxes (settings rail grammar), lifts
// the 1080p band on head/brief/foot only (never the dial — arcRail places from getBoundingClientRect),
// and tightens the phone stack. Scoped to `.of-pause.orr-pause` / `.orr-pause--phone`; selectors/IDs unchanged.

import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-pause-layouts';
const BONE = '236 230 216';
const HOT = '248 244 234';
const P = 'html body #screens > .of-pause.orr-pause.orr-pause';
const PH = 'html body #screens > .of-pause.orr-pause--phone.orr-pause--phone';
// the phone column in a narrow desktop window (no data-sf-mobile, so the phone sheet's flow rules don't apply)
const PN = 'html:root:not([data-sf-mobile="1"]) body #screens > .of-pause.orr-pause--phone.orr-pause--phone';
const BOTH = 'html body #screens > .of-pause:is(.orr-pause, .orr-pause--phone)';
// the flat-system block's weight (the end of the sheet): two :root above every rule above it
const PF = 'html:root:root:root body #screens > .of-pause:is(.orr-pause, .orr-pause--phone)';
const PFN = 'html:root:root:root body #screens > .of-pause.orr-pause--phone';
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important;';
const HALO = 'text-shadow:0 0 2px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .9), 0 0 18px rgb(4 6 9 / .75) !important;';

// When pause takes the column instead of the dial. Below 761 wide always. Above it, the dial grows with
// the window's height (pivot and radius are fractions of H) while the longest group row (SHIP or
// REFERENCE, four verbs) keeps its width, so a narrow, tall window runs that row past the right edge
// even after the width split and the tight cut: 761×800 put RECORDS WALL at x 767–858. Measured on the
// bench, the dial fits while W ≥ ~780 + 0.3·(H − 700); each band below uses its narrowest width.
// pause.js matches the same list, so the sheet and the mount always agree.
const PAUSE_DIAL_TOO_TALL = [[761, 779, 637], [780, 799, 701], [800, 819, 767], [820, 849, 833], [850, 899, 933], [900, 960, 1100]];
export const PAUSE_COLUMN_QUERY = ['(max-width:760px)',
  ...PAUSE_DIAL_TOO_TALL.map(([lo, hi, h]) => `(min-width:${lo}px) and (max-width:${hi}px) and (min-height:${h}px)`)].join(', ');

export const PAUSE_LAYOUT_CSS = `
/* Keep the same return control on each direct child, including cached screens
   that also open from the title or in flight. Leave their own Esc hints intact. */
@media (min-width:1000px) and (min-height:650px) {
  html body #screens#screens > [data-from-pause] .k-foot .sf-back.k-word {
    display:inline-flex !important; align-items:center !important; min-height:42px !important;
    padding:9px 15px !important; box-sizing:border-box !important; font-size:15px !important;
    background:#14232c !important; border:1px solid #8ca8b7 !important; border-radius:0 !important;
    border-left:3px solid var(--dp-hand,#f2b950) !important; color:#f8f4ea !important; }
  html body #screens#screens > [data-from-pause] .k-foot .sf-back.k-word:is(:focus-visible,:hover) {
    color:#ffd98c !important; outline:2px solid currentColor !important; outline-offset:2px !important; }
}
/* Photo controls are siblings of Pause: keep each label in flow beside its own range. */
body.k-photo #screens > .sf-photo-bar {
  display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:12px 16px;
  max-width:calc(100vw - 2 * var(--k-margin)); pointer-events:auto; }
body.k-photo .sf-photo-control { display:inline-flex; align-items:center; gap:8px; margin:0; white-space:nowrap; }
body.k-photo .sf-photo-control input { width:clamp(90px, 12vw, 144px); margin:0; }

/* ---------- title: hotter bone + deeper halo so PAUSED cuts the held world ---------- */
${BOTH} .dp-title__name {
  color:rgb(${HOT}) !important; -webkit-text-fill-color:currentColor !important;
  ${HALO} text-shadow:0 0 2px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .92), 0 2px 18px rgb(0 0 0 / .55) !important; }
${BOTH} .dp-title__eyebrow { color:rgb(${BONE} / .82) !important;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .85) !important; }

/* ---------- flight brief: hierarchy — kicker / name / next / save ---------- */
/* ui-polish-398: flight brief wears the promise-scale hairline card (1px bone / radius 10 /
   padded); shade-pool ::before and console lit-face stand down. Densify radius 8→6.
   The first alphas (.18/.025) vanished against the paused live world — the Records Wall
   finding — so the face sits on the house E0 tokens (bench 2026-11-15). */
/* desktop dial brief stays position:absolute (screenLayouts); phone column stays in-flow */
${BOTH} .sf-pause-brief.orr-brief,
${BOTH} > .sf-pause-brief.orr-brief {
  isolation:isolate; box-sizing:border-box;
  border-image:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .3) !important; border-radius:10px !important;
  background:var(--sf-face, rgb(8 11 16 / .8)) !important;
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5)) !important;
  padding:16px 18px !important; }
${PH} .sf-pause-brief,
${PN} .sf-pause-brief {
  position:relative; isolation:isolate; box-sizing:border-box;
  border-image:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .3) !important; border-radius:10px !important;
  background:var(--sf-face, rgb(8 11 16 / .8)) !important;
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5)) !important;
  padding:16px 18px !important; }
${BOTH} .sf-pause-brief.orr-brief::before,
${BOTH} > .sf-pause-brief.orr-brief::before,
${PH} .sf-pause-brief::before,
${PN} .sf-pause-brief::before {
  content:none !important; display:none !important; }
@media (max-height:820px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { border-radius:8px !important; } }
@media (max-height:460px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { border-radius:8px !important; } }
@media (max-height:400px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { border-radius:6px !important; } }
@media (max-width:760px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { border-radius:8px !important; } }
/* short bands (651x461, 960x500): trim padding so the card stays clear of dial/foot */
@media (max-height:519px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { padding:10px 14px !important; } }
@media (max-width:560px) {
  ${BOTH} .sf-pause-brief.orr-brief, ${BOTH} > .sf-pause-brief.orr-brief,
  ${PH} .sf-pause-brief, ${PN} .sf-pause-brief { padding:14px 16px !important; } }
${BOTH} .sf-pause-brief .dp-etch,
${BOTH} .sf-pause-brief > .dp-etch.sf-slot-sub:first-child,
${BOTH} .orr-brief__kind {
  color:rgb(${BONE} / .9) !important; letter-spacing:.08em !important; ${LABEL}
  text-shadow:0 0 2px rgb(4 6 9), 0 0 10px rgb(4 6 9 / .8) !important; }
${BOTH} .sf-pause-brief .sf-slot-name,
${BOTH} .orr-brief__name {
  color:rgb(${HOT}) !important;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 12px rgb(4 6 9 / .85) !important; }
${BOTH} .orr-brief__name { font-size:max(20px, calc(22px * var(--sv, 1))) !important; }
${BOTH} .sf-pause-brief .dp-copy,
${BOTH} .sf-pause-brief .dp-copy.sf-muted {
  color:rgb(${BONE} / .86) !important;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 10px rgb(4 6 9 / .75) !important; }
${BOTH} .sf-pause-brief .dp-copy--fine,
${BOTH} .sf-pause-brief .sf-slot-sub:not(.dp-etch) {
  color:rgb(${BONE} / .82) !important; letter-spacing:.05em !important; }
${BOTH} .orr-brief__read { color:rgb(${BONE} / .86) !important; }
${BOTH} .orr-brief__read b { color:var(--dp-phos, rgb(223 238 255)) !important;
  text-shadow:0 0 10px rgb(160 200 255 / .35) !important; }
${BOTH} .orr-brief__track { stroke:rgb(${BONE} / .45) !important; }
${BOTH} .sf-pause-brief :is(a, [data-entity], .sf-entity, .sf-entity-link) {
  color:rgb(${HOT}) !important;
  box-shadow:none !important;
  text-decoration:none !important;
  border-bottom:0 !important; }
${BOTH} .sf-pause-brief :is(a, [data-entity], .sf-entity, .sf-entity-link):focus-visible {
  outline:2px solid rgb(255 253 248) !important;
  outline-offset:3px !important; }

/* desktop brief: a touch more air under the kicker */
${P} > .sf-pause-brief.orr-brief { top:clamp(88px, 11.5vh, 140px) !important;
  width:min(540px, 36vw) !important; }
${P} > .sf-pause-brief.orr-brief > .dp-etch.sf-slot-sub:first-child {
  display:flex !important; align-items:center !important; gap:14px !important; margin-bottom:10px !important; }
${P} > .sf-pause-brief.orr-brief > .dp-etch.sf-slot-sub:first-child::after {
  content:"" !important; width:56px; height:1px;
  background:linear-gradient(90deg, rgb(${BONE} / .45), rgb(${BONE} / 0)) !important; }

/* ---------- verb ladder: rest words + sector legends brighter on void ---------- */
${P} .orr-arcrail-host .dp-lit__item:not([data-awake]) {
  color:rgb(${BONE} / .86) !important; }
${P} .orr-arcrail-host .dp-lit__item--danger:not([data-awake]) {
  color:rgb(255 140 110 / .78) !important; }
/* ArcRail's active-word !important color outranks the shared dp-lit forced-colors rule.
   Restore a system text color for every Pause verb so the primary Resume word stays readable. */
@media (forced-colors:active) {
  ${P} .orr-arcrail-host .dp-lit__item {
    color:CanvasText !important; text-shadow:none !important; }
  ${BOTH} .sf-pause-words .dp-lit__item[data-hint]::after {
    color:CanvasText !important; border:1px solid CanvasText !important;
    background:Canvas !important; box-shadow:none !important; }
}
/* verb-row key hints (Resume Esc, Pilot Tree T, Photo P, Save F5 / Load F9): the same machine
   keycap as the foot strip, always present so the row's width is measured with it and never jumps.
   Outranks the rail's ::after reset (which hides the primary's lamp bead) and the light system's
   absolute primary bead, so the cap sits in flow after the label. */
${BOTH} .sf-pause-words .dp-lit__item[data-hint]::after {
  content:attr(data-hint) !important;
  display:inline-grid !important; place-items:center !important; flex:0 0 auto !important;
  position:static !important; left:auto !important; top:auto !important;
  translate:none !important; transform:none !important; width:auto !important;
  box-sizing:border-box !important; min-width:var(--dp-hint-h, 22px) !important; height:var(--dp-hint-h, 22px) !important;
  margin:0 !important; padding:0 6px !important;
  font-family:var(--dp-face-num, "Spline Sans Mono", ui-monospace, Consolas, monospace) !important;
  font-stretch:100% !important; font-variation-settings:normal !important; font-weight:500 !important;
  font-size:12px !important; line-height:1 !important; letter-spacing:.03em !important; text-transform:none !important;
  color:rgb(${BONE} / .82) !important;
  background:linear-gradient(180deg, rgb(${BONE} / .09), rgb(${BONE} / .045)), rgb(6 8 11 / .78) !important;
  border:1px solid rgb(${BONE} / .42) !important; border-image:none !important; border-radius:2px !important;
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .4) !important;
  opacity:1 !important; text-shadow:none !important;
}
${P} .orr-svg text.orr-arcrail__legend { fill:rgb(${BONE} / .92) !important; }
${P} .orr-svg .orr-arcrail__head.is-lit text.orr-arcrail__legend { fill:rgb(255 253 248) !important; }
${P} .orr-svg .orr-arcrail__lettering, ${P} .orr-svg .orr-arcrail__lettering text {
  fill:rgb(${BONE} / .72) !important; }
${P} .orr-svg .orr-arcrail__rule { stroke-opacity:1; }

/* phone column (no dial): group heads + bank verbs clearer */
/* Keep the column's words legible over the held world on both phones and narrow windows. */
${PH} > .dp-frame__body {
  background:linear-gradient(180deg, rgb(4 6 9 / .72), rgb(4 6 9 / .62) 70%, rgb(4 6 9 / .5)) !important;
  border-radius:4px; box-shadow:0 0 0 10px rgb(4 6 9 / .5) !important; }
${PH} :is(.k-words__group, .dp-lit__group) {
  color:rgb(${BONE} / .78) !important; letter-spacing:.08em !important;
  margin:calc(14px * var(--dp-s, 1)) 0 6px !important; }
${PH} .k-words__group::after { background:rgb(${BONE} / .28) !important; }
${PH} .sf-pause-words :is(.k-word, .dp-lit__item) {
  color:rgb(${BONE} / .88) !important; min-height:40px !important; }
${PH} .sf-pause-words .k-word:is(:hover, :focus-visible, [aria-current="true"], .is-lit, [data-awake]) {
  color:rgb(${HOT}) !important; }
${PH} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
${PH} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
  color:rgb(${HOT}) !important;
  text-shadow:0 0 1px rgb(255 226 178 / .45), 0 0 14px rgb(255 217 140 / .28) !important; }
${PH} .sf-pause-brief { margin:0 0 20px !important; padding-bottom:16px !important; }
${PH} .sf-pause-brief .sf-slot-name { font-size:21px !important; line-height:1.2 !important; }
/* the kind word (TRACKED) is an inline span: on its own line it no longer runs into the job's name */
${PH} .orr-brief__kind { display:block !important; margin:0 0 4px !important; line-height:16px !important; }
${PH} .sf-pause-brief .dp-copy { font-size:14.5px !important; color:rgb(${BONE} / .86) !important; }
${PH} .k-words--row { gap:12px 22px !important; row-gap:10px !important; }
${PH} .sf-pause-words :is(.k-word, .dp-lit__item) { letter-spacing:.05em !important; }

/* ---------- foot: real keycap boxes + verb labels (settings rail grammar) ---------- */
${BOTH} > .sf-pause-foot {
  align-items:center !important; gap:clamp(16px, 2vw, 28px) !important;
  min-height:44px !important; padding-top:4px !important; }
${BOTH} > .sf-pause-foot .sf-pause-foot__keys {
  display:flex !important; flex-wrap:wrap !important; align-items:center !important;
  gap:4px 0 !important; margin:0 !important;
  background:linear-gradient(0deg, rgb(${BONE} / .22) 0 1px, transparent 1px) 0 100% / 100% 100% no-repeat !important;
  padding:12px 0 13px !important; }
${BOTH} > .sf-pause-foot .dp-kbd.sf-pause-key,
${BOTH} > .sf-pause-foot .sf-pause-key.dp-kbd {
  display:inline-block !important; box-sizing:border-box !important;
  margin:0 14px 0 0 !important; padding:3px 7px 4px !important;
  font-family:var(--dp-face-num, "Spline Sans Mono", ui-monospace, Consolas, monospace) !important; font-stretch:100% !important;
  font-variation-settings:normal !important; font-weight:500 !important;
  font-size:12px !important; letter-spacing:.03em !important; line-height:1 !important; text-transform:none !important;
  color:rgb(${BONE} / .92) !important;
  background:linear-gradient(180deg, rgb(${BONE} / .09), rgb(${BONE} / .045)), rgb(6 8 11 / .72) !important; background-color:rgb(6 8 11 / .72) !important;
  border:1px solid rgb(${BONE} / .42) !important; border-image:none !important; border-radius:2px !important;
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .4) !important; vertical-align:baseline !important; }
${BOTH} > .sf-pause-foot .sf-pause-key-verb {
  ${LABEL} font-size:12px !important; letter-spacing:.08em !important;
  color:rgb(${BONE} / .88) !important; margin:0 22px 0 0 !important;
  vertical-align:baseline !important; line-height:1 !important; }
${BOTH} > .sf-pause-foot .dp-etch.dp-bar--end,
${BOTH} > .sf-pause-foot [data-role="version"] {
  color:rgb(${BONE} / .72) !important; letter-spacing:.14em !important;
  text-shadow:0 0 2px rgb(4 6 9) !important; }

/* short height: keep title clear of RESUME; foot stays one line of keycaps */
@media (max-height:800px) {
  ${P} .dp-title__name { font-size:clamp(34px, 5vh, 56px) !important; margin-bottom:12px !important; }
  ${P} > .sf-pause-brief.orr-brief { top:clamp(72px, 10vh, 110px) !important; width:min(460px, 38vw) !important; }
  ${BOTH} > .sf-pause-foot .sf-pause-key-verb { margin-right:16px !important; }
  ${BOTH} > .sf-pause-foot .sf-pause-foot__keys { padding:12px 0 12px !important; }
}

/* short desktop (≤640 tall, or ≤720 tall at ≤1100 wide; e.g. 960×540): the dial's SHIP / REFERENCE
   banks run out to ~x 720–840 at y 240–300, right where the brief's Next / Saved lines sat, so the
   words printed over each other. The brief becomes a top-right reading level with PAUSED and ends
   above the first long bank. */
/* …and on 1101–1439 × ≤800 (e.g. 1280×720, 1366×768) the 460px brief came down to y≈360 and its left edge
   met SHIP's LOCAL MAP (x≈815) at y 275, so the card crowded the bank; it takes the same top-right reading
   and ends above the banks (ui-polish-431) */
@media (min-width:701px) and (max-height:640px), (min-width:701px) and (max-width:1100px) and (max-height:720px),
  (min-width:1101px) and (max-width:1439px) and (max-height:800px) {
  ${P} > .sf-pause-brief.orr-brief { top:clamp(28px, 5vh, 52px) !important; margin-top:0 !important;
    width:min(400px, 42vw) !important; }
  ${P} > .sf-pause-brief.orr-brief > .sf-slot-name { gap:3px !important; }
  ${P} > .sf-pause-brief.orr-brief > .dp-etch.sf-slot-sub:first-child { margin-bottom:6px !important; line-height:16px !important; }
  ${P} > .sf-pause-brief.orr-brief > .sf-slot-name { margin-top:0 !important; }
  ${P} .orr-brief__kind { line-height:14px !important; margin-bottom:2px !important; }
  ${P} .orr-brief__name { font-size:19px !important; line-height:1.08 !important; }
  ${P} .orr-brief__read { margin-top:4px !important; gap:8px !important; }
  ${P} .orr-brief__ring { width:30px !important; height:30px !important; }
  ${P} .orr-brief__read b { font-size:22px !important; }
  ${P} > .sf-pause-brief.orr-brief > .dp-copy { margin-top:4px !important; line-height:16px !important; }
  ${P} > .sf-pause-brief.orr-brief > .dp-copy--fine { margin-top:2px !important; padding:0 !important; }
  /* the dial's outer rings run under the foot's first keys here (ESC / RESUME sat on the rim at
     960×540 and 800×600): the keycaps take a dark fill under their bone tint and the verbs a halo */
  ${P} > .sf-pause-foot .dp-kbd.sf-pause-key,
  ${P} > .sf-pause-foot .sf-pause-key.dp-kbd {
    background:linear-gradient(rgb(${BONE} / .1), rgb(${BONE} / .1)), rgb(6 8 11 / .94) !important; }
  ${P} > .sf-pause-foot .sf-pause-key-verb { text-shadow:0 0 3px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .9) !important; }
}

/* the console standard's lit face gave the brief 16/18px padding, which grew it ~20px past the
   first long bank again: at 960×540 its Saved line sat over OPERATIONS (AUTOMATION) / LOCAL MAP, and
   at 1024×768 its bottom edge touched them. In the same short and narrow windows the face keeps a
   12px inset, and in the shortest ones (rule above) the brief climbs level with PAUSED. */
@media (min-width:701px) and (max-height:640px), (min-width:701px) and (max-width:1100px) and (max-height:800px) {
  ${P} > .sf-pause-brief.orr-brief { padding:12px 16px !important; }
}

/* a very short window (≤520 tall, e.g. 800×500): the dial climbs to y≈190, so the brief keeps only
   the tracked job and its next step; the FLIGHT BRIEF kicker and the save note step aside (F5 / F9
   stay on the foot). */
@media (min-width:701px) and (max-height:520px) {
  ${P} > .sf-pause-brief.orr-brief > .dp-etch.sf-slot-sub:first-child,
  ${P} > .sf-pause-brief.orr-brief > .dp-copy--fine { display:none !important; }
}

/* narrow desktop (701–900 wide, e.g. 800×500): at the rail's full spacing the six keycaps + verbs need
   ~790px, so below ~890 wide CATEGORY / ITEM wrapped to a second line. The foot is a grid row sized
   by its content, so the extra line grew it upward and the first line rose into the dial's EXIT /
   MAIN MENU bank. Tighter keycaps, verbs and gaps keep the strip on one line down to 701 wide. */
@media (min-width:701px) and (max-width:900px) {
  ${P} > .sf-pause-foot .sf-pause-foot__keys { gap:4px 0 !important; }
  ${P} > .sf-pause-foot .dp-kbd.sf-pause-key,
  ${P} > .sf-pause-foot .sf-pause-key.dp-kbd {
    margin-right:5px !important; padding:3px 5px 4px !important; font-size:12px !important; letter-spacing:.1em !important; }
  ${P} > .sf-pause-foot .sf-pause-key-verb {
    font-size:12px !important; letter-spacing:.1em !important; margin-right:clamp(9px, 1.4vw, 14px) !important; }
}

/* ≤840 wide the strip has ≤744px (761×700: 665px), and at the 901px cut ←→ ITEM still wrapped under
   ESC from 761 to ~830 wide: tighten once more so it holds one line. */
@media (min-width:701px) and (max-width:840px) {
  ${P} > .sf-pause-foot .dp-kbd.sf-pause-key,
  ${P} > .sf-pause-foot .sf-pause-key.dp-kbd { margin-right:4px !important; padding:3px 4px 4px !important; font-size:12px !important; letter-spacing:.06em !important; }
  ${P} > .sf-pause-foot .sf-pause-key-verb { font-size:12px !important; letter-spacing:.05em !important; margin-right:9px !important; }
  ${P} > .sf-pause-foot .sf-pause-key-verb:last-child { margin-right:0 !important; }
}
/* narrow + short (≤560 tall): the foot's keys line and the version line close up, so the keys sit
   lower and leave a clear band under EXIT / MAIN MENU. */
@media (min-width:701px) and (max-width:900px) and (max-height:560px) {
  ${P} > .sf-pause-foot { row-gap:2px !important; }
  /* the dial's GAME bank reaches x≈510 at y≈228 here, and the brief starts left of that below 960
     wide, so the save note (last brief line) would print over LOAD; it steps aside (F5 / F9 stay on the foot). */
  ${P} > .sf-pause-brief.orr-brief > .dp-copy--fine { display:none !important; }
}

/* short desktop (≤520 tall, e.g. 844×390, 1024×440): the dial's last bank (EXIT / MAIN MENU) lands at
   ~0.72 of the height, but the foot sat a full 48px frame margin + a 2vw row gap above the bottom, so the
   keycap strip rose into EXIT. The foot seats on the bottom edge instead (14px margin, keys and build mark
   close up), which leaves a clear band of ~30px+ under EXIT. The dial is untouched: it places from the
   full-frame host, not the grid rows. */
@media (min-width:701px) and (max-height:520px) {
  ${P} { padding-bottom:14px !important; }
  ${P} > .sf-pause-foot { row-gap:6px !important; min-height:0 !important; padding-top:0 !important; }
  ${P} > .sf-pause-foot .sf-pause-foot__keys { padding:6px 0 7px !important; }
  ${P} > .sf-pause-foot [data-role="version"] { margin-block:0 !important; }
}
/* short desktop (521–640 tall, e.g. 960×540): the dial's outer rings reach y≈480, and the foot sat a
   48px frame margin + a row gap above the bottom, so ESC / RESUME / P PHOTO printed on the rim. The foot
   seats on the bottom edge as in the ≤520 rule, so the keycap strip lands below the dial's last ring. */
@media (min-width:701px) and (min-height:521px) and (max-height:640px) {
  ${P} { padding-bottom:16px !important; }
  ${P} > .sf-pause-foot { row-gap:6px !important; min-height:0 !important; padding-top:0 !important; }
  ${P} > .sf-pause-foot [data-role="version"] { margin-block:0 !important; }
}
/* narrow + very short (≤900 × ≤460, e.g. 844×390): the GAME bank's LOAD reaches x≈465 at y≈160, where
   the brief's Next line began (x 461). The brief climbs level with PAUSED and narrows so it starts right
   of LOAD (x≈485); Next still fits one line and ends above the SHIP bank. */
@media (min-width:701px) and (max-width:900px) and (max-height:460px) {
  ${P} > .sf-pause-brief.orr-brief { top:18px !important; width:min(330px, 40vw) !important; padding:10px 14px !important; }
}

/* 1080p band: lift head + brief + foot only — never the dial stage (arcRail getBoundingClientRect) */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${P} { --sv:1.12; }
  ${P} > .dp-frame__head { zoom:1.12; }
  ${P} > .sf-pause-brief.orr-brief { zoom:1.12; top:clamp(96px, 12vh, 152px) !important; width:min(560px, 34vw) !important; }
  ${P} > .sf-pause-foot { zoom:1.1; }
  ${P} .orr-brief__name { font-size:24px !important; }
  ${P} .orr-brief__read b { font-size:30px !important; }
}

/* phone: foot keycaps stay readable; brief kicker rule */
@media (max-width:700px) {
  ${PH} > .sf-pause-foot .sf-pause-foot__keys { gap:6px 0 !important; }
  ${PH} > .sf-pause-foot .sf-pause-key-verb { margin-right:14px !important; font-size:12px !important; }
  ${PH} .sf-pause-brief > .dp-etch.sf-slot-sub:first-child {
    display:flex !important; align-items:center !important; gap:12px !important; margin-bottom:8px !important; }
  ${PH} .sf-pause-brief > .dp-etch.sf-slot-sub:first-child::after {
    content:"" !important; flex:0 0 40px; height:1px;
    background:linear-gradient(90deg, rgb(${BONE} / .4), rgb(${BONE} / 0)) !important; }
}

/* phone densify (≤700 × ≤960): EXIT Main Menu sat +20 past the fold at 390×844 (+58 at 360×800)
   with Physics / Sandbox on the last rows. Tip-ff: live Light (dp-lit) grew the stack vs the
   overnight k-word pass — col gap stayed at --dp-rhythm (18px) and primary font/pad hit ~49px.
   Tighten brief, groups, col gap and primary sizing so Main Menu / Physics / Sandbox clear first
   paint; the screen stays the one scroll owner for the foot keycaps. */
@media (max-width:700px) and (max-height:960px) {
  ${PH} { gap:6px !important; }
  ${PH} .dp-frame__col { gap:6px !important; }
  ${PH} > .dp-frame__body { gap:6px !important; }
  ${PH} .sf-pause-brief { margin:0 0 4px !important; padding-bottom:14px !important; }
  ${PH} .sf-pause-brief .sf-slot-name { font-size:16px !important; line-height:1.1 !important; gap:2px !important; }
  ${PH} .orr-brief__kind { margin:0 0 1px !important; line-height:12px !important; }
  ${PH} .orr-brief__name { font-size:16px !important; line-height:1.1 !important; }
  ${PH} .sf-pause-brief .dp-copy { font-size:12px !important; line-height:1.2 !important; margin-top:1px !important; }
  ${PH} .sf-pause-brief .dp-copy--fine { margin-top:1px !important; padding:0 !important; }
  ${PH} .orr-brief__read { margin-top:1px !important; gap:4px !important; }
  ${PH} .orr-brief__ring { width:22px !important; height:22px !important; }
  ${PH} .orr-brief__read b { font-size:16px !important; }
  ${PH} :is(.k-words__group, .dp-lit__group) { margin:4px 0 1px !important; line-height:11px !important; }
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item) {
    min-height:32px !important; font-size:15px !important; line-height:1.15 !important;
    padding-top:1px !important; padding-bottom:1px !important; }
  ${PH} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
    min-height:40px !important; font-size:22px !important; line-height:1.05 !important;
    padding-top:4px !important; padding-bottom:4px !important; }
  ${PH} .k-words--row, ${PH} .sf-pause-words.dp-lit, ${PH} .sf-pause-words .dp-lit {
    gap:2px 12px !important; row-gap:1px !important; }
  ${PH} > .sf-pause-foot { min-height:0 !important; padding-top:0 !important; gap:6px !important; }
  ${PH} > .sf-pause-foot .sf-pause-foot__keys { padding:2px 0 4px !important; }
}

/* narrow desktop window (≤760 wide, no touch): pause.js gives it the phone column, but the phone sheet's
   flow rules are keyed to data-sf-mobile, so the grid cut the verb list off under REFERENCE and long
   names ran off the right edge. The same flow here: one scroll owner (the screen), rows that wrap.
   A narrow window too tall for the dial (PAUSE_COLUMN_QUERY) takes the same column. */
@media ${PAUSE_COLUMN_QUERY} {
  ${PN} { --dp-margin:clamp(20px, 6vw, 48px); display:flex !important; flex-direction:column !important;
    justify-content:flex-start !important; gap:18px !important; overflow-y:auto !important; overflow-x:hidden !important;
    min-height:0 !important; height:100% !important; max-height:100dvh !important; scroll-padding:12px 0 90px; }
  ${PN} > :is(.dp-frame__head, .dp-frame__body, .dp-frame__foot) {
    position:relative !important; inset:auto !important; width:100% !important; min-width:0 !important;
    max-height:none !important; flex:none !important; align-self:stretch !important; }
  ${PN} > .dp-frame__body { grid-template-columns:minmax(0, 1fr) !important; }
  ${PN} > .dp-frame__body > .dp-frame__col { min-width:0 !important; max-width:100% !important; }
  ${PN} .dp-title__name { font-size:clamp(28px, 8vw, 42px) !important; }
  ${PN} .sf-pause-brief { max-width:100% !important; }
  ${PN} .sf-pause-brief .sf-slot-name { font-size:20px !important; overflow-wrap:anywhere; }
  ${PN} .k-words--row { flex-wrap:wrap !important; gap:8px 18px !important; }
}
/* narrow column densify (same fold as the phone rule): EXIT Main Menu clears at 390×844 / 360×800.
   PAUSE_COLUMN_QUERY already owns the scroll; this only shortens the stack (incl. dp-lit tip-ff). */
@media (max-width:760px) and (max-height:960px) {
  ${PN} { gap:6px !important; }
  ${PN} .dp-frame__col { gap:6px !important; }
  ${PN} > .dp-frame__body { gap:6px !important; }
  ${PN} .sf-pause-brief { margin:0 0 4px !important; padding-bottom:14px !important; }
  ${PN} .sf-pause-brief .sf-slot-name { font-size:16px !important; line-height:1.1 !important; gap:2px !important; }
  ${PN} .orr-brief__kind { margin:0 0 1px !important; line-height:12px !important; }
  ${PN} .orr-brief__name { font-size:16px !important; line-height:1.1 !important; }
  ${PN} .sf-pause-brief .dp-copy { font-size:12px !important; line-height:1.2 !important; margin-top:1px !important; }
  ${PN} .sf-pause-brief .dp-copy--fine { margin-top:1px !important; padding:0 !important; }
  ${PN} .orr-brief__read { margin-top:1px !important; gap:4px !important; }
  ${PN} .orr-brief__ring { width:22px !important; height:22px !important; }
  ${PN} .orr-brief__read b { font-size:16px !important; }
  ${PN} :is(.k-words__group, .dp-lit__group) { margin:4px 0 1px !important; line-height:11px !important; }
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item) {
    min-height:32px !important; font-size:15px !important; line-height:1.15 !important;
    padding-top:1px !important; padding-bottom:1px !important; }
  ${PN} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
    min-height:40px !important; font-size:22px !important; line-height:1.05 !important;
    padding-top:4px !important; padding-bottom:4px !important; }
  ${PN} .k-words--row, ${PN} .sf-pause-words.dp-lit, ${PN} .sf-pause-words .dp-lit {
    flex-wrap:wrap !important; gap:2px 12px !important; row-gap:1px !important; }
  ${PN} > .sf-pause-foot { min-height:0 !important; padding-top:0 !important; gap:6px !important; }
  ${PN} > .sf-pause-foot .sf-pause-foot__keys { padding:2px 0 4px !important; }
}
/* The column already scrolls as one surface. Coarse-pointer users keep a full touch target
   outside the phone/narrow densify band. Inside that band, 44px cannot clear EXIT→Main Menu at
   360×800 after the live Light (dp-lit) migration — keep a 40px floor (primary already 40) so
   fold clearance wins; scroll-margin still helps focused keys. */
@media (any-pointer:coarse) {
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item),
  ${PH} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"],
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item),
  ${PN} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
    min-height:44px !important; scroll-margin-block:12px;
  }
}
@media (max-width:700px) and (max-height:960px) and (any-pointer:coarse) {
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item) {
    min-height:36px !important; scroll-margin-block:10px;
  }
  ${PH} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PH} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
    min-height:40px !important; scroll-margin-block:10px;
  }
}
@media (max-width:760px) and (max-height:960px) and (any-pointer:coarse) {
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item) {
    min-height:36px !important; scroll-margin-block:10px;
  }
  ${PN} .sf-pause-words :is(.k-word.k-word--primary, .dp-lit__item.dp-lit__item--primary),
  ${PN} .sf-pause-words :is(.k-word, .dp-lit__item)[data-action="pause-0"] {
    min-height:40px !important; scroll-margin-block:10px;
  }
}
/* phone foot (≤480 wide): the keycaps and verbs are flat siblings in a wrapping row, so at 390 the
   line broke between F5 and QUICK SAVE and the key sat orphaned at the end of the first line. A grid
   of two key/verb column pairs keeps every cap beside its verb and stacks the rows in clean columns
   (three pairs per row would run QUICK SAVE past the column edge at 390). */
@media (max-width:480px) {
  :is(${PH}, ${PN}) > .sf-pause-foot .sf-pause-foot__keys {
    display:grid !important; grid-template-columns:max-content minmax(0, 1fr) max-content minmax(0, 1fr) !important;
    align-items:center !important; gap:8px 0 !important; }
  :is(${PH}, ${PN}) > .sf-pause-foot .sf-pause-key-verb { margin-right:12px !important; }
}

/* ---------- the flat system (src/ui/orrery/stationFlatLayouts.js) ---------- */
/* The held world is dimmed by one flat veil, not by a pool of shade under the dial; the title, the verbs and every
   label read in sentence case without tracking and carry no halo; the flight brief is a flat plate. The dial's
   own drawing (rings, needle, group legends) stays. */
${PF} { background:linear-gradient(100deg,#050a0ff0,#070d13c2 38%,#06070a40 80%) !important; font-synthesis:none; font-variant-numeric:tabular-nums; }
${PF} :where(*) { text-shadow:none !important; }
${PF} .orr-arcrail__glow { display:none !important; }
${PF} :is(.dp-title__name, .dp-title__eyebrow, .dp-etch, .dp-copy, .dp-read, .sf-slot-sub, .orr-brief__kind, .orr-brief__name, .dp-lit__item,
  .sf-pause-words .k-word, .dp-menu__label) {
  text-transform:none !important; letter-spacing:0 !important; }
${PF} .dp-title__name { font-size:clamp(34px, 4.6vh, 48px) !important; line-height:1.05 !important; letter-spacing:-.02em !important;
  font-variation-settings:"wdth" 115, "wght" 800 !important; text-shadow:var(--dp-fin-ink-drop) !important; }
${PF} :is(.dp-etch, .orr-brief__kind, .sf-pause-brief .sf-slot-sub:not(.dp-etch)) { color:rgb(242 240 234 / .64) !important; }
${PF} .sf-pause-brief, ${PF} .sf-pause-brief.orr-brief, ${PF} > .sf-pause-brief.orr-brief {
  background:linear-gradient(105deg,#14232cfa,#090f16ef) !important;
  border:0 !important; border-left:3px solid var(--dp-hand,#f2b950) !important;
  box-shadow:inset 0 1px #c4e3f547, inset 0 -1px #c4e3f533 !important;
  border-radius:0 !important; clip-path:polygon(0 0,calc(100% - 16px) 0,100% 16px,100% 100%,0 100%) !important; }
${PF} .sf-pause-brief > .dp-etch.sf-slot-sub:first-child {
  color:var(--dp-hand-hot,#ffd98c) !important; letter-spacing:.14em !important; text-transform:uppercase !important; }
${PF} .dp-title__name::before {
  content:""; display:inline-block; width:.42em; height:.76em; margin-right:.36em;
  background:linear-gradient(90deg,currentColor 36%,transparent 36% 64%,currentColor 64%); color:var(--dp-hand,#f2b950); }
${PF} .orr-arcrail-host:not(.orr-arcrail-host--grouped) .dp-lit__item:not(.dp-lit__item--primary) {
  font-size:clamp(18px,2.65vh,28px) !important; font-variation-settings:"wdth" 104,"wght" 630 !important; }
${PF} .orr-arcrail-host .dp-lit__item--primary[data-awake]:focus-visible {
  color:#101319 !important; background:var(--dp-hand-hot,#ffd98c) !important;
  box-shadow:0 0 0 7px var(--dp-hand-hot,#ffd98c) !important;
  outline:2px solid #fff1c4 !important; outline-offset:8px !important; border-radius:0 !important; }
${PF} > .sf-pause-brief.orr-brief > .dp-etch.sf-slot-sub:first-child::after,
${PF} .sf-pause-brief > .dp-etch.sf-slot-sub:first-child::after { display:none !important; }
${PF} .orr-brief__read b { color:#f2f0ea !important; font-variant-numeric:tabular-nums; }
${PF} .orr-arcrail-host .dp-lit__item {
  transition:color 140ms ease-out, transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${PF} .orr-arcrail-host .dp-lit__item:not([data-awake]) { color:rgb(242 240 234 / .78) !important; }
${PF} .orr-arcrail-host .dp-lit__item--danger:not([data-awake]) { color:#ff9a8c !important; }
${PF} .orr-arcrail-host .dp-lit__item:is(:hover, :focus-visible) { color:#f2f0ea !important; transform:translateX(2px); }
${PF} .orr-arcrail-host .dp-lit__item--danger:is(:hover, :focus-visible) { color:#ffb3a8 !important; }
${PF} .orr-arcrail-host .dp-lit__item:focus-visible { outline:2px solid #f2b950 !important; outline-offset:4px !important;
  background:none !important; background-image:none !important; box-shadow:none !important; border-radius:4px !important; }
/* the big Resume word's ring needs room to breathe: at a 4px offset the ring sat on its first and last
   letters (bench 1920x1080, the arrival state after Esc) */
${PF} .orr-arcrail-host .dp-lit__item--primary:focus-visible { outline-offset:8px !important; border-radius:6px !important; }
${PF} .orr-arcrail-host .dp-lit__item[data-awake] { color:#f2f0ea !important; }
${PF} .orr-arcrail-host .dp-lit__item--primary[data-awake] { color:#ffd98c !important; }
/* Hit areas. The rail's verbs were 18-21px tall words. Each is now at least 32px tall (44px on a phone) by
   growing its box, not its type: the arc rail centres every verb on its row line from its measured box, so the
   words stay where they were. The objective link in the brief is an inline span, so its padding grows its
   hit box without moving a line. */
${PF} .orr-arcrail-host .dp-lit__item { min-height:32px !important; box-sizing:border-box !important;
  display:inline-flex !important; align-items:center !important; }
/* the taller box reaches up toward its row's head (GAME, SHIP...), so the ring hugs the box: at the old 4px offset
   it ran through the head's letters and read 1.2:1 against them */
${PF} .orr-arcrail-host .dp-lit__item:not(.dp-lit__item--primary):focus-visible { outline-offset:0 !important;
  box-shadow:0 0 0 6px rgb(4 6 9 / .9) !important; }
/* Pilot Tree banks first under its group head: at the shared offset its ring band crosses the
   head's bright letters (1.2:1). Its hint keycap is unique in the column, so the ring steps out. */
${PF} .orr-arcrail-host .dp-lit__item[data-hint="T"]:focus-visible { outline-offset:5px !important; }
${PF} .orr-brief__name .sf-entity-link { padding-block:6px !important; }
${PFN} .sf-pause-words :is(.k-word, .dp-lit__item) { min-height:44px !important; min-width:44px !important; box-sizing:border-box !important; }
${PFN} .orr-brief__name .sf-entity-link { padding-block:14px !important; }
/* foot keycaps: shared outdented HUD keycap finish */
${PF} > .sf-pause-foot .dp-kbd.sf-pause-key,
${PF} > .sf-pause-foot .sf-pause-key.dp-kbd {
  background:var(--dp-fin-key-face), #16181f !important;
  border:1px solid rgb(255 255 255 / .18) !important;
  border-radius:4px !important;
  box-shadow:var(--dp-fin-key) !important;
  color:#f4f5f7 !important; }
${PF} > .sf-pause-foot .sf-pause-key-verb { text-shadow:var(--dp-fin-ink-drop) !important; }
/* verb-row key hints take the same smoked keycap finish as the foot strip */
${PF} .sf-pause-words .dp-lit__item[data-hint]::after {
  background:var(--dp-fin-key-face), #16181f !important;
  border:1px solid rgb(255 255 255 / .18) !important;
  border-radius:4px !important;
  box-shadow:var(--dp-fin-key) !important;
  color:rgb(242 240 234 / .78) !important; }
/* the phone column's words are keys: the current one by its gold edge */
${PFN} .sf-pause-words :is(.k-word, .dp-lit__item)[aria-current="true"] {
  background:var(--dp-fin-sheen), rgb(242 185 80 / .16) !important;
  box-shadow:inset 0 0 0 1px #f2b950, var(--dp-fin-bevel) !important; border-radius:6px !important; color:#ffd98c !important; }
${PFN} .sf-pause-words :is(.k-word, .dp-lit__item):is(:hover, :focus-visible):not([aria-current="true"]) {
  background:var(--dp-fin-key-face), rgb(255 255 255 / .06) !important; box-shadow:var(--dp-fin-bevel) !important; }
${PFN} .sf-pause-words :is(.k-word, .dp-lit__item):focus-visible { outline:2px solid #f2b950 !important; outline-offset:3px !important; }
${PFN} .sf-pause-words :is(.k-word, .dp-lit__item)[aria-current="true"]:focus-visible { outline-color:#fff !important; }
html.sf-reduce-motion ${PF} .orr-arcrail-host .dp-lit__item { transition:none !important; }
html.sf-reduce-motion ${PF} .orr-arcrail-host .dp-lit__item:is(:hover, :focus-visible) { transform:none !important; }
/* the dial's group legends keep the size and tracking arcRail.js measures its rules by (a different size or
   tracking stalls its layout wait); only the stroke halo goes, and the rest tone is muted */
${PF} .orr-svg text.orr-arcrail__legend { fill:rgb(242 240 234 / .72) !important; stroke:none !important; paint-order:normal !important; }
${PF} .orr-svg .orr-arcrail__head.is-lit text.orr-arcrail__legend { fill:rgb(242 240 234 / .9) !important; }
`;

export function injectPauseLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, PAUSE_LAYOUT_CSS);
}
