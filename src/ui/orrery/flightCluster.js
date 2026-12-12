// ORRERY flight Cluster v3 (design/frontend/ORRERY.md §6 Flight) — ONE instrument, one pivot.
//
// Everything in the bottom-left radiates from a single centre, like an orrery:
//   · the hull's own plan view, as instrument light, at the pivot;
//   · the ring stack — shield (segmented), armour (hairline), hull — with a swatch legend in the gap;
//   · SPEED on the upper-left: the Speed Dial (speedDial.js) — a 240 degree sweep of lit blades with the
//     numeral at its pivot, a reference gate, a needle and wake, BOOST as the charge arc inside it. Its
//     colour is the speed's story: bone asleep, phos reading, ice at the gate, blue-shift above it;
//   · energy and heat on the lower-left flank, each read at its arc end;
//   · the heading track over the nose with a velocity pip (where the ship is really going);
//   · the ORDNANCE CRESCENT wrapping the right side: collapsed groups as small nodes, the armed group
//     unfolded into full keys along the same radius, labels outside;
//   · the Hand: a hub at the pivot, a counterweight stub on the far ring edge, and the arm itself
//     drawn only OUTSIDE the rings, swinging to the armed key — it never crosses the hull art;
//   · the TETHER: when a mass is on the line, one continuous beam from the hull out through the rings
//     to the payload, a pulse travelling along it, a ticked 0-100 % strain dial, a rolling mass count.
// Critic passes: 6.5 (three islands, web list, amber everywhere) → 7.2 (Hand slashes the hull, keys
// zig-zag, speed 400 px from its scale, bronze donuts, tether too small) → this.
import { ensureStyle } from '../kit/style.js';
import { clearAttr, setAttr, setClass, setCssVar, setHidden, setStyle, setText } from '../kit/bind.js';
import { svg, arcD, polar, circularText, ticksD } from './svg.js';
import { arcGauge, orbitRing, ring } from './instruments.js';
import { createSpring, reducedMotion } from './motion.js';
import { createSpeedDial, SPEED_DIAL } from './speedDial.js';
import { hullPosterUrl } from '../hullPosters.js';
import { nextFlightDecision, NEXT_DECISION_CLASS } from './nextDecision.js';
import { ringLegendText } from './ringLegend.js';
import { arsenalIcon } from './arsenalGlyphs.js';
import { createVisorReadouts } from './visorInstruments.js';
import { dpIcon } from '../deckplate/icons.js';

// Lean presentation (track D): each cluster publishes whether any socket is live (cooldown,
// held, firing, running, armed to detonate) so the HUD can skip the slow ordnance read while the
// rail is settled. Keyed by the cluster's element; a dropped cluster drops its entry.
const clusterLiveness = new WeakMap();
const EMPTY_LIST = Object.freeze([]);

/** True while any power socket on the cluster at `el` is animating or engaged. */
export function flightClusterLive(el) {
  const entry = el ? clusterLiveness.get(el) : null;
  return entry ? entry.live === true : false;
}

// The colour phase is decided by the displayed reading (speedDial.js owns it; the contract is pinned here).
export { speedPhase } from './speedDial.js';

const STYLE_ID = 'sf-orrery-cluster-style';
const ICON_ROOT = new URL('../../../assets/ui/kit/icons/48/', import.meta.url).href;

const W = 648;
const H = 502;
const P = Object.freeze({ x: 226, y: 309 });
const R = Object.freeze({
  hull: 104, armor: 113, shield: 123, orbit: 145, heading: 154, flank: 170, rim: 177,
  crescent: 218, payload: 282,
});
// The Speed Dial's pivot: the upper-left of the canvas, clear of the ring stack and the tether.
const DIAL_AT = Object.freeze({ x: 122, y: 140 });
const GAUGE_FROM = 225;
const GAUGE_TO = 495;
const KEY_R = 24;
// A single non-word, non-space character: a bare punctuation key label (`, ', /, ...).
const GLYPH_KEY = /^[^\w\s]$/;
const NODE_R = 22;
const STEP_KEY = 15;
const STEP_NODE = 13;
const CRESCENT_START = 35;
// The sim's amber feather band (weapons.js FEATHER_BAND, mirrored as HEAT_AMBER_BAND in
// ui/weaponHeat.js): the fraction at which a gun reads HOT. The heat row warms its tone here and
// starts naming the gun here, so the two always agree about when a gun is hot.
const HEAT_HOT_FRAC = 0.6;
export const FLIGHT_CLUSTER_SIZE = Object.freeze({ width: W, height: H });

/** The tether's weight word. The ORRERY layout prints it bare beside the tether; the visor layout
 *  has no visible tether line beside it, so the chip names its owner ("Line · Heavy") instead of
 *  reading as a stray word in empty space. */
export function weightReadoutText(weight, visor = false) {
  const word = String(weight || '');
  if (!word) return '';
  return visor ? `Line · ${word}` : word;
}

const PERK_PULSE_STEPS = `0% { transform: scale(1); box-shadow:0 0 0 0 rgb(223 238 255 / .5); } 40% { transform: scale(1.28); } 100% { transform: scale(1); box-shadow:0 0 0 12px transparent; }`;

