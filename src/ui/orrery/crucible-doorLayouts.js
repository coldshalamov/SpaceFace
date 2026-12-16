/* Voice (2026-11-23): the Swarm front's — bone text, gold for the one primary or chosen thing, neutral
   hairlines on flat dark plates. No bevels, top gradient rules, ice borders or clipped corners; a rule that
   adds one back is a regression, not a flourish. */
// Crucible door + plain-rearm composition sheet (bench ids `crucible`, `crucible-door`,
// `crucible-rearm`). The base compositions live in screenLayouts.js and
// cruciblePreparationLayouts.js; this sheet carries the door unit's findings from the bench:
//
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
// - The plain rearm (the Gauntlet's three-offer sheet — the swarm armory keeps its rail
//   composition under `.orr-armory`) balanced its offers vertically instead of stacking them
//   over a void, and its readings (wallet) stopped out-shouting the foot verbs.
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
// The plain draft: scored/block/circuit rearm and the degraded (no-SVG) armory. The visual
// armory keeps its rail composition (`.orr-armory` + `.orr-visual-armory`).
const RA = 'html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft:not(.orr-armory)';
const FOOT = 'html body #screens .k-screen.orr-crucible:is(.sf-crucible-door, .sf-crucible-draft)';

// THE SWARM FRONT (04_SWARM.md §7, cruciblePreparation.createSwarmPlayFront): the key art full
// bleed, one gold PLAY, three remembered picks. While the front shows, every other child of the
// door stands down; More hands the whole screen back to the setup composition above.
// Type: Archivo (display) for the title only; Instrument Sans for every label, value and button;
// Spline Sans Mono only inside the key caps. Spacing on a 4 px grid; picks pad 12/16.
const PV = 'html body #screens > .k-screen.sf-crucible-door.sf-crucible-door';
const PF = `${PV}[data-door-view="play"] > .sf-play`;
const SWARM_FRONT_CSS = `
${PV}.sf-crucible-door.sf-crucible-door.sf-crucible-door[data-door-view="play"][data-door-view] > :not(.sf-play):not(.sf-play) { display:none !important; }
${PV}:not([data-door-view="play"]) > .sf-play { display:none !important; }
${PF} { position:absolute; inset:0; z-index:3; display:block; overflow:hidden; margin:0;
  --sf-play-panel-width:min(664px, 48vw);
  background:#0c0c0d; color:#f4f5f7;
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif); text-transform:none; letter-spacing:0;
  font-synthesis:none; font-variant-numeric:tabular-nums; }
/* picture and room tag are looks, never targets: a click on Launch cannot land on them */
${PF} .sf-play__art { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
${PF} .sf-play__img { position:absolute; inset:-2%; width:104%; height:104%; object-fit:cover; object-position:64% 50%;
  opacity:0; transition:opacity 280ms ease-out; }
${PF} .sf-play__img.is-on { opacity:1; animation:sf-play-drift 30s ease-in-out infinite alternate; }
@keyframes sf-play-drift { from { transform:scale(1) translate3d(0, 0, 0); } to { transform:scale(1.06) translate3d(-1.2%, -.8%, 0); } }
/* No veil over the art. The words stand on an opaque panel, so the picture shows sharp and at full colour
   beside them, and nothing in it can show through behind the type. (A dark gradient washed across the
   whole frame used to turn the orange key art muddy and let a machine in the picture read as a shadow
   box stuck to the Play key.) */
${PF} .sf-play__shade { display:none; }
${PF} .sf-play__panel { position:absolute; left:0; top:0; bottom:0; transform:none; box-sizing:border-box;
  width:var(--sf-play-panel-width); padding:40px 32px 40px clamp(24px, 5vw, 72px);
  display:flex; flex-direction:column; justify-content:center; overflow:auto; overscroll-behavior:contain;
  background:var(--dp-fin-sheen), #0c0c0d; border-right:1px solid rgb(255 255 255 / .1);
  box-shadow:1px 0 0 var(--dp-fin-edge), 12px 0 36px rgb(0 0 0 / .45); scrollbar-width:thin; }
${PF} .sf-play__room { pointer-events:none; position:absolute; right:32px; bottom:28px; margin:0; max-width:40%; text-align:right;
  font:600 13px/1.2 var(--dp-face-read, "Instrument Sans"); letter-spacing:0; text-transform:none;
  color:rgb(255 255 255 / .84); background:var(--dp-fin-sheen), rgb(12 12 13 / .92); border:1px solid rgb(255 255 255 / .1);
  padding:8px 12px; border-radius:8px;
  box-shadow:var(--dp-fin-bevel), 0 6px 16px rgb(0 0 0 / .35); }
/* THE POWER STRIP: an opaque plate on the floor of the key art, under the ship ring and clear of the
   ship's sheet on the right and the room tag. Two columns; Telekinesis leads. */
${PF} .sf-play__powers { position:absolute; left:calc(var(--sf-play-panel-width) + 32px); bottom:28px; right:max(380px, 22vw); box-sizing:border-box;
  margin:0; padding:14px 16px 12px; border-radius:8px; max-height:40%; overflow:auto;
  background:var(--dp-fin-sheen), rgb(12 12 13 / .94); border:1px solid rgb(255 255 255 / .1);
  box-shadow:var(--dp-fin-bevel), 0 6px 16px rgb(0 0 0 / .35); }
${PF} .sf-play__powers[hidden] { display:none !important; }
${PF} .sf-play__powers-title { margin:0 0 8px; font:600 14px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none; color:var(--dp-lamp, #f2b950); }
${PF} .sf-play__powers-list { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px 22px; }
${PF} .sf-play__power { display:grid; grid-template-columns:52px minmax(0, 1fr); grid-template-areas:"key name" "key line"; column-gap:10px; row-gap:1px; align-items:center; }
${PF} .sf-play__power-key { grid-area:key; justify-self:start; min-width:44px; height:28px; padding:0 8px; box-sizing:border-box; display:grid; place-items:center;
  font:600 12px/1 var(--dp-face-mono, "Spline Sans Mono", monospace); letter-spacing:0; color:#f4f5f7; white-space:nowrap;
  background:var(--dp-fin-key-face), #1c1c1f; border:1px solid rgb(255 255 255 / .2); border-radius:5px; box-shadow:var(--dp-fin-key); }
${PF} .sf-play__power-name { grid-area:name; font:700 14px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif); color:#ffffff; }
${PF} .sf-play__power-line { grid-area:line; font:400 12.5px/1.35 var(--dp-face-read, "Instrument Sans", sans-serif); color:#a3a6ad; }
/* narrower or shorter windows: the plate keeps every key and name, and the sentence stays for Telekinesis only */
@media (max-width:1560px), (max-height:760px) {
  ${PF} .sf-play__powers { max-height:none; padding:10px 14px 8px; }
  ${PF} .sf-play__powers-list { gap:6px 14px; }
  ${PF} .sf-play__power { grid-template-columns:48px minmax(0, 1fr); grid-template-areas:"key name"; }
  ${PF} .sf-play__power-line { display:none; }
  ${PF} .sf-play__power--lead { grid-column:1 / -1; grid-template-areas:"key name" "key line"; }
  ${PF} .sf-play__power--lead .sf-play__power-line { display:block; }
}
${PF} .sf-play__power--lead .sf-play__power-key { border-color:var(--dp-lamp, #f2b950); color:var(--dp-lamp-hot, #ffd98c); }
${PF} .sf-play__power--lead .sf-play__power-name { color:var(--dp-lamp-hot, #ffd98c); }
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
  padding:10px 10px 10px 16px; background:var(--dp-fin-sheen), #141416; border:1px solid rgb(255 255 255 / .08); border-radius:8px;
  box-shadow:var(--dp-fin-bevel), 0 4px 12px rgb(0 0 0 / .3);
  transition:border-color 140ms ease-out, background-color 140ms ease-out; }
${PF} .sf-play-pick:hover { border-color:rgb(255 255 255 / .18); }
${PF} .sf-play-pick:focus-within { border-color:var(--dp-lamp, #f2b950);
  box-shadow:0 0 0 1px var(--dp-lamp, #f2b950), inset 0 1px 0 var(--dp-fin-hair-hi), 0 6px 18px rgb(0 0 0 / .38); }
${PF} .sf-play-pick__label { grid-area:label; font:500 13px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:#9a9da4; }
/* the steppers are keys a player can see they can press */
${PF} .sf-play-pick__step { width:32px; height:32px; margin:0; padding:0; display:grid; place-items:center; cursor:pointer;
  background:var(--dp-fin-key-face), #1c1c1f; border:1px solid rgb(255 255 255 / .12); border-radius:6px; color:#e6e7ea; box-shadow:var(--dp-fin-key);
  transition:color 140ms ease-out, background-color 140ms ease-out, border-color 140ms ease-out, transform var(--dp-d-press, 80ms) ease-out; }
${PF} .sf-play-pick__step:first-of-type { grid-area:prev; }
${PF} .sf-play-pick__step:last-of-type { grid-area:next; }
${PF} .sf-play-pick__step:hover { color:#ffffff; background:var(--dp-fin-key-face), #28282c; border-color:rgb(255 255 255 / .3); transform:translateY(-1px); }
${PF} .sf-play-pick__step:active { transform:translateY(1px); background:#303035; box-shadow:var(--dp-fin-key-down); }
${PF} .sf-play-pick__step[hidden] { display:grid !important; visibility:hidden; }
${PF} .sf-play-pick__step svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.75;
  stroke-linecap:round; stroke-linejoin:round; }
${PF} .sf-play-pick__face { grid-area:face; display:flex; align-items:center; gap:8px; min-width:0; }
${PF} .sf-play-pick__thumb { width:28px; height:28px; flex:none; object-fit:contain; }
${PF} .sf-play-pick__thumb[hidden] { display:none !important; }
${PF} .sf-play-pick__opts { min-width:0; flex:1; }
${PF} .sf-play-pick__opt { display:block; width:100%; min-height:28px; margin:0; padding:2px 4px; text-align:left; cursor:pointer;
  background:none; border:0; border-radius:6px; box-shadow:none; outline:none;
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
  cursor:pointer; border:0; border-radius:8px; color:#141414;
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
${PF} .sf-play__key { display:inline-flex; align-items:center; height:24px; padding:0 8px; border-radius:6px;
  border:0; background:rgb(0 0 0 / .12); font:600 12px/1 var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace);
  letter-spacing:0; text-transform:none; }
/* On the gold key the cap is an outline in the key's own ink. (A 12% black chip on the gold was a second,
   murkier gold — the cap hardly separated from the key. Frontend pass, 2026-11-27.) */
${PF} .sf-play__go .sf-play__key { border:1px solid rgb(20 20 20 / .58); background:rgb(255 255 255 / .2);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .45), 0 1px 0 rgb(20 20 20 / .35); }
${PF} .sf-play__alt { margin-top:12px; display:flex; flex-wrap:wrap; gap:8px; }
${PF} .sf-play__quiet { height:40px; margin:0; padding:0 14px; display:inline-flex; align-items:center; gap:10px; cursor:pointer;
  background:var(--dp-fin-key-face), #1a1a1d; border:1px solid rgb(255 255 255 / .12); border-radius:8px; box-shadow:var(--dp-fin-key);
  color:#f4f5f7; font:600 14px/1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0;
  text-transform:none; transition:border-color 140ms ease-out, background-color 140ms ease-out, transform var(--dp-d-press, 80ms) ease-out; }
${PF} .sf-play__quiet:hover { border-color:rgb(255 255 255 / .3); background:var(--dp-fin-key-face), #242428; transform:translateY(-1px); }
${PF} .sf-play__quiet:focus-visible { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:2px; }
${PF} .sf-play__quiet:active { transform:translateY(1px); box-shadow:var(--dp-fin-key-down); }
${PF} .sf-play__quiet-sub { font-weight:400; font-size:13px; letter-spacing:0; color:#9a9da4; }
${PF} .sf-play__back { margin-left:auto; }
${PF} .sf-play__key--quiet { background:rgb(0 0 0 / .35); color:#c9cbcf; box-shadow:var(--dp-fin-well); }
/* TRAITS-UI-1 — the ship choice is Adventure's yard ring with the six-stat sheet beside it. The
   ring owns the left of the art (the Foundry stays readable behind it); the sheet is one dark plate
   on the right, at the same 12px floor as the picks. The stage itself is pointer-transparent so the
   picture stays whole; only the names and the sheet take the pointer. */
${PF} .sf-play-ship { position:absolute; left:calc(var(--sf-play-panel-width) + 24px); right:24px; top:26px; bottom:70px;
  z-index:2; display:grid; grid-template-columns:minmax(0, 1fr) minmax(260px, 306px);
  grid-template-rows:auto minmax(0, 1fr); grid-template-areas:"head head" "yard sheet";
  gap:8px 24px; align-items:center; pointer-events:none; }
${PF} .sf-play-ship__head { grid-area:head; display:flex; align-items:baseline; gap:14px; padding:0 2px; z-index:140; }
${PF} .sf-play-ship__kicker { margin:0; font:600 12px/1.3 var(--dp-face-label, "Archivo", sans-serif);
  letter-spacing:.18em; text-transform:uppercase; color:rgb(255 255 255 / .7); }
${PF} .sf-play-ship__hint { margin:0; font:400 12px/1.35 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:0; text-transform:none; color:#9a9da4; }
${PF} .sf-play-ship__yard { grid-area:yard; position:relative; align-self:stretch; min-height:0; height:100%; }
/* Frame the turntable against the open air above the machinery on wide screens. */
${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__yard { top:-22vh; }
${PF} .sf-play-ship__stage { position:absolute; inset:0; }
${PF} .sf-play-ship__hero { position:absolute; left:15%; width:70%; top:29%; height:27%; }
/* each name sits on a dark pill (the title door scrim family) so it never reads bare over bright art */
${PF} .sf-play-ship .k-word { display:block; padding:5px 14px 6px; margin:0; background:rgb(12 12 13 / .72) !important; border:0 !important;
  border-radius:999px; box-shadow:none !important; color:rgb(255 255 255 / .92); text-align:center;
  font:600 17px/1.1 var(--dp-face-read, "Instrument Sans", sans-serif); letter-spacing:0; text-transform:none;
  text-shadow:0 1px 2px rgb(0 0 0 / .9), 0 2px 12px rgb(0 0 0 / .7); cursor:pointer; }
${PF} .sf-play-ship .k-word:is(:hover, :focus-visible) { color:#ffffff; outline:none; }
${PF} .sf-play-ship .k-word:focus-visible { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:3px; }
${PF} .sf-play-ship .k-word[aria-pressed="true"] { color:var(--dp-lamp-hot, #ffd98c); }
${PF} .sf-play-ship .k-word-sub { display:block; margin-top:3px; font:500 12px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif);
  letter-spacing:.14em; text-transform:uppercase; color:rgb(255 255 255 / .72); }
${PF} .sf-play-ship .k-word[aria-pressed="true"] .k-word-sub { color:var(--dp-lamp, #f2b950); }
${PF} .sf-play-ship__names > li { pointer-events:auto; opacity:1 !important; }
/* the arena art is a warm photograph, so the ring's bone marks need a little more light here than
   they do on New Game's void; the names stay bright choices rather than the rear dimming to 0.5 */
${PF} .sf-play-ship .orr-yard .orr-edge { stroke:rgb(255 240 214 / .55) !important; }
${PF} .sf-play-ship .orr-yard .orr-band { fill:rgb(255 240 214 / .035) !important; }
${PF} .sf-play-ship .orr-yard .orr-tick { stroke:rgb(255 244 226 / .4) !important; }
${PF} .sf-play-ship__sheet { grid-area:sheet; position:relative; z-index:140; align-self:center; padding:16px 16px 14px;
  background:var(--dp-fin-sheen), rgb(12 12 13 / .9); border:1px solid rgb(255 255 255 / .1); border-radius:10px;
  box-shadow:var(--dp-fin-bevel), 0 18px 48px rgb(0 0 0 / .45); pointer-events:auto; }
${PF} .sf-play-ship__hull { margin:0 0 3px; font:700 21px/1.05 var(--dp-face-display, "Archivo", sans-serif);
  letter-spacing:-.01em; text-transform:none; color:#ffffff; }
${PF} .sf-play-ship__role { margin:0 0 4px; font:600 12px/1.2 var(--dp-face-label, "Archivo", sans-serif);
  letter-spacing:.16em; text-transform:uppercase; color:var(--dp-lamp-hot, #ffd98c); }
${PF} .sf-play-ship__blurb { margin:0 0 8px; font:400 12px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:rgb(255 255 255 / .68); }
${PF} .sf-play-ship__sheet .sfs { max-width:none; }
${PF} .sf-play-ship__sheet .sfs__head { display:none !important; }
${PF} .sf-play-ship__sheet .sfs__word { font:600 13px/1.15 var(--dp-face-read, "Instrument Sans", sans-serif); text-transform:none; }
${PF} .sf-play-ship__sheet .sfs__class { color:var(--dp-lamp-hot, #ffd98c); font-size:12px; letter-spacing:.12em; }
${PF} .sf-play-ship__sheet .sfs__line { max-width:none; margin-top:3px; color:rgb(255 255 255 / .62); }
${PF} .sf-play-ship__sheet .sfs__stat { border-bottom-color:rgb(255 255 255 / .1); padding:4px 0 5px; }
${PF} .sf-play-ship__sheet .sfs__name { color:rgb(255 255 255 / .62); font-size:12px; }
${PF} .sf-play-ship__sheet .sfs__num { color:#ffffff; font-family:var(--dp-face-read, "Instrument Sans", sans-serif);
  font-weight:600; font-variant-numeric:tabular-nums; }
${PF} .sf-play-ship__sheet .sfs__pip { height:5px; border-radius:1.5px; background:var(--dp-fin-well-bg); box-shadow:var(--dp-fin-well); }
${PF} .sf-play-ship__sheet .sfs__pip.is-lit { background:var(--dp-fin-lit), rgb(255 253 248); box-shadow:0 0 0 1px rgb(255 255 255 / .18); }
${PF} .sf-play-ship__sheet .sfs__meaning { display:none; }
${PF} .sf-play-ship__exotic { margin-top:12px; padding-top:10px; border-top:1px solid rgb(255 255 255 / .12); }
${PF} .sf-play-ship__exotic[hidden] { display:none; }
${PF} .sf-play-ship__exotic-head { margin:0; font:600 12px/1.3 var(--dp-face-label, "Archivo", sans-serif);
  letter-spacing:.16em; text-transform:uppercase; color:#9a9da4; }
${PF} .sf-play-ship__exotic[data-earned="0"] .sf-play-ship__exotic-head { color:var(--dp-lamp, #f2b950); }
${PF} .sf-play-ship__exotic-name { margin:3px 0 0; font:600 15px/1.2 var(--dp-face-read, "Instrument Sans", sans-serif); color:#ffffff; }
${PF} .sf-play-ship__exotic-line { margin:3px 0 0; font:400 12px/1.4 var(--dp-face-read, "Instrument Sans", sans-serif);
  color:rgb(255 255 255 / .6); }
/* the phone composition: the stage sits in the panel's scroll column, under the title */
${PF} .sf-play-ship.is-inline { position:static; display:block; margin:6px 0 18px; }
${PF} .sf-play-ship.is-inline .sf-play-ship__head { margin-bottom:6px; }
${PF} .sf-play-ship.is-inline .sf-play-ship__yard { height:264px; }
${PF} .sf-play-ship.is-inline .sf-play-ship__hero { left:10%; width:80%; top:30%; height:32%; }
${PF} .sf-play-ship.is-inline .sf-play-ship__sheet { margin-top:12px; padding:12px 12px 10px; }
${PF} .sf-play-ship.is-inline .sfs__stats { grid-template-columns:1fr 1fr; column-gap:16px; }
${PF} .sf-play-ship.is-inline .sf-play-ship__names { position:absolute !important; left:0; right:0; bottom:0 !important;
  top:auto !important; display:flex !important; gap:8px; justify-content:space-between; }
${PF} .sf-play-ship.is-inline .sf-play-ship__names > li { position:static !important; transform:none !important;
  left:auto !important; top:auto !important; flex:1 1 0; min-width:0; opacity:1 !important; text-align:center;
  pointer-events:auto !important; }
${PF} .sf-play-ship.is-inline .orr-yard > svg.orr-svg,
${PF} .sf-play-ship.is-inline .orr-yard__back { display:none !important; }
${PF} .sf-play-ship.is-inline .orr-yard__model.is-rear { opacity:0 !important; visibility:hidden; }
@media (max-width:1440px) and (min-width:641px) {
  ${PF} .sf-play-ship { left:calc(var(--sf-play-panel-width) + 14px); right:14px; gap:8px 14px;
    grid-template-columns:minmax(0, 1fr) clamp(170px, 21.5vw, 252px); }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__hero { left:11%; width:78%; }
  ${PF} .sf-play-ship__sheet { padding:12px 12px 10px; }
}
@media (max-height:700px) {
  ${PF} .sf-play-ship { top:18px; bottom:54px; }
  ${PF} .sf-play-ship__sheet { padding:12px 12px 10px; }
  ${PF} .sf-play-ship__sheet .sfs__stat { padding:2px 0 3px; }
  ${PF} .sf-play-ship .k-word { font-size:15px; }
}
@media (max-width:640px) {
  ${PF} { --sf-play-panel-width:100%; }
  ${PF} .sf-play__panel { justify-content:flex-start !important; }
}
/* short windows (1366x650): the same stack, a little tighter */
@media (max-height:700px) {
  ${PF} .sf-play__panel { padding-top:24px; padding-bottom:24px; }
  ${PF} .sf-play__title { font-size:48px; }
  ${PF} .sf-play__pitch { margin:8px 0 16px; font-size:14px; }
  ${PF} .sf-play-pick { padding:6px 8px 6px 16px; }
  ${PF} .sf-play-pick--sub { padding:6px 8px 6px 16px; }
  ${PF} .sf-play__go { margin-top:16px; height:48px; }
}
/* phones: the art is a band across the top, the panel fills the rest and scrolls */
@media (max-width:640px) {
  ${PF} .sf-play__art { bottom:auto; height:34%; }
  ${PF} .sf-play__img { object-position:50% 50%; }
  ${PF} .sf-play__room { display:none; }
  ${PF} .sf-play__powers { display:none; }
  ${PF} .sf-play__panel { left:0; right:0; width:auto; top:auto; bottom:0; transform:none; padding:20px 16px 16px;
    max-height:calc(100% - 34%); border-right:0; border-top:1px solid rgb(255 255 255 / .1); }
  ${PF} .sf-play__title { font-size:44px; }
  ${PF} .sf-play__pitch { font-size:14px; margin:8px 0 16px; }
  ${PF} .sf-play-pick { grid-template-columns:minmax(0, 1fr) 32px 32px; grid-template-areas:"label label label" "face prev next" "line line line";
    padding:8px 8px 8px 12px; }
  ${PF} .sf-play-pick__line { padding:0 4px 2px; }
  ${PF} .sf-play__back { margin-left:auto; }
  ${PF} :is(.sf-play__quiet-sub, .sf-play__key) { display:none; }
}
/* a sideways phone (844x390): the panel is a half-width column, not the portrait phone's full-width sheet, and the
   inline ship stage made it ~880px tall. Centred, it overflowed above the scroll top, where no scroll reaches: the
   kicker, the Swarm title and its pitch were gone. The column starts at the top and reads tighter.
   Launch is the door's one action, so it stands on its own footer under the column: the column ends above it and
   nothing ever scrolls behind the key. (In the column's scroll it sat 540px below a 340px-tall phone.) */
@media (orientation:landscape) and (max-height:500px) {
  ${PF} .sf-play__panel { justify-content:flex-start !important; padding-top:14px; padding-bottom:14px;
    bottom:calc(62px + env(safe-area-inset-bottom, 0px)); }
  ${PF}::after { content:""; position:absolute; left:0; bottom:0; width:var(--sf-play-panel-width); box-sizing:border-box;
    height:calc(62px + env(safe-area-inset-bottom, 0px)); background:#0c0c0d; border-right:1px solid rgb(255 255 255 / .1); }
  ${PF} .sf-play__panel .sf-play__go { position:fixed; z-index:1; margin:0;
    left:calc(16px + env(safe-area-inset-left, 0px)); bottom:calc(9px + env(safe-area-inset-bottom, 0px));
    width:calc(var(--sf-play-panel-width) - 32px - env(safe-area-inset-left, 0px)); }
  ${PF} .sf-play__kicker { margin:0; }
  ${PF} .sf-play__title { font-size:34px; line-height:1.05; }
  /* the ship and its names come straight under the title; the three-line pitch follows the ship */
  ${PF} :is(.sf-play__kicker, .sf-play__title) { order:-2; }
  ${PF} .sf-play-ship.is-inline { order:-1; margin:8px 0 6px; }
  ${PF} .sf-play__pitch { margin:0 0 10px; font-size:13px; line-height:1.4; }
  ${PF} .sf-play-ship.is-inline .sf-play-ship__yard { height:150px; }
  ${PF} .sf-play__go { height:44px; }
  ${PF} .sf-play__alt { padding-bottom:14px; }
}
/* a short landscape window (an 844px-wide desktop window at 390px tall): the non-inline ship stage used to
   squeeze its yard and its 260px sheet side by side into the ~390px left beside the panel — names printed on
   top of each other, the sheet's words cut at the screen edge, the powers plate shrunk to a sliver whose
   title was severed by its own panel, and the room tag tangled with the exotic block. Short landscape stacks
   the stage instead: head, a compact yard with its names, then the sheet full-width with two-column stats.
   The powers plate and room tag stand down here (the portrait phone already hides both); the sheet keeps
   hull, role and stats, and the exotic keeps its name — its one-line goal is the row that was clipped. */
@media (orientation:landscape) and (max-height:600px) {
  ${PF} .sf-play__powers, ${PF} .sf-play__room { display:none; }
  ${PF} .sf-play-ship:not(.is-inline) { top:12px; bottom:12px; left:calc(var(--sf-play-panel-width) + 16px); right:16px;
    grid-template-columns:minmax(0, 1fr); grid-template-rows:auto minmax(0, 1fr) auto;
    grid-template-areas:"head" "yard" "sheet"; gap:6px 0; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__yard { top:0; height:auto; min-height:0; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__hero { left:14%; width:72%; top:6%; height:60%; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__names { --yard-fixed-names:1; position:absolute !important; left:0; right:0; bottom:0 !important;
    top:auto !important; display:flex !important; gap:8px; justify-content:space-between; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__names > li { position:static !important; transform:none !important;
    left:auto !important; top:auto !important; flex:1 1 0; min-width:0; opacity:1 !important; text-align:center;
    pointer-events:auto !important; }
  ${PF} .sf-play-ship:not(.is-inline) .orr-yard > svg.orr-svg,
  ${PF} .sf-play-ship:not(.is-inline) .orr-yard__back { display:none !important; }
  ${PF} .sf-play-ship:not(.is-inline) .orr-yard__model.is-rear { opacity:0 !important; visibility:hidden; }
  ${PF} .sf-play-ship:not(.is-inline) .k-word { font-size:14px; padding:4px 10px 5px; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__sheet { align-self:stretch; padding:10px 12px; margin:0; }
  ${PF} .sf-play-ship:not(.is-inline) .sfs__stats { grid-template-columns:1fr 1fr; column-gap:16px; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__blurb,
  ${PF} .sf-play-ship:not(.is-inline) .sfs__line,
  ${PF} .sf-play-ship:not(.is-inline) .sfs__verdict,
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__exotic-line { display:none; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__exotic { margin-top:4px; padding-top:4px; display:flex; align-items:baseline; gap:8px; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__exotic[hidden] { display:none; }
  ${PF} .sf-play-ship:not(.is-inline) .sf-play-ship__sheet-body > :is(.sf-play-ship__hull,.sf-play-ship__role) { display:inline; margin-right:8px; }
  ${PF} .sf-play-ship:not(.is-inline) .sfs__stat { padding:1px 0; }
}
@media (orientation:landscape) and (min-width:641px) and (max-height:520px) {
  ${PF} .sf-play__panel { padding-block:10px; }
  ${PF} .sf-play__title { font-size:28px; }
  ${PF} .sf-play__pitch { margin:4px 0 8px; line-height:1.25; }
  ${PF} .sf-play__picks { gap:5px; }
  ${PF} .sf-play__panel .sf-play-pick { padding:4px 6px; column-gap:4px; }
  ${PF} .sf-play__panel .sf-play-pick__line { line-height:1.2; }
  ${PF} .sf-play__go { flex:none; height:44px; margin-top:8px; }
  ${PF} .sf-play__panel .sf-play__powers { order:1; }
  ${PF} .sf-play__alt { margin-top:8px; order:2; }
}
/* the picks at a narrow panel: the 104px label column left the chosen face too narrow for long room and
   gun names ("Madame Kil…" at 844 wide). A shorter label and smaller steppers give the name its width. */
@media (orientation:landscape) and (max-height:600px) and (max-width:1100px) {
  ${PF} .sf-play__panel { padding-left:16px; padding-right:16px; }
  ${PF} .sf-play-pick { grid-template-columns:64px minmax(0, 1fr) 28px 28px; padding:8px 8px 8px 12px; }
  ${PF} .sf-play-pick--sub { padding:8px 8px 8px 12px; }
  ${PF} .sf-play-pick__step { width:28px; height:28px; }
  ${PF} .sf-play-pick__opt { font-size:15px; }
}

${PF} .sf-play__power--lead { display:block; grid-column:1 / -1; }
${PF} .sf-play__explain { width:100%; min-height:44px; display:grid; grid-template-columns:max-content minmax(0,1fr);
  grid-template-areas:"key name" "key grab" "key release" "details details"; align-items:center; gap:1px 10px;
  text-align:left; padding:2px 0; background:none; border:0; cursor:pointer; text-transform:none; letter-spacing:normal;
  font:500 13px/1.25 var(--dp-face-read, "Instrument Sans", sans-serif); color:#e0e4eb; }
${PF} .sf-play__explain:focus-visible { outline:2px solid var(--dp-lamp, #f2b950); outline-offset:3px; }
${PF} .sf-play__explain .sf-play__power-name::after { content:"  +"; }
${PF} .sf-play__explain[aria-expanded="true"] .sf-play__power-name::after { content:"  −"; }
${PF} .sf-play__grab { grid-area:grab; }
${PF} .sf-play__release { grid-area:release; }
${PF} .sf-play__details { grid-area:details; margin-top:6px; color:#bdc4d1; }
${PF} .sf-play__reward { margin:10px 0 0; color:var(--dp-lamp-hot,#ffd98c);
  font:600 13px/1.3 var(--dp-face-read, "Instrument Sans", sans-serif); text-align:center; }
${PF} .sf-play__reward:not([hidden]) + .sf-play__go { margin-top:6px; }
${PF} .sf-play__panel .sf-play__powers:not([hidden]) { display:block; position:static; max-height:none; flex:none;
  margin:6px 0 0; padding:6px 8px; }
${PF} .sf-play__panel .sf-play__powers-title, ${PF} .sf-play__panel .sf-play__power:not(.sf-play__power--lead) { display:none; }

  html.sf-reduce-motion ${PF} .sf-play__img.is-on { animation:none; }
  html.sf-reduce-motion ${PF} :is(.sf-play__img, .sf-play-pick, .sf-play-pick__step, .sf-play-pick__opt, .sf-play__go, .sf-play__quiet) { transition:none; }

html.sf-reduce-motion ${PF} .sf-play__img.is-on { animation:none; }
html.sf-reduce-motion ${PF} :is(.sf-play-pick__step, .sf-play__go, .sf-play__quiet):is(:hover, :active) { transform:none; }
html.sf-reduce-motion ${PF} :is(.sf-play__img, .sf-play-pick, .sf-play-pick__step, .sf-play-pick__opt, .sf-play__go, .sf-play__quiet) { transition:none; }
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
  border:1px solid rgb(255 255 255 / .26) !important; border-radius:8px !important;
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
/* --- the plain rearm: one balanced sheet --------------------------------------------------- */
${RA} > .k-stage { display:flex; flex-direction:column; }
${RA} .sf-cru-stage > .sf-cru-cards { margin-top:auto; margin-bottom:auto; width:min(1480px, 100%); align-self:center;
  align-items:stretch; }
${RA} .sf-cru-stage > .sf-cru-note { width:min(1480px, 100%); align-self:center; }
${RA} .sf-cru-wallet { font-family:var(--dp-face-read, "Instrument Sans") !important; font-variation-settings:normal;
  font-weight:600 !important; font-size:13px !important; font-variant-numeric:tabular-nums; letter-spacing:0;
  color:#f2b950 !important; }
/* --- the foot keycaps ---------------------------------------------------------------------- */
${FOOT} :is(.k-kbd, .dp-kbd, .sf-cru-kbd) { background:rgb(20 20 21 / .85) !important; border:1px solid rgb(255 255 255 / .38) !important; box-shadow:none !important;
  border-radius:8px !important; padding:2px 6px !important; margin-left:8px !important; color:rgb(255 255 255 / .66) !important;
  font-size:12px !important; letter-spacing:0 !important; }
${FOOT} :is(.k-kbd, .dp-kbd, .sf-cru-kbd) .k-kbd__paren { color:rgb(255 255 255 / .45) !important; }
/* TRAINING / QUICK PLAY are keys */
${D} .sf-crd-foot .k-words > li > button.k-word.orr-key:not(.k-word--primary) {
  display:inline-flex !important; align-items:center; box-sizing:border-box; min-height:38px !important; height:auto !important; padding:0 14px !important;
  font:600 13px/1 var(--dp-face-read, "Instrument Sans", system-ui, sans-serif) !important; letter-spacing:0 !important; text-transform:none;
  color:#ffffff !important; background:rgb(23 23 24 / .96) !important;
  border:1px solid rgb(255 255 255 / .34) !important; border-radius:8px !important;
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

/* ── Rearm and the equipment catalog: one gutter, plain tabs, cards that read (2026-11-23) ────── */
/* the tab rail (a rule, tick marks, a marker blade and a glow) said nothing a tab row needs; the tabs
   keep their own gold underline on the chosen one, with room between neighbours */
html body #screens > .k-screen.orr-crucible .sf-cru-filters .orr-stationrow__rule { display:none !important; }
html body #screens > .k-screen.orr-crucible .sf-cru-filters { gap:6px clamp(14px, 1.5vw, 28px) !important; }
/* the three offers stand on the same left and right edges as the title and the footer above and below */
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.orr-visual-armory .sf-cru-stage > .sf-cru-cards { width:100% !important; margin:0 !important; }
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.orr-visual-armory .sf-cru-stage > .sf-cru-cards > .sf-cru-card {
  flex:1 1 0 !important; min-width:0 !important; max-width:none !important; padding:16px 18px !important;
  border:1px solid rgb(255 255 255 / .12) !important; border-radius:10px !important; }
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.orr-visual-armory .sf-cru-stage > .sf-cru-cards > .sf-cru-card:is(:hover, :focus-visible) { border-color:rgb(255 255 255 / .32) !important; }
/* the card's name is its title: the brightest words on it */
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.orr-visual-armory .sf-cru-name { color:#ffffff !important; }
/* the thumbnail is a plain picture: no blue rim, no glow, and none of the 2px pips and 8px crest that
   could not be read at this size */
html body #screens > .k-screen.orr-crucible.orr-visual-armory .orr-rearm-card-thumb { border:1px solid rgb(255 255 255 / .14) !important; border-radius:8px !important;
  background:#1a1a1d !important; background-image:none !important; }
html body #screens > .k-screen.orr-crucible.orr-visual-armory .orr-rearm-card-thumb .sf-thumb__pips { display:none !important; }
/* the catalog's words start where the header's and the footer's do (the plates inset their text 18px), and
   its tabs get the same room between neighbours. The equipment screen carries the same classes as Rearm, so
   it is told apart by the one thing only it has (the search field); its stage and tab row are styled by the
   Deckplate module at a higher weight, so these carry the doubled classes to outrank it. */
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft.orr-armory.orr-armory.orr-visual-armory.orr-visual-armory .sf-cru-filters.sf-cru-filters { gap:8px clamp(14px, 1.5vw, 28px) !important; }
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft.orr-armory.orr-armory.orr-visual-armory.orr-visual-armory .sf-cru-stage.sf-cru-stage:has(.sf-cru-search) { padding-left:0 !important; padding-right:0 !important; }
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft.orr-armory.orr-armory.orr-visual-armory.orr-visual-armory .orr-armory-clear.orr-armory-clear {
  min-height:36px !important; padding:0 14px !important; border-radius:8px !important; border:1px solid rgb(255 255 255 / .14) !important;
  background:#1a1a1d !important; color:#f4f5f7 !important; font:600 14px/1 var(--dp-face-read, "Instrument Sans") !important; }
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft.orr-armory.orr-armory.orr-visual-armory.orr-visual-armory .orr-armory-clear.orr-armory-clear:hover { background:#242428 !important; border-color:rgb(255 255 255 / .3) !important; }
/* the purse is a plain card like the others: one hairline all round, the figure in gold */
html body #screens > .k-screen.orr-crucible.sf-crucible-draft.sf-crucible-draft.orr-armory.orr-armory.orr-visual-armory.orr-visual-armory .orr-armory-wallet.orr-armory-wallet {
  border:1px solid rgb(255 255 255 / .14) !important; border-radius:10px !important; background:#1a1a1d !important; background-image:none !important; box-shadow:none !important; }
${SWARM_FRONT_CSS}`;

export function injectCrucibleDoorLayouts(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, CRUCIBLE_DOOR_LAYOUT_CSS);
}
