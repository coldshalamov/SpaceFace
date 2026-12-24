// Flight contact actions and their contact header. The look is the printed slip (menuSlip.js): the
// tokens come from it, this sheet sizes and seats the fan and the contact deck.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { injectMenuSlip } from './menuSlip.js';

const STYLE_ID = 'sf-orrery-comms';
const F = 'html body #sf-commsfan';
const D = 'html body .sf-drawer--haildeck';

const buildStyles = () => `
${F} { box-sizing:border-box; width:min(380px,calc(100vw - 32px));
  /* Above the flight vitals at desktop heights. Short screens centre it below. */
  bottom:max(270px, 28vh); max-height:calc(95dvh - 270px);
  padding:0; isolation:isolate; overflow:hidden; pointer-events:auto;
  border:1px solid var(--slip-hair) !important; border-radius:3px !important;
  border-top:2px solid var(--menu-yellow) !important;
  background:var(--slip-ink) !important; box-shadow:var(--slip-drop) !important;
  clip-path:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important;
  color:var(--menu-bone); font-family:var(--menu-type); }
/* Contact details replace the fan until Back. Otherwise its foreground
   actions obscure the first column of the contact at laptop widths. */
${F}[hidden], ${F}[inert], ${D}[inert] { display:none !important; }
${F}::before { content:none; }
${F} .sf-commsfan__fan { display:grid; grid-template-rows:auto minmax(0,1fr) auto; max-height:inherit; gap:0; }
${F} .sf-commsfan__hub { order:0; grid-template-columns:34px minmax(0,1fr) auto; gap:3px 10px;
  min-width:0; padding:14px 16px 13px; border:0; border-bottom:1px solid var(--slip-hair); background:none;
  color:var(--menu-bone); border-radius:0; box-shadow:none; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) { background:rgb(236 230 216 / .04); }
${F} .sf-commsfan__hub::before, ${F} .sf-commsfan__wedge::before, ${F} .sf-commsfan__wedge::after { content:none; }
${F} .sf-commsfan__crest { grid-column:1; grid-row:1 / span 2; width:34px; height:34px; border-radius:50%;
  border:1px solid rgb(247 184 61 / .55); background:none; color:var(--menu-yellow); }
${F} .sf-commsfan__pilot { grid-column:2; grid-row:2; color:var(--menu-bone);
  font:800 22px/1.1 var(--menu-stamp); letter-spacing:0; overflow-wrap:anywhere; }
${F} .sf-commsfan__class { grid-column:2; grid-row:1; color:var(--menu-yellow); font:500 13px/1.2 var(--menu-code); }
${F} .sf-commsfan__deckhint { position:static; grid-column:3; grid-row:1 / span 2; align-self:center;
  color:var(--menu-bone); background:none; border:1px solid var(--slip-hair-hi); border-radius:3px;
  padding:8px 10px; font:500 12px/1.1 var(--menu-type); text-transform:none; letter-spacing:0; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) .sf-commsfan__deckhint { color:var(--menu-yellow); border-color:var(--menu-yellow); background:rgb(247 184 61 / .07); }
${F} .sf-commsfan__wedgehost { order:1; gap:4px; padding:8px 10px; overflow:auto; overscroll-behavior:contain; }
${F} .sf-commsfan__wedge { display:grid; grid-template-columns:25px minmax(0,1fr) 26px; align-items:center;
  height:auto; min-height:42px; margin:0; padding:8px 12px; gap:9px; color:var(--menu-bone);
  border:1px solid var(--slip-hair); border-radius:3px; background:none; box-shadow:none; }
${F} .sf-commsfan__wedge:not(.is-dim):is(:hover,:focus-visible) { background:rgb(247 184 61 / .1); border-color:rgb(247 184 61 / .7); color:var(--menu-yellow); }
${F} .sf-commsfan__wedge.is-dim { color:rgb(245 239 223 / .56); opacity:1; cursor:default; }
${F} .sf-commsfan__wedge.is-dim .sf-commsfan__verb { text-decoration:none; }
${F} .sf-commsfan__wedge.is-dim .sf-commsfan__glyph { color:rgb(245 239 223 / .4); }
${F} .sf-commsfan__action-copy { display:grid; gap:3px; }
${F} .sf-commsfan__verb { font:650 15px/1.15 var(--menu-type); letter-spacing:0; text-transform:none; color:inherit; }
${F} .sf-commsfan__why { font:500 12px/1.25 var(--menu-type); letter-spacing:0; text-transform:none; color:rgb(245 239 223 / .66); }
${F} .sf-commsfan__why:empty { display:none; }
${F} .sf-commsfan__glyph { width:22px; height:22px; color:var(--menu-yellow); }
${F} .sf-commsfan__keychip { display:grid; place-items:center; width:24px; height:22px; padding:0;
  border:1px solid var(--slip-hair-hi); border-radius:3px; background:none; color:var(--menu-bone); font:600 12px/1 var(--menu-code); }
${F} .sf-commsfan__close { order:2; justify-self:end; margin:0 10px 8px; min-height:34px; padding:6px 8px;
  background:none; border:1px solid var(--slip-hair-hi); border-radius:3px; color:var(--menu-bone);
  font:500 13px/1.1 var(--menu-type); cursor:pointer; }
${F} .sf-commsfan__close:hover { background:rgb(236 230 216 / .07); border-color:rgb(236 230 216 / .85); }
${F} .sf-commsfan__close kbd { margin-left:3px; padding:2px 6px; border-radius:3px; background:none;
  border:1px solid var(--slip-hair-hi); font:600 12px/1 var(--menu-code); color:var(--menu-bone); }
@media (max-height:580px), (max-width:760px) {
  ${F} { top:50%; bottom:auto; transform:translate(-50%,-50%); max-height:calc(100dvh - 24px); }
}
@media (pointer:coarse) {
  ${F} :is(.sf-commsfan__wedge,.sf-commsfan__close), ${D} :is(.sf-drawer__x,.sf-drawer__verb,.sf-haildeck__link) { min-height:44px; min-width:44px; }
  ${F} :is(.sf-commsfan__keychip,.sf-commsfan__close kbd) { display:none; }
}
/* The card's own sheet and the HUD's re-assert tracked capitals, haloed words and a gold bloom under
   the held row; the flat card has none of them: sentence case, no tracking, no halo, and the held row
   is said by its fill and one gold ring. The pilot's name stays as the scanner wrote it (a callsign). */
${F} :is(.sf-commsfan__hub, .sf-commsfan__wedgehost, .sf-commsfan__wedge, .sf-commsfan__action-copy, .sf-commsfan__close) {
  text-transform:none !important; letter-spacing:0 !important; text-shadow:none !important; }
${F} .sf-commsfan__pilot { text-shadow:none !important; }
${F} .sf-commsfan__class { text-transform:none !important; letter-spacing:0 !important; }
${F} .sf-commsfan__close kbd { text-transform:none !important; letter-spacing:0 !important; }
${F} .sf-commsfan__wedge:not(.is-dim):is(:hover, :focus-visible) { box-shadow:none !important; text-shadow:none !important; }
${F} .sf-commsfan__wedge:not(.is-dim):is(:hover, :focus-visible) :is(.sf-commsfan__verb, .sf-commsfan__keychip) { text-shadow:none !important; }
${F} :is(.sf-commsfan__keychip, .sf-commsfan__close kbd) { box-shadow:none !important; }
${F} :is(.sf-commsfan__hub,.sf-commsfan__close):focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:2px !important; }
${F} .sf-commsfan__wedge:not(.is-dim):focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:-2px !important;
  border-color:transparent !important; background:rgb(247 184 61 / .14) !important; color:var(--menu-yellow) !important; }
${F} .sf-commsfan__wedge:not(.is-dim):focus-visible .sf-commsfan__keychip { border-color:var(--menu-yellow); color:var(--menu-yellow); }
@media (forced-colors:active) {
  ${F} { border-color:CanvasText !important; background:Canvas !important; color:CanvasText !important; }
  ${D} { background:Canvas !important; border-color:CanvasText !important; color:CanvasText !important; }
}

/* ---- the tactical hail deck (the drawer behind "Contact details") on the same slip -----------------
   A dossier like the entity drawer: the slip's ink, its bone hairline for the seam and the wells, and
   flat ghost keys for its links and verbs. Labels read in sentence case; the signal trace is gold
   over its plain ruler. */
${D} { background:var(--slip-ink) !important; background-image:none !important; border:0 !important;
  border-left:1px solid var(--slip-hair) !important; box-shadow:none !important; clip-path:none !important;
  -webkit-backdrop-filter:none !important; backdrop-filter:none !important; color:var(--menu-bone) !important;
  font-family:var(--menu-type); }
${D} :is(.sf-drawer__kicker, .sf-tile__k, .sf-deck__label, .sf-drawer__verb, .sf-drawer__x, .sf-haildeck__sub, .sf-drawer__prose,
  .sf-tile__v, .sf-haildeck__receipt, .sf-haildeck__link) { text-transform:none !important; letter-spacing:0 !important; text-shadow:none !important; }
${D} :is(.sf-drawer__kicker, .sf-tile__k, .sf-deck__label, .sf-haildeck__crestmark, .sf-haildeck__sub) { color:rgb(245 239 223 / .64) !important; }
${D} :is(.sf-drawer__kicker, .sf-tile__k, .sf-deck__label) { font-family:var(--menu-code) !important; font-weight:500 !important; }
${D} .sf-drawer__title { color:var(--menu-bone) !important; text-shadow:none !important; }
${D} .sf-tile--calm { padding:8px 10px; background:rgb(236 230 216 / .03) !important; background-image:none !important; border:1px solid var(--slip-hair); border-radius:3px; box-shadow:none !important; }
${D} .sf-tile__v { color:var(--menu-bone) !important; }
${D} .sf-drawer__prose { color:rgb(245 239 223 / .8) !important; }
${D} .sf-haildeck__ribbon { color:var(--menu-yellow); }
${D} .sf-haildeck__ribbon-bloom { display:none; }
${D} .sf-drawer__crest::after { background:var(--slip-hair) !important; background-image:none !important; }
${D} .sf-haildeck__link { padding:8px 10px; background:none !important; border:1px solid var(--slip-hair); border-radius:3px;
  box-shadow:none !important; color:var(--menu-bone) !important; translate:none; }
${D} .sf-haildeck__link:is(:hover, :focus-visible) { background:rgb(236 230 216 / .07) !important; border-color:rgb(236 230 216 / .85); box-shadow:none !important; }
${D} .sf-haildeck__link:focus-visible { outline:2px solid var(--menu-yellow); outline-offset:2px; }
${D} .sf-drawer__apron::before { content:none !important; display:none !important; }
${D} .sf-drawer__verb { background:none !important; border:1px solid var(--slip-hair-hi) !important; border-radius:3px !important;
  color:var(--menu-bone) !important; box-shadow:none !important; }
${D} .sf-drawer__verb::after { content:none !important; display:none !important; }
${D} .sf-drawer__verb:is(:hover, :focus-visible) { background:rgb(236 230 216 / .07) !important; border-color:rgb(236 230 216 / .85) !important; box-shadow:none !important; }
${D} .sf-drawer__x { color:rgb(245 239 223 / .7); border-radius:3px; }
${D} :is(.sf-drawer__verb, .sf-drawer__x):focus-visible { outline:2px solid var(--menu-yellow) !important; outline-offset:2px !important; }
`;

export function injectCommsLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
  injectMenuSlip(doc);
}
