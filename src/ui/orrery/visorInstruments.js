import { ensureStyle } from '../kit/style.js';
import { clearAttr, setAttr, setOpacity, setStyle } from '../kit/bind.js';
import { shipConditionMarkup, updateShipCondition } from '../views/hullIntegrity.js';
import { formatSpeed } from '../units.js';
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
  --speed-width:5.2em; /* four digits: the number fills from the outer edge and never reaches the bars */
  --vital-label:calc(var(--visor-type) * 4.6);
  --vital-gap:8px;
  --vital-word:calc(var(--visor-type) - 4px);
  --vital-bar:6px;
  container:visor / inline-size; font-size:var(--visor-type);
  display:grid; grid-template-columns:minmax(0,1fr);
  width:min(clamp(350px,26vw,462px),calc((100vw - 2 * var(--sf-safe-inset-x,0px)) * .52));
  color:var(--visor-copy,#f2f3ee); font-family:var(--visor-font); text-shadow:var(--flight-edge,0 1px 2px #03080c);
}
@media (min-width:1600px) and (min-height:900px) {
  .orr-cluster--visor { --visor-type:var(--flight-legend,16px); --socket:31px; }
}
/* The next-decision line and a power's caption stand above the plate and never move it: the camera
   frames the fight around the plate's own rectangle. */
