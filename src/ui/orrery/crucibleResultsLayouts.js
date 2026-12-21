/* Voice (2026-11-23): the Swarm front's — bone text, gold for the one primary or chosen thing, neutral
   hairlines on flat dark plates. No bevels, top gradient rules, ice borders or clipped corners; a rule that
   adds one back is a regression, not a flourish. */
// UI polish overlay for the Crucible results plate (bench id `crucible-results`).
// The composition lives in screenLayouts.js; this sheet turns the left column into ONE scroll
// column (figures, the run, the build, then the sheet, combo and share) instead of two clipped
// scrollers, rules each band title with a hairline, gives the share codes a field, lifts the
// 1080p band and stacks the plate on a phone. Scoped to `.sf-crucible-results.has-deathdial`;
// selectors and IDs unchanged, no new DOM.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { playMechanical } from '../deckplate/transition.js';

const STYLE_ID = 'orr-crucible-results-style';
const BONE = '236 230 216';
const VOID = '5 7 10';
const R = 'html body #screens > .k-screen.orr-crucible.sf-crucible-results.has-deathdial.has-deathdial';
const RP = 'html:root[data-sf-mobile="1"] body #screens > .k-screen.orr-crucible.sf-crucible-results.has-deathdial.has-deathdial';
const RD = R.replace('html body', 'html:not([data-sf-mobile="1"]) body');
const FADE = 'linear-gradient(180deg, #000 calc(100% - 28px), transparent)';

/* phone (data-sf-mobile): one scrolling plate — title, instrument, column; ways-out stay docked.
   The sticky foot must leave the dial caption (LAST 5 HITS + legend) clear at scroll 0. */
/* Same plate for a narrow desktop window (≤700 wide, no data-sf-mobile): master laid Results out this
   way under @media (max-width:700px); the data-sf-mobile move must not drop that. */
const RESULTS_PLATE = (X) => `${X} { display:flex !important; flex-direction:column !important; gap:18px !important; overflow:hidden auto !important; padding:18px 20px 0 !important; }
${X}::before { position:fixed !important; inset:0 !important; }
${X} > :is(.k-title, .sf-crres-celebrate, .sf-crres__stage) { position:relative !important; z-index:2; }
${X} > .k-title { order:1; padding-right:0 !important; max-width:none !important; }
${X} > .k-title .k-t-title { font-size:46px !important; white-space:nowrap; }
${X} > .sf-crres__dial { order:2; position:relative !important; inset:auto !important; left:auto !important; right:auto !important; top:auto !important; bottom:auto !important;
  flex:none; width:100%;
  /* no z-index here: the dial's glow pool runs ~1300px tall, and lifting it over the title (z 2) dimmed RUN OVER and the death line */
  /* Tall enough for the ring + caption, short enough that LAST 5 HITS + legend end above the docked foot
     (Code Work 2026-10-13 23:50: sticky foot was covering them at 390×844 scroll 0).
     margin-bottom keeps THE TAKE (celebrate) from climbing through the overflowing caption. */
  height:clamp(400px, calc(100svh - 300px), 520px); margin-bottom:76px; }
${X} > .sf-crres__dial :is(.orr-deathdial__groups, .orr-deathdial__engrave) { display:none; }
${X} > .sf-crres__dial .orr-crres-hitlegend { display:block; }
${X} > .sf-crres__dial .orr-deathdial__warn:not(.orr-deathdial__vitals) { display:none; }
${X} > .sf-crres-celebrate { order:3; max-width:none !important; }
${X} .sf-crres__stage { order:4; flex:none !important; max-width:none !important; overflow:visible !important; -webkit-mask-image:none; mask-image:none; padding:0 0 8px !important; }
${X} .orr-crres-figures { grid-template-columns:repeat(2, minmax(0, 1fr)) !important; row-gap:16px !important; }
${X} .sf-crres__build { flex-wrap:wrap; }
${X} .sf-crres__share-row { grid-template-columns:minmax(0, 1fr) auto; row-gap:6px; }
${X} .sf-crres__share-cap { grid-column:1 / -1; }
/* Ways-out stay docked at the glass floor while the plate scrolls under them. */
${X} > .k-foot { order:5; position:sticky; bottom:0; z-index:4; flex:none; margin:auto -20px 0 !important; padding:12px 20px 8px !important;
  /* solid full-width glass floor so THE TAKE can't show through its top edge at scroll 0; the shadow keeps the soft fade */
  background:rgb(${VOID}) !important; box-shadow:0 -16px 16px -2px rgb(${VOID}) !important; }
${X} > .k-foot > .k-words { width:100% !important; max-width:100% !important; flex-wrap:wrap !important; column-gap:26px !important; row-gap:2px !important; }
`;

