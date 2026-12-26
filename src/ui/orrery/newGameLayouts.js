// New Game's one sheet (design/frontend/ORRERY.md §6 New game): every rule that styles `.orr-newgame` and belongs
// to no shared sheet. The library block in screenLayouts.js and the phone sheets (mobileScreenLayouts.js,
// systems/mobile/mobileCssSource.js) are shared; nothing for this screen alone lives anywhere else.
// Layout and type only: the form column, the stage and its tray of hulls, the foot, the field faces.
// Loadout item DATA untouched.
//
// Two compositions, one decision. The screen picks its phone page or its desk stage once, at mount
// (src/ui/screens/newGame.js phonePage: where the phone sheet applies), and marks the phone page with
// NEW_GAME_PHONE_CLASS. The desk rules below key off that mark, never off the touch flag: a tablet held landscape or
// a touch laptop lays the desk stage, so it takes the desk rules (the two-column stat sheet, the hero box), or the
// hull lands on the stat numbers.

import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-newgame-layouts';
/** On the New Game root exactly when the screen lays its phone page (no stage, no model ring, one scroll). */
export const NEW_GAME_PHONE_CLASS = 'orr-newgame--phone';
const BONE = '236 230 216';
const WARM = '248 244 234';
const INK = 'var(--dp-ink, #e8e2d4)';
// The screen root at (1,4,2): the shared polish sheets pin colour at that weight with !important, so a quieter
// selector would lose to them.
const NG = 'html body #screens > .k-screen.orr-newgame.orr-newgame';
// the desk stage: every screen that did not lay its phone page (same weight as NG)
const NGD = `html body #screens > .k-screen.orr-newgame.orr-newgame:not(.${NEW_GAME_PHONE_CLASS})`;
// The hull-name row while the yard seats it (yardCarousel sets orr-yard--name-row exactly then): on every screen
// that shows the hull on its stage. A phone sheet that sets the row static drops the class and lays its own
// "Start as" row.
const NG_ROW = `${NG} .orr-yard.orr-yard--name-row > .orr-turntable__row`;
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase !important;';

