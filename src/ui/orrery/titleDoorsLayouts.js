// TITLE-02 — the title is two doors (design/overhaul/08_INTERFACE.md §2; ledger A3, A11, A12): SWARM and
// ADVENTURE side by side over the live hero scene, a small row of plain words under them (Load, Settings,
// Help, Quit — and New Game when a save owns the Adventure door), the fine line (version, Credits,
// Achievements) at the foot. The same composition at every size: the doors stand in the lower left,
// clear of the hero; on a narrow screen they stack under the name.
//
// Layout and type only. The buttons, their data-action hooks, aria names and DOM order are the title's own
// (src/ui/screens/mainMenu.js). mainMenu marks the door items `of-title-door` + `is-adventure` / `is-swarm`
// and dresses each door button with `.of-door__art/__kicker/__name/__line/__go` spans; a door that steps
// down into the small row (New Game with a save) carries `of-title-row-item` and shows `.of-door__plain`.
//
// Type: Archivo (display) for the two door names only; Instrument Sans (read) for every other word.
// Grid: 4 px steps; doors pad 20/24; one radius (4 px). Motion: 160 ms ease-out, none under reduced motion.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const asset = (path) => {
  try { return new URL('../../../' + path, import.meta.url).href; } catch { return '../' + path; }
};
const ADVENTURE_IMG = asset('assets/ui/generated/stations/station_helios.webp');
const SWARM_IMG = asset('assets/ui/kit/assets/tiles/tile.mode.swarm@2x.png');
/* The title plate tag: the white spray smiley (assets/brand/punk-smiley-spray-white.png), sized and
   seated by the plate layer below — referenced here, never edited from this file. */
const PLATE_IMG = asset('assets/brand/punk-smiley-spray-white.png');
export const TITLE_PLATE_IMG_HREF = PLATE_IMG;
const STYLE_ID = 'sf-orrery-title-doors-layouts';
const T = 'html body #screens .of-title.orr-title--doors';
const BONE = '236 230 216';
const GOLD = 'var(--dp-hand, #f2b950)';
/* The frame's own outer gutter (--dp-margin, 64px by the frame's size step: 48px on a 1440 window).
   The name block sits inside the frame's padding, so the doors and the fine line stand on the same
   left edge as the name at every size. A hard 48px here put the name 16px right of the doors at 1920. */
const GUTTER = 'var(--dp-margin, 48px)';
const READ = "var(--dp-face-read, 'Instrument Sans'), system-ui, sans-serif";
const DISPLAY = "var(--dp-face-display, 'Archivo'), system-ui, sans-serif";
const EASE = 'cubic-bezier(.16, 1, .3, 1)';
const LIST = `${T} .of-title-actions > ul.dp-lit:not(.of-title-aside)`;
const DOOR_LI = `${LIST} > li.of-title-door`;
const DOOR = `${DOOR_LI} > button.of-door`;
const ROW_LI = `${LIST} > li:not(.of-title-door)`;
const ROW_BTN = `${ROW_LI} > button`;
const LAB = `${T} .of-title-actions > ul.of-title-aside`;

