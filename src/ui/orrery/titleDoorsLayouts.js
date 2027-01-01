// TITLE-02 — the title is two doors (design/overhaul/08_INTERFACE.md §2; ledger A3, A11, A12): SWARM and
// ADVENTURE side by side over the live hero scene, a small row of plain words under them (Load, Settings,
// Help, Quit — and New Game when a save owns the Adventure door), the fine line (version, Credits,
// Achievements) at the foot. The same composition at every size: the doors stand in the bare hangar wall
// on the left, their words ending at the wall's foot, clear of the hull on the deck; the small row and the
// fine line stand on the deck below them. On a narrow screen they stack under the name.
//
// Layout and type only. The buttons, their data-action hooks, aria names and DOM order are the title's own
// (src/ui/screens/mainMenu.js). mainMenu marks the door items `of-title-door` + `is-adventure` / `is-swarm`
// and dresses each door button with `.of-door__art/__kicker/__name/__line/__go` spans; a door that steps
// down into the small row (New Game with a save) carries `of-title-row-item` and shows `.of-door__plain`.
//
// The look (fh2-x-title-and-run-over): the doors are freight-bay doors in a hangar wall. Each is a lit
// threshold — the mode's picture in a printed dark frame, a lamp bar over it and a hazard sill under it —
// with the door's name in the stencil below. The awake door's threshold lights up and its name gets a
// sprayed amber swipe. LOAD / SETTINGS / HELP are plain stencil words. Field Hardware tokens only: lamp
// amber, bone ink, flat printed fields, lit edges; no glass, no rounded cards, no key chips.
// Type: SpaceFace Stencil for the hero words (door names, the row); Instrument Sans for every other word.
// Motion belongs to the art and stencil. The two door hit areas never move.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

/* The two bays behind the doors (Codex Astra, 12-13; masters art/masters/title/{swarm,adventure}.png):
   Swarm is the furnace launch deck, hulls nosing out of the Foundry glare; Adventure is the sunlit
   orbital quay over a blue planet. Each is painted at twice the largest door picture (484x343 at
   1920) and framed for it, so it fills the threshold centred, with room for the awake zoom. */
const ADVENTURE_IMG = runtimeAssetUrl('assets/ui/generated/title/adventure-x3.webp', import.meta.url);
const SWARM_IMG = runtimeAssetUrl('assets/ui/generated/title/swarm-x3.webp', import.meta.url);
/* The spray swipe behind the awake door's name: one brush stroke, ragged at both ends, used as a mask
   over the lamp amber (produced art at the size it is shown; the colour stays a token). */
const SWIPE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 80" preserveAspectRatio="none">'
  + '<path d="M10 20 C60 12 120 17 170 11 S270 6 312 12 L304 20 316 27 302 33 318 41 300 48 314 56 298 63'
  + ' C240 70 170 66 110 72 S40 76 6 70 L16 62 2 55 14 47 4 40 18 33 6 26 Z"/>'
  + '<path d="M40 8 L120 6 112 10 44 12 Z M200 72 L280 69 276 74 206 76 Z"/></svg>';
export const TITLE_SWIPE_MASK = `url("data:image/svg+xml,${encodeURIComponent(SWIPE_SVG)}")`;
const STYLE_ID = 'sf-orrery-title-doors-layouts';
const T = 'html body #screens .of-title.orr-title--doors';
// T and everything built from it starts at html, so the Motion class goes on that html, not above it.
const still = (selector) => selector.replace(/^html /, 'html.sf-reduce-motion ');
const BONE = '236 230 216';
const GOLD = 'var(--dp-hand, #f2b950)';
/* The frame's own outer gutter (--dp-margin, 64px by the frame's size step: 48px on a 1440 window).
   The name block sits inside the frame's padding, so the doors and the fine line stand on the same
   left edge as the name at every size. A hard 48px here put the name 16px right of the doors at 1920. */
const GUTTER = 'var(--dp-margin, 48px)';
const READ = "var(--dp-face-read, 'Instrument Sans'), system-ui, sans-serif";
const DISPLAY = "var(--dp-face-display, 'Archivo'), system-ui, sans-serif";
const STENCIL = `var(--dp-face-stencil, "SpaceFace Stencil", ${DISPLAY})`;
const INK = 'var(--dp-ink, #e8e2d4)';
const WALL = '#0d0e11';
const EASE = 'cubic-bezier(.16, 1, .3, 1)';
/* WHERE THE WALL IS. The title stands on the hangar plate (menuFrames.js TITLE_PLATE_SRC: 1920x1080, drawn
   cover and pinned right), so one plate pixel is PLATE_PX of the window at any aspect, and plate point (x, y)
   lands at (100vw - (1920 - x) * PLATE_PX, 50vh + (y - 540) * PLATE_PX). The bare wall meets the deck at plate
   y 748. The issued hull stands on the deck to the right: above the wall's foot its leading edge is at plate
   x 1012 and runs up and away, two pixels right for every one up; its nose and the lamp pool under it are on
   the deck. The doors are bays IN that wall, so their words end at the wall's foot (the small row keeps its
   seat on the deck), and the Adventure door keeps its name and line left of the hull's edge where it stands
   furthest left: the far end of the idle drift (kit.css k-plate-drift, scale 1.1 after a 1.4% shift left).
   The drift only ever moves the wall's foot down, so the words never meet the deck. */
const PLATE_PX = 'max(100vw / 1920, 100vh / 1080)';
const WALL_Y = 748;
const WALL_FOOT = `calc(50vh + ${WALL_Y - 540} * ${PLATE_PX})`;
const HULL_X = 1012, HULL_RISE = 2, DRIFT_SCALE = 1.1, DRIFT_SHIFT = 0.014, HULL_CLEAR = 24;
const fix = (n) => Number(n.toFixed(2));
/** The window x a word must stay left of, `above` px over the wall's foot: the hull's edge at the drift's far
    end (x' = 1.1x - 6.54vw about the centre; the drift lowers the plate, so the row under the word only rises
    and its edge only moves right of this), less HULL_CLEAR. */
