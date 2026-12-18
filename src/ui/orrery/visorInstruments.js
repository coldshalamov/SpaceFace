import { ensureStyle } from '../kit/style.js';
import { shipConditionMarkup, updateShipCondition } from '../views/hullIntegrity.js';
import { formatSpeed } from '../units.js';
import { reducedMotion } from './motion.js';
import { HEAT_AMBER_BAND } from '../weaponHeat.js';
import { HUD_COMPACT_MAX_HEIGHT, HUD_COMPACT_TIGHT_MAX_HEIGHT } from '../hudSize.js';

const STYLE_ID = 'sf-visor-instruments';

export const VISOR_INSTRUMENTS_CSS = `
.orr-cluster--visor {
  --visor-type:var(--sf-hud-fs-label,14px);
  --visor-dial-scale:.43;
  --visor-dial-size:calc(244px * var(--visor-dial-scale));
  --socket:29px;
  --gap:var(--flight-gap,6px);
  --backing:rgb(var(--visor-smoke,5 11 17) / .91);
  /* One vitals row: a stencil name, then its bar. State words stand above the bar, never on it. */
  --speed-width:4.8em;
  --vital-label:calc(var(--visor-type) * 4.6);
  --vital-gap:8px;
  --vital-word:calc(var(--visor-type) - 4px);
  --vital-bar:6px;
  container:visor / inline-size; font-size:var(--visor-type);
  display:grid; grid-template-columns:minmax(0,1fr);
  width:min(clamp(418px,33vw,570px),calc((100vw - 2 * var(--sf-safe-inset-x,0px)) * .52));
  color:var(--visor-copy,#f2f3ee); font-family:var(--visor-font); text-shadow:0 1px 2px #03080c;
}
@media (min-width:1600px) and (min-height:900px) {
  .orr-cluster--visor { --visor-type:var(--flight-legend,16px); --visor-dial-scale:.525; --socket:34px; }
}
/* The next-decision line and a power's caption stand above the plate and never move it: the camera
   frames the fight around the plate's own rectangle. */
.orr-cluster__next, .orr-visor__caption { position:absolute; left:0; bottom:calc(100% + 8px); z-index:2; }
/* The hull sits inside the drive arc. A soft local shadow holds the
   instruments against bright terrain without fencing off the world. */
.orr-cluster--visor::before {
  content:""; position:absolute; z-index:-1; inset:-65% -38% -50% -38%; pointer-events:none;
  background:radial-gradient(ellipse 50% 54% at 50% 55%,rgb(2 8 14 / .94) 20%,rgb(3 9 15 / .82) 61%,transparent);
}
.orr-visor__readouts {
  grid-row:2; position:relative; display:grid;
  grid-template-columns:var(--visor-dial-size) minmax(0,1fr);
  align-items:center; column-gap:var(--gap); min-height:var(--visor-dial-size);
}
.orr-cluster__keys { grid-row:3; }
.orr-visor__readouts .orr-ratchet {
  position:absolute; inset:0 auto auto 0; width:var(--visor-dial-size); height:var(--visor-dial-size);
  --orr-lab:var(--visor-type);
}
.orr-visor__readouts .orr-ratchet__read {
  inset:auto 0 2% 0; flex-direction:row; gap:5px; align-items:baseline;
}
.orr-visor__readouts .orr-ratchet__numeral { font-size:var(--visor-type); padding:0; border:0; }
.orr-visor__readouts .orr-ratchet .orr-label {
  font:550 var(--orr-lab)/1 var(--visor-font); letter-spacing:.065em; color:#d4e7eb;
}
.orr-visor__readouts .orr-ratchet .orr-ratchet__tag.is-burning { color:var(--dp-lamp-hot); }
.orr-visor__readouts .orr-ratchet__tag:not(.is-burning),
.orr-visor__readouts .orr-ratchet.is-burning :is(.orr-ratchet__word,.orr-ratchet__numeral),
.orr-visor__readouts:has(.orr-cluster__payload:not([hidden])) .orr-ratchet:not(.is-burning) .orr-ratchet__read { display:none; }
.orr-visor__readouts:has(.orr-cluster__payload:not([hidden])) .orr-ratchet.is-burning .orr-ratchet__read {
  inset:calc(50% + var(--visor-type) * 1.8) auto auto calc(100% + var(--gap));
  width:calc(100cqw - var(--visor-dial-size) - var(--gap)); justify-content:flex-end;
  padding-right:calc((var(--speed-width) - var(--visor-type) * 3.6) / 2); box-sizing:border-box;
}
.orr-cluster--visor .orr-cluster__payload {
  position:absolute; bottom:0; left:0; width:var(--visor-dial-size); text-align:center;
  color:var(--visor-ice,#a9edf4); font:700 var(--visor-type)/1.1 var(--dp-face-label,system-ui);
  text-transform:uppercase; letter-spacing:.05em;
}
.orr-cluster__weight:not(:empty) { background:var(--backing); padding-inline:5px; }
.orr-cluster__strain { display:block; margin:3px auto 0; width:78%; height:5px;
  background:#142838; outline:1px solid #03080c; transform:skewX(-30deg); }
.orr-cluster__pulse { display:block; height:100%; background:currentColor; transform-origin:0 50%; }
.orr-cluster--visor .orr-cluster__payload.is-strained { color:var(--dp-danger-hot,#ff947e); }
.orr-cluster--visor.is-strained .orr-cluster__key[data-power="line"] { --orr-power-col:#ff7356; }

.orr-visor__integrity.sf-schematic.sf-integrity, #hud .orr-visor__integrity.sf-schematic.sf-integrity {
  --si-blue:var(--visor-ice); --si-paper:#ecf3f3; --visor-lamina-edge:#93b9c6; --visor-lamina-core:#eff7f6;
  /* The old HUD's .sf-schematic rule centres and shrink-wraps its children: undone here, so the
     vitals take every pixel the ship leaves. */
  /* Reserve the braking line even when clear so the instruments never jump. */
  margin-bottom:1.25em; position:static; display:grid; grid-column:2; grid-row:auto; grid-template-columns:minmax(0,1fr) var(--speed-width);
  align-self:center; justify-self:stretch; align-items:center; justify-items:stretch; column-gap:var(--gap);
  width:100%; min-width:0; max-width:none; height:auto; aspect-ratio:auto;
  font-family:var(--visor-font);
}
.orr-visor__integrity.sf-integrity .sf-integrity__art, #hud .orr-visor__integrity.sf-integrity .sf-integrity__art {
  position:absolute; inset:calc(var(--visor-dial-size) * .22) auto auto calc(var(--visor-dial-size) * .24);
  height:calc(var(--visor-dial-size) * .52); width:calc(var(--visor-dial-size) * .52); margin:0;
  background:none; pointer-events:none;
}
.orr-visor__velocity {
  grid-area:1 / 2; align-self:center; text-align:center; white-space:normal; width:min-content; justify-self:center;
  font:500 var(--visor-type)/1.15 var(--visor-font); font-variant-numeric:tabular-nums;
  color:var(--flight-dim); text-shadow:0 1px 4px #03080c; transition:color 140ms ease-out;
}
.orr-visor__velocity::first-line {
  font:430 calc(var(--visor-type) * 2.18)/1.05 var(--visor-font); letter-spacing:-.035em; color:var(--flight-paper);
}
.orr-ratchet.is-burning + .orr-visor__integrity .orr-visor__velocity {
  color:var(--dp-lamp-hot);
}
.orr-visor__integrity.sf-schematic.sf-integrity[data-hull="damaged"],
#hud .orr-visor__integrity.sf-schematic.sf-integrity[data-hull="damaged"] {
  --visor-lamina-edge:#ac7534; --visor-lamina-core:var(--dp-lamp-hot, #ffd98c);
}
.orr-visor__integrity.sf-schematic.sf-integrity:is([data-hull="critical"], [data-hull="destroyed"]),
#hud .orr-visor__integrity.sf-schematic.sf-integrity:is([data-hull="critical"], [data-hull="destroyed"]) {
  --visor-lamina-edge:var(--dp-danger, #ff5038); --visor-lamina-core:var(--dp-danger-hot, #ff8a70);
}
.orr-visor__integrity.sf-integrity .sf-integrity__gradient-edge,
#hud .orr-visor__integrity.sf-schematic.sf-integrity .sf-integrity__gradient-edge { stop-color:var(--visor-lamina-edge); }
.orr-visor__integrity.sf-integrity .sf-integrity__gradient-core,
#hud .orr-visor__integrity.sf-schematic.sf-integrity .sf-integrity__gradient-core { stop-color:var(--visor-lamina-core); }
.orr-visor__integrity .sf-integrity__compact-readouts {
  display:grid; grid-area:1 / 1; gap:8px; width:100%; min-width:0; box-sizing:border-box; padding:0 0 8px;
}
.orr-visor__integrity.sf-integrity :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout) {
  position:static; display:flex; align-items:baseline; justify-content:space-between; gap:4px; line-height:1;
  width:auto; height:auto; min-width:0;
}
.orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) {
  position:static; color:inherit; font-size:var(--visor-type); line-height:1; letter-spacing:0; white-space:nowrap;
}
.orr-visor__integrity .sf-integrity__hull-value, .orr-visor__integrity .sf-integrity__shield-value { font-weight:650; }
.orr-visor__integrity:is([data-hull="critical"], [data-hull="destroyed"]) .sf-integrity__hull-value { color:var(--dp-danger-hot, #ff8a70); }
.orr-visor__reading {
  position:relative; display:grid; grid-template-columns:var(--vital-label) minmax(0,1fr);
  align-items:center; column-gap:var(--vital-gap); padding-top:var(--vital-word); min-width:0; --visor-fill:#92d9eb;
}
.orr-visor__reading > :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout, .orr-visor__line) { grid-column:1; grid-row:1; }
.orr-visor__reading > .orr-visor__meter { grid-column:2; grid-row:1; }
/* The name is taller than its bar; it straddles the bar and never opens up the row. */
.orr-visor__integrity.sf-integrity :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout), .orr-visor__reading > .orr-visor__line {
  display:flex; align-items:center; height:var(--vital-bar);
}
/* Stencil names, inline left of their bars. */
.orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label), .orr-visor__tag {
  font:480 var(--visor-type)/1 var(--visor-font); letter-spacing:.09em; text-transform:uppercase; color:var(--flight-dim);
}
.orr-cluster--visor .orr-visor__integrity.sf-integrity[data-hull="critical"] .sf-integrity__hull-readout .sf-integrity__label {
  font-size:var(--visor-type); letter-spacing:.1em; white-space:nowrap;
}
.orr-visor__integrity.sf-integrity .sf-integrity__hull-value, .orr-visor__integrity.sf-integrity .sf-integrity__shield-value {
  position:absolute; top:-5px; right:4px; font-size:var(--visor-type); line-height:1;
}
.orr-visor__reading[data-meter="heat"] { --visor-fill:var(--flight-gold); }
.orr-visor__reading[data-meter="shield"] { --visor-fill:var(--visor-ice); }
.orr-visor__reading[data-meter="hull"] { --visor-fill:var(--flight-paper); }
.orr-visor__reading[data-meter="hull"].has-critical { --visor-fill:var(--k-red, #ff5038); }
.orr-visor__reading.has-critical, .orr-visor__reading.is-hot { --visor-fill:var(--dp-danger, #ff7159); }
.orr-visor__line { line-height:1; }
.orr-visor__line .orr-label { font:700 var(--visor-type)/1 var(--visor-font); font-variation-settings:normal; letter-spacing:.02em; color:var(--visor-copy, #ecf3f3); }
/* A lock or a hot gun takes the full row. Long names wrap clear of the live timer. */
.orr-cluster--visor .orr-visor__line .orr-label:not(.is-naming-gun) {
  position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap;
}
.orr-visor__line b { position:absolute; top:-5px; right:4px; white-space:nowrap; font:650 var(--visor-type)/1 var(--visor-font); font-variant-numeric:tabular-nums; }
.orr-visor__reading:has(.is-naming-gun) { padding-top:4px; row-gap:4px; }
.orr-visor__reading:has(.is-naming-gun) .orr-visor__line {
  grid-column:1 / -1; height:auto; gap:6px; justify-content:space-between; flex-wrap:wrap;
}
.orr-visor__line:has(.is-naming-gun) .orr-visor__tag { display:none; }
.orr-visor__line .orr-label.is-naming-gun { white-space:normal; overflow-wrap:anywhere; }
.orr-visor__line .is-naming-gun + b { position:static; margin-left:auto; }
.orr-visor__reading:has(.is-naming-gun) .orr-visor__meter { grid-area:2 / 1 / 3 / -1; margin:0; }
.orr-visor__reading.is-hot :is(.orr-visor__tag, .orr-visor__line b), .orr-visor__reading.is-hot .orr-visor__line .orr-label,
.orr-visor__reading.has-critical .sf-integrity__label,
.orr-visor__integrity[data-shield="offline"] .sf-integrity__shield-value { color:var(--dp-danger-hot,#ff947e); }
.orr-visor__meter { position:relative; height:var(--vital-bar); margin:0 5px 0 4px; overflow:hidden;
  clip-path:polygon(3px 0,100% 0,calc(100% - 3px) 100%,0 100%); background:rgb(170 193 192 / .24); box-shadow:0 1px 4px #010609; }
/* The overheat mark. */
.orr-visor__reading[data-meter="heat"] .orr-visor__meter::before {
  content:""; position:absolute; z-index:2; top:0; bottom:0; left:${HEAT_AMBER_BAND * 100}%; width:2px;
  background:#ffcf75; box-shadow:0 0 0 1px #291d18;
}
.orr-visor__reading.is-hot[data-meter="heat"] .orr-visor__meter::before { background:#fff6de; }
.orr-visor__meter-fill, .orr-visor__meter-ghost { position:absolute; inset:0; transform:translateX(-100%); }
.orr-visor__meter-fill { box-sizing:border-box; border-right:2px solid var(--dp-fin-lead, rgb(255 255 255 / .85));
  background:linear-gradient(90deg, rgb(3 13 18 / .21),transparent 75%),var(--visor-fill);
  transition:transform 180ms var(--dp-ease-out, ease-out); }
.orr-visor__meter-ghost { background:#f4fbff; opacity:0; }
.orr-visor__meter-glint { position:absolute; inset:0 0 0 auto; width:22px; opacity:0;
  background:linear-gradient(90deg, rgb(255 255 255 / 0), rgb(255 255 255 / .95)); }
/* Keep the tracks quiet. Only armour has breaks, heat has one trip point. */
.orr-visor__reading[data-meter="hull"] .orr-visor__meter::after {
  content:""; position:absolute; inset:0; pointer-events:none;
  background:repeating-linear-gradient(90deg,transparent 0 calc(25% - 2px),#09121b calc(25% - 2px) 25%);
}
.orr-visor__reading[data-meter="heat"] .orr-visor__meter { height:3px; }
.orr-cluster__keys { display:flex; align-items:stretch; gap:1px; padding-top:13px; }
.orr-cluster__key, .orr-visor__more {
  position:relative; box-sizing:border-box; min-width:0; flex:1 1 0; cursor:pointer;
  transition:background-color 130ms ease-out; border-radius:0; border:0;
  background:none; box-shadow:none; text-shadow:0 1px 3px #000;
  font:600 var(--visor-type)/1.15 var(--visor-font); color:var(--visor-copy,#edf7ff);
}
.orr-cluster__key[data-power="bomb"] { flex-grow:1.25; }

.orr-cluster__key :is(.orr-cluster__icon,.orr-cluster__cdwipe,.orr-cluster__cdnum,.orr-cluster__shine,.orr-cluster__ring) {
  position:absolute; top:6px; left:50%; margin-left:calc(var(--socket) / -2);
  width:var(--socket); height:var(--socket); pointer-events:none;
}
.orr-cluster__ring { box-sizing:border-box; border-radius:50%; }
.orr-cluster__key[aria-pressed="true"]:not(.is-cooldown) .orr-cluster__ring { background:radial-gradient(ellipse at 50% 80%,rgb(255 188 89 / .23),transparent 72%); }
/* A bearing under each tool carries readiness. The engaged tool has
   a single gold pointer. Nothing encloses a glyph until it is cooling. */
.orr-cluster__key::before, .orr-visor__more::before {
  content:""; position:absolute; top:calc(var(--socket) + 12px); height:1px; left:0; right:0;
  background:rgb(205 226 228 / .25); transform-origin:center;
  transition:transform 160ms ease-out,background-color 160ms ease-out;
}
.orr-cluster__key.is-current::before { height:2px; background:var(--flight-gold); }
.orr-cluster__key.is-current::after {
  content:""; position:absolute; top:calc(var(--socket) + 8px); left:50%; transform:translateX(-50%);
  border:4px solid transparent; border-top:0; border-bottom-color:var(--flight-gold);
}
.orr-cluster__key.is-current .orr-cluster__keytag b { color:var(--flight-gold); }
.orr-cluster__key:is(:hover,:focus-visible)::before, .orr-visor__more:is(:hover,:focus-visible)::before {
  transform:scaleX(.75); background-color:var(--flight-paper);
}
.orr-cluster__key.is-cooldown::before { background:rgb(224 239 235 / .14); }
.orr-cluster__key.is-pressed::before { transform:scaleX(.52); }
.orr-cluster__key.is-current[aria-pressed="true"]::before { box-shadow:0 -3px 9px rgb(255 187 82 / .46); }
.orr-cluster__key.is-held::before { height:3px; background:var(--visor-ice); }
.orr-cluster__key.is-live:not(.is-current) .orr-cluster__ring { border-bottom:2px solid var(--visor-ice,#a9edf4); }
.orr-cluster__key:is(.is-empty,.is-locked) .orr-cluster__icon { color:#8b9da5; }
.orr-cluster__key:is(.is-empty,.is-locked) .orr-cluster__ring::after {
  content:""; position:absolute; inset:50% 0 auto; height:2px; background:#ff9574; transform:rotate(-45deg);
}
.orr-cluster__key.is-cooldown .orr-cluster__icon { color:#658193; }
.orr-cluster__shine { border-radius:50%; overflow:hidden; }
.orr-cluster--visor .orr-cluster__shine::before { content:""; position:absolute; inset:-4px; opacity:0; transform:translateX(-110%);
  background:linear-gradient(105deg, rgb(255 255 255 / 0) 30%, rgb(255 255 255 / .55) 50%, rgb(255 255 255 / 0) 70%); }
/* A real key or button press shows on the glass: the cap goes down a pixel and the socket presses
   in, for as long as the key is held. Driven by the input event itself, never a timer. */
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__ring,
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__icon { transform:translateY(1px) scale(.92); transition-duration:var(--dp-d-press, 80ms); }
.orr-cluster--visor .orr-cluster__key .orr-cluster__icon { transition:transform 160ms var(--dp-ease-spring, ease-out); }
.orr-cluster--visor .orr-cluster__key:not(.is-pressed):is(:hover,:focus-visible) .orr-cluster__icon { transform:translateY(-2px); }
.orr-cluster__key.is-detonate .orr-cluster__keyword { color:#ffd99c; font-weight:700; }
.orr-cluster__key.is-detonate :is(.arsenal-fuse-lamp,.arsenal-fuse-rays) { fill:#ff8f3d; stroke:#ff8f3d; }
/* Cooldown wipe + whole-second numeral right inside the tile. */
/* Cooldown is a clockwise sweep inside the socket: the shaded part is the time still to wait, and it
   closes up clockwise from twelve. Two half-discs, each turned by transform alone from the one
   --cd-rem value the cluster already writes. */
.orr-cluster--visor .orr-cluster__cdwipe {
  display:none;
  border-radius:50%; overflow:hidden; pointer-events:none;
  background:var(--visor-ice); mask-image:radial-gradient(closest-side,transparent calc(100% - 2.4px),black calc(100% - 1.6px),black calc(100% - .8px),transparent);
}
.orr-cluster--visor .orr-cluster__cdwipe > i { position:absolute; top:0; bottom:0; width:50%; overflow:hidden; }
.orr-cluster--visor .orr-cluster__cdwipe > i::before { content:""; position:absolute; inset:0; background:rgb(4 10 16 / .74); }
.orr-cluster--visor .orr-cluster__cdwipe > i:first-child { left:50%; }
.orr-cluster--visor .orr-cluster__cdwipe > i:first-child::before { transform-origin:0 50%;
  transform:rotate(clamp(0deg, calc((1 - var(--cd-rem, 0)) * 360deg), 180deg)); }
.orr-cluster--visor .orr-cluster__cdwipe > i:last-child { left:0; }
.orr-cluster--visor .orr-cluster__cdwipe > i:last-child::before { transform-origin:100% 50%;
  transform:rotate(clamp(0deg, calc((1 - var(--cd-rem, 0)) * 360deg - 180deg), 180deg)); }
.orr-cluster--visor .orr-cluster__key.is-cooldown .orr-cluster__cdwipe { display:block; }
/* Keep the power recognizable while its progress ring fills. Long bindings
   retain their full row and take the compact timer inside the ring. */
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key .orr-cluster__icon {
  color:var(--flight-dim); transform:scale(.76);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key:has(.orr-cluster__cdnum:not(:empty)) .orr-cluster__keytag b {
  transform:translateX(-.72em);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key .orr-cluster__cdnum {
  top:auto; bottom:0; left:50%; margin:0; width:auto; height:calc(var(--visor-type) * 1.24); color:var(--visor-ice);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown:not(.has-short-key):has(.orr-cluster__cdnum:not(:empty)) .orr-cluster__icon {
  opacity:.22;
}
.orr-cluster--visor .orr-cluster__cdnum {
  display:none;
  place-items:center; pointer-events:none;
  font:570 14px/1 var(--visor-font); font-variant-numeric:tabular-nums;
  color:#f4f8fa; text-shadow:0 0 3px #04090e, 0 1px 4px #04090e;
}
.orr-cluster--visor .orr-cluster__key.is-cooldown .orr-cluster__cdnum:not(:empty) { display:grid; }
.orr-cluster--visor .orr-cluster__keytag {
  display:flex; align-items:center; justify-content:center; padding:calc(var(--socket) + 19px) 0 0;
  font:inherit; text-transform:none; letter-spacing:0;
}
.orr-cluster__key .orr-cluster__keyword { display:none; }
.orr-cluster__key .orr-cluster__keytag b, .orr-visor__more b {
  order:1; min-width:1.25em; padding:0 3px; border:0;
  color:var(--flight-dim); font:510 var(--visor-type)/1.24 var(--visor-font); text-align:center;
  background:transparent; transition:color 110ms ease, background-color 110ms ease;
}
.orr-cluster__key:is(:hover,:focus-visible) .orr-cluster__keytag b, .orr-visor__more:is(:hover,:focus-visible) b { color:var(--flight-gold); }
.orr-cluster__keytag b:empty { display:none; }
.orr-cluster--visor .orr-cluster__keytag:has(b:empty) .orr-cluster__keyword {
  display:block; white-space:normal; overflow-wrap:anywhere; color:var(--visor-flight-muted);
}
.orr-cluster--visor .orr-cluster__key.is-detonate .orr-cluster__keyword {
  display:block; position:absolute; bottom:calc(100% - 1px); left:50%; transform:translateX(-50%);
  background:#251709; padding:2px 6px; border-bottom:1px solid currentColor; z-index:1;
}
.orr-cluster__key.is-pressed .orr-cluster__keytag b, .orr-visor__more.is-pressed b { transform:translateY(1px); }
/* The count rides the shoulder of its own socket, clear of the next key's cap. */
.orr-cluster__count:not(:empty) { top:2px; right:0; padding:0; background:none; color:var(--flight-paper);
  font:530 var(--visor-type)/1.2 var(--visor-font); }
.orr-cluster__count.is-plow-count { color:#ffda85; }
.orr-visor__more, #hud .orr-cluster--visor .orr-visor__more {
  display:flex; flex-direction:column; align-items:center; justify-content:flex-end;
  padding:0; gap:13px; pointer-events:auto; text-transform:none;
}
.orr-visor__more span { display:block; width:var(--socket); height:var(--socket); }
.orr-visor__more svg { width:100%; height:100%; transition:transform 210ms ease-out; }
.orr-visor__more:is(:hover,:focus-visible,.is-pressed) svg { transform:rotate(36deg); color:var(--flight-gold); }
.orr-cluster--visor .orr-cluster__icon .arsenal-core { color:var(--visor-ice); }
.orr-cluster--visor .orr-cluster__key.is-current .orr-cluster__icon { color:var(--flight-gold); }
.orr-cluster--visor .orr-cluster__key:is(.is-current,.is-firing,.is-held) .arsenal-core { color:#fff9de; }
.orr-cluster--visor .orr-cluster__key:is(.is-cooldown,.is-empty,.is-locked) .arsenal-core { color:inherit; }
@media (prefers-reduced-motion:reduce) { .orr-visor__more svg { transition:none; } }
html.sf-reduce-motion .orr-visor__more svg { transition:none; }
.orr-visor__more:is(:hover,:focus-visible), .orr-cluster__key:is(:hover,:focus-visible) { color:white; }
.orr-visor__more:focus-visible, .orr-cluster__key:focus-visible { outline:2px solid #acfbff; outline-offset:-1px; }
.orr-visor__caption {
  display:flex; gap:var(--gap); align-items:baseline; width:fit-content; max-width:100%; box-sizing:border-box;
  padding:4px 10px; background:var(--backing); border-left:2px solid #a9edf4; font:500 var(--visor-type)/1.2 var(--visor-font);
}
.orr-visor__caption[hidden] { display:none !important; }
.orr-visor__caption-name { color:var(--visor-ice, #a9edf4); font-weight:700; flex:0 0 auto; }
.orr-visor__caption-text { color:#eef5f7; min-width:0; }
.orr-cluster__next:not([hidden]) + .orr-visor__caption { display:none; }
@media (max-height:${HUD_COMPACT_MAX_HEIGHT}px) {
  .orr-cluster--visor .orr-cluster__key .orr-cluster__keyword { display:none; }
  .orr-cluster--visor { --visor-dial-scale:.405; --socket:28px; --gap:3px; --speed-width:76px; --vital-bar:8px; }
  .orr-visor__integrity .sf-integrity__compact-readouts { gap:2px; padding-block:2px 3px; }
}
@media (max-height:${HUD_COMPACT_TIGHT_MAX_HEIGHT}px) {
  .orr-cluster--visor { --visor-dial-scale:.365; --socket:26px; --speed-width:66px; --vital-bar:6px; }
}
@media (prefers-contrast: more) {
  .orr-cluster--visor { --backing:#03080c; --visor-copy:white; }
  .orr-visor__readouts, .orr-cluster__keys { background:#03080c; }
}
@media (prefers-reduced-motion: reduce) {
  .orr-cluster--visor *, .orr-cluster--visor *::before { animation:none !important; transition:none !important; }
}
html.sf-reduce-motion .orr-cluster--visor::before,
html.sf-reduce-motion .orr-cluster--visor *, html.sf-reduce-motion .orr-cluster--visor *::before,
html.sf-reduce-motion .orr-cluster--visor *::after { transition:none !important; animation:none !important; }
@media (forced-colors:active) {
  .orr-visor__more, .orr-visor__caption, .orr-visor__readouts, .orr-cluster__keys { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
  .orr-visor__readouts { clip-path:none; box-shadow:none; }
  .orr-cluster__key.is-current .orr-cluster__ring { outline-color:Highlight; }
  .orr-visor__meter, .orr-cluster__strain { background:Canvas; border:1px solid CanvasText; }
  .orr-visor__meter::after { display:none; }
  .orr-visor__reading[data-meter="heat"] .orr-visor__meter::before { background:CanvasText; forced-color-adjust:none; }
  .orr-visor__meter-fill, .orr-cluster__pulse { background:Highlight; forced-color-adjust:none; }
}
`;

