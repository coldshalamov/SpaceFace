// Popups share the pause sheet's stencil, paint, and hatch. Each owner installs this
// sheet before mounting, including when the flight HUD opens before the menus.
// Find and the dossier live inside a screen for entity delegation and focus trapping.
// Keep their controls independent of that screen's kit rows and button decorations.
import { ensureStyle } from '../kit/style.js';
import { MENU_PRINT_TOKENS, menuHatch } from './menuPrint.js';

const STYLE_ID = 'sf-menu-slip';

// The hail fan and its deck take the tokens here; commsLayouts.js sizes and seats them. The story
// decision is styled further down, after the dialog it sits beside. The speaker card takes the
// tokens only: its one sheet is ui.css.
const ROOTS = '#sf-confirm-root, .sf-find, .sf-drawerlayer, #sf-why-tip, #sf-focus-pause, #sf-world-hold, #sf-commsfan, .sf-drawer--haildeck, .sf-endgame--c, .sf-speaker';
const C = '#sf-confirm-root .sf-confirm';
// The two questions the game asks by name: the confirmation and the story decision (comms.js). They open
// with the same plate — seal, flag word, the rule that prints — so one is never the other's poor relation.
const PLATE = `:is(${C}, #ui-root .sf-endgame--c)`;
// The dialog's own verbs. The run card's toggles borrow .sf-confirm__key and keep the reading voice.
const VERB = C + ' :is(.sf-confirm__ok, .sf-confirm__cancel, .sf-confirm__keys--choices .sf-confirm__key)';
const MAGNIFIER = 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23000\' stroke-width=\'2\' stroke-linecap=\'round\'%3E%3Ccircle cx=\'11\' cy=\'11\' r=\'6.5\'/%3E%3Cpath d=\'M16 16l4.5 4.5\'/%3E%3C/svg%3E")';

