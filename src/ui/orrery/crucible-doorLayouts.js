/* Voice (2026-11-23): the Swarm front's — bone text, gold for the one primary or chosen thing, neutral
   hairlines on flat dark plates. No bevels, top gradient rules, ice borders or clipped corners; a rule that
   adds one back is a regression, not a flourish. */
// Crucible door
// - The Encounter panel must fit its scroll viewport at both bench widths. At 1920x1080 the
//   arena row's words sat below the fold (nothing above them said more was there); at
//   1366x768 they were cut mid-glyph behind the foot. The four mode faces (Swarm, Gauntlet,
//   Foundry Block, Daily) shared a three-column grid that orphaned Daily on a second row of
//   dead space; one `auto-fit` row gives that height back to the room.
// - The panel head repeated the tab's numbering ("01 ENCOUNTER" above "01 · The fight"); the
//   head keeps its lead line and drops the repeated step word.
// - The arena strip reads by its words: the thumbs stay quiet textures, the chosen room's
//   name stands bright, exactly as the base sheet's comment intends ("the words carry the
//   choice, the hero carries the art").
// - The foot keycaps lose their boxed chips: the ORRERY foot voice is bare glyphs (pause, and
//   the refit's `.sf-cru-kbd` strip, already set that grammar).
// - Round two (this sitting): the arena strip still wrapped 5+2 at 1366x768 (99px floors to
//   five stops in the ~625px column), which pushed the whole Zone row below the fold — only
//   the orphaned "ZONE" label survived. 80px floors seven stops into that column (the names
//   condense on the width axis and wrap, never clip); at 1920 `auto-fit` still stretches them
//   to the same width as before. And at 1920x1080 the Zone row sat inside the stage's bottom
//   fade band: the pick rendered as a dark slab with its label hugging the top (a 76px tile
//   voice on a one-line pick) and the caption dimmed into the fade. The settings column now
//   keeps the Zone row clear of the fade at 1080 (tighter row rhythm, one-row arena strip,
//   the zone pick as a bare word tile over its own pressed amber underline) and above the
//   fold at 768, where the panel's lead line stands down — the foot hint already speaks it.
//
// Scoped to the existing screen classes; no new DOM, no new token root. Injected from the door
// and draft mounts AFTER cruciblePreparationLayouts so the doubled-class selectors below win
// the ties that sheet's !important rules set (same bump that file documents).
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'orr-crucible-door-style';
const BONE = '236 230 216';
// The prep sheet's door selector, with its door class doubled for the specificity bump.
const D = 'html body #screens > .k-screen.orr-crucible.sf-crucible-door.sf-crucible-door.orr-preparation[data-prep-step]';
const FOOT = 'html body #screens .k-screen.orr-crucible.sf-crucible-door';