function el(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function createVisorReadouts(instrument, shipId, heatLabel, heatValue) {
  ensureStyle(document, STYLE_ID, VISOR_INSTRUMENTS_CSS);

  const root = el('div', 'orr-visor__readouts is-fight');
  const condition = el('div', 'orr-visor__integrity sf-schematic sf-integrity');
  condition.innerHTML = shipConditionMarkup(shipId, undefined, { compact: true });

  const heat = el('div', 'orr-visor__reading');
  heat.dataset.meter = 'heat';
  const line = el('div', 'orr-visor__line');
  const tag = el('span', 'orr-visor__tag');
  tag.setAttribute('aria-hidden', 'true');
  tag.textContent = 'HEAT';
  line.append(tag, heatLabel, heatValue);
  const meter = el('div', 'orr-visor__meter');
  meter.setAttribute('aria-hidden', 'true');
  const ghost = el('span', 'orr-visor__meter-ghost');
  const fill = el('span', 'orr-visor__meter-fill');
  const glint = el('span', 'orr-visor__meter-glint');
  fill.appendChild(glint);
  meter.append(ghost, fill);
  heat.append(line, meter);
  condition.querySelector('.sf-integrity__compact-readouts').appendChild(heat);
  const velocity = el('span', 'orr-visor__velocity');
  condition.appendChild(velocity);
  root.append(instrument, condition);
  let lastSpeed;

  let heatShown = -1, glintPulse, ghostPulse, wasHot = false;
  const heatSeat = (p) => `translateX(${(p - 100).toFixed(1)}%)`;

  return {
    el: root,
    updateCondition(entity, dt, motionReduced, flashReduced, speed) {
      // Share the drift sample. A steady reading needs neither a string nor a DOM write.
      const rounded = Number.isFinite(speed) ? Math.round(speed) : null;
      if (rounded !== lastSpeed) {
        velocity.textContent = rounded === null ? '' : formatSpeed(rounded);
        lastSpeed = rounded;
      }
      updateShipCondition(condition, entity, dt, motionReduced, flashReduced);
    },
    setHeat(fraction, locked = false, quiet = false) {
      const pct = Math.round(Math.max(0, Math.min(1, Number(fraction) || 0)) * 1000) / 10;
      const hot = locked || fraction >= HEAT_AMBER_BAND;
      if (hot !== wasHot) {
        heat.classList.toggle('is-hot', hot);
        wasHot = hot;
      }
      if (heatShown === pct) return;
      const from = heatShown;
      heatShown = pct;
      fill.style.transform = heatSeat(pct);
      if (from >= 0 && !quiet && !reducedMotion() && typeof fill.animate === 'function') {
        if (pct > from && glintPulse?.playState !== 'running') {
          glintPulse = glint.animate([{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
        }
        if (from - pct > 1 && ghostPulse?.playState !== 'running') {
          ghostPulse = ghost.animate([
            { transform: heatSeat(from), opacity: .9 },
            { transform: heatSeat(from), opacity: .8, offset: .3 },
            { transform: heatSeat(pct), opacity: 0 },
          ], { duration: 420, easing: 'cubic-bezier(.3, 0, .2, 1)' });
        }
      }
    },
  };
}