export const NEW_GAME_LAYOUT_CSS = `
${NG} { font-synthesis:none; font-variant-numeric:tabular-nums; }
/* title + tagline: warmer, clearer on the void */
${NG} .orr-ng-title {
  color:rgb(${WARM}) !important;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .85), 0 2px 16px rgb(0 0 0 / .5) !important; }
${NG} > .sf-ng-header .k-sentence,
${NG} > .sf-ng-header > p {
  color:rgb(${BONE} / .88) !important; }

/* the folded form: a closed Options word; open, the four fields stand as they always did. The word is one
   of the screen's keys — the face, ring and press of Back below, the station's › that turns when the fold
   opens (it was a plain box in sentence case beside two made keys) */
${NG} .sf-ng-options { margin:0; }
${NG} .sf-ng-options > summary { list-style:none; cursor:pointer; display:inline-flex; align-items:center; gap:10px; min-height:44px; padding:0 12px 0 16px;
  border:1px solid rgb(255 255 255 / .12); border-radius:2px;
  ${LABEL} font-size:13.5px !important; letter-spacing:.08em !important; color:rgb(255 253 248) !important;
  background:var(--dp-fin-key-face), #1a1a1d !important; box-shadow:var(--dp-fin-key) !important;
  text-shadow:none !important; text-decoration:none !important;
  transition:color 140ms ease-out, border-color 140ms ease-out, background-color 140ms ease-out,
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${NG} .sf-ng-options > summary::-webkit-details-marker { display:none; }
${NG} .sf-ng-options > summary::after { all:unset !important; content:"›" !important; display:inline-block !important;
  font-size:16px !important; line-height:1 !important; color:rgb(${BONE} / .68) !important;
  transition:rotate 140ms ease-out !important; }
${NG} .sf-ng-options[open] > summary::after { rotate:90deg !important; }
${NG} .sf-ng-options > summary:is(:hover, :focus-visible) {
  color:var(--dp-hand-hot, #ffd98c) !important; border-color:rgb(255 255 255 / .3) !important;
  background:var(--dp-fin-key-face), #242428 !important; transform:translateY(-1px); text-decoration:none !important; }
${NG} .sf-ng-options > summary:hover:not(:focus-visible) { outline:none !important; }
${NG} .sf-ng-options > summary:focus-visible { outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:3px !important; }
${NG} .sf-ng-options > summary:active { transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
${NG} .sf-ng-options[open] > summary { margin-bottom:12px; }
/* the note that explains the folded difficulty stands under the key that opens it (the fine-print rule
   pins every .k-fine to the screen's foot); the open fold says it itself */
${NG} .sf-ng-options-note { position:static !important; inset:auto !important; margin:12px 0 0 !important; max-width:36ch;
  font-size:13px !important; line-height:1.45 !important; color:rgb(${BONE} / .72) !important; }
${NG} .sf-ng-options[open] + .sf-ng-options-note { display:none !important; }

/* field labels + body secondary copy */
${NG} .orr-ng-label {
  color:rgb(${BONE} / .88) !important; letter-spacing:.22em !important; }
${NG} .sf-ng-body .k-sentence,
${NG} #sf-ng-difficulty-desc,
${NG} #sf-ng-seed-desc {
  color:rgb(${BONE} / .84) !important; }
${NG} > .k-fine {
  color:rgb(${BONE} / .78) !important; }

/* inputs: recessed well with crisp hairline and amber focus ring */
${NG} .orr-ng-input {
  color:rgb(${WARM}) !important;
  box-sizing:border-box;
  padding:5px 10px !important;
  border:1px solid rgb(255 255 255 / .12) !important;
  border-radius:2px !important;
  background:var(--dp-fin-well-bg) !important;
  background-image:none !important;
  background-size:auto !important;
  box-shadow:var(--dp-fin-well) !important;
  transition:border-color 140ms ease-out; }
${NG} .orr-ng-input:hover { border-color:rgb(255 255 255 / .24) !important; }
/* the console's amber ring, the same as Back's (a 1px halo at 35% read 2.3:1 against the well, under the 3:1 a
   keyboard or pad player needs to find the field) */
${NG} .orr-ng-input:focus {
  border-color:var(--dp-hand, #f2b950) !important;
  background:rgb(255 255 255 / .10) !important;
  background-image:none !important;
  background-size:auto !important;
  box-shadow:var(--dp-fin-well) !important;
  outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:2px !important; }
${NG} .orr-ng-input::placeholder { color:rgb(${BONE} / .62) !important; }

/* difficulty / stop words: rest brighter; pressed stays lit */
${NG} .orr-stopscale .k-word,
${NG} .orr-stoparc .k-word {
  color:rgb(${BONE} / .78) !important;
  transition:color 140ms ease-out, transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${NG} .orr-stopscale .k-word:is(:hover, :focus-visible),
${NG} .orr-stoparc .k-word:is(:hover, :focus-visible) { color:rgb(${WARM}) !important; transform:translateX(2px); }
${NG} .orr-stopscale .k-word-sub,
${NG} .orr-stoparc .k-word-sub {
  color:rgb(${BONE} / .68) !important; }
/* First flight toggle pills & New seed key: outdented tactile keys using the shared finish tokens */
${NG} .orr-ng-key--small,
${NG} .orr-ng-key--legend {
  display:inline-flex !important; align-items:center !important; justify-content:center !important;
  padding:6px 12px !important; border-radius:2px !important;
  border:1px solid rgb(255 255 255 / .12) !important;
  background:var(--dp-fin-key-face), #1a1a1d !important;
  box-shadow:var(--dp-fin-key) !important;
  transition:color 140ms ease-out, border-color 140ms ease-out, background-color 140ms ease-out,
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${NG} .orr-ng-key--small,
${NG} .orr-ng-key--legend:not([aria-pressed="true"]) {
  color:rgb(${BONE} / .88) !important; }
${NG} .orr-ng-key--small::before { color:rgb(${BONE} / .78) !important; }
${NG} .orr-ng-key--small:is(:hover, :focus-visible),
${NG} .orr-ng-key--legend:not([aria-pressed="true"]):is(:hover, :focus-visible) {
  color:#ffffff !important; border-color:rgb(255 255 255 / .3) !important;
  background:var(--dp-fin-key-face), #242428 !important; transform:translateY(-1px); }
${NG} .orr-ng-key--small:active,
${NG} .orr-ng-key--legend:active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
/* a choice pair's chosen word is the Hand's word: beveled gold-lit cap */
${NG} .orr-ng-key--legend[aria-pressed="true"] {
  color:var(--dp-lamp-hot, #ffd98c) !important; text-shadow:none;
  border-color:var(--dp-hand, #f2b950) !important;
  background:var(--dp-fin-sheen), rgb(242 185 80 / .16) !important;
  box-shadow:0 0 0 1px rgb(242 185 80 / .32), inset 0 1px 0 rgb(255 236 196 / .22), 0 4px 12px rgb(0 0 0 / .35) !important; }

/* hull caption: sentence + route */
${NG} .orr-ng-caption > .k-sentence { color:rgb(${BONE} / .88) !important; }
${NG} .orr-ng-caption > .sf-slot-card-title {
  color:rgb(${WARM}) !important;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 10px rgb(4 6 9 / .8) !important; }
${NG} .sf-ng-route > .k-caps { color:rgb(${BONE} / .88) !important; }
${NG} .sf-ng-route .sf-ng-route__step .k-row__name { color:rgb(${BONE} / .94) !important; }
${NG} .sf-ng-route .sf-ng-route__step .k-row__sub { color:rgb(${BONE} / .72) !important; }
${NG} .sf-ng-route .sf-ng-route__steps::before { background:rgb(${BONE} / .42) !important; }
${NG} .sf-ng-route .sf-ng-route__steps::after {
  background:repeating-linear-gradient(90deg, rgb(${BONE} / .4) 0 1.5px, transparent 1.5px 16px) !important; }

/* loadout list: styling only — fixed name column so size letters share one edge (data untouched) */
${NG} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label {
  display:grid !important; grid-template-columns:12em 1.15em !important;
  align-items:baseline !important; column-gap:8px !important; width:auto !important; max-width:100% !important;
  color:rgb(${BONE} / .88) !important; font-size:12.5px !important; letter-spacing:.12em !important; }
${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-size {
  display:inline-block !important; margin:0 !important; padding:0 !important;
  text-align:right !important; justify-self:end !important;
  font-size:12px !important; letter-spacing:.06em !important;
  color:rgb(${BONE} / .82) !important; font-variant-numeric:tabular-nums !important; }
${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-size::before { content:none !important; display:none !important; }
${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-mod-note {
  grid-column:1 / -1 !important; margin-top:1px !important;
  font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important;
  font-stretch:100% !important; font-variation-settings:normal !important; font-weight:400 !important;
  font-size:12px !important; line-height:1.3 !important; letter-spacing:0 !important;
  text-transform:none !important; color:rgb(${BONE} / .68) !important; }
${NG} .orr-ng-caption > div.orr-ng-loadout > .orr-ng-label,
${NG} .orr-ng-caption > div.orr-ng-loadout > .fh-legend {
  color:rgb(${BONE} / .86) !important; margin-bottom:8px !important; letter-spacing:.06em !important; }
@media (max-width:1366px) {
  ${NG} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
  ${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label {
    grid-template-columns:13.2em 1.1em !important; font-size:12px !important; }
}

/* Ship stat sheet on New Game: hoverable rows, no orphan rest blurb, role heading matches Shipyard */
${NG} .sf-ng-sheet { pointer-events:auto !important; margin-top:10px !important; }
${NG} .sf-ng-sheet .sfs__word { text-transform:uppercase !important; letter-spacing:.08em !important;
  font-size:13px !important; color:rgb(${WARM}) !important; }
${NG} .sf-ng-sheet .sfs__meaning[hidden],
${NG} .sf-ng-sheet .sfs__meaning:empty { display:none !important; min-height:0 !important; margin:0 !important; }
${NG} .sf-ng-sheet .sfs__meaning { min-height:0 !important; margin:6px 0 0 !important; color:rgb(${BONE} / .86) !important; }
${NG} .sf-ng-sheet .sfs__stat { cursor:default; transition:color 120ms linear; }
${NG} .sf-ng-sheet .sfs__stat:hover .sfs__name,
${NG} .sf-ng-sheet .sfs__stat.is-active .sfs__name { color:rgb(${WARM}) !important; }

/* the hull's ratings are figures in a table: the body face with tabular numbers, not the code face
   (the deckplate ship sheet paints them in --dp-face-num, which is the mono) */
${NG} .sfs__num { font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important; font-weight:600 !important;
  font-variant-numeric:tabular-nums lining-nums !important; }
${NG} .sf-ng-sheet .sfs__pip { height:7px !important; border-radius:0;
  background:var(--dp-fin-well-bg) !important; box-shadow:var(--dp-fin-well); }
${NG} .sf-ng-sheet .sfs__pip.is-lit {
  background:var(--dp-hand, #f2b950) !important; box-shadow:none; }

/* Remove decorative circular turntable rings around the ship; keep subtle grounded floor shadow
   and crisp Deckplate hull selector framing. */
${NG} .orr-yard > svg.orr-svg :is(.orr-band, .orr-edge, .orr-tick, .orr-lit-bloom, .orr-lit, .orr-yard__bead),
${NG} .orr-yard__back :is(.orr-band, .orr-edge) { display:none !important; }
${NG} .orr-yard__model.is-rear { opacity:0 !important; visibility:hidden !important; }

/* yard hull names ride above every model, so a hero's engine glow never cuts a rear name */
${NG} .orr-yard--models > .orr-turntable__row { z-index:auto !important; }
${NG} .orr-yard--models > .orr-turntable__row > li { z-index:120 !important; display:flex !important; flex-direction:column !important; align-items:center !important; }
${NG} .orr-yard--models > .orr-turntable__row > li > .k-word { justify-content:center !important; text-align:center !important; }
${NG} .orr-yard--models > .orr-turntable__row > li .k-word {
  text-shadow:0 0 2px rgb(4 6 9), 0 0 10px rgb(4 6 9 / .9), 0 1px 14px rgb(0 0 0 / .6) !important; }
${NG} .orr-yard > .orr-turntable__row > li.is-front { padding-top:8px !important; }
${NG} .orr-yard > .orr-turntable__row > li.is-front::before {
  content:""; position:absolute; left:50%; top:0; width:36px; height:2px; margin-left:-18px;
  background:var(--dp-hand, #f2b950); box-shadow:0 0 8px rgb(242 185 80 / .45); border-radius:1px; }

/* The three names are one row of choices under the ship (the yard seats it whole), so the two off the front
   carry the same 8px of air above the name as the front one keeps for its gold dash, and the same key: name
   and class line sit on one line across all three, and only the light says which is chosen. */
${NG} .orr-yard > .orr-turntable__row > li:not(.is-front) { padding-top:8px !important; }
${NG} .orr-yard > .orr-turntable__row > li:not(.is-front) .k-word { color:rgb(${BONE} / .84) !important; }
${NG} .orr-yard > .orr-turntable__row > li:not(.is-front) .k-word:is(:hover, :focus-visible) { color:rgb(${WARM}) !important; }
${NG} .orr-yard > .orr-turntable__row > li:not(.is-front) .k-word-sub { color:rgb(${BONE} / .68) !important; }
/* the two hulls behind the hero are dimmed for depth (yardCarousel writes ~.5 opacity on the whole row
   item), and that dimmed their NAMES with them: "Wasp" and "Mule" read as disabled keys at ~3:1. The
   pictures keep their depth; the names are choices and stay legible. */
${NG} .orr-yard--models > .orr-turntable__row > li:not(.is-front) { opacity:.96 !important; }

/* Form column: drop the empty spacer row so Pilot / Difficulty / First flight / Universe seed all sit
   cleanly above Back / Launch without scroll-clipping Universe seed into a dead faded label. */
${NGD} {
  grid-template-rows:auto minmax(0, 1fr) auto auto !important;
  grid-template-areas:"title stage" "hang stage" "foot stage" "note stage" !important;
}
${NGD} > .sf-ng-body { padding-bottom:4px !important; }
${NGD} > .sf-ng-body[data-overflow="0"],
${NGD} > .sf-ng-body[data-more-below="0"] {
  -webkit-mask-image:none !important; mask-image:none !important; animation:none !important;
}
${NG} .orr-ng-seed-field .orr-ng-seed-row {
  display:flex !important; flex-wrap:nowrap !important; align-items:baseline !important; gap:12px !important;
}
${NG} .orr-ng-seed-field .orr-ng-seed { flex:1 1 0 !important; width:auto !important; min-width:0 !important; }
${NG} .orr-ng-seed-field .orr-ng-key--small { flex:0 0 auto !important; padding:6px 12px !important; white-space:nowrap !important; }

/* foot: ‹ BACK + ESC keycap (matches settings / save-load / help / credits / archive / achievements / statistics).
   Launch stays the Lamp Key — do not restyle .sf-ng-launch here. */
${NG} > .sf-ng-footer.k-foot { display:flex !important; align-items:center !important; gap:32px !important; min-height:0; }
${NG} > .sf-ng-footer .k-word.sf-back {
  all:unset !important; box-sizing:border-box !important; cursor:pointer !important;
  display:inline-flex !important; align-items:center !important; gap:0 !important;
  padding:8px 14px 8px 12px !important; min-height:44px !important; border-radius:2px !important;
  border:1px solid rgb(255 255 255 / .12) !important;
  ${LABEL} font-size:13.5px !important; letter-spacing:.08em !important; color:rgb(255 253 248) !important;
  background:var(--dp-fin-key-face), #1a1a1d !important;
  box-shadow:var(--dp-fin-key) !important;
  text-shadow:none !important;
  transition:color 140ms ease-out, border-color 140ms ease-out, background-color 140ms ease-out,
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${NG} > .sf-ng-footer .k-word.sf-back::before {
  all:unset !important; content:"‹" !important; display:inline !important; margin-right:10px !important;
  font-size:15px !important; color:rgb(${BONE} / .68) !important; }
${NG} > .sf-ng-footer .k-word.sf-back::after {
  all:unset !important; content:"ESC" / "" !important; display:inline-block !important; margin-left:12px !important;
  padding:3px 7px 4px !important;
  font-family:var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace) !important; font-weight:600 !important;
  font-size:12px !important; letter-spacing:.04em !important; line-height:1 !important;
  color:rgb(${BONE} / .92) !important; background:rgb(0 0 0 / .35) !important; border:1px solid rgb(255 255 255 / .16) !important;
  border-radius:4px !important; box-shadow:var(--dp-fin-well) !important; vertical-align:baseline !important; }
${NG} > .sf-ng-footer .k-word.sf-back :is(.k-kbd, .dp-kbd, kbd) { display:none !important; }
${NG} > .sf-ng-footer .k-word.sf-back:is(:hover, :focus-visible) {
  color:var(--dp-hand-hot, #ffd98c) !important; border-color:rgb(255 255 255 / .3) !important;
  background:var(--dp-fin-key-face), #242428 !important; transform:translateY(-1px);
  text-decoration:none !important; }
/* a pointer over Back lifts the key; a keyboard or pad on it lights the console's amber ring (the key's own
   all:unset took the shared ring away, and the lift alone read 1:1 against the plate) */
${NG} > .sf-ng-footer .k-word.sf-back:hover:not(:focus-visible) { outline:none !important; }
${NG} > .sf-ng-footer .k-word.sf-back:focus-visible {
  outline:2px solid var(--dp-lamp, #f2b950) !important; outline-offset:3px !important; }
${NG} > .sf-ng-footer .k-word.sf-back:active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
${NG} > .sf-ng-footer .k-word.sf-back:focus-visible::after {
  color:rgb(255 253 248) !important; border-color:rgb(255 255 255 / .36) !important; }
html.sf-reduce-motion ${NG} :is(.orr-stopscale .k-word, .orr-stoparc .k-word, .orr-ng-key--small, .orr-ng-key--legend, .k-word.sf-back, .sf-ng-options > summary, .sf-ng-options > summary::after) {
  transition:none !important; }
html.sf-reduce-motion ${NG} :is(.orr-stopscale .k-word, .orr-stoparc .k-word, .orr-ng-key--small, .orr-ng-key--legend, .k-word.sf-back, .sf-ng-options > summary):is(:hover, :focus-visible, :active) {
  transform:none !important; }


/* 1080p band: lift the left column only. Not the whole screen: the yard carousel places hulls and
   names from getBoundingClientRect, and a screen-wide zoom double-scales those offsets (HITCH fell
   onto the route, WASP behind the hero). The yard, stage and route stay at 1:1. */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${NG} > :is(.sf-ng-header, .sf-ng-body, .sf-ng-footer, .k-fine) { zoom:1.14; }
  ${NG} .orr-ng-caption > .k-sentence { font-size:15.5px !important; line-height:1.5 !important; max-width:34em !important; }
  ${NG} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
  ${NG} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label { font-size:13.5px !important; }
}

/* every desktop window up to 800 tall (1280×720, 1366×650): the form column held 490px of choices in a ~350px
   window, so First flight and the seed sat under the scroll fade and a stranger never saw "Teach me". The
   difficulty stations close to 28px rows (the scale re-measures and redraws its ruler) and the hairline gaps
   close to one 4px beat; First flight now reads before the seed, so the choice that matters shows first.
   FRONT-1 (DEMO review, 2026-11-23): the First flight helper still met the hang's scroll fade at the fold on
   1280×720, so the column tightens one more beat — labels to 2px of air, the scale's stations to 26px (still
   above the 24px hit floor), the live tier's sentence to 6px under — which stands the helper and the seed
   clear of the 20px fade. */
@media (min-width:801px) and (max-height:800px) {
  ${NGD} { padding-top:34px !important; padding-bottom:26px !important; row-gap:12px !important; }
  ${NGD} .sf-ng-body .orr-ng-gap { height:6px !important; }
  ${NGD} .orr-ng-label { margin-bottom:2px !important; }
  ${NGD} .orr-stopscale--y > .orr-stopscale__row > li > .k-word { min-height:26px !important; height:26px !important;
    padding-top:0 !important; padding-bottom:0 !important; align-items:center !important; }
  ${NGD} .sf-ng-body #sf-ng-difficulty-desc { margin-bottom:4px !important; }
}
/* ≤700 tall (1366×650): the frame's 68px margins top and bottom close to 40/32 and the rows to 12px, so the
   column gains the ~70px First flight needs instead of leaving it under the fade */
@media (min-width:1101px) and (max-height:700px) {
  ${NGD} { padding-top:40px !important; padding-bottom:32px !important; row-gap:12px !important; }
}

/* 801–1100 wide desktop, ≤600 tall (960×540): the stage is ~490px wide, so the fittings' column ran under the
   hero render and the ring's right reading (LINE) ran off the frame. The fittings wrap as one dotted line
   under the hull's sentence across the stage, and the hero box (which the yard and the stats ring both
   measure) narrows and centres so MASS and LINE stand inside the stage. Phones keep their own layout. */
@media (min-width:801px) and (max-width:1100px) and (max-height:600px) {
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] {
    display:flex !important; flex-direction:row !important; flex-wrap:wrap !important; gap:6px 22px !important;
    width:auto !important; max-width:100% !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] > li + li::before { display:none !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label {
    display:inline-flex !important; grid-template-columns:none !important; column-gap:6px !important; font-size:12px !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 620 !important; letter-spacing:.06em !important; }
  ${NGD} .orr-ng-caption > .sf-slot-card-title { float:left !important; margin:0 24px 0 0 !important; }
  ${NGD} .orr-ng-caption > .k-sentence { margin-top:0 !important; padding-top:2px !important; max-width:none !important; }
  ${NGD} .orr-ng-caption > div.orr-ng-loadout { clear:both !important; margin-top:0 !important; padding-top:14px !important; }
  /* the run keeps its titles only (the ≤800-tall intent); the hidden beats no longer hold ~90px under the scale */
  ${NGD} .sf-ng-route .sf-ng-route__step { padding:0 !important; height:auto !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__sub { display:none !important; }
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { left:24% !important; width:52% !important; top:43% !important; height:21% !important; }
  ${NGD} > .k-stage::before { left:24%; width:52%; top:61%; }
}

/* the same band at ≤480 tall (844×390, 900×420, 1024×440, 801×461): the stage had ~305px for the name, the fittings,
   the ring and the run, so the yard was forced up over the hull's name and the fittings, and the form column
   showed only CASUAL. The frame's margin closes to 20px, the run's scale stands down to the accessibility
   tree (the yard then centres on the hull alone) and the footnote does too, so every difficulty stop shows. */
@media (min-width:801px) and (max-width:1100px) and (max-height:480px) {
  ${NGD} { padding-top:20px !important; padding-bottom:20px !important; row-gap:10px !important; }
  ${NGD} .sf-ng-body > .k-fine,
  ${NGD} .orr-ng-caption > .sf-ng-route {
    position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important;
    clip-path:inset(50%) !important; white-space:nowrap !important; }
  ${NGD} > .sf-ng-header > p { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important;
    clip-path:inset(50%) !important; white-space:nowrap !important; }
  ${NGD} .sf-ng-launch:has(> .orr-lampkey__word) { min-height:46px !important; }
  /* the hull's line stands beside its name (two lines at most); the fittings show three rows and scroll past that */
  ${NGD} .orr-ng-caption > .sf-slot-card-title { font-size:28px !important; margin-right:20px !important; }
  ${NGD} .orr-ng-caption > .k-sentence { overflow:hidden !important; font-size:12.5px !important; line-height:1.35 !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] {
    gap:4px 14px !important; max-height:70px !important; overflow-y:auto !important; overscroll-behavior:contain;
    scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .45) transparent; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label { font-size:12px !important; font-stretch:96% !important; font-variation-settings:"wdth" 96, "wght" 600 !important; letter-spacing:.04em !important; line-height:1.2 !important; }
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { left:25% !important; width:50% !important; top:51% !important; height:23% !important; }
  ${NGD} > .k-stage::before { left:25%; width:50%; top:72%; }
  /* the difficulty scale stood on end ran 196px down a 237px form column, so IRONMAN sat under the fold at 844×390:
     its stations close to 28px rows (the scale re-measures them and redraws its ruler), the stack rides up into its
     own top pad, and the live stop's sentence stands beside the words as a ruled aside instead of under them */
  ${NGD} .sf-ng-body div:has(> #sf-ng-difficulty-desc) { position:relative !important; }
  ${NGD} .sf-ng-body .orr-ng-gap { height:4px !important; }
  /* the column's scroll fade (the seed waits below) shortens to 18px so it no longer greys the last stop */
  ${NGD} > .sf-ng-body {
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 18px), rgb(0 0 0 / var(--sf-fade-a, 1)) 100%) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - 18px), rgb(0 0 0 / var(--sf-fade-a, 1)) 100%) !important; }
  ${NGD} .orr-stopscale--y { margin:-8px 0 -10px !important; }
  ${NGD} .orr-stopscale--y > .orr-stopscale__row > li > .k-word { min-height:28px !important; height:28px !important;
    padding-top:0 !important; padding-bottom:0 !important; align-items:center !important; }
  ${NGD} .sf-ng-body #sf-ng-difficulty-desc { position:absolute !important; left:178px !important; right:0 !important; top:16px !important;
    margin:0 !important; padding:2px 0 2px 12px !important; border-left:1px solid rgb(${BONE} / .3) !important;
    font-size:12.5px !important; line-height:1.4 !important; text-wrap:pretty; }
  /* the aside rides beside the live stop (the last one hangs from its row's foot so a third line stays above the fold) */
  ${NGD} .sf-ng-body div:has(.orr-stopscale__row > li:nth-child(2) > [aria-pressed="true"]) > #sf-ng-difficulty-desc { top:56px !important; }
  ${NGD} .sf-ng-body div:has(.orr-stopscale__row > li:nth-child(3) > [aria-pressed="true"]) > #sf-ng-difficulty-desc { top:96px !important; }
  ${NGD} .sf-ng-body div:has(.orr-stopscale__row > li:nth-child(4) > [aria-pressed="true"]) > #sf-ng-difficulty-desc { top:154px !important; translate:0 -100%; }
}

/* 701–1100 wide desktop: the four beats share a ~380–560px stage, so each title had ~90–120px and
   ellipsized ("Wake at t…", "Dock and…"). The titles wrap onto a second line under their bead instead. */
@media (min-width:701px) and (max-width:1100px) {
  ${NGD} .sf-ng-route .sf-ng-route__steps { gap:16px !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__name {
    white-space:normal !important; overflow:visible !important; text-overflow:clip !important;
    text-wrap:balance; overflow-wrap:break-word; line-height:1.25 !important; }
}

/* 701–800 wide desktop, 860+ tall (760×900, 800×900): the stage is ~340–380px wide, so the fittings'
   two columns ran off the right edge (SHIELD BOOSTER, MINING LASER), the hero render and the ring's THRUST
   reading sat on top of them, and the ring's right reading (5.5k LINE) ran off the frame. The fittings wrap as
   one flowing list under the hull's sentence, and the hero box (which the yard and the stats ring both measure)
   narrows, centres and drops below them, so MASS and LINE stand inside the stage. */
@media (min-width:701px) and (max-width:800px) and (min-height:860px) {
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] {
    display:flex !important; flex-direction:row !important; flex-wrap:wrap !important; gap:6px 18px !important;
    width:auto !important; max-width:100% !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] > li + li::before { display:none !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .fh-legend,
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] .orr-ng-label {
    display:inline-flex !important; grid-template-columns:none !important; column-gap:6px !important; font-size:12px !important; font-stretch:100% !important; font-variation-settings:"wdth" 100, "wght" 620 !important; letter-spacing:.06em !important; }
  /* the hero box keeps 44px left of it for MASS and 90px right of it for LINE and its gloss (which run on
     past the stage into the window's margin), so at 701–760 it narrows and slides left rather than push them off */
  ${NGD} > .k-stage { --ng-hero-w:min(52%, 100% - 134px); --ng-hero-x:max(44px, min(21%, 100% - var(--ng-hero-w) - 90px)); }
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { left:var(--ng-hero-x) !important; width:var(--ng-hero-w) !important; top:45% !important; height:17% !important; }
  ${NGD} > .k-stage::before { left:var(--ng-hero-x); width:var(--ng-hero-w); top:59%; }
  /* the run's beats: each beat's line wrapped to ~70px under its title (the run stood ~230–340px tall and pulled
     the yard, and the hull render on it, up out of the ring and over THRUST at 701–720). The titles keep their
     four columns on the scale, and all four lines stand beneath them as one full-width list in beat order, each
     led by a small ring like the beads (the step and its wrapper become grid cells so the lines flow at their own
     height). Every line shows at once, so they read without a mouse (keyboard, touch). */
  ${NGD} .sf-ng-route .sf-ng-route__steps { display:grid !important; grid-template-columns:repeat(4, minmax(0, 1fr)) !important;
    column-gap:16px !important; row-gap:3px !important; padding-bottom:0 !important; align-items:start; }
  ${NGD} .sf-ng-route .sf-ng-route__step,
  ${NGD} .sf-ng-route .sf-ng-route__step > div { display:contents !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__name { grid-row:1; margin-bottom:4px; }
  ${NGD} .sf-ng-route .sf-ng-route__step:first-child .k-row__name { grid-column:1; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(2) .k-row__name { grid-column:2; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(3) .k-row__name { grid-column:3; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(4) .k-row__name { grid-column:4; }
  /* the beads now sit in the list's box: on the titles' row (so they keep their height on the scale), each
     stepped over to its column */
  ${NGD} .sf-ng-route .sf-ng-route__step::before { grid-row:1; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(2)::before { left:calc((100% - 48px) / 4 + 16px - 1px) !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(3)::before { left:calc((100% - 48px) / 2 + 32px - 1px) !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(4)::before { left:calc((100% - 48px) * 3 / 4 + 48px - 1px) !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__sub { position:relative !important; grid-column:1 / -1; opacity:1 !important;
    margin:0 !important; padding-left:10px !important; line-height:1.3 !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(2) .k-row__sub { grid-row:3; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(3) .k-row__sub { grid-row:4; }
  ${NGD} .sf-ng-route .sf-ng-route__step:nth-child(4) .k-row__sub { grid-row:5; }
  ${NGD} .sf-ng-route .sf-ng-route__step:first-child .k-row__sub { grid-row:2; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__sub::before { content:""; position:absolute; left:0; top:.5em; width:4px; height:4px;
    border-radius:50%; box-shadow:inset 0 0 0 1px currentColor; }
  /* the ring's side names at normal width and the LINE gloss condensed (as in the one-column layout) */
  ${NGD} .orr-hullring text.orr-hullring__label { font-variation-settings:"wght" 600, "wdth" 100 !important; letter-spacing:.16em !important; }
  ${NGD} .orr-hullring text.orr-hullring__gloss { font-stretch:75% !important; font-variation-settings:"wght" 500, "wdth" 75 !important; letter-spacing:.02em !important; }
}

/* a narrow desk window (≤700 wide, the desk stage; 390×844, 600×844): the two columns kept the
   340px form column, so the stage had 0px (it sat off the right edge) and the yard piled HITCH, PELICAN and
   WASP on the frame's top-left corner, with no way to see or pick a hull. The plate becomes one column that
   scrolls as a page: the title, the form, then the stage (the hull's name and line, its ring with the LINE
   gloss, the yard), what the hull carries and the first fifteen minutes, with BACK / LAUNCH held at the foot
   of the window. The plate grows to its content and the screens layer scrolls it, so the stage, the hero box
   and the yard (measured against the plate) move together. Phones keep their own layout. */
@media (max-width:700px) {
  html body #screens:has(> .k-screen.orr-newgame.orr-newgame:not(.${NEW_GAME_PHONE_CLASS})) {
    overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain;
    scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .4) transparent; }
  ${NGD} { position:absolute !important; top:0 !important; left:0 !important; right:0 !important; bottom:auto !important;
    height:auto !important; min-height:100% !important; overflow:visible !important;
    grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:auto auto auto auto auto !important;
    grid-template-areas:"title" "hang" "stage" "foot" "note" !important; align-content:start !important;
    column-gap:0 !important; row-gap:26px !important; }
  ${NGD} > .sf-ng-body { overflow:visible !important; height:auto !important; max-height:none !important; min-height:auto !important; }
  /* the stage: a 352px band for the hull (name and line top-left, ring, yard), then the caption's flow */
  ${NGD} > .k-stage { height:auto !important; min-height:auto !important; padding:352px 0 0 !important; overflow:visible !important; }
  ${NGD} .k-stage__foot.orr-ng-caption { position:static !important; inset:auto !important; display:flex !important;
    flex-direction:column !important; gap:26px !important; height:auto !important; pointer-events:auto; }
  ${NGD} .orr-ng-caption > .sf-slot-card-title { position:absolute !important; left:0 !important; top:0 !important; font-size:28px !important; }
  ${NGD} .orr-ng-caption > .k-sentence { position:absolute !important; left:0 !important; top:40px !important; margin:0 !important;
    max-width:min(340px, 86%) !important; font-size:13px !important; line-height:1.4 !important; }
  /* the hero box (the ring and the yard both measure it) keeps 100px either side of it, so the 24px side
     readings (reserved at 68px, not the 32px desktop 92) sit clear outside the ring's ticks instead of on them
     (MASS's 35 t at 390), and centres once the stage is wide enough */
  ${NGD} > .k-stage { --ng-hero-w:min(50%, 100% - 200px); --ng-hero-x:max(100px, min(25%, 100% - var(--ng-hero-w) - 100px)); }
  ${NGD} .orr-hullring { --orr-hullring-num-reserve:68; }
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { left:var(--ng-hero-x) !important; width:var(--ng-hero-w) !important; top:150px !important; height:92px !important; }
  ${NGD} > .k-stage::before { left:var(--ng-hero-x); width:var(--ng-hero-w); top:226px; height:30px; }
  /* the fittings: one column of name + size under a rule */
  ${NGD} .orr-ng-caption > div.orr-ng-loadout { position:static !important; margin:0 !important; padding-top:16px !important;
    border-top:1px solid rgb(${BONE} / .16); }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] { display:flex !important; flex-direction:column !important; gap:6px !important;
    width:auto !important; max-width:100% !important; }
  ${NGD} .orr-ng-caption ul[aria-label="Loadout"] > li + li::before { display:none !important; }
  /* the first fifteen minutes: the four beats two by two, each with its line */
  ${NGD} .orr-ng-caption > .sf-ng-route { position:static !important; inset:auto !important; margin:0 !important; padding-top:16px !important;
    border-top:1px solid rgb(${BONE} / .16); }
  ${NGD} .sf-ng-route .sf-ng-route__steps { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important;
    gap:18px 24px !important; padding:4px 0 0 !important; }
  ${NGD} .sf-ng-route .sf-ng-route__steps::before,
  ${NGD} .sf-ng-route .sf-ng-route__steps::after { display:none !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step { padding:0 0 0 20px !important; height:auto !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step::before { left:0 !important; top:4px !important; }
  ${NGD} .sf-ng-route .sf-ng-route__step .k-row__sub { display:block !important; opacity:1 !important; }
  /* BACK / LAUNCH stay at the window's foot on an opaque band under a hairline (the sections' own rule)
     while the column scrolls under them: nothing of the route reads through behind BACK */
  ${NGD} > .sf-ng-footer { position:sticky !important; bottom:0 !important; z-index:40 !important;
    margin:0 !important; padding:16px 0 16px !important;
    border-image:linear-gradient(180deg, rgb(${BONE} / .16) 0 1px, rgb(6 8 11) 1px) fill 0 / / 0 100vw !important; }
  ${NGD} .orr-hullring text.orr-hullring__num { font-size:24px !important; }
  ${NGD} .orr-hullring text.orr-hullring__num tspan { font-size:12px !important; }
  /* the side names set at normal width, and the LINE gloss ("winch speed") condensed, so both
     readings and the gloss stay inside the window beside a hull that keeps most of its size */
  ${NGD} .orr-hullring text.orr-hullring__label { font-variation-settings:"wght" 600, "wdth" 100 !important; letter-spacing:.16em !important; }
  ${NGD} .orr-hullring text.orr-hullring__gloss { font-stretch:75% !important; font-variation-settings:"wght" 500, "wdth" 75 !important; letter-spacing:.02em !important; }
}
/* ui-polish-541: the hull sheet's STARTER · class line sat straight under the last loadout row (DRILL AMP),
   so it read as a sixth item. A hairline and a beat of air separate what it carries from what it is. */
${NGD} .sf-ng-sheet { margin-top:10px !important; padding-top:8px !important; border-top:1px solid rgb(${BONE} / .1); }
@media (max-height:600px) { ${NGD} .sf-ng-sheet { margin-top:6px !important; padding-top:6px !important; } }
/* ui-polish-541 review: that air costs ~19px. In the compact band at mid heights (1024x768) it let the hull model clip
   TOUGHNESS, so keep the hairline but tighten the beat. On the wide six-row sheet at short heights it pushed the
   aria-hidden hover gloss onto the yard names; hide it there, as the 801-1100 short band already does. */
@media (min-width:481px) and (max-width:1560px) and (min-height:601px) and (max-height:940px) { ${NGD} .sf-ng-sheet { margin-top:4px !important; padding-top:4px !important; } }
@media (min-width:1561px) and (max-height:940px) { ${NGD} .sf-ng-sheet .sfs__meaning { display:none !important; } }
/* windows narrower than 1561px: the stage is too small for six stat rows beside the dial rings (the
   numbers ran under the hull, MUSCLE sat on the MASS reading, the left arc cut through the bars).
   The ship sheet becomes a 2-column block of name + number cells that stays above the rings. */
@media (min-width:481px) and (max-width:1560px) {
  ${NGD} .sf-ng-sheet .sfs--compact { max-width:240px; }
  ${NGD} .sf-ng-sheet .sfs__stats { grid-template-columns:1fr 1fr; column-gap:16px; row-gap:0; }
  /* TRAITS-UI-1 continue #2: the six bars are the point of the comparison. This band used to hide
     the pips and keep only name+number; the relative bands now fit under each of the two columns. */
  ${NGD} .sf-ng-sheet .sfs--compact .sfs__stat { padding:3px 0 4px; }
}
/* Below the release-yard layout (frontDoorLayouts, 1100×640 and up) the sheet stood in the stage, where the
   hero render was drawn over TOUGHNESS and HANDLING. It hangs in the form column under the insurance note,
   the offsets being that column and its gap (screenLayouts.js). Open Options takes the column back. */
@media (min-width:701px) and (max-width:1099.98px) and (min-height:601px), (min-width:1100px) and (min-height:601px) and (max-height:639.98px) {
  ${NGD} .orr-ng-caption > .sf-ng-sheet { position:absolute !important; top:232px !important; margin:0 !important;
    left:calc(-1 * (clamp(340px, 25vw, 470px) + clamp(40px, 4.4vw, 104px))) !important; width:clamp(340px, 25vw, 470px) !important; }
  ${NGD} .orr-ng-caption > .sf-ng-sheet .sfs--compact { max-width:none; }
  ${NGD}:has(.sf-ng-options[open]) .orr-ng-caption > .sf-ng-sheet { visibility:hidden !important; }
  /* The render ran over the fittings list too; the release-yard layout drops it, and so does this band. */
  ${NGD} .orr-ng-caption > div.orr-ng-loadout { display:none !important; }
}
/* 801–1100 wide, ≤600 tall (960×540, 801×461): the six-stat sheet arrived after the hero box was placed
   for this band, so the hull render, its ring and the WASP / PELICAN names sat on MUSCLE and the
   stat gloss. The sheet lays its six cells out three across (two rows, not three), the hover gloss stands
   down here (it is aria-hidden; each row keeps its name and number), and the hero box drops into the
   gap the sheet gives back, between the numbers and the run. */
@media (min-width:801px) and (max-width:1100px) and (max-height:600px) {
  ${NGD} .sf-ng-sheet .sfs--compact { max-width:400px; }
  ${NGD} .sf-ng-sheet .sfs__stats { grid-template-columns:repeat(3, minmax(0, 1fr)); column-gap:18px; }
  /* A 540px-tall window pays for the bars in hull room; the six comparisons stay as numbers here. */
  ${NGD} .sf-ng-sheet .sfs__pips { display:none; }
  ${NGD} .sf-ng-sheet .sfs__meaning { display:none !important; }
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { top:50% !important; height:18% !important; }
  ${NGD} > .k-stage::before { top:65%; }
}
@media (min-width:801px) and (max-width:1100px) and (max-height:480px) {
  ${NGD} > .k-stage > :is(.k-world--stage, .k-stage__poster),
  ${NGD} > .k-stage > .orr-ng-hero-box { top:60% !important; height:19% !important; }
  ${NGD} > .k-stage::before { top:76%; }
}
/* Short narrow desktop: keep the existing page scroll and every form section, including the
   hull picker, loadout and first-flight preview. These are decisions, not decorative overflow.
   Put Back/Launch in normal flow after the complete form so the rail cannot cover an input.
   The screens layer remains the single scroll owner, which also keeps the measured yard and
   its hull choices aligned while moving through the page. */
@media (max-width:700px) and (max-height:600px) {
  ${NGD} { row-gap:16px !important; }
  ${NGD} > .sf-ng-footer { position:relative !important; bottom:auto !important; z-index:2 !important;
    margin:0 !important; padding:10px 0 12px !important;
    border-image:linear-gradient(180deg, rgb(${BONE} / .16) 0 1px, rgb(6 8 11) 1px) fill 0 / / 0 100vw !important; }
  ${NGD} .orr-stopscale .k-word,
  ${NGD} .orr-stoparc .k-word { padding-top:2px !important; padding-bottom:2px !important; }
  ${NGD} > .sf-ng-header > p { margin-top:2px !important; }
}

/* ≤380px: BACK ESC and LAUNCH are 331px side by side in a 288–324px foot, so LAUNCH ran past the right edge
   (cut off at 320): a tighter gap, ESC margin and key padding/tracking bring them to ~280px */
@media (max-width:380px) {
  ${NGD} > .sf-ng-footer.k-foot { gap:12px !important; }
  ${NGD} > .sf-ng-footer .k-word.sf-back::after { margin-left:12px !important; }
  ${NGD} > .sf-ng-footer .sf-ng-launch:has(> .orr-lampkey__word) { padding:0 22px 0 16px !important; letter-spacing:.1em !important; margin-left:auto !important; }
}

/* ── Frontend pass (2026-11-26) ─────────────────────────────────────────────────────────────────── */
/* Above 800px tall the form column no longer held its own content: it ran 39px under its scroll fade
   at 1440x900, 61px at 1600x900 and 40px at 1920x1080, so the seed's helper ("Blank is a random
   universe; a seed always deals the same…") lost its second line. The difficulty stations close from
   34px rows to 28px (the scale re-measures them; still over the 24px hit floor), the two spacer rows
   between the pilot's name and the difficulty stand as one, as between every other pair of sections,
   the spacer after the seed goes (nothing follows it but the column's own padding), and the seed's
   helper and the first-flight helper take 6px of air instead of 12. The compact band (800px and under)
   already closes them further and is left as it is. */
@media (min-width:801px) and (min-height:801px) {
  ${NGD} .orr-stopscale--y > .orr-stopscale__row > li > .k-word { min-height:28px !important; height:28px !important;
    padding-top:0 !important; padding-bottom:0 !important; align-items:center !important; }
  ${NGD} > .sf-ng-body > .orr-ng-gap + .orr-ng-gap,
  ${NGD} > .sf-ng-body > .orr-ng-gap:last-child { display:none !important; }
  ${NGD} .orr-ng-seed-field > #sf-ng-seed-desc { margin-top:6px !important; margin-bottom:4px !important; }
  ${NGD} > .sf-ng-body div > .k-words + .k-sentence { margin-top:6px !important; }
}
/* Up to 1099px tall (1440x900, 1536x864, 1800x1000): the window is shorter than 1080p with the same form
   in it, so the footnote under Back / Launch also stands 56px above the foot of the frame, not 5vw. */
@media (min-width:801px) and (min-height:801px) and (max-height:1099px) {
  ${NGD} { padding-bottom:56px !important; }
}
/* The hull's name leads the stage, a size up on the screen's title, but their cap-tops did not stand on
   one line: the hull's name began 4px lower at every size (the screen's title is set on a .95 line and
   the hull's on 1.05). At .905 both begin the same distance under the plate's top edge. */
@media (min-width:801px) {
  ${NGD} .orr-ng-caption > .sf-slot-card-title { line-height:.905 !important; }
}

/* ── The fields' own faces (audit 2026-10-24, shots new-game @1920×1080 + 1366×768) ──────────────────────────── */
/* the seed is a code (ORRERY §3.4 reserves the mono for seeds): mono face, tabular, one tracking step loose */
${NG} .orr-ng-seed {
  font-family:var(--dp-face-code, "Spline Sans Mono") !important;
  font-size:17px !important; font-weight:450 !important; letter-spacing:.09em;
  font-variant-numeric:tabular-nums; }
${NG} .orr-ng-seed::placeholder { letter-spacing:.03em; }

/* Colour-bearing rules sit under (forced-colors: none): there the system palette owns every word and the UA
   already grays disabled text. Type, spacing and hit-target rules stay global. */
@media (forced-colors: none) {
  /* a spent field reads spent (Launch dims every word via aria-disabled; the inputs kept full ink) */
  ${NG} .orr-ng-input:disabled,
  ${NG} .orr-ng-input[aria-disabled="true"] {
    color:color-mix(in srgb, ${INK} 38%, transparent) !important;
    caret-color:transparent !important; }
  ${NG} .orr-ng-input:disabled::placeholder {
    color:color-mix(in srgb, ${INK} 24%, transparent) !important; }

  /* the seed hint: the field's one correction line, in the etched label voice */
  ${NG} .orr-ng-seed-hint {
    margin:6px 0 0; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%;
    font-weight:600; font-size:12px; letter-spacing:.14em; text-transform:uppercase;
    color:color-mix(in srgb, ${INK} 66%, transparent); }
}

/* The three starter hulls are alternatives, so they stand as ONE row of choices under the hull, in a riveted tray
   of their own above the run's rail (the yard seats the row whole: yardCarousel nameRow). Seated round the ring,
   the two off the front landed on the rail's stops and read as its milestones. Keyed to the yard's seat, so every
   screen that shows the hull on its stage shows the same tray. */
${NG_ROW} {
  right:auto; bottom:auto; width:max-content !important; display:flex !important; flex-wrap:nowrap; align-items:stretch;
  transform:translateX(-50%);
  border:1px solid rgb(${BONE} / .22); border-radius:2px;
  background:linear-gradient(180deg, rgb(16 19 24 / .9), rgb(7 9 12 / .9));
  box-shadow:inset 0 1px 0 rgb(${BONE} / .06), 0 10px 26px rgb(0 0 0 / .5); }
${NG_ROW} > li {
  position:relative; transform:none; min-width:112px; padding:12px 16px !important; }
${NG_ROW} > li + li { box-shadow:inset 1px 0 0 rgb(${BONE} / .12); }
${NG_ROW} > li.is-front { background:rgb(242 185 80 / .07); }
/* a short window keeps the hull its room: the row goes by name only (the stage's sheet names the role) */
@media (max-height:600px) {
  ${NG_ROW} > li { padding:12px 14px !important; min-width:96px; }
  ${NG_ROW} > li .k-word-sub { display:none !important; }
}

/* difficulty stops: a choice is a hit target, not a caption (2px of caption padding left a ~20px target; the
   scale re-measures its stations, so the word can breathe) */
${NG} .orr-stopscale .k-word { padding:8px 6px !important; }

/* fh2 sizes audit: inset is the min glyph-to-fill edge (tools/ui-bench-controls.js collectAuditText).
   Rects at 844x390: heading glyphs top=5 against the full-screen fill top=0 (the TOP edge is the min,
   right edge is 17px clear) — push the glyphs down at short heights. Options glyphs: box top=19.2
   against its own button fill top=8 (11.2 top; left/right/bottom are 17/15/12.8) — a taller summary
   button centres the glyphs lower; horizontal padding never moved the min edge. */
${NG} .sf-ng-options__sum { min-height:48px !important; }
@media (max-height:560px) {
  ${NG} .sf-ng-header { padding-top:10px !important; }
}
/* short viewports: the shared band compresses the section gaps to 4px, which reads as one wall of type. One beat
   of air back — the foot (Back / Launch) is its own grid row, so column scroll cannot hide the primary verb. */
@media (max-height:860px) {
  ${NG} .orr-ng-gap { height:9px; }
}
`;

