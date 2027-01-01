// UI polish overlay for the Circuits board (raceBoard) and the physics-venue board that shares its
// `.race-board` classes. Both mount as a `.k-screen`, whose kit grid ("title" / "hang stage" / "foot")
// auto-placed every child into zero-height rows: the fit selects and buttons (kit `.k-word`, 30px)
// spilled over the course cards and stacked on top of each other at 1280×720 and 960×540.
// This sheet gives the board its own document flow: a fit rail of labelled fields, three course
// cards, then the paint / recognition panels side by side. Scoped to `#screens .k-screen.race-board`;
// selectors/IDs unchanged, no data or launch logic touched.
import { ensureStyle } from '../kit/style.js';
import { SCROLL_EXTENT_CSS } from './scrollExtent.js';
// ui-polish-379: short densify (max-height ≤500) seats the sticky Practice/START band fully above
// the fold at scrollTop=0 on 651×461 / 700×461 — title + fit rail + blurb no longer clip the lamp.
// ui-polish-482: the board's panels (fit rail, course cards, result/START panels) take radius 8 and its
// fields and verbs (selects, toggles, contract buttons) radius 6, matching the rounded hairline cards
// the rest of the UI wears; they were 2px-cornered boxes, the last square chrome on the menus.

const STYLE_ID = 'sf-orrery-race-board-layouts';
const R = 'html body #screens .k-screen.race-board';
// the flat-system block's weight (the end of the sheet): two :root and one class above every rule above it
const RF = 'html:root:root body #screens .k-screen.race-board.race-board';
const BONE = '236 230 216';
const ETCH = 'font-family:var(--dp-face-etch, "Archivo"), sans-serif !important; font-stretch:112% !important; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important; font-style:normal !important;';
const READ = 'font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important; font-variation-settings:normal !important; font-stretch:100% !important; text-transform:none !important; letter-spacing:0 !important;';
const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23f2b950' stroke-width='1.6'/%3E%3C/svg%3E\")";

