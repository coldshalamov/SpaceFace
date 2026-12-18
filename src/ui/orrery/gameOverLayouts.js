// UI polish overlay for the Game Over after-action screen (design/frontend/ORRERY.md §6 Meta).
// The composition itself lives in saveLayouts.js (GAME_OVER block); this file only raises contrast,
// gives the secondary verbs a foot-rail affordance, shades the career-ring hub, keeps recovery actions inside their available
// width and lifts the 1080p band. Scoped to `.orr-gameover`; selectors/IDs unchanged.

import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-gameover-layouts';
const BONE = '236 230 216';
const GO = 'html body #screens > .k-screen.sf-gameover.orr-gameover.orr-gameover.orr-gameover';
const LABEL = 'font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; text-transform:uppercase;';
const HALO = 'text-shadow:0 0 2px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .9), 0 0 18px rgb(4 6 9 / .75) !important;';

export const GAME_OVER_LAYOUT_CSS = `
${GO} { font-synthesis:none; font-variant-numeric:tabular-nums; }
/* report copy: secondary lines up toward bone; the red kicker one step larger */
${GO} > .k-title .k-caps { font-size:max(12px, calc(12.5px * var(--sv))) !important; }
${GO} > .k-title .k-sentence { color:rgb(${BONE} / .92) !important; }
${GO} > .k-title .sf-go-sub { color:rgb(${BONE} / .84) !important; }
${GO} .sf-go-grid .k-hero__w { color:rgb(${BONE} / .84) !important; font-size:max(12px, calc(11px * var(--sv))) !important; }
${GO} > .k-stage > .k-sentence { color:rgb(${BONE} / .86) !important; }

/* The stage is the one scrolling stack on this screen: kit-stack children shrink below
   their content by default (min-height:0), which on a phone compressed the hero row
   until its values spilled past the cards under the amber recovery key. Children keep
   natural height (flex:none), the stage scrolls, and the foot stays its own pinned
   grid row below the stage — never painted over the cards. */
${GO} > .k-stage { min-height:0 !important; max-height:none !important; overflow-y:auto !important; scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .35) transparent; }
${GO} > .k-stage > * { flex:none !important; }
${GO} .sf-go-grid { flex:none !important; max-height:none !important; height:max-content !important; }
${GO} .sf-go-grid .k-hero__n { color:rgb(246 241 230) !important; }

/* secondary verbs: outdented tactile keys with hover lift and press depress */
${GO} .sf-go-foot > .k-words { column-gap:calc(14px * var(--sv)) !important; align-items:center; }
${GO} .sf-go-foot .k-word.sf-go-verb {
  position:relative !important; display:inline-flex !important; align-items:center !important;
  padding:0 16px !important; min-height:44px !important; white-space:nowrap !important;
  font-size:max(12px, calc(13px * var(--sv))) !important; letter-spacing:.01em !important; color:rgb(250 247 240) !important;
  /* sentence case, like the amber key beside them and the no-record state's keys (were tracked caps) */
  text-transform:none !important; font-weight:600 !important;
  border:1px solid rgb(255 255 255 / .14) !important; border-radius:8px !important;
  background:var(--dp-fin-key-face), rgb(22 23 27 / .9) !important;
  box-shadow:var(--dp-fin-key) !important;
  transition:color 140ms ease-out, border-color 140ms ease-out, background-color 140ms ease-out,
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${GO} .sf-go-foot .k-word.sf-go-verb::before { color:rgb(${BONE} / .7) !important; margin-right:.55em !important; }
${GO} .sf-go-foot .k-word.sf-go-verb:is(:hover, :focus-visible) {
  color:var(--dp-hand-hot, #ffd98c) !important;
  border-color:rgb(255 255 255 / .3) !important;
  background:var(--dp-fin-key-face), rgb(32 34 40 / .96) !important;
  transform:translateY(-1px); }
${GO} .sf-go-foot .k-word.sf-go-verb:active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
${GO} .sf-go-foot .k-word.sf-go-verb:is(:hover, :focus-visible)::before { color:var(--dp-hand, #f2b950) !important; }

/* an unavailable verb (Load latest with no save yet) reads as a recessed dark well */
${GO} .sf-go-foot .k-word.sf-go-verb[aria-disabled="true"], ${GO} .sf-go-foot .k-word.sf-go-verb[aria-disabled="true"]:is(:hover, :focus-visible, :active) {
  cursor:default !important; color:rgb(${BONE} / .46) !important; transform:none !important;
  border-color:rgb(255 255 255 / .08) !important;
  background:rgb(15 16 19 / .72) !important; box-shadow:var(--dp-fin-well) !important; }
${GO} .sf-go-foot .k-word.sf-go-verb[aria-disabled="true"]::before { color:rgb(${BONE} / .3) !important; }
html.sf-reduce-motion ${GO} .sf-go-foot .k-word.sf-go-verb { transition:none !important; }
html.sf-reduce-motion ${GO} .sf-go-foot .k-word.sf-go-verb:is(:hover, :focus-visible, :active) { transform:none !important; }

/* Reflow according to available space in every locale, including English at larger text sizes.
   Keep actions on one row when they fit; let long labels grow the row instead of overflowing it. */
${GO} .sf-go-foot { min-width:0; max-width:100%; }
${GO} .sf-go-foot > .k-words { flex-wrap:wrap !important; row-gap:calc(8px * var(--sv)) !important; max-width:100% !important; }
${GO} .sf-go-foot > .k-words > li { max-width:100% !important; min-width:0 !important; }
${GO} .sf-go-foot .k-word.sf-go-verb { white-space:normal !important; overflow-wrap:anywhere !important; height:auto !important; max-width:100% !important; min-width:0 !important; }
${GO} .sf-go-foot .k-word.orr-lampkey { white-space:normal !important; overflow-wrap:anywhere !important; height:auto !important; max-width:100% !important; min-width:0 !important; }
${GO} .sf-go-foot .orr-lampkey__word { min-width:0; white-space:normal !important; overflow-wrap:anywhere; }

/* career ring: a titled instrument, legible stations, and a shaded hub over the hull plan view */
${GO} .sf-go-recap__title { display:flex !important; align-items:center; justify-content:center; gap:14px;
  font-size:max(12px, calc(11.5px * var(--sv))) !important; color:rgb(${BONE} / .9) !important; ${HALO} }
${GO} .sf-go-recap__title::before, ${GO} .sf-go-recap__title::after { content:""; width:calc(40px * var(--sv)); height:1px; }
${GO} .sf-go-recap__title::before { background:linear-gradient(90deg, rgb(${BONE} / 0), rgb(${BONE} / .45)); }
${GO} .sf-go-recap__title::after { background:linear-gradient(90deg, rgb(${BONE} / .45), rgb(${BONE} / 0)); }
${GO} .sf-go-st .sf-go-recap__k { color:rgb(${BONE} / .86) !important; font-size:max(12px, calc(10.5px * var(--sv))) !important; }
${GO} .sf-go-st--lost .sf-go-recap__k { color:var(--dp-danger-hot, #ff7a5c) !important; }
${GO} .sf-go-st .sf-go-u { color:rgb(${BONE} / .8) !important; }
${GO} .sf-go-st .sf-go-recap__v { ${HALO} }
${GO} .sf-go-st--hub { padding:calc(18px * var(--sv)) calc(26px * var(--sv)) !important; border-radius:50%;
  background:radial-gradient(closest-side, rgb(4 6 9 / .82), rgb(4 6 9 / .55) 60%, rgb(4 6 9 / 0)) !important; }
${GO} .sf-go-st--hub .sf-go-recap__k { color:rgb(${BONE} / .9) !important; }
${GO} > .sf-go-recap.is-blank .sf-go-st:not(.sf-go-st--hub) { display:none !important; }
${GO} > .sf-go-recap.is-blank .sf-go-ring__hull { opacity:.2 !important; }
${GO} > .sf-go-recap.is-blank .sf-go-st--hub .sf-go-recap__v { color:rgb(${BONE} / .9) !important; }

/* black box: legend and empty line readable on void */
${GO} > .sf-go-tape .orr-tape__legend { fill:rgb(${BONE} / .88); }
${GO} > .sf-go-tape .orr-tape__legend--sub { fill:rgb(${BONE} / .72); }
${GO} > .sf-go-tape .orr-tape__empty { fill:rgb(${BONE} / .8); }

/* On desktop, recovery dock, cost, and cargo consequence share one readable row of cards. */
@media (min-width:641px) {
  ${GO} .sf-go-grid { flex-wrap:nowrap !important; align-items:stretch !important; gap:clamp(6px, .6vw, 10px) !important; max-width:min(100%, 640px); }
  ${GO} .sf-go-grid .k-hero { flex:1 1 0; box-sizing:border-box; justify-content:space-between; gap:6px;
    padding:12px 14px !important; border:1px solid rgb(255 255 255 / .12); border-radius:8px;
    background:var(--dp-fin-sheen), var(--dp-metal-1, #12151a); box-shadow:var(--dp-fin-plate); }
  ${GO} .sf-go-grid .k-hero__w { letter-spacing:.08em !important; line-height:1.25; }
  ${GO} .sf-go-grid .k-hero__n { overflow-wrap:break-word; }
}
/* Entity links on the receipt (Helios Station) keep a reachable 24px vertical target and clear ring. */
${GO} .sf-go-grid .sf-entity-link, ${GO} .sf-go-recovery .sf-entity-link {
  display:inline-flex; align-items:center; min-height:24px; }
${GO} .sf-go-grid .sf-entity-link:focus-visible, ${GO} .sf-go-recovery .sf-entity-link:focus-visible {
  outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:2px !important; border-radius:4px; }
/* desktop cards size to their label, so Cargo consequence keeps one line while the row still fits;
   a row too long for the column shrinks and wraps as before */
@media (min-width:1101px) {
  ${GO} .sf-go-grid .k-hero { flex:1 1 auto; }
}
/* Compact desktop: keep a long loss cause inside its report column, clear of the dial's labels.
   Allow unusually long ship names to wrap instead of painting across the column boundary. */
@media (min-width:1101px) and (max-width:1500px) and (min-height:641px) {
  ${GO} > .k-title { min-width:0; }
  ${GO} > .k-title .k-t-title { font-size:calc(52px * var(--sv)) !important; max-width:min(17ch, 100%) !important; overflow-wrap:anywhere; }
  ${GO} .sf-go-grid .k-hero__w { letter-spacing:.1em !important; }
}
/* ...and with the headline a line shorter the one-line verb rail, already wider than the 538px column at
   1280, rose into Lifetime profit at the ring's lower left. Up to 1400w the primary keeps its own line
   and the two loads sit beneath it, inside the column, as in the short band */
@media (min-width:1101px) and (max-width:1400px) and (min-height:641px) {
  ${GO} .sf-go-foot > .k-words { flex-wrap:wrap !important; row-gap:calc(4px * var(--sv)) !important; }
  ${GO} .sf-go-foot > .k-words > li:first-child { flex-basis:100%; }
}
/* 720p: keep the four actions on one rail */
@media (max-width:1400px) {
  ${GO} .sf-go-foot > .k-words { column-gap:20px !important; }
  ${GO} .sf-go-foot .k-word.orr-lampkey { padding:0 24px 0 18px !important; }
  ${GO} .sf-go-foot .k-word.sf-go-verb { letter-spacing:.01em !important; }
}
/* 1080p band: lift the whole composition one step (the ring and tape scale with --sv) */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${GO} { --sv:1.1; }
}
/* short desktop windows (1101w+, <=640h): the 66px headline and 210px ring outgrow the height and push
   the foot and the black box below the frame, so tighten the headline, ring, gaps and tape to fit */
@media (min-width:1101px) and (max-height:640px) {
  ${GO} { --r:calc(124px * var(--sv)); row-gap:calc(10px * var(--sv)) !important;
    padding:20px clamp(40px, 5vw, 128px) 14px !important; grid-template-rows:minmax(0, 1fr) auto auto auto minmax(0, .2fr) auto !important; }
  ${GO} > .k-title .k-caps { margin-bottom:calc(8px * var(--sv)) !important; }
  ${GO} > .k-title .k-t-title { font-size:calc(40px * var(--sv)) !important; max-width:24ch; }
  ${GO} > .k-title .k-sentence { margin-top:calc(8px * var(--sv)) !important; }
  ${GO} .sf-go-grid { gap:calc(8px * var(--sv)) calc(40px * var(--sv)) !important; margin-bottom:calc(8px * var(--sv)) !important; }
  ${GO} .sf-go-st--hub .sf-go-recap__v, ${GO} .sf-go-hubscrub__t { font-size:calc(34px * var(--sv)) !important; }
  ${GO} > .sf-go-recap { height:calc(var(--r) * 2 + 110px * var(--sv)); }
  ${GO} > .sf-go-tape { height:112px; }
}
/* short stacked windows (641-1100w, <=640h, e.g. 960x540): the 66px headline ran to three lines and
   pushed the recovery verbs and the career record below the fold, so it takes the short-desktop size.
   The filled dial kept the 210px ring (378px across at --sv .75) with no scroll (scrollHeight = viewport),
   so the ring was cut mid-dial; shrink every recap to the short-desktop ring and tighten the stage. */
@media (min-width:641px) and (max-width:1100px) and (max-height:640px) {
  ${GO} { --r:calc(112px * var(--sv)); row-gap:calc(8px * var(--sv)) !important;
    padding-block:16px 12px !important; }
  ${GO} > .k-title .k-caps { margin-bottom:calc(8px * var(--sv)) !important; }
  ${GO} > .k-title .k-t-title { font-size:calc(40px * var(--sv)) !important; max-width:24ch; }
  ${GO} > .k-title .k-sentence { margin-top:calc(8px * var(--sv)) !important; }
  ${GO} > .sf-go-recap { height:calc(var(--r) * 2 + 100px * var(--sv)); width:calc(var(--r) * 2 + 280px * var(--sv)); }
  /* a blank record has no rim stations, so its bare dial takes a slightly taller host */
  ${GO} > .sf-go-recap.is-blank { height:calc(var(--r) * 2.6 + 44px * var(--sv)); }
}
/* ...and the career record's title rule sat 14px under the Load save / Load latest underlines, two
   sets of hairlines stacked so close they read as one tangle. The record steps down a beat so the
   verb rail ends before its title starts (the ring's lowest figures still clear 540). */
@media (min-width:641px) and (max-width:1100px) and (max-height:640px) {
  ${GO} > .sf-go-recap { margin-top:12px !important; }
}
/* short narrow desktop (641–800 × ≤560, e.g. 651×461 / 700×461): the one-line verb rail
   (Continue + Load save + Load latest) overruns the right edge — Load latest offR 76/27 —
   because the 1101–1400 wrap and the phone ≤640 wrap leave this band on nowrap. Primary keeps
   its own line; the two loads sit beneath it, inside the column. 801+ already fits. */
@media (min-width:641px) and (max-width:800px) and (max-height:560px) {
  ${GO} .sf-go-foot > .k-words { flex-wrap:wrap !important; row-gap:calc(4px * var(--sv)) !important; }
  ${GO} .sf-go-foot > .k-words > li:first-child { flex-basis:100%; }
}
/* rim stations (641w+): the bezel's ticks reach r + 10% past the track, and a diagonal station's two
   lines centre on its bearing, so the figure nearest the ring sat on the ticks. Every station clears
   the bezel; the diagonals step out sideways by their sy^2 (0 at 3 and 9 o'clock), so nothing moves
   up into the title or down into the verb rail. */
@media (min-width:641px) {
  ${GO} .sf-go-st:not(.sf-go-st--hub) {
    left:calc(50% + var(--sx, 0) * (var(--r) + 26px * var(--sv) + 110px * var(--sv) * var(--sy, 0) * var(--sy, 0))); }
}
@media (min-width:641px) and (max-width:1500px) {
  ${GO} .sf-go-st:not(.sf-go-st--hub) {
    left:calc(50% + var(--sx, 0) * (var(--r) + 28px * var(--sv) + 110px * var(--sv) * var(--sy, 0) * var(--sy, 0))); }
}
/* the short desktop band (1101w+, <=640h) keeps its 124px ring and the 720p placement: there the
   sideways step would run Contracts done off the right edge */
@media (min-width:1101px) and (max-width:1500px) and (max-height:640px) {
  ${GO} .sf-go-st:not(.sf-go-st--hub) { left:calc(50% + var(--sx, 0) * (var(--r) + 14px * var(--sv))); }
}
/* short stacked (641-1100w, <=640h): same idea — the general 641w+ step would walk the
   rim stations past the narrowed recap host once --r drops to 112 */
@media (min-width:641px) and (max-width:1100px) and (max-height:640px) {
  ${GO} .sf-go-st:not(.sf-go-st--hub) { left:calc(50% + var(--sx, 0) * (var(--r) + 18px * var(--sv))); }
}
/* narrow short desktop (1101-1260w, <=640h): the left column is narrower than the one-line verb rail,
   so Load latest ran under Lifetime profit. The primary keeps its own line; the two loads sit beneath it */
@media (min-width:1101px) and (max-width:1260px) and (max-height:640px) {
  ${GO} .sf-go-foot > .k-words { flex-wrap:wrap !important; row-gap:calc(4px * var(--sv)) !important; }
  ${GO} .sf-go-foot > .k-words > li:first-child { flex-basis:100%; }
}
/* stacked (<=1100): the screen scrolls, so the rays and the scrim hold to the window instead of
   stretching the scroll sideways and past the tape into bare backdrop */
@media (max-width:1100px) {
  ${GO} { overflow-x:hidden !important; }
  /* the screen is the scroller here, so the stage track takes the stage's own height. As a bare auto
     track it sized to the stage's minimum (min-height:0 scroller = 0px) whenever the column outgrew the
     window: at 844x390 the track collapsed, the verb rail painted over the Recovery dock card and the
     coverage line over the career record. */
  ${GO} { grid-template-rows:auto minmax(max-content, auto) auto auto auto !important; }
  ${GO} > .orr-go-rays { position:fixed; }
  ${GO}.k-screen::before { position:fixed; }
}
/* phone: a headline that fits the width, the lamp key across the column, and the career ring as a
   small dial over a two-up list of its figures (the rim stations need ~750px) */
@media (max-width:640px) {
  ${GO} { --sv:1; --r:76px; padding:28px 22px 24px !important; row-gap:22px !important; }
  /* The stage track sizes to the stage's max-content, never to a percentage of itself:
     the kit stack's max-height:100% once collapsed the track to one hero row and the
     foot row painted over the cards below it. */
  ${GO} { grid-template-rows:auto minmax(max-content, auto) auto auto auto !important; }
  ${GO} > .k-title .k-t-title { font-size:clamp(22px, 6.6vw, 34px) !important; line-height:1 !important; max-width:100%; min-width:0; text-wrap:pretty; overflow-wrap:normal; word-break:normal; hyphens:none; }
  /* ui-polish-424: the phone band dropped the desktop row's hairline cards, so the three recovery
     facts floated as bare text above the coverage line while every other band boxes them. Same card
     chrome as desktop, two-up, with the third card spanning the row. */
  ${GO} .sf-go-grid { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)); align-items:stretch !important; gap:8px !important; }
  ${GO} .sf-go-grid .k-hero { box-sizing:border-box; justify-content:flex-end; gap:6px; padding:10px 12px !important;
    flex:none !important; min-height:calc(var(--k-touch, 2.75rem) * 1.75);
    border:1px solid rgb(255 255 255 / .12); border-radius:8px; background:var(--dp-fin-sheen), #14161b;
    box-shadow:var(--dp-fin-plate); }
  ${GO} .sf-go-grid:not(:has(> .k-hero[hidden])) > .k-hero:nth-child(3):last-child { grid-column:1 / -1; }
  ${GO} .sf-go-grid .k-hero__w { letter-spacing:.12em !important; line-height:1.25; }
  ${GO} .sf-go-grid .k-hero__n { overflow-wrap:break-word; }
  ${GO} .sf-go-foot, ${GO} .sf-go-foot > .k-words { width:100%; }
  ${GO} .sf-go-foot > .k-words { flex-wrap:wrap !important; column-gap:28px !important; row-gap:4px !important; }
  ${GO} .sf-go-foot > .k-words > li:first-child { flex:1 0 100%; min-width:0; max-width:100%; }
  ${GO} .sf-go-foot .k-word.orr-lampkey .orr-lampkey__word { white-space:normal !important; text-align:center; min-width:0; }
  ${GO} .sf-go-foot .k-word.orr-lampkey { box-sizing:border-box; width:100% !important; justify-content:center; padding:0 18px !important; letter-spacing:.14em !important; }
  ${GO} > .sf-go-recap { justify-self:stretch; width:100%; height:auto; padding-top:calc(34px + var(--r) * 2.4 + 22px) !important; }
  ${GO} > .sf-go-recap::before { top:calc(34px + var(--r) * 1.2); width:calc(var(--r) * 3.4); height:calc(var(--r) * 3.4); }
  ${GO} .sf-go-ring, ${GO} .sf-go-st--hub, ${GO} .sf-go-hubscrub { top:calc(34px + var(--r) * 1.2); }
  ${GO} .sf-go-recap__rows { position:static !important; display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:18px 14px !important; }
  ${GO} .sf-go-st:not(.sf-go-st--hub), ${GO} .sf-go-st[data-side] { position:static; transform:none; text-align:left; align-items:flex-start; white-space:normal; }
  /* the two-up figures: labels track tighter so most hold one line, and each figure sits on its
     cell's floor so a pair's numerals share a baseline even when one label still wraps */
  ${GO} .sf-go-st:not(.sf-go-st--hub) { justify-content:flex-end; }
  ${GO} .sf-go-st:not(.sf-go-st--hub) .sf-go-recap__k { letter-spacing:.1em !important; }
  ${GO} .sf-go-st--hub { padding:10px 14px !important; }
  ${GO} .sf-go-st--hub .sf-go-recap__v, ${GO} .sf-go-hubscrub__t { font-size:30px !important; }
  ${GO} > .sf-go-tape { height:160px; }
  ${GO} > .sf-go-tape::before { inset:-14px -22px -8px; }
}
`;

export function injectGameOverLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, GAME_OVER_LAYOUT_CSS);
}
