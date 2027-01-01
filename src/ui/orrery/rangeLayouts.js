// src/ui/orrery/rangeLayouts.js — densify overlays for The Range (screens/range.js).
// Range keeps its canvas/kit sheet in range.js (KIT_SPEC §12 one local style block). This file
// owns short-desktop composition that the in-file ≤460 densify missed by one pixel: densify
// short heights 461–500 (651×461 / 700×461 / 801×461) still left RULES / BESTIARY / CLOSE and
// the run gauge below the frame, and squeezed the course (k-stage) to 0px. Raising the
// very-short band to ≤500 and stacking the run under the drawer tabs restores the tabs on
// glass and hands the course its leftover band. Desktop only — phones keep the mobile sheet.
// Injected from range.js after the local sheet so these rules win by document order.
//
// Do NOT floor the stage with minmax() here: pin(foot) sets flex-wrap:wrap !important, so a
// height-bound column foot spills the tabs into a second column past the right edge. Compress
// the title and ladder instead; the grid's minmax(0,1fr) stage takes whatever is left.

import { ensureStyle } from '../kit/style.js';

const STYLE_ID = 'sf-orrery-range-layouts';

const R = 'html:root:not([data-sf-mobile="1"])';
const S = `${R} body #screens #sf-range`;
const T = `${R} #sf-range`;
// one class more than the in-file sheet's desktop rules (range.js), for the flat-system block below
const TX = `${R}:root #sf-range`;