const CSS = `
.orr-cluster { position:relative; width:${W}px; height:${H}px; pointer-events:none; color:var(--dp-ink, #e8e2d4);
  transform-origin:0 100%; transform:scale(var(--orr-cluster-scale, 1)); }
.orr-cluster > svg { position:absolute; left:0; top:0; width:${W}px; height:${H}px; overflow:visible; }
/* free type over a live world needs a soft, edge-less shadow — never a box. Every glyph also carries
   a tight halo of the void, so a label stays legible over a bright foundry floor or a sunlit hull */
.orr-cluster__keytag, .orr-cluster__speedfoot, .orr-cluster__read, .orr-cluster__legend, .orr-cluster__payload, .orr-cluster__count, .orr-cluster__next {
  text-shadow:0 0 1px rgb(3 4 7 / .95), 0 0 3px rgb(3 4 7 / .85), 0 0 9px rgb(3 4 7 / .6); }
/* small type gets its own pool of shadow, sized to the words, not the block — hugging the text */
.orr-cluster__keytag::before { content:""; position:absolute; inset:-7px -18px; z-index:-1; pointer-events:none;
  background:radial-gradient(closest-side, rgb(3 4 7 / .88), rgb(3 4 7 / .74) 58%, transparent); }
.orr-cluster .orr-soft::before { content:""; position:absolute; inset:-18px -26px; z-index:-1; pointer-events:none;
  background:radial-gradient(closest-side, rgb(3 4 7 / .72), rgb(3 4 7 / .38) 55%, transparent); }
.orr-cluster__legend { position:absolute; top:${P.y + 68}px; width:124px; display:grid; grid-template-columns:16px auto 1fr; column-gap:7px; row-gap:4px; align-items:center;
  /* At --orr-cluster-scale ≤.6 (960/1280) the inverse-scaled labels widen the plate.
     Nudge it left by the extra label size so the column keeps its place under the
     hull; scale 1 → 0. */
  left: calc(${P.x - 62 + 36}px - (12px / var(--orr-cluster-scale, 1) - 12px) * 5);   /* clear of the hull arc tail */ }
.orr-cluster__legend svg { width:16px; height:8px; overflow:visible; }
.orr-cluster__legend b { font-family:var(--dp-face-numeral); font-weight:520; font-size:var(--sf-hud-fs-small, 14px); color:var(--dp-phos, #dfeeff); font-variant-numeric:tabular-nums; text-align:right; }
.orr-cluster__legend b.is-hull { font-weight:300; font-size:26px; line-height:.9; }
.orr-cluster__legend b.is-hull i { font-style:normal; font-size:var(--sf-hud-fs-small, 14px); font-weight:500; color:var(--dp-ink-dim, #b7b4a6); margin-left:1px; }
/* Inverse-scaled so Hull/Shield/Armor stay 12 px on screen at every cluster step (the type floor).
   The class engraving starts at 135deg, clear of the legend's widest row at every step. */
.orr-cluster__legend .orr-label { font-size:max(var(--sf-hud-fs-small, 14px), calc(14px / var(--orr-cluster-scale, 1))); }
.orr-cluster__legend .is-critical, .orr-cluster__legend .is-critical i { color:var(--dp-danger, #ff5038); }
/* SFQ-B202 / B208 / B209 — the next decision sits under the legend, off the hull art and off
   the arrival fade. Large text uses the same scale token as the rest of the UI. Reduced motion
   never waits on this line: it is not an orr-cluster__fade child. */
.orr-cluster__next { position:absolute; top:${P.y + 146}px; width:214px; margin:0;
  left: calc(${P.x - 62 + 36}px - (12px / var(--orr-cluster-scale, 1) - 12px) * 5);
  font-family:var(--dp-face-label, inherit); font-weight:560; line-height:1.25;
  font-size:max(var(--sf-hud-fs-small, 14px), calc(13px * var(--sf-text-scale, 1))); color:#ff8a70;
  /* HUD-2: a warning line over the world needs its own backing to stay legible on any scene. */
  width:max-content; max-width:240px; padding:2px 8px; background:rgb(8 14 20 / .78); border-left:2px solid #ff644c;
  pointer-events:none; animation:none !important; }
.orr-cluster__next[hidden] { display:none !important; }
.orr-cluster__read { position:absolute; display:flex; flex-direction:column; gap:3px; }
.orr-cluster__read .orr-value { font-size:15px; }
.orr-cluster__heat-slots { display:flex; gap:3px; margin-top:1px; }
.orr-cluster__heat-slot { position:relative; width:20px; height:3px; background:color-mix(in srgb, var(--dp-ink-dim, #5a6b78) 30%, transparent); border-radius:1px; overflow:hidden; }
.orr-cluster__heat-slot-fill { position:absolute; left:0; top:0; bottom:0; width:0%; background:var(--dp-phos, #9fd8e8); }
.orr-cluster__heat-slot[data-tone="amber"] .orr-cluster__heat-slot-fill { background:var(--dp-hand, #ffb84d); }
.orr-cluster__heat-slot[data-tone="locked"] .orr-cluster__heat-slot-fill { background:var(--dp-danger, #ff5038); }
/* The heat row names the gun when one is hot. Gun names are long ("Heavy Autocannon M"), so the
   label takes the row's full width and may wrap rather than ellipsizing the one word that matters. */
.orr-cluster__read .orr-label.is-naming-gun { color:var(--dp-hand-hot, #ffd98c); text-transform:none;
  letter-spacing:.02em; line-height:1.15; max-width:190px; }
.orr-visor__line .orr-label.is-naming-gun { color:var(--dp-hand-hot, #ffd98c); white-space:normal;
  min-width:0; overflow-wrap:anywhere; text-transform:none; letter-spacing:.02em; }
.orr-cluster__key { position:absolute; width:48px; height:48px; margin:-24px 0 0 -24px; border-radius:50%;
  /* the one part of the Cluster that answers the cursor: a verb key is hoverable and focusable so
     its tier-2 [data-why] reveal can fire (shared whyReveal.js mechanism). A click fires nothing —
     the press is the key — so the click still falls through to the flight input underneath. */
  pointer-events:auto; }
.orr-cluster__key svg { position:absolute; inset:0; width:48px; height:48px; overflow:visible; }
/* the words and the count only LABEL the socket: they never take the cursor, so a click past the socket's own
   48 px box is the pilot firing, whatever the label's reach */
.orr-cluster__keytag, .orr-cluster__count { pointer-events:none; }
.orr-cluster__icon { position:absolute; left:50%; top:50%; width:40px; height:40px; margin:-20px 0 0 -20px; background:currentColor;
  -webkit-mask:var(--orr-icon) center / contain no-repeat; mask:var(--orr-icon) center / contain no-repeat; color:var(--dp-ink, #e8e2d4); opacity:1.0; }
.orr-cluster__key.is-node .orr-cluster__icon { opacity:.88; }
/* a generic FAMILY mark (no authored drawing for this item) is dashed and dimmer: a kind of equipment, not this item's own face */
.orr-cluster__icon[data-glyph-source="family"] { opacity:.5; }
/* The five powers (owner 2026-10-22): one tint per power so a glance tells them apart. Declared
   before the state rules so armed / live / cooldown still recolour the mark. */
.orr-cluster__key[data-power="pull"] .orr-cluster__icon { color:var(--orr-power-pull, #f2c14e); }
.orr-cluster__key[data-power="shove"] .orr-cluster__icon { color:var(--orr-power-shove, #ff6b5a); }
.orr-cluster__key[data-power="pin"] .orr-cluster__icon { color:var(--orr-power-pin, #78a6ff); }
.orr-cluster__key[data-power="bomb"] .orr-cluster__icon { color:var(--orr-power-bomb, #ff8a3d); }
.orr-cluster__key[data-power="rig"] .orr-cluster__icon,
.orr-cluster__key[data-power="plow"] .orr-cluster__icon { color:var(--orr-power-rig, #eef2f4); }
.orr-cluster__key[data-power="line"] .orr-cluster__icon { color:var(--orr-power-line, #5fd6e8); }
.orr-cluster__icon.has-arsenal { background:none; -webkit-mask:none; mask:none; }
.orr-cluster__icon.has-arsenal svg { display:block; width:100%; height:100%; stroke-width:1.7; }
.orr-cluster__key.is-armed .orr-cluster__icon { color:var(--dp-hand-hot, #ffd98c); opacity:1; }
/* Verbs that feel loaded: armed key exhales a slow transform-only breath */
.orr-cluster__key.is-armed { animation: orr-key-armed-breath 2.4s ease-in-out infinite; will-change:transform; }
@keyframes orr-key-armed-breath { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
/* SWARM-03: a tactically-live verb breathes — the key warms and exhales so "why now"
   reads at a glance (latch in reach, ordnance armed, a pack inside the well). */
.orr-cluster__key.is-live .orr-cluster__icon { color:var(--dp-hand, #f2b950); animation:orr-key-live 1.15s ease-in-out infinite; will-change:opacity; }
.orr-cluster__key.is-live .orr-cluster__keytag b { color:var(--dp-hand-hot, #ffd98c); }
@keyframes orr-key-live { 0%,100% { opacity:1; } 50% { opacity:.5; } }
.orr-cluster__key.is-cooldown .orr-cluster__icon { opacity:.5; }
.orr-cluster__key.is-locked .orr-cluster__icon, .orr-cluster__key.is-empty .orr-cluster__icon { opacity:.24; }
/* labels hold a 12 px floor on screen whatever the cluster's scale */
.orr-cluster__keytag { position:absolute; top:50%; transform:translateY(-50%); white-space:nowrap; font-size:max(var(--sf-hud-fs-small, 14px), calc(14px / var(--orr-cluster-scale, 1))); font-weight:500; }
.orr-cluster__key:not(.is-node) .orr-cluster__keytag { left:${24 + KEY_R + 6}px; color:rgb(232 226 212 / .88); }
.orr-cluster__key.is-node .orr-cluster__keytag { left:${24 + NODE_R + 6}px; color:rgb(232 226 212 / .92); }
/* a bare punctuation key (a backtick or an apostrophe) is unreadable as a stray mark at 12 px:
   it takes the key-cap frame so the hint reads as a key at a glance; the accessible name keeps
   the exact key */
.orr-cluster__keytag b.is-glyph { margin-left:8px; padding:1px 5px; border:1px solid color-mix(in srgb, currentColor 45%, transparent); border-radius:3px; line-height:1.3; }
/* the key reads as a key, set off from the words: "SHOVE · REPULSE + 2 DETONATE | 2" must not read as a count */
.orr-cluster__keytag b { font-weight:700; color:var(--dp-ink, #e8e2d4); margin-left:8px; padding-left:7px; letter-spacing:.08em; border-left:1px solid rgb(232 226 212 / .38); }
.orr-cluster__key.is-node .orr-cluster__keytag b { font-weight:500; color:rgb(232 226 212 / .88); }
/* Inactive sockets keep their authored mark and live binding; the shared tip still carries the
   effective verb and its state. The unfolded choice and armed sockets keep their full words. */
.orr-cluster__key.is-node:not(.is-armed):not([data-power="rig"]):not([data-power="plow"]) .orr-cluster__keyword { display:none; }
.orr-cluster__keyshort { display:none; }
.orr-cluster__key.is-node:not(.is-armed):not([data-power="rig"]):not([data-power="plow"]) .orr-cluster__keytag b:not(.is-glyph) {
  margin-left:0; padding-left:0; border-left:0; }

.orr-cluster__key.is-armed .orr-cluster__keytag { color:var(--dp-hand, #f2b950); font-weight:600; }
.orr-cluster__key.is-armed .orr-cluster__keytag b { color:var(--dp-hand-hot, #ffd98c); font-weight:700; }
.orr-cluster__key.is-locked .orr-cluster__keytag, .orr-cluster__key.is-empty .orr-cluster__keytag { opacity:.55; }
@media (max-width: 1400px) {
  .orr-cluster__keytag::before { inset:-2px -5px; }
}
/* A phone keeps the pressable key in view even when a live verb gains an equipment/state
   suffix. The full sentence remains on the socket's accessible name and focus/hover tip. */
@media (max-width:640px) {
  .orr-cluster__keytag { display:flex; align-items:center;
    max-width:calc((100vw - 8px) / var(--orr-cluster-scale, 1) - var(--orr-key-x, 0px) - 26px); }
  .orr-cluster__keyword { min-width:0; overflow:hidden; text-overflow:ellipsis; }
  .orr-cluster__keytag b { flex:0 0 auto; margin-left:5px; padding-left:5px; }
  /* The lane between the sockets and the screen edge is too short for verb + cap on a
     phone — the keyword and its neighbour's cap print on each other. Keep the key-cap
     frame; the full sentence stays on the socket's accessible name and tip. */
  .orr-cluster__key.is-node:not(.is-armed) .orr-cluster__keytag .orr-cluster__keyword { display:none; }
  .orr-cluster__key:is(.is-armed,:not(.is-node)) .orr-cluster__keyword { display:none; }
  .orr-cluster__key:is(.is-armed,:not(.is-node),[data-power="rig"],[data-power="plow"]) .orr-cluster__keyshort {
    display:inline; min-width:0; overflow:hidden; text-overflow:ellipsis; }
  /* The next-decision line sits left of the key column on a phone — 250px of
     artboard width would run its tail under the keytags. Wrap it in the lane. */
  .orr-cluster__next { width:calc(172px / var(--orr-cluster-scale, 1));
    font-size:max(var(--sf-hud-fs-small, 14px), calc(14px / var(--orr-cluster-scale, 1))); }
  /* D261: the ring legend's swatch tick prints across the hull/shield/armor values at
     phone scale. Reserve a fixed value column so the tick and the word never share it.
     The phone label font is pinned at 20px artboard (the 9px rendered floor), so a plain
     1fr of the 124px box ellipsizes every word — widen the plate until Hull/Shield/Armor
     read whole; the ellipsis stays only as a last-resort guard. */
  .orr-cluster__legend { grid-template-columns:14px 4.2ch minmax(0, 1fr); column-gap:6px; width:170px; }
  .orr-cluster__legend svg { width:14px; }
  .orr-cluster__legend .orr-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
}
.orr-cluster__count { position:absolute; left:50%; top:50%; transform:translate(17px, 11px); font-family:var(--dp-face-read, "Instrument Sans", sans-serif); font-variant-numeric:tabular-nums; font-weight:700; font-size:var(--sf-hud-fs-small, 14px); color:var(--dp-phos, #dfeeff); }
/* fh2-u-plate-orbit D7: the orbit held-count beside the TK recharge pip — one 12 px neon
   gear tick per orbiting plate, filled from the foot by that plate's hull fraction. Empty
   (nothing held) the row does not exist on screen. */
.orr-cluster__orbitpips { position:absolute; left:50%; top:50%; transform:translate(-50%, -42px); display:flex; gap:3px; pointer-events:none; }
.orr-cluster__orbitpips i { display:block; width:5px; height:12px; border:1px solid rgb(125 249 255 / .45);
  background:linear-gradient(to top, #7df9ff var(--pip-fill, 100%), rgb(125 249 255 / .14) 0); }
/* S12 — the two-slot Swarm perk loadout. Alternate identical animations to replay a pulse
   without measuring the HUD or waiting for another frame. */
.orr-cluster__perks { position:absolute; display:flex; flex-direction:column; gap:8px; pointer-events:none; }
.orr-cluster__perk { width:26px; height:26px; border-radius:50%; display:grid; place-items:center; color:var(--dp-phos, #dfeeff);
  background:rgb(5 7 10 / .55); border:1px solid rgb(223 238 255 / .22); }
.orr-cluster__perk .dp-icon { display:block; }
.orr-cluster__perk[data-perk-pulse="a"] { animation: orr-perk-pulse-a .55s ease-out; }
.orr-cluster__perk[data-perk-pulse="b"] { animation: orr-perk-pulse-b .55s ease-out; }
@keyframes orr-perk-pulse-a { ${PERK_PULSE_STEPS} }
@keyframes orr-perk-pulse-b { ${PERK_PULSE_STEPS} }
/* D240: the floating text reads over open field, so a hull parked under the instrument used to take
   a faceful of labels. When the adapter marks the cluster is-ship-under the text ghosts back —
   sockets, rings, dial and the Hand keep full strength, so the rail still reads at a glance. */
.orr-cluster__keytag, .orr-cluster__count, .orr-cluster__next, .orr-cluster__payload { transition:opacity .28s ease; }
.orr-cluster.is-ship-under .orr-cluster__keytag { opacity:.65; }
.orr-cluster.is-ship-under .orr-cluster__key:is(:hover,:focus-visible,.is-active,.is-armed) .orr-cluster__keytag { opacity:1; }
.orr-cluster.is-ship-under .orr-cluster__count,
.orr-cluster.is-ship-under .orr-cluster__next,
.orr-cluster.is-ship-under .orr-cluster__payload { opacity:.16; }
.orr-cluster__payload { position:absolute; display:flex; flex-direction:column; gap:3px; white-space:nowrap; }
/* The beam and the strain dial stay. The words are one weight: Light or Heavy. Swarm hides them. */
.orr-cluster__payload.is-quiet { display:none; }
.orr-cluster__weight { font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight:650; font-size:14px; letter-spacing:.04em; text-transform:none; color:var(--dp-ink, #e8e2d4); }
.orr-cluster__payload .orr-counter { font-family:var(--dp-face-numeral); font-weight:320; font-size:26px; color:var(--dp-phos, #dfeeff); }
.orr-cluster__payload small { font-family:var(--dp-face-label); font-stretch:112%; font-weight:600; font-size:var(--sf-hud-fs-small, 14px); letter-spacing:.12em; color:var(--dp-ink-dim, #b7b4a6); }
.orr-cluster__beam { stroke-dasharray:1 5; }
/* The tether sits at opacity:0 until a beam is live; the travelling dash is a stroke-dashoffset
   animation, which repaints its element every frame — running it under an invisible parent was
   pure cost. data-tethered rides the same write that owns the group opacity. */
.orr-cluster__pulse { stroke-dasharray:14 400; animation:orr-pulse 1.6s linear infinite; animation-play-state:paused; }
[data-tethered="1"] .orr-cluster__pulse { animation-play-state:running; }
@keyframes orr-pulse { from { stroke-dashoffset:14; } to { stroke-dashoffset:-400; } }
.orr-cluster__glyph { transform-box:fill-box; transform-origin:center; }
.orr-cluster.is-arriving .orr-cluster__glyph { animation:orr-glyph-in 900ms var(--dp-ease-out) both; }
@keyframes orr-glyph-in { from { opacity:0; transform:scale(.92); } to { opacity:1; transform:none; } }
.orr-cluster.is-arriving .orr-cluster__fade, .orr-cluster.is-arriving .orr-cluster__key { animation:orr-rise 460ms var(--dp-ease-out) both; animation-delay:var(--orr-delay, 0ms); }

.orr-cluster__key:focus-visible { outline: 2px solid var(--dp-ice, #8cd5ff); outline-offset: 3px; }
.orr-cluster__key[data-power="pull"] { --orr-power-col: var(--dp-pull, #7fe5ff); }
.orr-cluster__key[data-power="shove"] { --orr-power-col: var(--dp-shove, #ffd470); }
.orr-power-pin, .orr-cluster__key[data-power="pin"] { --orr-power-col: var(--dp-pin, #b29eff); }
.orr-cluster__key[data-power="bomb"] { --orr-power-col: var(--dp-bomb, #ff7a6b); }
.orr-cluster__key[data-power="rig"], .orr-cluster__key[data-power="plow"] { --orr-power-col: var(--dp-rig, #5beba0); }
.orr-cluster__key[data-power="line"] { --orr-power-col: var(--dp-line, #8be9fd); }

.orr-cluster__key:is(.is-active,.is-held,.is-firing) .orr-cluster__icon {
  color:var(--orr-power-col, var(--dp-hand, #f2b950));
}
.orr-cluster__key:is(.is-active,.is-held,.is-firing) .orr-cluster__keytag b {
  border-color: var(--orr-power-col, var(--dp-hand, #f2b950));
  color:#fff;
}
.orr-cluster__key.is-firing {
  animation: orr-key-firing-burst 0.35s cubic-bezier(0.1, 0.9, 0.2, 1) forwards;
}
.orr-cluster__key.is-firing .orr-pulse-ring {
  stroke: var(--orr-power-col, var(--dp-hand, #f2b950));
  animation: orr-key-pulse-expand 0.4s ease-out forwards;
}
@keyframes orr-key-firing-burst {
  0% { transform: scale(1.18); }
  50% { transform: scale(1.08); }
  100% { transform: scale(1); }
}
@keyframes orr-key-pulse-expand {
  0% { transform: scale(1); opacity: 0.9; stroke-width: 4px; }
  100% { transform: scale(2.2); opacity: 0; stroke-width: 0.5px; }
}
@media (forced-colors: active) {
  .orr-cluster__key:focus-visible { outline: 2px solid Highlight; }
  .orr-cluster__key.is-active,
  .orr-cluster__key.is-held,
  .orr-cluster__key.is-firing { outline: 2px solid SelectedItem; }
}
html.sf-reduce-motion .orr-cluster *, html.sf-reduce-motion .orr-cluster__pulse, html.sf-reduce-motion .orr-cluster__key.is-armed, html.sf-reduce-motion .orr-cluster__key.is-firing, html.sf-reduce-motion .orr-pulse-ring { animation:none !important; }
`;



