import { ensureStyle } from '../kit/style.js';
import { shipConditionMarkup, updateShipCondition } from '../views/hullIntegrity.js';
import { reducedMotion } from './motion.js';
import { HEAT_AMBER_BAND } from '../weaponHeat.js';
import { HUD_COMPACT_MAX_HEIGHT, HUD_COMPACT_TIGHT_MAX_HEIGHT } from '../hudSize.js';

const STYLE_ID = 'sf-visor-instruments';

export const VISOR_INSTRUMENTS_CSS = `
.orr-cluster--visor {
  --visor-type:var(--sf-hud-fs-label,14px);
  --visor-value-type:var(--sf-hud-fs-lead,16px);
  --visor-dial-scale:.48;
  --visor-dial-size:calc(244px * var(--visor-dial-scale));
  --socket:32px;
  --gap:var(--flight-gap,6px);
  --backing:rgb(5 11 17 / .90);
  /* One vitals row: a stencil name, then its bar. State words stand above the bar, never on it. */
  --vital-art:90px;
  --vital-label:calc(var(--visor-type) * 5);
  --vital-gap:8px;
  --vital-word:calc(var(--visor-type) + 2px);
  --vital-bar:10px;
  container:visor / inline-size; font-size:var(--visor-type);
  display:grid; grid-template-columns:minmax(0,1fr);
  width:min(clamp(532px,47vw,760px),calc((100vw - 2 * var(--sf-safe-inset-x,0px)) * .52));
  color:var(--visor-copy,#f2f3ee); font-family:var(--visor-font); text-shadow:0 1px 2px #03080c;
}
@media (min-width:1600px) and (min-height:900px) {
  .orr-cluster--visor { --visor-dial-scale:.553; --socket:36px; --vital-art:102px; }
}
/* The next-decision line and a power's caption stand above the plate and never move it: the camera
   frames the fight around the plate's own rectangle. */
.orr-cluster__next, .orr-visor__caption { position:absolute; left:0; bottom:calc(100% + 8px); z-index:2; }
/* One riveted smoked-glass plate: dial, ship and vitals on top, the power rail seated under them. */
.orr-visor__readouts {
  grid-row:2;
  position:relative; display:grid; grid-template-columns:var(--visor-dial-size) minmax(0,1fr);
  align-items:center; column-gap:var(--gap); min-height:calc(var(--visor-dial-size) * .9);
  background:
    repeating-linear-gradient(90deg, rgb(146 217 235 / .42) 0 2px, transparent 2px 9px) 0 0 / 100% 3px no-repeat,
    radial-gradient(circle at 10px 11px, rgb(200 236 246 / .72) 0 1.4px, rgb(2 6 10 / .9) 2px 2.8px, transparent 3.2px),
    radial-gradient(circle at calc(100% - 10px) 11px, rgb(200 236 246 / .72) 0 1.4px, rgb(2 6 10 / .9) 2px 2.8px, transparent 3.2px),
    linear-gradient(180deg, rgb(13 30 41 / .94), var(--backing) 70%);
  box-shadow:inset 0 1px 0 rgb(134 214 236 / .55);
  clip-path:polygon(12px 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%, 0 12px);
}
.orr-cluster__keys { grid-row:3; }
.orr-visor__readouts .orr-ratchet {
  position:absolute; inset:0 auto auto 0; zoom:var(--visor-dial-scale);
  --orr-lab:calc(var(--visor-type) / var(--visor-dial-scale));
}
/* The Line Class numeral. The ratchet is zoomed down by --visor-dial-scale, so the figure is sized in
   on-screen pixels: it reads at the readout token, never louder than the hull and never under 14 px. */
.orr-visor__readouts .orr-ratchet__numeral { font-size:calc(var(--dp-fs-read) / var(--visor-dial-scale, 1)); }
.orr-visor__readouts .orr-ratchet .orr-label {
  font-family:var(--visor-font); font-weight:500; font-style:normal; line-height:1.1; letter-spacing:.08em; color:#dfe9ea;
}
/* The hub names the line class. While the drive burns, and in narrow or short windows, one word
   leaves so the numeral keeps its room. */
.orr-visor__readouts .orr-ratchet.is-burning .orr-ratchet__word { display:none; }
@media (max-width:1200px), (max-height:${HUD_COMPACT_MAX_HEIGHT}px) {
  .orr-visor__readouts .orr-ratchet__tag:not(.is-burning) { display:none; }
}
.orr-cluster--visor .orr-cluster__payload {
  position:absolute; bottom:0; left:0; width:var(--visor-dial-size); text-align:center;
  color:var(--visor-ice,#a9edf4); font:700 var(--visor-type)/1.1 var(--dp-face-label,system-ui);
  text-transform:uppercase; letter-spacing:.05em;
}
.orr-cluster__weight:not(:empty) { background:var(--backing); padding-inline:5px; }
/* The cable gauge. The bed narrows toward the limit, the notch rides the load's leading edge and the
   fixed bar at the right end is the true limit: the notch closing on it reads without colour. */
.orr-cluster__strain { position:relative; display:block; margin:3px auto 0; width:78%; height:9px;
  transform:skewX(-30deg); overflow:hidden; }
.orr-cluster__strain > i { position:absolute; inset:0; display:block; }
.orr-cluster__strain-bed { background:#142838; outline:1px solid #03080c; outline-offset:-1px; }
.orr-cluster__strain-peak { background:repeating-linear-gradient(90deg, rgb(169 237 244 / .55) 0 2px, transparent 2px 4px); transform:translateX(-100%); }
.orr-cluster__pulse { background:currentColor; transform-origin:0 50%; transform:scaleX(0); }
.orr-cluster__strain-notch { transform:translateX(-100%); }
.orr-cluster__strain-notch::after { content:""; position:absolute; top:0; bottom:0; right:-1px; width:3px; background:#f4fbff; box-shadow:0 0 0 1px #03080c; }
.orr-cluster__strain > .orr-cluster__strain-limit { left:auto; width:2px; background:#5d7f8c; }
.orr-cluster--visor .orr-cluster__payload.is-strained { color:var(--dp-danger-hot,#ff947e); }
.orr-cluster--visor .orr-cluster__payload.is-strained .orr-cluster__strain-limit { width:4px; background:#fff1e8; }
.orr-cluster--visor.is-strained .orr-cluster__key[data-power="line"] { --orr-power-col:#ff7356; }

.orr-visor__integrity.sf-schematic.sf-integrity, #hud .orr-visor__integrity.sf-schematic.sf-integrity {
  --si-blue:#92d9eb; --si-paper:#ecf3f3; --visor-lamina-edge:#93b9c6; --visor-lamina-core:#eff7f6;
  /* The old HUD's .sf-schematic rule centres and shrink-wraps its children: undone here, so the
     vitals take every pixel the ship leaves. */
  display:grid; grid-column:2; grid-row:auto; grid-template-columns:var(--vital-art) minmax(0,1fr);
  align-self:center; justify-self:stretch; align-items:center; justify-items:stretch; column-gap:var(--gap);
  width:100%; min-width:0; max-width:none; height:auto; aspect-ratio:auto;
  font-family:var(--visor-font);
}
.orr-visor__integrity.sf-integrity .sf-integrity__art, #hud .orr-visor__integrity.sf-integrity .sf-integrity__art {
  position:relative; inset:auto; height:calc(var(--visor-dial-size) * .84); min-height:0; width:100%; margin:0;
  background:radial-gradient(closest-side, rgb(120 196 224 / .13), transparent);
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
  display:grid; gap:4px; width:100%; min-width:0; box-sizing:border-box; padding:4px 12px 5px 0;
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
  font:700 var(--visor-type)/1 var(--visor-font); letter-spacing:.1em; text-transform:uppercase; color:#d6e7ec;
}
.orr-cluster--visor .orr-visor__integrity.sf-integrity[data-hull="critical"] .sf-integrity__hull-readout .sf-integrity__label {
  font-size:var(--visor-type); letter-spacing:.1em; white-space:nowrap;
}
.orr-visor__integrity.sf-integrity .sf-integrity__hull-value, .orr-visor__integrity.sf-integrity .sf-integrity__shield-value {
  position:absolute; top:0; right:4px; font-size:var(--visor-type); line-height:1;
}
.orr-visor__reading[data-meter="heat"] { --visor-fill:#f1b059; }
.orr-visor__reading[data-meter="shield"] { --visor-fill:#92d9eb; }
.orr-visor__reading[data-meter="hull"] { --visor-fill:var(--hud-paper, #ecf3f3); }
.orr-visor__reading[data-meter="hull"].has-critical { --visor-fill:var(--k-red, #ff5038); }
.orr-visor__reading.has-critical, .orr-visor__reading.is-hot { --visor-fill:var(--dp-danger, #ff7159); }
.orr-visor__line { line-height:1; }
.orr-visor__line .orr-label { font:700 var(--visor-type)/1 var(--visor-font); font-variation-settings:normal; letter-spacing:.02em; color:var(--visor-copy, #ecf3f3); }
/* The row is stencilled HEAT. The label speaks up above the bar only to name a hot gun or a lock. */
.orr-cluster--visor .orr-visor__line .orr-label:not(.is-naming-gun) {
  position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap;
}
.orr-cluster--visor .orr-visor__line .orr-label.is-naming-gun {
  position:absolute; top:0; left:calc(var(--vital-label) + var(--vital-gap)); white-space:nowrap; line-height:1;
}
.orr-visor__line b { position:absolute; top:0; right:4px; white-space:nowrap; font:650 var(--visor-type)/1 var(--visor-font); font-variation-settings:normal; font-variant-numeric:tabular-nums lining-nums; }
.orr-visor__reading.is-hot :is(.orr-visor__tag, .orr-visor__line b), .orr-visor__reading.is-hot .orr-visor__line .orr-label,
.orr-visor__reading.has-critical .sf-integrity__label,
.orr-visor__integrity[data-shield="offline"] .sf-integrity__shield-value { color:var(--dp-danger-hot,#ff947e); }
.orr-visor__meter { position:relative; height:var(--vital-bar); margin:0 5px 0 4px; overflow:hidden; transform:skewX(-36deg);
  background:#22323e; box-shadow:0 0 0 1px rgb(146 217 235 / .4), 0 0 9px rgb(92 200 240 / .22); }
/* The overheat mark. */
.orr-visor__reading[data-meter="heat"] .orr-visor__meter::before {
  content:""; position:absolute; z-index:2; top:0; bottom:0; left:${HEAT_AMBER_BAND * 100}%; width:3px;
  background:#ffcf75; box-shadow:0 0 0 1px #291d18;
}
.orr-visor__reading.is-hot[data-meter="heat"] .orr-visor__meter::before { background:#fff6de; }
.orr-visor__meter-fill, .orr-visor__meter-ghost, .orr-visor__meter-trail { position:absolute; inset:0; transform:translateX(-100%); }
/* The amount commits on the frame it changes; only the trail behind it moves. */
.orr-visor__meter-fill { box-sizing:border-box; border-right:2px solid var(--dp-fin-lead, rgb(255 255 255 / .85));
  background:var(--dp-fin-lit, linear-gradient(180deg, rgb(255 255 255 / .3), rgb(255 255 255 / 0) 55%, rgb(0 0 0 / .16))), var(--visor-fill); }
/* A loss leaves a short hatched trail between the new amount and the old one, then the trail closes. */
.orr-visor__meter-trail { background:repeating-linear-gradient(90deg, rgb(255 236 214 / .78) 0 2px, rgb(255 236 214 / .28) 2px 4px); }
.orr-visor__reading.has-critical .orr-visor__meter-trail { background:repeating-linear-gradient(90deg, rgb(255 148 126 / .9) 0 2px, rgb(255 148 126 / .3) 2px 4px); }
.orr-visor__meter-ghost { background:#f4fbff; opacity:0; }
.orr-visor__meter-glint { position:absolute; inset:0 0 0 auto; width:22px; opacity:0;
  background:linear-gradient(90deg, rgb(255 255 255 / 0), rgb(255 255 255 / .95)); }
/* The shield shed: the struck side of the envelope throws its light off first, the far side after. */
.orr-visor__shed { fill:none; stroke:#e9fbff; stroke-width:4.4; stroke-linecap:round; opacity:0; pointer-events:none; }
.orr-visor__shed.is-far { stroke-width:2.2; }
/* Escapement teeth: twenty notches cut across every bar. */
.orr-visor__meter::after { content:""; position:absolute; z-index:1; inset:0; pointer-events:none;
  background:repeating-linear-gradient(90deg, transparent 0 calc(5% - 1.5px), rgb(3 8 12 / .8) calc(5% - 1.5px) 5%);
  box-shadow:inset 0 1px 1px rgb(0 0 0 / .3); }

/* One row of fixed-pitch sockets. A detonation or a reload never moves the next key. */
.orr-cluster__keys { display:flex; align-items:stretch; gap:2px; padding:3px 4px 5px;
  background:linear-gradient(90deg,#0c1a24,var(--backing)); border-top:1px solid rgb(99 151 165 / .45); border-bottom:1px solid #6397a5; }
.orr-cluster__key, .orr-visor__more {
  position:relative; box-sizing:border-box; min-width:0; flex:1 1 0; cursor:pointer;
  font:600 var(--visor-type)/1.15 var(--visor-font); color:var(--visor-copy,#edf7ff);
}
.orr-cluster__key[data-power="bomb"] { flex-grow:1.25; }
.orr-cluster__key[data-power="line"] { border-left:1px solid #446273; }
.orr-cluster__key :is(.orr-cluster__icon,.orr-cluster__cdwipe,.orr-cluster__cdnum,.orr-cluster__shine,.orr-cluster__ring,.orr-cluster__seat) {
  position:absolute; top:2px; left:50%; margin-left:calc(var(--socket) / -2);
  width:var(--socket); height:var(--socket); pointer-events:none;
}
.orr-cluster__ring { box-sizing:border-box; border-radius:50%; }
.orr-cluster__key[aria-pressed="true"] .orr-cluster__ring { outline:1px solid var(--orr-power-col,#ffd98c); }
.orr-cluster__key.is-current {
  color:#fff; background:linear-gradient(0deg,#563915,transparent); box-shadow:0 3px 0 #ffd16c;
}
.orr-cluster__key.is-current::before {
  content:""; position:absolute; left:calc(50% - 5px); bottom:-3px;
  border:5px solid transparent; border-bottom-color:#ffd16c;
}
.orr-cluster__key.is-current .orr-cluster__ring { outline:2px solid #ffd16c; }
.orr-cluster__key.is-current[aria-pressed="true"] .orr-cluster__ring { background:#9a550b; }
.orr-cluster__key.is-held .orr-cluster__ring { outline:3px double white; }
.orr-cluster__key.is-live:not(.is-current) .orr-cluster__ring { border-bottom:2px solid var(--visor-ice,#a9edf4); }
.orr-cluster__key:is(.is-empty,.is-locked) .orr-cluster__icon { color:#8b9da5; }
.orr-cluster__key:is(.is-empty,.is-locked) .orr-cluster__ring::after {
  content:""; position:absolute; inset:50% 0 auto; height:2px; background:#ff9574; transform:rotate(-45deg);
}
/* Unavailable, or a press the target refused: the socket's rim opens a notch at twelve. Shape, not hue. */
.orr-cluster__key:is(.is-empty,.is-locked,.is-refused) .orr-cluster__ring {
  border:2px solid #8b9da5;
  -webkit-mask:conic-gradient(from -24deg, transparent 0 48deg, #000 48deg); mask:conic-gradient(from -24deg, transparent 0 48deg, #000 48deg);
}
.orr-cluster__key.is-refused .orr-cluster__ring { border-color:#ffb08f; }
.orr-cluster__key.is-refused .orr-cluster__icon { color:#9fb0b8; }
.orr-cluster__key.is-cooldown .orr-cluster__icon { color:#658193; }
.orr-cluster__shine { border-radius:50%; overflow:hidden; }
.orr-cluster--visor .orr-cluster__shine::before { content:""; position:absolute; inset:-4px; opacity:0; transform:translateX(-110%);
  background:linear-gradient(105deg, rgb(255 255 255 / 0) 30%, rgb(255 255 255 / .55) 50%, rgb(255 255 255 / 0) 70%); }
/* A real key or button press shows on the glass: the cap goes down a pixel and the socket presses
   in, for as long as the key is held. Driven by the input event itself, never a timer. */
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__ring,
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__icon { transform:scale(.94); transition-duration:var(--dp-d-press, 80ms); }
.orr-cluster--visor .orr-cluster__key .orr-cluster__icon { transition:transform 160ms var(--dp-ease-spring, ease-out); }
.orr-cluster__key.is-detonate .orr-cluster__keyword { color:#ffd99c; font-weight:700; }
.orr-cluster__key.is-detonate :is(.arsenal-fuse-lamp,.arsenal-fuse-rays) { fill:#ff8f3d; stroke:#ff8f3d; }
/* Cooldown wipe + whole-second numeral right inside the tile. */
/* Cooldown is a clockwise sweep inside the socket: the shaded part is the time still to wait, and it
   closes up clockwise from twelve. Two half-discs, each turned by transform alone from the one
   --cd-rem value the cluster already writes. */
.orr-cluster--visor .orr-cluster__cdwipe {
  display:none;
  border-radius:50%; overflow:hidden; pointer-events:none;
  box-shadow:inset 0 0 0 1px rgb(169 237 244 / .5);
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
/* Escapement teeth: eight cuts across the sweep, so the wait is counted in teeth, not a smooth fill. */
.orr-cluster--visor .orr-cluster__cdwipe::after { content:""; position:absolute; inset:0; border-radius:50%; pointer-events:none;
  background:repeating-conic-gradient(from -2deg, rgb(190 244 250 / .85) 0 4deg, transparent 4deg 45deg);
  -webkit-mask:radial-gradient(closest-side, transparent 64%, #000 66%); mask:radial-gradient(closest-side, transparent 64%, #000 66%); }
/* The last tooth, seated once at twelve when the power comes back (animated from script, then gone). */
.orr-cluster--visor .orr-cluster__seat { opacity:0; transform-origin:50% 50%; }
.orr-cluster--visor .orr-cluster__seat::before { content:""; position:absolute; left:calc(50% - 4px); top:-3px;
  border:4px solid transparent; border-top:7px solid var(--orr-power-col, #ffd98c); border-bottom:0; }
.orr-cluster--visor .orr-cluster__cdnum {
  display:none;
  place-items:center; pointer-events:none;
  font:750 16px/1 var(--dp-face-numeral, var(--visor-font)); font-variant-numeric:tabular-nums;
  color:#f4f8fa; text-shadow:0 0 3px #04090e, 0 1px 4px #04090e;
}
.orr-cluster--visor .orr-cluster__key.is-cooldown .orr-cluster__cdnum:not(:empty) { display:grid; }
.orr-cluster--visor .orr-cluster__keytag {
  display:flex; align-items:center; justify-content:center; gap:3px; padding:calc(var(--socket) + 6px) 0 2px;
  font:inherit; text-transform:none; letter-spacing:0;
}
.orr-cluster__keyword { white-space:nowrap; }
.orr-cluster__key[data-power="telekinesis"] .orr-cluster__keyword { display:none; }
.orr-cluster__key .orr-cluster__keytag b, .orr-visor__more b {
  order:-1; min-width:18px; padding:0 3px; border:1px solid #8198a1; border-radius:3px;
  color:#f2f8fa; font:700 var(--visor-type)/1.2 var(--visor-font); text-align:center;
  background:#172530; box-shadow:inset 0 1px 0 #40505a;
}
.orr-cluster__key.is-current .orr-cluster__keytag b { color:#140f08; background:#ffda85; border-color:#fff0bb; box-shadow:none; }
.orr-cluster__keytag b:empty { display:none; }
.orr-cluster__key.is-pressed .orr-cluster__keytag b, .orr-visor__more.is-pressed b { transform:translateY(1px); }
/* The count rides the shoulder of its own socket, clear of the next key's cap. */
.orr-cluster__count:not(:empty) { top:0; left:calc(50% + var(--socket) / 2 - 9px); padding:1px 2px; background:#071018; color:#fff;
  font:700 var(--visor-type)/1.2 var(--visor-font); }
.orr-cluster__count.is-plow-count { color:#ffda85; }
.orr-visor__more {
  flex:0 0 auto; padding:0 var(--gap) 2px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end;
  gap:var(--gap); background:none; border:none; border-left:1px solid #446273; pointer-events:auto;
}
.orr-visor__more:is(:hover,:focus-visible), .orr-cluster__key:is(:hover,:focus-visible) { background-color:#253e4b; }
.orr-visor__more:focus-visible, .orr-cluster__key:focus-visible { outline:2px solid #acfbff; outline-offset:-1px; }
/* Seat a single key beside the glyph on the narrow rail. Long bindings get
   the whole line. Neither selection nor Detonate changes the socket pitch. */
@container visor (max-width:43em) {
  .orr-cluster__key:not(.has-short-key) .orr-cluster__keyword { display:none; }
  .orr-cluster__key.has-short-key .orr-cluster__keytag b {
    position:absolute; top:2px; left:0; min-width:1em; padding:0 1px;
  }
  .orr-cluster__keyword { font-stretch:80%; line-height:1.2; }
  .orr-cluster__keytag { min-height:1.2em; }
}
@container visor (max-width:32em) {
  .orr-cluster__key .orr-cluster__keyword { display:none; }
  .orr-cluster__key.has-short-key .orr-cluster__keytag b { position:static; }
}
.orr-visor__caption {
  display:flex; gap:var(--gap); align-items:baseline; width:fit-content; max-width:100%; box-sizing:border-box;
  padding:4px 10px; background:var(--backing); border-left:2px solid #a9edf4; font:500 var(--visor-type)/1.2 var(--visor-font);
}
.orr-visor__caption[hidden] { display:none !important; }
.orr-visor__caption-name { color:var(--visor-ice, #a9edf4); font-weight:700; flex:0 0 auto; }
.orr-visor__caption-text { color:#eef5f7; min-width:0; }
.orr-cluster__next:not([hidden]) + .orr-visor__caption { display:none; }
@media (max-height:${HUD_COMPACT_MAX_HEIGHT}px) {
  .orr-cluster--visor { --visor-dial-scale:.405; --socket:28px; --gap:3px; --vital-art:76px; --vital-bar:8px; }
  .orr-cluster--visor .orr-cluster__key .orr-cluster__keyword { display:none; }
  .orr-visor__integrity .sf-integrity__compact-readouts { gap:2px; padding-block:2px 3px; }
}
@media (max-height:${HUD_COMPACT_TIGHT_MAX_HEIGHT}px) {
  .orr-cluster--visor { --visor-dial-scale:.365; --socket:26px; --vital-art:66px; --vital-bar:6px; }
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
  root.append(instrument, condition);

  let heatShown = -1, glintPulse, ghostPulse, wasHot = false;
  const heatSeat = (p) => `translateX(${(p - 100).toFixed(1)}%)`;

  // Hull and shield trails: the integrity model already ages a trail behind each loss on the game
  // clock it is fed (and snaps it under reduced motion), so the bars only seat that value.
  const trailFor = (kind) => {
    const fill = condition.querySelector(`.sf-integrity__bar-fill--${kind}`);
    if (!fill || !fill.parentNode) return null;
    const trail = el('span', 'orr-visor__meter-trail');
    fill.parentNode.insertBefore(trail, fill);
    return { el: trail, shown: -1 };
  };
  const trails = { hull: trailFor('hull'), shield: trailFor('shield') };
  const seatTrail = (t, fraction, value) => {
    if (!t) return;
    const lead = Number.isFinite(fraction) && fraction > value ? fraction : value;
    const pct = Math.round(Math.max(0, Math.min(1, Number(lead) || 0)) * 1000) / 10;
    if (pct === t.shown) return;
    t.shown = pct;
    t.el.style.transform = heatSeat(pct);
  };

  // The shed: one copy of each side of the shield envelope, read once from the mounted art.
  const NS = 'http://www.w3.org/2000/svg';
  const art = condition.querySelector('.sf-integrity__art');
  const envelopes = condition.querySelectorAll('.sf-integrity__envelope');
  const shed = [];
  if (art && envelopes.length >= 2 && typeof document.createElementNS === 'function') {
    for (let i = 0; i < 2; i++) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('class', 'orr-visor__shed');
      path.setAttribute('d', envelopes[i].getAttribute('d') || '');
      path.setAttribute('aria-hidden', 'true');
      art.appendChild(path);
      shed.push(path);
    }
  }
  const shedRuns = [null, null];

  return {
    el: root,
    updateCondition(entity, dt, motionReduced, flashReduced) {
      const m = updateShipCondition(condition, entity, dt, motionReduced, flashReduced);
      if (!m) return;
      seatTrail(trails.hull, m.hullAvailable ? m.hullTrail : 0, m.hullAvailable ? m.hull : 0);
      seatTrail(trails.shield, m.shieldAvailable ? m.shieldTrail : 0, m.shieldAvailable ? m.shield : 0);
    },
    /**
     * A shield hit from a known side: the struck half of the envelope sheds its light outward first
     * and the far half answers a beat later, so the loss travels away from where it landed. Shape and
     * order carry the side; colour does not. Reduced motion shows nothing (the bar already moved);
     * reduced flash keeps the order but drops the bright peak.
     */
    strike(side, { motionReduced = false, flashReduced = false } = {}) {
      if (shed.length < 2 || motionReduced || reducedMotion()) return false;
      if (side !== 'left' && side !== 'right') return false;
      const near = side === 'left' ? 0 : 1;
      const far = 1 - near;
      const out = side === 'left' ? -1 : 1;
      const peak = flashReduced ? .42 : .95;
      for (const i of [near, far]) {
        const path = shed[i];
        if (typeof path.animate !== 'function') return false;
        shedRuns[i]?.cancel();
        path.classList.toggle('is-far', i === far);
        const dir = i === near ? out : -out;
        shedRuns[i] = path.animate([
          { opacity: i === near ? peak : 0, transform: 'translateX(0)' },
          { opacity: i === near ? peak * .7 : peak * .45, transform: `translateX(${dir * 1.5}px)`, offset: .35 },
          { opacity: 0, transform: `translateX(${dir * 5}px)` },
        ], { duration: i === near ? 300 : 260, delay: i === near ? 0 : 90, easing: 'cubic-bezier(.2, .7, .3, 1)' });
      }
      return true;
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