const hullEdge = (above) => {
  const rise = fix(HULL_RISE * above - HULL_CLEAR);
  return `calc(${fix((DRIFT_SCALE - (DRIFT_SCALE - 1) / 2 - DRIFT_SCALE * DRIFT_SHIFT) * 100)}vw`
    + ` - ${fix(DRIFT_SCALE * (1920 - HULL_X))} * ${PLATE_PX} ${rise < 0 ? '-' : '+'} ${Math.abs(rise)}px)`;
};
/* The small row's seat on the deck (the column's foot) and the room the doors leave above them for the name
   block: the wordmark (34vw at 11.4:1, screenLayouts.js) and the strap under it end 44px below the mark, and the
   doors keep 40px clear of that. */
const STAGE_FOOT = 'clamp(72px, 12vh, 104px)';
const HEAD_CLEAR = `calc(${GUTTER} + clamp(25px, 2.98vw, 58px) + 84px)`;
/* The stage column is two doors wide, held left of the hull's edge at the height of the Adventure door's name
   (96px over the wall's foot), but never under the 560px two doors need to stand: a window squarer than 4:3,
   or a browser snapped to half a screen, keeps whole doors and lets the halo carry the words. The Adventure
   line wraps before it reaches the edge at its own lowest row (24px over the foot; 2px in a short window,
   where the line is one row and the status is gone). Its left edge is the second door's: the gutter, half the
   stage and half the 12px gap. It never narrows past two rows of its words (22ch), for the same reason. */
const STAGE_W = `min(980px, max(54vw, 560px), calc(100vw - 2 * ${GUTTER}), max(560px, calc(${hullEdge(96)} - ${GUTTER})))`;
const adventureLine = (above) => `max(22ch, min(40ch, calc(${hullEdge(above)} - ${GUTTER} - ${STAGE_W} / 2 - 6px)))`;
/* On a window squarer than 4:3 the hull rises into the door words' corner even so: a tight dark halo under the
   ink drop keeps every word readable on lit metal without a box behind it. */
const DOOR_INK = 'var(--dp-fin-ink-drop), 0 0 3px rgb(5 6 9 / .85), 0 0 12px rgb(5 6 9 / .7)';
const LIST = `${T} .of-title-actions > ul.dp-lit:not(.of-title-aside)`;
const DOOR_LI = `${LIST} > li.of-title-door`;
const DOOR = `${DOOR_LI} > button.of-door`;
const ROW_LI = `${LIST} > li:not(.of-title-door)`;
const ROW_BTN = `${ROW_LI} > button`;
const MOVING = 'html:not(.sf-reduce-motion, .sf-reduce-flash) body #screens .of-title.orr-title--doors[data-title-lit="motion"]';
const LAB = `${T} .of-title-actions > ul.of-title-aside`;
/* the desk title: the doors side by side in one row (the phone sheet and the mobile kit stack them, and their
   own layouts seat them) */
const DESK = 'html:not([data-sf-mobile="1"]) body #screens .of-title.orr-title--doors:not(.orr-title--phone) .of-title-actions > ul.dp-lit:not(.of-title-aside)';
const LIFT = `${DESK} > li.of-title-door`;
const ADVENTURE_LINE = `${DESK} > li.is-adventure > button.of-door > .of-door__line`;