/**
 * A socket is a readout: it answers hover and focus, but a press on it is the pilot firing or mining.
 * The flight input listens for `mousedown` on the game canvas and the world-object gesture (RMB select /
 * mine) for `pointerdown`, so a press that lands on a socket would be swallowed — reading a tip must never
 * cost a shot. Re-dispatch the press on the canvas, unchanged and non-bubbling (the real one still
 * bubbles to whoever listens above the socket).
 */
export function passPressToFlight(e, doc = globalThis.document) {
  if (!e || e.__sfPassedToFlight === true) return false;
  const canvas = doc && typeof doc.getElementById === 'function' ? doc.getElementById('gl-canvas') : null;
  if (!canvas || typeof canvas.dispatchEvent !== 'function') return false;
  const type = e.type === 'pointerdown' ? 'pointerdown' : 'mousedown';
  const fields = ['clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey'];
  if (type === 'pointerdown') fields.push('pointerId', 'pointerType', 'isPrimary', 'width', 'height', 'pressure');
  const Ctor = type === 'pointerdown' && typeof globalThis.PointerEvent === 'function' ? globalThis.PointerEvent
    : (typeof globalThis.MouseEvent === 'function' ? globalThis.MouseEvent : null);
  let forwarded;
  if (Ctor) {
    const init = { bubbles: false, cancelable: true, view: globalThis.window };
    for (const f of fields) if (e[f] !== undefined) init[f] = e[f];
    forwarded = new Ctor(type, init);
  } else if (typeof globalThis.Event === 'function') {
    forwarded = new globalThis.Event(type, { bubbles: false, cancelable: true });
    for (const f of fields) if (e[f] !== undefined) forwarded[f] = e[f];
  } else return false;
  forwarded.__sfPassedToFlight = true;
  canvas.dispatchEvent(forwarded);
  return true;
}