export const MENU_SLIP_CSS = `
${ROOTS} {${MENU_PRINT_TOKENS}
  --slip-ink:var(--sf-pop-ink);
  --slip-hair:var(--sf-pop-hair);
  --slip-hair-hi:rgb(236 230 216 / .44);
  --slip-red:#ff624a;
  --slip-coral:#ff9a80;
  --slip-copy:rgb(245 239 223 / .86);
  --slip-drop:var(--sf-pop-drop);
  --slip-ticks:repeating-linear-gradient(90deg, rgb(247 184 61 / .5) 0 1px, transparent 1px 8px);
  --slip-key:700 14px/1.15 var(--dp-face-display, "Archivo", "SpaceFace Symbols", sans-serif);
  --sf-pop-glass:var(--slip-ink); --sf-pop-seam:var(--slip-hair); --sf-pop-shadow:var(--slip-drop);
}

/* ── The confirmation dialog ───────────────────────────────────────────────────────────────────
   A masthead (seal, flag word, hatched rule), the question in the stamp, the reading under it,
   an escapement of ticks, and the verbs. Nothing is rounded past the keycap's three pixels. */
#sf-confirm-root { background:radial-gradient(ellipse, rgb(5 6 9 / .64), rgb(5 6 9 / .36)); }
body ${C} {
  --rim:var(--menu-yellow);
  --rivet:radial-gradient(circle at 45% 38%, #e9dfc5 0 1px, #736f62 2px, #383833 3px, #090a0c 4px, transparent 5px);
  gap:0; padding:0; width:min(100%, 600px);
  border:1px solid #645c4d; border-top:4px solid var(--rim); border-radius:2px;
  background:
    var(--rivet) left 7px top 8px / 12px 12px no-repeat,
    var(--rivet) right 7px top 8px / 12px 12px no-repeat,
    var(--rivet) left 7px bottom 6px / 12px 12px no-repeat,
    var(--rivet) right 7px bottom 6px / 12px 12px no-repeat,
    linear-gradient(108deg,#252729,#101417 44%,#18191a);
  box-shadow:inset 0 1px #fff3,inset 0 -4px #06080a,0 8px 0 -2px #080a0b,0 18px 46px #000b;
  color:var(--menu-bone); font-family:var(--menu-type); }
body ${C}.sf-confirm--danger { --rim:var(--slip-red); }
body ${PLATE} .sf-confirm__head {
  display:flex; align-items:center; gap:12px; padding:10px 28px 9px; margin:0;
  border-bottom:1px solid var(--slip-hair); color:var(--menu-yellow); }
body ${C}.sf-confirm--danger .sf-confirm__head { color:var(--slip-red); }
/* the produced clearance mark (assets/ui/orrery/clearance-marks.svg) keeps its own colours */
body ${PLATE} .sf-confirm__head::before { content:""; flex:none; width:28px; height:28px; margin:0;
  background:var(--sf-pop-seal) center / contain no-repeat; }
body ${C}.sf-confirm--danger .sf-confirm__head::before { background-image:var(--sf-pop-interlock); }
/* the rule prints from the flag word outward as the dialog rises: once per open, never on focus */
body ${PLATE} .sf-confirm__head::after { content:""; flex:1; height:8px; background:${menuHatch('currentColor')}; transform-origin:left center; }
html:not(.sf-reduce-motion) body ${PLATE} .sf-confirm__head::after { animation:sf-slip-rule 280ms var(--dp-ease-settle, ease-out) 60ms both; }
@keyframes sf-slip-rule { from { transform:scaleX(0); } to { transform:scaleX(1); } }
body ${PLATE} .sf-confirm__flag {
  margin:0; padding:0; font:500 14px/1.3 var(--menu-code); letter-spacing:.08em; text-transform:uppercase;
  color:inherit; }
body ${C} .sf-confirm__title {
  margin:24px 28px 0; font:800 calc(clamp(28px, 3.6vh, 38px) * var(--sf-text-scale, 1))/1.1 var(--menu-stamp); font-variation-settings:normal;
  letter-spacing:.005em; text-transform:uppercase; color:var(--menu-bone); text-shadow:none; text-wrap:balance; }
body ${C} .sf-confirm__body {
  margin:10px 28px 0; font:450 max(17px, var(--dp-fs-body, 17px))/1.5 var(--menu-type); letter-spacing:0; color:var(--slip-copy); }
/* the loss statement: a red rail and the words, nothing boxed */
body ${C} .sf-confirm__note {
  margin:16px 28px 0; padding:2px 0 2px 14px; border:0; border-left:2px solid var(--slip-red);
  font:450 15px/1.5 var(--menu-type); color:#ffb9ad; background:none; }
body ${C} .sf-confirm__keys {
  position:relative; display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:10px 12px;
  margin:24px 0 0; padding:18px 28px 20px; border:0; }
body ${C} .sf-confirm__keys::before {
  content:""; position:absolute; left:28px; right:28px; top:0; height:6px; background:var(--slip-ticks); }
body ${C} .sf-confirm__keys--choices { flex-direction:column; align-items:stretch; justify-content:flex-start; gap:4px; }
body ${C} .sf-confirm__key {
  position:relative; box-sizing:border-box; min-height:44px; padding:0 18px; gap:10px;
  border-radius:3px; color:var(--menu-bone); background:none; border:1px solid var(--slip-hair-hi); box-shadow:none;
  font:500 14px/1.3 var(--menu-type); letter-spacing:0; text-transform:none; text-shadow:none;
  transition:border-color 90ms ease-out, filter 90ms ease-out;
  transform:none; }
/* the verbs are the printed family's keys: the display face at the reading's weight, the words as authored */
body ${VERB} { justify-content:center; text-align:center; white-space:normal; font:var(--slip-key); letter-spacing:.01em; }
body ${C} .sf-confirm__keys--choices .sf-confirm__key { width:100%; min-height:48px; justify-content:flex-start; text-align:left; }
body ${C} .sf-confirm__key:is(:hover, :focus-visible) {
  color:#fff; border-color:rgb(236 230 216 / .85); background-color:rgb(236 230 216 / .07); transform:none; box-shadow:none; }
body ${C} .sf-confirm__key:active { transform:translateY(1px); box-shadow:none; }
body ${C} .sf-confirm__key[disabled] { opacity:.45; cursor:not-allowed; }
/* Wagers use the same buttons as the verbs. Keep the check and name together. */
body ${C} .sf-swarm-card__body { display:grid; gap:12px; margin:18px 28px 0; }
body ${C} .sf-swarm-card__threats {
  display:grid; gap:8px; grid-template-columns:repeat(auto-fit, minmax(min(100%, 166px), 1fr)); }
body ${C} .sf-swarm-card__total { margin:0; font-size:15px; }
body ${C} .sf-swarm-card__threat {
  display:flex; flex-direction:column; align-items:stretch; justify-content:flex-start; text-align:left;
  padding:12px; gap:6px; border-color:var(--slip-hair); background:rgb(236 230 216 / .035); }
body ${C} .sf-swarm-card__threat-head { display:flex; gap:8px; font-weight:650; }
body ${C} .sf-swarm-card__threat-sub { font:400 14px/1.4 var(--menu-type); color:var(--slip-copy); }
body ${C} .sf-swarm-card__threat-head::before {
  content:""; flex:none; width:13px; height:13px; margin-top:2px; border-radius:2px; border:1px solid currentColor; }
body ${C} .sf-swarm-card__threat[aria-checked="true"] {
  color:var(--menu-yellow); border-color:rgb(247 184 61 / .72); background:rgb(247 184 61 / .08); }
body ${C} .sf-swarm-card__threat[aria-checked="true"] .sf-swarm-card__threat-head::before {
  content:"✓"; background:var(--menu-yellow); border-color:var(--menu-yellow); color:var(--menu-ink);
  text-align:center; font:bold 14px/1 var(--dp-face-read, "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif); }
body ${C} .sf-swarm-card__threat:is(:hover, :focus-visible) { border-color:var(--menu-yellow); }
body ${C}:has(.sf-swarm-card__body) { width:min(100%, 704px); }
body ${C} .sf-confirm__keys { flex:none; }
@media (max-height:560px), (max-width:540px) {
  body ${C} .sf-confirm__head { padding:6px 24px; }
  body ${C} :is(.sf-confirm__title, .sf-confirm__body, .sf-swarm-card__body, .sf-confirm__note) { margin-inline:16px; }
  body ${C} .sf-confirm__title { margin-top:14px; }
  body ${C} .sf-confirm__keys { margin-top:16px; padding:14px 24px 18px 16px; }
  body ${C} .sf-confirm__keys::before { left:16px; right:16px; }
}
body ${C} :is(.sf-confirm__key--lamp, .sf-confirm__key--hazard, .sf-confirm__keys--choices .sf-confirm__key) { padding-inline:30px; }
/* Use independent rows. The width of the action group and the optional
   dares must never determine how many letters fit beside the heading. */
@media (max-height:560px) and (min-width:540px) {
  body ${C}:has(.sf-swarm-card__body) {
    width:min(100%, 900px); display:flex; flex-direction:column; align-items:stretch;
    gap:8px; padding:12px 18px; overflow-y:auto; }
  body ${C}:has(.sf-swarm-card__body) > * { flex:none; min-width:0; margin:0; }
  body ${C}:has(.sf-swarm-card__body) .sf-confirm__head,
  body ${C}:has(.sf-swarm-card__body) .sf-confirm__keys::before { display:none; }
  body ${C}:has(.sf-swarm-card__body) .sf-confirm__title { font-size:calc(23px * var(--sf-text-scale, 1)); }
  body ${C}:has(.sf-swarm-card__body) > .sf-confirm__body { font-size:15px; line-height:1.25; }
  body ${C} .sf-swarm-card__threats { grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
  body ${C} .sf-swarm-card__threat { min-width:0; padding:8px 10px; gap:4px; }
  body ${C} .sf-swarm-card__threat-sub { line-height:1.22; }
  body ${C}:has(.sf-swarm-card__body) > .sf-swarm-card__body {
    flex:1 1 auto; min-height:96px; overflow-y:auto; overscroll-behavior:contain;
    padding:6px; margin:-4px -6px; scroll-padding:6px; scrollbar-width:thin; scrollbar-color:#efb54e #17222c; }
  body ${C} .sf-swarm-card__dares > p { margin:2px 0 6px; color:var(--menu-yellow); }
  body ${C}:has(.sf-swarm-card__body) .sf-confirm__keys { padding:6px 0 0; border-top:1px solid var(--slip-hair); }
  body ${C}:has(.sf-swarm-card__body) .sf-confirm__keys .sf-confirm__key { min-height:44px; padding-block:6px; }
}
/* Keep the label readable during focus changes. Swap the entire stroke with its ink. */
body ${C} .sf-confirm__key--lamp {
  color:var(--menu-ink); border-color:transparent;
  background:var(--menu-swipe) left center / 100% 100% no-repeat; }
body ${C} .sf-confirm__key--lamp:is(:hover, :focus-visible) { color:var(--menu-ink); border-color:transparent; background-color:transparent; filter:brightness(1.08); }
/* a destructive verb: coral with a red rule at rest; the red pass arrives only with intent */
body ${C} .sf-confirm__key--hazard { color:var(--slip-coral); border-color:rgb(255 98 74 / .6); box-shadow:inset 0 -2px 0 var(--slip-red); }
body ${C} .sf-confirm__key--hazard:is(:hover, :focus-visible) {
  color:var(--menu-ink); border-color:transparent; background:var(--menu-swipe-hazard) left center / 100% 100% no-repeat; box-shadow:none; }
/* a ladder of choices: the focused row is the painted one, as on the sheet */
body ${C} .sf-confirm__keys--choices .sf-confirm__key { border-color:var(--slip-hair); }
body ${C} .sf-confirm__keys--choices .sf-confirm__key:is(:hover, :focus-visible) {
  color:var(--menu-ink); border-color:transparent; background:var(--menu-swipe) left center / 100% 100% no-repeat; }
/* the Esc legend is a printed keycap: the code face in a hairline, the colour of its key */
body ${C} .sf-confirm__kbd {
  display:inline-grid; place-items:center; box-sizing:border-box; min-width:2em; min-height:1.55em; padding:.12em .5em;
  font:500 14px/1 var(--menu-code); letter-spacing:0; text-transform:uppercase; text-shadow:none;
  color:inherit; background:none; border:1px solid currentColor; border-radius:3px; box-shadow:none; opacity:.82; }
body ${C} .sf-confirm__key:is(:hover, :focus-visible) .sf-confirm__kbd { color:inherit; background:none; }
/* the hold ring reads on ink and on paint alike: bone for what is done, a grey rule for what is left */
body ${C} [data-hold] .dp-holdring {
  background:conic-gradient(var(--menu-bone) calc(var(--sf-hold-p, 0) * 360deg), rgb(236 230 216 / .38) 0); }
/* one ring per key, clear of its edge: the lamp on a quiet key, bone on a painted one */
body ${C} .sf-confirm__key:focus-visible, html.sf-gamepad-focus ${C} .sf-confirm__key:focus {
  outline:2px solid var(--menu-yellow) !important; outline-offset:3px !important; }
body ${C} :is(.sf-confirm__key--lamp, .sf-confirm__key--hazard):focus-visible,
body ${C} .sf-confirm__keys--choices .sf-confirm__key:focus-visible { outline-color:var(--menu-bone) !important; }

/* ── The story decision (comms.js) ─────────────────────────────────────────────────────────────
   The dialog's sibling outside #screens: the same plate (masthead, field, crown and drop), the question
   in the stamp, the reading under it, an escapement of ticks, and the verbs right-aligned with the way
   forward painted. */
#ui-root .sf-endgame--c { background:rgb(5 6 9 / .88); }
#ui-root .sf-endgame--c .sf-endgame__panel--c {
  display:flex; flex-direction:column; gap:0; box-sizing:border-box; width:min(calc(100% - 24px), 560px); padding:0; overflow-y:auto;
  border:1px solid var(--slip-hair); border-top:2px solid var(--menu-yellow); border-radius:3px;
  background:var(--slip-ink); box-shadow:var(--slip-drop); color:var(--menu-bone); text-align:left; font-family:var(--menu-type); }
#ui-root .sf-endgame--c .sf-endgame__c-prompt {
  margin:24px 28px 0; font:800 clamp(26px, 3.4vh, 36px)/1.12 var(--menu-stamp); letter-spacing:0; color:var(--menu-bone); text-wrap:balance; }
#ui-root .sf-endgame--c .sf-endgame__c-hint { margin:10px 28px 0; font:450 17px/1.5 var(--menu-type); color:var(--slip-copy); }
#ui-root .sf-endgame--c .sf-endgame__c-actions { position:relative; display:flex; flex-wrap:wrap; justify-content:flex-end; gap:10px;
  margin:24px 0 0; padding:18px 28px 20px; border:0; }
#ui-root .sf-endgame--c .sf-endgame__c-actions::before { content:""; position:absolute; left:28px; right:28px; top:0; height:6px; background:var(--slip-ticks); }
#ui-root .sf-endgame--c .sf-endgame__c-actions button {
  min-height:44px; padding:0 20px; border-radius:3px; border:1px solid var(--slip-hair-hi); background:none; box-shadow:none;
  color:var(--menu-bone); font:500 14px/1.15 var(--menu-type); font-variation-settings:normal; font-stretch:normal;
  letter-spacing:0; text-transform:none; text-shadow:none; cursor:pointer; }
#ui-root .sf-endgame--c .sf-endgame__c-actions button:is(:hover, :focus-visible) { color:#fff; border-color:rgb(236 230 216 / .85); background:rgb(236 230 216 / .07); }
#ui-root .sf-endgame--c .sf-endgame__c-actions .sf-endgame__c-yes {
  color:var(--menu-ink); border-color:transparent; padding-inline:30px;
  background:var(--menu-swipe) left center / 100% 100% no-repeat; font:var(--slip-key); }
#ui-root .sf-endgame--c .sf-endgame__c-actions .sf-endgame__c-yes:is(:hover, :focus-visible) { color:var(--menu-ink); border-color:transparent; background-color:transparent; filter:brightness(1.08); }
#ui-root .sf-endgame--c .sf-endgame__c-actions button:focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:3px !important; }
#ui-root .sf-endgame--c .sf-endgame__c-actions .sf-endgame__c-yes:focus-visible { outline-color:var(--menu-bone) !important; }
/* ── The find palette ──────────────────────────────────────────────────────────────────────────
   A listening field on a lit rail, a ladder of doors on the Hand's rail, a legend of printed keys. */
body .sf-find { box-sizing:border-box; padding-block:clamp(16px, 15vh, 190px) 16px; }
body .sf-find:has(.sf-find__letters) { padding-top:clamp(16px, 6vh, 90px); }
body .sf-find .sf-find__letters { display:grid; grid-template-columns:repeat(10,minmax(0,1fr)); gap:4px; padding:12px; }
body .sf-find .sf-find__letter { min-height:38px; padding:0; border:1px solid var(--slip-hair); border-radius:3px;
  background:none; color:var(--menu-bone); font:600 14px/1 var(--menu-code); cursor:pointer; }
body .sf-find .sf-find__letter:nth-last-child(-n+2) { grid-column:span 2; }
body .sf-find .sf-find__letter:hover { color:var(--menu-yellow); border-color:var(--menu-yellow); }
body .sf-find .sf-find__letter:focus { color:var(--menu-ink); background:var(--menu-yellow); }
body .sf-find .sf-find__pane {
  border:1px solid var(--slip-hair); border-top:2px solid var(--dp-phos, #dfeeff); border-radius:3px;
  background:var(--slip-ink); box-shadow:var(--slip-drop); }
body .sf-find .sf-find__field { padding:4px 14px 4px 22px; gap:14px; border-bottom:1px solid var(--slip-hair); }
body .sf-find .sf-find__field::before { width:20px; height:20px; background:var(--menu-yellow);
  -webkit-mask:${MAGNIFIER} center / contain no-repeat; mask:${MAGNIFIER} center / contain no-repeat; }
body .sf-find .sf-find__field:focus-within { border-bottom-color:rgb(247 184 61 / .55); }
/* the field answers focus with its lit rail; the console standard's amber rectangle stays off it */
html body #screens .sf-find input.sf-find__input:focus-visible { outline:none !important; }
body .sf-find .sf-find__field input.sf-find__input {
  padding:14px 0; font:500 20px/1.2 var(--menu-type); letter-spacing:0; color:var(--menu-bone); caret-color:var(--menu-yellow); }
body .sf-find input.sf-find__input::placeholder { color:rgb(245 239 223 / .5); opacity:1; }
body .sf-find .sf-find__dismiss {
  width:40px; height:40px; border:1px solid var(--slip-hair-hi); border-radius:3px; background:none; color:var(--menu-bone); }
body .sf-find .sf-find__dismiss:is(:hover, :focus-visible) { color:var(--menu-yellow); border-color:var(--menu-yellow); background:rgb(247 184 61 / .08); }
body .sf-find .sf-find__dismiss:focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:2px !important; }
body .sf-find .sf-find__pane .sf-find__results { display:grid; gap:0; padding:8px 0; background:none; }
body .sf-find .sf-find__pane .sf-find__results:empty { display:none; }
body .sf-find .sf-find__row {
  display:grid; grid-template-columns:7.5em minmax(0, 1fr) minmax(0, auto); column-gap:14px; align-items:baseline;
  position:relative; width:100%; box-sizing:border-box;
  min-height:48px; padding:12px 22px 12px 50px; margin:0; border:0; border-radius:0;
  color:rgb(245 239 223 / .78); background:none; box-shadow:none; outline:none; text-transform:none; letter-spacing:0;
  font:500 15px/1.3 var(--menu-type); text-align:left; cursor:pointer; }
/* the chosen row: a beam out of the ladder's leading edge and the amber bead at its end (the Hand) */
body .sf-find .sf-find__row::before {
  content:""; position:absolute; left:33px; top:50%; width:6px; height:6px; margin-top:-3px; border-radius:50%;
  background:var(--menu-yellow); box-shadow:0 0 6px 1px rgb(247 184 61 / .45); transform:scale(0); transition:none; }
/* the bead seats the way the beam draws: one overshoot, the same beat */
html:not(.sf-reduce-motion) body .sf-find .sf-find__row::before { transition:transform 200ms var(--dp-ease-snap, ease); }
body .sf-find .sf-find__row::after {
  content:""; position:absolute; left:18px; top:50%; width:16px; height:2px; margin-top:-1px;
  background:linear-gradient(90deg, var(--menu-yellow), var(--menu-yellow) 3px, rgb(247 184 61 / .55) 3px);
  transform:scaleX(0); transform-origin:left center; transition:transform 200ms var(--dp-ease-snap, ease); }
body .sf-find :is(.sf-find__row--sel, .sf-find__row:hover, .sf-find__row:focus-visible) {
  color:var(--menu-bone); background:linear-gradient(90deg, rgb(247 184 61 / .09), transparent 72%); box-shadow:none; }
body .sf-find :is(.sf-find__row--sel, .sf-find__row:hover, .sf-find__row:focus-visible)::before { transform:scale(1); }
body .sf-find :is(.sf-find__row--sel, .sf-find__row:hover, .sf-find__row:focus-visible)::after { transform:scaleX(1); }
body .sf-find .sf-find__kind {
  font:500 14px/1.3 var(--menu-code); letter-spacing:0; text-transform:none; color:rgb(223 238 255 / .82); }
body .sf-find :is(.sf-find__row--sel, .sf-find__row:hover, .sf-find__row:focus-visible) .sf-find__kind { color:var(--dp-phos, #dfeeff); }
body .sf-find .sf-find__name { font:600 15px/1.3 var(--menu-type); letter-spacing:0; white-space:normal; overflow-wrap:anywhere; }
body .sf-find .sf-find__detail { font:400 14px/1.3 var(--menu-type); letter-spacing:0; color:rgb(245 239 223 / .62); white-space:normal; overflow-wrap:anywhere; }
body .sf-find .sf-find__empty { padding:18px 22px 18px 50px; font:450 15px/1.5 var(--menu-type); letter-spacing:0; color:rgb(245 239 223 / .68); }
body .sf-find .sf-find__pane .sf-find__hint {
  display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; padding:12px 22px 13px 24px;
  border-top:1px solid var(--slip-hair); background:none;
  font:450 14px/1.3 var(--menu-type); letter-spacing:0; text-transform:none; color:rgb(245 239 223 / .7); }
body .sf-find .sf-find__kbd {
  display:inline-grid; place-items:center; box-sizing:border-box; min-height:24px; padding:3px 7px;
  font:500 14px/1 var(--menu-code); letter-spacing:0;
  color:var(--menu-bone); background:none; border:1px solid var(--slip-hair-hi); border-radius:3px; }
body .sf-find .sf-find__hint > span { margin-right:10px; }
@media (max-width: 540px) {
  body .sf-find { padding-top:14px; }
  body .sf-find .sf-find__row { grid-template-columns:5.5em minmax(0, 1fr); padding:10px 12px 10px 46px; gap:3px 10px; }
  body .sf-find .sf-find__detail { grid-column:2; }
  body .sf-find .sf-find__pane .sf-find__hint { padding:10px 12px; gap:5px; }
  body .sf-find .sf-find__hint > span { margin-right:2px; }
  body .sf-find .sf-find__letters { grid-template-columns:repeat(6,minmax(0,1fr)); }
  body .sf-find .sf-find__letters .sf-find__letter:nth-last-child(-n+2) { grid-column:span 3; }
  body .sf-find .sf-find__field { padding:4px 10px 4px 16px; }
}

/* ── The dossier sheet ─────────────────────────────────────────────────────────────────────────
   A record: its crest in the stamp, its facts ruled, its doors on a ladder, one painted verb. */
body .sf-drawerlayer > .sf-drawer--entity {
  border:1px solid var(--slip-hair); border-top:2px solid var(--dp-phos, #dfeeff); border-radius:3px;
  background:var(--slip-ink); box-shadow:var(--slip-drop); color:var(--menu-bone); font-family:var(--menu-type); }
body .sf-drawer--entity .sf-drawer__kicker {
  gap:12px; color:var(--menu-yellow); font:500 14px/1.3 var(--menu-code); letter-spacing:0; text-transform:none; }
body .sf-drawer--entity .sf-drawer__kicker::before { width:28px; height:28px; }
body .sf-drawer--entity .sf-drawer__title {
  font:800 clamp(30px, 2.6vw, 42px)/1.04 var(--menu-stamp); font-variation-settings:normal;
  letter-spacing:.005em; text-transform:none; color:var(--menu-bone); }
body .sf-drawer--entity :is(.sf-tile__k, .sf-deck__label, .sf-drawer__details-summary) {
  font:500 14px/1.3 var(--menu-code); letter-spacing:0 !important; text-transform:none !important; color:rgb(245 239 223 / .66); }
body .sf-drawer--entity :is(.sf-tile__k, .sf-deck__label) { min-height:0; }
body .sf-drawer--entity .sf-tile__v { font:500 16px/1.3 var(--menu-type); letter-spacing:0; color:var(--menu-bone); }
body .sf-drawer--entity .sf-tile--data .sf-tile__v { font:500 22px/1.15 var(--menu-code); letter-spacing:0; }
body .sf-drawer--entity .sf-drawer__prose { font:450 15px/1.55 var(--menu-type); letter-spacing:0 !important; color:var(--slip-copy); }
body .sf-drawer--entity .sf-entity-link--row { font-size:16px; letter-spacing:0 !important; color:var(--menu-bone); }
body .sf-drawer--entity .sf-drawer__x {
  width:36px; height:36px; color:var(--menu-bone); border:1px solid var(--slip-hair-hi); border-radius:3px; }
body .sf-drawer--entity .sf-drawer__x:is(:hover, :focus-visible) { color:var(--menu-yellow); border-color:var(--menu-yellow); background:rgb(247 184 61 / .08); }
/* A dossier is a field record. Keep a single reading axis across facts,
   intel and related contacts, with independent room for the dismissal key. */
body .sf-drawerlayer > .sf-drawer--entity {
  border-radius:0; border-color:#455665; border-top:3px solid #ffbe46;
  background:linear-gradient(154deg,#1d303c 0,#101b24 26%,#0b1219 68%); }
body .sf-drawer--entity .sf-drawer__crest.has-seal {
  display:grid; grid-template-columns:auto minmax(0,1fr); grid-template-rows:auto auto;
  gap:5px 18px; align-items:center; padding-right:36px; padding-bottom:18px; }
body .sf-drawer--entity .sf-drawer__seal {
  grid-column:1; grid-row:1 / 3; display:block; width:clamp(72px,8vw,112px); height:auto; aspect-ratio:1;
  filter:drop-shadow(0 3px 3px #0009); }
body .sf-drawer--entity .has-seal .sf-drawer__kicker::before { display:none; }
body .sf-drawer--entity .has-seal .sf-drawer__kicker { align-self:end; margin:0; }
body .sf-drawer--entity .has-seal .sf-drawer__title { align-self:start; margin:0; line-height:1; }
body .sf-drawer--entity .sf-drawer__deck > .sf-deck,
body .sf-drawer--entity .sf-drawer__stage > .sf-deck {
  display:grid; grid-template-columns:minmax(105px,30%) minmax(0,1fr); gap:16px;
  align-items:baseline; border-top:1px solid #94b3ca38; margin:0; padding:12px 0; }
body .sf-drawer--entity .sf-deck .sf-deck__label {
  margin:0; padding:0; color:#a5bdcc; font:600 14px/1.3 var(--menu-type); letter-spacing:.01em; }
body .sf-drawer--entity .sf-deck .sf-drawer__prose { margin:0; line-height:1.4; }
body .sf-drawer--entity .sf-drawer__stage { margin-top:0; }
body .sf-drawer--entity .sf-drawer__links .sf-entity-link--row {
  min-height:38px; padding:6px 26px 6px 9px; border-left:2px solid #4c6474; text-align:left;
  background:#25394966; margin:2px 0; color:#eef4f4; }
body .sf-drawer--entity .sf-drawer__links .sf-entity-link--row:is(:focus-visible,:hover) {
  background:#ffbc40; border-color:#fff0d1; color:#0b1216; }
body .sf-drawer--entity .sf-drawer__links .sf-entity-link--row::after { opacity:1; }
@media (min-width:560px) and (max-height:540px) {
  body .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__apron {
    display:flex !important; flex-wrap:wrap; gap:8px; padding:6px; margin:4px 12px 0; }
  body .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__apron > .sf-drawer__verb {
    flex:0 1 auto !important; width:auto !important; min-width:0; padding-inline:14px; min-height:44px; }
  body .sf-drawerlayer > .sf-drawer--entity > .sf-drawer__deck { padding-top:10px; }
  body .sf-drawer--entity .sf-drawer__deck > .sf-drawer__facts:has(> .sf-tile:only-child) .sf-tile {
    display:grid; grid-template-columns:minmax(105px,30%) minmax(0,1fr); align-items:baseline; gap:16px; }
}
@media (max-height:540px) {
  body .sf-drawer--entity .sf-drawer__crest.has-seal { padding-bottom:8px; gap:2px 12px; }
  body .sf-drawer--entity .sf-drawer__seal { width:56px; }
  body .sf-drawer--entity .sf-drawer__deck > .sf-deck,
  body .sf-drawer--entity .sf-drawer__stage > .sf-deck { padding:7px 0; }
}
@media (max-width:460px) {
  body .sf-drawer--entity .sf-drawer__deck > .sf-deck,
  body .sf-drawer--entity .sf-drawer__stage > .sf-deck { grid-template-columns:1fr; gap:4px; }
  body .sf-drawer--entity .sf-drawer__seal { width:54px; }
}
/* verbs: the first is the painted one; the rest are hairline keys in the reading voice */
body .sf-drawer--entity .sf-drawer__verb {
  min-height:44px; padding:0 18px; border-radius:3px; box-shadow:none;
  font:600 14px/1.2 var(--menu-type); letter-spacing:0; text-transform:none;
  color:var(--menu-bone); background:none; border:1px solid var(--slip-hair-hi);
  transition:color 90ms ease-out, border-color 90ms ease-out, background-color 90ms ease-out, filter 90ms ease-out; }
body .sf-drawer--entity .sf-drawer__verb::after { box-shadow:none !important; background:none !important; }
body .sf-drawer--entity .sf-drawer__verb--quiet:is(:hover, :focus-visible) {
  color:#fff; border-color:rgb(236 230 216 / .85); background:rgb(236 230 216 / .07); box-shadow:none; }
body .sf-drawer--entity .sf-drawer__verb:not(.sf-drawer__verb--quiet) {
  padding-inline:30px; border-color:transparent; font:var(--slip-key); letter-spacing:.01em;
  color:var(--menu-ink); background:var(--menu-swipe) left center / 100% 100% no-repeat; }
body .sf-drawer--entity .sf-drawer__verb:not(.sf-drawer__verb--quiet):is(:hover, :focus-visible) {
  color:var(--menu-ink); background-color:transparent; box-shadow:none; filter:brightness(1.08); }
body .sf-drawer--entity .sf-drawer__verb:active { transform:translateY(1px); }
body .sf-drawer--entity .sf-drawer__verb:disabled { opacity:.45; }
body .sf-drawer--entity .sf-drawer__verb:focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:3px !important; border-radius:3px; }
body .sf-drawer--entity .sf-drawer__verb:not(.sf-drawer__verb--quiet):focus-visible { outline-color:var(--menu-bone) !important; }

/* ── The why-tip ─────────────────────────────────────────────────────────────────────────────── */
body #sf-why-tip {
  padding:11px 14px; border:1px solid var(--slip-hair); border-left:2px solid var(--menu-yellow); border-radius:3px;
  background:var(--slip-ink); box-shadow:var(--slip-drop); text-shadow:none;
  font:450 14px/1.5 var(--menu-type); letter-spacing:0; color:var(--slip-copy); }

/* ── The two hold plates ───────────────────────────────────────────────────────────────────────
   The focus-loss hold is the pause sheet's quiet sibling: the stamp, the spray tag, the reason.
   A stale world picture is a stall, not a pause: the word and an escapement that keeps ticking. */
#sf-focus-pause, #sf-world-hold {
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px; padding:24px;
  color:var(--menu-bone); text-align:center; font-family:var(--menu-type); pointer-events:none; user-select:none; }
#sf-focus-pause { pointer-events:auto; cursor:default; }
#sf-focus-pause > :first-child {
  display:flex; align-items:center; gap:.22em;
  font:800 clamp(40px, 8vh, 84px)/1 var(--menu-stamp); letter-spacing:-.01em; text-transform:uppercase; color:var(--menu-bone); }
#sf-focus-pause > :first-child::after {
  content:""; width:.78em; height:.78em; margin-block:-.04em; background:var(--menu-yellow);
  -webkit-mask:var(--menu-tag) center / contain no-repeat; mask:var(--menu-tag) center / contain no-repeat;
  transform:rotate(13deg); }
#sf-focus-pause > :last-child {
  max-width:46ch; padding:0 24px; font:450 clamp(15px, 2vh, 19px)/1.5 var(--menu-type); letter-spacing:0; color:var(--slip-copy); text-wrap:balance; }
/* The word is the plate's own text node (the flight tests stub this plate as a bare object, so it
   builds no child element): the stamp is set on the plate and the text inherits it, and the
   escapement that keeps ticking is the plate's ::after. */
#sf-world-hold {
  background:radial-gradient(60% 50% at 50% 50%, rgb(6 10 13 / .72), rgb(6 10 13 / .26) 70%, rgb(6 10 13 / 0));
  font:800 clamp(22px, 3.4vh, 34px)/1 var(--menu-stamp); letter-spacing:.04em; text-transform:uppercase; color:var(--menu-bone); }
#sf-world-hold::after {
  content:""; width:144px; height:8px;
  /* a lamp band sweeping a row of resting ticks, both cut to the same escapement */
  background:
    linear-gradient(90deg, transparent 0 36%, var(--menu-yellow) 50%, transparent 64% 100%) 100% 0 / 300% 100% no-repeat,
    repeating-linear-gradient(90deg, rgb(247 184 61 / .34) 0 2px, transparent 2px 12px) 0 0 / 100% 100% no-repeat;
  -webkit-mask:repeating-linear-gradient(90deg, #000 0 2px, transparent 2px 12px);
  mask:repeating-linear-gradient(90deg, #000 0 2px, transparent 2px 12px); }
html:not(.sf-reduce-motion) #sf-world-hold::after { animation:sf-hold-escapement 1100ms linear infinite; }
@keyframes sf-hold-escapement { from { background-position:100% 0, 0 0; } to { background-position:0 0, 0 0; } }
html.sf-reduce-motion #sf-world-hold::after { animation:none; }

@media (any-pointer:coarse) {
  body .sf-drawer--entity .sf-drawer__x, body .sf-find .sf-find__dismiss { width:44px; height:44px; }
  body .sf-drawer--entity .sf-entity-link--row { min-height:44px; }
  body ${C} .sf-confirm__kbd { display:none; }
}
html.sf-reduce-motion body ${C} .sf-confirm__key, html.sf-reduce-motion body .sf-find .sf-find__row::after,
html.sf-reduce-motion body .sf-drawer--entity .sf-drawer__verb { transition:none; }
html.sf-reduce-motion body ${C} .sf-confirm__key:active,
html.sf-reduce-motion body .sf-drawer--entity .sf-drawer__verb:active { transform:none; }

/* ── The guest rule ─────────────────────────────────────────────────────────────────────────────
   A palette opened on a screen is a guest in that screen's DOM (it mounts there so its rows can
   open dossiers), and screen sheets reach every button and every [aria-selected] inside it — the
   station's with ids stacked on ids and !important. A layered !important outranks every unlayered
   one whatever its specificity, so these few declarations settle the palette's own box, outline and
   case without a stacking war. Only properties a screen sheet contests live here. */
@layer sf-slip-guest {
  html body #screens .sf-find .sf-find__row {
    outline:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; background:none !important; }
  html body #screens .sf-find :is(.sf-find__row--sel, .sf-find__row:hover, .sf-find__row:focus-visible) {
    background:linear-gradient(90deg, rgb(247 184 61 / .09), transparent 72%) !important; }
  html body #screens .sf-find .sf-find__row:focus-visible, html.sf-gamepad-focus #screens .sf-find .sf-find__row:focus { outline:2px solid var(--menu-yellow) !important; outline-offset:-2px !important; }
  html body #screens .sf-find input.sf-find__input:focus-visible { outline:none !important; }
  html body #screens .sf-find .sf-find__pane { border-radius:3px !important; }
  html body #screens .sf-find :is(.sf-find__kind, .sf-find__name, .sf-find__detail, .sf-find__hint, .sf-find__empty) {
    text-transform:none !important; letter-spacing:0 !important; }
  html body #screens .sf-drawer--entity :is(.sf-drawer__verb, .sf-drawer__x) { border-radius:3px !important; }
  #screens .sf-drawer--entity :is(.sf-entity-link--row, .sf-drawer__verb, .sf-drawer__x):focus-visible,
  html.sf-gamepad-focus #screens .sf-drawer--entity :is(.sf-entity-link--row, .sf-drawer__verb, .sf-drawer__x):focus {
    outline:2px solid var(--menu-yellow) !important; outline-offset:2px !important; }
  @media (forced-colors:active) {
    #screens .sf-find .sf-find__row:is(:focus, .sf-find__row--sel) { outline:2px solid Highlight !important; outline-offset:-2px !important; }
    html body #screens .sf-find input.sf-find__input:focus-visible { outline:2px solid Highlight !important; }
  }
}

@media (forced-colors: active) {
  body ${C} .sf-confirm__key--lamp, body ${C} .sf-confirm__keys--choices .sf-confirm__key:focus-visible,
  body ${C} .sf-confirm__key--hazard:is(:hover, :focus-visible),
  body .sf-drawer--entity .sf-drawer__verb:not(.sf-drawer__verb--quiet) { background:Highlight; color:HighlightText; }
  body ${C} .sf-confirm__key--hazard:not(:is(:hover, :focus-visible)) { color:ButtonText; }
  #sf-focus-pause > :first-child::after, #sf-world-hold::after { display:none; }
  #ui-root .sf-endgame--c .sf-endgame__c-actions .sf-endgame__c-yes { background:Highlight; color:HighlightText; }
}
`;

/** Idempotent injection — the popup owners and both hold plates call it before they build. */
export function injectMenuSlip(doc = globalThis.document) {
  ensureStyle(doc, STYLE_ID, MENU_SLIP_CSS);
}