export const CRUCIBLE_RESULTS_LAYOUT_CSS = `
/* The Circuit ledger gives way only once the replay stage is visible. */
html body #screens > .sf-crucible-results:not(.sf-runover).is-replaying[data-k-stage="live"] {
  background: transparent !important;
}
html body #screens > .sf-crucible-results:not(.sf-runover).is-replaying[data-k-stage="live"] > :not(.k-foot) {
  visibility: hidden !important;
}
/* 0 — Tactical hangar backdrop replacing bare black void */
${R},
#crucible-results-overlay.sf-crs {
  background:
    rgb(29 29 30 / .24),
    repeating-linear-gradient(0deg, rgb(255 255 255 / .012) 0 1px, transparent 1px 4px),
    #080809 !important;
}
${R}::before {
  background:rgb(8 8 9 / .84) !important;
}

/* ways-out: one solid gold primary, dark hairline secondaries */
${R} > .k-foot .k-word, ${RP} > .k-foot .k-word,
${R} .sf-crs-btn {
  display:inline-flex !important; align-items:center; min-height:40px; padding:0 16px;
  font:600 13px var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; text-transform:none !important;
  color:#ffffff !important;
  background:rgb(23 23 24 / .96) !important;
  border:1px solid rgb(255 255 255 / .34) !important; border-radius:8px !important;
  box-shadow:none !important;
  transition:background var(--dp-d-cut, 80ms) linear, border-color var(--dp-d-cut, 80ms) linear, color var(--dp-d-cut, 80ms) linear;
}
${R} > .k-foot .k-word:is(:hover, :focus-visible), ${RP} > .k-foot .k-word:is(:hover, :focus-visible),
${R} .sf-crs-btn:is(:hover, :focus-visible) {
  color:#ffd98c !important;
  background:rgb(30 30 31 / .98) !important;
  border-color:#ffd98c !important;
}
${R} > .k-foot .k-word.k-word--primary, ${RP} > .k-foot .k-word.k-word--primary,
${R} .sf-crs-btn--primary {
  min-height:42px; padding:0 22px;
  font:700 14px var(--dp-face-read, "Instrument Sans") !important; letter-spacing:0 !important; text-transform:none !important;
  color:#121213 !important;
  background:var(--dp-lamp, #f2b950) !important;
  border:0 !important; border-radius:8px !important;
  box-shadow:none !important;
}
${R} > .k-foot .k-word.k-word--primary::after, ${RP} > .k-foot .k-word.k-word--primary::after {
  color:#121213 !important;
  box-shadow:inset 0 0 0 1px rgb(18 18 19 / .38) !important;
  background:rgb(18 18 19 / .14) !important;
  border-radius:8px !important;
}
${R} > .k-foot .k-word.k-word--primary:is(:hover, :focus-visible), ${RP} > .k-foot .k-word.k-word--primary:is(:hover, :focus-visible),
${R} .sf-crs-btn--primary:is(:hover, :focus-visible) {
  color:#121213 !important;
  background:var(--dp-lamp-hot, #ffd98c) !important;
  box-shadow:none !important;
}
${R} > .k-foot .k-word:focus-visible, ${RP} > .k-foot .k-word:focus-visible { outline:1px solid rgb(255 255 255 / .66) !important; outline-offset:1px !important; }

/* Compact top RUN OVER title block & THE TAKE celebration box so all left-column bands fit on screen */
${R} > .k-title {
  margin:0 0 6px !important;
  padding:8px 14px !important;
  max-width:min(620px, 46vw) !important;
  border:1px solid rgb(255 255 255 / .32) !important;
  border-radius:8px !important;
  background:
    rgb(22 22 23 / .98) !important;
  box-shadow:0 8px 20px rgb(0 0 1 / .5) !important;
}
${R} > .k-title .k-t-title {
  font-size:clamp(26px, 2.8vw, 36px) !important;
  line-height:1 !important;
  margin:0 !important;
  color:#ffffff !important;
}
${R} .sf-crd-headline {
  font-size:13.5px !important;
  line-height:1.3 !important;
  margin:3px 0 0 !important;
  color:rgb(255 255 255 / .9) !important;
}
${R} > .sf-crres-celebrate {
  max-width:min(620px, 46vw) !important;
  margin:0 0 6px !important;
  padding:7px 12px !important;
  border:1px solid rgb(255 255 255 / .28) !important;
  border-radius:8px !important;
  background:
    rgb(17 17 18 / .97) !important;
  box-shadow:0 6px 16px rgb(0 0 1 / .45) !important;
}
${R} > .sf-crres-celebrate p,
${R} > .sf-crres-celebrate li {
  font-size:12.5px !important;
  line-height:1.28 !important;
  margin:2px 0 0 !important;
}

/* one column, one scroller: compact vertical rhythm so SHARE fits 100% cleanly above the bottom fold */
${R} .sf-crres__stage,
${R} .sf-crs-rail {
  display:flex !important; flex-direction:column !important; gap:6px !important; width:100%; max-width:min(620px, 46vw) !important;
  min-height:0 !important; overflow:hidden auto !important; overscroll-behavior:contain; padding:8px 12px 10px !important; margin:0 !important;
  scrollbar-width:thin; scrollbar-color:rgb(255 255 255 / .55) transparent; -webkit-mask-image:none !important; mask-image:none !important;
}
${R} .sf-crres__stage::before, ${R} .sf-crres__story::before { content:none !important; display:none !important; }
${R} :is(.sf-crres__ledger, .sf-crres__story) { display:contents !important; }
${R} .sf-crres__stage > *, ${R} :is(.sf-crres__ledger, .sf-crres__story) > * { flex:none; margin:0 !important; }

/* 4-cell figure rack for WAVE, KILLS, BEST KILL CHAIN, RUN PURSE / SALVAGE */
${R} .orr-crres-figures,
${R} .sf-crs-stats {
  order:1;
  display:grid !important;
  grid-template-columns:repeat(4, minmax(0, 1fr)) !important;
  gap:8px !important;
  width:100% !important;
  max-width:100% !important;
  padding:0 !important;
}
${R} .orr-crres-figure,
${R} .sf-crs-stat {
  padding:6px 10px !important;
  border:1px solid rgb(255 255 255 / .30) !important;
  border-radius:8px !important;
  background:
    rgb(17 17 18 / .98) !important;
  box-shadow:0 6px 16px rgb(0 0 1 / .48) !important;
}
${R} .orr-crres-figure__n {
  color:#ffd98c !important;
  font-size:clamp(20px, 2vw, 26px) !important;
  line-height:1.05 !important;
}
${R} .orr-crres-figure__w {
  color:rgb(255 255 255 / .66) !important;
  font-size:12px !important;
  letter-spacing:0 !important;
  margin-top:2px !important;
  line-height:1.15 !important;
  white-space:normal !important;
}
${R} .orr-crres-figures__rest {
  color:#ffffff !important;
  font-size:12.5px !important;
  margin-top:2px !important;
}

${R} .sf-crres__band[data-band="story"] { order:2; }
/* desktop: the terminal plates for left summary workspace & right Death Dial bay */
@media (min-width:701px) {
  ${RD} .sf-crres__stage {
    position:relative; z-index:2;
    border:1px solid rgb(255 255 255 / .32) !important;
    border-radius:8px !important;
    background:rgb(19 19 20 / .97) !important;
    box-shadow:0 12px 30px rgb(0 0 1 / .62) !important;
  }
  ${RD} > .sf-crres__dial,
  ${RD} .sf-crs-dial-col {
    border:1px solid rgb(255 255 255 / .30) !important;
    border-radius:8px !important;
    background:
      rgb(17 17 18 / .96) !important;
    box-shadow:0 12px 28px rgb(0 0 1 / .58) !important;
  }
}
@media (min-width:701px) and (max-width:1599px) {
  ${RD} > .k-title,
  ${RD} > .sf-crres-celebrate,
  ${RD} .sf-crres__stage { max-width:min(540px, 43vw) !important; }
  ${RD} > .sf-crres__dial,
  ${RD} .sf-crs-dial-col { left:calc(min(540px, 43vw) + 78px) !important; right:4vw !important; }
}
@media (min-width:940px) {
  ${RD} .orr-crres-figures { grid-template-columns:repeat(4, minmax(0, 1fr)) !important; gap:8px !important; }
}
${R} .sf-crres__band[data-band="build"] { order:3; }
${R} .sf-crres__sheet { order:4; }
${R} .sf-crres__ledger > .sf-crres__band:not([data-band]) { order:5; }
${R} .sf-crres__share { order:6; }
${R} .sf-crres__story > details.sf-crres__band { order:7; }

/* Frame each debrief band (THIS RUN VS YOUR BEST, Unlock progress, RUN STORY, SHARE) as flat dark plates */
${R} :is(.sf-crres__band:not([data-band="ledger"]):not([data-band="kill_chain"]):not([data-band="last_seconds"]), .sf-crres__sheet, .sf-crres__share, .sf-crs-band) {
  padding:6px 11px !important;
  border:1px solid rgb(255 255 255 / .26) !important;
  border-radius:8px !important;
  background:
    rgb(17 17 18 / .97) !important;
  box-shadow:0 6px 16px rgb(0 0 1 / .45) !important;
}

/* band titles: a muted label running into a rule */
${R} :is(.sf-crres__stage, .sf-crres-celebrate) .sf-crres__band-title { display:flex !important; align-items:center; gap:10px; margin:0 0 4px !important; max-width:100%;
  font-size:12px !important; font-weight:700 !important; letter-spacing:0 !important; color:rgb(255 255 255 / .66) !important; }
${R} :is(.sf-crres__stage, .sf-crres-celebrate) .sf-crres__band-title::after { content:""; flex:1 1 auto; height:1px; background:rgb(158 220 233 / 0); }
${R} :is(.sf-crres__stage, .sf-crres-celebrate) .sf-crres__band-title::before { content:none !important; }
${R} .sf-crres__story-line, ${R} .sf-crres__lead, ${R} .sf-crres__build-name { color:#ffffff !important; line-height:1.3 !important; font-size:13px !important; margin:2px 0 0 !important; }
${R} .sf-crres__build { margin-top:4px !important; padding-top:10px !important; }
${R} .sf-crres__step::before { top:-11px !important; width:7px !important; height:7px !important; }
${R} .sf-crres__step .sf-crres__step-verb { font-size:14px !important; }
${R} .sf-crres__run-name { font-size:14px !important; color:#ffd98c !important; margin:0 !important; }
${R} .sf-crres__sheet .sf-crres__sheet-sub { margin:4px 0 2px !important; }
${R} .sf-crres__sheet .sf-crres__overconfidence,
${R} .sf-crres__sheet .sf-crres__sheet-empty { margin:2px 0 0 !important; font-size:12.5px !important; line-height:1.3 !important; }
${R} .sf-crres__ledger > .sf-crres__band:not([data-band]) .sf-crd-grid { max-width:100%; }
${R} .sf-crres__ledger > .sf-crres__band:not([data-band]) .k-row { min-height:22px !important; padding:2px 0 2px 8px !important; font-size:12.5px !important; }

/* share: compact 'Save run card' button + code fields so SHARE fits on screen unclipped */
${R} .sf-crres__share > a.k-word {
  display:inline-flex !important; align-items:center !important;
  min-height:26px !important; height:auto !important;
  padding:2px 10px !important; margin:0 0 4px !important;
  font:600 12.5px/1.2 var(--dp-face-read, "Instrument Sans") !important;
  letter-spacing:0 !important; text-transform:none !important;
  color:#ffd98c !important;
  border:1px solid rgb(230 202 143 / .62) !important; border-radius:8px !important;
  background:rgb(224 181 94 / .18) !important;
  box-shadow:none !important;
  text-decoration:none !important;
}
${R} .sf-crres__share > a.k-word:is(:hover, :focus-visible) {
  color:#ffffff !important; border-color:#ffd98c !important; background:rgb(224 181 94 / .32) !important;
}
${R} .sf-crres__share-note { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip:rect(0 0 0 0) !important; white-space:nowrap !important; margin:0 !important; }
${R} .sf-crres__share-item { margin:0 0 4px !important; max-width:100%; }
${R} .sf-crres__share-row { display:grid !important; grid-template-columns:86px minmax(0, 1fr) auto; align-items:center; column-gap:10px; }
${R} .sf-crres__share-cap { font-size:12px !important; letter-spacing:0 !important; color:rgb(255 255 255 / .66) !important; white-space:nowrap; }
${R} .sf-crres__share-code { width:100% !important; min-width:0; height:24px; box-sizing:border-box; padding:0 8px !important; border:1px solid rgb(255 255 255 / .30) !important; border-radius:8px !important;
  background:rgb(15 15 16 / .92) !important; box-shadow:none !important; color:#ffffff !important;
  font-size:12px !important; text-overflow:ellipsis; outline:none; }
${R} .sf-crres__share-code:focus-visible { border-color:#ffd98c !important; box-shadow:0 0 0 2px rgb(242 185 80 / .22) !important; }
${R} .sf-crres__share-link { white-space:nowrap; font-size:12px !important; letter-spacing:0 !important; color:#ffd98c !important;
  border:1px solid rgb(230 202 143 / .55) !important; border-radius:8px !important; background:rgb(224 181 94 / .16) !important; padding:2px 8px !important; min-height:24px !important; display:inline-flex !important; align-items:center !important; }
${R} .sf-crres__share-link:is(:hover, :focus-visible) { color:#ffffff !important; border-color:#ffd98c !important; outline:none !important;
  background:rgb(224 181 94 / .28) !important; }
${R} .sf-crres__share-actions { display:flex; flex-wrap:wrap; gap:4px 10px; margin:4px 0 0; max-width:100%; }
${R} .sf-crres__share-status { margin:2px 0 0 !important; max-width:100%; color:rgb(255 255 255 / .66) !important; font-size:12px !important; }
${R} .sf-crres__share-status:empty { display:none; }

/* 1080p band: compact vertical spacing so SHARE fits cleanly inside the left panel without being sliced */
@media (min-width:1800px) and (min-height:1000px) {
  ${R} > .k-title, ${R} > .sf-crres-celebrate, ${R} .sf-crres__stage { max-width:min(700px, 44vw) !important; }
  ${R} .sf-crres__stage { gap:6px !important; padding:8px 14px 10px !important; }
  ${R} .orr-crres-figures { max-width:100% !important; }
  ${R} .orr-crres-figure__n { font-size:26px !important; }
  ${R} .orr-crres-figure__w { font-size:12px !important; }
  ${R} .orr-crres-figures__rest { font-size:13px !important; }
  ${R} .sf-crres__stage .sf-crres__band-title { font-size:12px !important; max-width:100%; margin:0 0 3px !important; }
  ${R} :is(.sf-crres__story-line, .sf-crres__lead, .sf-crres__build-name) { font-size:13px !important; line-height:1.3 !important; }
  ${R} .sf-crres__step .sf-crres__step-verb { font-size:14px !important; }
  ${R} .sf-crres__run-name { font-size:14.5px !important; }
  ${R} .sf-crd-headline { font-size:14px !important; }
  ${R} :is(.sf-crres__share-item, .sf-crres__ledger > .sf-crres__band:not([data-band]) .sf-crd-grid) { max-width:100%; }
}

${RESULTS_PLATE(RP)}
@media (max-width:700px) {
${RESULTS_PLATE(R)}
}
/* phone portrait (≤560 wide, ≥701 tall, 390×844): THE TAKE sat wholly under the docked ways-out at
   scroll 0, so the run's verdict needed a scroll to find. The ring is already at its 90px floor and
   the caption is placed from the ring, not the box, so the room comes from the caption's slack: the
   dial rides up into the empty band above BOW, the weapon/bearing/layer line goes (the death line
   right above the ring says the same words), and the reserve under the caption shrinks to match.
   The heading and first line of THE TAKE now read above the foot; strip and legend unchanged. */
@media (max-width:560px) and (min-height:701px) {
  :is(${R}, ${RP}) > .sf-crres__dial { margin-top:-20px !important; margin-bottom:8px !important; }
  :is(${R}, ${RP}) > .sf-crres__dial .orr-deathdial__detail { display:none; }
}

/* ui-polish-383: stacked plate (≤700 wide / phone) parked Wave/Kills/Best/Purse under the sticky
   opaque foot at scroll 0 (under≥1 @390×844; wholly below the fold @651/700×461). Dissolve the
   stage wrapper so figures + THE TAKE can seat above the dial without shrinking the dial's
   caption box (height clamps overflowed KILLED BY / LAST 5 HITS into the numbers). */
@media (max-width:700px) {
  :is(${R}, ${RP}) > .sf-crres__stage {
    display:contents !important;
    -webkit-mask-image:none !important; mask-image:none !important;
  }
  :is(${R}, ${RP}) .orr-crres-figures { order:2 !important; }
  :is(${R}, ${RP}) > .sf-crres-celebrate { order:3 !important; }
  :is(${R}, ${RP}) > .sf-crres__dial { order:4 !important; }
  :is(${R}, ${RP}) .sf-crres__band[data-band="story"] { order:6 !important; }
  :is(${R}, ${RP}) .sf-crres__band[data-band="build"] { order:7 !important; }
  :is(${R}, ${RP}) .sf-crres__sheet { order:8 !important; }
  :is(${R}, ${RP}) .sf-crres__ledger > .sf-crres__band:not([data-band]) { order:9 !important; }
  :is(${R}, ${RP}) .sf-crres__share { order:10 !important; }
  :is(${R}, ${RP}) .sf-crres__story > details.sf-crres__band { order:11 !important; }
  /* The ways-out used to dock over the scroll (sticky, opaque) and buried the dial's killer name, vitals
     and LAST 5 HITS strip at scroll 0 (bench 2026-11-14). They now follow the instrument in the flow, so
     the run's stats end above them and the longer bands (build, sheet, ledger, share) scroll below. */
  :is(${R}, ${RP}) > .sf-crres__dial { height:520px !important; }
  :is(${R}, ${RP}) > .k-foot { order:5 !important; position:relative !important; bottom:auto !important; margin:0 !important; padding:4px 0 12px !important; background:none !important; box-shadow:none !important; }
}
@media (max-width:700px) and (max-height:560px) {
  :is(${R}, ${RP}) { gap:10px !important; padding:12px 16px 0 !important; }
  :is(${R}, ${RP}) > .k-title .k-t-title { font-size:34px !important; }
  :is(${R}, ${RP}) .orr-crres-figures { row-gap:8px !important; }
  :is(${R}, ${RP}) .orr-crres-figure__n { font-size:28px !important; }
  :is(${R}, ${RP}) .orr-crres-figure__w { font-size:12px !important; letter-spacing:0 !important; margin-top:2px !important; }
  :is(${R}, ${RP}) > .sf-crres-celebrate { margin:0 !important; }
  :is(${R}, ${RP}) > .sf-crres__dial { margin-bottom:10px !important; }
  :is(${R}, ${RP}) > .k-foot { padding:4px 0 8px !important; }
}
@media (max-width:560px) and (min-height:701px) {
  :is(${R}, ${RP}) { gap:12px !important; }
  :is(${R}, ${RP}) .orr-crres-figures { row-gap:10px !important; }
  :is(${R}, ${RP}) .orr-crres-figure__n { font-size:40px !important; }
}

/* ≤600 tall desktop (960×540): the dial plus its full caption (killer, detail, vitals, the
   LAST 5 HITS strip and its legend) needs ~520px, which the full-width foot row would cut in
   half. So the ways-out stack under the left column, and the instrument takes the whole
   right-hand height down to the plate's floor; nothing in the caption is hidden. */
@media (min-width:701px) and (max-height:600px) {
  ${R} > .sf-crres__dial { top:2px !important; bottom:4px !important; overflow:visible !important; }
  ${R} .orr-deathdial__caption { padding-bottom:0 !important; }
  ${R} .orr-deathdial__strip { margin-top:8px !important; }
  ${R} .orr-crres-hitlegend { display:block !important; margin:2px 0 0 !important; }
  ${R} > .k-foot { position:relative; z-index:5; max-width:calc(42vw - 60px) !important; box-sizing:border-box; }
  ${R} > .k-foot > .k-words { flex-wrap:wrap !important; column-gap:26px !important; row-gap:6px !important; max-width:100% !important; }
  ${R} > .k-foot .k-word.k-word--primary { flex:0 0 100%; font-size:15px !important; padding-bottom:8px !important; }
  ${R} > .k-foot .k-word.k-word--primary::after { content:none !important; display:none !important; }
  ${R} .sf-crres__stage { position:relative; z-index:2; gap:12px !important; padding:0 12px 16px 0 !important; }
  ${R} .orr-crres-figure__n { font-size:30px !important; }
  ${R} .orr-crres-figure__w { font-size:12px !important; letter-spacing:0 !important; margin-top:4px !important; }
  ${R} :is(.sf-crres__stage, .sf-crres-celebrate) .sf-crres__band-title { margin:0 0 6px !important; }
  ${R} > .k-title .k-t-title { font-size:clamp(34px, 7.2vh, 48px) !important; }
  ${R} > .sf-crres-celebrate { margin:0 !important; }
  /* The column scrolls in ~230px here, and the cut fell right after "3 drafts changed what your guns
     do:" with the chain itself below the fold. WHAT YOU BUILT moves up under the figures (the dial
     caption already carries who and from where), and THE RUN's lines run on under the fade. */
  ${R} .sf-crres__band[data-band="build"] { order:2; }
  ${R} .sf-crres__band[data-band="story"] { order:3; }
  /* The scroll column ran straight into the ways-out: its fade left a half-line ("Converged on…")
     ghosting 20px above RUN IT AGAIN with nothing to say the column ends there. The foot now opens on
     a hairline across the column with room above it, so the fade reads as the column's lower edge. */
  ${R} .sf-crres__stage { padding-bottom:2px !important; -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 14px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 14px), transparent); }
  ${R} > .k-foot { border-top:1px solid rgb(${BONE} / .16) !important; padding-top:10px !important; margin-top:0 !important; }
}
@media (min-width:701px) and (max-width:880px) and (max-height:600px) {
  ${R} > .k-foot .k-word.k-word--primary { font-size:13px !important; }
}

/* 780–939 × ≤600 (800×600): the even four-up grid gave each figure ~80px, so BEST KILL CHAIN broke
   onto three lines and SALVAGE ran out of its cell into the dial's PORT label. Each figure takes its
   own width on one line at a slightly tighter tracking, which fits the column with room to spare. */
@media (min-width:780px) and (max-width:939px) and (max-height:600px) {
  ${RD} .orr-crres-figures { grid-template-columns:repeat(4, max-content) !important; column-gap:14px !important; }
  ${RD} .orr-crres-figure__w { white-space:nowrap; letter-spacing:0 !important; }
}
/* 701–779 × ≤600: one-line figures overflow the narrower column (SALVAGE clipped, 88 over PORT), so
   columns may shrink and BEST KILL CHAIN wraps to two lines while every label stays whole. */
@media (min-width:701px) and (max-width:779px) and (max-height:600px) {
  ${RD} .orr-crres-figures { grid-template-columns:repeat(4, minmax(0, auto)) !important; column-gap:10px !important; }
  ${RD} .orr-crres-figure__w { letter-spacing:0 !important; overflow-wrap:normal; }
}

/* 601–720 tall: keep a thin safety clip so a long killer name cannot bleed into the foot */
@media (min-width:701px) and (min-height:601px) and (max-height:720px) {
  ${R} > .sf-crres__dial { overflow:hidden !important; }
  ${R} > .k-foot { position:relative; z-index:5; }
}


/* final values are readable from the first frame: the shared arrival may move a band, never hide it */
html body #screens > .k-screen.sf-crucible-results .k-in { opacity:1 !important; }
html.sf-reduce-motion ${R} > .k-foot .k-word,
html.sf-reduce-motion ${R} .sf-crs-btn { transition:none !important; }
html.sf-gamepad-focus ${R} > .k-foot .k-word:focus,
html.sf-gamepad-focus ${R} .sf-crs-btn:focus { outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:2px !important; }
@media (forced-colors:active) {
  ${R} > .k-foot .k-word:is(:focus, :focus-visible),
  ${R} .sf-crs-btn:is(:focus, :focus-visible) { outline:2px solid Highlight !important; outline-offset:2px !important; }
  ${R} > .k-foot .k-word.k-word--primary { border:2px solid Highlight !important; }
}
`;