// THE SWARM FRONT (04_SWARM.md §7, cruciblePreparation.createSwarmPlayFront): the painted bay full
// bleed, one gold PLAY, three remembered picks. While the front shows, every other child of the
// door stands down; More hands the whole screen back to the setup composition above.
// Type: Archivo (display) for the title only; Instrument Sans for every label, value and button;
// Spline Sans Mono only inside the key caps. Spacing on a 4 px grid; picks pad 12/16.
const doorView = root => `${root} body #screens > .k-screen.sf-crucible-door.sf-crucible-door`;
const PV = doorView('html');
const PF = `${PV}[data-door-view="play"] > .sf-play`;
const SWARM_FRONT_CSS = `
${PV}.sf-crucible-door.sf-crucible-door.sf-crucible-door[data-door-view="play"][data-door-view] > :not(.sf-play):not(.sf-play) { display:none !important; }
${PV}:not([data-door-view="play"]) > .sf-play { display:none !important; }
${PF} { position:absolute; inset:0; z-index:3; display:block; overflow:hidden; margin:0;
  background:#0c0c0d; color:#f4f5f7;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); text-transform:none; letter-spacing:0;
  font-synthesis:none; font-variant-numeric:tabular-nums; }
${PF} .sf-play__panel { position:absolute; display:flex; flex-direction:column; box-sizing:border-box; overscroll-behavior:contain; scrollbar-width:thin; }
${PF} .sf-play__kicker { margin:0 0 8px; font:600 14px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:var(--dp-lamp, #f2b950); }
${PF} .sf-play__title { margin:0; font:800 56px/1 var(--dp-face-display, "Archivo", sans-serif); letter-spacing:-.02em;
  text-transform:none; color:#ffffff; }
${PF} .sf-play__pitch { margin:12px 0 24px; max-width:52ch; font:400 15px/1.5 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:#a3a6ad; }
${PF} .sf-play__picks { display:flex; flex-direction:column; gap:8px; }
/* one row height for every pick: the same padding, the same 28px value line, so the four rows keep a rhythm */
${PF} .sf-play-pick { display:grid; grid-template-columns:104px minmax(0, 1fr) 32px 32px;
  grid-template-areas:"label face prev next" "label line line line"; align-items:center; column-gap:8px; row-gap:0;
  /* the finish (shared --dp-fin-* vocabulary): each pick is a raised plate — top-lit sheen, crisp bevel */
  padding:10px 10px 10px 16px; background:var(--dp-fin-sheen), #141416; border:1px solid rgb(255 255 255 / .08); border-radius:2px;
  box-shadow:var(--dp-fin-bevel), 0 4px 12px rgb(0 0 0 / .3);
  transition:border-color 140ms ease-out, background-color 140ms ease-out; }
${PF} .sf-play-pick:hover { border-color:rgb(255 255 255 / .18); }
${PF} .sf-play-pick:focus-within { border-color:var(--dp-lamp, #f2b950);
  box-shadow:0 0 0 1px var(--dp-lamp, #f2b950), inset 0 1px 0 var(--dp-fin-hair-hi), 0 6px 18px rgb(0 0 0 / .38); }
/* a pick with nothing to choose between is not drawn */
${PF} .sf-play-pick[hidden] { display:none !important; }
${PF} .sf-play-pick__label { grid-area:label; font:500 13px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:#9a9da4; }
/* the steppers are keys a player can see they can press */
${PF} .sf-play-pick__step { width:32px; height:32px; margin:0; padding:0; display:grid; place-items:center; cursor:pointer;
  background:var(--dp-fin-key-face), #1c1c1f; border:1px solid rgb(255 255 255 / .12); border-radius:2px; color:#e6e7ea; box-shadow:var(--dp-fin-key);
  transition:color 140ms ease-out, background-color 140ms ease-out, border-color 140ms ease-out, transform var(--dp-d-press, 80ms) ease-out; }
${PF} .sf-play-pick__step:first-of-type { grid-area:prev; }
${PF} .sf-play-pick__step:last-of-type { grid-area:next; }
${PF} .sf-play-pick__step:hover { color:#ffffff; background:var(--dp-fin-key-face), #28282c; border-color:rgb(255 255 255 / .3); transform:translateY(-1px); }
${PF} .sf-play-pick__step:active { transform:translateY(1px); background:#303035; box-shadow:var(--dp-fin-key-down); }
${PF} .sf-play-pick__step svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.75;
  stroke-linecap:round; stroke-linejoin:round; }
${PF} .sf-play-pick__face { grid-area:face; display:flex; align-items:center; gap:8px; min-width:0; }
${PF} .sf-play-pick__thumb { width:28px; height:28px; flex:none; object-fit:contain; }
${PF} .sf-play-pick__thumb[hidden] { display:none !important; }
${PF} .sf-play-pick__opts { min-width:0; flex:1; }
${PF} .sf-play-pick__opt { display:block; width:100%; min-height:28px; margin:0; padding:2px 4px; text-align:left; cursor:pointer;
  background:none; border:0; border-radius:2px; box-shadow:none; outline:none;
  font:600 16px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none;
  color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; transition:color 140ms ease-out; }
${PF} .sf-play-pick__opt[hidden] { display:none !important; }
${PF} .sf-play-pick__opt:hover { color:var(--dp-lamp-hot, #ffd98c); }
${PF} .sf-play-pick__opt:focus-visible { color:var(--dp-lamp-hot, #ffd98c); outline:none !important; box-shadow:none !important; }
/* the row carries the focus mark (its lamp edge); the value only warms */
${PF} .sf-play-pick__line { grid-area:line; margin:0; padding:0 4px; font:400 13px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:#9a9da4; }
/* the gun pick sits under the ship pick as its own row, at the same height and spacing as the rest */
${PF} .sf-play-pick--sub { padding:10px 10px 10px 16px; background:var(--dp-fin-sheen), #141416; }
${PF} .sf-play-pick--sub .sf-play-pick__opt { font-size:15px; min-height:28px; }
${PF} .sf-play-pick--sub .sf-play-pick__label { letter-spacing:0; }
${PF} .sf-play__go { margin:20px 0 0; height:52px; width:100%; display:flex; align-items:center; justify-content:center; gap:12px;
  cursor:pointer; border:0; border-radius:2px; color:#141414;
  /* the one lit key on the door: top-lit gold, bright lip, a 2px step down and one static warm cast */
  background:var(--dp-fin-lit), #f2b950;
  font:700 17px/1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none;
  box-shadow:var(--dp-fin-key), 0 8px 22px rgb(242 185 80 / .2);
  transition:background-color 120ms linear, transform var(--dp-d-press, 80ms) ease-out; }
${PF} .sf-play__go:hover { background:var(--dp-fin-lit), #ffcf5c; transform:translateY(-1px); }
${PF} .sf-play__go:focus-visible { outline:2px solid #f2b950; outline-offset:3px; }
${PF} .sf-play__go:active { transform:translateY(1px); background:var(--dp-fin-lit), #e6ad42; box-shadow:var(--dp-fin-key-down); }
/* the goal line under the Play key: a quiet sentence each, never a panel or a chip */
${PF} .sf-door-goal { margin:10px 2px 0; }
${PF} .sf-door-goal[hidden] { display:none !important; }
${PF} .sf-door-goal__line { margin:0; font:400 13px/1.45 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:#9a9da4; }
${PF} .sf-door-goal__line + .sf-door-goal__line { margin-top:2px; }
${PF} .sf-play__key { display:inline-flex; align-items:center; height:24px; padding:0 8px; border-radius:2px;
  border:0; background:rgb(0 0 0 / .12); font:600 12px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace);
  letter-spacing:0; text-transform:none; }
/* On the gold key the cap is an outline in the key's own ink. (A 12% black chip on the gold was a second,
   murkier gold — the cap hardly separated from the key. Frontend pass, 2026-11-27.) */
${PF} .sf-play__go .sf-play__key { border:1px solid rgb(20 20 20 / .58); background:rgb(255 255 255 / .2);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .45), 0 1px 0 rgb(20 20 20 / .35); }
${PF} .sf-play__alt { margin-top:12px; display:flex; flex-wrap:wrap; gap:8px; }
${PF} .sf-play__quiet { height:40px; margin:0; padding:0 14px; display:inline-flex; align-items:center; gap:10px; cursor:pointer;
  background:var(--dp-fin-key-face), #1a1a1d; border:1px solid rgb(255 255 255 / .12); border-radius:2px; box-shadow:var(--dp-fin-key);
  color:#f4f5f7; font:600 14px/1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0;
  text-transform:none; transition:border-color 140ms ease-out, background-color 140ms ease-out, transform var(--dp-d-press, 80ms) ease-out; }
${PF} .sf-play__quiet:hover { border-color:rgb(255 255 255 / .3); background:var(--dp-fin-key-face), #242428; transform:translateY(-1px); }
${PF} .sf-play__quiet:focus-visible { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:2px; }
${PF} .sf-play__quiet:active { transform:translateY(1px); box-shadow:var(--dp-fin-key-down); }
${PF} .sf-play__quiet-sub { font-weight:400; font-size:13px; letter-spacing:0; color:#9a9da4; }
${PF} .sf-play__back { margin-left:auto; }
${PF} .sf-play__key--quiet { background:rgb(0 0 0 / .35); color:#c9cbcf; box-shadow:var(--dp-fin-well); }
${PF} .sf-play-ship__sheet .sfs { max-width:none; }
${PF} .sf-play-ship__sheet .sfs__head { display:none !important; }
${PF} .sf-play-ship__sheet .sfs__stat { border-bottom-color:rgb(255 255 255 / .1); padding:4px 0 5px; }
${PF} .sf-play-ship__sheet .sfs__name { color:rgb(255 255 255 / .62); font-size:12px; }
${PF} .sf-play-ship__sheet .sfs__num { color:#ffffff; font-family:var(--dp-face-read, "Instrument Sans", sans-serif);
  font-weight:600; font-variant-numeric:tabular-nums; }
${PF} .sf-play-ship__sheet .sfs__pip { height:7px; border-radius:0; background:var(--dp-fin-well-bg); box-shadow:var(--dp-fin-well); }
${PF} .sf-play-ship__sheet .sfs__pip.is-lit { background:var(--dp-hand, #f2b950); box-shadow:none; }
${PF} .sf-play-ship__sheet .sfs__meaning { display:none; }
${PF} .sf-play-ship__outline { width:clamp(48px,7vw,108px); height:clamp(28px,4vw,64px); object-fit:contain; filter:brightness(.04) drop-shadow(0 0 2px #85ffdb); }
${PF} .sf-play-ship__exotic[hidden] { display:none; }
.sf-crd-anyhull-ship[data-locked="1"] .sf-crd-lock { display:inline-flex; margin-inline-start:6px; color:#ffc75e; }
html.sf-reduce-motion ${PF} :is(.sf-play-pick__step, .sf-play__go, .sf-play__quiet):is(:hover, :active) { transform:none; }
html.sf-reduce-motion ${PF} :is(.sf-play-pick, .sf-play-pick__step, .sf-play-pick__opt, .sf-play__go, .sf-play__quiet) { transition:none; }
`;