.orr-cluster__next, .orr-visor__caption { position:absolute; left:0; bottom:calc(100% + 8px); z-index:2; }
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
}
.orr-cluster--visor .orr-cluster__payload {
  position:absolute; bottom:0; left:0; width:var(--visor-dial-size); text-align:center;
  color:var(--visor-ice,#a9edf4); font:700 var(--visor-type)/1.1 var(--dp-face-label,system-ui);
  text-transform:uppercase; letter-spacing:.05em;
}
.orr-cluster__weight:not(:empty) { background:var(--backing); padding-inline:5px; }
.orr-cluster__strain { position:relative; display:block; margin:3px auto 0; width:78%; height:5px;
  background:repeating-linear-gradient(90deg,#142838 0 calc(25% - 1px),#627f88 calc(25% - 1px) 25%);
  outline:1px solid #03080c; transform:skewX(-30deg); }
/* The cable thins as it nears its rating, and its notch closes on the fixed stop at the end of the
   track. Width, place and the gap to the stop carry the danger without the colour. */
.orr-cluster__pulse { display:block; height:100%; background:currentColor; transform-origin:0 50%; scale:1 var(--cable,1); }
.orr-cluster__strain::after { content:""; position:absolute; top:-3px; bottom:-3px; right:-2px; width:2px;
  background:#f2f3ee; box-shadow:0 0 0 1px #03080c; }
.orr-cluster__notch { position:absolute; inset:-3px 0; }
.orr-cluster__notch[hidden] { display:none; }
.orr-cluster__notch::before { content:""; position:absolute; top:0; bottom:0; left:-1px; width:2px;
  background:#f2f3ee; box-shadow:0 0 0 1px #03080c; }
.orr-cluster__payload.is-near-limit .orr-cluster__notch::before { left:-4px; width:4px; }
.orr-cluster--visor .orr-cluster__payload.is-strained { color:#ffcf75; }
@media (forced-colors:none) {
.orr-cluster--visor .orr-cluster__payload.is-near-limit .orr-cluster__strain {
  background:repeating-linear-gradient(90deg,#331d09 0 4px,#91580e 4px 7px);
  box-shadow:0 0 0 2px #ffbd38;
}
}
.orr-cluster--visor.is-strained .orr-cluster__key[data-power="line"] { --orr-power-col:#ffbd38; }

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
.orr-visor__altimeter {
  position:absolute; width:9px; left:calc(var(--visor-dial-size) - 5px);
  height:calc(var(--visor-dial-size) * .57); top:calc(var(--visor-dial-size) * .18);
  pointer-events:none; box-sizing:border-box; border-block:1px solid #71949a;
  color:#abfcff; background:
    linear-gradient(transparent calc(50% - 1px), #c6e4e7 0 calc(50% + 1px), transparent 0),
    repeating-linear-gradient(#69979c 0 1px, transparent 1px 12.5%) left / 3px 100% no-repeat,
    linear-gradient(90deg,transparent 3px,#60868c 3px 4px, transparent 4px), #081115bd;
}
.orr-visor__altimeter[hidden] { display:none; }
.orr-visor__altimeter[data-limit] { color:#ffbd50; border-color:currentColor; }
.orr-visor__alt-pointer { position:absolute; inset:0; }
.orr-visor__alt-pointer::after {
  content:""; position:absolute; left:-2px; top:calc(50% - 4px); width:13px; height:8px;
  background:currentColor; clip-path:polygon(0 37%,46% 37%,100% 0,100% 100%,46% 65%,0 65%);
}
.orr-visor__velocity {
  grid-area:1 / 2; align-self:center; text-align:right; white-space:normal; width:min-content; justify-self:end;
  font:500 var(--visor-type)/1.15 var(--visor-font); font-variant-numeric:tabular-nums;
  color:var(--flight-dim); transition:color 140ms ease-out;
  text-shadow:0 0 2px #03080c,0 0 7px #03080c,0 1px 12px #03080c; /* legible over a lit station */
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
.orr-visor__reading > :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout) { grid-column:1; grid-row:1; }
.orr-visor__reading > .orr-visor__meter { grid-column:2; grid-row:1; }
/* The name is taller than its bar; it straddles the bar and never opens up the row. */
.orr-visor__integrity.sf-integrity :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout) {
  display:flex; align-items:center; height:var(--vital-bar);
}
/* Stencil names, inline left of their bars. */
.orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label) {
  font:600 var(--visor-type)/1 var(--visor-font); letter-spacing:.09em; text-transform:uppercase; color:var(--flight-paper); text-shadow:var(--flight-edge);
}
.orr-cluster--visor .orr-visor__integrity.sf-integrity[data-hull="critical"] .sf-integrity__hull-readout .sf-integrity__label {
  font-size:var(--visor-type); letter-spacing:.1em; white-space:nowrap;
}
.orr-visor__integrity.sf-integrity .sf-integrity__hull-value, .orr-visor__integrity.sf-integrity .sf-integrity__shield-value {
  position:absolute; top:-5px; right:4px; font-size:var(--visor-type); line-height:1;
}
.orr-visor__reading[data-meter="shield"] { --visor-fill:var(--visor-ice); }
.orr-visor__reading[data-meter="hull"] { --visor-fill:var(--flight-paper); }
.orr-visor__reading[data-meter="hull"].has-critical { --visor-fill:var(--k-red, #ff5038); }
.orr-visor__reading.has-critical { --visor-fill:var(--dp-danger, #ff7159); }
.orr-visor__reading.has-critical .sf-integrity__label,
.orr-visor__integrity[data-shield="offline"] .sf-integrity__shield-value { color:var(--dp-danger-hot,#ff947e); }
.orr-visor__meter { position:relative; height:var(--vital-bar); margin:0 5px 0 4px; overflow:hidden;
  transform:skewX(-22deg); background:#293b43; box-shadow:0 0 0 2px #03080c; }
.orr-visor__meter-fill, .orr-visor__meter-ghost, .orr-visor__meter-seam { position:absolute; inset:0; }
.orr-visor__meter-fill { box-sizing:border-box; border-right:2px solid var(--dp-fin-lead, rgb(255 255 255 / .85));
  background:linear-gradient(90deg, rgb(3 13 18 / .21),transparent 75%),var(--visor-fill); transform:translateX(-100%); }
/* The fill is the real amount on this frame, so it never eases, calm flight included. Only the two
   secondary tracks move: the loss band leaves after the fill, the seam closes over what came back. */
.orr-cluster--visor .orr-visor__meter-fill { transition-property:opacity !important; }
.orr-visor__meter-ghost, .orr-visor__meter-seam { transform-origin:0 50%; opacity:0; }
.orr-visor__meter-ghost { background:#f4fbff; }
.orr-visor__meter-seam { bottom:50%; background:#061018; }
/* A known hit side: the struck wall of the shield is cut thick, the far wall stays a hairline. */
.orr-visor__integrity[data-struck="port"] .sf-integrity__envelope-echo,
.orr-visor__integrity[data-struck="starboard"] .sf-integrity__envelope-echo + .sf-integrity__envelope-echo { stroke-width:7; }
.orr-visor__integrity[data-struck="starboard"] .sf-integrity__envelope-echo,
.orr-visor__integrity[data-struck="port"] .sf-integrity__envelope-echo + .sf-integrity__envelope-echo { stroke-width:1.4; }
/* Keep the tracks quiet. Only armour has breaks. */
.orr-visor__reading[data-meter="hull"] .orr-visor__meter::after {
  content:""; position:absolute; inset:0; pointer-events:none;
  background:repeating-linear-gradient(90deg,transparent 0 calc(25% - 2px),#09121b calc(25% - 2px) 25%);
}
/* Keep the same vitals in both cameras. From the stern, read the scale
   square on. A strike cuts two teeth out of the side that took the hit. */
.orr-hud-cluster[data-optic="pilot"] :is(.orr-visor__meter,.orr-cluster__strain) { transform:none; }
@media (forced-colors:none) {
.orr-hud-cluster[data-optic="pilot"] .orr-visor__meter-fill {
  background:linear-gradient(180deg,#ffffff42 0 18%,transparent 18% 77%,#08233452 77%),var(--visor-fill);
}
.orr-hud-cluster[data-optic="pilot"] .orr-visor__integrity[data-struck] .orr-visor__reading[data-meter="shield"] .orr-visor__meter::after {
  content:""; position:absolute; top:0; bottom:0; left:0; width:14px;
  background:#051016;
  clip-path:polygon(0 0,25% 0,50% 50%,25% 100%,0 100%,25% 50%,0 0,50% 0,75% 0,100% 50%,75% 100%,50% 100%,75% 50%,50% 0);
}
.orr-hud-cluster[data-optic="pilot"] .orr-visor__integrity[data-struck="starboard"] .orr-visor__reading[data-meter="shield"] .orr-visor__meter::after {
  left:auto; right:0; transform:scaleX(-1);
}
.orr-hud-cluster[data-optic="companion"] .orr-visor__reading[data-meter="shield"]:not(.has-critical) {
  --visor-fill:#81e5ff;
}
.orr-hud-cluster[data-optic="companion"] .orr-visor__reading[data-meter="shield"] .orr-visor__meter-fill {
  background:linear-gradient(90deg,#05305761,transparent 38%,#d7faff4f 92%,#eefeff),var(--visor-fill);
}
}
.orr-cluster__keys { display:flex; align-items:stretch; gap:1px; padding-top:6px; width:fit-content; max-width:100%; }
.orr-cluster__key, .orr-visor__more {
  position:relative; box-sizing:border-box; min-width:0; width:clamp(44px,3.4vw,58px); flex:0 1 auto; cursor:pointer;
  transition:background-color 130ms ease-out; border-radius:0; border:0;
  background:none; box-shadow:none; text-shadow:var(--flight-edge,0 1px 3px #000);
  font:600 var(--visor-type)/1.15 var(--visor-font); color:var(--visor-copy,#edf7ff);
}
.orr-cluster__key[data-power="bomb"] { width:clamp(52px,4vw,68px); }

.orr-cluster__key :is(.orr-cluster__icon,.orr-cluster__cdwipe,.orr-cluster__cdnum,.orr-cluster__shine,.orr-cluster__ring) {
  position:absolute; top:6px; left:50%; margin-left:calc(var(--socket) / -2);
  width:var(--socket); height:var(--socket); pointer-events:none;
}
.orr-cluster__ring { box-sizing:border-box; border-radius:50%; background:#071018; }
/* A bearing under each tool carries readiness. The engaged tool has
   a single gold pointer. Nothing encloses a glyph until it is cooling. */
.orr-cluster__key::before, .orr-visor__more::before {
  content:""; position:absolute; top:calc(var(--socket) + 12px); height:1px; left:0; right:0;
  background:rgb(205 226 228 / .5); box-shadow:0 0 0 1px rgb(2 7 12 / .7); transform-origin:center;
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
/* A power that cannot answer breaks its bearing open: a notch, not only a hue. The same break shows
   for a moment on a refused press (immune, empty, busy) while the caption above gives the reason. */
.orr-cluster__key:is(.is-empty,.is-locked,.is-refused)::before { height:2px; transform:none;
  background:linear-gradient(90deg,#8b9da5 0 32%,transparent 32% 68%,#8b9da5 68%); }
.orr-cluster__key.is-refused::before { height:4px; background:linear-gradient(90deg,#ff9574 0 32%,transparent 32% 68%,#ff9574 68%); }
/* fh2-refvid-07 §A7: full colour at ready; on cooldown the colour returns progressively as
   --cd-rem (remaining fraction) falls — dim when just spent, full again at ready. */
.orr-cluster__key.is-cooldown .orr-cluster__icon { color:color-mix(in srgb, var(--visor-ice, #a9edf4) calc((1 - var(--cd-rem, 1)) * 100%), #658193); }
.orr-cluster__shine { border-radius:50%; overflow:hidden; }
.orr-cluster--visor .orr-cluster__shine::before { content:""; position:absolute; inset:-4px; opacity:0; transform:translateX(-110%);
  background:linear-gradient(105deg, rgb(255 255 255 / 0) 30%, rgb(255 255 255 / .55) 50%, rgb(255 255 255 / 0) 70%); }
/* The twelfth tooth. It rests unseen and drops into its seat once when a real cooldown completes. */
.orr-cluster--visor .orr-cluster__shine::after { content:""; position:absolute; top:0; left:50%; width:5px; height:5px;
  margin-left:-2.5px; opacity:0; transform:rotate(-17deg); transform-origin:50% calc(var(--socket) / 2); background:var(--visor-ice); }
/* A real key or button press shows on the glass: the cap goes down a pixel and the socket presses
   in, for as long as the key is held. Driven by the input event itself, never a timer. */
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__ring,
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__icon { transform:translateY(1px) scale(.92); transition-duration:var(--dp-d-press, 80ms); }
.orr-cluster--visor .orr-cluster__key .orr-cluster__icon { transition:transform 160ms var(--dp-ease-spring, ease-out); }
.orr-cluster--visor .orr-cluster__key:not(.is-pressed):is(:hover,:focus-visible) .orr-cluster__icon { transform:translateY(-2px); }
.orr-cluster__key.is-detonate .orr-cluster__keyword { color:#ffd99c; font-weight:700; }
.orr-cluster__key.is-detonate :is(.arsenal-fuse-lamp,.arsenal-fuse-rays) { fill:#ff8f3d; stroke:#ff8f3d; }
/* Cooldown wipe + whole-second numeral right inside the tile. */
/* Cooldown is an escapement: twelve teeth seat clockwise from twelve, and the shaded ones are the
   time still to wait. Two half-discs, each turned by transform alone from --cd-tooth, the share of
   teeth the real cooldown has seated. */
.orr-cluster--visor .orr-cluster__cdwipe {
  display:none;
  border-radius:50%; overflow:hidden; pointer-events:none;
  background:var(--visor-ice);
  mask-image:radial-gradient(closest-side,transparent calc(100% - 4.2px),black calc(100% - 3.4px),black calc(100% - .8px),transparent),
    repeating-conic-gradient(from 3deg,black 0 22deg,transparent 22deg 30deg);
  mask-composite:intersect;
}
.orr-cluster--visor .orr-cluster__cdwipe > i { position:absolute; top:0; bottom:0; width:50%; overflow:hidden; }
.orr-cluster--visor .orr-cluster__cdwipe > i::before { content:""; position:absolute; inset:0; background:rgb(4 10 16 / .74); }
.orr-cluster--visor .orr-cluster__cdwipe > i:first-child { left:50%; }
.orr-cluster--visor .orr-cluster__cdwipe > i:first-child::before { transform-origin:0 50%;
  transform:rotate(clamp(0deg, calc(var(--cd-tooth, 1) * 360deg), 180deg)); }
.orr-cluster--visor .orr-cluster__cdwipe > i:last-child { left:0; }
.orr-cluster--visor .orr-cluster__cdwipe > i:last-child::before { transform-origin:100% 50%;
  transform:rotate(clamp(0deg, calc(var(--cd-tooth, 1) * 360deg - 180deg), 180deg)); }
.orr-cluster--visor .orr-cluster__key.is-cooldown .orr-cluster__cdwipe { display:block; }
/* Keep the power recognizable while its progress ring fills. Long bindings
   retain their full row and take the compact timer inside the ring. */
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key .orr-cluster__icon {
  transform:scale(.76);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key.show-wait:has(.orr-cluster__cdnum:not(:empty)) .orr-cluster__keytag b {
  transform:translateX(-.72em);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown.has-short-key .orr-cluster__cdnum {
  top:auto; bottom:0; left:50%; margin:0; width:auto; height:calc(var(--visor-type) * 1.24); color:var(--visor-ice);
}
.orr-cluster--visor .orr-cluster__key.is-cooldown:not(.has-short-key).show-wait:has(.orr-cluster__cdnum:not(:empty)) .orr-cluster__icon {
  opacity:.22;
}
.orr-cluster--visor .orr-cluster__cdnum {
  display:none;
  place-items:center; pointer-events:none;
  font:570 14px/1 var(--visor-font); font-variant-numeric:tabular-nums;
  color:#f4f8fa; text-shadow:0 0 3px #04090e, 0 1px 4px #04090e;
}
/* A denied tap leaves the countdown readable for 800 ms after the attempt. */
.orr-cluster--visor .orr-cluster__key.is-cooldown.show-wait .orr-cluster__cdnum:not(:empty) { display:grid; }
.orr-cluster--visor .orr-cluster__keytag {
  display:flex; align-items:center; justify-content:center; padding:calc(var(--socket) + 19px) 0 0;
  font:inherit; text-transform:none; letter-spacing:0;
}
.orr-cluster__key .orr-cluster__keyword { display:none; }
.orr-cluster__key .orr-cluster__keytag b, .orr-visor__more b {
  order:1; min-width:1.25em; padding:0 3px; border:0;
  color:var(--flight-paper); font:650 var(--visor-type)/1.24 var(--visor-font); text-align:center;
  background:#071018; border-radius:2px; transition:color 110ms ease, background-color 110ms ease;
}
.orr-cluster--visor .orr-cluster__key[data-power="line"] .orr-cluster__keytag b {
  background:var(--flight-gold,#ffcf75); color:#071018; text-shadow:none; font-weight:800;
}
.orr-cluster--visor .orr-cluster__key[data-power="line"] .orr-cluster__ring {
  box-shadow:0 0 0 2px var(--flight-gold,#ffcf75);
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
.orr-visor__more svg { width:100%; height:100%; filter:drop-shadow(0 0 1px #02070c) drop-shadow(0 0 2px #02070c); transition:transform 210ms ease-out; }
.orr-visor__more:is(:hover,:focus-visible,.is-pressed) svg { transform:rotate(36deg); color:var(--flight-gold); }
.orr-cluster--visor .orr-cluster__icon .arsenal-core { color:var(--visor-ice); }
.orr-cluster--visor .orr-cluster__key.is-current .orr-cluster__icon { color:var(--flight-gold); }
.orr-cluster--visor .orr-cluster__key:is(.is-current,.is-firing,.is-held) .arsenal-core { color:#fff9de; }
.orr-cluster--visor .orr-cluster__key:is(.is-cooldown,.is-empty,.is-locked) .arsenal-core { color:inherit; }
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
  .orr-cluster--visor {
    width:min(318px,54vw); --visor-dial-scale:.27; --socket:24px; --gap:3px; --speed-width:64px;
    --vital-bar:6px; --vital-label:0px; --vital-gap:0px;
  }
  .orr-cluster--visor .orr-cluster__keys { padding-top:0; }
  .orr-cluster--visor .orr-ratchet:not(.is-burning) .orr-ratchet__read,
  .orr-cluster--visor .orr-visor__reading :is(.sf-integrity__label,.sf-integrity__shield-label) { display:none; }
  .orr-visor__integrity .sf-integrity__compact-readouts { gap:2px; padding-block:2px 3px; }
}
@media (max-height:${HUD_COMPACT_TIGHT_MAX_HEIGHT}px) {
  .orr-cluster--visor { --visor-dial-scale:.235; --socket:22px; }
  .orr-cluster--visor .orr-visor__readouts { max-width:254px; }
}
@media (prefers-contrast: more) {
  .orr-cluster--visor { --backing:#03080c; --visor-copy:white; }
  .orr-visor__readouts, .orr-cluster__keys { background:#03080c; }
}
html.sf-reduce-motion .orr-cluster--visor *, html.sf-reduce-motion .orr-cluster--visor *::before,
html.sf-reduce-motion .orr-cluster--visor *::after { transition:none !important; animation:none !important; }
@media (forced-colors:active) {
  .orr-visor__more, .orr-visor__caption, .orr-visor__readouts, .orr-cluster__keys { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
  .orr-visor__readouts { clip-path:none; box-shadow:none; }
  .orr-cluster__key.is-current .orr-cluster__ring { outline-color:Highlight; }
  .orr-visor__meter, .orr-cluster__strain { background:Canvas; border:1px solid CanvasText; }
  .orr-visor__meter::after { display:none; }
  .orr-visor__meter-fill, .orr-cluster__pulse { background:Highlight; forced-color-adjust:none; }
  .orr-visor__meter-ghost, .orr-cluster__strain::after, .orr-cluster__notch::before { background:CanvasText; forced-color-adjust:none; }
  .orr-visor__meter-seam { background:Canvas; forced-color-adjust:none; }
  .orr-cluster__key:is(.is-empty,.is-locked,.is-refused)::before { forced-color-adjust:none;
    background:linear-gradient(90deg,CanvasText 0 32%,transparent 32% 68%,CanvasText 68%); }
}
`;

function el(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

const REPAIR_CLOSE_S = 0.72; // hullIntegrity's own repair/recharge window
const REPAIR_SPAN = 0.12;
const SIDE_NAME = { '-1': 'port', 1: 'starboard' };

// The two secondary tracks of one meter. The fill beneath them belongs to hullIntegrity.
function createMeterTrack(fill) {
  const meter = fill?.parentNode;
  if (!meter) return null;
  const seam = el('span', 'orr-visor__meter-seam');
  const ghost = el('span', 'orr-visor__meter-ghost');
  meter.append(seam, ghost);
  return { seam, ghost, from: 0 };
}

function paintBand(node, from, to, opacity) {
  const left = Math.round(from * 400) * 2.5; // the fill's own quarter-percent grid (hullIntegrity)
  const width = Math.round(to * 400) * 2.5 - left;
  if (!(width > 0)) { setOpacity(node, 0); return; }
  setStyle(node, 'transform', `translateX(${left / 10}%) scaleX(${width / 1000})`);
  setOpacity(node, opacity);
}

// `trail` is hullIntegrity's retained loss reading, `start` where that loss began, `closing` the
// time left on an actual restoration. A hit from port runs the band to starboard and the other way
// round; an unknown side simply lets it fall back to the new value.
function paintTrack(track, value, trail, start, closing, side, motion, flashReduced) {
  if (!track) return;
  const lost = trail - value;
  const from = side < 0 ? start - lost : value;
  paintBand(track.ghost, from, side < 0 ? start : trail, flashReduced ? .45 : .85);
  track.from = closing > 0 ? Math.max(track.from, value - REPAIR_SPAN) : value;
  const open = motion ? Math.max(0, value - track.from) * Math.min(1, closing / REPAIR_CLOSE_S) : 0;
  paintBand(track.seam, value - open, value, .8);
}

export function createVisorReadouts(instrument, shipId) {
  ensureStyle(document, STYLE_ID, VISOR_INSTRUMENTS_CSS);

  const root = el('div', 'orr-visor__readouts is-fight');
  const condition = el('div', 'orr-visor__integrity sf-schematic sf-integrity');
  condition.innerHTML = shipConditionMarkup(shipId, undefined, { compact: true });

  const velocity = el('span', 'orr-visor__velocity');
  condition.appendChild(velocity);
  const height = el('span', 'orr-visor__altimeter');
  const needle = el('span', 'orr-visor__alt-pointer');
  height.hidden = true;
  height.setAttribute('aria-hidden', 'true');
  height.appendChild(needle);
  root.append(instrument, condition, height);
  let lastHeight = null;
  const hullTrack = createMeterTrack(condition.querySelector('.sf-integrity__bar-fill--hull'));
  const shieldTrack = createMeterTrack(condition.querySelector('.sf-integrity__bar-fill--shield'));
  let lastSpeed;
  let lastStruck = '';

  return {
    el: root,
    // `struck` is the side the last shield hit landed on: -1 port, 1 starboard, 0 not known.
    updateCondition(entity, dt, motionReduced, flashReduced, speed, struck = 0, altitude) {
      const stop = Number.isFinite(altitude) ? Math.max(-25, Math.min(25, Math.round(altitude * 25))) : null;
      if (stop !== lastHeight) {
        height.hidden = stop == null;
        if (stop != null) setStyle(needle, 'transform', `translateY(${-2 * stop}%)`);
        if (Math.abs(stop) >= 23) setAttr(height, 'data-limit', stop > 0 ? 'ceiling' : 'floor');
        else clearAttr(height, 'data-limit');
        lastHeight = stop;
      }
      // Share the drift sample. A steady reading needs neither a string nor a DOM write.
      const rounded = Number.isFinite(speed) ? Math.round(speed) : null;
      if (rounded !== lastSpeed) {
        velocity.textContent = rounded === null ? '' : formatSpeed(rounded);
        lastSpeed = rounded;
      }
      const m = updateShipCondition(condition, entity, dt, motionReduced, flashReduced);
      if (!m) return;
      paintTrack(hullTrack, m.hull, m.hullTrail, m.hStart, m.repair, 0, m.motion, flashReduced);
      paintTrack(shieldTrack, m.shield, m.shieldTrail, m.sStart, m.recharge, struck, m.motion, flashReduced);
      const side = m.shieldTrail > m.shield ? SIDE_NAME[struck] || '' : '';
      if (side === lastStruck) return;
      lastStruck = side;
      if (side) setAttr(condition, 'data-struck', side);
      else clearAttr(condition, 'data-struck');
    },
  };
}