export function injectCrucibleResultsLayouts(doc = globalThis.document) {
  if (!doc?.head) return;
  injectOrrery(doc);
  const existing = doc.getElementById(STYLE_ID);
  if (existing) { if (existing.textContent !== CRUCIBLE_RESULTS_LAYOUT_CSS) existing.textContent = CRUCIBLE_RESULTS_LAYOUT_CSS; }
  else ensureStyle(doc, STYLE_ID, CRUCIBLE_RESULTS_LAYOUT_CSS);
}

// RUN OVER (04_SWARM.md §8): the Swarm death plate. Six lines in one column at the left — Kiln's
// line, what killed you, the best moment, three big figures (each with its ▲/▼ against your best),
// the build — then Again (gold, Enter)
// and the quiet keys; your hull stands in the empty service lift at the right as the still of the
// blow. SpaceFace Stencil for the title; Archivo for the numerals only; Instrument Sans for every
// word; Spline Sans Mono in the key cap.
//
// THE LIFT (Codex Astra 12-13; master art/masters/run-over/service-lift.png): a top-down empty
// service lift on the Pit's deck, the deck's dark left bare for the plate. Its floor between the two
// hazard plates is art x 1290-1630, y 190-800 of the 1920x1080 picture, centred at 76% across and
// 46% down. The picture covers the screen anchored at that same point, so the lift's centre sits on
// it at every aspect, and --lift-s (one art pixel on screen) sizes the side card to that floor.
export const RUN_OVER_LIFT_SRC = runtimeAssetUrl('assets/ui/generated/run-over/service-lift-x3.webp', import.meta.url);
const RUN_OVER_STYLE_ID = 'sf-run-over-style';
const RUN_OVER_SCREEN = 'body #screens > .k-screen.sf-crucible-results.sf-runover.sf-runover.sf-runover.sf-runover';
const RO = `html ${RUN_OVER_SCREEN}`;
const SHORT_PLATE = `${RO}[data-plate] > .sf-runover__plate`;
export const RUN_OVER_CSS = `
${RO} { display:block !important; padding:0 !important; margin:0 !important; overflow:hidden !important;
  --lift-s:max(calc(100vw / 1920), calc(100vh / 1080));
  /* the deck's own dark under the picture, so the frame never flashes while the lift decodes */
  background:rgb(11 22 30) url("${RUN_OVER_LIFT_SRC}") 76% 46% / cover no-repeat !important;
  color:var(--dp-ink, #ffffff); font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-synthesis:none; font-variant-numeric:tabular-nums; }
${RO}::before, ${RO}::after { display:none !important; }
${RO} > .sf-runover__plate { position:absolute; left:clamp(24px, 5vw, 96px); top:50%; transform:translateY(-50%);
  width:min(620px, calc(54vw - 24px)); max-height:calc(100% - 32px); overflow:hidden;
  display:flex; flex-direction:column; z-index:2; }
/* The report scrolls in its own well above the ways out (crucible.js builds plate = scroll + foot):
   the well ends where the foot begins, so a scrolled line is cut at the well's floor and dissolves
   into it over its last 20px instead of sliding half under Play again (bench 844x390: "Your build"
   and "Hitch" read at 1.3:1 under the foot). The fold rides the well's own scroll timeline, so it
   only shows while there is more below: a well that fits has no timeline and no fold, and the fold
   lifts as the last line arrives. The 8px it borrows from the plate's top padding keeps the
   stencil title's tall line box inside the well. */
@property --ro-fold { syntax:"<length>"; inherits:false; initial-value:0px; }
@keyframes sf-ro-fold { 0%, 88% { --ro-fold:20px; } 100% { --ro-fold:0px; } }
${RO} > .sf-runover__plate > .sf-runover__scroll { flex:1 1 auto; min-height:0; overflow:hidden auto; overscroll-behavior:contain;
  scrollbar-width:thin; display:flex; flex-direction:column; margin-top:-8px; padding-top:8px; scroll-padding-bottom:24px;
  -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - var(--ro-fold)), transparent);
  mask-image:linear-gradient(180deg, #000 calc(100% - var(--ro-fold)), transparent);
  animation:sf-ro-fold linear both; animation-timeline:scroll(self); }
${RO} .sf-runover__title { margin:0; font:800 56px/.95 var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", "Bricolage Grotesque", system-ui, sans-serif); letter-spacing:.02em;
  /* fh2 stencil run-over: the end-word is cut stencil lettering with the round-title spray
     edge (2px offset, 2px blur, plate colour at 35%); every other line keeps its read face. */
  text-shadow:0 2px 2px rgb(9 9 10 / .35);
  text-transform:none; color:#ffffff; }
/* styles/crucible.css lays the title at five .sf-runover repetitions (one class past RO) and the
   Swarm preparation sheet pins display !important at two classes; the extra repetition plus
   !important out-specifies both, so the cut face — not Archivo — reaches the plate. */
${RO}.sf-runover .sf-runover__title { font-family:var(--dp-face-stencil, "SpaceFace Stencil", "Archivo", "Bricolage Grotesque", system-ui, sans-serif) !important; letter-spacing:.02em !important; }
/* SHIFT-56: killer line and best-moment counter read as one wrapping block, so a long
   counter wraps whole under the quote instead of truncating at 720p. Sizes unchanged. */
${RO} .sf-runover__kiln { margin:12px 0 0; display:block; }
${RO} .sf-runover__quote { font:500 22px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-lamp-hot, #ffd98c); }
${RO} .sf-runover__best { font:400 16px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-ink-dim, #b4b5ba); margin-left:10px; }
${RO} .sf-runover__by { font:600 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0;
  text-transform:none; color:var(--dp-ink-mute, #aeafb4); }
${RO} .sf-runover__note { margin:8px 0 0; font:400 14px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-ink-dim, #b4b5ba); }
${RO} .sf-runover__rows { margin-top:20px; display:flex; flex-direction:column; gap:12px; }
${RO} .sf-runover__row { display:grid; grid-template-columns:112px minmax(0, 1fr); column-gap:16px; align-items:baseline; }
${RO} .sf-runover__row--build { margin-top:16px; }
${RO} .sf-runover__label { margin:0; font:600 12px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0;
  text-transform:none; color:var(--dp-ink-mute, #aeafb4); }
${RO} .sf-runover__body { min-width:0; }
${RO} .sf-runover__main { margin:0; font:600 18px/1.35 var(--dp-face-read, "Instrument Sans", sans-serif); color:#ffffff; }
${RO} .sf-runover__detail { margin:4px 0 0; font:400 14px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-ink-dim, #b4b5ba); }
${RO} .sf-runover__figures { margin-top:20px; display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0, 1fr); gap:8px; }
${RO} .sf-runover__figure { margin:0; padding:12px 16px; display:flex; flex-direction:column; gap:4px;
  /* the finish: each figure sits in a recessed well (shared --dp-fin-* vocabulary) on a
     hall-shadow plate with a furnace-warm rim */
  background:color-mix(in srgb, var(--hall-shadow, #2a190d) 88%, black); border:1px solid color-mix(in srgb, var(--hall-warm, #ff8439) 22%, transparent); border-radius:8px;
  box-shadow:var(--dp-fin-well); }
${RO} .sf-runover__fig-head { display:flex; align-items:baseline; gap:6px; min-width:0; }
${RO} .sf-runover__n { font:800 40px/1 var(--dp-face-display, "Archivo", sans-serif); font-variant-numeric:tabular-nums;
  color:#ffffff; white-space:nowrap; }
/* CX-024: the personal-best delta rides beside its numeral. 12px is the machine floor, not a
   squeeze: the mark is a second fact on the well, never a second figure. */
${RO} .sf-runover__delta { flex:none; font:700 12px/1 var(--dp-face-read, "Instrument Sans", sans-serif);
  font-variant-numeric:tabular-nums; letter-spacing:0; white-space:nowrap; }
${RO} .sf-runover__delta.is-up { color:var(--dp-lamp-hot, #ffd98c); }
${RO} .sf-runover__delta.is-down { color:var(--dp-danger-hot, #ff8a70); }
${RO} .sf-runover__w { font:600 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0;
  text-transform:none; color:var(--dp-ink-mute, #aeafb4); }
${RO} .sf-runover__build { margin:0; padding:0; min-height:44px; display:inline-flex; align-items:center; background:none; border:0; border-bottom:1px solid rgb(255 255 255 / .28);
  border-radius:0; box-shadow:none; cursor:pointer; text-align:left; text-transform:none; letter-spacing:0;
  font:600 18px/1.35 var(--dp-face-read, "Instrument Sans", sans-serif); color:#ffffff;
  transition:color 140ms ease-out, border-color 140ms ease-out; }
${RO} .sf-runover__build:hover { color:var(--dp-lamp-hot, #ffd98c); border-color:var(--dp-lamp, #f2b950); }
${RO} .sf-runover__build:focus-visible,
html.sf-gamepad-focus ${RO} .sf-runover__build:focus { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:4px; }
${RO} .sf-runover__take { margin:12px 0 0; font:400 14px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-ink-dim, #b4b5ba); }
/* fh2-content-first-hour-run-over-build-and-again: the build panel inside the build row — the
   sayable name as the trophy line, then the draft reads quieter under it. Feats earned wear the
   lamp; the last hits stay a dim fact. All inside the plate column, wrapping freely on a phone. */
/* Final values are on the plate from its first frame: the shared arrival may move a block, never hide it. */
${RO} .k-in { opacity:1 !important; }
/* An earned reward sits on a stencilled rule. The rule is steady; injectRunOverLayouts sprays it on
   once, for feats if there are any, otherwise for the first beaten best. */
${RO} :is(.sf-runover__feats, .sf-runover__delta.is-up) { position:relative; }
${RO} :is(.sf-runover__feats, .sf-runover__delta.is-up)::after { content:""; position:absolute; left:0; right:0; bottom:-4px; height:2px;
  pointer-events:none; transform-origin:0 50%;
  background:repeating-linear-gradient(90deg, currentColor 0 14px, transparent 14px 17px); }
${RO} .sf-runover__feats { width:fit-content; max-width:100%; margin:8px 0 4px; font:600 14px/1.45 var(--dp-face-read, "Instrument Sans", sans-serif); color:var(--dp-lamp-hot, #ffd98c); }
/* fh2-feel-swarm-curve-31: the held-ranks strip (base face in pilotCards.js) sits under the
   build row, left with the plate's column — never over the dial or the play area. */
${RO} .sf-held-ranks { justify-content:flex-start; margin-top:14px; }
/* The first-tap action stays in view while the report scrolls in its original reading order. */
${RO} .sf-runover__foot { position:sticky; bottom:0; z-index:1; flex-shrink:0; margin-top:24px; padding:8px;
  display:flex; flex-wrap:wrap; gap:8px; align-items:stretch;
  background:color-mix(in srgb, var(--hall-shadow, #2a190d) 92%, black); border-top:1px solid color-mix(in srgb, var(--hall-warm, #ff8439) 26%, transparent); }
${RO} .sf-runover__again { flex:1 1 240px; height:56px; margin:0; display:flex; flex-wrap:wrap; align-items:center; justify-content:center; column-gap:16px; row-gap:4px;
  cursor:pointer; border:0; border-radius:8px; color:#121213; background:#f2b950;
  font:700 20px/1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none;
  /* a lit, outdented key: top-lit gold fill, bright lip, a 2px step down and one static warm cast.
     Hover lifts it 1px and brightens the fill; press seats it. Transform only — no animated shadow or filter. */
  background-image:var(--dp-fin-lit);
  box-shadow:var(--dp-fin-key), 0 8px 24px rgb(242 185 80 / .24);
  transition:transform var(--dp-d-press, 80ms) var(--dp-ease-out, ease-out), background-color 140ms ease-out; }
${RO} .sf-runover__again-readback { order:1; width:100%; min-width:0; overflow:hidden; text-overflow:ellipsis;
  white-space:nowrap; font:600 12px/1.15 var(--dp-face-read, "Instrument Sans", sans-serif); color:rgb(18 18 19 / .8); }
${RO} .sf-runover__again:has(.sf-runover__again-readback) { align-content:center; row-gap:2px; }
${RO} .sf-runover__again:hover { background-color:#ffcf5c; transform:translateY(-1px); }
${RO} .sf-runover__again:focus-visible,
html.sf-gamepad-focus ${RO} .sf-runover__again:focus { outline:2px solid #ffffff; outline-offset:2px; }
${RO} .sf-runover__again:active { transform:translateY(1px); background-color:#e9ae45; box-shadow:var(--dp-fin-key-down), 0 4px 12px rgb(242 185 80 / .2); }
${RO} .sf-runover__again:disabled { filter:saturate(.4) brightness(.8); cursor:default; }
${RO} .sf-runover__key { display:inline-flex; align-items:center; height:24px; padding:0 8px; border-radius:6px;
  border:1px solid rgb(18 18 19 / .4); font:600 12px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace);
  letter-spacing:0; text-transform:none;
  background:rgb(255 255 255 / .22); box-shadow:inset 0 1px 0 rgb(255 255 255 / .45), 0 1px 0 rgb(18 18 19 / .35); }
${RO} .sf-runover__key::before { content:attr(data-keycap); }
${RO} .sf-runover__quiet { height:56px; margin:0; padding:0 20px; cursor:pointer; background:rgb(17 17 18 / .86);
  border:1px solid rgb(255 255 255 / .18); border-radius:8px; color:var(--dp-ink, #ffffff);
  background-image:var(--dp-fin-key-face); box-shadow:var(--dp-fin-key);
  font:600 15px/1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none;
  transition:border-color 140ms ease-out, background-color 140ms ease-out, transform var(--dp-d-press, 80ms) var(--dp-ease-out, ease-out); }
${RO} .sf-runover__quiet:hover { border-color:rgb(255 255 255 / .4); background-color:rgb(30 30 31 / .94); transform:translateY(-1px); }
${RO} .sf-runover__quiet:focus-visible,
html.sf-gamepad-focus ${RO} .sf-runover__quiet:focus { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:2px; }
${RO} .sf-runover__quiet:active { transform:translateY(1px); box-shadow:var(--dp-fin-key-down); }
${RO} .sf-runover__quiet[hidden] { display:none !important; }
/* Arcade initials are part of the plate, not a floating dialog: title and helper at the
   secondary-key size, the two actions as quiet plate keys, and a bare three-character rule. */
${RO} .sf-cabinet-entry { margin-top:18px; padding-top:12px; border-top:1px solid rgb(255 255 255 / .16);
  display:flex; flex-wrap:wrap; align-items:center; column-gap:8px; }
${RO} .sf-cabinet-entry h2 { flex:0 0 100%; margin:0 0 8px; font:600 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif) !important;
  letter-spacing:0 !important; text-transform:none !important; color:var(--dp-ink-mute, #aeafb4) !important; }
${RO} .sf-cabinet-entry label { flex:1 1 auto; display:flex; align-items:center; gap:10px; margin:0;
  font:400 13px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif) !important; letter-spacing:0 !important;
  text-transform:none !important; color:var(--dp-ink-dim, #b4b5ba) !important; }
${RO} .sf-cabinet-entry .k-input { width:3.6em; height:32px; box-sizing:border-box; padding:0 7px;
  border:1px solid rgb(255 255 255 / .32) !important; border-radius:4px !important; outline:none;
  background:transparent !important; box-shadow:none !important; color:#ffffff !important;
  font:700 16px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace) !important;
  letter-spacing:.18em !important; text-transform:uppercase !important; text-align:center; }
${RO} .sf-cabinet-entry .k-input:focus-visible { border-color:var(--dp-lamp, #f2b950) !important; box-shadow:0 0 0 2px rgb(242 185 80 / .18) !important; }
${RO} .sf-cabinet-entry__cells { flex:1 1 auto; display:none; gap:7px; margin:0; }
${RO} .sf-cabinet-entry.is-pad-entry .sf-cabinet-entry__cells { display:flex; }
${RO} .sf-cabinet-entry.is-pad-entry label { display:none; }
${RO} .sf-cabinet-entry__cell { width:38px; height:38px; box-sizing:border-box; padding:0; border:1px solid rgb(255 255 255 / .32) !important; border-radius:4px !important; background:transparent !important; color:#fff !important; font:700 18px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace) !important; }
${RO} .sf-cabinet-entry__cell:focus { border-color:var(--dp-lamp, #f2b950) !important; box-shadow:0 0 0 2px rgb(242 185 80 / .18) !important; outline:none !important; }
${RO} .sf-cabinet-entry .k-words { flex:0 0 auto; display:flex; flex-wrap:wrap; gap:8px; margin:0; }
${RO} .sf-cabinet-entry :is(.k-t-fine[role="status"], .sf-cabinet-board) { flex:0 0 100%; }
${RO} .sf-cabinet-entry .k-word { min-height:32px; margin:0; padding:0 13px; display:inline-flex; align-items:center;
  border:1px solid rgb(255 255 255 / .18) !important; border-radius:8px !important;
  background:rgb(17 17 18 / .86) !important; box-shadow:none !important; cursor:pointer;
  color:var(--dp-ink, #ffffff) !important; font:600 15px/1 var(--dp-face-read, "Instrument Sans", sans-serif) !important;
  letter-spacing:0 !important; text-transform:none !important; }
${RO} .sf-cabinet-entry .k-word:is(:hover, :focus-visible),
html.sf-gamepad-focus ${RO} .sf-cabinet-entry .k-word:focus { border-color:var(--dp-lamp, #f2b950) !important; color:var(--dp-lamp-hot, #ffd98c) !important; outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:2px !important; }
${RO} .sf-cabinet-entry .k-t-fine[role="status"] { margin:0 0 4px; font:400 12px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif) !important;
  color:var(--dp-ink-dim, #b4b5ba) !important; }
${RO} .sf-cabinet-entry .k-t-fine[role="status"]:empty { display:none; }
/* DEMO-SWARM-UX-2: Share opens the run code / ghost register in place of the short rows, so the
   ordinary Run Over plate never carries internal codes and the panel still fits the frame. */
${RO} .sf-runover__share { margin-top:20px; padding:12px 16px; box-sizing:border-box; max-height:46vh; overflow:auto;
  border-radius:8px; background:var(--dp-fin-sheen), rgb(14 15 18 / .9); border:1px solid rgb(255 255 255 / .1);
  border-top:2px solid var(--dp-lamp, #f2b950); box-shadow:var(--dp-fin-plate); }
${RO} .sf-runover__share[hidden] { display:none !important; }
${RO} .sf-runover__plate.is-sharing :is(.sf-runover__rows, .sf-runover__figures, .sf-runover__row--build, .sf-runover__take, .sf-held-ranks) {
  display:none !important; }
${RO} .sf-runover__share .sf-crres__band-title { margin:0 0 8px; font:600 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:var(--dp-ink-dim, #b4b5ba); }
${RO} .sf-runover__share .sf-crres__share-row { display:grid; grid-template-columns:86px minmax(0, 1fr) auto; align-items:center;
  column-gap:10px; margin:0 0 6px; }
${RO} .sf-runover__share .sf-crres__share-cap { font:600 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; color:rgb(255 255 255 / .66); white-space:nowrap; }
${RO} .sf-runover__share .sf-crres__share-code { width:100%; min-width:0; height:26px; box-sizing:border-box; padding:0 8px;
  border:1px solid rgb(255 255 255 / .16); border-radius:6px; background:var(--dp-fin-well-bg); color:var(--dp-ink, #fff);
  box-shadow:var(--dp-fin-well); font:500 12px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace); }
${RO} .sf-runover__share .sf-crres__share-link { white-space:nowrap; font:600 12px/1 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; color:#ffd98c; border-bottom:1px solid rgb(255 217 140 / .4); text-decoration:none; cursor:pointer; }
${RO} .sf-runover__share .sf-crres__share-note { margin:0 0 8px; font:400 12px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:var(--dp-ink-dim, #b4b5ba); }
${RO} .sf-runover__share .sf-crres__share-actions { display:flex; flex-wrap:wrap; gap:4px 10px; margin:4px 0 0; }
${RO} .sf-runover__share .sf-crres__share-status { margin:2px 0 0; font:400 12px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:rgb(255 255 255 / .66); }
/* The side card is the lift's floor: the kicker at its head, the hull centred on it, the vitals (a
   death) or the course strip and picks (any other ending) at its foot. The hull box is 360 art pixels,
   so even the widest hull (the saucer, 85% of its plan) stays between the lamps, and never taller than
   the floor the rows leave it. The threat arc (viewBox 240x190 round a 112-unit hull) keeps that scale:
   it may cross the lamp rails on a side hit, but a death's hull shrinks until the arc's height fits the
   floor, so a hit from behind never runs through the vitals. */
${RO} > .sf-runover__impact { display:grid; grid-template-columns:minmax(0, 1fr); grid-template-rows:auto minmax(0, 1fr) auto;
  grid-template-areas:"head" "stage" "vitals"; gap:14px; min-width:0; box-sizing:border-box; }
${RO} > .sf-runover__summary { grid-template-rows:auto minmax(0, 1fr) auto auto; grid-template-areas:"head" "stage" "rounds" "detail"; }
${RO} .sf-runover__summary .sf-runover__impact-kicker { margin:0; }
${RO} .sf-runover__impact-stage { position:relative; min-width:0; min-height:0; container-type:size; display:grid; place-items:center;
  --hull:min(calc(360 * var(--lift-s)), 100cqh); }
${RO} .sf-runover__impact-hull { width:var(--hull); height:var(--hull); }
${RO} .sf-runover__arc-svg { position:absolute; left:50%; top:50%; transform:translate(-50%, -50%); z-index:2; overflow:visible;
  width:calc(var(--hull) * 240 / 112); height:calc(var(--hull) * 190 / 112); }
@media (min-width:761px) {
  ${RO} > .sf-runover__impact:not(.sf-runover__summary) .sf-runover__impact-stage { --hull:min(calc(360 * var(--lift-s)), calc(100cqh * 112 / 190)); }
  ${RO} > .sf-runover__impact { position:absolute; margin:0; padding:8px calc(16 * var(--lift-s));
    left:calc(76% - 170 * var(--lift-s)); top:calc(46% - 305 * var(--lift-s));
    width:calc(340 * var(--lift-s)); height:calc(610 * var(--lift-s)); }
}
${RO} .sf-runover__summary-rounds { grid-area:rounds; display:grid; grid-template-columns:1fr auto; align-items:baseline; gap:6px 12px; }
${RO} .sf-runover__summary-label { margin:0; color:var(--dp-ink, #f6f3e9); text-shadow:0 1px 3px #000; font-size:13px; font-weight:600; }
${RO} .sf-runover__summary-pips { grid-column:1 / -1; display:grid; grid-template-columns:repeat(30, minmax(0, 1fr));
  align-items:center; gap:2px; list-style:none; margin:0; padding:0; }
${RO} .sf-runover__summary-pip { height:5px; border:1px solid rgb(255 255 255 / .24); border-radius:1px; }
${RO} .sf-runover__summary-pip.is-entered { border-color:var(--dp-lamp, #f2b950); background:var(--dp-lamp, #f2b950); }
${RO} .sf-runover__summary-pip.is-boss { height:9px; }
${RO} .sf-runover__summary-detail { grid-area:detail; display:grid; gap:6px; min-width:0; }
${RO} .sf-runover__summary-picks { display:flex; flex-wrap:wrap; gap:4px 6px; margin:0; padding:0; list-style:none; }
${RO} .sf-runover__summary-pick { margin:0; padding:3px 8px; border:1px solid rgb(255 255 255 / .14); border-radius:4px;
  background:rgb(255 255 255 / .045); color:var(--dp-ink, #e8e2d4); font-size:12px; font-weight:600; }
${RO} .sf-runover__summary-rematch { margin:0; color:var(--dp-ink-dim, #b4b5ba); font-size:13px; line-height:1.4; }
@media (max-height:700px) {
  ${RO} .sf-runover__title { font-size:46px; }
  ${RO} .sf-runover__quote { font-size:19px; }
  ${RO} .sf-runover__rows { margin-top:16px; gap:8px; }
  ${RO} .sf-runover__figures { margin-top:16px; }
  ${RO} .sf-runover__figure { padding:8px 12px; }
  ${RO} .sf-runover__n { font-size:34px; }
  ${RO} .sf-runover__row--build { margin-top:12px; }
  ${RO} .sf-runover__foot { margin-top:16px; }
  ${RO} :is(.sf-runover__again, .sf-runover__quiet) { height:48px; }
}
@media (max-width:760px) {
  ${RO} { overflow:auto !important; background:rgb(9 9 10 / .95) !important; }
  ${RO} > .sf-runover__plate { position:static; transform:none; width:auto; max-height:none; overflow:visible; padding:24px 16px; }
  ${RO} > .sf-runover__plate > .sf-runover__scroll { flex:none; overflow:visible; margin-top:0; padding-top:0; -webkit-mask-image:none; mask-image:none; animation:none; }
  ${RO} .sf-runover__title { font-size:44px; }
  ${RO} .sf-runover__row { grid-template-columns:minmax(0, 1fr); row-gap:4px; }
  ${RO} .sf-runover__figure { padding:8px 12px; }
  ${RO} .sf-runover__n { font-size:28px; }
  ${RO} .sf-runover__key { display:none; }
  ${RO} .sf-runover__again { flex-basis:100%; }
  ${RO} .sf-runover__quiet { flex:1 1 0; padding:0 12px; }
  /* a phone keeps its flat ground: the side card follows the plate in the page, the hull small */
  ${RO} > .sf-runover__impact { margin:0 16px 16px; padding:12px 0; gap:10px; }
  ${RO} .sf-runover__impact-stage { min-height:108px; --hull:68px; }
}
@media (orientation:landscape) and (max-height:600px) {
  ${SHORT_PLATE} { box-sizing:border-box;
    padding:10px max(14px, env(safe-area-inset-right, 0px)) 4px max(14px, env(safe-area-inset-left, 0px)); }
  ${SHORT_PLATE} .sf-runover__head { gap:12px; }
  ${SHORT_PLATE} .sf-runover__head .sf-mark--death { --sf-mark-size:56px; }
  ${SHORT_PLATE} .sf-runover__title { font-size:30px; }
  ${SHORT_PLATE} .sf-runover__quote { font-size:15px; }
  ${SHORT_PLATE} .sf-runover__kiln { margin-top:6px; }
  ${SHORT_PLATE} .sf-runover__figures { margin-top:8px; gap:6px; }
  ${SHORT_PLATE} .sf-runover__figure { padding:4px 8px; gap:2px; }
  /* the best-run mark rides high on its numeral like an exponent, so its spray stroke sits inside the
     numeral's height instead of on the ROUND / KILLS word under it */
  ${SHORT_PLATE} .sf-runover__fig-head { align-items:flex-start; }
  ${SHORT_PLATE} .sf-runover__delta { margin-top:3px; }
  ${SHORT_PLATE} .sf-runover__n { font-size:24px; }
  ${SHORT_PLATE} .sf-runover__rows { margin-top:6px; gap:6px; }
  ${SHORT_PLATE} .sf-runover__rows .sf-runover__row { padding:6px 10px; gap:1px; }
  ${SHORT_PLATE} .sf-runover__detail { margin-top:2px; line-height:1.22; }
  ${SHORT_PLATE} .sf-runover__row--build { flex-direction:column; align-items:stretch; gap:2px; padding:8px 12px; margin-top:6px; }
  ${SHORT_PLATE} .sf-runover__row--build .sf-runover__body { text-align:left; }
  ${SHORT_PLATE} .sf-runover__key { display:none; }
  ${SHORT_PLATE} > .sf-runover__foot { gap:5px; margin-top:6px;
    margin-inline:calc(-1 * max(14px, env(safe-area-inset-left, 0px))) calc(-1 * max(14px, env(safe-area-inset-right, 0px)));
    padding:6px max(14px, env(safe-area-inset-right, 0px)) 6px max(14px, env(safe-area-inset-left, 0px)); }
  /* the left 24px is the key's painted hazard stripe (styles/crucible.css): the words start past it */
  ${SHORT_PLATE} > .sf-runover__foot > .sf-runover__again { flex:4 1 200px; min-width:0; height:46px; padding:0 10px 0 30px; font-size:16px; }
  ${SHORT_PLATE} > .sf-runover__foot > .sf-runover__quiet { flex:1 1 auto; min-width:max-content; height:46px; padding:0 6px; font-size:13px; }
  ${SHORT_PLATE} .sf-runover__again-readback { display:flex; justify-content:center; }
  ${SHORT_PLATE} .sf-runover__again-readback > :first-child { overflow:hidden; text-overflow:ellipsis; }
  ${SHORT_PLATE} .sf-runover__again-readback > :nth-child(2) { flex:none; white-space:pre; }
  ${SHORT_PLATE} .sf-cabinet-entry .k-word { min-height:44px; }
}

html.sf-reduce-motion ${RO} :is(.sf-runover__again, .sf-runover__quiet, .sf-runover__build) { transition:none; }
html.sf-reduce-motion ${RO} :is(.sf-runover__again, .sf-runover__quiet):is(:hover, :active) { transform:none; }
/* Only clear the scorecard once the recorded scene is visible. Leave Retry and
   the focused replay key in the same order, even if the stage fails to load. */
${RO}.is-replaying[data-k-stage="live"] { background:transparent !important; }
${RO}.is-replaying[data-k-stage="live"] > .sf-runover__plate {
  grid-column:1 / -1; align-self:end; justify-self:center; background:none !important; border:none; box-shadow:none;
}
${RO}.is-replaying[data-k-stage="live"] > :is(.sf-runover__summary, .sf-runover__impact),
${RO}.is-replaying[data-k-stage="live"] > .sf-runover__plate > :not(.sf-runover__foot),
${RO}.is-replaying[data-k-stage="live"] .sf-runover__foot > :not(.sf-runover__again, .sf-runover__replay) { display:none !important; }
${RO}.is-replaying[data-k-stage="live"] .sf-runover__foot > .sf-runover__again { flex:1 1 auto; }
/* forced colours: the spray edge is colourwork — high-contrast players get the flat
   system-palette title and crisp Highlight focus rings on every action. */
@media (forced-colors:active) {
  ${RO} .sf-runover__title { text-shadow:none !important; }
  ${RO} .sf-runover__again { border:2px solid Highlight !important; }
  ${RO} :is(.sf-runover__again, .sf-runover__quiet, .sf-runover__build, .sf-cabinet-entry .k-word):is(:focus, :focus-visible) { outline:2px solid Highlight !important; outline-offset:2px !important; }
}
`;

export function injectRunOverLayouts(doc = globalThis.document) {
  if (!doc?.head) return;
  injectOrrery(doc);
  const existing = doc.getElementById(RUN_OVER_STYLE_ID);
  if (existing) { if (existing.textContent !== RUN_OVER_CSS) existing.textContent = RUN_OVER_CSS; }
  else ensureStyle(doc, RUN_OVER_STYLE_ID, RUN_OVER_CSS);
  sprayEarnedReward(doc);
}

const sprayed = new WeakSet();

/** One accent per built plate, on an earned reward only. Re-showing the same plate never replays
 * it, a plate that leaves the screen takes it along, and reduced flash keeps the steady rule. */
function sprayEarnedReward(doc) {
  if (typeof doc.querySelector !== 'function') return;
  const reward = doc.querySelector('.sf-runover .sf-runover__feats') || doc.querySelector('.sf-runover .sf-runover__delta.is-up');
  if (!reward || sprayed.has(reward)) return;
  sprayed.add(reward);
  if (doc.documentElement?.classList.contains('sf-reduce-flash')) return;
  playMechanical(reward, 'accent', { pseudoElement: '::after' });
}