export const RACE_BOARD_LAYOUT_CSS = `
${SCROLL_EXTENT_CSS}
/* ---------- the board is a scrolling document, not the kit's three-row grid ---------- */
${R} {
  display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important;
  grid-template-areas:none !important; grid-template-rows:none !important; grid-auto-rows:auto !important;
  align-content:start !important; column-gap:16px !important; row-gap:0 !important;
  overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain;
  --rb-pad-x:clamp(20px, 5vw, 96px);
  padding:clamp(26px, 6vh, 72px) var(--rb-pad-x) clamp(36px, 7vh, 80px) !important; }
/* the board's scroll cursor rides the empty left gutter, not the content edge: at left:7px of the
   content box it ran straight down through the title, the blurb and the fit rail (bench 1920x1080) */
${R} > .orr-extent::before { left:calc(var(--rb-pad-x, 20px) * -.5 - 1px) !important; }
${R}::before { position:fixed !important;
  background:linear-gradient(90deg, rgb(6 8 11 / .95), rgb(6 8 11 / .88) 55%, rgb(6 8 11 / .8)) !important; }
${R} > * { grid-column:1 / -1 !important; grid-area:auto / 1 / auto / -1 !important; min-width:0; max-width:1400px; }
${R} .k-word::after { display:none !important; }
/* the board folds at its rim when it overflows (the house dissolve, scrollExtent.js): the last
   course card's sentence was hard-cut mid-glyph at the viewport edge and read as broken text, not
   "more below" (bench 1440x900). The board's own clamp(36px…) bottom pad already out-runs the
   20px fold, so the fade lands on empty column at scroll end (RC-49). raceBoard.js wires
   syncScrollExtent on the root after every rebuild. */
${R}[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); }
${R}[data-overflow="0"] { -webkit-mask-image:none; mask-image:none; }

/* ---------- head ---------- */
${R} > .k-title { margin:0 0 clamp(14px, 2.6vh, 26px) !important; }
${R} > .k-title > .k-sentence:first-child { ${ETCH} font-size:12px !important; letter-spacing:.18em !important;
  color:var(--dp-lamp, #f2b950) !important; margin:0 0 6px !important; }
${R} > .k-title > .k-display { font-size:clamp(28px, 3.6vw, 64px) !important; line-height:.95 !important; margin:0 0 10px !important; }
${R} > .k-title > .k-sentence:last-child { ${READ} font-size:clamp(13.5px, .95vw, 16px) !important; line-height:1.5 !important;
  color:rgb(${BONE} / .8) !important; max-width:68ch !important; }

/* ---------- fit rail: labelled fields + toggles, Back at the far end ---------- */
${R} > .race-board-tools { display:flex !important; flex-wrap:wrap !important; align-items:flex-end !important;
  gap:12px 14px !important; margin:0 0 10px !important; padding:14px 16px !important; box-sizing:border-box;
  background:rgb(14 17 22 / .82) !important; border:1px solid rgb(${BONE} / .1) !important; border-radius:2px; }
${R} .race-board-tools > label.k-sentence,
${R} .race-board-result > label.k-sentence { display:flex !important; flex-direction:column !important; gap:6px !important;
  ${ETCH} font-size:12px !important; line-height:1 !important; letter-spacing:.14em !important;
  color:var(--dp-ink-mute, #b0aea6) !important; margin:0 !important; max-width:none !important; }
${R} .race-board-tools > label.k-sentence { flex:1 1 150px !important; min-width:140px !important; max-width:240px !important; }
${R} .race-board-result > label.k-sentence { max-width:320px !important; margin:10px 0 6px !important; }
${R} select.k-word { appearance:none !important; -webkit-appearance:none !important; box-sizing:border-box !important;
  width:100% !important; min-height:40px !important; margin:0 !important; padding:8px 32px 8px 14px !important;
  ${READ} font-size:15px !important; font-weight:500 !important; line-height:1.2 !important; color:var(--dp-ink, #e8e2d4) !important;
  background:rgb(6 8 11 / .72) ${CHEVRON} no-repeat right 12px center / 10px 6px !important;
  border:1px solid rgb(${BONE} / .2) !important; border-radius:2px !important; cursor:pointer; }
${R} select.k-word option { background:#12161c; color:#e8e2d4; }
${R} select.k-word:hover:not(:disabled) { border-color:rgb(${BONE} / .42) !important; }
${R} select.k-word:disabled { opacity:.5 !important; cursor:not-allowed; }
${R} :is(select, button).k-word:focus-visible { outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:2px !important; }
${R} .race-board-tools > button.k-word,
${R} .race-board-result > button.k-word { display:inline-flex !important; align-items:center !important; box-sizing:border-box !important;
  min-height:40px !important; margin:0 !important; padding:0 16px !important; white-space:nowrap !important;
  ${ETCH} font-size:12.5px !important; letter-spacing:.12em !important; line-height:1 !important;
  color:var(--dp-ink, #e8e2d4) !important; background:rgb(6 8 11 / .55) !important;
  border:1px solid rgb(${BONE} / .2) !important; border-radius:2px !important; box-shadow:none !important; text-shadow:none !important; }
${R} .race-board-tools > button.k-word:hover,
${R} .race-board-result > button.k-word:hover { border-color:rgb(${BONE} / .45) !important; }
${R} .race-board-tools > button.k-word[aria-pressed="true"] { color:var(--dp-lamp-hot, #ffd98c) !important; border-color:rgb(242 185 80 / .55) !important; }
/* The Practice verb carries its bound key as the deckplate key chip — the help lives on the
   control that fires it, in the fit rail, not floating over the cards. */
${R} .race-board-tools > button.k-word > .dp-kbd { margin-left:9px; flex:none; }
${R} .race-board-tools > button.k-word:last-child { margin-left:auto !important; border-color:transparent !important; background:none !important;
  color:var(--dp-ink-mute, #b0aea6) !important; padding:0 16px !important; }
${R} .race-board-tools > button.k-word:last-child::before { content:"\\2039" / ""; margin-right:8px; font-size:18px; line-height:0; }
${R} .race-board-tools > button.k-word:last-child:hover { color:var(--dp-ink, #e8e2d4) !important; }
${R} > p.k-sentence { ${READ} font-size:13.5px !important; line-height:1.5 !important; color:rgb(${BONE} / .74) !important;
  max-width:96ch !important; margin:0 0 18px !important; }
${R} > p.k-sentence:last-child { margin:6px 0 0 !important; color:rgb(${BONE} / .62) !important; }

/* ---------- course cards ---------- */
${R} > .race-board-grid { display:grid !important; grid-template-columns:repeat(auto-fit, minmax(min(100%, 280px), 1fr)) !important;
  gap:16px !important; margin:0 0 16px !important; }
${R} .race-board-course { display:flex !important; flex-direction:column !important; padding:18px 18px 8px !important; box-sizing:border-box;
  background:rgb(14 17 22 / .86) !important; border:1px solid rgb(${BONE} / .1) !important; border-radius:2px; }
${R} .race-board-course > p.k-sentence:first-child { ${ETCH} font-size:12px !important; letter-spacing:.18em !important;
  color:var(--dp-lamp, #f2b950) !important; margin:0 0 4px !important; }
${R} .race-board-course > h2.k-t-sub, ${R} .race-board-result > h2.k-t-sub { font-family:var(--dp-face-display, "Archivo"), sans-serif !important;
  font-variation-settings:"wdth" 110, "wght" 800 !important; font-weight:800 !important; letter-spacing:-.005em !important;
  font-size:clamp(19px, 1.5vw, 26px) !important; line-height:1.1 !important; color:var(--dp-ink, #e8e2d4) !important; margin:0 !important; }
${R} .race-board-course > :is(.race-map,.race-board-plot) { width:100% !important; height:auto !important; max-height:150px !important; margin:10px 0 !important;
  background:linear-gradient(#8dcade10 1px,transparent 1px) center/24px 24px,
    linear-gradient(90deg,#8dcade10 1px,transparent 1px) center/24px 24px,radial-gradient(ellipse,#182c38,#080f16);
  box-shadow:inset 0 1px #61788366,inset 0 -1px #61788366; }
${R} .race-board-course > p.k-sentence { ${READ} font-size:13.5px !important; line-height:1.45 !important;
  color:rgb(${BONE} / .78) !important; max-width:none !important; margin:0 0 6px !important; }
${R} .race-board-course > :is(.race-map,.race-board-plot) + p + p { ${ETCH} font-size:12px !important; letter-spacing:.04em !important; font-stretch:92% !important; font-variation-settings:"wdth" 92, "wght" 600 !important; color:var(--dp-ink-mute, #b0aea6) !important; font-variant-numeric:tabular-nums; }
/* Side by side, the course titles wrapped to one line on some cards and two on others, so each card's
   track map and copy started at a different height and the row read ragged. Off the phone column the
   title holds two lines, and the maps line up across the row. */
@media (min-width:651px) {
  ${R} > .race-board-grid > .race-board-course > h2.k-t-sub { min-height:2.2em !important; }
}
${R} .race-board-contract { display:grid !important; justify-items:start; gap:4px !important; padding:12px 0 !important;
  border-top:1px solid rgb(${BONE} / .1); }
${R} .race-board-contract:not(.race-board-contract ~ .race-board-contract) { margin-top:6px !important; }
${R} .race-board-contract > p.k-sentence { ${READ} font-size:13px !important; line-height:1.4 !important; color:rgb(${BONE} / .74) !important; margin:0 !important; max-width:none !important; }
${R} .race-board-contract > button + p.k-sentence { font-size:12.5px !important; font-variant-numeric:tabular-nums; color:var(--dp-ink-mute, #b0aea6) !important; margin-top:3px !important; }
${R} .race-board-contract > button + p.k-sentence::first-letter { text-transform:uppercase; }
${R} .race-board-contract > button.k-word { display:inline-flex !important; align-items:center !important; box-sizing:border-box !important;
  min-height:38px !important; margin:0 !important; padding:0 16px !important; white-space:nowrap !important;
  ${ETCH} font-size:12.5px !important; letter-spacing:.12em !important; line-height:1 !important;
  color:var(--dp-lamp-hot, #ffd98c) !important; background:rgb(242 185 80 / .06) !important;
  border:1px solid rgb(242 185 80 / .5) !important; border-radius:2px !important; box-shadow:none !important; text-shadow:none !important; }
${R} .race-board-contract > button.k-word:hover:not(:disabled) { background:rgb(242 185 80 / .14) !important; border-color:var(--dp-lamp, #f2b950) !important; }
${R} .race-board-contract:not(.race-board-contract ~ .race-board-contract) > button.race-board-launch {
  color:#17120a !important; background:var(--dp-lamp, #f2b950) !important; border-color:var(--dp-lamp, #f2b950) !important; }
${R} .race-board-contract:not(.race-board-contract ~ .race-board-contract) > button.race-board-launch:hover:not(:disabled) { background:var(--dp-lamp-hot, #ffd98c) !important; }
${R} .race-board-contract > button.k-word:disabled { opacity:.42 !important; cursor:not-allowed; }
/* The selected event answers its pick on the card itself, not only in the START panel: the
   card's select word (aria-pressed) stays lit like a hovered word of light and its card edge
   takes the lamp. */
${R} .race-board-course .dp-lit__item[aria-pressed="true"] { color:var(--dp-lamp-hot, #ffd98c) !important;
  font-variation-settings:"wght" 780, "wdth" 100 !important;
  text-shadow:0 0 22px rgb(255 226 178 / .34), 0 0 6px rgb(255 226 178 / .22), 0 1px 0 rgb(0 0 0 / .6) !important; }
${R} .race-board-course:has(.dp-lit__item[aria-pressed="true"]) { border-color:rgb(242 185 80 / .55) !important; }
/* One card per circuit: the events flown there are rows under the course facts. The pick word is
   a row label here, not a headline, so it reads at list size. */
${R} .race-board-events { display:grid !important; gap:0 !important; margin:8px 0 0 !important; }
${R} .race-board-event { display:grid !important; justify-items:start; gap:3px !important; padding:10px 0 !important;
  border-top:1px solid rgb(${BONE} / .1) !important; }
${R} .race-board-event .dp-lit__item { font-size:clamp(17px, 1.2vw, 21px) !important; line-height:1.15 !important; }
${R} .race-board-event > p.k-sentence { ${READ} font-size:13px !important; line-height:1.4 !important;
  color:rgb(${BONE} / .74) !important; margin:0 !important; max-width:none !important; }
${R} .race-board-event > p.k-sentence:last-of-type { font-size:12.5px !important; font-variant-numeric:tabular-nums;
  color:var(--dp-ink-mute, #b0aea6) !important; }

/* ---------- physics-venue board: lone Back rail, launch rows straight in the card ---------- */
${R} > .race-board-tools:has(> button:only-child) { background:none !important; border-color:transparent !important; padding:0 !important; margin:0 0 12px !important; }
${R} > .race-board-tools:has(> button:only-child) > button.k-word { margin-left:-6px !important; }
${R} .race-board-course > h2.k-t-sub + p.k-sentence { margin:6px 0 4px !important; }

/* ---------- results / paint / recognition panels: two up, after the cards ---------- */
${R} > .race-board-result { padding:18px !important; margin:0 0 16px !important; box-sizing:border-box;
  background:rgb(14 17 22 / .86) !important; border:1px solid rgb(${BONE} / .1) !important; border-radius:2px; }
${R} > .race-board-grid ~ .race-board-result { grid-column:auto !important; grid-area:auto !important; }
${R} .race-board-result > p.k-sentence { ${READ} font-size:13.5px !important; line-height:1.45 !important;
  color:rgb(${BONE} / .78) !important; margin:6px 0 0 !important; max-width:none !important; }
${R} .race-board-result > h2 + p.k-sentence { color:rgb(${BONE} / .66) !important; }
${R} .race-board-result > button.k-word { margin-top:12px !important; }
/* The selected-event panel holds START. It rides the top of the scrolling board so a pick on a
   card far down the list still shows its START and status line; START sits to the right of the
   title so the pinned band stays short. Chrome pins a sticky child inside the board's padding, so
   top cancels the board's top padding (divided by the band zoom below) to sit flush. */
${R} > .race-board-start { position:sticky !important; top:calc(-1 * clamp(26px, 6vh, 72px)) !important; z-index:2 !important;
  display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; column-gap:20px !important; align-items:center !important;
  padding:14px 18px !important; background:rgb(14 17 22) !important; border-color:rgb(242 185 80 / .28) !important; }
${R} > .race-board-start > :not(button) { grid-column:1 !important; }
${R} > .race-board-start > button.race-board-launch { grid-column:2 !important; grid-row:1 / span 3 !important; margin:0 !important; }
${R} > .race-board-start > p.k-sentence { margin:4px 0 0 !important; }
/* Keyboard and gamepad focus scrolls a card's select word into view; reserve the pinned panel's
   height so a word reached going back up the list lands below START instead of under it. */
${R}:has(> .race-board-start) { scroll-padding-top:128px; }

/* At 1080 tall and below, a 150px sketch put each card's first race (Practice) exactly across the
   fold, half a button showing. A shorter sketch seats it whole; the fold falls between races, and
   the scroll rail on the left says the board goes on. */
@media (max-height: 1100px) {
  ${R} .race-board-course > :is(.race-map,.race-board-plot) { max-height:112px !important; }
}
@media (max-height: 620px) {
  ${R} .race-board-course > :is(.race-map,.race-board-plot) { max-height:110px !important; margin:6px 0 !important; }
}
/* Short densify (ui-polish-379): seat START fully above the fold at scrollTop=0.
   At ≤500 tall (651×461 / 700×461) the title + fit rail + blurb pushed the sticky
   Practice/START band 12–32px past the viewport bottom so the lamp clipped. Tighten
   the stack above START; sticky top tracks the reduced board padding. */
@media (max-height: 500px) {
  ${R} { --rb-pad-x:clamp(16px, 4vw, 56px); padding:16px var(--rb-pad-x) 20px !important; }
  ${R} > .k-title { margin:0 0 8px !important; }
  ${R} > .k-title > .k-display { font-size:clamp(22px, 3.2vw, 42px) !important; margin:0 0 4px !important; }
  ${R} > .k-title > .k-sentence:last-child { font-size:12.5px !important; line-height:1.35 !important; }
  ${R} > .race-board-tools { padding:8px 12px !important; gap:8px 10px !important; margin:0 0 6px !important; }
  ${R} select.k-word { min-height:34px !important; padding:6px 28px 6px 14px !important; font-size:14px !important; }
  ${R} .race-board-tools > button.k-word,
  ${R} .race-board-result > button.k-word { min-height:34px !important; }
  ${R} > p.k-sentence { font-size:12.5px !important; line-height:1.35 !important; margin:0 0 8px !important; }
  ${R} > .race-board-start { top:-16px !important; padding:10px 14px !important; margin:0 0 10px !important; }
  ${R}:has(> .race-board-start) { scroll-padding-top:100px; }
}
@media (max-width: 900px) {
  ${R} { grid-template-columns:minmax(0, 1fr) !important; }
  ${R} > .race-board-grid ~ .race-board-result { grid-column:1 / -1 !important; }
}
@media (max-width: 560px) {
  ${R} { --rb-pad-x:16px; padding:22px 16px 40px !important; }
  ${R} .race-board-tools > label.k-sentence { flex:1 1 calc(50% - 7px) !important; max-width:none !important; min-width:0 !important; }
  ${R} .race-board-tools > button.k-word { flex:1 1 auto; justify-content:center; }
  ${R} .race-board-tools > button.k-word:last-child { flex:0 0 auto; }
  ${R} > .race-board-start { top:-22px !important; }
  ${R}:has(> .race-board-start) { scroll-padding-top:168px; }
}
/* ui-polish-511: the 1400px column cap is in pre-zoom pixels, so on the zoomed bands the column ran
   1596px (1080p) / 1960px (1440p) and stopped short of the frame's right gutter, leaving the board
   hung left with a wide empty strip. On those bands each row takes the frame's full measure instead. */
@media (min-width: 1800px) and (max-width: 2199px) and (min-height: 900px), (min-width: 2200px) and (min-height: 1200px) {
  ${R} > * { max-width:none; }
  /* five cards to a row on 1080p: the course reading wraps evenly instead of orphaning ALIGNED */
  ${R} .race-board-course > :is(.race-map,.race-board-plot) + p + p { text-wrap:balance; }
}
@media (max-width: 440px) {
  /* ui-polish-513: Back wrapped onto a row of its own at the foot of the fit rail, a 50px strip
     holding one small word. On a phone-width column (where the display line wraps and leaves its corner
     free) it rides the head's top-right corner beside the kicker, clear of the display line, framed like the
     other phone screens' Back, and the fit rail ends at its last control. */
  ${R} .race-board-tools:not(:has(> button:only-child)) > button.k-word:last-child { position:absolute !important;
    top:12px; right:16px; min-height:32px !important; padding:0 16px !important;
    border-color:rgb(${BONE} / .26) !important; border-radius:2px !important; background:rgb(${BONE} / .03) !important; }
}
/* 1080p band: lift the whole flow (no getBoundingClientRect positioning on this board). */
@media (min-width: 1800px) and (max-width: 2199px) and (min-height: 900px) { ${R} > * { zoom:1.14; } ${R} > .race-board-start { top:calc(-1 * clamp(26px, 6vh, 72px) / 1.14) !important; } ${R}:has(> .race-board-start) { scroll-padding-top:148px; } }
@media (min-width: 2200px) and (min-height: 1200px) { ${R} > * { zoom:1.4; } ${R} > .race-board-start { top:calc(-1 * clamp(26px, 6vh, 72px) / 1.4) !important; } ${R}:has(> .race-board-start) { scroll-padding-top:180px; } }

/* ==== the flat system (src/ui/orrery/stationFlatLayouts.js) =================================== */
/* The title and every label read in sentence case without tracking; the tools, the start bar and the course cards
   are flat plates; a select and a word are flat dark keys. On a desktop window the cards of a row share their rows
   (a subgrid): the course's bands and its first verb stand at one height across the row, where each card's verb
   sat wherever its own description ended. The page's extent cue stood at the window's left edge over the first
   card; the page keeps its scrollbar instead. */
${RF} :where(*) { text-shadow:none !important; }
${RF} > .k-title > .k-t-title { text-transform:none !important; letter-spacing:-.02em !important; font-variation-settings:"wdth" 115, "wght" 800 !important;
  font-size:clamp(30px, 2.8vw, 40px) !important; line-height:1.05 !important; }
${RF} :is(.race-board-course > p.k-sentence:first-child, .race-board-course > :is(.race-map,.race-board-plot) + p + p, .race-board-tools label, .race-board-tools .k-word,
  .race-board-event .dp-lit__item, .race-board-result h2) {
  text-transform:none !important; letter-spacing:0 !important; }
${RF} :is(.race-board-course > p.k-sentence:first-child, .race-board-course > :is(.race-map,.race-board-plot) + p + p, .race-board-tools label) {
  font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 600 !important; font-size:12px !important; }
${RF} :is(.race-board-course > :is(.race-map,.race-board-plot) + p + p, .race-board-tools label) { color:rgb(242 240 234 / .64) !important; }
${RF} :is(.race-board-tools, .race-board-result) { background:#141416 !important; background-image:none !important; border:1px solid rgb(255 255 255 / .13) !important;
  border-radius:2px !important; box-shadow:none !important; }
${RF} .race-board-tools :is(select.k-word, button.k-word) { background:#1a1a1d !important; background-image:none !important; border:1px solid rgb(255 255 255 / .13) !important;
  border-radius:2px !important; clip-path:none !important; box-shadow:none !important; color:#f2f0ea !important; font-size:14px !important; font-weight:600 !important;
  min-height:36px !important; padding:0 16px !important; text-decoration:none !important; }
${RF} .race-board-tools select.k-word { padding-left:14px !important; padding-right:34px !important; appearance:none !important;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23f2f0ea' stroke-opacity='.7' stroke-width='1.6'/%3E%3C/svg%3E") !important;
  background-repeat:no-repeat !important; background-position:right 12px center !important; background-size:10px 6px !important; }
/* The 14px key face puts its text run 10px inside the 36px fill, under the screen audit's 12px
   inset floor. A 40px face gives 12px; the -2px block margins bleed it into the rail's vertical
   padding so the rail rows and the short-height START fold keep their exact heights. */
${RF} .race-board-tools button.k-word { min-height:40px !important; margin-block:-2px !important; }
@media (max-width: 440px) {
  /* phone Back is absolutely seated in the head corner: keep its top offset clean */
  ${RF} .race-board-tools:not(:has(> button:only-child)) > button.k-word:last-child { margin-block:0 !important; }
}
${RF} .race-board-tools button.k-word[aria-pressed="true"] { background:rgb(242 185 80 / .14) !important; border-color:#f2b950 !important; color:#ffd98c !important; }
${RF} .race-board-tools :is(select.k-word, button.k-word):is(:hover, :focus-visible) { background-color:#26262a !important; color:#f2f0ea !important; }
${RF} .race-board-tools button.k-word[aria-pressed="true"]:is(:hover, :focus-visible) { background-color:rgb(242 185 80 / .14) !important; color:#ffd98c !important; }
${RF} .race-board-tools .k-word kbd { background:#0c0c0d !important; border:1px solid rgb(255 255 255 / .13) !important; border-radius:4px !important; color:rgb(242 240 234 / .7) !important;
  box-shadow:none !important; }
${RF} .race-board-course { background:#141416 !important; background-image:none !important; border:1px solid rgb(255 255 255 / .13) !important; border-radius:2px !important;
  box-shadow:none !important; }
${RF} .race-board-course:has(.dp-lit__item[aria-pressed="true"]) { border-color:#f2b950 !important; }
${RF} .race-board-event .dp-lit__item { color:#ffd98c !important; }
${RF} .race-board-event .dp-lit__item:is(:hover, :focus-visible) { color:#ffcf5c !important; }
${RF} .race-board-event .dp-lit__item:focus-visible { outline:2px solid #f2b950 !important; outline-offset:2px !important; }
${RF} .orr-extent--foot, html body #screens > .k-screen.race-board ~ .orr-extent--foot { display:none !important; }
@media (min-width: 1101px) {
  ${RF} .race-board-course { display:grid !important; grid-row:span 7; grid-template-rows:subgrid; row-gap:6px !important; }
}
/* The actual course is the practice selector. Pack the timing panel and
   controls up top so at least one complete row of maps is visible at 720p. */
@layer base {
  ${RF} .race-board-tools[role="group"] {
    justify-content:flex-start !important; width:auto !important; gap:4px !important;
    background:transparent !important; padding:0 !important; border:0 !important; align-self:center;
  }
  ${RF} .race-board-tools > button[data-board-tab] {
    margin:0 !important; min-height:44px !important; padding:0 18px !important;
    font:700 16px/1 var(--dp-face-read) !important;
  }
  ${RF} .race-board-tools > button[data-board-tab]::before { display:none !important; }
  ${RF} .race-board-tools > button[data-board-tab]:focus-visible,
  ${RF} .race-board-tools > button[aria-pressed="true"]:focus-visible {
    outline:2px solid #fff3d5 !important; outline-offset:2px !important; box-shadow:0 0 0 6px #070d12 !important;
  }
  ${RF} .race-board-tools:not([role]) { align-items:end !important; column-gap:12px !important; background:#080e14e8 !important; }
  ${RF} .race-board-tools > label.k-sentence { color:#c4d0d4 !important; gap:5px !important; }
  ${RF} .race-board-tools select.k-word {
    min-height:42px !important; padding:0 30px 0 12px !important; color:#fff3de !important; line-height:1.3 !important;
    background:#17242e ${CHEVRON} no-repeat right 12px center/10px 6px !important;
    border:1px solid #42505c !important; border-bottom:2px solid #76909d !important;
    transition:border-color 150ms,background-color 150ms;
  }
  ${RF} .race-board-tools select.k-word:is(:focus-visible,:hover):not(:disabled) {
    background-color:#253844 !important; border-color:#e3b65a !important;
  }
  ${RF} .race-board-tools:not([role]) > button.k-word { min-height:42px !important; }
  ${RF} > .race-board-start { padding:11px 18px !important; background:linear-gradient(108deg,#15212b 20%,#080d13fa) !important; }
  ${RF} > .race-board-start > p.k-sentence { font-size:14px !important; color:#d0dcde !important; }
  ${RF} > .race-board-grid { gap:12px !important; }
  ${RF} .race-board-course[data-level-id] {
    position:relative; border:1px solid #35414a !important; border-top:3px solid #5f7581 !important;
    padding:14px 16px !important; background:linear-gradient(#101b24f5,#080d12f7) !important;
    transition:border-color .16s ease;
  }
  ${RF} .race-board-course[data-level-id]:has(button[aria-pressed="true"]) {
    border-top-color:#ffbe49 !important; background:linear-gradient(#253642,#081015f5) !important;
  }
  ${RF} .race-board-course[data-level-id] > p:first-child { font-weight:650; margin-bottom:0 !important; }
  ${RF} .race-board-course[data-level-id] > h2 { margin-block:0 !important; min-height:1.2em !important; }
  ${RF} .race-board-plot {
    position:relative; display:block; cursor:pointer; padding:0; border:0; border-radius:0;
    margin:6px 0 !important; min-height:104px; flex:none; overflow:hidden; color:#b8dfea; box-sizing:border-box;
    transition:box-shadow .14s ease;
  }
  /* Fit the full course inside the plot even when the card's height
     comes from a max-height. An intrinsic SVG otherwise runs under its foot. */
  ${RF} .race-board-plot > svg.race-map {
    display:block; position:absolute; inset:0; width:100% !important; height:100% !important;
    max-height:none !important; color:inherit !important; pointer-events:none;
  }
  ${RF} .race-board-plot:is(:hover,:focus-visible) { box-shadow:inset 0 0 0 2px #9ed2e3; }
  ${RF} .race-board-plot:focus-visible { outline:2px solid #ffe4ad !important; outline-offset:2px !important; }
  ${RF} .race-board-plot[aria-pressed="true"] { color:#ffd378; box-shadow:inset 0 0 0 1px #c39240; }
  ${RF} .race-board-plot > svg > polyline:last-of-type { stroke:#a9deea; stroke-width:3.6; }
  ${RF} .race-board-plot[aria-pressed="true"] > svg > polyline:last-of-type { stroke:#ffd378; }
  ${RF} .race-board-plot[aria-pressed="true"] > svg > polyline:nth-of-type(2) { stroke:#a37038; }
  ${RF} .race-board-plot::after {
    content:""; position:absolute; width:18px; height:14px; right:10px; top:10px; background:currentColor;
    clip-path:polygon(0 0,26% 0,56% 50%,26% 100%,0 100%,30% 50%,0 0,44% 0,70% 0,100% 50%,70% 100%,44% 100%,74% 50%,44% 0);
  }
  @media (min-width:960px) and (min-height:540px) {
    ${RF}:has([data-board-tab]) > .k-title { grid-column:1 !important; grid-row:1; }
    ${RF} > .race-board-tools[role="group"] { grid-column:2 !important; grid-row:1; justify-self:end; }
    ${RF}:has([data-board-tab]) > p.k-sentence { max-width:100% !important; line-height:1.4 !important; margin-bottom:12px !important; color:#d2d8da !important; }
  }
  @media (min-width:1100px) and (min-height:640px) {
    ${RF}:has([data-board-tab]) > .race-board-grid { grid-template-columns:repeat(3,minmax(0,1fr)) !important; }
    ${RF} .race-board-course > .race-board-plot { height:clamp(104px,16vh,180px) !important; max-height:none !important; }
  }
  @media (prefers-reduced-motion:no-preference) {
    ${RF.replace('html','html:not(.sf-reduce-motion)')} .race-board-plot > svg { transition:transform .2s ease-out; }
    ${RF.replace('html','html:not(.sf-reduce-motion)')} .race-board-plot:is(:hover,:focus-visible) > svg { transform:scale(1.065); }
  }
}
`;

export function injectRaceBoardLayouts() {
  ensureStyle(globalThis.document, STYLE_ID, RACE_BOARD_LAYOUT_CSS);
}
