import { shipConditionMarkup, updateShipCondition } from '../views/hullIntegrity.js';
import { reducedMotion } from './motion.js';
import { HEAT_AMBER_BAND } from '../weaponHeat.js';
import { HUD_COMPACT_MAX_HEIGHT, HUD_COMPACT_TIGHT_MAX_HEIGHT } from '../hudSize.js';

const STYLE_ID = 'sf-visor-instruments';

export const VISOR_INSTRUMENTS_CSS = `
.orr-cluster.orr-cluster--visor {
  --orr-cluster-scale:1;
  --visor-dial-scale:.795;
  --visor-dial-size:calc(244px * var(--visor-dial-scale));
  --visor-type:clamp(14px, .97vw, 16px);
  --visor-value-type:clamp(14px, 1.2vw, 20px);
  --visor-readout-height:141px;
  container:visor / inline-size;
  width:min(47vw, calc((100vw - 2 * var(--sf-safe-inset-x, 0px)) * .52), 760px); height:auto; transform:none; isolation:isolate;
  color:var(--visor-copy, #f2f3ee); font-family:var(--visor-font);
  text-shadow:0 1px 2px rgb(3 8 12 / .72);
}
.orr-cluster--visor::before {
  content:""; position:absolute; inset:-30px -104px -20px -28px; z-index:-1;
  /* The seat: smoked glass under the instruments, not a box over the fight. It is densest where the
     type sits (the dial on the left, the vitals on the right, the key row along the foot) and its
     own edges dissolve, so the world reads straight through to the panel's middle. The smoke is the
     flight material (--visor-smoke); the instruments on it keep their wells, bezels and keycaps.
     No backdrop-filter. Contrast over bright Foundry/Helios scenes comes from the type's ink drop. */
  background:
    linear-gradient(180deg, rgb(var(--visor-smoke, 5 11 17) / .16) 0%, rgb(var(--visor-smoke, 5 11 17) / .3) 56%, rgb(var(--visor-smoke, 5 11 17) / .5) 100%),
    linear-gradient(90deg, rgb(var(--visor-smoke, 5 11 17) / .5) 0%, rgb(var(--visor-smoke, 5 11 17) / .32) 34%, rgb(var(--visor-smoke, 5 11 17) / .28) 50%, rgb(var(--visor-smoke, 5 11 17) / .4) 78%, rgb(var(--visor-smoke, 5 11 17) / .22) 100%),
    radial-gradient(ellipse 86% 76% at 46% 58%, rgb(var(--visor-smoke, 5 11 17) / .3), rgb(var(--visor-smoke, 5 11 17) / .14) 70%, transparent 100%);
  /* feathered on the three sides that face the fight (top, right, foot); the left meets the screen edge */
  -webkit-mask-image:
    linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
    linear-gradient(90deg, #000 0 86%, rgb(0 0 0 / .45) 94%, transparent 100%);
  -webkit-mask-composite:source-in;
  mask-image:
    linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
    linear-gradient(90deg, #000 0 86%, rgb(0 0 0 / .45) 94%, transparent 100%);
  mask-composite:intersect;
}
.orr-cluster--visor > svg { display:none; }
.orr-visor__readouts {
  position:relative; display:grid; grid-template-columns:max(26.85%, calc(var(--visor-dial-size) + 6px)) repeat(2, minmax(0, 1fr));
  align-items:start; min-height:var(--visor-readout-height);
}
.orr-visor__readouts .orr-speeddial {
  position:absolute; inset:0 auto auto 0; zoom:var(--visor-dial-scale);
  --orr-lab:calc(var(--visor-type) / var(--visor-dial-scale));
}
.orr-visor__readouts .orr-speeddial__read { top:calc(50% - 10px); gap:9px; }
/* The speed figure. No italic file ships, so an italic here was the browser shearing the upright
   face ("sometimes looks off", owner 2026-12-01). It is the upright Archivo, a touch wide, with
   tabular lining digits, set in a box as wide as three digits and leaned as one piece: the
   figure's centre never moves as the digits change, and every digit leans by the same amount. */
.orr-visor__readouts .orr-speeddial .orr-numeral {
  display:inline-block; min-width:3.06ch; text-align:center; white-space:nowrap;
  font-family:var(--dp-face-numeral); font-style:normal; font-weight:640; font-stretch:108%;
  font-variation-settings:normal; font-variant-numeric:tabular-nums lining-nums; letter-spacing:-.03em;
  transform:skewX(-8deg); transform-origin:50% 62%;
  color:#f7f8f3; text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)), 0 2px 6px rgb(6 16 26 / .7);
  /* the dial is zoomed down by --visor-dial-scale; size the figure in on-screen pixels so it never reads under the token */
  font-size:calc(var(--dp-fs-read) / var(--visor-dial-scale, 1));
}
/* four and five digits step down (never up) so the figure keeps to the same three-digit seat */
.orr-visor__readouts .orr-speeddial .orr-numeral.is-l4 { font-size:max(calc(14px / var(--visor-dial-scale, 1)), calc(var(--dp-fs-read) * .92 / var(--visor-dial-scale, 1))); }
.orr-visor__readouts .orr-speeddial .orr-numeral.is-l5 { font-size:max(calc(14px / var(--visor-dial-scale, 1)), calc(var(--dp-fs-read) * .85 / var(--visor-dial-scale, 1))); }
.orr-visor__readouts .orr-speeddial__read .orr-label {
  font-family:var(--visor-font); font-weight:500; font-style:normal; line-height:1.1; letter-spacing:.06em;
  color:#dfe9ea;
}
.orr-visor__readouts .orr-speeddial__lab,
.orr-visor__readouts .orr-speeddial.is-rest:not(.is-boost) .orr-speeddial__tag { display:none; }
.orr-visor__readouts .orr-speeddial__tag { top:74%; font-size:max(16px, calc(14px / var(--visor-dial-scale, 1))); letter-spacing:.08em; }
/* the figure floats: one soft pool of shade inside the ring, a radial fade and never an edge */
.orr-visor__readouts .orr-speeddial::before { inset:12px; opacity:1;
  background:radial-gradient(closest-side, rgb(3 9 14 / .5), rgb(3 9 14 / .36) 52%, rgb(3 9 14 / .12) 74%, rgb(3 9 14 / 0) 86%); }
.orr-visor__integrity.sf-schematic.sf-integrity, #hud .orr-visor__integrity.sf-schematic.sf-integrity {
  --si-blue:#92d9eb; --si-paper:#ecf3f3; --visor-lamina-edge:#93b9c6; --visor-lamina-core:#eff7f6;
  display:grid; grid-column:2 / 4; grid-template-columns:repeat(2, minmax(0, 1fr)); align-items:center;
  height:var(--visor-readout-height); max-width:none; aspect-ratio:auto;
  font-family:var(--visor-font); text-shadow:0 1px 2px rgb(3 8 12 / .72);
}
.orr-visor__integrity.sf-integrity .sf-integrity__art, #hud .orr-visor__integrity.sf-integrity .sf-integrity__art {
  position:relative; inset:auto; align-self:end; max-width:100%;
  height:min(calc(var(--visor-dial-size) * .86), calc(var(--visor-readout-height) + 14px));
  min-height:0; margin-top:-14px;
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
  display:grid; gap:6px; width:100%; min-width:0; box-sizing:border-box;
  padding-inline:clamp(10px,1.4vw,24px) clamp(8px,1.2vw,20px);
  background:linear-gradient(transparent, rgb(200 226 233 / .42) 22%, rgb(200 226 233 / .42) 78%, transparent) left center / 1px 84px no-repeat;
}
.orr-visor__integrity.sf-integrity :is(.sf-integrity__hull-readout, .sf-integrity__shield-readout) {
  position:static; display:flex; align-items:baseline; justify-content:space-between; gap:4px; line-height:1;
  width:auto; height:auto; min-width:0;
}
.orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) {
  position:static; color:inherit; font-size:18px; line-height:1; letter-spacing:0; white-space:nowrap;
}
.orr-visor__integrity .sf-integrity__hull-value, .orr-visor__integrity .sf-integrity__shield-value { font-weight:650; }
.orr-visor__integrity:is([data-hull="critical"], [data-hull="destroyed"]) .sf-integrity__hull-value { color:var(--dp-danger-hot, #ff8a70); }
.orr-visor__reading { min-width:0; --visor-fill:#92d9eb; }
.orr-visor__reading[data-meter="energy"] { --visor-fill:#f3d178; }
.orr-visor__reading[data-meter="heat"] { --visor-fill:#f1b059; }
.orr-visor__reading[data-meter="shield"] { --visor-fill:#92d9eb; }
.orr-visor__reading[data-meter="hull"] { --visor-fill:var(--hud-paper, #ecf3f3); }
.orr-visor__reading[data-meter="hull"].has-critical { --visor-fill:var(--k-red, #ff5038); }
.orr-visor__reading.has-critical, .orr-visor__reading.is-hot { --visor-fill:var(--dp-danger, #ff7159); }
.orr-visor__line { display:flex; gap:6px; justify-content:space-between; align-items:baseline; line-height:1; }
.orr-visor__line .orr-label { font:500 var(--visor-type)/1.1 var(--visor-font); font-variation-settings:normal; letter-spacing:.04em; color:var(--visor-copy, #ecf3f3); }
.orr-visor__line b { font:650 var(--visor-value-type)/1 var(--visor-font); font-variation-settings:normal; font-variant-numeric:tabular-nums lining-nums; text-align:right; }
.orr-visor__line i { font:inherit; font-style:normal; margin-left:1px; }
.orr-visor__line .is-critical, .orr-visor__line .is-critical i { color:var(--dp-danger, #ff7159); }
.orr-visor__line .orr-label, .orr-visor__line b { text-shadow:var(--dp-fin-ink-drop, 0 1px 0 rgb(0 0 0 / .6)), 0 1px 3px rgb(3 8 12 / .6); }
/* A bar is a recessed well with a lit fill in it (the hatch stripes are gone, owner 2026-12-01).
   The well: an inset shade under its top wall and a light lip under its foot. The fill: the meter's
   colour under a top-lit gradient, a pale leading edge, and a notch every tenth. It moves by
   transform only. A loss leaves a pale ghost that drains to the new value; any change glints the
   leading edge once. The slanted ends are the bar's own shape and stay. */
.orr-visor__meter { position:relative; height:8px; margin:6px 3px 0; overflow:hidden; transform:skewX(-36deg); border-radius:1px;
  background:var(--dp-fin-well-bg, rgb(255 255 255 / .08));
  box-shadow:var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07)); }
.orr-visor__reading[data-meter="heat"] .orr-visor__meter { height:10px; }
.orr-visor__reading[data-meter="heat"] .orr-visor__meter::after {
  content:""; position:absolute; inset:0 auto 0 ${HEAT_AMBER_BAND * 100}%; width:2px;
  background:#ffcf75; box-shadow:0 0 0 1px #291d18;
}
.orr-visor__reading.is-hot[data-meter="heat"] .orr-visor__meter::after { background:#fff6de; }
.orr-visor__reading[data-meter="hull"] .orr-visor__meter, .orr-visor__reading[data-meter="shield"] .orr-visor__meter { height:6px; margin-top:4px; }
.orr-visor__meter-fill, .orr-visor__meter-ghost { position:absolute; inset:0; transform:translateX(-100%); }
.orr-visor__meter-fill { box-sizing:border-box; border-right:2px solid var(--dp-fin-lead, rgb(255 255 255 / .85));
  background:var(--dp-fin-lit, linear-gradient(180deg, rgb(255 255 255 / .3), rgb(255 255 255 / 0) 55%, rgb(0 0 0 / .16))), var(--visor-fill);
  transition:transform 180ms var(--dp-ease-out, ease-out); }
.orr-visor__meter-ghost { background:#f4fbff; opacity:0; }
.orr-visor__meter-glint { position:absolute; inset:0 0 0 auto; width:22px; opacity:0;
  background:linear-gradient(90deg, rgb(255 255 255 / 0), rgb(255 255 255 / .95)); }
.orr-visor__meter::after { content:""; position:absolute; inset:0; pointer-events:none;
  background:repeating-linear-gradient(90deg, transparent 0 calc(10% - 1px), rgb(0 0 0 / .42) calc(10% - 1px) 10%);
  box-shadow:inset 0 1px 1px rgb(0 0 0 / .38); }
.orr-cluster--visor .orr-cluster__keys { display:flex; flex-wrap:nowrap; align-items:stretch; margin:0 0 0 10px; padding:0 0 12px;
  border-bottom:1px solid rgb(216 236 240 / .26); }
.orr-cluster.orr-cluster--visor .orr-cluster__key {
  position:relative; width:auto; height:76px; flex:1 1 0; min-width:56px; margin:0;
  box-sizing:border-box; border-radius:0; cursor:pointer; will-change:auto; isolation:isolate;
  transition:background 120ms ease, opacity 120ms ease;
}
/* Equal rhythm: the five powers share one pitch. The Line is its own group and takes the room its
   two-key cap needs; a rule stands only between groups (powers | Line | More). */
.orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="line"] { flex:1.4 1 0; min-width:96px; }
/* The lead power wears its whole name ("Telekinesis"), so its tile is a little wider than the one-word powers. */
.orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="telekinesis"] { flex:1.5 1 0; min-width:108px; }
.orr-cluster--visor .orr-cluster__key[data-power="line"]::before {
  content:""; position:absolute; inset:5px auto 12px 0; width:1px; background:linear-gradient(transparent, rgb(216 236 240 / .46) 24%, rgb(216 236 240 / .46) 80%, transparent);
}
.orr-cluster--visor .orr-cluster__key::after {
  content:""; position:absolute; left:18%; right:18%; bottom:-7px; height:2px;
  background:currentColor; opacity:0; transform:scaleX(.45); transition:opacity 140ms ease, transform 180ms ease;
}
.orr-cluster--visor .orr-cluster__key > svg { top:2px; left:calc(50% - 22px); width:44px; height:44px; }
.orr-cluster--visor .orr-cluster__key > svg > circle { visibility:hidden; }
/* The ORRERY cooldown arc is a zero-length dash here, and its round cap printed a stray dot above
   every glyph. The visor draws cooldown as the sweep inside the socket instead. */
.orr-cluster--visor .orr-cluster__key > svg > path { visibility:hidden; }
.orr-cluster--visor .orr-cluster__key.is-firing > svg .orr-pulse-ring { visibility:visible; }
.orr-cluster--visor .orr-cluster__key .orr-cluster__icon {
  top:2px; left:50%; width:44px; height:44px; margin:0 0 0 -22px; opacity:1;
}
.orr-cluster--visor .orr-cluster__icon.has-arsenal svg { stroke-width:1.62; }
/* The socket. At rest it is a shallow recess the glyph sits in: shade under its upper wall, a lit
   lip under its foot, no outline to read as a plain circle. Selected, running or armed it becomes a
   lit ring in the power's colour: a soft glow pooled inside it, one highlight arc on its upper edge,
   and the glyph itself lit. Static paint; only its opacity and transform ever move. */
.orr-cluster--visor .orr-cluster__ring {
  position:absolute; top:1px; left:50%; width:46px; height:46px; margin-left:-23px;
  border-radius:50%; border:1px solid rgb(216 236 240 / .07); box-sizing:border-box; pointer-events:none;
  background:radial-gradient(circle at 50% 30%, rgb(4 10 16 / .34), rgb(4 10 16 / .12) 62%, rgb(4 10 16 / 0) 72%);
  box-shadow:inset 0 1px 2px rgb(0 0 0 / .42), 0 1px 0 rgb(255 255 255 / .06);
  transition:transform 160ms var(--dp-ease-spring, ease-out);
}
.orr-cluster--visor .orr-cluster__ring::before, .orr-cluster--visor .orr-cluster__ring::after {
  content:""; position:absolute; border-radius:50%; opacity:0; transition:opacity 140ms ease;
}
.orr-cluster--visor .orr-cluster__ring::before { inset:-1px; border:1.5px solid var(--orr-power-col, var(--dp-hand-hot, #ffd98c));
  background:radial-gradient(circle at 50% 58%, color-mix(in srgb, var(--orr-power-col, #ffd98c) 30%, transparent), color-mix(in srgb, var(--orr-power-col, #ffd98c) 9%, transparent) 60%, transparent 71%);
  box-shadow:inset 0 0 9px color-mix(in srgb, var(--orr-power-col, #ffd98c) 34%, transparent), inset 0 1px 2px rgb(0 0 0 / .4); }
.orr-cluster--visor .orr-cluster__ring::after { inset:-1px; border:2px solid transparent; border-top-color:rgb(255 255 255 / .82); transform:rotate(-24deg); }
.orr-cluster--visor .orr-cluster__key:is(.is-running,.is-active,.is-armed,.is-detonate) .orr-cluster__ring::before,
.orr-cluster--visor .orr-cluster__key:is(.is-running,.is-active,.is-armed,.is-detonate) .orr-cluster__ring::after { opacity:1; }
/* One soft shimmer crosses the socket when a power comes off cooldown (played once from the state
   change, see flightCluster.js); at rest the band is parked outside the socket and invisible. */
.orr-cluster--visor .orr-cluster__shine { position:absolute; top:1px; left:50%; width:46px; height:46px; margin-left:-23px;
  border-radius:50%; overflow:hidden; pointer-events:none; }
.orr-cluster--visor .orr-cluster__shine::before { content:""; position:absolute; inset:-4px; opacity:0; transform:translateX(-110%);
  background:linear-gradient(105deg, rgb(255 255 255 / 0) 30%, rgb(255 255 255 / .55) 50%, rgb(255 255 255 / 0) 70%); }
/* A real key or button press shows on the glass: the cap goes down a pixel and the socket presses
   in, for as long as the key is held. Driven by the input event itself, never a timer. */
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__ring,
.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__icon { transform:scale(.94); transition-duration:var(--dp-d-press, 80ms); }
.orr-cluster--visor .orr-cluster__key .orr-cluster__icon { transition:transform 160ms var(--dp-ease-spring, ease-out); }
/* Armed charge: tile 4 reads Detonate and pulses visibly. */
.orr-cluster--visor .orr-cluster__key.is-detonate {
  color:#ffb357;
  background:linear-gradient(0deg, rgb(255 154 61 / .22), transparent 82%);
}
.orr-cluster--visor .orr-cluster__key.is-detonate .orr-cluster__ring {
  --orr-power-col:#ff9e42;
  animation:orr-visor-detonate 0.95s ease-in-out infinite;
}
.orr-cluster--visor .orr-cluster__key.is-detonate .orr-cluster__keyword { color:#ffd99c; font-weight:700; }
/* The armed press is the one verb the pilot must not misread. Detonate is wider than every
   resting power name, so its tile takes a larger share of the same row rather than shrinking
   the word or letting the flex box ellipsize it. */
.orr-cluster.orr-cluster--visor .orr-cluster__key.is-detonate { flex:1.35 1 0; }
@keyframes orr-visor-detonate {
  0%, 100% { transform:scale(1); opacity:1; }
  50% { transform:scale(1.1); opacity:.62; }
}
/* Bomb icon blinking fuse lamp. */
.orr-cluster--visor .arsenal-fuse-lamp { fill:#ffd37a; animation:orr-fuse-blink 1.2s steps(2, end) infinite; }
.orr-cluster--visor .arsenal-fuse-rays { stroke:#ffd37a; animation:orr-fuse-blink 1.2s steps(2, end) infinite; }
.orr-cluster--visor .orr-cluster__key.is-detonate .arsenal-fuse-lamp,
.orr-cluster--visor .orr-cluster__key.is-detonate .arsenal-fuse-rays { fill:#ff8f3d; stroke:#ff8f3d; animation-duration:0.45s; }
@keyframes orr-fuse-blink { 0%, 58% { opacity:1; } 59%, 100% { opacity:.22; } }
/* Cooldown wipe + whole-second numeral right inside the tile. */
/* Cooldown is a clockwise sweep inside the socket: the shaded part is the time still to wait, and it
   closes up clockwise from twelve. Two half-discs, each turned by transform alone from the one
   --cd-rem value the cluster already writes. */
.orr-cluster--visor .orr-cluster__cdwipe {
  display:none; position:absolute; top:2px; left:calc(50% - 22px); width:44px; height:44px;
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
.orr-cluster--visor .orr-cluster__cdnum {
  display:none; position:absolute; top:2px; left:50%; width:44px; height:44px; margin-left:-22px;
  place-items:center; pointer-events:none;
  font:750 16px/1 var(--dp-face-numeral, var(--visor-font)); font-variant-numeric:tabular-nums;
  color:#f4f8fa; text-shadow:0 0 3px #04090e, 0 1px 4px #04090e;
}
.orr-cluster--visor .orr-cluster__key.is-cooldown .orr-cluster__cdnum:not(:empty) { display:grid; }
.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag {
  display:flex; justify-content:center; align-items:center; gap:5px; position:absolute;
  inset:auto 3px 0; max-width:none; transform:none; font:540 clamp(14px,.95vw,15px)/1.2 var(--visor-font);
  text-transform:none; letter-spacing:0; text-shadow:0 1px 2px #060c13;
}
.orr-cluster--visor .orr-cluster__key:not(:is(.is-active,.is-running,.is-held,.is-armed,.is-firing,.is-locked,.is-empty,.is-cooldown)) .orr-cluster__keytag {
  color:var(--visor-copy, #f0f5f8);
}
.orr-cluster--visor .orr-cluster__keytag::before { content:none; }
.orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keyword { display:block; min-width:0; white-space:nowrap; }
.orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keyshort { display:none; }
.orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag b {
  order:-1; margin:0 0 2px; min-width:22px; padding:0 4px; border:1px solid rgb(230 239 240 / .62); border-radius:4px;
  /* an outdented cap, like a physical key: light top edge, darker foot, a face that falls off */
  background:var(--dp-fin-key-face, linear-gradient(180deg, rgb(255 255 255 / .17), rgb(255 255 255 / .05))), rgb(8 18 26 / .72);
  box-shadow:var(--dp-fin-key, inset 0 1px 0 rgb(255 255 255 / .3), inset 0 -1px 0 rgb(0 0 0 / .4), 0 2px 0 rgb(0 0 0 / .55));
  white-space:nowrap; box-sizing:border-box;
  font:670 max(14px, calc(var(--visor-type) - 1px))/1.26 var(--visor-font); letter-spacing:0; flex:none; text-align:center;
  transition:transform 160ms var(--dp-ease-spring, ease-out);
}
.orr-cluster.orr-cluster--visor .orr-cluster__key.is-pressed .orr-cluster__keytag b,
.orr-visor__more.is-pressed b {
  transform:translateY(1px); transition-duration:var(--dp-d-press, 80ms);
  box-shadow:var(--dp-fin-key-down, inset 0 1px 0 rgb(255 255 255 / .18), inset 0 -1px 0 rgb(0 0 0 / .4), 0 1px 0 rgb(0 0 0 / .55));
}
.orr-cluster--visor .orr-cluster__keytag b:empty { display:none; }
.orr-cluster--visor .orr-cluster__count {
  top:1px; left:calc(50% + 14px); transform:none; line-height:1;
  font-size:var(--sf-hud-fs-small, 14px); font-weight:700; color:#eef5f8;
  text-shadow:0 1px 2px #040a10, 0 0 4px #040a10;
}
.orr-cluster--visor .orr-cluster__count.is-plow-count {
  padding:1px 5px; border-radius:9px; background:rgb(255 186 82 / .24);
  border:1px solid rgb(255 206 120 / .85); color:#ffe5ad;
}
/* Small Q · More pill sitting after Line for the context wheel. */
.orr-visor__more {
  flex:0 0 auto; align-self:flex-end; display:inline-flex; align-items:center; gap:6px;
  margin:0 0 1px 14px; padding:4px 10px 5px; min-height:30px; box-sizing:border-box; position:relative;
  border:1px solid var(--visor-flight-glass-rim, rgb(206 230 236 / .3)); border-radius:5px;
  background:var(--visor-flight-glass, var(--dp-fin-sheen, linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12))), rgb(8 20 30 / .66));
  box-shadow:0 0 0 1px rgb(0 0 0 / .4), inset 0 1px 0 rgb(255 255 255 / .09), 0 3px 8px rgb(0 0 0 / .3);
  color:#e4eff2; cursor:pointer; pointer-events:auto;
  font:540 14px/1.15 var(--visor-font); text-transform:none; letter-spacing:0;
  white-space:nowrap; text-shadow:0 1px 2px #060c13;
  transition:background 120ms ease, border-color 120ms ease, color 120ms ease;
}
.orr-visor__more::before { content:""; position:absolute; inset:-2px auto -2px -8px; width:1px;
  background:linear-gradient(transparent, rgb(216 236 240 / .46) 24%, rgb(216 236 240 / .46) 80%, transparent); }
.orr-visor__more b {
  min-width:22px; padding:0 4px; border:1px solid rgb(230 239 240 / .62); border-radius:4px; box-sizing:border-box;
  background:var(--dp-fin-key-face, linear-gradient(180deg, rgb(255 255 255 / .17), rgb(255 255 255 / .05))), rgb(8 18 26 / .72);
  box-shadow:var(--dp-fin-key, inset 0 1px 0 rgb(255 255 255 / .3), inset 0 -1px 0 rgb(0 0 0 / .4), 0 2px 0 rgb(0 0 0 / .55));
  font:670 max(14px, calc(var(--visor-type) - 1px))/1.26 var(--visor-font); text-align:center;
  transition:transform 160ms var(--dp-ease-spring, ease-out);
}
.orr-visor__more:is(:hover,:focus-visible) {
  background:rgb(118 191 214 / .2); border-color:var(--visor-ice, #a9edf4); color:#ffffff;
}
.orr-visor__more:focus-visible { outline:2px solid var(--visor-ice, #a9edf4); outline-offset:2px; }
/* First-use one-line caption directly over the power bar (2.5 s). */
.orr-visor__caption {
  position:absolute; left:10px; bottom:calc(100% + 10px); max-width:min(520px, calc(100% - 20px));
  display:flex; align-items:baseline; gap:8px; padding:7px 14px; box-sizing:border-box;
  background:var(--visor-flight-glass, linear-gradient(95deg, rgb(10 25 36 / .94), rgb(8 18 26 / .86)));
  border:1px solid var(--visor-flight-glass-rim, rgb(169 237 244 / .42)); border-left:3px solid var(--visor-ice, #a9edf4);
  color:#eef5f7; font:500 13px/1.3 var(--visor-font); pointer-events:none;
  text-shadow:0 1px 2px #04090e;
}
.orr-visor__caption[hidden] { display:none !important; }
.orr-visor__caption-name { color:var(--visor-ice, #a9edf4); font-weight:700; flex:0 0 auto; }
.orr-visor__caption-text { color:#eef5f7; min-width:0; }
.orr-cluster--visor.has-perk .orr-visor__caption { left:74px; max-width:calc(100% - 84px); }
.orr-cluster--visor .orr-cluster__key:is(.is-locked,.is-empty,.is-cooldown) .orr-cluster__icon { opacity:.42; }
.orr-cluster.orr-cluster--visor .orr-cluster__key:is(:hover,:focus-visible) { background:linear-gradient(0deg, rgb(118 191 214 / .18), transparent); }
.orr-cluster.orr-cluster--visor .orr-cluster__key:focus-visible { outline:1px solid #a6dce8; outline-offset:1px; }
.orr-cluster--visor .orr-cluster__key:is(.is-active,.is-running,.is-held,.is-armed,.is-firing) { color:var(--dp-hand-hot, #ffd98c); animation:none; }
.orr-cluster.orr-cluster--visor .orr-cluster__key:is(.is-active,.is-running,.is-held,.is-armed,.is-firing) .orr-cluster__icon { color:currentColor; opacity:1; }
.orr-cluster--visor .orr-cluster__key:is(:hover,:focus-visible,.is-running,.is-held,.is-firing,.is-detonate)::after { opacity:1; transform:scaleX(1); }
.orr-cluster--visor .orr-cluster__key:is(.is-active,.is-running,.is-armed) :is(.orr-cluster__icon,.orr-cluster__keytag b) {
  filter:drop-shadow(0 0 5px rgb(255 197 93 / .30));
}
.orr-cluster.orr-cluster--visor .orr-cluster__key:is(.is-active,.is-running,.is-armed) .orr-cluster__keytag b {
  border-color:currentColor; color:inherit; background:rgb(218 145 47 / .12);
}
.orr-cluster--visor .orr-cluster__key.is-firing .orr-cluster__icon { animation:orr-visor-cast 230ms ease-out both; }
@keyframes orr-visor-cast { from { transform:scale(.86); } to { transform:none; } }
.orr-cluster--visor .orr-cluster__payload { top:auto !important; left:auto !important; right:0; bottom:calc(100% + 9px); gap:3px;
  padding:3px 9px 3px 10px; background:var(--visor-flight-glass, rgb(6 14 23 / .9)); border-left:2px solid var(--visor-ice, #a9edf4); box-shadow:0 4px 12px rgb(0 0 0 / .35); }
.orr-cluster--visor .orr-cluster__weight { font:600 12px/1.2 var(--visor-font); letter-spacing:.08em; text-transform:uppercase; color:#eaf6fa; }
.orr-cluster--visor .orr-cluster__payload.is-quiet { display:none; }
.orr-cluster--visor .orr-cluster__next { top:auto; left:0; bottom:calc(100% + 9px); width:100%; }
.orr-cluster--visor::before, .orr-cluster--visor :is(.orr-visor__readouts,.orr-cluster__keys) {
  transition:opacity 220ms ease;
}
.orr-cluster--visor.is-ship-under::before { opacity:.34; transition-duration:140ms; }
.orr-cluster--visor.is-ship-under :is(.orr-visor__readouts,.orr-cluster__keys) { opacity:.6; transition-duration:140ms; }
.orr-cluster--visor.is-ship-under .orr-cluster__keytag { opacity:1; }
.orr-cluster--visor.is-ship-under:is(:hover,:focus-within)::before,
.orr-cluster--visor.is-ship-under:is(:hover,:focus-within) :is(.orr-visor__readouts,.orr-cluster__keys) { opacity:1; }
.orr-cluster--visor.is-arriving .orr-visor__readouts { animation:orr-visor-enter 230ms cubic-bezier(.2,.7,.2,1) both; }
.orr-cluster--visor.is-arriving.is-ship-under .orr-visor__readouts { animation:none; }
@keyframes orr-visor-enter { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:translateY(0); } }
/* Below 1600 px the cluster takes 52% of the 16:9 safe frame (exactly 52vw at 16:9, never under the minimap in wider windows) so no label runs into its neighbour. Below 1480 px the lead power also sheds its printed name (the name stays in the tip and aria label); the other tiles keep theirs. */
@media (max-width:1599px) {
  .orr-cluster.orr-cluster--visor { width:min(52vw, max(calc((100vw - 2 * var(--sf-safe-inset-x, 0px)) * .52), calc(100vw - 2 * var(--sf-safe-inset-x, 0px) - 470px))); }
}
@media (max-width:1479px) {
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="telekinesis"] { flex:1 1 0; min-width:56px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="telekinesis"] .orr-cluster__keyword { display:none; }
}
/* Whatever the window, when the BAR itself is narrow (short or odd-shaped windows) the lead power sheds its printed name, and a bar narrower still tightens every tile. */
@container visor (max-width:719px) {
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="telekinesis"] { flex:1 1 0; min-width:56px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="telekinesis"] .orr-cluster__keyword { display:none; }
}
@container visor (max-width:659px) {
  .orr-cluster--visor .orr-cluster__key .orr-cluster__keytag { gap:3px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag b { min-width:15px; padding-inline:3px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key { min-width:44px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="line"] { min-width:74px; }
}
@media (max-width:1520px) {
  .orr-cluster.orr-cluster--visor { --visor-dial-scale:.66; --visor-readout-height:132px; }
  .orr-cluster--visor .orr-cluster__key .orr-cluster__keytag { gap:4px; }
}
@media (max-width:1200px) {
  .orr-cluster.orr-cluster--visor { --visor-dial-scale:.49; --visor-readout-height:102px; width:52vw; }
  .orr-cluster--visor::before {
    inset:-24px -72px -16px -24px;
    -webkit-mask-image:
      linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
      linear-gradient(90deg, #000 0 calc(100% - 72px), rgb(0 0 0 / .45) calc(100% - 31px), transparent 100%);
    mask-image:
      linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
      linear-gradient(90deg, #000 0 calc(100% - 72px), rgb(0 0 0 / .45) calc(100% - 31px), transparent 100%);
  }
  .orr-visor__integrity .sf-integrity__compact-readouts { gap:6px; background-size:1px 56px; }
  .orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) { font-size:15px; }
  .orr-cluster--visor .orr-cluster__keys { margin-left:3px; padding-bottom:8px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key { height:58px; min-width:44px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="line"] { min-width:74px; }
  .orr-cluster--visor .orr-cluster__key .orr-cluster__icon,
  .orr-cluster--visor .orr-cluster__cdwipe,
  .orr-cluster--visor .orr-cluster__cdnum { width:32px; height:32px; margin-left:-16px; left:50%; }
  .orr-cluster--visor .orr-cluster__ring, .orr-cluster--visor .orr-cluster__shine { width:34px; height:34px; margin-left:-17px; }
  .orr-cluster--visor .orr-cluster__key .orr-cluster__keytag { gap:4px; }
  .orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag b { min-width:15px; padding-inline:3px; }
  .orr-visor__more { padding:4px 7px; min-height:30px; margin-left:4px; }
}
@media (max-width:760px) {
  .orr-cluster.orr-cluster--visor { --visor-dial-scale:.43; width:calc(100vw - 36px); }
  .orr-cluster--visor::before {
    inset:-20px -24px -14px -18px;
    -webkit-mask-image:
      linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
      linear-gradient(90deg, #000 0 calc(100% - 24px), rgb(0 0 0 / .45) calc(100% - 10px), transparent 100%);
    mask-image:
      linear-gradient(180deg, transparent 0, rgb(0 0 0 / .55) 12%, #000 30%, #000 88%, transparent 100%),
      linear-gradient(90deg, #000 0 calc(100% - 24px), rgb(0 0 0 / .45) calc(100% - 10px), transparent 100%);
  }
  .orr-visor__readouts { grid-template-columns:calc(var(--visor-dial-size) + 10px) 1fr .9fr; }
  .orr-visor__integrity.sf-schematic.sf-integrity, #hud .orr-visor__integrity.sf-schematic.sf-integrity {
    grid-template-columns:minmax(0, 1fr) minmax(86px, 1fr);
  }
  .orr-visor__integrity .sf-integrity__compact-readouts { padding-inline:4px; }
  .orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) { font-size:var(--sf-hud-fs-small, 14px); }
}
/* W-2 2026-12-06: the compact flight HUD for short windows (hudSize.js HUD_SIZE_STEPS, compact 1 and 2).
   The verb's name is hidden here and stays as the socket's accessible name (aria-label) and its tip; the
   key cap and the icon say the rest. Text keeps the 14 px HUD floor: geometry shrinks, words are dropped.
   The cluster's height comes from the window (readout height + one 52 px key row), at most 36 % of it,
   and its backdrop spans only its own content. Nothing here ellipsizes. */
@media (max-height:${HUD_COMPACT_MAX_HEIGHT}px) {
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor {
    --visor-dial-scale:.43; --visor-readout-height:90px; --visor-type:14px; --visor-value-type:15px;
    width:min(520px, calc(100vw - 2 * var(--sf-safe-inset-x, 0px) - 64vh - 56px));
  }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor::before { inset:-8px -14px -8px -12px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-visor__integrity.sf-integrity :is(.sf-integrity__label, .sf-integrity__shield-label, .sf-integrity__hull-value, .sf-integrity__shield-value) { font-size:14px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-visor__integrity .sf-integrity__compact-readouts { gap:5px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__keys { margin-left:0; padding-bottom:6px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor .orr-cluster__key { height:52px; min-width:42px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor .orr-cluster__key[data-power="line"] { min-width:70px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__key .orr-cluster__keyword { display:none; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__key > svg { top:0; left:calc(50% - 15px); width:30px; height:30px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__key .orr-cluster__icon { top:0; width:30px; height:30px; margin-left:-15px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__cdwipe { top:0; left:calc(50% - 15px); width:30px; height:30px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__cdnum { top:0; left:50%; width:30px; height:30px; margin-left:-15px; font-size:14px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__ring,
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__shine { top:-1px; width:32px; height:32px; margin-left:-16px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__count { left:calc(50% + 8px); font-size:14px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag { inset:auto 1px 0; font-size:14px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor .orr-cluster__key .orr-cluster__keytag b { margin:0; font-size:14px; line-height:1.2; }
  :root:not([data-sf-mobile-flight="1"]) .orr-visor__more { margin-left:6px; min-height:30px; font-size:14px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-visor__more b { font-size:14px; }
}
@media (max-height:${HUD_COMPACT_TIGHT_MAX_HEIGHT}px) {
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster.orr-cluster--visor { --visor-dial-scale:.365; --visor-readout-height:76px; }
  :root:not([data-sf-mobile-flight="1"]) .orr-cluster--visor .orr-cluster__keys { padding-bottom:5px; }
}
@media (prefers-contrast: more) {
  .orr-cluster--visor::before {
    inset:-16px -18px -14px -16px; -webkit-mask-image:none; mask-image:none; border-radius:18px;
    background:var(--dp-fin-plate-bg, linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92)));
    border:1px solid var(--dp-fin-border, rgb(214 232 240 / .15));
  }
}
@media (prefers-contrast: more) and (max-width:1200px) {
  .orr-cluster--visor::before { inset:-12px -12px -10px -10px; border-radius:14px; }
}
@media (prefers-contrast: more) and (max-width:760px) {
  .orr-cluster--visor::before { inset:-10px -10px -8px -10px; border-radius:14px; }
}

  html.sf-reduce-motion .orr-cluster--visor::before, html.sf-reduce-motion .orr-cluster--visor *, html.sf-reduce-motion .orr-cluster--visor *::before, html.sf-reduce-motion .orr-cluster--visor *::after { transition:none !important; animation:none !important; }

html.sf-reduce-motion .orr-cluster--visor::before,
html.sf-reduce-motion .orr-cluster--visor *, html.sf-reduce-motion .orr-cluster--visor *::before,
html.sf-reduce-motion .orr-cluster--visor *::after { transition:none !important; animation:none !important; }
html.sf-reduce-flash .orr-cluster--visor .orr-cluster__key.is-detonate .orr-cluster__ring,
html.sf-reduce-flash .orr-cluster--visor .arsenal-fuse-lamp,
html.sf-reduce-flash .orr-cluster--visor .arsenal-fuse-rays { animation:none !important; opacity:1; }
@media (forced-colors:active) {
  .orr-visor__more, .orr-visor__caption { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
  .orr-cluster--visor .orr-cluster__ring { border-color:Highlight; }
}
`;

