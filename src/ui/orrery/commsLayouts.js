// Flight contact actions and their contact header.
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-comms';
const F = 'html body #sf-commsfan';
const D = 'html body .sf-drawer--haildeck';

const CSS = `
${F} { box-sizing:border-box; width:min(380px,calc(100vw - 32px));
  /* Seated above the vitals row (speed, HULL, SHIELD, HEAT), never on it: the block's top edge sits
     252–273px up from the bottom at every desktop size, and the old 100–150px seat laid the card's
     corner over the heat bar's number ("22%" read as a lone "2"). Short and narrow frames recentre
     the card below. */
  bottom:max(270px, 28vh);
  max-height:calc(95dvh - 270px); padding:0; isolation:isolate; overflow:hidden; pointer-events:auto;
  border:1px solid var(--sf-pop-seam) !important; border-radius:8px;
  background:var(--sf-pop-glass) !important; box-shadow:var(--sf-pop-shadow) !important; }
${F}[hidden] { display:none; }
${F}::before { content:none; }
${F} .sf-commsfan__fan { display:grid; grid-template-rows:auto minmax(0,1fr) auto; max-height:inherit; gap:0; }
${F} .sf-commsfan__hub { order:0; grid-template-columns:34px minmax(0,1fr) auto; row-gap:2px; column-gap:10px;
  min-width:0; padding:14px 14px 12px; border:0; border-bottom:1px solid var(--dp-rule); background:none;
  color:var(--dp-ink); border-radius:7px 7px 0 0; box-shadow:none; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) { background:var(--dp-field); }
${F} .sf-commsfan__hub::before, ${F} .sf-commsfan__wedge::before, ${F} .sf-commsfan__wedge::after { content:none; }
${F} .sf-commsfan__crest { grid-column:1; grid-row:1 / span 2; width:34px; height:34px;
  color:var(--dp-ice); border:1px solid var(--dp-rule); border-radius:50%; }
${F} .sf-commsfan__pilot { grid-column:2; grid-row:1; color:var(--dp-ink);
  font:750 20px/1.15 var(--dp-face-display); letter-spacing:0; overflow-wrap:anywhere; }
${F} .sf-commsfan__class { grid-column:2; grid-row:2; color:var(--dp-ink-dim);
  font:550 13px/1.15 var(--dp-face-read); letter-spacing:0; }
${F} .sf-commsfan__deckhint { position:static; grid-column:3; grid-row:1 / span 2; align-self:center;
  color:var(--dp-ink-dim); padding:6px 8px; border:1px solid var(--dp-rule);
  border-radius:4px; font:620 12px/1.1 var(--dp-face-read); text-transform:none; letter-spacing:0; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) .sf-commsfan__deckhint { color:var(--dp-hand-hot); border-color:var(--dp-hand); }
${F} .sf-commsfan__wedgehost { order:1; gap:4px; padding:8px 10px; overflow:auto; overscroll-behavior:contain; }
${F} .sf-commsfan__wedge { display:grid; grid-template-columns:25px minmax(0,1fr) 26px; align-items:center;
  height:auto; min-height:42px; margin:0; padding:6px 9px; gap:9px; color:var(--dp-ink); text-shadow:none;
  border:1px solid transparent; border-radius:5px; background:transparent; box-shadow:none; }
${F} .sf-commsfan__wedge:not(.is-dim):is(:hover,:focus-visible) { background:var(--dp-field);
  border-color:var(--dp-rule-hi); color:var(--dp-hand-hot); }
${F} :is(.sf-commsfan__wedge,.sf-commsfan__hub,.sf-commsfan__close):focus-visible { outline:2px solid var(--dp-hand); outline-offset:-2px; }
${F} .sf-commsfan__wedge.is-dim { color:var(--dp-ink-dim); opacity:1; cursor:default; }
${F} .sf-commsfan__wedge.is-dim .sf-commsfan__verb { text-decoration:none; }
${F} .sf-commsfan__action-copy { display:grid; gap:3px; }
${F} .sf-commsfan__verb { font:650 15px/1.15 var(--dp-face-read); letter-spacing:0; text-transform:none; color:inherit; }
${F} .sf-commsfan__why { font:500 12px/1.25 var(--dp-face-read); letter-spacing:0; text-transform:none; color:var(--dp-ink-dim); }
${F} .sf-commsfan__why:empty { display:none; }
${F} .sf-commsfan__glyph { width:22px; height:22px; }
${F} .sf-commsfan__keychip { display:grid; place-items:center; width:24px; height:22px; padding:0; border:1px solid var(--dp-rule);
  border-radius:3px; background:var(--dp-metal-0); color:var(--dp-ink-dim); font:650 12px/1 var(--dp-face-read); }
${F} .sf-commsfan__close { order:2; justify-self:end; margin:0 10px 8px; min-height:34px; padding:6px 8px;
  background:transparent; border:1px solid var(--dp-rule); border-radius:4px; color:var(--dp-ink);
  font:620 13px/1.1 var(--dp-face-read); cursor:pointer; }
${F} .sf-commsfan__close:hover { border-color:var(--dp-line-hi); }
${F} .sf-commsfan__close kbd { margin-left:3px; color:var(--dp-ink-dim); }
@media (max-height:580px), (max-width:760px) {
  ${F} { top:50%; bottom:auto; transform:translate(-50%,-50%); max-height:calc(100dvh - 24px); }
}
@media (pointer:coarse) {
  ${F} :is(.sf-commsfan__wedge,.sf-commsfan__close) { min-height:44px; }
  ${F} :is(.sf-commsfan__keychip,.sf-commsfan__close kbd) { visibility:hidden; }
}

/* Shared arcade-industrial popup family: top-lit dark-iron plate, 6px corners, amber crown,
   grounded elevation shadow (no glow blobs, no blur), tactile keycaps. Seated above the vitals
   row so HEAT 22% stays clear at every desktop viewport. */
${F} { --sf-pop-glass:linear-gradient(180deg, #1d2026 0%, #14161b 55%, #101216 100%);
  --sf-pop-seam:rgb(242 240 234 / .16);
  --sf-pop-shadow:inset 0 1px 0 rgb(255 255 255 / .08), 0 18px 44px rgb(0 0 0 / .62), 0 3px 10px rgb(0 0 0 / .42);
  --dp-rule:rgb(242 240 234 / .14); --dp-rule-hi:rgb(242 240 234 / .24); --dp-line-hi:rgb(242 240 234 / .28);
  border-radius:6px !important; border-top:3px solid #f2b950 !important;
  clip-path:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important;
  color:#f4f2ec; }
${F} .sf-commsfan__hub { border-bottom:1px solid rgb(242 240 234 / .12); color:#f4f2ec; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) { background:rgb(255 255 255 / .05); }
${F} .sf-commsfan__crest { border-color:rgb(242 185 80 / .32); background:#0f1116; color:#ffd98c; }
${F} .sf-commsfan__pilot { color:#f6f4ee; }
${F} .sf-commsfan__class { color:rgb(242 240 234 / .68); }
${F} .sf-commsfan__deckhint { color:rgb(242 240 234 / .84); background:#1c1f26; border:1px solid rgb(242 240 234 / .16); border-radius:5px; }
${F} .sf-commsfan__hub:is(:hover,:focus-visible) .sf-commsfan__deckhint { color:#ffd98c; border-color:#f2b950; background:rgb(242 185 80 / .12); }
${F} .sf-commsfan__wedge { border:1px solid rgb(242 240 234 / .14); border-radius:5px; background:#1a1d23; color:#f4f2ec; }
${F} .sf-commsfan__wedge:not(.is-dim):is(:hover,:focus-visible) { background:#252932; border-color:rgb(242 240 234 / .28); color:#f6f4ee; }
${F} .sf-commsfan__wedge.is-dim { color:rgb(242 240 234 / .58); }
${F} .sf-commsfan__why { color:rgb(242 240 234 / .66); }
${F} .sf-commsfan__glyph { color:#ffd98c; }
${F} .sf-commsfan__keychip { border:1px solid rgb(242 240 234 / .2); border-radius:4px; background:#0c0e12; color:rgb(242 240 234 / .85);
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .55) !important; }
${F} .sf-commsfan__close { background:#1c1f26; border:1px solid rgb(242 240 234 / .16); border-radius:5px; color:#f4f2ec; font-weight:600; }
${F} .sf-commsfan__close:hover { background:#272b34; border-color:rgb(242 240 234 / .3); }
${F} .sf-commsfan__close kbd { padding:1px 5px; border-radius:4px; background:#0c0e12; border:1px solid rgb(242 240 234 / .18); color:rgb(242 240 234 / .78); }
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
${F} :is(.sf-commsfan__hub,.sf-commsfan__close):focus-visible { outline:2px solid #f2b950 !important; outline-offset:2px !important; }
${F} .sf-commsfan__wedge:not(.is-dim):focus-visible { outline:2px solid #f2b950 !important; outline-offset:-2px !important;
  border-color:transparent !important; background:rgb(242 185 80 / .14) !important; color:#ffd98c !important; }
${F} .sf-commsfan__wedge:not(.is-dim):focus-visible .sf-commsfan__keychip { border-color:#f2b950; color:#ffd98c; }
@media (forced-colors:active) {
  ${F} { border-color:CanvasText !important; background:Canvas !important; color:CanvasText !important; }
  ${D} { background:Canvas !important; border-color:CanvasText !important; color:CanvasText !important; }
}

/* ---- the tactical hail deck (the drawer behind "Contact details") on the flat system -------------
   Under the visor the deck is a pane of blur-backed glass with ice trim: the HUD's radar showed through
   it, blurred. It is an opaque plate on the game's neutrals: its labels read in sentence case, its tiles
   are flat wells, the signal trace is gold over its plain ruler, and the verb and the close key are flat
   dark keys. */
${D} { background:#141416 !important; background-image:none !important; border:0 !important;
  border-left:1px solid rgb(255 255 255 / .13) !important; box-shadow:none !important; clip-path:none !important;
  -webkit-backdrop-filter:none !important; backdrop-filter:none !important; color:#f2f0ea !important; }
${D} :is(.sf-drawer__kicker, .sf-tile__k, .sf-deck__label, .sf-drawer__verb, .sf-drawer__x, .sf-haildeck__sub, .sf-drawer__prose,
  .sf-tile__v, .sf-haildeck__receipt, .sf-haildeck__link) { text-transform:none !important; letter-spacing:0 !important; text-shadow:none !important; }
${D} :is(.sf-drawer__kicker, .sf-tile__k, .sf-deck__label, .sf-haildeck__crestmark, .sf-haildeck__sub) { color:rgb(242 240 234 / .64) !important; }
${D} .sf-drawer__title { color:#f2f0ea !important; text-shadow:none !important; }
${D} .sf-tile--calm { background:#0f1012 !important; background-image:none !important; border:1px solid rgb(255 255 255 / .13); border-radius:8px; box-shadow:none !important; }
${D} .sf-tile__v { color:#f2f0ea !important; }
${D} .sf-drawer__prose { color:rgb(242 240 234 / .8) !important; }
${D} .sf-haildeck__ribbon { color:#f2b950; }
${D} .sf-haildeck__ribbon-bloom { display:none; }
${D} .sf-drawer__crest::after { background:rgb(255 255 255 / .13) !important; background-image:none !important; }
${D} .sf-haildeck__link { background:#1a1a1d !important; border:1px solid rgb(255 255 255 / .13); border-radius:6px;
  box-shadow:none !important; color:#f2f0ea !important; translate:none; }
${D} .sf-haildeck__link:is(:hover, :focus-visible) { background:#26262a !important; box-shadow:none !important; }
${D} .sf-haildeck__link:focus-visible { outline:2px solid #f2b950; outline-offset:2px; }
${D} .sf-drawer__apron::before { content:none !important; display:none !important; }
${D} .sf-drawer__verb { background:#1a1a1d !important; border:1px solid rgb(255 255 255 / .13) !important; border-radius:6px !important;
  color:#f2f0ea !important; box-shadow:none !important; }
${D} .sf-drawer__verb::after { content:none !important; display:none !important; }
${D} .sf-drawer__verb:is(:hover, :focus-visible) { background:#26262a !important; box-shadow:none !important; }
${D} .sf-drawer__x { color:rgb(242 240 234 / .7); border-radius:6px; }
${D} :is(.sf-drawer__verb, .sf-drawer__x):focus-visible { outline:2px solid #f2b950 !important; outline-offset:2px !important; }
`;

export function injectCommsLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}