export const TITLE_DOORS_LAYOUT_CSS = `
body .sf-confirm__keys--choices { display:flex; flex-direction:column; align-items:stretch; }
body .sf-confirm__keys--choices .sf-confirm__key { width:100%; min-height:48px; justify-content:flex-start; text-align:left; white-space:normal; }
body .sf-confirm__keys--choices .sf-confirm__key:focus { outline:2px solid ${GOLD}; outline-offset:2px; color:#141414; background:${GOLD}; }

/* the stage: one column in the lower left — the doors, then the row. The frame (fixed, inset 0) is its
   containing block, so the body box must not claim it. */
${T} { font-synthesis:none; font-variant-numeric:tabular-nums; }
${T} > .dp-frame__body { position:static !important; transform:none !important; contain:none !important; }
${T} .of-title-actions {
  position:absolute !important; left:${GUTTER} !important; right:auto !important; top:auto !important;
  bottom:clamp(72px, 12vh, 104px) !important; transform:none !important;
  display:flex !important; flex-direction:column !important; gap:12px !important;
  width:min(980px, max(54vw, 560px), calc(100vw - 2 * ${GUTTER})) !important; max-width:none !important; min-height:0 !important; height:auto !important;
  /* the column is exactly as tall as its words: clipping it cut off every focus ring and shadow that
     a door or a row key draws outside itself, so keyboard focus was only a 1px change of border colour */
  overflow:visible !important;
  margin:0 !important; padding:0 !important; z-index:2; }
${T} .dp-title__eyebrow:empty { display:none !important; }
/* the title shows no flight HUD: its gauges, radar and comms strip belong to flight, and they sat over the row of small keys.
   Only while the title is the SHOWN screen: the screen manager keeps a hidden title mounted (aria-hidden, inert) for the
   whole session, so matching its bare presence hid the flight HUD for every flight after the title (12-07 08:44-15:00). */
html body[data-game-mode="menu"] :is(#hud, #pilot-portrait), html body:has(#screens .of-title.orr-title--doors:not([aria-hidden="true"])) :is(#hud, #pilot-portrait) { display:none !important; }
${T} .of-title-strap { margin:12px 0 0 !important; max-width:44ch; font:500 clamp(15px, 2.2vh, 18px)/1.4 ${READ}; letter-spacing:.01em;
  color:rgb(255 255 255 / .82); text-shadow:var(--dp-fin-ink-drop); }
/* the attention pool and lamp beads of the light kit say "awake" a second time; the doors say it themselves */
${T} .of-title-actions::before, ${T} .of-title-actions .dp-lit::before { display:none !important; }
${LIST} {
  display:flex !important; flex-wrap:wrap !important; align-items:stretch; gap:12px !important;
  margin:0 !important; padding:0 !important; list-style:none; width:100% !important; }
${LIST} > li { margin:0 !important; padding:0 !important; list-style:none; position:static !important; min-width:0; width:auto !important; max-width:none !important; }
${LIST} > li[hidden], ${LAB} > li[hidden], ${LAB}[hidden] { display:none !important; }
${LIST} > li.of-title-door { flex:1 1 calc(50% - 6px) !important; }
${LIST} > li.of-title-door.is-swarm { order:0; }
${LIST} > li.of-title-door.is-adventure { order:1; }
${ROW_LI} { order:2; flex:0 0 auto !important; }

/* ── THE PICTURE ───────────────────────────────────────────────────────────────────────────── */
/* The authored "Field at dusk" still is the title picture (CX-131 holds it; the mainMenu marker
   is data-attract="1", which only arms the slow plate drift). Nothing sets data-attract="live"
   any more, so this rule always holds the plate at full opacity. The title requests no stage:
   mainMenu marks itself data-k-stage="plate" and the plate is the whole picture. */
${T}[data-k-stage]:not([data-attract="live"]) .k-world--plate { opacity:1 !important; }

/* ── THE PLATE LAYER ─────────────────────────────────────────────────────────────────────────── */
/* A 2D layer over the authored backdrop (CSS only: no GL, no canvas, no module beyond this sheet):
   the white spray-smiley tag top right, clear of the wordmark (top left) and the doors (lower left),
   over a slow-drifting star sheet. It is decoration the menu never waits on — pointer events pass
   through it, so a press can never land on the layer instead of a door. The stage line under the tag
   is empty (and hidden) until titleEntry.js wires the live boot-stage ledger's label into it after
   Launch; the plate itself always stands. */
${T} .sf-title-plate {
  position:absolute; top:6vh; right:max(${GUTTER}, 5vw); z-index:1;
  width:clamp(230px, 27vw, 380px); display:flex; flex-direction:column; align-items:center;
  pointer-events:none; user-select:none; }
${T} .sf-title-plate__stars {
  position:absolute; inset:-22% -34%; overflow:hidden; pointer-events:none; opacity:.85;
  background:
    radial-gradient(1.5px 1.5px at 14% 18%, rgb(255 255 255 / .8) 50%, transparent 52%),
    radial-gradient(1px 1px at 30% 8%, rgb(255 255 255 / .55) 50%, transparent 52%),
    radial-gradient(2px 2px at 46% 26%, rgb(255 255 255 / .65) 50%, transparent 52%),
    radial-gradient(1px 1px at 58% 12%, rgb(255 255 255 / .5) 50%, transparent 52%),
    radial-gradient(1.5px 1.5px at 70% 32%, rgb(255 255 255 / .7) 50%, transparent 52%),
    radial-gradient(1px 1px at 84% 16%, rgb(255 255 255 / .55) 50%, transparent 52%),
    radial-gradient(1.5px 1.5px at 22% 52%, rgb(255 255 255 / .5) 50%, transparent 52%),
    radial-gradient(1px 1px at 66% 58%, rgb(255 255 255 / .45) 50%, transparent 52%),
    radial-gradient(1.5px 1.5px at 88% 70%, rgb(255 255 255 / .5) 50%, transparent 52%),
    radial-gradient(1px 1px at 38% 82%, rgb(255 255 255 / .4) 50%, transparent 52%);
  animation:sf-title-plate-drift 26s ease-in-out infinite alternate; }
@keyframes sf-title-plate-drift {
  from { transform:translate3d(-1.6%, -.6%, 0); }
  to { transform:translate3d(1.6%, 1%, 0); } }
${T} .sf-title-plate__art {
  display:block; width:100%; aspect-ratio:1/1; pointer-events:none;
  background:url("${PLATE_IMG}") center / contain no-repeat;
  /* screen blend keeps the white spray white over the dusk plate and lets the transparency stay clear */
  mix-blend-mode:screen; opacity:.92; transform:rotate(-5deg);
  filter:drop-shadow(0 8px 24px rgb(0 0 0 / .45)); }
${T} .sf-title-plate__stage {
  margin:12px 0 0; max-width:34ch; text-align:center;
  font:600 13px/1.4 ${READ}; letter-spacing:.04em; color:rgb(${BONE} / .9); text-shadow:var(--dp-fin-ink-drop); }
${T} .sf-title-plate__stage[hidden] { display:none !important; }
/* one tag on this title: the plate above replaces the faint ghost mark the frame sprayed behind it */
${T} > .sf-mark--title { display:none !important; }

/* the mark is flat at rest, as on the first-run prompt: the band of light that crossed it every eleven
   seconds was a sheen of the kind this pass took off the keys (frontend pass, 2026-11-26) */
${T} .dp-logotype::after { display:none !important; content:none !important; }

/* ── THE DOORS ─────────────────────────────────────────────────────────────────────────────── */
/* A door is a card: its picture fills the top at full colour, and the words stand on a flat caption
   block underneath. A dark gradient used to be washed over the whole picture so the type could sit on
   it, which turned both pictures muddy; with the type on its own block neither needs one. */
${DOOR} {
  position:relative !important; isolation:isolate; overflow:hidden !important; container-type:inline-size;
  display:flex !important; flex-direction:column !important; justify-content:safe flex-end !important; align-items:flex-start !important;
  /* the kit's lit item gaps its stacked lines by 16px; the caption sets its own spacing, or it runs
     32px taller than its margins and the name climbs into the picture */
  gap:0 !important;
  width:100% !important; height:clamp(300px, 50vh, 520px) !important; min-height:0 !important;
  margin:0 !important; padding:0 clamp(18px, 1.6vw, 28px) clamp(18px, 2.4vh, 26px) !important; box-sizing:border-box;
  text-align:left !important; white-space:normal !important; cursor:pointer;
  pointer-events:auto !important; touch-action:manipulation; user-select:none;
  /* the finish (shared --dp-fin-* vocabulary): a raised plate — a faint top-lit sheen on the caption
     block, a crisp dark bevel round the card and one static lift shadow onto the picture behind it */
  color:#f4f5f7 !important; background:var(--dp-fin-sheen), #141416 !important;
  border:1px solid rgb(255 255 255 / .12) !important; border-radius:10px !important; outline:none !important;
  box-shadow:var(--dp-fin-plate) !important; text-shadow:none !important;
  font:inherit !important; letter-spacing:0 !important; text-transform:none !important;
  font-synthesis:none; font-variant-numeric:tabular-nums;
  transform:none !important; opacity:1 !important;
  transition:border-color .16s ${EASE}, transform var(--dp-d-pop, .18s) ${EASE} !important; }
${DOOR} > * { pointer-events:none !important; user-select:none; }
${DOOR}::before, ${DOOR}::after { display:none !important; content:none !important; }
/* the picture is a clipped frame (the art span) around a painted plate (its ::before), so the awake zoom
   stays inside the frame: a scaled frame used to widen the door's scroll box by ~7px, which read as a
   horizontal clip to the layout checks */
${DOOR} > .of-door__art { position:absolute; left:0; right:0; top:0; bottom:0; height:auto; z-index:-1; pointer-events:none; overflow:hidden;
  border-radius:10px; }
${DOOR} > .of-door__art::before {
  content:""; position:absolute; inset:0;
  background:var(--door-img) var(--door-img-pos, center) / cover no-repeat;
  /* overscan 6% so the parallax never shows an edge; --px/--py are the pointer's place on the card (-1..1) */
  transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.06); transform-origin:50% 50%;
  transition:transform .4s ${EASE}; }
/* the picture is seated in the card: a lit rim along its top edge and a dark seam where it meets the
   caption block, so the two read as one machined part rather than a photo laid on a rectangle */
${DOOR} > .of-door__art::after {
  content:""; position:absolute; inset:0; pointer-events:none; border-radius:inherit;
  box-shadow:inset 0 1px 0 var(--dp-fin-hair-hi), inset 0 -1px 0 rgb(0 0 0 / .6), inset 0 -18px 18px -14px rgb(0 0 0 / .45); }
/* a bottom scrim under each door's picture: the card heading below it never reads over bright art */
${DOOR} > .of-door__art::after { background:linear-gradient(to top, rgb(10 10 12 / .97) 0%, rgb(10 10 12 / .9) 44%, rgb(10 10 12 / .5) 68%, rgb(10 10 12 / 0) 92%); }
${DOOR}[data-door="swarm"] > .of-door__art { --door-img:url("${SWARM_IMG}"); --door-img-pos:50% 42%; }
${DOOR}[data-door="adventure"] > .of-door__art { --door-img:url("${ADVENTURE_IMG}"); --door-img-pos:58% 46%; }
/* the kind of run is a small badge on the picture, inset from the card's corner as a badge on a photo is */
${DOOR} > .of-door__kicker {
  position:absolute; top:12px; left:12px; max-width:calc(100% - 24px); box-sizing:border-box; overflow-wrap:anywhere; padding:5px 8px; border-radius:6px;
  font:600 12px/1.2 ${READ}; letter-spacing:0; text-transform:none;
  color:rgb(255 255 255 / .92); background:var(--dp-fin-sheen), rgb(12 12 13 / .88); border:1px solid rgb(255 255 255 / .12);
  box-shadow:var(--dp-fin-bevel), 0 2px 6px rgb(0 0 0 / .35); }
${DOOR} > .of-door__name {
  display:block; max-width:100%; font:800 clamp(24px, min(7vh, 13cqw), 68px)/1.02 ${DISPLAY}; letter-spacing:-.02em; text-transform:none;
  color:#ffffff; text-shadow:none;
  /* a longer translation breaks inside the word before it can run past the card's clip */
  overflow-wrap:normal; word-break:keep-all; hyphens:none; white-space:nowrap; }
${DOOR} > .of-door__line {
  display:-webkit-box !important; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden !important;
  position:static !important; clip:auto !important; clip-path:none !important; width:auto !important; height:auto !important;
  max-width:38ch; min-height:2.9em; margin:8px 0 0 !important; padding:0 !important; overflow-wrap:anywhere;
  /* no orphan on the second line ("…in Madame Kiln's / Foundry"): the browser evened the break out */
  text-wrap:pretty;
  font:400 clamp(14px, 1.9vh, 16px)/1.45 ${READ} !important; letter-spacing:0 !important; text-transform:none !important;
  color:#c3c6cc !important; opacity:1 !important; text-shadow:none !important; }
/* the verbs this door is about: a key glyph and a word each, from the shared binding table */
${DOOR} > .of-door__verbs { display:flex; flex-wrap:wrap; gap:6px 14px; margin-top:14px; }
${DOOR} > .of-door__verb { display:inline-flex; align-items:center; gap:8px; font:500 13px/1 ${READ}; color:#d5d8de; }
${DOOR} > .of-door__verbs > .of-door__verb > .of-door__key { display:inline-flex; align-items:center; justify-content:center; min-width:24px; height:24px; padding:0 7px; box-sizing:border-box;
  border-radius:5px; font:700 12px/1 ${READ}; color:#f4f5f7; background:var(--dp-fin-key-face), rgb(255 255 255 / .06); box-shadow:var(--dp-fin-key); }
/* what the door knows about you: Swarm's best round, the bank on a save. Its row is always there so the
   card never changes height when it fills in. */
${DOOR} > .of-door__status { display:block; min-height:16px; margin-top:12px; font:600 12px/16px ${READ}; letter-spacing:.02em; color:${GOLD}; }
${LIST} > li.is-swarm > button.of-door > .of-door__status { font:600 14px/18px var(--dp-face-stencil, ${DISPLAY}); }
${DOOR} > .of-door__go {
  display:inline-flex; align-items:center; gap:8px; margin-top:10px; height:36px; padding:0 14px; border-radius:6px;
  font:600 14px/1 ${READ}; letter-spacing:0; text-transform:none;
  /* an outdented key: lit top edge, dark under-edge, a 2px step down to the card */
  color:#f4f5f7; background:var(--dp-fin-key-face), rgb(255 255 255 / .03); border:0;
  box-shadow:var(--dp-fin-key);
  transition:color .16s ${EASE}, background-color .16s ${EASE}, transform var(--dp-d-press, .08s) ${EASE}; }
${DOOR} > .of-door__go::after { content:"\\2192"; font-size:15px; letter-spacing:0; transition:transform .16s ${EASE}; }
/* awake — the pointer moves focus, so exactly one door is ever lit, and the lit edge is its focus mark
   too: a 2px gold edge (the 1px border and a 1px ring flush against it). */
${DOOR}:is(:hover, :focus, [data-awake]) {
  border-color:${GOLD} !important;
  /* the awake door lifts 2px off the row; its shadow is a second static value, never an animated one */
  transform:translateY(-2px) !important;
  box-shadow:0 0 0 1px ${GOLD}, inset 0 1px 0 rgb(255 236 196 / .24), 0 14px 32px rgb(0 0 0 / .48) !important; }
${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__art::before { transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.1); }
/* the primary action shows on the lit door only (its space is always held, so nothing shifts); a screen
   with no hover shows it on every door */
@media (hover:hover) and (pointer:fine) {
  ${DOOR} > .of-door__go { opacity:0; transform:translateY(6px); }
  ${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__go { opacity:1; transform:none; }
}
${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__go { color:#141414; background:var(--dp-fin-lit), ${GOLD};
  box-shadow:var(--dp-fin-key), 0 4px 14px rgb(242 185 80 / .24); }
${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__go::after { transform:translateX(3px); }
${DOOR}:active { transform:translateY(0) scale(.985) !important; transition-duration:.08s !important; }
${DOOR}:active > .of-door__go { transform:translateY(1px); box-shadow:var(--dp-fin-key-down); }
${DOOR}[aria-disabled="true"] { cursor:progress; }
${DOOR}[aria-disabled="true"] > .of-door__go { opacity:.6; }
/* LOADING — the screen behind this door has not registered yet: the card is dimmed, its line says
   "Loading…" (mainMenu swaps the text), and the pointer gets no lift, no lit edge and no press. It is
   still a real stop and a real click (the loading screen opens and the door follows). A focused door
   keeps its gold edge: that is the keyboard's mark, not the pointer's. */
${DOOR}[data-loading="1"] { opacity:.55 !important; cursor:progress; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) {
  border-color:rgb(255 255 255 / .12) !important; transform:none !important; box-shadow:var(--dp-fin-plate) !important; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__art::before { transform:scale(1.06); }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__go {
  color:#f4f5f7; background:var(--dp-fin-key-face), rgb(255 255 255 / .03); box-shadow:var(--dp-fin-key); transform:none; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__go::after { transform:none; }

/* ── THE SMALL ROW ─────────────────────────────────────────────────────────────────────────── */
${ROW_BTN} {
  position:relative !important; display:inline-flex !important; align-items:center !important; justify-content:center !important;
  min-height:40px !important; height:40px; padding:0 14px !important; margin:0 !important; box-sizing:border-box;
  font:600 14px/1 ${READ} !important; letter-spacing:0 !important; text-transform:none !important; white-space:nowrap;
  /* the row keys are the same outdented key as the doors' own, at rest on the picture */
  color:#f4f5f7 !important; background:var(--dp-fin-key-face), #1a1a1d !important;
  border:1px solid rgb(255 255 255 / .12) !important; border-radius:8px !important; outline:none !important;
  box-shadow:var(--dp-fin-key), 0 6px 16px rgb(0 0 0 / .3) !important; text-shadow:none !important; transform:none !important; opacity:1 !important; cursor:pointer;
  font-synthesis:none;
  transition:color .16s ${EASE}, background-color .16s ${EASE}, border-color .16s ${EASE}, transform var(--dp-d-press, .08s) ${EASE} !important; }
${ROW_BTN}::before, ${ROW_BTN}::after { display:none !important; content:none !important; }
${ROW_BTN} .dp-lit__note { display:none !important; }
${ROW_BTN}:is(:hover, :focus, [data-awake]) { color:#ffffff !important; background:var(--dp-fin-key-face), #242428 !important; border-color:rgb(255 255 255 / .3) !important;
  transform:translateY(-1px) !important; }
${ROW_BTN}:focus-visible { outline:2px solid ${GOLD} !important; outline-offset:2px !important; }
${ROW_BTN}:active { transform:translateY(1px) !important; box-shadow:var(--dp-fin-key-down) !important; transition-duration:.08s !important; }
${ROW_BTN}.dp-lit__item--danger:is(:hover, :focus) { color:#ff8a70 !important; border-color:rgb(255 122 92 / .6) !important; }
${ROW_BTN}[aria-disabled="true"] { color:rgb(255 255 255 / .4) !important; cursor:progress; }
${ROW_BTN}[data-loading="1"] { color:rgb(255 255 255 / .4) !important; cursor:progress; }
${ROW_BTN}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) {
  color:rgb(255 255 255 / .4) !important; background:var(--dp-fin-key-face), #1a1a1d !important; border-color:rgb(255 255 255 / .12) !important;
  transform:none !important; box-shadow:var(--dp-fin-key), 0 6px 16px rgb(0 0 0 / .3) !important; }
/* ── THE LAB ROW (dev switch only: ?titleLab=1) ────────────────────────────────────────────── */
${LAB} { display:flex !important; flex-wrap:wrap; gap:8px !important; margin:0 !important; padding:8px 0 0 !important; border-top:1px dashed rgb(${BONE} / .2); list-style:none; }
${LAB} > li { margin:0 !important; list-style:none; position:static !important; }
${LAB} .dp-lit__item { min-height:32px; padding:0 12px !important; font:500 12px/1 ${READ} !important; letter-spacing:.08em !important; text-transform:uppercase;
  color:rgb(${BONE} / .8) !important; background:rgb(8 10 14 / .6) !important; border:1px dashed rgb(${BONE} / .3) !important; border-radius:4px !important; }
${LAB} .dp-lit__item::before, ${LAB} .dp-lit__item::after { display:none !important; }
${LAB} .dp-lit__note { display:none !important; }
${LAB} .dp-lit__item:is(:hover, :focus) { color:#fff !important; border-color:rgb(${BONE} / .7) !important; }

/* ── THE FINE LINE ─────────────────────────────────────────────────────────────────────────── */
${T} > .dp-frame__foot { grid-area:auto !important; position:absolute !important; left:${GUTTER} !important; right:${GUTTER} !important; bottom:clamp(20px, 4vh, 32px) !important; top:auto !important; margin:0 !important; padding:0 !important;
  display:flex !important; flex-wrap:wrap; align-items:center; gap:4px 8px; font:500 13px/1.4 ${READ} !important; letter-spacing:0 !important; text-transform:none; opacity:1 !important; }
/* Credits · Achievements on the left; the build string stands apart at the far right, quieter and in
   tabular figures, so the line reads as two links and a stamp rather than one run-on sentence */
${T} > .dp-frame__foot > .of-title-foot__dot { opacity:.6; }
/* the build string belongs to Credits (which prints the version); the title face carries none of it */
${T} > .dp-frame__foot > .of-title-build { display:none !important; }
${T} > .dp-frame__foot > .of-title-build { margin-left:auto; display:inline-flex; align-items:center; gap:8px;
  font:500 12px/1.4 ${READ}; letter-spacing:.06em; font-variant-numeric:tabular-nums; }
${T} > .dp-frame__foot > .of-title-build, ${T} > .dp-frame__foot > .of-title-build * { color:rgb(255 255 255 / .55) !important; }
/* a soft scrim under the fine line so it reads over bright rock; it bleeds past the line on every side and
   fades out, so it has no edge of its own */
${T} > .dp-frame__foot::before { content:''; position:absolute; z-index:-1; pointer-events:none; left:calc(-1 * ${GUTTER}); right:calc(-1 * ${GUTTER}); bottom:calc(-1 * clamp(20px, 4vh, 32px)); height:calc(100% + 96px);
  background:linear-gradient(to top, rgb(8 10 14 / .82), rgb(8 10 14 / 0)); }
${T} > .dp-frame__foot, ${T} > .dp-frame__foot * { color:rgb(255 255 255 / .82) !important; text-shadow:var(--dp-fin-ink-drop) !important; }
${T} > .dp-frame__foot .dp-menu__item--fine { font:600 13px/1 ${READ} !important; letter-spacing:0 !important; text-transform:none !important; min-height:28px; padding:4px 6px !important;
  border-radius:2px; transition:color .16s ${EASE}; background:none !important; border:0 !important; cursor:pointer; }
/* the line's first word starts on the gutter like the name and the doors above it; its 6px of key
   padding hangs into the margin, where there is nothing to collide with */
${T} > .dp-frame__foot .dp-menu__item--fine:first-child { margin-left:-6px; }
${T} > .dp-frame__foot .dp-menu__item--fine:is(:hover, :focus) { color:#fff !important; text-decoration:underline; text-underline-offset:4px; text-decoration-color:${GOLD}; }
${T} > .dp-frame__foot .dp-menu__item--fine:focus-visible { outline:2px solid ${GOLD} !important; outline-offset:2px; }

/* a short window: the doors give height before anything overlaps */
@media (max-height:620px) and (min-width:701px) {
  ${T} .of-title-actions { bottom:56px !important; }
  ${DOOR} { height:clamp(230px, 42vh, 250px) !important; padding:0 16px 14px !important; }
  ${DOOR} > .of-door__line { font-size:13px !important; -webkit-line-clamp:2; }
  ${DOOR} > .of-door__verbs { display:none; }
  ${DOOR} > .of-door__go { margin-top:8px; }
}
/* a narrow screen: the doors stack under the name, full width, then the row */
@media (max-width:700px) {
  ${T} .of-title-actions { position:relative !important; left:auto !important; bottom:auto !important; width:100% !important; margin:24px 0 0 !important; }
  ${LIST} > li.of-title-door { flex:1 1 100% !important; }
  ${DOOR} { height:auto !important; min-height:0 !important; padding:144px 16px 14px !important; justify-content:flex-start !important; }
  ${DOOR} > .of-door__art { bottom:auto; height:132px; border-radius:10px 10px 0 0; }
  ${DOOR} > .of-door__verbs, ${DOOR} > .of-door__status { display:none; }
  ${DOOR} > .of-door__go { opacity:1 !important; transform:none !important; }
  ${DOOR} > .of-door__kicker { display:none; }
  ${T} { overflow-y:auto !important; overscroll-behavior:contain; }
  ${T} > .dp-frame__body { overflow:visible !important; max-height:none !important; }
  ${DOOR} > .of-door__line { min-height:0; }
  ${T} > .dp-frame__foot { position:relative !important; left:auto !important; right:auto !important; bottom:auto !important; margin:24px 0 0 !important; }
  ${DOOR} > .of-door__go { margin-top:12px; }
  /* the plate shrinks into the top-right corner, clear of the stacked doors and the name */
  ${T} .sf-title-plate { top:10px; right:12px; width:clamp(118px, 36vw, 168px); }
  ${T} .sf-title-plate__stage { margin-top:8px; font-size:12px; }
  ${ROW_LI} { flex:1 1 calc(50% - 6px) !important; }
  ${ROW_BTN} { width:100% !important; min-height:44px !important; height:44px; }
}
/* the phone deck's row doors (mobileScreenLayouts) are a name and a verb: no strip, no status */
${T}.orr-title--phone .of-door__verbs, ${T}.orr-title--phone .of-door__status { display:none !important; }
${T}.orr-title--phone > .dp-frame__body { z-index:2; }
${T}.orr-title--phone .of-title-actions > ul.dp-lit > li.is-swarm > button.of-door { flex-wrap:wrap !important; }
${T}.orr-title--phone .of-title-actions > ul.dp-lit > li.is-swarm > button.of-door > .of-door__status {
  display:block !important; order:3; flex-basis:100%; margin:0 !important;
}
${T}.orr-title--phone .of-door__go { opacity:1 !important; transform:none !important; }
/* reduced motion is the game's setting (html.sf-reduce-motion), never the OS query alone */
html.sf-reduce-motion ${DOOR}, html.sf-reduce-motion ${DOOR} > *, html.sf-reduce-motion ${ROW_BTN} { transition:none !important; }
html.sf-reduce-motion ${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__art::before { transform:none; transition:none; }
html.sf-reduce-motion ${DOOR}:active, html.sf-reduce-motion ${ROW_BTN}:active { transform:none !important; }
html.sf-reduce-motion ${DOOR}:is(:hover, :focus, [data-awake]), html.sf-reduce-motion ${ROW_BTN}:is(:hover, :focus, [data-awake]) { transform:none !important; }
html.sf-reduce-motion ${DOOR}:active > .of-door__go { transform:none; }
html.sf-reduce-motion ${T} .sf-title-plate__stars { animation:none; }
`;