export const TITLE_DOORS_LAYOUT_CSS = `
body .sf-confirm__keys--choices { display:flex; flex-direction:column; align-items:stretch; }
body .sf-confirm__keys--choices .sf-confirm__key { width:100%; min-height:48px; justify-content:flex-start; text-align:left; white-space:normal; }
body .sf-confirm__keys--choices .sf-confirm__key:focus { outline:2px solid ${GOLD}; outline-offset:2px; color:#141414; background:${GOLD}; }

/* the stage: one column on the left — the doors in the wall, then the row on the deck. The frame (fixed,
   inset 0) is its containing block, so the body box must not claim it. */
${T} { font-synthesis:none; font-variant-numeric:tabular-nums; }
${T} > .dp-frame__body { position:static !important; transform:none !important; contain:none !important; }
${T} .of-title-actions {
  position:absolute !important; left:${GUTTER} !important; right:auto !important; top:auto !important;
  bottom:${STAGE_FOOT} !important; transform:none !important;
  display:flex !important; flex-direction:column !important; gap:12px !important;
  width:${STAGE_W} !important; max-width:none !important; min-height:0 !important; height:auto !important;
  /* the column is exactly as tall as its words: clipping it cut off every focus ring and shadow that
     a door or a row key draws outside itself, so keyboard focus was only a 1px change of border colour */
  overflow:visible !important;
  margin:0 !important; padding:0 !important; z-index:2; }
${T} .dp-title__eyebrow:empty { display:none !important; }
/* the title shows no flight HUD: its gauges, radar and comms strip belong to flight, and they sat over the row of small keys.
   Only while the title is the SHOWN screen: the screen manager keeps a hidden title mounted (aria-hidden, inert) for the
   whole session, so matching its bare presence hid the flight HUD for every flight after the title (12-07 08:44-15:00). */
html body[data-game-mode="menu"] :is(#hud, #pilot-portrait), html body[data-k-screen="mainMenu"][data-k-screen="mainMenu"][data-k-screen="mainMenu"]:not(#_) :is(#hud, #pilot-portrait) { display:none !important; }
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
/* the doors rise off the row until their words end 22px over the wall's foot: the row's top (the stage foot,
   its 44px and the 12px gap) less the wall's foot. The 22px keeps the pitch line off the hull's nose. */
${LIFT} { margin-bottom:max(0px, calc(50vh - ${STAGE_FOOT} - 34px - ${WALL_Y - 540} * ${PLATE_PX})) !important; }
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
/* The title's one spray smiley is the frame's own tag (createBrandMark 'title', menuFrames.js; sized
   and seated by styles/brand-mark.css). The plate layer only carries the stage line under it: empty
   (and hidden) until titleEntry.js wires the live boot-stage ledger's label into it after Launch.
   Pointer events pass through it, so a press can never land on the layer instead of a door. */
${T} .sf-title-plate {
  position:absolute; top:calc(3vh + min(40vh, 30vw) + 8px); right:6vw; z-index:1;
  width:min(40vh, 30vw); display:flex; flex-direction:column; align-items:center;
  pointer-events:none; user-select:none; }
${T} .sf-title-plate__stage {
  margin:0; max-width:34ch; text-align:center;
  font:600 13px/1.4 ${READ}; letter-spacing:.04em; color:rgb(${BONE} / .9); text-shadow:var(--dp-fin-ink-drop); }
${T} .sf-title-plate__stage[hidden] { display:none !important; }

/* the mark is flat at rest, as on the first-run prompt: the band of light that crossed it every eleven
   seconds was a sheen of the kind this pass took off the keys (frontend pass, 2026-11-26) */
${T} .dp-logotype::after { display:none !important; content:none !important; }

/* ── THE DOORS ─────────────────────────────────────────────────────────────────────────────── */
/* A door is a freight-bay door in the hangar wall: its threshold (the picture) fills the top in a printed
   dark frame, and the words stand on the wall under it. The button is a column; the threshold takes what
   the words leave. */
${DOOR} {
  position:relative !important; isolation:isolate; overflow:visible !important; container-type:inline-size;
  display:flex !important; flex-direction:column !important; justify-content:flex-end !important; align-items:flex-start !important;
  gap:0 !important;
  width:100% !important; height:clamp(280px, min(50vh, calc(${WALL_FOOT} - ${HEAD_CLEAR})), 520px) !important; min-height:0 !important;
  margin:0 !important; padding:0 0 2px !important; box-sizing:border-box;
  text-align:left !important; white-space:normal !important; cursor:pointer;
  pointer-events:auto !important; touch-action:manipulation; user-select:none;
  color:${INK} !important; background:none !important;
  border:0 !important; border-radius:0 !important; outline:none !important;
  box-shadow:none !important; text-shadow:${DOOR_INK} !important;
  font:inherit !important; letter-spacing:0 !important; text-transform:none !important;
  font-synthesis:none; font-variant-numeric:tabular-nums;
  transform:none !important; opacity:1 !important;
  transition:transform var(--dp-d-pop, .18s) ${EASE} !important; }
${DOOR} > * { pointer-events:none !important; user-select:none; }
${DOOR}::before, ${DOOR}::after { display:none !important; content:none !important; }
/* THE THRESHOLD: the picture (::before, overscanned for the pointer parallax) under the door's printed
   frame (::after): dark jambs and lintel with a bone hairline inside them, the lamp bar over the opening
   and its light falling in, and the hazard sill along the floor. */
${DOOR} > .of-door__art {
  position:relative; order:0; flex:1 1 auto; align-self:stretch; min-height:0; margin:0 0 14px;
  overflow:hidden; border-radius:0; background:#07080a; pointer-events:none; }
${DOOR} > .of-door__art::before {
  content:""; position:absolute; inset:0;
  background:var(--door-img) center / cover no-repeat;
  /* a door at rest is a dim threshold; the awake one is lit (below) */
  filter:brightness(.84) saturate(.93);
  transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.06); transform-origin:50% 50%;
  transition:transform .4s ${EASE}, filter .2s ${EASE}; }
${DOOR} > .of-door__art::after {
  content:""; position:absolute; inset:0; pointer-events:none;
  --door-edge:transparent;
  /* top to bottom of the paint order: the lamp bar on the lintel, the jamb indicator lamps, the lit
     inner edge (awake only), the hazard sill, the hazard faces on the jambs, the steel frame, and the
     lamp's light falling into the opening */
  background:
    linear-gradient(var(--door-lamp, rgb(150 220 255 / .8)), var(--door-lamp, rgb(150 220 255 / .8))) 50% 5px / 34% 4px no-repeat,
    radial-gradient(circle, rgb(255 86 60) 0 2px, rgb(255 86 60 / .4) 3px, transparent 6px) left 1px top 46% / 12px 12px no-repeat,
    radial-gradient(circle, rgb(255 86 60) 0 2px, rgb(255 86 60 / .4) 3px, transparent 6px) right 1px top 46% / 12px 12px no-repeat,
    linear-gradient(var(--door-edge), var(--door-edge)) left 14px top 14px / 2px calc(100% - 24px) no-repeat,
    linear-gradient(var(--door-edge), var(--door-edge)) right 14px top 14px / 2px calc(100% - 24px) no-repeat,
    linear-gradient(var(--door-edge), var(--door-edge)) left 14px top 14px / calc(100% - 28px) 2px no-repeat,
    repeating-linear-gradient(-45deg, rgb(242 185 80 / .92) 0 8px, rgb(16 16 18 / .95) 8px 16px) left 0 bottom 0 / 100% 10px no-repeat,
    repeating-linear-gradient(-45deg, rgb(${BONE} / .42) 0 5px, transparent 5px 10px) left 4px bottom 14px / 6px 38% no-repeat,
    repeating-linear-gradient(-45deg, rgb(${BONE} / .42) 0 5px, transparent 5px 10px) right 4px bottom 14px / 6px 38% no-repeat,
    linear-gradient(${WALL}, ${WALL}) left 0 top 0 / 14px 100% no-repeat,
    linear-gradient(${WALL}, ${WALL}) right 0 top 0 / 14px 100% no-repeat,
    linear-gradient(${WALL}, ${WALL}) left 0 top 0 / 100% 14px no-repeat,
    radial-gradient(60% 46% at 50% 0%, var(--door-wash, rgb(150 220 255 / .14)), transparent 74%);
  box-shadow:inset 0 0 0 1px rgb(${BONE} / .14); }
${DOOR}[data-door="swarm"] > .of-door__art { --door-img:url("${SWARM_IMG}"); }
${DOOR}[data-door="adventure"] > .of-door__art { --door-img:url("${ADVENTURE_IMG}"); }
/* the name: the stencil, big, on the wall under its door */
${DOOR} > .of-door__name {
  position:relative; z-index:0; order:1; display:block; max-width:100%; margin:0 0 0 -4px; padding:4px 18px 6px 4px;
  font:800 clamp(30px, min(6.2vh, 12cqw), 60px)/.95 ${STENCIL}; letter-spacing:.02em; text-transform:uppercase;
  color:${INK}; text-shadow:${DOOR_INK};
  overflow-wrap:normal; word-break:keep-all; hyphens:none; white-space:nowrap;
  transition:none; }
/* the spray swipe behind the awake door's name (one brush stroke, lamp amber) */
${DOOR} > .of-door__name::before {
  content:""; position:absolute; z-index:-1; inset:-4px -10px -6px -12px; pointer-events:none;
  background:var(--dp-lamp, #f2b950);
  -webkit-mask:${TITLE_SWIPE_MASK} center / 100% 100% no-repeat; mask:${TITLE_SWIPE_MASK} center / 100% 100% no-repeat;
  opacity:0; transform:scaleX(.72); transform-origin:0 50%;
  transition:opacity .14s ${EASE}, transform .22s ${EASE}; }
/* the kind of run, stencilled small under the name */
${DOOR} > .of-door__kicker {
  order:2; position:static; display:block; max-width:100%; margin:6px 0 0; padding:0; border:0; border-radius:0;
  background:none; box-shadow:none; overflow-wrap:anywhere;
  font:800 15px/1.1 ${STENCIL}; letter-spacing:.1em; text-transform:uppercase; color:rgb(${BONE} / .78); }
${DOOR} > .of-door__line {
  display:-webkit-box !important; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden !important;
  order:3; position:static !important; clip:auto !important; clip-path:none !important; width:auto !important; height:auto !important;
  max-width:40ch; min-height:2.9em; margin:8px 0 0 !important; padding:0 !important; overflow-wrap:anywhere;
  /* no orphan on the second line ("…in Madame Kiln's / Foundry"): the browser evened the break out */
  text-wrap:pretty;
  font:400 clamp(13px, 1.8vh, 15px)/1.45 ${READ} !important; letter-spacing:0 !important; text-transform:none !important;
  color:rgb(${BONE} / .72) !important; opacity:1 !important; text-shadow:${DOOR_INK} !important; }
${ADVENTURE_LINE} { max-width:${adventureLine(24)}; }
/* what the door knows about you: Swarm's best round, the bank on a save. Its row is always there so the
   door never changes height when it fills in. */
${DOOR} > .of-door__status { order:4; display:block; min-height:16px; margin-top:6px; font:600 12px/16px ${READ}; letter-spacing:.02em; color:${GOLD}; }
${LIST} > li.is-swarm > button.of-door > .of-door__status { font:800 13px/16px ${STENCIL}; letter-spacing:.04em; }
/* On the desk it hangs straight under the threshold, over the door's name: the parked hull climbs away to the
   right, so a door's lowest row is where its nose lies and the save line printed there could not be read. */
${DESK} > li.of-title-door > button.of-door > .of-door__status { order:0; margin:-8px 0 2px; }
/* the verb the door takes: the press is the door itself on a pointer screen; the phone's row doors show it */
${DOOR} > .of-door__go { order:5; display:none; }
/* awake — the pointer moves focus, so exactly one door is ever lit: its threshold lights up, the inner
   edge of its frame turns lamp amber and the amber swipe sprays in behind its name. */
${DOOR}[data-awake] > .of-door__art::before {
  filter:none; transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.1); }
${DOOR}[data-awake] > .of-door__art::after {
  --door-lamp:rgb(255 214 140); --door-wash:rgb(255 200 120 / .22); --door-edge:${GOLD}; }
${DOOR}[data-awake] > .of-door__name { color:#15120d; text-shadow:none; }
${DOOR}[data-awake] > .of-door__name::before { opacity:1; transform:none; }
${DOOR}[data-awake] > .of-door__kicker { color:${INK}; }
/* The print opens on the two pictures in sequence. Never clip the button,
   its focus ring or the description, even on the very first frame. */
@media (forced-colors:none) {
  ${MOVING}[data-attract="1"] .dp-logotype {
    transform-origin:left center; animation:sf-title-strike 360ms cubic-bezier(.18,.86,.24,1) backwards; }
  ${MOVING}[data-attract="1"] .of-door__shutter {
    position:absolute; inset:0 -25%; pointer-events:none;
    background:linear-gradient(90deg,#ff624a 0 3px, #110f0a 3px 7px, #f7b83d 7px 22px, #0d141a 22px);
    animation:sf-bay-open 390ms cubic-bezier(.16,.74,.24,1) 35ms both; }
  ${MOVING}[data-attract="1"] [data-door="adventure"] .of-door__shutter { animation-delay:95ms; }
  ${MOVING} .of-door__name { transform-origin:left center; transition:translate 200ms ${EASE}, scale 150ms ${EASE}; }
  ${MOVING} .of-door[data-awake] .of-door__name { translate:5px 0; }
  ${MOVING} .of-door[data-awake] .of-door__name::before {
    animation:sf-door-brush 260ms cubic-bezier(.16,.78,.28,1); }
  ${MOVING} .of-door:not([data-loading], [aria-disabled="true"]):active .of-door__name {
    scale:.965 .91; transition-duration:55ms; }
}
@keyframes sf-title-strike {
  0% { transform:translateX(-14px) scale(.82,1.15); }
  60% { transform:scale(1.015,.97); }
  100% { transform:none; }
}
@keyframes sf-bay-open {
  from { transform:translateX(0) skewX(-13deg); }
  to { transform:translateX(100%) skewX(-13deg); }
}
@keyframes sf-door-brush {
  0% { transform:scale(.84,.74) rotate(-3deg); }
  54% { transform:scale(1.04,1.08) rotate(.6deg); }
  100% { transform:none; }
}
${DOOR}:focus-visible,
html.sf-gamepad-focus ${DOOR}:focus { outline:2px solid ${GOLD} !important; outline-offset:4px !important; }
${DOOR}:active { transform:translateY(1px) !important; transition-duration:.08s !important; }
${DOOR}[aria-disabled="true"] { cursor:progress; }
/* LOADING — the screen behind this door has not registered yet: the door is dimmed, its line says
   "Loading…" (mainMenu swaps the text), and the pointer lights nothing. It is still a real stop and a
   real click (the loading screen opens and the door follows). A focused door keeps its lit threshold:
   that is the keyboard's mark, not the pointer's. */
${DOOR}[data-loading="1"] { opacity:.55 !important; cursor:progress; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) { transform:none !important; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__art::before { filter:brightness(.84) saturate(.93); transform:scale(1.06); }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__name { color:${INK}; text-shadow:${DOOR_INK}; }
${DOOR}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) > .of-door__name::before { opacity:0; }

/* ── THE SMALL ROW ─────────────────────────────────────────────────────────────────────────── */
/* LOAD / SETTINGS / HELP (and Quit in the desktop shell) are plain stencil words on the wall; the lit
   one turns amber over a lamp rule. Load is there only when a save exists (mainMenu showTitleLoad). */
${ROW_BTN} {
  position:relative !important; display:inline-flex !important; align-items:center !important; justify-content:flex-start !important;
  min-height:44px !important; height:44px; padding:0 2px !important; margin:0 28px 0 0 !important; box-sizing:border-box;
  font:800 20px/1 ${STENCIL} !important; letter-spacing:.06em !important; text-transform:uppercase !important; white-space:nowrap;
  color:${INK} !important; background:none !important;
  border:0 !important; border-radius:0 !important; outline:none !important;
  box-shadow:none !important; text-shadow:var(--dp-fin-ink-drop) !important; transform:none !important; opacity:1 !important; cursor:pointer;
  font-synthesis:none;
  transition:color .16s ${EASE}, box-shadow .16s ${EASE} !important; }
${ROW_BTN}::before { display:none !important; content:none !important; }
${ROW_BTN}::after {
  content:"" !important; display:block !important; position:absolute !important; pointer-events:none;
  inset:auto 0 2px 0 !important; width:auto !important; height:5px !important; margin:0 !important;
  background:linear-gradient(currentColor,currentColor) left center / calc(100% - 24px) 3px no-repeat,
    repeating-linear-gradient(115deg,currentColor 0 3px,transparent 3px 6px) right center / 20px 100% no-repeat !important;
  transform-origin:left center; transform:scaleX(0) !important; box-shadow:none !important; }
${MOVING} .of-title-actions li:not(.of-title-door) > button::after { transition:transform 185ms ${EASE} !important; }
${ROW_BTN}:is(:hover,:focus,[data-awake]):not([aria-disabled="true"],[data-loading="1"])::after { transform:scaleX(1) !important; }
${ROW_BTN} .dp-lit__note { display:none !important; }
${ROW_BTN}:is(:hover, :focus, [data-awake]) { color:var(--dp-lamp-hot, #ffd98c) !important; }
${ROW_BTN}:focus-visible,
html.sf-gamepad-focus ${ROW_BTN}:focus { outline:2px solid ${GOLD} !important; outline-offset:4px !important; }
${ROW_BTN}:active { transform:translateY(1px) !important; transition-duration:.08s !important; }
${ROW_BTN}.dp-lit__item--danger:is(:hover, :focus, [data-awake]) { color:#ff8a70 !important; }
${ROW_BTN}.dp-lit__item--danger:focus-visible,
html.sf-gamepad-focus ${ROW_BTN}.dp-lit__item--danger:focus { outline:2px solid #ff8a70 !important; outline-offset:4px !important; }
${ROW_BTN}[aria-disabled="true"], ${ROW_BTN}[data-loading="1"] { color:rgb(${BONE} / .45) !important; cursor:progress; }
${ROW_BTN}[data-loading="1"]:is(:hover, :active):not(:focus):not([data-awake]) {
  color:rgb(${BONE} / .45) !important; box-shadow:none !important; transform:none !important; }
/* ── THE LAB ROW (dev switch only: ?titleLab=1) ────────────────────────────────────────────── */
${LAB} { display:flex !important; flex-wrap:wrap; gap:8px !important; margin:0 !important; padding:8px 0 0 !important; border-top:1px dashed rgb(${BONE} / .2); list-style:none; }
${LAB} > li { margin:0 !important; list-style:none; position:static !important; }
${LAB} .dp-lit__item { min-height:32px; padding:0 12px !important; font:500 12px/1 ${READ} !important; letter-spacing:.08em !important; text-transform:uppercase;
  color:rgb(${BONE} / .8) !important; background:rgb(8 10 14 / .6) !important; border:1px dashed rgb(${BONE} / .3) !important; border-radius:4px !important; }
${LAB} .dp-lit__item::before, ${LAB} .dp-lit__item::after { display:none !important; }
${LAB} .dp-lit__note { display:none !important; }
${LAB} .dp-lit__item:is(:hover, :focus) { color:#fff !important; border-color:rgb(${BONE} / .7) !important; }

/* ── THE FINE LINE ─────────────────────────────────────────────────────────────────────────── */
${T} > .of-title-stopped {
  position:absolute; z-index:4; bottom:calc(clamp(20px, 4vh, 32px) + 32px); left:${GUTTER}; right:${GUTTER};
  display:flex; align-items:center; gap:4px 12px; flex-wrap:wrap; font:500 16px/1.25 ${READ};
  color:#B7B4A6; text-shadow:var(--dp-fin-ink-drop); pointer-events:none;
}
${T} > .of-title-stopped .dp-menu__item--fine {
  pointer-events:auto; background:none !important; border:0 !important; padding:6px 4px !important;
  font:600 16px/1.25 ${READ} !important; letter-spacing:0 !important; text-transform:none !important;
  color:#fff !important; cursor:pointer; text-shadow:var(--dp-fin-ink-drop);
}
${T} > .of-title-stopped button:is(:focus,:hover) { text-decoration:underline ${GOLD}; text-underline-offset:4px; }
${T} > .of-title-stopped button:focus-visible { outline:2px solid ${GOLD} !important; }
${T} > .dp-frame__foot { grid-area:auto !important; position:absolute !important; left:${GUTTER} !important; right:${GUTTER} !important; bottom:clamp(20px, 4vh, 32px) !important; top:auto !important; margin:0 !important; padding:0 !important;
  display:flex !important; flex-wrap:wrap; align-items:center; gap:4px 8px; font:500 13px/1.4 ${READ} !important; letter-spacing:0 !important; text-transform:none; opacity:1 !important; }
/* Credits · Achievements on the left; the build string stands apart at the far right, quieter and in
   tabular figures, so the line reads as two links and a stamp rather than one run-on sentence */
${T} > .dp-frame__foot > .of-title-foot__dot { opacity:.6; }
/* the build string belongs to Credits (which prints the version); the title face carries none of it */
${T} > .dp-frame__foot > .of-title-build { display:none !important; }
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
${T} > .dp-frame__foot .dp-menu__item--fine:is(:hover, :focus, [data-awake]) { color:#fff !important; text-decoration:underline; text-underline-offset:4px; text-decoration-color:${GOLD}; }
${T} > .dp-frame__foot .dp-menu__item--fine:focus-visible,
html.sf-gamepad-focus ${T} > .dp-frame__foot .dp-menu__item--fine:focus { outline:2px solid ${GOLD} !important; outline-offset:2px; }

/* a short window: the doors give height before anything overlaps */
@media (max-height:620px) and (min-width:701px) {
  ${T} .of-title-actions { bottom:56px !important; }
  /* no row to spare: the note stands beside Settings and Help */
  ${T} > .of-title-stopped { left:calc(${GUTTER} + 270px); bottom:62px; }
  ${LIFT} { margin-bottom:max(0px, calc(50vh - 112px - ${WALL_Y - 540} * ${PLATE_PX})) !important; }
  ${DOOR} { height:clamp(230px, min(46vh, calc(${WALL_FOOT} - ${HEAD_CLEAR})), 280px) !important; }
  ${DOOR} > .of-door__art { margin-bottom:10px; }
  ${DOOR} > .of-door__line { font-size:13px !important; min-height:0; -webkit-line-clamp:1; }
  ${ADVENTURE_LINE} { max-width:${adventureLine(2)}; }
  ${DOOR} > .of-door__status { display:none; }
}
/* a narrow screen: the doors stack under the name, full width, then the row */
/* A short desktop still needs a separate masthead. At 844x390 a fixed
   230px door used to print the title and the first picture on each other. */
@media (min-width:701px) and (max-height:490px) {
  ${T}:not(.orr-title--phone) .of-title-actions { bottom:50px !important; gap:6px !important; }
  ${LIFT} { margin-bottom:0 !important; }
  ${DOOR} { height:clamp(114px,calc(100dvh - 232px),224px) !important; }
  ${DOOR} > .of-door__art { margin-bottom:6px; }
  ${DOOR} { background:linear-gradient(0deg,#070d14e8,transparent 80%) !important; }
  ${DOOR} > :is(.of-door__name,.of-door__kicker,.of-door__line,.of-door__status) { padding-inline:10px !important; margin-inline:0 !important; box-sizing:border-box; }
  ${DOOR} > .of-door__kicker { font-size:13px; letter-spacing:.04em; }
  ${DOOR} > .of-door__name { font-size:clamp(21px,6vh,28px); padding-block:2px; }
}
@media (min-width:701px) and (max-height:358px) {
  ${DOOR} > .of-door__line { display:none; }
}
@media (max-width:700px) {
  ${T} .of-title-actions { position:relative !important; left:auto !important; bottom:auto !important; width:100% !important; margin:24px 0 0 !important; }
  ${LIST} > li.of-title-door { flex:1 1 100% !important; }
  ${LIFT} { margin-bottom:0 !important; }
  ${ADVENTURE_LINE} { max-width:40ch; }
  ${DOOR} { height:auto !important; min-height:0 !important; padding:0 0 14px !important; justify-content:flex-start !important; }
  ${DOOR} > .of-door__art { flex:0 0 clamp(148px, 48vw, 240px); height:clamp(148px, 48vw, 240px); margin-bottom:10px; }
  ${DOOR} > .of-door__status { display:none; }
  ${DOOR} > .of-door__go { display:inline-flex; margin-top:10px; font:800 14px/1 ${STENCIL}; letter-spacing:.06em; text-transform:uppercase; color:${GOLD}; }
  ${DOOR} > .of-door__kicker { display:none; }
  /* the swipe stays on the screen: the door stands on the gutter, so the stroke starts at the name */
  ${DOOR} > .of-door__name { margin-left:0; padding-left:2px; }
  ${DOOR} > .of-door__name::before { inset:-4px -8px -6px -2px; }
  ${T} { overflow-y:auto !important; overscroll-behavior:contain; }
  ${T} > .dp-frame__body { overflow:visible !important; max-height:none !important; }
  ${DOOR} > .of-door__line { min-height:0; }
  ${T} > .of-title-stopped { position:relative; inset:auto; margin-top:16px; }
  ${T} > .dp-frame__foot { position:relative !important; left:auto !important; right:auto !important; bottom:auto !important; margin:24px 0 0 !important; }
  /* the stage line sits under the shrunk tag in the top-right corner (brand-mark.css: 84px at top 46px) */
  ${T} .sf-title-plate { top:134px; right:12px; width:clamp(118px, 36vw, 168px); align-items:flex-end; }
  ${T} .sf-title-plate__stage { font-size:12px; }
  ${ROW_LI} { flex:1 1 calc(50% - 6px) !important; }
  ${ROW_BTN} { width:100% !important; min-height:44px !important; height:44px; margin:0 !important; }
  /* A snapped desktop window keeps the desktop button labels. Let the
     footer follow their intrinsic height even when a save is present. */
  ${T}:not(.orr-title--phone) {
    grid-template-rows:max-content minmax(max-content,1fr) max-content !important;
    padding:clamp(16px, 6vw, 36px) !important; }
  ${T}:not(.orr-title--phone) > .dp-frame__body { display:block !important; min-height:max-content !important; }
  ${T}:not(.orr-title--phone) .of-title-actions { min-width:0 !important; max-height:none !important; }
}
/* The shutter is 1920 x 1080, cover, right-centred. Its two strips ride the same drift as the paint and tag. */
${T}[data-attract="1"] .k-world--plate { animation-iteration-count:1; animation-fill-mode:forwards; }
${T} .of-hangar-light {
  position:absolute; right:0; top:50%; width:max(100vw, 177.77778vh); aspect-ratio:1920/1080;
  transform:translateY(-50%); pointer-events:none; }
${T} .of-hangar-light::before, ${T} .of-hangar-light::after {
  content:""; position:absolute; width:4.6%; height:1.6%; transform:rotate(-24deg);
  background:radial-gradient(ellipse, #fffade, #ffb84980 52%, transparent 72%); opacity:0; }
${T} .of-hangar-light::before { left:73.8%; top:6.5%; }
${T} .of-hangar-light::after { left:78.7%; top:2.6%; }
${T}[data-attract="1"] .of-hangar-light::before { animation:sf-lamp .42s .06s both; }
${T}[data-attract="1"] .of-hangar-light::after { animation:sf-lamp .42s .18s both; }
@keyframes sf-lamp { from { opacity:0; } 35% { opacity:.82; } to { opacity:.21; } }

/* The air shares ::before's centre and zoom. Match cover even in a shallow
   phone bay. Only reflections move within this 968 x 686 coordinate system. */
${DOOR} > .of-door__art { container-type:size; }
${DOOR} .of-door__air {
  position:absolute; left:50%; top:50%; width:max(100cqw, 141.10787cqh); aspect-ratio:968/686;
  translate:-50% -50%; transform-origin:50% 50%; pointer-events:none;
  transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.06);
  transition:transform .4s ${EASE}; }
${DOOR}[data-awake] .of-door__air {
  transform:translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.1); }
${DOOR} .of-door__air::before, ${DOOR} .of-door__air::after {
  content:""; position:absolute; opacity:0; }
${DOOR}[data-awake] .of-door__air::before, ${DOOR}[data-awake] .of-door__air::after { opacity:.56; }
/* A short ratchet of light over the striped lintel. */
${DOOR} .of-door__air > i {
  position:absolute; left:32%; top:5.3%; width:36%; height:2.8%; opacity:0;
  background:repeating-linear-gradient(-55deg,#ffcf65 0 7%,transparent 7% 16%); }
${T}[data-attract="1"] .of-door__air > i { animation:sf-tick .28s .26s both; }
@keyframes sf-tick {
  from { transform:translateX(-5%); opacity:0; }
  70% { transform:translateX(1%); opacity:.5; }
  to { transform:none; opacity:.15; } }
/* Centre hull tooth and paired drive vents. */
${DOOR}[data-door="swarm"] .of-door__air::before {
  left:42%; top:52%; width:16%; height:10%;
  clip-path:polygon(0 100%, 36% 0, 64% 0, 100% 100%, 74% 100%, 60% 66%, 40% 66%, 26% 100%);
  background:linear-gradient(transparent, #ffb334, #fff3bf); }
${DOOR}[data-door="swarm"] .of-door__air::after {
  inset:0; background:radial-gradient(ellipse 5% 2.8% at 33.5% 74%, #fff4ac, #ff721399 60%, transparent),
    radial-gradient(ellipse 5% 2.8% at 66.5% 74%, #fff4ac, #ff721399 60%, transparent); }
${DOOR}[data-door="swarm"][data-awake] .of-door__air::before { animation:sf-seat .32s both; }
${DOOR}[data-door="swarm"][data-awake] .of-door__air::after { animation:sf-drive .36s .22s both; }
@keyframes sf-seat {
  from { transform:translateY(-38%) scaleX(1.3); opacity:0; }
  72% { transform:translateY(5%) scaleX(.94); opacity:.82; }
  to { transform:none; opacity:.56; } }
@keyframes sf-drive {
  from { transform:translateY(-12%) scaleX(.62); opacity:0; }
  to { transform:none; opacity:.56; } }
/* Helios has a high horizon. Crop from the bottom where the rocks
   are, except in a shallow bay where the tug needs to stay in frame.
   A shared painted rectangle keeps the lights on the metal as it moves. */
${DOOR}[data-door="adventure"] > .of-door__art::before,
${DOOR}[data-door="adventure"] .of-door__air {
  inset:auto; left:50%; top:min(8px, calc(100cqh - 47cqw - 4px));
  width:max(calc(100cqw - 18px), calc(141.10787cqh - 20px)); aspect-ratio:968/686;
  translate:-50% 0; transform-origin:50% 0; }
${DOOR}[data-door="adventure"] .of-door__air::before {
  inset:0; background:radial-gradient(ellipse 2.75% 3.88% at 25.5% 60.8%,
    transparent 17%, #c5ffff 31%, #5cf5ffbb 46%, transparent 89%);
  transform-origin:25.5% 60.8%; }
${DOOR}[data-door="adventure"][data-awake] .of-door__air {
  background:
    radial-gradient(circle at 70.8% 63.2%, #fff9d7 0 1px, #ffae3a99 2px, transparent 3.7px),
    radial-gradient(circle at 75.1% 61.3%, #fff9d7 0 1px, #ffae3a99 2px, transparent 3.7px),
    radial-gradient(circle at 79.4% 59.5%, #fff9d7 0 1px, #ffae3a99 2px, transparent 3.7px),
    radial-gradient(circle at 83.7% 57.6%, #fff9d7 0 1px, #ffae3a99 2px, transparent 3.7px); }
/* One hot lamp travels the four fixed beacons along the lip of the berth. */
${DOOR}[data-door="adventure"] .of-door__air::after {
  inset:0; background:radial-gradient(circle at 70.8% 63.2%, white 0 1px, #ffc677bb 2px, transparent 6px); }
${DOOR}[data-door="adventure"][data-awake] .of-door__air::after { animation:sf-approach .72s linear both; }
${DOOR}[data-door="adventure"][data-awake] .of-door__air::before { animation:sf-dock .55s ease-out both; }
@keyframes sf-approach {
  from { transform:none; opacity:0; }
  10% { transform:none; opacity:1; }
  34% { transform:translate(4.3%,-1.9%); opacity:.9; }
  58% { transform:translate(8.6%,-3.7%); opacity:.9; }
  82% { transform:translate(12.9%,-5.6%); opacity:1; }
  to { transform:translate(12.9%,-5.6%); opacity:0; } }
@keyframes sf-dock {
  from { opacity:0; transform:scale(.68); }
  60% { opacity:.95; transform:scale(1.26); }
  to { opacity:.54; transform:scale(1); } }

${T}:not([data-title-lit="motion"]) button.of-door,
${T}:not([data-title-lit="motion"]) button.of-door > * { transition:none !important; }
${T}:not([data-title-lit="motion"]) button.of-door:active { transform:none !important; }
/* Stop the entire decorative layer when the screen leaves. A static
   threshold still identifies focus in both accessibility modes. */
${T}:not([data-title-lit]) .of-door__air { display:none; }
html.sf-reduce-flash body #screens .of-title.orr-title--doors :is(.of-hangar-light,.of-door__air)::before,
html.sf-reduce-flash body #screens .of-title.orr-title--doors :is(.of-hangar-light,.of-door__air)::after,
html.sf-reduce-flash body #screens .of-title.orr-title--doors .of-door__air > i { animation:none !important; }
${T}:not([data-title-lit="motion"]) button.of-door > :is(.of-door__art,.of-door__name)::before,
${T}:not([data-title-lit="motion"]) button.of-door .of-door__air {
  transform:none !important; transition:none !important; }
${T}:not([data-title-lit="motion"]) .of-door__air::before,
${T}:not([data-title-lit="motion"]) .of-door__air::after { animation:none !important; }
/* the phone deck's row doors (mobileScreenLayouts) are a name and a verb: no status */
${T}.orr-title--phone .of-door__status { display:none !important; }
${T}.orr-title--phone > .dp-frame__body { z-index:2; }
${T}.orr-title--phone .of-title-actions > ul.dp-lit > li.is-swarm > button.of-door { flex-wrap:wrap !important; }
${T}.orr-title--phone .of-title-actions > ul.dp-lit > li.is-swarm > button.of-door > .of-door__status {
  display:block !important; order:3; flex-basis:100%; margin:0 !important;
}
${T}.orr-title--phone .of-door__go { display:inline-flex !important; }
/* reduced motion is the game's setting (html.sf-reduce-motion), never the OS query alone */
${still(T)} .k-world--plate { animation:none !important; transition:none !important; transform:none !important; }
${still(DOOR)}, ${still(DOOR)} > *, ${still(ROW_BTN)}, ${still(T)} > .dp-frame__foot .dp-menu__item--fine { transition:none !important; }
${still(DOOR)} > :is(.of-door__art, .of-door__name)::before, ${still(DOOR)} > .of-door__art::after { animation:none !important; transition:none !important; }
html.sf-reduce-motion body #screens .of-title.orr-title--doors .of-door__air,
html.sf-reduce-motion body #screens .of-title.orr-title--doors .of-hangar-light { display:none; }
html.sf-reduce-motion body #screens .of-title.orr-title--doors .of-door__art::before { transform:none !important; }
${still(DOOR)}:active, ${still(ROW_BTN)}:active { transform:none !important; }
/* forced colours: restore system contrast and clear focus borders when spray masks and shadows are stripped */
@media (forced-colors:active) {
  ${DOOR} { border:1px solid ButtonBorder !important; forced-color-adjust:auto; }
  ${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__name { color:ButtonText !important; text-shadow:none !important; }
  ${DOOR}:is(:hover, :focus, [data-awake]) > .of-door__name::before { display:none !important; }
  ${DOOR}:is(:focus, :focus-visible, [data-awake]),
  ${ROW_BTN}:is(:focus, :focus-visible),
  ${T} > .dp-frame__foot .dp-menu__item--fine:is(:focus, :focus-visible) { outline:2px solid Highlight !important; outline-offset:3px !important; }
  ${ROW_BTN}, ${T} > .dp-frame__foot .dp-menu__item--fine { color:ButtonText !important; text-shadow:none !important; }
  ${DOOR} > .of-door__status, ${DOOR} > .of-door__go { color:Highlight !important; }
}
`;

/**
 * Mount the plate layer (the empty stage line under the title's spray tag) into the title root, once.
 * mainMenu builds the frame before it calls injectTitleDoorsLayouts, so the root is already there
 * on the live route and on the bench (which mounts the same screen). Returns the plate element,
 * or null on a document without the title or without DOM room for it — the layer is decoration
 * and must never stall the menu. The tag itself is the frame's createBrandMark('title').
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
  const stage = doc.createElement('p');
  stage.className = 'sf-title-plate__stage';
  stage.setAttribute('data-title-plate-stage', '');
  stage.hidden = true;
  stage.textContent = '';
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