const el = (tag, cls, text) => {
  const node = globalThis.document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

const at = (r, deg) => polar(P.x, P.y, r, deg);
const f1 = (n) => n.toFixed(1);
// Gauge feeds are quantised to thousandths before they reach their springs, so a reading
// inside the same displayed step retargets nothing (the binder owns the DOM side).
const q1000 = (n) => Math.round(n * 1000) / 1000;

/**
 * @param {object} o
 * @param {{name:string, icon:string, slots:{key:string,name:string,icon:string}[]}[]} o.groups
 */
export function createFlightCluster({ shipId = 'ship_kestrel', variantId = null, name = 'Hitch', classLine = 'Kestrel class · starter', groups = [], restSlot = null, onActivateSocket = null, onOpenMore = null, layout = 'orrery' } = {}) {
  ensureStyle(globalThis.document, STYLE_ID, CSS);
  const visor = layout === 'visor';
  const root = el('section', visor ? 'orr-cluster orr-cluster--visor' : 'orr-cluster');
  const liveness = { live: false };
  clusterLiveness.set(root, liveness);
  root.setAttribute('aria-label', 'Ship status');
  const s = svg('svg', { class: 'orr-svg', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  root.appendChild(s);

  // ---- orbit, heading, drift, engraving -------------------------------------------------------
  const orbit = orbitRing({ cx: P.x, cy: P.y, r: R.orbit, count: 90, major: 10, len: 3, majorLen: 8, tone: 'faint', from: 232, to: 488 });
  orbit.rotor.classList.add('orr-spin-in');
  s.appendChild(orbit.el);
  s.appendChild(ring({ cx: P.x, cy: P.y, r: R.heading, from: -40, to: 40, tone: 'faint', width: 1, draw: true, delay: 80 }));
  const [hx, hy] = at(R.heading, 0);
  s.appendChild(svg('path', { d: `M ${hx - 5} ${hy - 8} L ${hx} ${hy - 1} L ${hx + 5} ${hy - 8}`, class: 'orr-core orr-hi', 'stroke-width': 1.2, fill: 'none' }));
  const driftPip = svg('g');
  driftPip.append(
    svg('circle', { cx: hx, cy: hy, r: 4.5, class: 'orr-core orr-phos', 'stroke-width': 1.3, fill: 'none' }),
    svg('path', { d: `M ${hx} ${hy - 4.5} L ${hx} ${hy - 9} M ${hx - 4.5} ${hy} L ${hx - 8} ${hy} M ${hx + 4.5} ${hy} L ${hx + 8} ${hy}`, class: 'orr-core orr-phos', 'stroke-width': 1.2 }),
  );
  s.appendChild(driftPip);
  // The engraving starts at 135deg (lower right). At 160 it ran under the legend's Shield/Armor
  // labels at every live HUD step (.6/.7/.85); 135 clears them with the labels at the 12 px floor.
  const ringLegend = circularText(P.x, P.y, R.orbit + 9, ringLegendText({ defName: name, classLine }), { startDeg: 135, size: 6.5, className: 'orr-micro', upright: true });
  s.appendChild(ringLegend);
  let ringLegendShown = ringLegendText({ defName: name, classLine });

  // ---- the ring stack ----------------------------------------------------------------------------
  const shield = arcGauge({ cx: P.x, cy: P.y, r: R.shield, from: GAUGE_FROM, to: GAUGE_TO, width: 3.2, tone: 'phos', segments: 18, segmentGap: 2.4 });
  const armor = arcGauge({ cx: P.x, cy: P.y, r: R.armor, from: GAUGE_FROM, to: GAUGE_TO, width: 1.6, tone: 'hi', head: false });
  const hull = arcGauge({ cx: P.x, cy: P.y, r: R.hull, from: GAUGE_FROM, to: GAUGE_TO, width: 3, tone: 'phos' });
  s.append(shield.el, armor.el, hull.el);
  for (const a of [GAUGE_FROM, GAUGE_TO]) {
    const [x0, y0] = at(R.hull - 7, a);
    const [x1, y1] = at(R.shield + 7, a);
    s.appendChild(svg('path', { d: `M ${x0} ${y0} L ${x1} ${y1}`, class: 'orr-core orr-rest', 'stroke-width': 1 }));
  }

  // ---- the tether (drawn under the hull so the beam leaves from beneath the art) -----------------
  const TETHER_A = 16;
  const tetherG = svg('g', { opacity: 0 });
  const [tx0, ty0] = at(58, TETHER_A);
  const [tx1, ty1] = at(R.payload - 13, TETHER_A);
  const lineBase = svg('path', { d: '', class: 'orr-core orr-hi', 'stroke-width': 1.2 });
  const lineBloom = svg('path', { d: '', class: 'orr-bloom orr-phos', 'stroke-width': 4, opacity: '.14' });
  const linePulse = svg('path', { d: '', class: 'orr-core orr-ice orr-cluster__pulse', 'stroke-width': 2 });
  const setSag = (strainV) => {
    // a loaded line sags a little and straightens as the strain rises (percent steps: the
    // strain dial already reads in whole percents, and the binder drops a held path)
    const sag = 26 * (1 - Math.max(0, Math.min(1, Math.round((Number(strainV) || 0) * 100) / 100)));
    const mx = (tx0 + tx1) / 2;
    const my = (ty0 + ty1) / 2;
    const dx = tx1 - tx0;
    const dy = ty1 - ty0;
    const len = Math.hypot(dx, dy) || 1;
    const cx = mx - (dy / len) * sag;
    const cy = my + (dx / len) * sag;
    const d = `M ${f1(tx0)} ${f1(ty0)} Q ${f1(cx)} ${f1(cy)} ${f1(tx1)} ${f1(ty1)}`;
    for (const p of [lineBase, lineBloom, linePulse]) setAttr(p, 'd', d);
  };
  setSag(0.5);
  tetherG.append(lineBloom, lineBase, linePulse,
    svg('circle', { cx: f1(tx0), cy: f1(ty0), r: 3.4, class: 'orr-core orr-hi', 'stroke-width': 1.2, fill: 'rgb(5 7 10 / .7)' }));
  const [px, py] = at(R.payload, TETHER_A);
  tetherG.appendChild(svg('path', { d: ticksD(px, py, 27, 10, { from: -130, to: 130, len: 3, major: 5, majorLen: 6, inward: false }), class: 'orr-core orr-rest', 'stroke-width': 1 }));
  const strain = arcGauge({ cx: px, cy: py, r: 22, from: -130, to: 130, width: 2.4, tone: 'phos', ghost: false, head: true });
  tetherG.appendChild(strain.el);
  tetherG.append(
    svg('circle', { cx: px, cy: py, r: 12, class: 'orr-core orr-hi', 'stroke-width': 1.2, fill: 'rgb(5 7 10 / .55)' }),
    svg('circle', { cx: px, cy: py, r: 4, fill: 'var(--dp-phos, #dfeeff)' }),
  );
  s.appendChild(tetherG);

  // ---- the hull at the pivot ----------------------------------------------------------------------
  const glyphUrl = hullPosterUrl(shipId, 'holo');
  let glyphImage = null;
  if (glyphUrl && !visor) {
    glyphImage = svg('image', { class: 'orr-cluster__glyph', href: glyphUrl, x: P.x - 82, y: P.y - 96, width: 164, height: 164, preserveAspectRatio: 'xMidYMid meet' });
    s.appendChild(glyphImage);
  }

  // ---- lower-left flank: heat (lower) and energy (upper) --------------------------------------------
  const heat = arcGauge({ cx: P.x, cy: P.y, r: R.flank, from: 198, to: 232, width: 3, tone: 'hi', ghost: false });
  const energy = arcGauge({ cx: P.x, cy: P.y, r: R.flank, from: 238, to: 274, width: 3, tone: 'phos', ghost: false });
  s.append(heat.el, energy.el);
  const energyRead = el('div', 'orr-cluster__read orr-cluster__fade orr-soft');
  const energyLabel = el('span', 'orr-label', 'Energy');
  const energyVal = el('b', 'orr-value');
  energyRead.append(energyLabel, energyVal);
  const [enx, eny] = at(R.flank + 12, 274);
  // seated just under the energy arc's lower end, so the label never touches the arc
  setStyle(energyRead, 'left', '22px');
  setStyle(energyRead, 'top', `${eny - 17}px`);
  const heatRead = el('div', 'orr-cluster__read orr-cluster__fade orr-soft');
  const heatLabel = el('span', 'orr-label', 'Heat');
  const heatVal = el('b', 'orr-value');
  heatRead.append(heatLabel, heatVal);
  // Per-gun strip: one quiet bar per mounted gun, seated inside the heat row so it moves with
  // it and never reaches the legend or the dial. Hidden unless two or more guns are mounted.
  const heatSlotsRow = el('div', 'orr-cluster__heat-slots');
  heatSlotsRow.style.display = 'none';
  const heatSlotNodes = [];
  for (let i = 0; i < 6; i++) {
    const track = el('span', 'orr-cluster__heat-slot');
    const fill = el('span', 'orr-cluster__heat-slot-fill');
    track.appendChild(fill);
    heatSlotsRow.appendChild(track);
    heatSlotNodes.push({ track, fill });
  }
  heatRead.appendChild(heatSlotsRow);
  const [htx, hty] = at(R.flank + 12, 198);
  setStyle(heatRead, 'left', `${htx - 70}px`);
  setStyle(heatRead, 'top', `${hty - 14}px`);

  // ---- upper-left: the Speed Dial ------------------------------------------------------------------
  // A library element (speedDial.js), seated clear of the ring stack and the tether. It owns the speed
  // numeral, the reference gate, the needle and the boost charge arc; its tint is the speed's colour
  // story (ORRERY §3.3): bone asleep, phos reading, ice at the gate, blue-shift above it. Red stays
  // threat-only and amber stays the Hand's.
  const dial = createSpeedDial({ visor });
  if (!visor) {
    setStyle(dial.el, 'left', `${DIAL_AT.x - SPEED_DIAL.size / 2}px`);
    setStyle(dial.el, 'top', `${DIAL_AT.y - SPEED_DIAL.size / 2}px`);
  }

  // ---- legend in the gap ---------------------------------------------------------------------------
  const legend = el('div', 'orr-cluster__legend orr-cluster__fade');
  const swatch = (kind) => {
    const sw = svg('svg', { viewBox: '0 0 16 8', class: 'orr-svg' });
    if (kind === 'shield') sw.appendChild(svg('path', { d: 'M 0 4 L 4 4 M 6 4 L 10 4 M 12 4 L 16 4', class: 'orr-core orr-phos', 'stroke-width': 3, 'stroke-linecap': 'butt' }));
    else if (kind === 'armor') sw.appendChild(svg('path', { d: 'M 0 4 L 16 4', class: 'orr-core orr-hi', 'stroke-width': 1.6 }));
    else sw.appendChild(svg('path', { d: 'M 0 4 L 16 4', class: 'orr-core orr-phos', 'stroke-width': 3, 'stroke-linecap': 'butt' }));
    return sw;
  };
  const legendRow = (kind, label) => {
    const val = el('b');
    const lab = el('span', 'orr-label', label);
    legend.append(swatch(kind), val, lab);
    return { val, lab };
  };
  const hullRow = legendRow('hull', 'Hull');
  hullRow.val.classList.add('is-hull');
  const shieldRow = legendRow('shield', 'Shield');
  // Heat counts to a new value over a beat. One text node beside a fixed percent mark
  // and an optional lock countdown keeps the reading in place.
  const rollPercent = (node) => {
    const doc = globalThis.document;
    if (!visor || !doc || typeof doc.createTextNode !== 'function') return null;
    node.textContent = '';
    const digits = doc.createTextNode('0');
    const tail = doc.createTextNode('');
    node.append(digits, el('i', null, '%'), tail);
    let shown = 0;
    let shownTail = '';
    let seated = false;
    const spring = createSpring({ value: 0, preset: 'snap', onUpdate: (v) => {
      const n = Math.max(0, Math.min(100, Math.round(v)));
      if (n !== shown) { shown = n; digits.data = String(n); }
    } });
    return {
      set(n, suffix = '') {
        const nextTail = suffix ? String(suffix) : '';
        if (nextTail !== shownTail) { shownTail = nextTail; tail.data = nextTail; }
        spring.set(n, { instant: !seated });
        seated = true;
      },
      stop() { spring.stop(); },
    };
  };
  const heatRoll = rollPercent(heatVal);
  const armorRow = legendRow('armor', 'Armor');

  // ---- S12: the Swarm perk loadout — two lit chips beside the ring stack ----------------------------
  const perksWrap = el('div', 'orr-cluster__perks orr-cluster__fade');
  setStyle(perksWrap, 'left', `${P.x - R.orbit - 36}px`);
  setStyle(perksWrap, 'top', `${P.y - 48}px`);
  const perkChips = new Map(); // id -> { node, pulse }
  const nextEl = el('p', NEXT_DECISION_CLASS);
  nextEl.setAttribute('data-why-reserve', '');
  nextEl.setAttribute('role', 'status');
  nextEl.setAttribute('aria-live', 'polite');
  nextEl.hidden = true;

  // ---- the ordnance crescent + the Hand --------------------------------------------------------------
  const crescentTrack = svg('path', { d: '', class: 'orr-core orr-faint', 'stroke-width': 1 });
  s.appendChild(crescentTrack);
  const hand = svg('g');
  const armGhost = svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 1, opacity: '.16' });
  const armLine = svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 1.3 });
  const armBloom = svg('path', { d: '', class: 'orr-bloom orr-hand', 'stroke-width': 5 });
  const armPip = svg('circle', { r: 2.2, fill: 'var(--dp-hand, #f2b950)' });
  const weightDot = svg('circle', { r: 2.6, fill: 'var(--dp-hand, #f2b950)', opacity: '.34' });
  const hub = svg('circle', { cx: P.x, cy: P.y, r: 3.6, fill: 'none', class: 'orr-core orr-hand', 'stroke-width': 1.3 });
  hand.append(armGhost, armBloom, armLine, armPip, weightDot, hub);
  s.appendChild(hand);
  const handSpring = createSpring({ value: 40, preset: 'swing', onUpdate: (deg) => {
    const [a0x, a0y] = at(R.rim + 12, deg);
    const [a1x, a1y] = at(R.crescent - KEY_R - 5, deg);
    const [g0x, g0y] = at(-R.orbit - 4, deg);
    const [g1x, g1y] = at(-R.shield - 6, deg);
    const [i0x, i0y] = at(R.shield + 6, deg);
    const d = `M ${f1(a0x)} ${f1(a0y)} L ${f1(a1x)} ${f1(a1y)}`;
    // the ghost crosses the rings on both sides of the pivot but breaks over the hull art: a line
    // through the ship read as a scratch on it, even at 16 %
    setAttr(armGhost, 'd', `M ${f1(g0x)} ${f1(g0y)} L ${f1(g1x)} ${f1(g1y)} M ${f1(i0x)} ${f1(i0y)} L ${f1(a0x)} ${f1(a0y)}`);
    setAttr(armLine, 'd', d);
    setAttr(armBloom, 'd', d);
    setAttr(armPip, 'cx', f1(a0x));
    setAttr(armPip, 'cy', f1(a0y));
    // the counterweight is the far end of the ghost line: faint, on the inner edge of the orbit
    setAttr(weightDot, 'cx', f1(g0x));
    setAttr(weightDot, 'cy', f1(g0y));
  } });

  const keyLayer = el('div', 'orr-cluster__keys');
  keyLayer.setAttribute('role', 'group');
  keyLayer.setAttribute('aria-label', 'Ship powers');
  root.appendChild(keyLayer);

  let moreBtn = null;
  let moreKeyEl = null;
  if (visor) {
    moreBtn = el('button', 'orr-visor__more');
    moreBtn.type = 'button';
    moreBtn.setAttribute('aria-label', 'More actions, key Q');
    moreBtn.setAttribute('data-why', 'More actions — open the context wheel (Q)');
    moreBtn.setAttribute('data-why-brief', 'More · Q\nOpen the context wheel for brake, scan, mine, and drive controls');
    moreKeyEl = el('b', null, 'Q');
    const moreLabel = el('span', null, 'More');
    moreBtn.append(moreKeyEl, moreLabel);
    moreBtn.addEventListener('click', (ev) => {
      if (typeof onOpenMore === 'function') onOpenMore();
      if (ev && ev.detail > 0) { try { moreBtn.blur(); } catch (_) {} }
    });
  }

  let captionEl = null;
  let captionNameEl = null;
  let captionTextEl = null;
  if (visor) {
    captionEl = el('div', 'orr-visor__caption');
    captionEl.setAttribute('role', 'status');
    captionEl.setAttribute('aria-live', 'polite');
    captionEl.hidden = true;
    captionNameEl = el('b', 'orr-visor__caption-name');
    captionTextEl = el('span', 'orr-visor__caption-text');
    captionEl.append(captionNameEl, captionTextEl);
  }
  function setPowerCaption(cap) {
    if (!captionEl) return;
    const nameStr = cap && typeof cap === 'object' ? String(cap.name || '') : '';
    const textStr = typeof cap === 'string' ? cap : (cap && typeof cap === 'object' ? String(cap.text || '') : '');
    if (!textStr) {
      setHidden(captionEl, true);
      setText(captionNameEl, '');
      setText(captionTextEl, '');
      return;
    }
    setText(captionNameEl, nameStr);
    setHidden(captionNameEl, !nameStr);
    setText(captionTextEl, textStr);
    setHidden(captionEl, false);
  }

  const sockets = [];
  // A socket is a hoverable, focusable readout of one verb (not a button: the press is the key, a
  // click fires nothing). `tip` is the tier-2 [data-why] phrase composed by the rail model — the
  // one bank of words that says what the verb does, which keys fire it, and why it is not ready —
  // revealed on hover AND keyboard focus by the shared mechanism (whyReveal.js). The same words
  // carry the accessible name while no tip is on screen.
  const mkSocket = ({ node, icon, label, sub, id = '', tip = '', power = '', slotRef = null, groupRef = null }) => {
    const k = el('div', `orr-cluster__key${node ? ' is-node' : ''}`);
    k.setAttribute('tabindex', '0');
    k.setAttribute('role', 'button');
    k.setAttribute('aria-pressed', 'false');
    k.addEventListener('pointerdown', (e) => passPressToFlight(e));
    k.addEventListener('mousedown', (e) => {
      passPressToFlight(e);
      // A readout must not take keyboard focus from flight: input drops flight keys while a focused element
      // sits inside #ui-root (isUiCommandTarget). Hover reveal and Tab focus are unaffected.
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
    });
    // no browser menu over a readout either: the right button is the mining beam
    k.addEventListener('contextmenu', (e) => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); });

    const triggerActivation = () => {
      if (typeof onActivateSocket === 'function') {
        const targetSlot = slotRef || (groupRef && groupRef.slots && groupRef.slots[0]);
        onActivateSocket({ id, power, node, slot: targetSlot });
      }
    };
    k.addEventListener('click', () => { triggerActivation(); });
    k.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerActivation();
      }
    });

    if (id) k.setAttribute(node ? 'data-group' : 'data-slot', id);
    if (power) k.setAttribute('data-power', power);
    if (tip) k.setAttribute('data-why', tip);
    k.setAttribute('aria-label', tip ? tip.replace(/\n/g, '. ') : `${label}${sub ? `, key ${sub}` : ''}`);
    const ks = svg('svg', { viewBox: '-24 -24 48 48', class: 'orr-svg' });
    const r0 = node ? NODE_R : KEY_R;
    const bloomTwin = svg('circle', { r: r0, class: 'orr-bloom orr-bone', 'stroke-width': 5, opacity: '.20', fill: 'none' });
    const pulseRing = svg('circle', { r: r0, class: 'orr-pulse-ring', 'stroke-width': 2, fill: 'none', opacity: 0 });
    const coreCircle = svg('circle', { r: r0, class: 'orr-core orr-rest', 'stroke-width': 1.5, fill: 'rgb(5 7 10 / .34)' });
    const cd = svg('path', { d: arcD(0, 0, r0 + 3.5, 0, 360), class: 'orr-core orr-phos', 'stroke-width': node ? 1.6 : 2, pathLength: 1, 'stroke-dasharray': '0 1', 'stroke-linecap': 'butt', opacity: '.8' });
    const armedB = svg('circle', { r: r0, class: 'orr-bloom orr-hand', 'stroke-width': 6, fill: 'none', opacity: 0 });
    const armed = svg('circle', { r: r0, class: 'orr-core orr-hand', 'stroke-width': 1.5, fill: 'none', opacity: 0 });
    ks.append(bloomTwin, pulseRing, coreCircle, cd, armedB, armed);
    k.appendChild(ks);
    const activeRing = visor ? el('span', 'orr-cluster__ring') : null;
    if (activeRing) { activeRing.setAttribute('aria-hidden', 'true'); k.appendChild(activeRing); }
    const ic = el('span', 'orr-cluster__icon');
    ic.style.setProperty('--orr-icon', `url("${ICON_ROOT}icon-${icon}.svg")`);
    k.appendChild(ic);
    const cdWipe = visor ? el('span', 'orr-cluster__cdwipe') : null;
    const cdNum = visor ? el('span', 'orr-cluster__cdnum') : null;
    // two half-discs: the cooldown sweep turns them by transform (visorInstruments.js)
    if (cdWipe) { cdWipe.setAttribute('aria-hidden', 'true'); cdWipe.append(el('i'), el('i')); k.appendChild(cdWipe); }
    const shine = visor ? el('span', 'orr-cluster__shine') : null;
    if (shine) { shine.setAttribute('aria-hidden', 'true'); k.appendChild(shine); }
    if (cdNum) { cdNum.setAttribute('aria-hidden', 'true'); k.appendChild(cdNum); }
    const tag = el('span', 'orr-label orr-cluster__keytag');
    // The words live in their own span so a verb whose meaning changes ("Bomb" → "Detonate",
    // "Plow" → "Launch") rewrites only them, never the key beside them.
    const labelNode = el('span', 'orr-cluster__keyword', label);
    tag.appendChild(labelNode);
    const shortLabelNode = el('span', 'orr-cluster__keyshort', label);
    tag.appendChild(shortLabelNode);
    // A bare punctuation binding reads as a stray mark, not a key: it takes the key-cap frame
    // (the em dash is the UNBOUND placeholder, never a key — it stays bare).
    const keyText = visor ? (sub === '—' ? '' : String(sub || '').replace(/^Tap\s+/i, '')) : sub;
    const keyNode = keyText && keyText !== '—' && GLYPH_KEY.test(keyText) ? el('b', 'is-glyph', keyText) : el('b', null, keyText);
    if (keyNode) tag.appendChild(keyNode);
    k.appendChild(tag);
    const count = el('span', 'orr-cluster__count');
    k.appendChild(count);
    const orbitPips = el('span', 'orr-cluster__orbitpips');
    orbitPips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 6; i++) { const tick = el('i'); tick.style.display = 'none'; orbitPips.appendChild(tick); }
    k.appendChild(orbitPips);
    keyLayer.appendChild(k);
    const spring = createSpring({ value: 0, preset: 'settle', onUpdate: (v) => setAttr(cd, 'stroke-dasharray', `${Math.max(0, Math.min(1, v)).toFixed(3)} 1`) });
    return { el: k, armed, armedB, spring, count, orbitPips, orbitSig: '', label, tip, iconEl: ic, cdWipe, cdNum, shine, ringEl: activeRing, pressed: false, arsenalId: '', labelNode, shortLabelNode, keyNode, slot: slotRef, group: groupRef, power };
  };

  const readyBeat = (sk) => {
    if (reducedMotion() || !sk.shine || typeof sk.shine.animate !== 'function') return;
    try {
      sk.shine.animate([{ transform: 'translateX(-110%)', opacity: 1 }, { transform: 'translateX(110%)', opacity: 1 }],
        { duration: 300, easing: 'ease-out', pseudoElement: '::before' });
      sk.iconEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: .4 }, { transform: 'scale(1)' }],
        { duration: 180, easing: 'ease-out' });
    } catch (_) { /* a host without pseudo-element animation keeps the plain state change */ }
  };

  // ---- the press, shown on the glass -----------------------------------------------------------
  // The audience should see which key the pilot hit. The cluster listens to the same key and mouse
  // events the game does (passively: it never prevents or consumes one) and holds `is-pressed` on
  // the socket whose printed cap names that input, for as long as it is held. No timer plays it.
  const MOUSE_CAPS = ['LMB', 'MMB', 'RMB'];
  const capTokens = (text) => String(text || '').toUpperCase().split('/').map((t) => t.trim()).filter(Boolean);
  const inputToken = (e) => {
    if (!e) return '';
    if (e.type === 'mousedown' || e.type === 'mouseup') return MOUSE_CAPS[e.button] || '';
    const key = typeof e.key === 'string' ? e.key : '';
    return key === ' ' ? 'SPACE' : key.toUpperCase();
  };
  // is-pressed has exactly one writer pair (here); paintSocket writes the state classes
  // through the binder and never touches this one, so the binder cache stays the sole record.
  const setPressed = (token, down) => {
    if (!token) return;
    for (const sk of sockets) {
      if (sk.pressed === down || !sk.keyNode) continue;
      if (!capTokens(sk.keyNode.textContent).includes(token)) continue;
      sk.pressed = down;
      setClass(sk.el, 'is-pressed', down);
    }
    if (moreBtn && moreKeyEl && capTokens(moreKeyEl.textContent).includes(token)) setClass(moreBtn, 'is-pressed', down);
  };
  const onPressDown = (e) => { if (!e.repeat) setPressed(inputToken(e), true); };
  const onPressUp = (e) => setPressed(inputToken(e), false);
  const onPressLost = () => {
    for (const sk of sockets) if (sk.pressed) { sk.pressed = false; setClass(sk.el, 'is-pressed', false); }
    if (moreBtn) setClass(moreBtn, 'is-pressed', false);
  };
  const pressHost = visor && typeof globalThis.addEventListener === 'function' ? globalThis : null;
  if (pressHost) {
    const quiet = { passive: true, capture: true };
    pressHost.addEventListener('keydown', onPressDown, quiet);
    pressHost.addEventListener('keyup', onPressUp, quiet);
    pressHost.addEventListener('mousedown', onPressDown, quiet);
    pressHost.addEventListener('mouseup', onPressUp, quiet);
    pressHost.addEventListener('blur', onPressLost, quiet);
  }

  let openGroup = null;
  let handSlot = restSlot != null ? String(restSlot) : null;
  let handPainted = false;
  // Groups the model marks hidden (a support verb the ship does not carry, e.g. no cloak fitted) take no seat.
  let hiddenGroups = new Set();
  let hiddenSig = '';
  function layoutCrescent(armedGroup) {
    for (const sk of sockets) { sk.spring.stop(); sk.el.remove(); }
    sockets.length = 0;
    let a = CRESCENT_START;
    let first = null;
    let lastA = a;
    groups.forEach((group, gi) => {
      if (hiddenGroups.has(gi)) return;
      if (visor || gi === armedGroup) {
        group.slots.forEach((slot) => {
          const sk = mkSocket({ node: false, icon: slot.icon, label: slot.name, sub: slot.key, id: slot.id, power: slot.power || '', slotRef: slot });
          if (!visor) {
            const [kx, ky] = at(R.crescent, a);
            setStyle(sk.el, 'left', `${kx}px`);
            setStyle(sk.el, 'top', `${ky}px`);
          }
          sockets.push({ ...sk, slot, angle: a });
          if (first == null) first = a;
          lastA = a;
          a += STEP_KEY;
        });
        a += 2;
      } else {
        const sk = mkSocket({ node: true, icon: group.icon, label: group.name, sub: group.slots.map((sl) => sl.key).join(' '), id: group.name, tip: group.tip || '', power: group.power || '', groupRef: group });
        if (group.slots.length === 1) sk.el.setAttribute('data-slot', group.slots[0].id);
        {
          const [kx, ky] = at(R.crescent, a);
          setStyle(sk.el, 'left', `${kx}px`);
          setStyle(sk.el, 'top', `${ky}px`);
        }
        sockets.push({ ...sk, group, angle: a });
        if (first == null) first = a;
        lastA = a;
        a += STEP_NODE;
      }
    });
    if (moreBtn) keyLayer.appendChild(moreBtn);
    setAttr(crescentTrack, 'd', arcD(P.x, P.y, R.crescent, (first ?? CRESCENT_START) - 10, lastA + 10));
    sockets.forEach((sk, i) => {
      setCssVar(sk.el, '--orr-key-x', sk.el.style.left);
      setCssVar(sk.el, '--orr-delay', `${200 + i * 40}ms`);
    });
  }

  const payload = el('div', 'orr-cluster__payload orr-cluster__fade orr-soft');
  const weightEl = el('span', 'orr-cluster__weight');
  payload.append(weightEl);
  setStyle(payload, 'left', `${px + 36}px`);
  setStyle(payload, 'top', `${py - 26}px`);
  // hidden by visibility, not opacity: the arrival animation drives opacity and would flash it
  payload.style.visibility = 'hidden';

  const readouts = visor ? createVisorReadouts(dial.el, shipId, heatLabel, heatVal) : null;
  if (readouts) {
    root.append(readouts.el, keyLayer, captionEl, nextEl, payload, perksWrap);
  } else root.append(dial.el, energyRead, heatRead, legend, nextEl, payload, perksWrap);

  // The visor skin hides the field pill's cone label while the Rig socket is active. The page reads
  // that from one attribute on <body>, written here when a socket's state actually changes: a
  // body-level :has() rule made the browser re-scan the whole document on every HUD text write.
  let rigMirrorDirty = true;
  let rigMirror = false;
  function syncRigMirror() {
    if (!rigMirrorDirty) return;
    rigMirrorDirty = false;
    // Lean: the same answer from the sockets' own painted state (a socket wears .is-active exactly
    // when paintSocket last set sk.active), without a selector scan of the cluster.
    const on = visor && rigSocketActive();
    if (on === rigMirror) return;
    rigMirror = on;
    const body = typeof document !== 'undefined' ? document.body : null;
    if (!body) return;
    if (on) setAttr(body, 'data-sf-rig-active', '1'); else clearAttr(body, 'data-sf-rig-active');
  }

  // ---- update --------------------------------------------------------------------------------------
  // Every DOM write below goes through kit/bind.js (the one change-only cache per property).
  // The only local keys left gate writes the binder cannot express: the hull legend's
  // innerHTML percent mark, a perk-chip rebuild, and the tether dataset flag.
  let lastHullPct = -1;
  let lastPerkSig = '';
  let lastTethered = null;

  function rigSocketActive() {
    for (const sk of sockets) {
      if ((sk.power === 'rig' || sk.power === 'plow') && sk.active === true) return true;
    }
    return false;
  }

  // Lean change keys: compared without building a string or array on a settled frame.
  const leanHeatSlotKeys = new Float64Array(heatSlotNodes.length + 1).fill(-1);
  function heatSlotsMovedLean(slots) {
    let moved = false;
    const n = Math.min(slots.length, heatSlotNodes.length);
    const count = slots.length > 1 ? n : 0;
    if (leanHeatSlotKeys[0] !== count) { leanHeatSlotKeys[0] = count; moved = true; }
    for (let i = 0; i < count; i++) {
      const sl = slots[i] || {};
      const key = (Number(sl.index) || 0) * 1000 + Math.round((sl.frac || 0) * 100) * 4
        + (sl.locked ? 1 : sl.amber ? 2 : 3);
      if (leanHeatSlotKeys[i + 1] !== key) { leanHeatSlotKeys[i + 1] = key; moved = true; }
    }
    return moved;
  }
  let leanPerkA = null;
  let leanPerkB = null;
  let leanPerkCount = -1;
  function perksMovedLean(list) {
    const n = Math.min(2, list.length);
    const a = n > 0 && list[0] ? list[0].id : null;
    const b = n > 1 && list[1] ? list[1].id : null;
    if (n === leanPerkCount && a === leanPerkA && b === leanPerkB) return false;
    leanPerkCount = n; leanPerkA = a; leanPerkB = b;
    return true;
  }
  // The ordnance pass depends only on the ordnance model (rebuilt by the adapter on the slow clock
  // and on every press, flash and hold), the More key and the power caption.
  let leanOrdnance = null;
  let leanMoreKey;
  let leanPowerCaption;
  let leanOrdnancePainted = false;

  // The ordnance pass: socket keys, hidden groups, the Hand, every socket's paint and the rig
  // mirror. Reads only `d.ordnance`, `d.moreKey` and `d.powerCaption`.
  function paintOrdnance(d) {
    const slotStates = d.ordnance || {};
    const sid = (sl) => String(sl.id != null ? sl.id : sl.key);
    let keysChanged = false;
    for (const group of groups) {
      let groupChanged = false;
      for (const slot of group.slots) {
        const key = slotStates[sid(slot)]?.key;
        if (typeof key === 'string' && slot.key !== (key || '—')) {
          slot.key = key || '—'; groupChanged = true;
        }
      }
      if (groupChanged) {
        keysChanged = true;
        const only = group.slots.length === 1 ? group.slots[0] : null;
        group.tip = only && only.description ? `${only.name} — ${only.description} (${only.key})`
          : `${group.name} — ${group.slots.map(slot => `${slot.name} ${slot.key}`).join(' · ')}`;
      }
    }
    // A support verb the ship does not carry takes no seat on the crescent.
    // On the visor bar, slot 0 (travel) never take a seat (the lead Telekinesis, 9, does);
    // any absent/unowned power in 1..6 is also hidden so no empty socket ever appears.
    let nextHiddenSig = '';
    const nextHidden = new Set();
    groups.forEach((g, gi) => {
      if (g.slots.length && g.slots.every((sl) => {
        const id = Number(sid(sl));
        const slot = slotStates[sid(sl)] || {};
        const visorExcluded = visor && (id === 0 || id === 7 || id === 8);
        return slot.hidden === true || visorExcluded;
      })) { nextHidden.add(gi); nextHiddenSig += `${gi},`; }
    });
    if (nextHiddenSig !== hiddenSig) { hiddenSig = nextHiddenSig; hiddenGroups = nextHidden; keysChanged = true; }
    let activeGroup = -1;
    let armedGroup = -1;
    groups.forEach((g, gi) => g.slots.forEach((sl) => {
      const st = slotStates[sid(sl)] || {};
      if ((st.active === true || st.firing === true) && !hiddenGroups.has(gi)) {
        activeGroup = gi;
        handSlot = sid(sl);
      } else if (st.state === 'armed' && st.passive !== true && !hiddenGroups.has(gi)) {
        armedGroup = gi;
        if (activeGroup < 0) handSlot = sid(sl);
      }
    }));
    let openTo = activeGroup >= 0 ? activeGroup : armedGroup;
    if (openTo < 0) openTo = Math.max(0, groups.findIndex((g) => g.slots.some((sl) => sid(sl) === handSlot)));
    // Only groups with a choice of powers unfold. Single powers change state in place.
    if (visor || groups[openTo]?.slots.length === 1) openTo = -1;
    if (openTo !== openGroup || keysChanged) { openGroup = openTo; layoutCrescent(openTo); rigMirrorDirty = true; }
    let handAngle = null;
    let handArmed = false;
    // One paint for every socket that speaks for ONE verb: an unfolded key, or a collapsed node whose band
    // holds a single power (the five powers, the Gyre, the cloak). Write only what changed: a settled HUD
    // frame must not dirty the SVG.
    const paintSocket = (sk, slot, node) => {
      const st = slotStates[sid(slot)] || {};
      const state = st.state || 'ready';
      const live = st.live === true;
      const active = st.active === true;
      const running = st.running === true;
      const detonate = st.detonate === true;
      const firing = st.firing === true;
      const held = st.held === true;
      const arsenalId = st.arsenalId || '';
      if (sk.arsenalId !== arsenalId) {
        sk.arsenalId = arsenalId;
        const markup = arsenalIcon(arsenalId, 24, '', visor);
        sk.iconEl.innerHTML = markup;
        const authored = markup.length > 0;
        setClass(sk.iconEl, 'has-arsenal', authored);
        // With no authored drawing the socket keeps the generic kit mark and SAYS so (dim, family).
        setAttr(sk.iconEl, 'data-glyph-source', authored ? 'authored' : 'family');
      }
      if (sk.state !== state || sk.live !== live || sk.active !== active || sk.running !== running
        || sk.detonate !== detonate || sk.firing !== firing || sk.held !== held) {
        // Off cooldown: one shimmer crosses the socket and it pops a hair, once, from the state change.
        if (visor && sk.state === 'cooldown' && state === 'ready') readyBeat(sk);
        if (sk.state && sk.state !== state) setClass(sk.el, `is-${sk.state}`, false);
        sk.state = state;
        sk.live = live;
        sk.active = active;
        sk.running = running;
        sk.detonate = detonate;
        sk.firing = firing;
        sk.held = held;
        setClass(sk.el, `is-${state}`, true);
        setClass(sk.el, 'is-live', live);
        setClass(sk.el, 'is-active', active);
        setClass(sk.el, 'is-running', running);
        setClass(sk.el, 'is-detonate', detonate);
        setClass(sk.el, 'is-held', held);
        setClass(sk.el, 'is-firing', firing);
        rigMirrorDirty = true;
        const lit = state === 'armed' || active || running || detonate || firing;
        setAttr(sk.armed, 'opacity', lit ? '1' : '0');
        setAttr(sk.armedB, 'opacity', lit ? '.34' : '0');
        setAttr(sk.el, 'aria-pressed', lit ? 'true' : 'false');
      }
      const cdFrac = state === 'cooldown' ? Math.max(0, Math.min(1, Number(st.cooldown) || 0)) : 0;
      sk.spring.set(cdFrac);
      if (sk.cdWipe) {
        const rem = state === 'cooldown' ? Math.max(0, Math.min(1, 1 - cdFrac)) : 0;
        setCssVar(sk.cdWipe, '--cd-rem', rem.toFixed(3));
      }
      if (sk.cdNum) {
        setText(sk.cdNum, state === 'cooldown' && Number(st.cooldownSec) > 0 ? `${Math.ceil(Number(st.cooldownSec))}s` : '');
      }
      const plowLoaded = Number.isFinite(st.plowCount) && st.plowCount > 0;
      const countText = plowLoaded ? String(st.plowCount) : (Number.isFinite(st.count) ? `×${st.count}` : '');
      setText(sk.count, countText);
      setClass(sk.count, 'is-plow-count', plowLoaded);
      // D7 orbit pips: repaint only when the held set or a hull fraction actually moves.
      if (sk.orbitPips) {
        const fr = Array.isArray(st.orbitPlates) ? st.orbitPlates : [];
        const sig = fr.map((v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 20)).join(',');
        if (sig !== sk.orbitSig) {
          sk.orbitSig = sig;
          const kids = sk.orbitPips.children;
          for (let i = 0; i < kids.length; i++) {
            const f = fr[i];
            kids[i].style.display = f == null ? 'none' : '';
            if (f != null) kids[i].style.setProperty('--pip-fill', `${Math.round(Math.max(0, Math.min(1, Number(f) || 0)) * 100)}%`);
          }
        }
      }
      // The verb's EFFECTIVE name ("Bomb" → "Detonate", "Plow" → "Launch").
      const label = typeof st.label === 'string' && st.label ? st.label : (node ? sk.group.name : slot.name);
      const shown = visor ? label.split(' · ')[0].replace(/\s+×\d+.*$|\s+(?:ON|OFF)$/i, '') : (st.iconOnly ? '' : label);
      setText(sk.labelNode, shown);
      setText(sk.shortLabelNode, st.iconOnly ? '' : (st.shortLabel || shown.replace(/\s+\+\s+.*$/, '').replace(/\s+×\d+.*$/, '')
        .replace(/^Shove · Pushes away\b/i, 'Shove · Push away')));
      // The verb's reveal phrase moves with its state ("Ready" → "Recharging — 3s"); the
      // binder writes it only when the words change, so a settled frame writes nothing.
      const tip = st.tip || (node ? sk.group.tip || '' : '');
      const brief = visor ? (st.briefTip || '') : '';
      if (tip) setAttr(sk.el, 'data-why', tip);
      else clearAttr(sk.el, 'data-why');
      if (brief) setAttr(sk.el, 'data-why-brief', brief);
      else if (visor) clearAttr(sk.el, 'data-why-brief');
      const statusPhrase = firing ? 'Activating. ' : (detonate ? 'Armed to detonate. ' : (active || running ? 'Active. ' : ''));
      setAttr(sk.el, 'aria-label', `${statusPhrase}${tip ? tip.replace(/\n/g, '. ') : `${sk.label}`}`);
      return state;
    };
    if (moreKeyEl && typeof d.moreKey === 'string' && d.moreKey) {
      setText(moreKeyEl, d.moreKey);
      setAttr(moreBtn, 'aria-label', `More actions, key ${d.moreKey}`);
      setAttr(moreBtn, 'data-why', `More actions — open the context wheel (${d.moreKey})`);
      setAttr(moreBtn, 'data-why-brief', `More · ${d.moreKey}\nOpen the context wheel for brake, scan, mine, and drive controls`);
    }
    if (Object.prototype.hasOwnProperty.call(d, 'powerCaption')) {
      setPowerCaption(d.powerCaption);
    }
    for (const sk of sockets) {
      if (sk.slot) {
        const state = paintSocket(sk, sk.slot, false);
        const st = slotStates[sid(sk.slot)] || {};
        if (handAngle == null || sid(sk.slot) === handSlot) {
          handAngle = sk.angle;
          handArmed = state === 'armed' || st.active === true || st.firing === true;
        }
      } else if (sk.group.slots.length === 1) {
        const state = paintSocket(sk, sk.group.slots[0], true);
        const st = slotStates[sid(sk.group.slots[0])] || {};
        if (handAngle == null || sid(sk.group.slots[0]) === handSlot) {
          handAngle = sk.angle;
          handArmed = state === 'armed' || st.active === true || st.firing === true;
        }
      } else {
        const readiness = sk.group.slots.reduce((m, sl) => {
          const st = slotStates[sid(sl)] || {};
          return Math.min(m, st.state === 'cooldown' ? Number(st.cooldown) || 0 : 1);
        }, 1);
        sk.spring.set(readiness < 1 ? readiness : 0);
      }
    }
    if (handAngle != null) {
      if (!handPainted && handSpring.value === handAngle) handSpring.set(handAngle, { instant: true });
      else handSpring.set(handAngle);
      handPainted = true;
    }
    // engaged: full light and its bloom; resting: the same Hand, quieter, so "armed" still reads
    setAttr(armLine, 'opacity', handArmed ? '1' : '.58');
    setAttr(armBloom, 'opacity', handArmed ? '.34' : '0');
    setAttr(armPip, 'opacity', handArmed ? '1' : '.7');
    syncRigMirror();
    // Liveness for the lean rail gate: any slot cooling down, engaged or animating.
    let live = false;
    for (const id in slotStates) {
      const st = slotStates[id];
      if (st && (st.state === 'cooldown' || st.active === true || st.firing === true || st.held === true
        || st.running === true || st.detonate === true || st.live === true
        || (Array.isArray(st.orbitPlates) && st.orbitPlates.length > 0))) { live = true; break; }
    }
    liveness.live = live;
    leanOrdnance = d.ordnance;
    leanMoreKey = d.moreKey;
    leanPowerCaption = d.powerCaption;
    leanOrdnancePainted = true;
  }

  function update(d = {}, entity, dt, motionReduced, flashReduced) {
    readouts?.updateCondition(entity, dt, motionReduced, flashReduced);
    if (!d) return;
    const frac = (v, m) => (Number(m) > 0 ? Math.max(0, Math.min(1, Number(v) / Number(m))) : 0);
    if (!readouts) {
      const hullF = frac(d.hull, d.hullMax);
      hull.set(q1000(hullF));
      hull.setTone(hullF < 0.3 ? 'threat' : 'phos');
      const hullPct = Math.round(hullF * 100);
      if (hullPct !== lastHullPct) {
        lastHullPct = hullPct;
        hullRow.val.innerHTML = `${hullPct}<i>%</i>`;
      }
      setClass(hullRow.val, 'is-critical', hullF < 0.3);
      setClass(hullRow.lab, 'is-critical', hullF < 0.3);
      const shieldF = frac(d.shield, d.shieldMax);
      shield.set(q1000(shieldF));
      setText(shieldRow.val, String(Math.round(shieldF * 100)));
    }
    const armorF = frac(d.armor, d.armorMax);
    armor.set(q1000(armorF));
    setText(armorRow.val, String(Math.round(Number(d.armor) || 0)));
    const energyF = frac(d.energy, d.energyMax);
    energy.set(q1000(energyF));
    setText(energyVal, String(Math.round(Number(d.energy) || 0)));
    const heatF = Math.max(0, Math.min(1, Number(d.heat) || 0));
    const heatLocked = d.heatLocked === true || d.heatOverheated === true;
    const heatToneKey = heatLocked || heatF >= 0.99 ? 'threat' : (heatF >= HEAT_HOT_FRAC ? 'hand' : 'hi');
    // The cooldown belongs to the longest lock in the whole battery.
    // Keep per-mount detail on the strip, and name a warm gun only while it can fire.
    const heatGun = heatLocked || heatF < HEAT_HOT_FRAC
      ? ''
      : (typeof d.heatWeaponName === 'string' ? d.heatWeaponName.trim() : '');
    heat.set(q1000(heatF));
    heat.setTone(heatToneKey);
    setText(heatLabel, heatLocked ? 'Overheated' : heatGun || 'Heat');
    setClass(heatLabel, 'is-naming-gun', heatLocked || !!heatGun);
    const heatPct = Math.round(heatF * 100);
    const heatLockSuffix = heatLocked && Number(d.heatLockRemainingS) > 0
      ? ` (${Math.max(0.1, Number(d.heatLockRemainingS)).toFixed(1)}s)` : '';
    const heatAutoSuffix = d.autoFire === true ? ' AUTO' : '';
    if (heatRoll) heatRoll.set(heatPct, heatLockSuffix + heatAutoSuffix);
    else setText(heatVal, `${heatPct}%${heatLockSuffix}${heatAutoSuffix}`);
    readouts?.setHeat(heatF);
    // Per-gun strip. Change detection covers pct + tone per slot so settled frames write nothing.
    const heatSlotList = Array.isArray(d.heatSlots) ? d.heatSlots : EMPTY_LIST;
    if (heatSlotsMovedLean(heatSlotList)) {
      const slots = heatSlotList;
      const shown = slots.length > 1;
      setStyle(heatSlotsRow, 'display', shown ? '' : 'none');
      if (shown) {
        for (let i = 0; i < heatSlotNodes.length; i++) {
          const node = heatSlotNodes[i];
          const sl = slots[i];
          if (!sl) { setStyle(node.track, 'display', 'none'); continue; }
          setStyle(node.track, 'display', '');
          const tone = sl.locked ? 'locked' : sl.amber ? 'amber' : 'cool';
          setAttr(node.track, 'data-tone', tone);
          setStyle(node.fill, 'width', `${Math.round((sl.frac || 0) * 100)}%`);
        }
      }
    }
    // speed and boost live in the Speed Dial; it keeps its own change detection, so a settled frame
    // writes nothing. `speedMax` is the travel drive's ceiling (V-MAX), the dial's last blade.
    dial.update({
      speed: d.speed, ref: d.speedRef, max: d.speedMax, boost: d.boost, boosting: d.boosting === true, drive: d.driveActive === true,
    });
    if (Number.isFinite(d.drift)) {
      setAttr(driftPip, 'transform', `rotate(${Math.max(-40, Math.min(40, Math.round(d.drift)))} ${P.x} ${P.y})`);
    }
    // S12 perk chips: mount the run's two-slot pick once; a fired trigger replays its pulse.
    const perkSource = Array.isArray(d.perks) ? d.perks : EMPTY_LIST;
    const perkList = !perksMovedLean(perkSource) ? null : perkSource.slice(0, 2);
    const perkSig = perkList ? perkList.map((pk) => pk && pk.id).join(',') : null;
    if (perkList && perkSig !== lastPerkSig) {
      lastPerkSig = perkSig;
      perksWrap.textContent = '';
      perkChips.clear();
      for (const pk of perkList) {
        if (!pk || !pk.id) continue;
        const chip = el('span', 'orr-cluster__perk');
        chip.title = pk.name || pk.id;
        chip.innerHTML = dpIcon(pk.icon || 'spark', 15);
        perksWrap.appendChild(chip);
        perkChips.set(pk.id, { node: chip, pulse: 0, pulseCycle: '' });
      }
      // The caption makes room for the chips; the cluster says so itself (no :has()).
      setClass(root, 'has-perk', perkChips.size > 0);
    }
    const perkPulses = d.perkPulses && typeof d.perkPulses === 'object' ? d.perkPulses : {};
    for (const [id, chip] of perkChips) {
      const n = Number(perkPulses[id]) || 0;
      if (n > chip.pulse) {
        chip.pulseCycle = chip.pulseCycle === 'a' ? 'b' : 'a';
        chip.node.dataset.perkPulse = chip.pulseCycle;
      }
      chip.pulse = n;
    }
    // ordnance: the Hand always points at the current choice. An engaged (armed) slot takes it; when
    // nothing is engaged it stays on the last slot that was, and before any, on the rest slot. Its
    // group is the one unfolded along the crescent. Lean: the pass is skipped while the adapter
    // hands back the same ordnance model, More key and caption (same objects, same paint).
    const ordnanceSettled = leanOrdnancePainted && d.ordnance === leanOrdnance
      && d.moreKey === leanMoreKey && d.powerCaption === leanPowerCaption && !rigMirrorDirty;
    if (!ordnanceSettled) paintOrdnance(d);
    // tether
    const t = d.tether || null;
    // Swarm hides the weight word. Adventure shows Light or Heavy — never tonnes or a strain percent.
    // The beam and the strain dial still draw; the cable's colour is the strain.
    const quietPayload = d.quietTelemetry === true;
    setClass(payload, 'is-quiet', quietPayload);
    const tethered = !!(t && t.state && t.state !== 'Idle');
    if (tethered !== lastTethered) {
      lastTethered = tethered;
      setAttr(tetherG, 'opacity', tethered ? '1' : '0');
      // dataset (not the attribute): the CSS rides the attribute dataset sets in a real
      // DOM, and flight fakes that never sync setAttribute still read dataset.tethered.
      tetherG.dataset.tethered = tethered ? '1' : '0';
    }
    const weight = !quietPayload && tethered && (t.weight === 'Light' || t.weight === 'Heavy') ? t.weight : '';
    setText(weightEl, weightReadoutText(weight, visor));
    setStyle(payload, 'visibility', weight ? 'visible' : 'hidden');
    if (tethered) {
      const st = Math.max(0, Math.min(1, Number(t.strain) || 0));
      strain.set(q1000(st));
      setSag(st);
      strain.setTone(st > 0.85 ? 'threat' : 'phos');
    }
    const decision = nextFlightDecision(d, { swarm: d.swarm === true });
    setText(nextEl, decision);
    setHidden(nextEl, decision === '');
  }

  function arrive() {
    setClass(root, 'is-arriving', true);
    [dial.el, energyRead, heatRead, legend, payload].forEach((node, i) => setCssVar(node, '--orr-delay', `${160 + i * 50}ms`));
    dial.arrive();
    setTimeout(() => setClass(root, 'is-arriving', false), 1500);
  }

  function setRingLegend(next = {}) {
    const text = ringLegendText({
      defName: next.defName != null ? next.defName : name,
      classLine: next.classLine != null ? next.classLine : classLine,
      customName: next.customName,
    });
    if (text === ringLegendShown) return text;
    ringLegendShown = text;
    const path = textPathOf(ringLegend);
    if (path) path.textContent = text;
    return text;
  }

  // The cluster outlives hull swaps ("Make active" in shipworks, a save whose active hull
  // differs): restamp the poster glyph and the legend defaults, then let the legend short-
  // circuit skip the write when nothing actually changed.
  function setHull(next = {}) {
    const nextShipId = next.shipId != null ? next.shipId : shipId;
    const nextVariantId = next.variantId ?? null;
    if (nextShipId !== shipId || nextVariantId !== variantId) {
      shipId = nextShipId;
      variantId = nextVariantId;
      const url = hullPosterUrl(shipId, 'holo');
      if (glyphImage && url) setAttr(glyphImage, 'href', url);
    }
    if (next.name != null) name = next.name;
    if (next.classLine != null) classLine = next.classLine;
    return setRingLegend({ defName: name, classLine });
  }

  return {
    el: root,
    update,
    arrive,
    setRingLegend,
    setHull,
    setPowerCaption,
    dispose() {
      if (rigMirror && typeof document !== 'undefined' && document.body) document.body.removeAttribute('data-sf-rig-active');
      rigMirror = false;
      for (const g of [shield, armor, hull, energy, heat, strain, dial]) g.dispose();
      handSpring.stop();
      for (const sk of sockets) sk.spring.stop();
      heatRoll?.stop();
      if (pressHost) {
        const quiet = { capture: true };
        pressHost.removeEventListener('keydown', onPressDown, quiet);
        pressHost.removeEventListener('keyup', onPressUp, quiet);
        pressHost.removeEventListener('mousedown', onPressDown, quiet);
        pressHost.removeEventListener('mouseup', onPressUp, quiet);
        pressHost.removeEventListener('blur', onPressLost, quiet);
      }
    },
  };
}

export const CLUSTER_GEOMETRY = Object.freeze({ W, H, P, R });

function textPathOf(node) {
  if (!node) return null;
  if (typeof node.querySelector === 'function') {
    const found = node.querySelector('textPath');
    if (found) return found;
  }
  const kids = node.children || node.childNodes || [];
  for (const child of kids) {
    const tag = String(child.localName || child.tagName || '').toLowerCase();
    if (tag === 'textpath') return child;
    const nested = textPathOf(child);
    if (nested) return nested;
  }
  return null;
}