export const CRUCIBLE_DOOR_LAYOUT_CSS = `
/* --- the Encounter panel fits its viewport ----------------------------------------------- */
/* One row of mode faces, whatever the profile has unlocked (four today, five with the Circuit).
   128px keeps four faces in the ~610px column of a 1366-wide window where 150px fell back to
   three plus an orphaned Daily; long words wrap inside the tile like the arena names do. */
${D} .sf-crd-modes { grid-template-columns:repeat(auto-fit, minmax(128px, 1fr)) !important; }
@media (min-width:901px) and (max-width:1100px) {
  ${D} .sf-crd-modes { grid-template-columns:repeat(auto-fit, minmax(88px, 1fr)) !important; }
}
${D} .sf-crd-mode-sub { display:block !important; white-space:normal !important; overflow:visible !important;
  text-overflow:clip !important; -webkit-line-clamp:unset !important; }
/* All nine arenas form a balanced 3x3 tactical matrix at desktop widths (no 8+1 orphan). */
${D} .sf-crd-arenas,
${D} [data-group="arena"] .orr-door-group__grid { grid-template-columns:repeat(3, minmax(0, 1fr)) !important; gap:6px !important; }
/* the head stops repeating the tab's step word; the lead line carries the row */
${D} .orr-prep-panelhead { margin:0 0 4px !important; }
${D} .orr-prep-panelhead-step { display:none !important; }
${D} .orr-prep-panelhead-line { margin:0 !important; }
${D} .orr-prep-daily { margin:2px 0 6px !important; }
/* the Encounter rows breathe cleanly so the Zone row and disclosure panels fit 100% on screen */
${D} .orr-prep-settings.orr-prep-settings { gap:8px !important; }
@media (min-height:821px) {
  ${D} .sf-crd-modes .orr-tile { min-height:62px !important; padding:6px 8px !important; }
  ${D} .sf-crd-modes .fh-tile-art { height:28px !important; }
  ${D} .sf-crd-modes .fh-tile-art svg { width:28px !important; height:28px !important; }
}
/* --- the zone pick is a compact selector card --------------------------- */
${D} .sf-crd-zones .sf-crd-zone-pick {
  min-height:32px !important; padding:4px 10px !important;
  justify-content:center !important;
  border:1px solid rgb(255 255 255 / .26) !important; border-radius:2px !important;
  background:rgb(21 21 22 / .96) !important;
  box-shadow:none !important;
}
${D} .sf-crd-zones .sf-crd-zone-pick:is(:hover, :focus-visible):not([aria-pressed="true"]) {
  border-color:rgb(255 255 255 / .62) !important;
  background:rgb(27 27 28 / .98) !important;
}
${D} .sf-crd-zones .sf-crd-zone-pick[aria-pressed="true"] {
  border:1px solid rgb(230 202 143 / .82) !important;
  background:rgb(224 181 94 / .18) !important;
  box-shadow:inset 0 0 16px rgb(224 181 94 / .12) !important;
  color:#ffd98c !important;
}
${D} .sf-crd-zones .sf-crd-zone-pick:disabled { opacity:.4 !important; }
/* the zone caption speaks in the same reading voice as the mode and stake subs */
${D} .sf-crd-zone { font:400 12.5px/1.35 var(--dp-face-read, "Instrument Sans"), sans-serif !important;
  letter-spacing:0 !important; color:rgb(255 255 255 / .84) !important; margin:4px 0 0 !important; }
/* the arena matrix cards wrap cleanly */
${D} .sf-crd-arenas .fh-tile-legend { white-space:normal !important; overflow:visible !important;
  text-overflow:clip !important; line-height:1.22 !important; letter-spacing:0 !important;
  text-align:left !important; font-variation-settings:normal !important; }
/* --- short benches (the 768-high verdict) -------------------------------------------------- */
@media (max-height:820px) {
  ${D} .sf-crd-modes.sf-crd-modes .orr-tile { min-height:58px !important; padding:6px 6px !important; }
  ${D} .sf-crd-modes .fh-tile-art { height:26px !important; }
  ${D} .sf-crd-modes .fh-tile-art svg { width:26px !important; height:26px !important; }
  ${D} .sf-crd-arenas .fh-tile-art { height:24px !important; }
  ${D} .sf-crd-arenas .fh-tile-art img { height:24px !important; }
  ${D} .orr-prep-stake-number { font-size:20px !important; }
  ${D} .orr-prep-settings.orr-prep-settings { gap:8px !important; }
  ${D} .orr-prep-settings > .k-row { padding:8px 10px !important; }
  ${D} .orr-prep-panelhead-line { display:none !important; }
  ${D} .orr-prep-daily { margin:0 0 6px !important; }
  ${D} :is(.sf-crd-mode-sub,.sf-crd-stake-sub) { margin-top:4px !important; }
  ${D} .sf-crd-zones .sf-crd-zone-pick { min-height:30px !important; padding:4px 8px !important; }
  ${D} .sf-crd-zone { margin:4px 0 0 !important; }
}
/* Short densify (960×540 / 801×461) */
@media (max-height:560px) {
  ${D} .orr-prep-settings.orr-prep-settings { gap:6px !important; }
  ${D} .orr-prep-settings > .k-row { padding:6px 8px !important; }
  ${D} .sf-crd-modes { grid-template-columns:repeat(auto-fit, minmax(72px, 1fr)) !important; }
  ${D} .sf-crd-modes.sf-crd-modes .orr-tile { min-height:46px !important; padding:4px 4px !important; }
  ${D} .sf-crd-modes .fh-tile-art { height:20px !important; }
  ${D} .sf-crd-modes .fh-tile-art svg { width:20px !important; height:20px !important; }
  ${D} .sf-crd-modes .fh-tile-legend { font-size:12px !important; letter-spacing:0 !important; }
  ${D} > .k-stage { scroll-padding-block:12px; scrollbar-width:thin; }
  ${D} .orr-tile { scroll-margin-block:12px; }
  ${D} :is(.sf-crd-mode-sub, .sf-crd-stake-sub) {
    display:block !important; overflow:visible !important; -webkit-line-clamp:unset !important;
    white-space:normal !important; overflow-wrap:anywhere; margin-top:4px !important;
  }
  ${D} .sf-crd-stakes .orr-tile { min-height:42px !important; height:auto !important;
    padding:5px 4px !important; gap:3px !important; }
  ${D} .orr-prep-stake-number { font-size:17px !important; line-height:1.05 !important; }
  ${D} :is(.orr-prep-stake-pressure, .orr-prep-stake-yield) {
    display:block !important; white-space:normal; overflow-wrap:anywhere; max-width:100%;
    margin:0; font-size:12px !important; line-height:1.25 !important;
  }
  ${D} .k-row > .k-row__name { margin-bottom:4px !important; font-size:12px !important; }
  ${D} .sf-crd-zones .sf-crd-zone-pick { min-height:28px !important; padding:4px 6px !important; }
  ${D} .sf-crd-zone { margin:2px 0 0 !important; font-size:12px !important; }
  ${D} .sf-crd-stakes .fh-tile-legend { white-space:normal !important; overflow:visible !important;
    text-overflow:clip !important; font-size:12px !important; letter-spacing:0 !important;
    font-variation-settings:normal !important; line-height:1.15 !important; }
}
@media (max-height:500px) {
  ${D} .orr-prep-daily { display:none !important; }
  ${D} .sf-crd-modes.sf-crd-modes .orr-tile { min-height:38px !important; height:auto !important; padding:2px 2px !important; }
  ${D} .sf-crd-modes .fh-tile-art { height:16px !important; }
  ${D} .sf-crd-modes .fh-tile-art svg { width:16px !important; height:16px !important; }
  ${D} .sf-crd-mode-sub { margin-top:2px !important; font-size:12px !important; line-height:1.25 !important; }
  ${D} .sf-crd-stakes .orr-tile { min-height:38px !important; height:auto !important; padding:3px 2px !important; gap:2px !important; }
  ${D} .orr-prep-stake-number { font-size:16px !important; }
  ${D} .orr-prep-settings.orr-prep-settings { gap:4px !important; }
  ${D} .k-row > .k-row__name { margin-bottom:2px !important; }
}
/* --- the arena matrix cards carry both thumb and crisp tactical name ----------------------- */
${D} .sf-crd-arenas .fh-tile-art img { width:100% !important; height:100% !important; object-fit:cover !important;
  opacity:.82 !important; filter:saturate(.88) !important; transition:opacity .18s linear, filter .18s linear; }
${D} .sf-crd-arenas .orr-tile:is(:hover, :focus-visible) .fh-tile-art img { opacity:.95 !important; filter:saturate(1) !important; }
${D} .sf-crd-arenas .orr-tile[aria-pressed="true"] .fh-tile-art img { opacity:1 !important; filter:saturate(1.08) !important; }
${D} .sf-crd-arenas .fh-tile-legend { font-size:12px !important; letter-spacing:0 !important;
  color:#ffffff !important; }
${D} .sf-crd-arenas .orr-tile:is(:hover, :focus-visible) .fh-tile-legend { color:#f0f9fc !important; }
${D} .sf-crd-arenas .orr-tile[aria-pressed="true"] .fh-tile-legend { color:#ffd98c !important;
  text-shadow:0 0 1px rgb(255 226 178 / .4); }
/* --- the foot keycaps ---------------------------------------------------------------------- */
${FOOT} :is(.k-kbd, .dp-kbd, .sf-cru-kbd) { background:rgb(20 20 21 / .85) !important; border:1px solid rgb(255 255 255 / .38) !important; box-shadow:none !important;
  border-radius:2px !important; padding:2px 6px !important; margin-left:8px !important; color:rgb(255 255 255 / .66) !important;
  font-size:12px !important; letter-spacing:0 !important; }
${FOOT} :is(.k-kbd, .dp-kbd, .sf-cru-kbd) .k-kbd__paren { color:rgb(255 255 255 / .45) !important; }
/* TRAINING / QUICK PLAY are keys */
${D} .sf-crd-foot .k-words > li > button.k-word.orr-key:not(.k-word--primary) {
  display:inline-flex !important; align-items:center; box-sizing:border-box; min-height:38px !important; height:auto !important; padding:0 14px !important;
  font:600 13px/1 var(--dp-face-read, "Instrument Sans", system-ui, sans-serif) !important; letter-spacing:0 !important; text-transform:none;
  color:#ffffff !important; background:rgb(23 23 24 / .96) !important;
  border:1px solid rgb(255 255 255 / .34) !important; border-radius:2px !important;
  box-shadow:none !important; }
${D} .sf-crd-foot .k-words > li > button.k-word.orr-key:not(.k-word--primary):is(:hover, :focus-visible) {
  color:#ffd98c !important; background:rgb(30 30 31 / .98) !important; border-color:#ffd98c !important; }
/* a toggle that is ON reads lit in gold-amber */
${D} .sf-crd-foot .k-words > li > button.k-word.orr-key[aria-pressed="true"]:not(.k-word--primary) {
  color:#ffd98c !important; background:rgb(224 181 94 / .18) !important; border-color:rgb(230 202 143 / .85) !important; box-shadow:none !important; }
/* a short hero: keep words clear of the purse module below */
@media (max-height:820px) {
  ${D} .orr-prep-brief { padding-top:8px !important; }
  ${D} .orr-door-hero__words { bottom:150px !important; }
}
@media (max-height:560px) {
  ${D} .orr-door-hero__words { bottom:124px !important; }
}
@media (max-height:500px) {
  ${D} .orr-door-hero__words { bottom:110px !important; }
}
/* Laptop height (first-hour pass, up to 760 tall): the whole Encounter fits with no inner scroll. */
@media (min-width:1151px) and (max-height:760px) {
  ${D} .orr-cabinet-preview { width:62%; max-width:250px; }
  ${D} { grid-template-columns:minmax(0,1.7fr) minmax(0,1fr) !important; gap:8px 28px !important; padding:12px 36px 8px !important; }
  ${D} > .k-title { padding:8px 14px !important; }
  ${D} > .k-title h1 { font-size:32px !important; }
  ${D} .sf-crd-sub { display:none !important; }
  ${D} .orr-prep-nav { gap:14px; padding:4px 10px; }
  ${D} .orr-prep-tab, ${D} .orr-prep-nextstep { min-height:32px !important; padding:4px 12px !important; }
  ${D} .orr-prep-daily { display:none !important; }
  ${D} .orr-prep-settings { gap:6px !important; }
  ${D} .orr-prep-settings > .k-row { padding:6px 10px !important; }
  ${D} .orr-prep-panel { padding:0 0 2px; }
  ${D} .sf-crd-stake-sub { display:none !important; }
  ${D} .k-row > .k-row__name { margin-bottom:4px !important; }
  ${D} .sf-crd-modes .orr-tile { min-height:42px !important; padding:4px 6px !important; }
  ${D} .sf-crd-modes .fh-tile-art { display:none !important; }
  ${D} .sf-crd-stakes .orr-tile { min-height:0 !important; padding:5px 4px !important; gap:2px !important; }
  ${D} .orr-prep-stake-number { font-size:19px !important; }
  ${D} .orr-prep-stake-pressure { margin-top:0 !important; }
  ${D} .sf-crd-arenas, ${D} [data-group="arena"] .orr-door-group__grid { grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:6px !important; }
  ${D} .sf-crd-arenas .orr-tile { min-height:30px !important; padding:4px 8px !important; }
  ${D} :is(.sf-crd-mode-sub,.sf-crd-stake-sub,.sf-crd-arena-sub) { margin-top:2px !important; font-size:12px !important; line-height:1.3 !important; }
  ${D} .orr-prep-disclosure { padding:4px 10px; min-height:0; margin-top:4px; }
  ${D} .orr-prep-disclosure > summary { min-height:26px !important; line-height:26px !important; padding:2px 0 !important; }
  ${D} > .k-foot { padding:6px 14px !important; }
  ${D} .k-foot .k-words { gap:10px 14px !important; }
  ${D} .k-foot .orr-prep-continue, ${D} .k-foot .orr-key--hazard { min-height:40px !important; font-size:15px !important; min-width:190px !important; padding:6px 18px !important; }
  ${D} .k-foot .orr-door-hint { display:none !important; }
}
/* reduced motion: the one transition this sheet adds follows the game's own setting */
html.sf-reduce-motion ${D} .sf-crd-arenas .fh-tile-art img { transition:none !important; }

${SWARM_FRONT_CSS}`;

export function injectCrucibleDoorLayouts(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, CRUCIBLE_DOOR_LAYOUT_CSS);
}