/**
 * Mount the plate layer (spray tag, star drift, empty stage line) into the title root, once.
 * mainMenu builds the frame before it calls injectTitleDoorsLayouts, so the root is already there
 * on the live route and on the bench (which mounts the same screen). Returns the plate element,
 * or null on a document without the title or without DOM room for it — the layer is decoration
 * and must never stall the menu.
 */
export function mountTitlePlate(doc = globalThis.document) {
  if (!doc || typeof doc.createElement !== 'function' || typeof doc.querySelector !== 'function') return null;
  const root = doc.querySelector('[data-screen="mainMenu"]') || doc.querySelector('.of-title');
  if (!root || typeof root.appendChild !== 'function') return null;
  const existing = typeof root.querySelector === 'function' ? root.querySelector('.sf-title-plate') : null;
  if (existing) return existing;
  const plate = doc.createElement('div');
  plate.className = 'sf-title-plate';
  plate.setAttribute('aria-hidden', 'true');
  const stars = doc.createElement('span');
  stars.className = 'sf-title-plate__stars';
  const art = doc.createElement('span');
  art.className = 'sf-title-plate__art';
  const stage = doc.createElement('p');
  stage.className = 'sf-title-plate__stage';
  stage.setAttribute('data-title-plate-stage', '');
  stage.hidden = true;
  stage.textContent = '';
  plate.appendChild(stars);
  plate.appendChild(art);
  plate.appendChild(stage);
  root.appendChild(plate);
  return plate;
}

export function injectTitleDoorsLayouts(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  const existing = doc.getElementById(STYLE_ID);
  if (existing) { if (existing.textContent !== TITLE_DOORS_LAYOUT_CSS) existing.textContent = TITLE_DOORS_LAYOUT_CSS; }
  else ensureStyle(doc, STYLE_ID, TITLE_DOORS_LAYOUT_CSS);
  mountTitlePlate(doc);
}