const buildStyles = () => `
/* ui-polish-365: densify short desktop ≤1100 × ≤500 (covers 651/700/801×461). The in-file
   very-short band stopped at max-height:460, so 461 kept the ≤640 packing — title ~185px and a
   five-row ladder — and pushed RULES / BESTIARY / CLOSE + the run gauge off the foot while the
   course collapsed to 0px. Same compressions as the ≤460 band, plus a ladder height bound and
   the run stacked under the drawer tabs so Rules/Bestiary/Close stay inside the foot width. */
@media (max-width: 1100px) and (max-height: 500px) {
  ${S} { padding: 10px 24px 6px; row-gap: 4px; }
  ${S} > .k-corner { top: 10px; right: 24px; }
  ${T} .k-title { padding-right: 120px; }
  ${T} .k-hero__n { font-size: 26px; line-height: 1; }
  ${T} .k-title > p {
    font-size: 12px; line-height: 15px;
    display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
  }
  ${T} .k-title > p + p { font-size: 12px; line-height: 15px; }
  ${T} .sf-range__verbs { margin-top: 2px; column-gap: 14px; }
  ${T} .sf-range__verbs .orr-lampkey { min-height: 28px !important; font-size: 12px !important; }
  ${T} .k-foot { row-gap: 3px; min-height: 0; }
  ${T} .sf-range__ladder {
    column-gap: 8px;
    /* Keep at most two readable rows: the 161px ladder at 700×461 reduced the
       flight course to a thin strip. Remaining rungs stay in this scroll owner. */
    max-height: clamp(44px, calc(100dvh - 360px), 80px);
    /* Wide ladders wrap into rows; narrow ladders run horizontally. Both axes must remain
       scrollable once height is bounded, otherwise later wrapped rungs cannot be reached. */
    overflow: auto;
    scroll-padding: 6px;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    min-height: 0;
  }
  ${T} .sf-range__ladder::before { height: 6px; margin-bottom: 0; }
  ${T} .sf-range__ladder > li { padding-bottom: 5px; }
  ${T} .sf-range__ladder > li::before { height: 5px; bottom: 0; }
  ${T} .sf-range__ladder .sf-range__word { min-height: 28px; padding: 1px 0; letter-spacing: .04em; font-size: 12px; }
  ${T} .sf-range__dossier { padding: 2px 2px; font-size: 12px; gap: 12px; letter-spacing: .08em; }
  ${T} .sf-range__tabs {
    display: flex; flex-wrap: wrap; align-items: center;
    width: 100%; max-width: 100%; box-sizing: border-box;
    column-gap: 14px; row-gap: 4px;
  }
  ${T} .sf-range__run {
    flex: 1 0 100%;
    margin-left: 0 !important;
    max-width: 100%;
    box-sizing: border-box;
    font-size: 12px; gap: 6px; padding: 0;
    letter-spacing: .06em;
    justify-content: flex-start;
  }
  ${T} .sf-range__run svg { width: 28px; height: 28px; }
  ${T} .sf-range__run .sf-range__run-best {
    flex: 1 1 auto; min-width: 0; white-space: normal; line-height: 14px;
  }
  ${S} .sf-range__drawer { width: 240px; }
  ${T} .k-stage:has(> .sf-range__drawer.is-open) .sf-range__box { right: calc(240px + var(--k-gap)); }
}
/* ui-polish-438: the rung ladder in one voice. The type governor sets any uppercase label of 7+
   words in sentence case, so the four long FIELD rungs ("A ring shoves mass out to a berm" ...)
   read in sentence case while the twelve short ones stayed tracked capitals in the same row
   (ui-bench still, 2026-11-09). Every rung now reads in the governor's sentence voice. */
${T} .sf-range__ladder .sf-range__word { text-transform: none; letter-spacing: .005em; font-size: 13px; font-weight: 500; }

/* ==== the flat system (stationFlatLayouts.js) ================================================= */
/* The Range reads like the rest of the game: the rule's name is a sentence-case title, labels are sentence case
   and untracked, a word key is muted words over one hairline, and the rung you are on is marked by a gold
   underline alone (the tick under every rung and the lit bead under the current one were ruler marks that read
   as dirt at 13px). */
${TX} :is(.sf-range__word, .sf-range__run, .sf-range__dossier, .k-hero__w, .sf-range__progress) { text-transform: none !important; letter-spacing: 0 !important; text-shadow: none !important; }
${TX} .sf-range__rule { text-transform: none !important; letter-spacing: -.02em !important; font-size: 40px !important; line-height: 1.05 !important; text-shadow: none !important; }
${TX} .sf-range__word { color: rgb(242 240 234 / .72) !important; text-decoration-line: underline !important; text-decoration-style: solid !important;
  text-decoration-color: rgb(255 255 255 / .2) !important; text-decoration-thickness: 1px !important; text-underline-offset: 5px !important; }
${TX} .sf-range__word:is(:hover, :focus-visible) { color: #f2f0ea !important; text-decoration-color: rgb(255 255 255 / .5) !important; }
${TX} .sf-range__word:is([aria-pressed="true"], [aria-current="true"]) { color: #f2f0ea !important; text-decoration-color: #f2b950 !important; text-decoration-thickness: 2px !important; }
/* the verbs beside Next rule (Again, Try it empty) and the drawer keys (Rules, Bestiary, Close) are
   secondary keys, the same hairline key Save/Load and the station foot use: as underlined 12px words
   beside an amber key they read as web links, not controls. The rung ladder keeps its underline voice. */
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word {
  display: inline-flex !important; align-items: center !important; box-sizing: border-box !important;
  min-height: 32px !important; padding: 0 12px !important; margin: 0 !important;
  font-size: 13px !important; font-weight: 600 !important; line-height: 1 !important; color: #f2f0ea !important;
  text-decoration: none !important; background: #1a1a1d !important; background-image: none !important;
  border: 1px solid rgb(255 255 255 / .16) !important; border-radius: 2px !important; box-shadow: var(--dp-fin-key, none) !important;
  transition: background-color 120ms ease-out, border-color 120ms ease-out, transform var(--dp-d-press, 80ms) var(--dp-ease-out, ease-out); }
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:is(:hover, :focus-visible) { background-color: #26262a !important; border-color: rgb(255 255 255 / .3) !important; }
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:active { transform: translateY(1px); }
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:focus-visible { outline: 2px solid #f2b950 !important; outline-offset: 2px !important; }
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:is([aria-pressed="true"], [aria-current="true"]) {
  background-color: rgb(242 185 80 / .14) !important; border-color: #f2b950 !important; color: #ffd98c !important; }
${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:is(:disabled, [aria-disabled="true"]) { opacity: .45 !important; cursor: not-allowed !important; }
${TX} :is(.sf-range__verbs, .sf-range__tabs) { column-gap: 8px !important; align-items: center !important; }
html.sf-reduce-motion ${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word { transition: none !important; }
html.sf-reduce-motion ${TX} :is(.sf-range__verbs, .sf-range__tabs) .sf-range__word:active { transform: none; }
${TX} .sf-range__ladder .sf-range__word { text-decoration-line: none !important; }
${TX} .sf-range__ladder .sf-range__word:is([aria-current="true"]) { text-decoration-line: underline !important; }
${TX} .sf-range__ladder > li { padding-bottom: 4px !important; }
${TX} .sf-range__ladder > li::before, ${TX} .sf-range__ladder > li:has(> [aria-current="true"])::after { content: none !important; display: none !important; }
/* The recognition print shares the name row so it doesn't displace the counter.
   The print is decorative. The name and class stay live in forced colours. */
#sf-range .sf-range__facts .k-row:first-child:has(.sf-range__profile) {
  position:relative; box-sizing:border-box; padding-right:45%; min-height:58px;
  display:flex; flex-direction:column; justify-content:center; gap:0;
}
#sf-range .sf-range__facts .k-row:first-child:has(.sf-range__profile) > span { flex:none; }
#sf-range .sf-range__facts .sf-range__profile {
  position:absolute; right:1%; width:43%; top:50%; transform:translateY(-50%); pointer-events:none;
}
html:root body #screens #sf-range .sf-range__drawer.is-open:not([hidden]) {
  padding:12px 14px; border-left:1px solid #546771;
  background:linear-gradient(135deg,#152632f2,#070d13f7 65%) !important;
  scrollbar-color:#81949b #101820;
}
#sf-range .sf-range__facts .k-row { border-bottom:1px solid #9bb7bf30; }
#sf-range .sf-range__facts .k-row__sub { color:#b0c5ce; font-size:13px; }
#sf-range .sf-range__facts .k-row__name { color:#f3ecde; }
#sf-range .sf-range__facts .k-row.is-prose .k-row__name { color:#ffdb95; }
@layer base {
  #screens #sf-range .sf-range__drawer .k-row:focus-visible,
  #screens #sf-range .sf-range__ladder button.sf-range__word:focus-visible {
    outline:2px solid #ffefcf !important; outline-offset:-4px !important;
    box-shadow:inset 0 0 0 6px #070d13 !important;
  }
  #screens #sf-range .sf-range__ladder button.sf-range__word[aria-current="true"]:focus-visible {
    outline-color:#201b12 !important; outline-offset:-5px !important; box-shadow:none !important;
  }
}
@media (min-width:1100px) and (min-height:640px) {
  ${TX} .sf-range__ladder { display:grid !important; width:100%; grid-template-columns:repeat(5,minmax(0,1fr)); gap:3px !important;
    counter-reset:lesson; background:#070b10b8; }
  ${TX} .sf-range__ladder::before { display:none !important; }
  ${TX} .sf-range__ladder > li { display:flex; align-items:center; position:relative; counter-increment:lesson; min-width:0; padding:0 !important; }
  ${TX} .sf-range__ladder [data-range-check]:not([hidden]) { position:absolute; right:6px; pointer-events:none; }
  ${TX} .sf-range__ladder > li > button.sf-range__word {
    width:100%; min-width:0; min-height:32px; height:100%; box-sizing:border-box; text-align:left; justify-content:flex-start;
    white-space:normal !important; text-wrap:pretty; overflow-wrap:anywhere; flex:1 1 0%;
    display:flex; align-items:center; gap:8px; font-size:clamp(13px,1.03vw,17px) !important; line-height:1.15;
    padding:4px 16px 4px 8px !important; background:#111c25e8 !important; color:#e0e6e7 !important; text-decoration:none !important;
    transition:background-color .14s ease, color .14s ease;
  }
  ${TX} .sf-range__ladder > li > button.sf-range__word::before { content:counter(lesson,decimal-leading-zero) !important; position:static !important;
    display:inline-block !important; flex:none; width:auto; height:auto; background:none !important; font:650 12px/1 var(--dp-face-num,monospace); color:#8ca6b4; }
  ${TX} .sf-range__ladder > li > button.sf-range__word:is(:hover,:focus-visible) { background:#2c4250 !important; color:white !important; }
  ${TX} .sf-range__ladder > li > button.sf-range__word[aria-current="true"] { background:#f5ba47 !important; color:#100e09 !important; }
  ${TX} .sf-range__ladder > li > button.sf-range__word[aria-current="true"]::before { color:#553917; }
  ${TX} .sf-range__ladder > li > button.sf-range__word:focus-visible { outline:2px solid #fff !important; outline-offset:-3px !important; }
  ${TX} .sf-range__ladder > li > button.sf-range__word[aria-current="true"]:focus-visible { outline-color:#181611 !important; }
  ${TX} .sf-range__ladder > li:has([aria-current="true"]) [data-range-check] { color:#1e180e; }
}
@media (forced-colors:active) {
  #sf-range .sf-range__ladder button[aria-current="true"] { text-decoration:underline !important; border:2px solid Highlight !important; }
}
${TX} .sf-range__dossier { border-color: rgb(255 255 255 / .13) !important; }
${TX} .sf-range__run :is(.sf-range__run-best, .sf-range__run-clock) { color: #f2f0ea !important; }
`;

/** Idempotent: the Range mounts once per bench/session; the densify sheet lands once per doc. */
export function injectRangeLayouts(doc = globalThis.document) {
  ensureStyle(doc, STYLE_ID, buildStyles);
}