// The phone sheets lay the touch page (keyed on the touch flag and their own media); these rules finish the
// hull row there: the three names share one row in thirds, the wide ones (PELICAN) inside theirs.
const NG_PHONE ='html:root[data-sf-mobile="1"] body #screens > .k-screen.orr-newgame.orr-newgame';
// the phone's own static row only: where the yard seats the row (orr-yard--name-row, a tablet held landscape,
// a touch laptop) the names stand in the same tray as on a desk, not in thirds with phone gaps
const NG_PHONE_ROW = `${NG_PHONE} .orr-turntable:not(.orr-yard--name-row) > .orr-turntable__row`;
// a touch screen that lays the desk stage (a tablet held landscape, a touch laptop with the touch deck on)
const NG_TOUCH_DESK = `${NG_PHONE}:not(.${NEW_GAME_PHONE_CLASS})`;
export const NEW_GAME_PHONE_CSS = `
/* On a touch screen that lays the desk stage every key and field is a thumb target, 44px like Back, over every desk
   band's tighter rows (the phone page takes the same floor from the phone sheet). The hull tray gives back the
   height its keys gain, so the yard seats the hull exactly where it stands on a desk. */
${NG_TOUCH_DESK} .orr-ng-input,
${NG_TOUCH_DESK} :is(.orr-ng-key--small, .orr-ng-key--legend) { min-height:44px !important; }
${NG_TOUCH_DESK} .orr-stopscale--y > .orr-stopscale__row > li > .k-word { min-height:44px !important; height:44px !important; }
${NG_TOUCH_DESK} .orr-yard.orr-yard--name-row > .orr-turntable__row > li { padding-top:5px !important; padding-bottom:4px !important; }

${NG_PHONE_ROW} { gap:12px !important; justify-content:space-between !important; }
/* the chosen hull's gold dash hangs on its own key, not on the yard's top edge (the phone sheet sets the keys static) */
${NG_PHONE_ROW} > li { flex:1 1 auto !important; min-width:max-content !important; position:relative !important; }
${NG_PHONE_ROW} > li .k-word {
  font-size:clamp(14px, 4.2vw, 17px) !important; letter-spacing:.08em !important; white-space:nowrap !important; }
${NG_PHONE_ROW} > li .k-word-sub { letter-spacing:.14em !important; }
@media (orientation:landscape) and (max-height:520px) {
  ${NG_PHONE} .orr-turntable.orr-yard { grid-column:3 !important; }
  ${NG_PHONE_ROW} > li { flex:0 0 auto !important; min-width:0 !important; width:100% !important; }
  ${NG_PHONE_ROW} > li .k-word { font-size:14px !important; letter-spacing:.08em !important; }
}
/* short phone (≤380 × ≤600, e.g. 320×568): FIRST FLIGHT (Teach me / I've flown) sat on the
   sticky BACK/LAUNCH band. Add body foot-pad so the last verbs clear the foot, and tighten the
   foot pad so more of the form stays on first paint. */
@media (max-width:380px) and (max-height:600px) {
  ${NG_PHONE} > .sf-ng-body { padding-bottom:72px !important; }
  ${NG_PHONE} > .sf-ng-footer { padding-top:10px !important; padding-bottom:10px !important; }
}
`;

/** The screen's one sheet, injected once per document. */
export function injectNewGameLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, NEW_GAME_LAYOUT_CSS + NEW_GAME_PHONE_CSS);
}