function el(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function createVisorReadouts(dial, shipId, heatLabel, heatValue) {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = VISOR_INSTRUMENTS_CSS;
    document.head.appendChild(style);
  }

  const root = el('div', 'orr-visor__readouts is-fight');
  const condition = el('div', 'orr-visor__integrity sf-schematic sf-integrity');
  condition.innerHTML = shipConditionMarkup(shipId, undefined, { compact: true });

  const heat = el('div', 'orr-visor__reading');
  heat.dataset.meter = 'heat';
  const line = el('div', 'orr-visor__line');
  line.append(heatLabel, heatValue);
  const meter = el('div', 'orr-visor__meter');
  meter.setAttribute('aria-hidden', 'true');
  const ghost = el('span', 'orr-visor__meter-ghost');
  const fill = el('span', 'orr-visor__meter-fill');
  const glint = el('span', 'orr-visor__meter-glint');
  fill.appendChild(glint);
  meter.append(ghost, fill);
  heat.append(line, meter);
  condition.querySelector('.sf-integrity__compact-readouts').appendChild(heat);
  root.append(dial, condition);

  let heatShown = -1, glintPulse, ghostPulse, wasHot = false;
  const heatSeat = (p) => `translateX(${(p - 100).toFixed(1)}%)`;

  return {
    el: root,
    updateCondition(entity, dt, motionReduced, flashReduced) {
      updateShipCondition(condition, entity, dt, motionReduced, flashReduced);
    },
    setHeat(fraction, locked = false) {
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
      if (from >= 0 && !reducedMotion() && typeof fill.animate === 'function') {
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
