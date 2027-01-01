import { instrumentPlate } from './instrumentPlate.js';
// src/ui/orrery/constellation.js — the Research Constellation (design/frontend/ORRERY.md §6 Meta: "Tech
// tree: a constellation — nodes as stars, links as Beams; unlocking sweeps light down the link").
//
// The research tree drawn as an orrery seen from above. Every tier is an orbit: the roots stand on the
// outermost, each tier one orbit further in, so research falls inward toward the core. The branches
// (combat, drives, industry, logistics) are sectors of the dial, each named on the rim with its progress
// as an arc. A node is a star whose light says its state: researched is full bone with a glint, open is
// a lit ring, locked is a dim point. A prerequisite is a beam between two stars: lit where both ends are
// owned, carrying an ice pulse where it leads to something you can research now, a hairline where it is
// still dark. The one amber Hand pivots at the core and swings (spring) to the chosen star; choosing
// sweeps light down the chosen star's path from its roots, and a research sweeps light into the star it
// lit.
//
// Every star is a real <button data-node> (roving tabindex; the arrow keys and the pad move between
// stars by direction) carrying its name as a label placed by a collision-free solver: a label takes the
// first place round its star that touches no star, no other label, no rim word and no beam. A label that
// finds no place is not drawn at rest; its star shows it when hovered, focused or chosen.
//
// A screen hands in the host, calls set() with the nodes and their states, and keeps its own handlers
// through onPick. Without a layout (node tests, a hidden host) the instrument stands down.

import { ensureStyle } from '../kit/style.js';
import { svg, polar, arcD, ticksD } from './svg.js';
import { injectOrrery } from './tokens.js';
import { createSpring, reducedMotion, onFrame } from './motion.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';
import { round2 } from '../../core/math.js';

const STYLE_ID = 'orr-constellation-style';
const BONE = '236 230 216';
const WARM = '248 244 234';
/** degrees kept clear at the top of the dial: the tier scale runs down this spoke */
const TOP_GAP = 18;
/** degrees between two branches */
const SECTOR_GAP = 7;
/** the innermost orbit, as a fraction of the outermost */
const R_MIN = 0.3;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
/** the label plate's margins: 3 px above and below the words, 8 px either side (see .con-label::before) */
const PLATE_Y = 3;
const PLATE_X = 8;
/** A stable phase in [0, 1) from a key (FNV-1a): cosmetic staggering without Math.random. */
const phaseOf = (key) => { let h = 2166136261; for (let i = 0; i < key.length; i += 1) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; };

const buildStyles = () => `
.con-sky { position:absolute; inset:0; isolation:isolate; overflow:hidden; cursor:grab; touch-action:none; }
.con-sky.is-dragging { cursor:grabbing; }
/* a moved sky is a map under glass: it fades out under the screen's heading and at the frame's edges */
.con-sky.is-moved { -webkit-mask-image:linear-gradient(180deg, transparent 0, transparent var(--con-mask-top, 0px), #000 calc(var(--con-mask-top, 0px) + 56px), #000 calc(100% - 40px), transparent 100%), linear-gradient(90deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent 100%);
  -webkit-mask-composite:source-in; mask-image:linear-gradient(180deg, transparent 0, transparent var(--con-mask-top, 0px), #000 calc(var(--con-mask-top, 0px) + 56px), #000 calc(100% - 40px), transparent 100%), linear-gradient(90deg, transparent 0, #000 40px, #000 calc(100% - 40px), transparent 100%); mask-composite:intersect; }
.con-sky.is-dragging .con-star-btn, .con-sky.is-dragging .con-label { cursor:grabbing; }
.con-sky__world { position:absolute; inset:0; transform-origin:0 0; will-change:transform; }
.con-sky__pool { position:absolute; z-index:-1; left:var(--con-cx, 50%); top:var(--con-cy, 50%); width:var(--con-pool, 900px); height:var(--con-pool, 900px);
  transform:translate(-50%, -50%); pointer-events:none; border-radius:50%;
  background:radial-gradient(closest-side, rgb(5 7 10 / .86), rgb(5 7 10 / .72) 62%, rgb(5 7 10 / .34) 84%, rgb(5 7 10 / 0)); }
.con-sky.is-off > * { display:none !important; }
.con-sky svg.con-sky__svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
.con-sky__stars { position:absolute; inset:0; pointer-events:none; }
/* the Lens: the sky under the pointer, twice as near, every name in it */
.con-lens { position:absolute; left:0; top:0; width:var(--con-lens, 220px); height:var(--con-lens, 220px); margin:calc(var(--con-lens, 220px) / -2) 0 0 calc(var(--con-lens, 220px) / -2);
  pointer-events:none; z-index:4; opacity:0; visibility:hidden; transition:opacity .16s linear, visibility 0s .16s; }
.con-sky.is-lens .con-lens { opacity:1; visibility:visible; transition:opacity .16s linear, visibility 0s; }
.con-lens, .con-lens * { pointer-events:none !important; }
.con-lens__view { position:absolute; inset:0; border-radius:50%; overflow:hidden; background:rgb(5 7 10); }
.con-lens__view > .con-sky__world { inset:auto; left:0; top:0; width:var(--con-w, 100%); height:var(--con-h, 100%); will-change:auto; }
.con-lens__view .con-label { display:none !important; }
.con-lens__read { position:absolute; left:50%; top:calc(100% + 30px); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:3px; white-space:nowrap;
  text-align:center; opacity:0; transition:opacity .12s linear; text-shadow:0 0 2px rgb(4 6 9), 0 0 6px rgb(4 6 9), 0 0 12px rgb(4 6 9 / .9); }
.con-lens__read.is-on { opacity:1; }
.con-lens__read.is-above { top:auto; bottom:calc(100% + 30px); }
.con-label.is-captioned { opacity:0 !important; }
.con-lens__read::before { content:""; position:absolute; z-index:-1; inset:-12px -26px; pointer-events:none; background:radial-gradient(closest-side, rgb(4 6 9 / .94), rgb(4 6 9 / .8) 55%, rgb(4 6 9 / 0)); }
.con-lens__read-name { font-family:var(--dp-face-read, "Instrument Sans"), "Instrument Sans", system-ui, sans-serif; font-weight:600; font-size:calc(var(--con-px, 13px) + 2px); line-height:1.2; color:rgb(255 252 245); }
.con-lens__read-sub { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:max(12px, var(--con-cost-px, 10.5px)); letter-spacing:.14em; text-transform:uppercase; color:rgb(${BONE} / .72); }
html.sf-reduce-motion .con-lens__read { transition:none; }
.orr-svg .con-lens__cross { fill:none; stroke:rgb(${WARM} / .7); stroke-width:1.4; }
.con-lens__view .con-label::before { display:none; }
.con-lens__rim { position:absolute; inset:-14px; width:calc(100% + 28px); height:calc(100% + 28px); overflow:visible; }
.orr-svg .con-lens__ring { fill:none; stroke:rgb(${WARM}); stroke-width:1.8; }
.orr-svg .con-lens__bloom { fill:none; stroke:rgb(${WARM}); stroke-width:8; opacity:.14; }
.orr-svg .con-lens__ticks { fill:none; stroke:rgb(${BONE} / .55); stroke-width:1.2; }
.orr-svg text.con-lens__mag { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px; letter-spacing:.16em; fill:rgb(${WARM}); text-anchor:middle; }
html.sf-reduce-motion .con-lens { transition:none; }

/* the dial: orbits, the rim scale, the branch sectors, the tier spoke */
.orr-svg .con-orbit { fill:none; stroke:rgb(${BONE} / .2); stroke-width:1.5; }
.orr-svg .con-orbit.is-outer { stroke:rgb(${BONE} / .3); stroke-width:1.8; }
/* each tier orbit's body: a band of light the core rides on */
.orr-svg .con-orbit__band { fill:none; stroke:rgb(${BONE} / .3); stroke-width:6; }
.orr-svg .con-orbit__band.is-outer { stroke:rgb(${BONE} / .33); }
.orr-svg .con-band { fill:none; stroke:rgb(${BONE} / .032); }
.orr-svg .con-band.is-inner { stroke:rgb(${BONE} / .05); }
.orr-svg .con-rim { fill:none; stroke:rgb(${BONE} / .2); stroke-width:1; }
.orr-svg .con-rim--major { stroke:rgb(${BONE} / .55); }
.orr-svg .con-sector__track { fill:none; stroke:rgb(${BONE} / .16); stroke-width:4; stroke-linecap:butt; }
.orr-svg .con-sector__fill { fill:none; stroke:rgb(${WARM}); stroke-width:4; stroke-linecap:butt; transition:stroke-dasharray .6s var(--dp-ease-out, ease-out); }
.orr-svg .con-sector__bloom { fill:none; stroke:rgb(${WARM}); stroke-width:13; opacity:.18; stroke-linecap:butt; }
.orr-svg text.con-sector__name { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:max(12px, var(--con-rim-px, 10px)); letter-spacing:.08em;
  text-transform:uppercase; fill:rgb(${BONE} / .74); }
.orr-svg text.con-sector__name tspan.con-sector__count { fill:rgb(${WARM}); letter-spacing:.1em; }
.orr-svg text.con-tier { font-family:var(--dp-face-label, "Archivo"); font-stretch:100%; font-weight:600; font-size:max(12px, var(--con-tier-px, 9.5px)); letter-spacing:.06em;
  fill:rgb(${BONE} / .6); text-anchor:middle; dominant-baseline:central; }
.orr-svg .con-spoke { stroke:rgb(${BONE} / .16); stroke-width:1; stroke-dasharray:1 4; }
.orr-svg .con-core__track { fill:none; stroke:rgb(${BONE} / .16); stroke-width:5; }
.orr-svg .con-core__fill { fill:none; stroke:rgb(${WARM}); stroke-width:5; stroke-linecap:butt; }
.orr-svg .con-core__bloom { fill:none; stroke:rgb(${WARM}); stroke-width:14; opacity:.16; }
.orr-svg .con-core__ticks { stroke:rgb(${BONE} / .28); stroke-width:1; }
.orr-svg .con-drift { fill:none; stroke:rgb(${BONE} / .14); stroke-width:1; }

/* beams: a prerequisite as a line of light, with weight even while dark */
.orr-svg .con-beam__core { fill:none; stroke:rgb(${BONE} / .44); stroke-width:1.4; stroke-linecap:round; }
.orr-svg .con-beam__bloom { fill:none; stroke:rgb(${WARM}); stroke-width:4; opacity:.12; stroke-linecap:round; }
.orr-svg .con-beam__need { fill:none; stroke:rgb(${BONE} / .7); stroke-width:1.6; stroke-dasharray:5 5; stroke-linecap:butt; opacity:0; }
.orr-svg .con-beam[data-state="open"] .con-beam__core { stroke:rgb(${BONE} / .58); stroke-width:2; }
.orr-svg .con-beam[data-state="open"] .con-beam__bloom { opacity:.14; stroke-width:6; }
.orr-svg .con-beam[data-state="lit"] .con-beam__core { stroke:rgb(${WARM} / .95); stroke-width:2.2; }
.orr-svg .con-beam[data-state="lit"] .con-beam__bloom { opacity:.26; stroke-width:9; }
/* the chosen star's path: what you own lit full, what you still need dashed, light flowing toward the star */
.orr-svg .con-beam.is-path[data-state="lit"] .con-beam__core { stroke:rgb(255 251 242); stroke-width:2.6; }
.orr-svg .con-beam.is-path[data-state="lit"] .con-beam__bloom { opacity:.34; stroke-width:10; }
.orr-svg .con-beam.is-path:not([data-state="lit"]) .con-beam__core { opacity:0; }
.orr-svg .con-beam.is-path:not([data-state="lit"]) .con-beam__need { opacity:1; }
.orr-svg .con-beam.is-path:not([data-state="lit"]) .con-beam__bloom { opacity:.12; stroke-width:6; }
/* the sweep: a hot head, an ice tail behind it, the link lit behind the head and at rest ahead of it */
.orr-svg .con-beam__fill { fill:none; stroke:rgb(255 251 242); stroke-width:2.4; stroke-linecap:round; stroke-dasharray:1 2; stroke-dashoffset:1; opacity:0; }
.orr-svg .con-beam__fillbloom { fill:none; stroke:rgb(${WARM}); stroke-width:10; stroke-linecap:round; stroke-dasharray:1 2; stroke-dashoffset:1; opacity:0; }
.orr-svg .con-beam__tail { fill:none; stroke:var(--dp-ice, #8fcbff); stroke-width:3.4; stroke-linecap:round; stroke-dasharray:var(--con-tl, .2) 3; opacity:0; }
.orr-svg .con-beam__tail2 { fill:none; stroke:var(--dp-ice, #8fcbff); stroke-width:6; stroke-linecap:round; stroke-dasharray:calc(var(--con-tl, .2) * .5) 3; opacity:0; }
.orr-svg .con-beam__head { fill:none; stroke:rgb(255 253 247); stroke-width:6; stroke-linecap:round; stroke-dasharray:.0001 3; opacity:0; }
.orr-svg .con-beam__headbloom { fill:none; stroke:rgb(255 253 247); stroke-width:16; stroke-linecap:round; stroke-dasharray:.0001 3; opacity:0; }
.orr-svg .con-beam.is-sweep .con-beam__core, .orr-svg .con-beam.is-sweep .con-beam__need { opacity:0; }
.orr-svg .con-beam.is-sweep .con-beam__bloom { opacity:.1; stroke-width:6; }
.orr-svg .con-beam.is-sweep .con-beam__fill { animation:con-fill var(--con-sd, 600ms) cubic-bezier(.35, 0, .45, 1) both; animation-delay:var(--con-d, 0ms); }
.orr-svg .con-beam.is-sweep .con-beam__fillbloom { animation:con-fillbloom var(--con-sd, 600ms) cubic-bezier(.35, 0, .45, 1) both; animation-delay:var(--con-d, 0ms); }
.orr-svg .con-beam.is-sweep .con-beam__head, .orr-svg .con-beam.is-sweep .con-beam__headbloom { animation:con-head var(--con-sd, 600ms) cubic-bezier(.35, 0, .45, 1) both; animation-delay:var(--con-d, 0ms); }
.orr-svg .con-beam.is-sweep .con-beam__headbloom { animation-name:con-headbloom; }
.orr-svg .con-beam.is-sweep .con-beam__tail { animation:con-tail var(--con-sd, 600ms) cubic-bezier(.35, 0, .45, 1) both; animation-delay:var(--con-d, 0ms); }
.orr-svg .con-beam.is-sweep .con-beam__tail2 { animation:con-tail2 var(--con-sd, 600ms) cubic-bezier(.35, 0, .45, 1) both; animation-delay:var(--con-d, 0ms); }
/* a link that leads on to an open star keeps the open look once the sweep has passed */
.orr-svg .con-beam.is-sweep.is-onward .con-beam__fill { animation-name:con-fill-onward; }
.orr-svg .con-beam.is-sweep.is-trace .con-beam__fill, .orr-svg .con-beam.is-sweep.is-trace .con-beam__fillbloom { animation:none; opacity:0; }
.orr-svg .con-beam.is-sweep.is-trace .con-beam__need { opacity:1; }
.orr-svg .con-beam.is-sweep.is-trace .con-beam__bloom { opacity:.12; }
@keyframes con-fill { 0% { opacity:1; stroke-dashoffset:1; } 100% { opacity:1; stroke-dashoffset:0; } }
@keyframes con-fill-onward { 0% { opacity:1; stroke-dashoffset:1; } 80% { opacity:1; stroke-dashoffset:.2; } 100% { opacity:.35; stroke-dashoffset:0; } }
@keyframes con-fillbloom { 0% { opacity:.3; stroke-dashoffset:1; } 100% { opacity:.3; stroke-dashoffset:0; } }
@keyframes con-head { 0% { opacity:1; stroke-dashoffset:0; } 96% { opacity:1; } 100% { opacity:0; stroke-dashoffset:-1; } }
@keyframes con-headbloom { 0% { opacity:.35; stroke-dashoffset:0; } 96% { opacity:.35; } 100% { opacity:0; stroke-dashoffset:-1; } }
@keyframes con-tail { 0% { opacity:.75; stroke-dashoffset:var(--con-tl, .2); } 100% { opacity:0; stroke-dashoffset:calc(var(--con-tl, .2) - 1); } }
@keyframes con-tail2 { 0% { opacity:.3; stroke-dashoffset:calc(var(--con-tl, .2) * .5); } 100% { opacity:0; stroke-dashoffset:calc(var(--con-tl, .2) * .5 - 1); } }
.orr-svg .con-pulse { fill:var(--dp-ice, #8fcbff); }
.orr-svg .con-pulse-bloom { fill:var(--dp-ice, #8fcbff); opacity:.28; }

/* stars: every star a body -- a dark disc with its unlock's glyph -- and the light says the state */
.orr-svg .con-star__halo { opacity:0; transform-box:fill-box; transform-origin:center; }
.orr-svg .con-star__disc { fill:rgb(44 43 40); stroke:rgb(${BONE} / .56); stroke-width:2; transform-box:fill-box; transform-origin:center; }
.orr-svg .con-star__rim { fill:none; stroke:rgb(${BONE} / .31); stroke-width:10; }
.orr-svg .con-star:not([data-state="locked"]) .con-star__rim { opacity:0; }
.orr-svg .con-star__glyph { color:rgb(${BONE} / .66); }
.orr-svg .con-star__glyph .accent { fill:currentColor; }
.orr-svg .con-star__need { fill:none; stroke:rgb(${BONE} / .85); stroke-width:1.5; opacity:0; }
.orr-svg .con-star.is-need .con-star__need { opacity:1; }
.orr-svg .con-star__art { transform-box:fill-box; transform-origin:center; opacity:0; transform:scale(.5); }
.orr-svg .con-star[data-state="available"] .con-star__art { opacity:.95; transform:scale(.78); }
.orr-svg .con-star[data-state="available"] .con-star__disc { fill:rgb(5 7 10 / .94); stroke:rgb(${WARM}); stroke-width:2; }
.orr-svg .con-star[data-state="available"] .con-star__glyph { color:rgb(${WARM}); }
.orr-svg .con-star[data-state="available"] .con-star__halo { opacity:.26; }
.orr-svg .con-star[data-state="available"].is-ready .con-star__halo { opacity:.34; animation:con-breathe 3.4s ease-in-out infinite; }
@keyframes con-breathe { 0%, 100% { opacity:.24; } 50% { opacity:.48; } }
.orr-svg .con-star[data-state="researched"] .con-star__art { opacity:1; transform:none; }
.orr-svg .con-star[data-state="researched"] .con-star__disc, .orr-svg .con-star[data-state="researched"] .con-star__glyph { opacity:0; }
.orr-svg .con-star[data-state="researched"] .con-star__halo { opacity:.55; }
.orr-svg .con-star.is-hot[data-state="locked"] .con-star__disc { stroke:rgb(${WARM} / .8); }
.orr-svg .con-star.is-hot[data-state="locked"] .con-star__glyph { color:rgb(${WARM} / .78); }
.orr-svg .con-star.is-hot .con-star__halo { opacity:.42; }
/* the unlock beat: the star ignites (open -> researched), the stars it opens wake (locked -> open) */
.orr-svg .con-star.is-igniting .con-star__art { animation:con-ignite-art 760ms cubic-bezier(.3, 1.4, .5, 1) both; animation-delay:var(--con-ig, 0ms); }
.orr-svg .con-star.is-igniting .con-star__halo { animation:con-ignite-halo 900ms ease-out both; animation-delay:var(--con-ig, 0ms); }
.orr-svg .con-star.is-igniting .con-star__disc { animation:con-ignite-disc 420ms ease-in both; animation-delay:var(--con-ig, 0ms); }
.orr-svg .con-star.is-igniting .con-star__glyph { animation:con-ignite-glyph 420ms ease-in both; animation-delay:var(--con-ig, 0ms); }
@keyframes con-ignite-art { 0% { opacity:.95; transform:scale(.78); } 45% { opacity:1; transform:scale(1.35); } 100% { opacity:1; transform:none; } }
@keyframes con-ignite-halo { 0% { opacity:.3; transform:scale(.6); } 30% { opacity:1; transform:scale(1.6); } 100% { opacity:.55; transform:none; } }
@keyframes con-ignite-disc { 0% { opacity:1; transform:scale(1); fill:rgb(5 7 10 / .94); stroke:rgb(${WARM}); stroke-width:2; } 100% { opacity:0; transform:scale(1.35); stroke:rgb(${WARM}); stroke-width:2; } }
@keyframes con-ignite-glyph { 0% { opacity:1; color:rgb(${WARM}); } 100% { opacity:0; color:rgb(${WARM}); } }
.orr-svg .con-star.is-waking .con-star__art { animation:con-wake-art 520ms cubic-bezier(.3, 1.3, .5, 1) both; animation-delay:var(--con-wk, 0ms); }
.orr-svg .con-star.is-waking .con-star__disc { animation:con-wake-disc 520ms ease-out both; animation-delay:var(--con-wk, 0ms); }
.orr-svg .con-star.is-waking .con-star__glyph { animation:con-wake-glyph 520ms ease-out both; animation-delay:var(--con-wk, 0ms); }
@keyframes con-wake-art { 0% { opacity:0; transform:scale(.4); } 60% { opacity:1; transform:scale(.95); } 100% { opacity:.95; transform:scale(.78); } }
@keyframes con-wake-disc { 0% { fill:rgb(44 43 40); stroke:rgb(${BONE} / .56); stroke-width:2; } 100% { fill:rgb(5 7 10 / .94); stroke:rgb(${WARM}); stroke-width:2; } }
@keyframes con-wake-glyph { 0% { color:rgb(${BONE} / .66); } 100% { color:rgb(${WARM}); } }
.orr-svg .con-star.is-waking .con-star__rim { animation:con-wake-rim 520ms ease-out both; animation-delay:var(--con-wk, 0ms); }
@keyframes con-wake-rim { 0% { opacity:1; } 100% { opacity:0; } }
.orr-svg .con-star.is-flare .con-star__halo { animation:con-ignite-halo 900ms ease-out both; }

/* the chosen star: a bone reticle; the Hand is the only amber */
.orr-svg .con-reticle path { fill:none; stroke:rgb(${WARM}); stroke-width:2; stroke-linecap:butt; }
.orr-svg .con-reticle circle { fill:none; stroke:rgb(${WARM} / .4); stroke-width:1.5; }
.orr-svg .con-reticle.is-snap > g { animation:con-snap 360ms cubic-bezier(.34, 1.36, .64, 1) both; transform-box:fill-box; transform-origin:center; }
@keyframes con-snap { from { opacity:0; transform:scale(1.7) rotate(-30deg); } to { opacity:1; transform:none; } }
.orr-svg .con-hand__arm { fill:none; stroke:var(--dp-hand, #f2b950); stroke-width:2.2; stroke-linecap:round; }
.orr-svg .con-hand__bloom { fill:none; stroke:var(--dp-hand, #f2b950); stroke-width:9; opacity:.24; stroke-linecap:round; }
.orr-svg .con-hand__tip { fill:none; stroke:var(--dp-hand, #f2b950); stroke-width:2.2; stroke-linejoin:miter; }
.orr-svg .con-hand__pulse { fill:none; stroke:var(--dp-hand-hot, #ffd98c); stroke-width:4.5; stroke-linecap:round; stroke-dasharray:.14 3; stroke-dashoffset:.14; opacity:0; }
.orr-svg .con-hand.is-pulse .con-hand__pulse { animation:con-hand-pulse 460ms cubic-bezier(.4, 0, .6, 1) both; }
@keyframes con-hand-pulse { 0% { opacity:1; stroke-dashoffset:.14; } 90% { opacity:1; } 100% { opacity:0; stroke-dashoffset:-1; } }
.orr-svg .con-hand__hub { fill:var(--dp-hand, #f2b950); }
.orr-svg .con-hand__hubring { fill:rgb(5 7 10); stroke:rgb(${WARM}); stroke-width:1.3; }
.orr-svg .con-hand__pin { fill:rgb(255 244 214); }

/* arrival: the orbits draw from the rim inward, the stars light, the beams draw after them */
.con-sky.is-arriving .con-orbit, .con-sky.is-arriving .con-orbit__band, .con-sky.is-arriving .con-sector__track { stroke-dasharray:1 1; stroke-dashoffset:1; animation:con-draw 620ms var(--dp-ease-out, ease-out) forwards; animation-delay:var(--con-d, 0ms); }
.con-sky.is-arriving .con-beam__core { stroke-dasharray:1 1; stroke-dashoffset:1; animation:con-draw 520ms var(--dp-ease-out, ease-out) forwards; animation-delay:var(--con-d, 0ms); }
.con-sky.is-arriving .con-star, .con-sky.is-arriving .con-label-in { opacity:0; animation:con-in 380ms var(--dp-ease-out, ease-out) forwards; animation-delay:var(--con-d, 0ms); }
/* a name the chosen star's label covers stays out of the arrival: the fade's fill beat .is-covered and lit it over its neighbour */
.con-sky.is-arriving .con-label-in.is-covered { animation:none; opacity:0; }
.con-sky.is-arriving .con-rimwords { opacity:0; animation:con-in 420ms var(--dp-ease-out, ease-out) 420ms forwards; }
@keyframes con-draw { to { stroke-dashoffset:0; } }
@keyframes con-in { to { opacity:1; } }
.orr-svg .con-rimdrift { transform-box:view-box; animation:orr-drift 1400s linear infinite; }

/* the stars as controls: a hit disc on the star, the label beside it */
.con-star-btn { position:absolute; width:var(--con-btn, 30px); height:var(--con-btn, 30px); margin:calc(var(--con-btn, 30px) / -2) 0 0 calc(var(--con-btn, 30px) / -2); padding:0; border:0 !important; background:none !important; box-shadow:none !important;
  cursor:pointer; pointer-events:auto; color:inherit; font:inherit; outline:none !important; min-width:0 !important; min-height:0 !important;
  border-radius:50% !important; }
.con-star-btn::before { content:""; position:absolute; left:50%; top:50%; width:var(--con-focus, 30px); height:var(--con-focus, 30px); margin:calc(var(--con-focus, 30px) / -2) 0 0 calc(var(--con-focus, 30px) / -2);
  border-radius:50% !important; box-shadow:0 0 0 1px rgb(${WARM} / 0); transition:box-shadow .16s linear; pointer-events:none; }
.con-star-btn:focus-visible::before, html.sf-gamepad-focus .con-star-btn:focus::before { box-shadow:0 0 0 1.5px rgb(${WARM} / .95), 0 0 0 5px rgb(${WARM} / .14); }
.con-star-btn::after { content:none !important; }
.con-label { position:absolute; display:block; box-sizing:border-box; white-space:nowrap; pointer-events:auto; cursor:pointer; line-height:1; isolation:isolate;
  text-shadow:0 0 2px rgb(4 6 9), 0 0 4px rgb(4 6 9), 0 0 8px rgb(4 6 9 / .9); }
/* every name stands on its own plate (the medal orrery's rule, constellationMedals.js): the links and orbits it
   crosses are covered by one clean edge. The dial is not masked round the words. A mask cut in the words' own
   shape left ragged bites and tick fragments beside every name, and went on cutting under names that were
   hidden. Labels stand at least 8 px apart (solveLabels), so no plate ever covers a neighbour's words. */
.con-label::before { content:""; position:absolute; z-index:-1; inset:-${PLATE_Y}px -${PLATE_X}px; border-radius:2px; pointer-events:none; background:rgb(4 6 9 / .93); }
.con-label.is-w, .con-label.is-nw, .con-label.is-sw { text-align:right; }
.con-label.is-n, .con-label.is-s { text-align:center; }
.con-label.is-dropped { display:none; }
.con-sky.is-fontwait .con-label { visibility:hidden; }
.orr-svg .con-leader { fill:none; stroke:rgb(${BONE} / .62); stroke-width:1.3; stroke-linecap:round; }
.con-sky.is-fontwait .con-leaders { visibility:hidden; }
.con-label.is-covered { opacity:.3; transition:opacity .2s linear; }
.con-label.is-covered { opacity:0; }
.con-star-btn:is(:hover, :focus-visible) > .con-label.is-under-hand { opacity:1; }
.con-label__name { display:block; font-family:var(--dp-face-read, "Instrument Sans"), "Instrument Sans", system-ui, sans-serif; font-weight:500; font-size:var(--con-px, 13px);
  line-height:var(--con-lh, 16px); letter-spacing:.005em; color:rgb(${BONE} / .7); text-transform:none; }
.con-label__cost { display:block; margin-top:2px; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:max(12px, var(--con-cost-px, 10.5px)); line-height:1.2;
  letter-spacing:.1em; text-transform:uppercase; color:rgb(${BONE} / .6); font-variant-numeric:tabular-nums; }
.con-star-btn[data-state="available"] .con-label__name { color:rgb(${WARM} / .96); }
.con-star-btn[data-state="available"].is-ready .con-label__cost { color:var(--dp-phos, #dfeeff); }
.con-star-btn[data-state="researched"] .con-label__name { color:rgb(${WARM}); }
.con-star-btn:is(:hover, :focus-visible, .is-chosen) .con-label__name { color:rgb(255 252 245); }
.con-star-btn.is-chosen .con-label__name { font-weight:600; }
/* a label with no place of its own at rest shows over a pool of shade when its star is hovered, focused or chosen */
.con-star-btn:is(:hover, :focus-visible, .is-chosen) > .con-label.is-dropped { display:block; z-index:3; }
.con-label.is-dropped::before { content:""; position:absolute; z-index:-1; inset:-10px -16px; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .92), rgb(4 6 9 / .7) 60%, rgb(4 6 9 / 0)); }
.con-star-btn:is(:hover, :focus-visible, .is-chosen) { z-index:2; }

/* Keep the label solver's measured bounds. Only the paint and the small
   corner brackets track focus. The action and its price stay put. */
@media (forced-colors:none) {
  .con-star-btn:is(:focus-visible,:hover,.is-chosen) .con-label::before {
    background:#0a0e13; box-shadow:inset 0 -2px #f7b83d;
  }
  .con-star-btn.is-chosen .con-label__name { color:#ffce68; }
  html:not(.sf-reduce-motion,.sf-reduce-flash) .con-research {
    & .con-star-btn:is(:focus-visible,:hover) .con-label::before {
      animation:con-label-index 170ms cubic-bezier(.17,.84,.3,1);
    }
    & .con-star-btn:is(:focus-visible,:hover)::after {
      content:"" !important; position:absolute; inset:0; pointer-events:none;
      background:linear-gradient(#ffca5e 0 0) top left / 7px 2px no-repeat,
        linear-gradient(#ffca5e 0 0) top left / 2px 7px no-repeat,
        linear-gradient(#ffca5e 0 0) bottom right / 7px 2px no-repeat,
        linear-gradient(#ffca5e 0 0) bottom right / 2px 7px no-repeat;
      animation:con-bracket 230ms ease-out;
    }
    & .con-dossier__poster { transform-origin:left bottom; animation:con-poster 235ms cubic-bezier(.2,1.4,.32,1); }
    & .con-dossier__kicker { animation:con-index 175ms ease-out; }
    & .con-row__art { transition:scale 160ms ease-out; }
    & .con-row:is(:hover,:focus-visible) .con-row__art { scale:1.08; }
  }
}
@keyframes con-label-index { from { scale:.8 1; } }
@keyframes con-bracket { from { scale:1.42; rotate:-14deg; } 65% { scale:.91; } to { scale:1; rotate:0deg; } }
@keyframes con-poster { from { scale:.9; rotate:-5deg; } to { scale:1; rotate:0deg; } }
@keyframes con-index { from { translate:8px 0; } }

html.sf-reduce-motion .con-sky.is-arriving * { animation:none !important; }
html.sf-reduce-motion .orr-svg .con-star .con-star__halo { animation:none !important; }
html.sf-reduce-motion .orr-svg .con-rimdrift, html.sf-reduce-motion .orr-svg .con-pulse, html.sf-reduce-motion .orr-svg .con-pulse-bloom { animation:none; display:none; }
html.sf-reduce-motion .orr-svg .con-beam.is-sweep *, html.sf-reduce-motion .orr-svg .con-reticle.is-snap > g,
html.sf-reduce-motion .orr-svg .con-star.is-igniting *, html.sf-reduce-motion .orr-svg .con-star.is-waking *, html.sf-reduce-motion .orr-svg .con-hand.is-pulse * { animation:none !important; }
@media (forced-colors:active) {
  .con-sky::before { display:none; }
  .orr-svg .con-star__disc, .orr-svg .con-beam__core, .orr-svg .con-orbit { stroke:CanvasText; }
  .orr-svg .con-hand__arm, .orr-svg .con-hand__tip { stroke:Highlight; }
  .con-label__name, .con-label__cost { color:CanvasText !important; forced-color-adjust:none; }
}
`;

/** Prerequisite depth: the longest chain of prerequisites under a node (0 for a root). */
export function constellationDepths(nodes) {
  const byId = new Map();
  for (const n of nodes || []) if (n && n.id) byId.set(n.id, n);
  const memo = new Map();
  const walk = (id, seen) => {
    if (memo.has(id)) return memo.get(id);
    const n = byId.get(id);
    const pre = n && Array.isArray(n.prereqs) ? n.prereqs.filter((p) => byId.has(p)) : [];
    if (!pre.length || seen.has(id)) return 0;
    seen.add(id);
    let d = 0;
    for (const p of pre) d = Math.max(d, walk(p, seen) + 1);
    seen.delete(id);
    memo.set(id, d);
    return d;
  };
  const out = {};
  for (const id of byId.keys()) out[id] = walk(id, new Set());
  return out;
}

/**
 * Slots across each branch's sector, by the barycentre heuristic: a child sits under the mean of its
 * parents, a parent over the mean of its children, one slot apart at least, inside the branch's width.
 */
function assignSlots(nodes, branchOf, depth, maxDepth, branchIds) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rows = new Map();
  for (const b of branchIds) rows.set(b, Array.from({ length: maxDepth + 1 }, () => []));
  for (const n of nodes) rows.get(branchOf(n))[depth[n.id]].push(n.id);
  const parents = new Map();
  const kids = new Map();
  for (const n of nodes) {
    const pre = (n.prereqs || []).filter((p) => byId.has(p));
    parents.set(n.id, pre);
    for (const p of pre) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n.id); }
  }
  const width = new Map();
  const slot = {};
  for (const b of branchIds) {
    const w = Math.max(1, ...rows.get(b).map((r) => r.length));
    width.set(b, w);
    for (const r of rows.get(b)) r.forEach((id, i) => { slot[id] = (i + 0.5) * (w / r.length) - 0.5; });
  }
  const place = (ids, want, w) => {
    if (!ids.length) return;
    const order = ids.map((id, i) => ({ id, x: want(id), i })).sort((a, b) => (a.x - b.x) || (a.i - b.i));
    for (let i = 0; i < order.length; i += 1) order[i].x = Math.max(order[i].x, i === 0 ? 0 : order[i - 1].x + 1);
    for (let i = order.length - 1; i >= 0; i -= 1) order[i].x = Math.min(order[i].x, i === order.length - 1 ? w - 1 : order[i + 1].x - 1);
    for (const o of order) slot[o.id] = o.x;
    ids.splice(0, ids.length, ...order.map((o) => o.id));
  };
  const mean = (list, own) => (list.length ? list.reduce((s, id) => s + slot[id], 0) / list.length : own);
  const same = (b) => (id) => branchOf(byId.get(id)) === b;
  for (let it = 0; it < 8; it += 1) {
    for (const b of branchIds) {
      const R = rows.get(b);
      const w = width.get(b);
      for (let d = 1; d <= maxDepth; d += 1) place(R[d], (id) => mean(parents.get(id).filter(same(b)), slot[id]), w);
      for (let d = maxDepth - 1; d >= 0; d -= 1) place(R[d], (id) => (slot[id] + mean((kids.get(id) || []).filter(same(b)), slot[id])) / 2, w);
    }
  }
  return { rows, width, slot };
}

/**
 * The dial's geometry for a host of W x H: the centre, the outer radius, one orbit per tier, a sector
 * per branch (clockwise from the tier spoke at the top, in the order given) and every star's place.
 * `labelOut` is how far a label may stand outside the outermost orbit at the sides.
 */
export function layoutConstellation(nodes, branches, { width: W, height: H, labelOut = 140, rimOut = 34, avoid = [], outward = false } = {}) {
  const list = (nodes || []).filter((n) => n && n.id);
  if (!list.length || !(W > 0) || !(H > 0)) return null;
  const branchIds = [];
  for (const b of branches || []) if (b && b.id && !branchIds.includes(b.id)) branchIds.push(b.id);
  const fallback = branchIds[branchIds.length - 1] || 'other';
  if (!branchIds.length) branchIds.push(fallback);
  const branchOf = (n) => (n && branchIds.includes(n.branch) ? n.branch : fallback);
  const depth = constellationDepths(list);
  const maxDepth = Math.max(1, ...Object.values(depth));
  const { rows, width, slot } = assignSlots(list, branchOf, depth, maxDepth, branchIds);
  // Roots on the outermost orbit falling inward (Research), or — `outward` — roots at the core
  // climbing out to the rim (the Pilot Tree: the capstone stands at the rim).
  const rn = Array.from({ length: maxDepth + 1 }, (_, d) => (outward
    ? R_MIN + (d * (1 - R_MIN)) / maxDepth
    : 1 - (d * (1 - R_MIN)) / maxDepth));
  const used = branchIds.filter((b) => rows.get(b).some((r) => r.length));
  const avail = 360 - TOP_GAP - SECTOR_GAP * Math.max(0, used.length - 1);
  // each branch's sector, sized by what its most crowded orbit asks (stars over that orbit's radius)
  const sectorsFor = (rel) => {
    const need = new Map();
    for (const b of used) need.set(b, Math.max(1.6, ...rows.get(b).map((r, d) => r.length / rel[d])));
    const total = used.reduce((s, b) => s + need.get(b), 0);
    const out = [];
    let a = TOP_GAP / 2;
    for (const b of used) {
      const span = (avail * need.get(b)) / total;
      const meta = (branches || []).find((x) => x && x.id === b) || { id: b, label: b };
      out.push({ id: b, label: meta.label || b, a0: a, a1: a + span, ids: rows.get(b).flat() });
      a += span + SECTOR_GAP;
    }
    return out;
  };
  // the radius: the height bounds it (the rim words stand outside the outer orbit), and the labels at
  // the sides need their room
  // the radius: the height bounds it (the rim words stand outside the outer orbit), the labels at the
  // sides need their room, and the dial stands clear of anything it must avoid (the screen's title);
  // the centre slides to wherever the dial can be largest
  const edge = rimOut + 26;
  const distTo = (x, y, r) => Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
  const fit = (x, y) => Math.min(y - edge, H - y - edge, x - labelOut, W - x - labelOut,
    ...avoid.map((r) => distTo(x, y, r) - rimOut - 10));
  let cx = W / 2;
  let cy = H / 2;
  let R = fit(cx, cy);
  for (let x = W * 0.38; x <= W * 0.64; x += 4) {
    for (let y = H * 0.44; y <= H * 0.58; y += 4) {
      const r = fit(x, y);
      if (r > R + 0.5) { R = r; cx = x; cy = y; }
    }
  }
  R = Math.max(40, R);
  // The orbits by what they carry. Evenly spaced orbits put the Pilot Tree's 23 roots on its innermost
  // circle, 35 px round on a phone, so its stars stood 8-10 px apart, piled over each other. Each orbit
  // now stands far enough out to hold its stars a pitch apart, and a pitch outside the orbit within it;
  // the even spacing stays wherever it already holds them apart (a roomy desktop dial keeps its look).
  // When the dial cannot hold them at full size, the pitch (and the discs with it) gives way first,
  // never the outer orbit.
  const body0 = Math.max(12, Math.min(18, R / 26));
  const count = rn.map((_, d) => used.reduce((s, b) => s + rows.get(b)[d].length, 0));
  const inOrder = rn.map((_, d) => d).sort((p, q) => rn[p] - rn[q]);
  const frac = avail / 360;
  const radiiFor = (P) => {
    const r = rn.map((k) => R * k);
    let prev = 0;
    inOrder.forEach((d, i) => {
      r[d] = Math.max(R * rn[d], (count[d] * P) / (2 * Math.PI * frac), prev + P, i === 0 ? P * 1.5 : 0);
      prev = r[d];
    });
    return r;
  };
  const outerOf = (r) => Math.max(...r);
  let pitch = 2 * body0 + 4;
  let radii = radiiFor(pitch);
  if (outerOf(radii) > R + 0.01) {
    let lo = 8;
    let hi = pitch;
    for (let i = 0; i < 20; i += 1) { const mid = (lo + hi) / 2; if (outerOf(radiiFor(mid)) <= R) lo = mid; else hi = mid; }
    pitch = lo;
    radii = radiiFor(pitch);
    const over = outerOf(radii);
    if (over > R) radii = radii.map((r) => (r * R) / over);
  }
  const sectors = sectorsFor(radii.map((r) => r / R));
  const stars = {};
  for (const s of sectors) {
    const w = width.get(s.id);
    for (const id of s.ids) {
      const d = depth[id];
      const t = (slot[id] + 0.5) / w;
      const bearing = s.a0 + t * (s.a1 - s.a0);
      const [x, y] = polar(cx, cy, radii[d], bearing);
      stars[id] = { id, x, y, r: radii[d], bearing, depth: d, branch: s.id };
    }
  }
  // the discs take the room the layout left them, a 3 px seam between the nearest two (24-36 px where it allows)
  // and each star keeps its own nearest distance (`near`), so its collar and glow can fill the room it has
  const all = Object.values(stars);
  let gap = Infinity;
  for (const s of all) s.near = Infinity;
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
      if (d < gap) gap = d;
      if (d < all[i].near) all[i].near = d;
      if (d < all[j].near) all[j].near = d;
    }
  }
  const bodyR = Math.max(5, Math.min(body0, Number.isFinite(gap) ? (gap - 3) / 2 : body0));
  return { W, H, cx, cy, R, radii, maxDepth, sectors, stars, depth, bodyR, gap };
}

/**
 * A transfer orbit from one star to another: radius and bearing interpolated together (the bearing
 * eased, so the beam leaves its parent heading inward and arrives in its child the same way), the short
 * way round, trimmed clear of both stars. Returns points in host px.
 */
export function transferPoints(cx, cy, from, to, trim = 0) {
  let da = to.bearing - from.bearing;
  while (da > 180) da -= 360;
  while (da < -180) da += 360;
  const arc = Math.abs(da) * (Math.PI / 180) * ((from.r + to.r) / 2);
  const n = Math.max(2, Math.min(64, Math.ceil(arc / 7) + 2));
  const ease = (t) => t * t * (3 - 2 * t);
  const raw = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    raw.push(polar(cx, cy, from.r + (to.r - from.r) * t, from.bearing + da * ease(t)));
  }
  const clear = (p, s) => Math.hypot(p[0] - s.x, p[1] - s.y) >= trim;
  let a = 0;
  while (a < raw.length - 1 && !clear(raw[a], from)) a += 1;
  let b = raw.length - 1;
  while (b > a && !clear(raw[b], to)) b -= 1;
  const pts = raw.slice(a, b + 1);
  // land the ends on the trim circle exactly, so every beam stops the same distance from its star
  const land = (p, q, s) => {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const lo = 0;
    let hi = 1;
    let t = lo;
    for (let k = 0; k < 18; k += 1) {
      const m = (t + hi) / 2;
      if (Math.hypot(p[0] + dx * m - s.x, p[1] + dy * m - s.y) >= trim) hi = m; else t = m;
    }
    return [p[0] + dx * hi, p[1] + dy * hi];
  };
  if (a > 0 && pts.length) pts.unshift(land(raw[a - 1], raw[a], from));
  if (b < raw.length - 1 && pts.length) pts.push(land(raw[b + 1], raw[b], to));
  return pts;
}

/* ---- the label solver ---------------------------------------------------------------------------- */

const DIRS = [
  { k: 'e', x: 1, y: 0 }, { k: 'se', x: 0.72, y: 0.72 }, { k: 's', x: 0, y: 1 }, { k: 'sw', x: -0.72, y: 0.72 },
  { k: 'w', x: -1, y: 0 }, { k: 'nw', x: -0.72, y: -0.72 }, { k: 'n', x: 0, y: -1 }, { k: 'ne', x: 0.72, y: -0.72 },
];

function rectFor(star, dir, box, gap) {
  const ax = star.x + dir.x * gap;
  const ay = star.y + dir.y * gap;
  let x;
  let y;
  if (dir.x > 0.3) x = ax; else if (dir.x < -0.3) x = ax - box.w; else x = ax - box.w / 2;
  if (dir.y > 0.3) y = ay; else if (dir.y < -0.3) y = ay - box.h; else y = star.y - box.nameH / 2;
  return { x, y, w: box.w, h: box.h };
}
// a line break inside a word of a spaced script (Latin, Cyrillic, Greek); CJK names break between characters
const SPACED = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}]/u;
const splitsWord = (a, b) => SPACED.test(String(a).slice(-1)) && SPACED.test(String(b).charAt(0));
const hit = (a, b, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
function discHits(rect, d) {
  const nx = Math.max(rect.x, Math.min(d.x, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(d.y, rect.y + rect.h));
  return (nx - d.x) ** 2 + (ny - d.y) ** 2 < d.r * d.r;
}
function segHits(rect, s) {
  const { x1, y1, x2, y2 } = s;
  const inside = (x, y) => x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h;
  if (inside(x1, y1) || inside(x2, y2)) return true;
  const cross = (ax, ay, bx, by, cx, cy, dx, dy) => {
    const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(den) < 1e-9) return false;
    const u = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
    const v = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1;
  };
  const { x, y, w, h } = rect;
  return cross(x1, y1, x2, y2, x, y, x + w, y) || cross(x1, y1, x2, y2, x + w, y, x + w, y + h)
    || cross(x1, y1, x2, y2, x, y + h, x + w, y + h) || cross(x1, y1, x2, y2, x, y, x, y + h);
}

/** How far a rect stands from a circle's edge (0 when it touches or overlaps it). */
function gapTo(rect, c) {
  const nx = Math.max(rect.x, Math.min(c.x, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(c.y, rect.y + rect.h));
  let g = Math.max(0, Math.hypot(nx - c.x, ny - c.y) - (c.r || 0));
  if (c.spike) {
    // a produced star's spikes (a plus, L each way) count as the star
    const L = c.spike;
    const seg = (x0, y0, x1, y1) => Math.hypot(Math.max(rect.x - x1, 0, x0 - (rect.x + rect.w)), Math.max(rect.y - y1, 0, y0 - (rect.y + rect.h)));
    g = Math.min(g, seg(c.x, c.y - L, c.x, c.y + L), seg(c.x - L, c.y, c.x + L, c.y));
  }
  return g;
}

/** How many places round its star a label could take before any other label is placed. */
function freePlaces(it, { discs = [], rects = [], points = [], bounds, pointSlack = 2 }) {
  let n = 0;
  const inBounds = (r) => !bounds || (r.x >= bounds.x && r.y >= bounds.y && r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h);
  for (const box of it.boxes) {
    for (const dir of DIRS) {
      const rect = rectFor(it.star, dir, box, it.gap);
      if (!inBounds(rect)) continue;
      if (discs.some((d) => d.id !== it.id && discHits(rect, d))) continue;
      if (rects.some((q) => hit(rect, q, 1))) continue;
      if (points.some((p) => p.x > rect.x - pointSlack && p.x < rect.x + rect.w + pointSlack && p.y > rect.y - pointSlack && p.y < rect.y + rect.h + pointSlack)) continue;
      n += 1;
    }
  }
  return n;
}

/**
 * Place every label it can. items: [{ id, star, boxes:[{w,h,nameH,lines}], gap }] in priority order.
 * Returns id -> { rect, dir, box, dropped } (a dropped label still carries a peek place).
 */
export function solveLabels(items, { discs = [], segs = [], rects = [], points = [], bounds, pointSlack = 2 }) {
  const placed = [];
  const out = {};
  const inBounds = (r) => !bounds || (r.x >= bounds.x && r.y >= bounds.y && r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h);
  // rim words are SVG text the DOM overlap probe cannot see: at the tight dial a 4px breathing
  // slack makes a label that would crowd an arc word fail its place, so the constellation
  // condenses instead; a roomy dial keeps the exact 2px slack it always had.
  const pointHit = (r) => points.some((p) => p.x > r.x - pointSlack && p.x < r.x + r.w + pointSlack && p.y > r.y - pointSlack && p.y < r.y + r.h + pointSlack);
  for (const it of items) {
    const s = it.star;
    const ox = s.ox || 0;
    const oy = s.oy || 0;
    const len = Math.hypot(ox, oy) || 1;
    const dirs = DIRS.map((d) => ({ ...d, rank: 1 - (d.x * ox + d.y * oy) / len })).sort((a, b) => a.rank - b.rank);
    let best = null;
    let peek = null;
    it.boxes.forEach((box, bi) => {
      for (const [gi, gap] of [it.gap, it.gap + 9, it.gap + 18].entries()) for (const dir of dirs) for (const sl of [0, 0.15, -0.15, 0.35, -0.35, 0.6, -0.6]) {
        const side = Math.abs(dir.y) < 0.3;
        const end = Math.abs(dir.x) < 0.3;
        if (sl && !side && !end) continue;
        const rect = rectFor(s, dir, box, gap);
        if (sl && side) rect.y += sl * box.nameH * 0.6;
        if (sl && end) rect.x += sl * box.w * 0.25;
        if (!inBounds(rect)) continue;
        if (it.dirMin != null && (dir.x * ox + dir.y * oy) / len < it.dirMin) continue;
        if (discs.some((d) => d.id !== it.id && discHits(rect, d))) continue;
        if (rects.some((q) => hit(rect, q, 1))) continue;
        if (pointHit(rect)) continue;
        // a lit link (w > 1) counts heavily, and its bloom with it: the rect grown by 4 px
        const grown = { x: rect.x - 4, y: rect.y - 4, w: rect.w + 8, h: rect.h + 8 };
        const crossings = segs.reduce((n, sg) => n + ((sg.w || 1) > 1 ? (segHits(grown, sg) ? sg.w : 0) : (segHits(rect, sg) ? 1 : 0)), 0);
        const score = crossings * 12 + dir.rank * 2 + bi * 3 + gi * 2.5 + Math.abs(sl) * 1.5;
        // at rest a name must read as its own: 20 px nearer its own body than any other
        let lead = false;
        let belongs = true;
        let m = Infinity;
        if (it.assoc) {
          const own = gapTo(rect, it.assoc.own);
          let other = Infinity;
          for (const o of it.assoc.others) other = Math.min(other, gapTo(rect, o));
          m = other - own;
          if (m < (it.assoc.margin || 20)) {
            belongs = false;
            lead = it.assoc.soft != null && m >= it.assoc.soft;
          }
        }
        const pscore = score + (belongs ? 0 : 60);
        if (!peek || pscore < peek.score) peek = { rect, dir, box, score: pscore };
        if (!belongs && !lead) continue;
        if (placed.some((p) => hit(rect, p, 8))) continue;
        // of the places that belong only by less than the rule, the one that belongs most
        const bscore = score + (lead ? 40 + Math.max(0, (it.assoc.margin || 20) - m) * 3 : 0);
        if (!best || bscore < best.score) best = { rect, dir, box, score: bscore, leader: lead };
      }
    });
    if (it.rest === false) out[it.id] = best ? { ...best, dropped: true } : peek ? { ...peek, dropped: true } : null;
    else if (best) { placed.push(best.rect); out[it.id] = { ...best, dropped: false }; }
    else if (peek) out[it.id] = { ...peek, dropped: true };
    else out[it.id] = null;
  }
  return out;
}

/* ---- the instrument ------------------------------------------------------------------------------ */

/**
 * @param {HTMLElement} host
 * @param {{ onPick?: (id: string, how: string) => void, measure?: (text: string, px: number, face: string) => number,
 *   wrap?: (text: string, maxW: number, px: number) => string[] }} [opts]
 */
export function createConstellation(host, { onPick = null, measure = null, wrap = null, avoid = null, outward = false } = {}) {
  const doc = host && host.ownerDocument ? host.ownerDocument : globalThis.document;
  const inert = { el: host, set() {}, choose() {}, focusChosen() {}, sweepInto() {}, relayout() {}, arrive() {}, setActive() {}, button: () => null, dispose() {} };
  if (!host || !doc || typeof doc.createElementNS !== 'function' || typeof host.getBoundingClientRect !== 'function') return inert;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
  host.classList.add('con-sky', 'is-off');
  const layer = svg('svg', { class: 'orr-svg con-sky__svg', 'aria-hidden': 'true', focusable: 'false' });
  const starLayer = doc.createElement('div');
  starLayer.className = 'con-sky__stars';
  starLayer.setAttribute('role', 'group');
  starLayer.setAttribute('aria-label', 'Research constellation');
  const world = doc.createElement('div');
  world.className = 'con-sky__world';
  const pool = doc.createElement('div');
  pool.className = 'con-sky__pool';
  world.append(pool, layer, starLayer);
  const lens = doc.createElement('div');
  lens.className = 'con-lens';
  lens.setAttribute('aria-hidden', 'true');
  const lensView = doc.createElement('div');
  lensView.className = 'con-lens__view';
  lens.appendChild(lensView);
  const lensCaption = doc.createElement('div');
  lensCaption.className = 'con-lens__read';
  const lensName = doc.createElement('span');
  lensName.className = 'con-lens__read-name';
  const lensSub = doc.createElement('span');
  lensSub.className = 'con-lens__read-sub';
  lensCaption.append(lensName, lensSub);
  lens.appendChild(lensCaption);
  host.append(world, lens);
  starLayer.addEventListener('keydown', (event) => {
    const from = event.target && event.target.closest ? event.target.closest('.con-star-btn') : null;
    if (!from) return;
    const next = starInDirection([...buttons.values()], from, event.key);
    if (!next) return;
    event.preventDefault();
    try { next.focus(); } catch (_) { /* focus is a nicety */ }
  });

  let data = null;
  let geo = null;
  let chosen = null;
  let buttons = new Map();
  let starNodes = new Map();
  let beamNodes = [];
  let sectorFills = new Map();
  let coreFill = null;
  let coreBloom = null;
  let reticle = null;
  let handArm = null;
  let handBloom = null;
  let handTip = null;
  let handPulse = null;
  let drawnKey = '';
  let measureSig = '';
  let avoidSig = '';
  /** An element's box as laid out (offsets, not the screen's entrance transforms), in page px. */
  const layoutBox = (el) => {
    let x = 0;
    let y = 0;
    for (let n = el; n; n = n.offsetParent) { x += n.offsetLeft || 0; y += n.offsetTop || 0; }
    return { x, y, w: el.offsetWidth || 0, h: el.offsetHeight || 0 };
  };
  /**
   * What the sky must stand clear of, in host px (the screen's title and its line). Elements are measured as
   * laid out, so a sky laid out while the screen is still arriving (a transform on the way in) lands where a
   * still screen would put it.
   */
  function avoidNow() {
    const out = [];
    if (typeof avoid !== 'function') return out;
    const hostBox = host.getBoundingClientRect();
    const hostLay = layoutBox(host);
    for (const r of avoid() || []) {
      if (r && typeof r.offsetWidth === 'number') {
        const b = layoutBox(r);
        if (b.w > 0 && b.h > 0) out.push({ x: b.x - hostLay.x - 12, y: b.y - hostLay.y - 10, w: b.w + 24, h: b.h + 20 });
      } else if (r && r.width > 0 && r.height > 0) out.push({ x: r.left - hostBox.left - 12, y: r.top - hostBox.top - 10, w: r.width + 24, h: r.height + 20 });
    }
    return out;
  }
  const sigOf = (rects) => rects.map((r) => [r.x, r.y, r.w, r.h].map((v) => Math.round(v / 4)).join(',')).join(';');
  let restoring = false;
  /** What the names measure now: a font landing only lays the dial out again if it changed them. */
  const measureNow = () => (data && data.nodes ? data.nodes.map((n) => Math.round(measureText(n.name, 13, 'read'))).join(',') : '');
  let frame = 0;
  let ro = null;
  let reach = 0;
  let bearing = 0;
  let arriveTimer = 0, aimTimer = 0;
  let active = true;
  let pendingArrive = false;
  /** a label shown over its neighbours (a peek) steps them back: id -> ids it covers */
  let covers = new Map();
  const hot = new Set();
  const paintHand = () => {
    if (!geo || !handArm) return;
    const { cx, cy } = geo;
    const r0 = 11;
    const r1 = Math.max(r0 + 4, reach);
    const d = `M ${round2(cx)} ${round2(cy - r0)} L ${round2(cx)} ${round2(cy - r1)}`;
    handArm.setAttribute('d', d);
    handBloom.setAttribute('d', d);
    if (handPulse) handPulse.setAttribute('d', d);
    handTip.setAttribute('d', `M ${round2(cx - 4.5)} ${round2(cy - r1 + 6)} L ${round2(cx)} ${round2(cy - r1 - 0.5)} L ${round2(cx + 4.5)} ${round2(cy - r1 + 6)}`);
    const g = handArm.parentNode;
    if (g) g.setAttribute('transform', `rotate(${round2(bearing)} ${round2(cx)} ${round2(cy)})`);
  };
  const angle = createSpring({ value: 0, preset: 'swing', onUpdate: (v) => { bearing = v; paintHand(); } });
  const length = createSpring({ value: 0, preset: 'settle', onUpdate: (v) => { reach = v; paintHand(); } });

  // ---- the view: the sky pans under a drag (with the drift a flung chart has) and zooms under the
  // wheel toward the pointer; a Lens rides the pointer and shows the sky beneath it twice as near,
  // with every name in it. The view never changes the layout: it is one transform on the world. ----
  const view = { x: 0, y: 0, z: 1 };
  const Z_MIN = 1;
  const Z_MAX = 2.6;
  const LENS_K = 2;
  let drag = null;
  let dragged = false;
  let glideOff = null;
  let lensOn = false;
  let lensDirty = true;
  let lensWorld = null;
  let lensAt = { x: 0, y: 0 };
  let lensFocus = null;
  let labelRects = new Map();
  let allLabelRects = new Map();
  let captioned = new Set();
  let onViewCb = null;
  const clampView = () => {
    if (!geo) return;
    const W = geo.W;
    const H = geo.H;
    // the dial's centre may travel anywhere inside the frame, never off it
    const cx = geo.cx * view.z + view.x;
    const cy = geo.cy * view.z + view.y;
    const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    view.x += lim(cx, W * 0.12, W * 0.88) - cx;
    view.y += lim(cy, H * 0.12, H * 0.88) - cy;
  };
  const applyView = () => {
    clampView();
    const moved = Math.abs(view.z - 1) > 0.001 || Math.abs(view.x) > 0.5 || Math.abs(view.y) > 0.5;
    world.style.transform = moved ? `translate(${round2(view.x)}px, ${round2(view.y)}px) scale(${view.z.toFixed(4)})` : '';
    host.classList.toggle('is-moved', moved);
    if (typeof onViewCb === 'function') onViewCb({ zoom: view.z, moved });
    if (lensOn) placeLens();
  };
  const toWorld = (mx, my) => ({ x: (mx - view.x) / view.z, y: (my - view.y) / view.z });
  const hostPoint = (e) => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function zoomAt(mx, my, z) {
    const w = toWorld(mx, my);
    view.z = Math.max(Z_MIN, Math.min(Z_MAX, z));
    view.x = mx - w.x * view.z;
    view.y = my - w.y * view.z;
    applyView();
    // the chosen star stays at least 60 px inside the frame (and clear of the heading's fade)
    if (chosen) keepInView(chosen);
  }
  function stopGlide() { if (glideOff) { glideOff(); glideOff = null; } }
  function glide(vx, vy) {
    stopGlide();
    if (reducedMotion() || Math.hypot(vx, vy) < 60) return;
    glideOff = onFrame((_, uiDt) => {
      const dt = Math.min(0.05, uiDt);
      view.x += vx * dt;
      view.y += vy * dt;
      const k = Math.exp(-4.2 * dt);
      vx *= k; vy *= k;
      applyView();
      if (Math.hypot(vx, vy) < 12) { glideOff = null; return false; }
      return true;
    });
  }
  function refreshLens() {
    lensDirty = false;
    if (lensWorld) lensWorld.remove();
    lensWorld = world.cloneNode(true);
    lensWorld.style.transform = '';
    for (const b of lensWorld.querySelectorAll('button')) { b.setAttribute('tabindex', '-1'); b.setAttribute('aria-hidden', 'true'); b.removeAttribute('aria-label'); }
    lensWorld.setAttribute('inert', '');
    lensView.appendChild(lensWorld);
    if (geo) { lensView.style.setProperty('--con-w', `${geo.W}px`); lensView.style.setProperty('--con-h', `${geo.H}px`); }
    lensFocus = null;
  }
  /** The star nearest the Lens's centre, within reach, is the one the Lens reads. */
  function lensRead(w) {
    if (!geo) return;
    let best = null;
    let bestD = 34 / view.z;
    for (const [id, st] of Object.entries(geo.stars)) {
      const d = Math.hypot(st.x - w.x, st.y - w.y);
      if (d < bestD) { bestD = d; best = id; }
    }
    if (best === lensFocus) return;
    lensFocus = best;
    lensCaption.classList.toggle('is-on', !!best);
    if (!best || !data) return;
    const n = data.nodes.find((x) => x.id === best);
    const st = stateOf(best);
    const ready = st === 'available' && !!(data.ready && data.ready[best]);
    const words = (data && data.words) || {};
    const word = st === 'researched' ? (words.researched || 'researched') : st === 'available' ? (ready ? 'ready' : 'open') : 'locked';
    const cost = st === 'researched' ? '' : String((data.costs && data.costs[best]) || '');
    lensName.textContent = (n && n.name) || best;
    lensSub.textContent = cost ? `${word} · ${cost}` : word;
  }
  function placeLens() {
    if (!lensWorld || lensDirty) refreshLens();
    const D = lens.offsetWidth || 220;
    const w = toWorld(lensAt.x, lensAt.y);
    const k = view.z * LENS_K;
    lens.style.transform = `translate(${round2(lensAt.x)}px, ${round2(lensAt.y)}px)`;
    lensWorld.style.transform = `translate(${round2(D / 2 - w.x * k)}px, ${round2(D / 2 - w.y * k)}px) scale(${k.toFixed(4)})`;
    lensRead(w);
    placeCaption(D);
  }
  function placeCaption(D) {
    const on = lensOn && lensCaption.classList.contains('is-on');
    const next = new Set();
    if (on) {
      const cw = lensCaption.offsetWidth || 160;
      const ch = lensCaption.offsetHeight || 34;
      const box = (above) => ({ x: lensAt.x - cw / 2 - 8, y: above ? lensAt.y - D / 2 - 30 - ch - 4 : lensAt.y + D / 2 + 26, w: cw + 16, h: ch + 8 });
      const under = (rect) => {
        const ids = [];
        for (const [id, r] of labelRects) {
          const hr = { x: r.x * view.z + view.x, y: r.y * view.z + view.y, w: r.w * view.z, h: r.h * view.z };
          if (hit(rect, hr, 2)) ids.push(id);
        }
        return ids;
      };
      const below = under(box(false));
      const aboveIds = under(box(true));
      const up = below.length > aboveIds.length || (geo && lensAt.y + D / 2 + 30 + ch > geo.H - 4);
      lensCaption.classList.toggle('is-above', up);
      for (const id of up ? aboveIds : below) next.add(id);
    }
    if (lensOn) {
      // a name the glass would cut in two leaves the sky while the Lens is on (the rim and 6 px beyond)
      const R = D / 2 + 20;
      for (const [id, r] of allLabelRects) {
        const hr = { x: r.x * view.z + view.x, y: r.y * view.z + view.y, w: r.w * view.z, h: r.h * view.z };
        if (gapTo(hr, { x: lensAt.x, y: lensAt.y, r: R }) <= 0) next.add(id);
      }
    }
    for (const id of captioned) if (!next.has(id)) { const b = buttons.get(id); if (b && b.firstElementChild) b.firstElementChild.classList.remove('is-captioned'); }
    for (const id of next) if (!captioned.has(id)) { const b = buttons.get(id); if (b && b.firstElementChild) b.firstElementChild.classList.add('is-captioned'); }
    captioned = next;
  }
  function showLens(on) {
    lensOn = !!on && !!geo;
    host.classList.toggle('is-lens', lensOn);
    if (lensOn) placeLens(); else placeCaption(0);
  }
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !geo) return;
    stopGlide();
    const m = hostPoint(e);
    drag = { id: e.pointerId, x: m.x, y: m.y, vx0: view.x, vy0: view.y, t: performance.now(), px: m.x, py: m.y, vx: 0, vy: 0 };
    dragged = false;
  });
  host.addEventListener('pointermove', (e) => {
    const m = hostPoint(e);
    lensAt = m;
    if (drag && drag.id === e.pointerId) {
      const dx = m.x - drag.x;
      const dy = m.y - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) { if (lensOn) placeLens(); return; }
      if (!dragged) {
        dragged = true;
        host.classList.add('is-dragging');
        showLens(false);
        try { host.setPointerCapture(e.pointerId); } catch (_) { /* capture is a nicety */ }
      }
      const now = performance.now();
      const dt = Math.max(1, now - drag.t) / 1000;
      drag.vx = (m.x - drag.px) / dt;
      drag.vy = (m.y - drag.py) / dt;
      drag.t = now; drag.px = m.x; drag.py = m.y;
      view.x = drag.vx0 + dx;
      view.y = drag.vy0 + dy;
      applyView();
      return;
    }
    // the Lens rides the pointer over the dial, never over the rim words or empty sky
    if (!geo) return;
    const w = toWorld(m.x, m.y);
    const inside = Math.hypot(w.x - geo.cx, w.y - geo.cy) < geo.R + 16;
    if (inside !== lensOn) showLens(inside);
    else if (lensOn) placeLens();
  });
  const endDrag = (e) => {
    if (!drag || (e && drag.id !== e.pointerId)) return;
    const was = dragged;
    const v = drag;
    drag = null;
    host.classList.remove('is-dragging');
    if (was) glide(v.vx, v.vy);
  };
  host.addEventListener('pointerup', endDrag);
  host.addEventListener('pointercancel', endDrag);
  host.addEventListener('pointerleave', () => { if (!drag) showLens(false); });
  // a drag is not a click: the star under a released drag stays unchosen
  host.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
  // a tap between stars picks the nearest one within a fingertip's reach: on a phone the stars stand 14-20 px
  // apart, so their own buttons cannot be the whole target (map pins and RTS units resolve taps the same way)
  host.addEventListener('click', (e) => {
    if (!geo || !buttons || (e.target && e.target.closest && e.target.closest('.con-star-btn'))) return;
    const m = hostPoint(e);
    let best = null;
    let bestD = Math.max(22, (parseFloat(host.style.getPropertyValue('--con-btn')) || 30) * view.z);
    for (const [id, b] of buttons) {
      const s = geo.stars[id];
      if (!s) continue;
      const d = Math.hypot(s.x * view.z + view.x - m.x, s.y * view.z + view.y - m.y);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (best) best.click();
  });
  // A dial standing in a column that scrolls (Research in a narrow window) lets a plain wheel
  // scroll that column instead of trapping it; ctrl+wheel (and a trackpad pinch) still zooms.
  const inScrollingColumn = () => {
    const view = doc.defaultView;
    if (!view || typeof view.getComputedStyle !== 'function') return false;
    for (let n = host.parentElement; n && n !== doc.body; n = n.parentElement) {
      const oy = view.getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return true;
    }
    return false;
  };
  host.addEventListener('wheel', (e) => {
    if (!geo) return;
    if (!e.ctrlKey && inScrollingColumn()) return;
    e.preventDefault();
    stopGlide();
    const m = hostPoint(e);
    zoomAt(m.x, m.y, view.z * (e.deltaY > 0 ? 1 / 1.15 : 1.15));
  }, { passive: false });
  host.addEventListener('dblclick', (e) => {
    if (e.target && e.target.closest && e.target.closest('.con-star-btn')) return;
    stopGlide();
    view.x = 0; view.y = 0; view.z = 1;
    applyView();
  });
  /** Bring a star into view if the view has left it outside the frame. */
  function keepInView(id) {
    const s = geo && geo.stars[id];
    if (!s) return;
    // the dial at rest was laid out with every star in the frame: only a panned or zoomed view can lose one
    if (view.z === 1 && !view.x && !view.y) return;
    // the star's body and its name, 12 px clear of the frame's fades (40 px at the sides and foot, 56 under the heading)
    const br = Math.max(12, Math.min(18, geo.R / 26)) + 12;
    let x0 = s.x - br;
    let y0 = s.y - br;
    let x1 = s.x + br;
    let y1 = s.y + br;
    const lr = allLabelRects.get(id);
    if (lr) { x0 = Math.min(x0, lr.x); y0 = Math.min(y0, lr.y); x1 = Math.max(x1, lr.x + lr.w); y1 = Math.max(y1, lr.y + lr.h); }
    const X0 = x0 * view.z + view.x;
    const Y0 = y0 * view.z + view.y;
    const X1 = x1 * view.z + view.x;
    const Y1 = y1 * view.z + view.y;
    const side = 52;
    const top = (parseFloat(host.style.getPropertyValue('--con-mask-top')) || 0) + 68;
    let dx = 0;
    let dy = 0;
    if (X0 < side) dx = side - X0; else if (X1 > geo.W - side) dx = geo.W - side - X1;
    if (Y0 < top) dy = top - Y0; else if (Y1 > geo.H - side) dy = geo.H - side - Y1;
    if (dx || dy) { view.x += dx; view.y += dy; applyView(); }
  }

  const schedule = () => {
    if (!active || frame) return;
    frame = requestUiFrame(() => { frame = 0; layout(); });
  };
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => schedule()); ro.observe(host); }

  const measureText = (text, px, face) => {
    if (typeof measure === 'function') {
      const w = measure(text, px, face);
      if (Number.isFinite(w) && w > 0) return w;
    }
    return String(text).length * px * (face === 'label' ? 0.72 : 0.55);
  };
  const wrapText = (text, maxW, px) => {
    if (typeof wrap === 'function') {
      const lines = wrap(text, maxW, px);
      if (Array.isArray(lines) && lines.length) return lines;
    }
    return [String(text)];
  };

  function standDown() {
    host.classList.add('is-off');
    layer.textContent = '';
    starLayer.textContent = '';
    buttons = new Map();
    starNodes = new Map();
    beamNodes = [];
    geo = null;
  }

  function stateOf(id) { return (data && data.states && data.states[id]) || 'locked'; }
  function beamState(from, to) {
    const a = stateOf(from) === 'researched';
    const b = stateOf(to) === 'researched';
    if (a && b) return 'lit';
    if (a) return 'open';
    return 'dark';
  }
  function ancestors(id) {
    const out = new Set();
    const byId = new Map((data ? data.nodes : []).map((n) => [n.id, n]));
    const stack = [id];
    while (stack.length) {
      const n = byId.get(stack.pop());
      for (const p of (n && n.prereqs) || []) if (!out.has(p) && byId.has(p)) { out.add(p); stack.push(p); }
    }
    return out;
  }

  let fontsSettled = false;
  function awaitFonts() {
    const fonts = doc.fonts;
    if (fontsSettled || !fonts || fonts.status !== 'loading' || typeof fonts.ready?.then !== 'function') { fontsSettled = true; return; }
    host.classList.add('is-fontwait');
    const settle = () => {
      if (fontsSettled) return;
      fontsSettled = true;
      // lay the sky out again in the real faces before any name is shown
      if (geo && (measureNow() !== measureSig || sigOf(avoidNow()) !== avoidSig)) { drawnKey = ''; layout(); }
      host.classList.remove('is-fontwait');
    };
    fonts.ready.then(settle, settle);
    setTimeout(settle, 1500);
  }

  function layout() {
    awaitFonts();
    const W = host.clientWidth || 0;
    const H = host.clientHeight || 0;
    if (!data || !data.nodes || !data.nodes.length || W < 360 || H < 300) { standDown(); return; }
    // type scale: the dial sets it, never under the 12px floor
    const probeR = Math.min((H - 120) / 2, (W - 280) / 2);
    const px = Math.max(12, Math.min(18, Math.round(probeR / 33)));
    const costPx = px >= 13 ? 10.5 + (px - 13) * 0.5 : 10;
    const nameLH = Math.round(px * 1.2);
    const costLH = Math.round(costPx * 1.25);
    measureSig = measureNow();
    const widest = Math.max(...data.nodes.map((n) => measureText(n.name, px, 'read')));
    // a few px past the measured glyph so the outermost name (Industrial Mining @960) clears the sky clip
    const labelOut = Math.min(220, Math.max(110, widest + 38));
    const avoidRects = avoidNow();
    avoidSig = sigOf(avoidRects);
    const key = `${W}x${H}|${px}|${avoidSig}|${data.nodes.map((n) => n.id + ':' + stateOf(n.id) + ':' + (data.costs && data.costs[n.id] || '')).join(',')}`;
    if (key === drawnKey) return;
    drawnKey = key;
    geo = layoutConstellation(data.nodes, data.branches, { width: W, height: H, labelOut, avoid: avoidRects, outward });
    // only a heading standing over the sky fades its top: one set beside it (the phone's landscape
    // column) leaves the sky whole, or a chosen star near the top is shoved down out of the frame
    const overSky = avoidRects.filter((r) => r.x < W && r.x + r.w > 0);
    host.style.setProperty('--con-mask-top', `${Math.round(Math.max(0, ...overSky.map((r) => r.y + r.h - 6)))}px`);
    if (geo) geo.avoid = avoidRects;
    if (!geo) { standDown(); return; }
    host.classList.remove('is-off');
    host.style.setProperty('--con-px', `${px}px`);
    host.style.setProperty('--con-lh', `${nameLH}px`);
    host.style.setProperty('--con-cost-px', `${costPx}px`);
    host.style.setProperty('--con-rim-px', `${Math.max(9.5, Math.min(12, geo.R / 36)).toFixed(1)}px`);
    host.style.setProperty('--con-tier-px', `${Math.max(9.5, Math.min(12, geo.R / 38)).toFixed(1)}px`);
    host.style.setProperty('--con-cx', `${round2(geo.cx)}px`);
    host.style.setProperty('--con-cy', `${round2(geo.cy)}px`);
    host.style.setProperty('--con-pool', `${round2(geo.R * 2 + 360)}px`);
    const showCost = geo.R >= 290;
    build({ px, costPx, nameLH, costLH, showCost });
  }

  function build({ px, costPx, nameLH, costLH, showCost }) {
    const { cx, cy, R, radii, sectors, stars } = geo;
    // A tight dial (R under ~310 px: the bench's 1366x768 sky and any smaller column) cannot carry
    // both the rim words and the top band's names; a roomy one can and keeps every place it had.
    // The type floor does not separate the two — px bottoms out at 12 on both bench widths.
    const tight = R < 310;
    const sr = Math.max(4, Math.min(8, R / 64));
    // every star is a body: a disc 24-36 px across where the dial has room, smaller where its orbits
    // are crowded (the layout measured the nearest two); its button never reaches over a neighbour's
    const bodyR = Number.isFinite(geo.bodyR) ? geo.bodyR : Math.max(12, Math.min(18, R / 26));
    const starGap = Number.isFinite(geo.gap) ? geo.gap : Infinity;
    host.style.setProperty('--con-focus', `${Math.round(bodyR * 2 + 12)}px`);
    host.style.setProperty('--con-btn', `${Math.floor(Math.max(bodyR * 2 + 2, Math.min(30, (geo.gap || 30) - 1)))}px`);
    // the orbits outermost first: Research's roots stand on the rim, the Pilot Tree's at the core
    const desc = [...radii].sort((p, q) => q - p);
    const innerR = desc[desc.length - 1];
    layer.textContent = '';
    layer.setAttribute('viewBox', `0 0 ${geo.W} ${geo.H}`);
    const defs = svg('defs');
    const glow = svg('radialGradient', { id: 'con-glow' });
    glow.append(
      svg('stop', { offset: '0', 'stop-color': `rgb(${WARM})`, 'stop-opacity': '.85' }),
      svg('stop', { offset: '.28', 'stop-color': `rgb(${WARM})`, 'stop-opacity': '.34' }),
      svg('stop', { offset: '1', 'stop-color': `rgb(${WARM})`, 'stop-opacity': '0' }),
    );
    defs.appendChild(glow);
    layer.appendChild(defs);
    const motion = !reducedMotion();
    const delayed = (node, ms) => { node.style.setProperty('--con-d', `${Math.round(ms)}ms`); return node; };

    // ---- the dial --------------------------------------------------------------------------------
    const dial = svg('g', { class: 'con-dial' });
    dial.appendChild(instrumentPlate(cx, cy, R, 'skills'));
    const rimR = R + 12;
    const nameR = R + 22;
    // the orbits: each broken at the top where its tier numeral stands
    radii.forEach((r, d) => {
      const gapDeg = Math.min(20, (13 / r) * (180 / Math.PI));
      const orbitD = arcD(cx, cy, r, gapDeg, 360 - gapDeg);
      const outer = r === desc[0] ? ' is-outer' : '';
      dial.appendChild(delayed(svg('path', { d: orbitD, class: `con-orbit__band${outer}`, pathLength: 1 }), 60 + d * 55));
      dial.appendChild(delayed(svg('path', { d: orbitD, class: `con-orbit${outer}`, pathLength: 1 }), 60 + d * 55));
      const t = svg('text', { class: 'con-tier', x: round2(cx), y: round2(cy - r) });
      t.textContent = ROMAN[d] || String(d + 1);
      dial.appendChild(t);
    });
    // luminous bands: every other annulus between two orbits lit faintly, like the plates of an orrery
    for (let d = 0; d < desc.length - 1; d += 2) {
      const r = (desc[d] + desc[d + 1]) / 2;
      const w = Math.max(2, desc[d] - desc[d + 1] - 3);
      dial.insertBefore(svg('circle', { cx: round2(cx), cy: round2(cy), r: round2(r), class: `con-band${d >= desc.length - 3 ? ' is-inner' : ''}`, 'stroke-width': round2(w) }), dial.firstChild);
    }
    // the tier spoke: a dotted scale down the top gap from the rim to the core
    dial.appendChild(svg('path', { d: `M ${round2(cx)} ${round2(cy - R - 6)} L ${round2(cx)} ${round2(cy - innerR + 12)}`, class: 'con-spoke' }));
    // the rim scale, turning slowly
    const drift = svg('g', { class: motion ? 'con-rimdrift' : '', style: `transform-origin:${round2(cx)}px ${round2(cy)}px` });
    drift.appendChild(svg('path', { d: ticksD(cx, cy, rimR + 3, 180, { len: 2.5, major: 15, majorLen: 5, inward: false }), class: 'con-rim' }));
    dial.appendChild(drift);
    // the core: the whole tree's progress as an arc round the Hand's pivot, and its scale
    // inside the innermost orbit (the Pilot Tree's innermost is its first tier, not its last: the core was
    // drawn at almost half the dial's radius, over every first-tier star)
    const coreR = Math.max(18, Math.min(innerR - bodyR - 6, innerR * 0.46));
    dial.appendChild(svg('circle', { cx: round2(cx), cy: round2(cy), r: round2(coreR), class: 'con-core__track' }));
    dial.appendChild(svg('path', { d: ticksD(cx, cy, coreR - 3, 36, { len: 2.5, major: 9, majorLen: 5 }), class: 'con-core__ticks' }));
    coreFill = svg('path', { d: arcD(cx, cy, coreR, 0, 359.99), class: 'con-core__fill', pathLength: 1, 'stroke-dasharray': '0 1' });
    coreBloom = svg('path', { d: arcD(cx, cy, coreR, 0, 359.99), class: 'con-core__bloom', pathLength: 1, 'stroke-dasharray': '0 1' });
    dial.append(coreBloom, coreFill);
    // the Lens: a rim of light with its scale and its power
    const D = Math.round(Math.max(170, Math.min(280, R * 0.56)));
    host.style.setProperty('--con-lens', `${D}px`);
    const oldRim = lens.querySelector('.con-lens__rim');
    if (oldRim) oldRim.remove();
    const rim = svg('svg', { class: 'orr-svg con-lens__rim', viewBox: `${-D / 2 - 14} ${-D / 2 - 14} ${D + 28} ${D + 28}` });
    rim.append(
      svg('circle', { r: round2(D / 2), class: 'con-lens__bloom' }),
      svg('circle', { r: round2(D / 2), class: 'con-lens__ring' }),
      svg('path', { d: ticksD(0, 0, D / 2 + 9, 48, { len: 3, major: 6, majorLen: 7, inward: true }), class: 'con-lens__ticks' }),
    );
    rim.appendChild(svg('path', { class: 'con-lens__cross', d: 'M -14 0 L -6 0 M 6 0 L 14 0 M 0 -14 L 0 -6 M 0 6 L 0 14' }));
    const mag = svg('text', { y: round2(D / 2 + 13), class: 'con-lens__mag' });
    mag.textContent = `${LENS_K}×`;
    rim.appendChild(mag);
    lens.appendChild(rim);
    lensDirty = true;
    layer.appendChild(dial);

    // ---- the branch sectors on the rim: a gauge of what is researched, the name engraved beside ----
    const rimWords = svg('g', { class: 'con-rimwords' });
    sectorFills = new Map();
    const rimPoints = [];
    const rimPx = Math.max(9.5, Math.min(12, R / 36));
    // where each sector's words stand. Each would like to sit inside its own sector, clear of the
    // rim's roots; where a narrow sector's words run longer than the sector (a phone's small dial),
    // neighbours step apart along the rim with clear air between them instead of printing over each
    // other, and if every name and its count cannot fit round the rim at all, the names stand alone
    // (the gauge beside each still shows how much of the branch is done).
    const toDeg = (px) => (px / nameR) * (180 / Math.PI);
    const rimDepth = outward ? geo.maxDepth : 0;
    const rimAir = toDeg(14);
    const rimFrom = TOP_GAP / 2 + 1.5;
    const rimTo = 360 - TOP_GAP / 2 - 1.5;
    const rimPlan = sectors.map((s) => ({
      word: String(s.label).toUpperCase(),
      count: `${s.ids.filter((id) => stateOf(id) === 'researched').length}/${s.ids.length}`,
      roots: s.ids.filter((id) => stars[id] && stars[id].depth === rimDepth).map((id) => stars[id].bearing),
    }));
    const planRim = (withCount) => {
      rimPlan.forEach((p, i) => {
        const s = sectors[i];
        p.withCount = withCount;
        p.textLen = (p.word.length + (withCount ? p.count.length + 2 : 0)) * rimPx * 0.98;
        p.spanDeg = toDeg(p.textLen);
        const clearOf = (lo) => Math.min(99, ...p.roots.map((b) => (b < lo ? lo - b : b > lo + p.spanDeg ? b - lo - p.spanDeg : 0)));
        let lo = s.a0 + 1.5;
        for (let t = s.a0 + 1.5; t <= s.a1 - 1.5 - p.spanDeg; t += 0.5) if (clearOf(t) > clearOf(lo) + 0.25) lo = t;
        p.lo = lo;
      });
      for (let i = 1; i < rimPlan.length; i += 1) {
        const prev = rimPlan[i - 1];
        rimPlan[i].lo = Math.max(rimPlan[i].lo, prev.lo + prev.spanDeg + rimAir);
      }
      for (let i = rimPlan.length - 1; i >= 0; i -= 1) {
        const ceil = i === rimPlan.length - 1 ? rimTo : rimPlan[i + 1].lo - rimAir;
        rimPlan[i].lo = Math.min(rimPlan[i].lo, ceil - rimPlan[i].spanDeg);
      }
      return !rimPlan.length || rimPlan[0].lo >= rimFrom - 0.01;
    };
    if (!planRim(true)) planRim(false);
    for (const [si, s] of sectors.entries()) {
      dial.appendChild(delayed(svg('path', { d: arcD(cx, cy, rimR, s.a0, s.a1), class: 'con-sector__track', pathLength: 1 }), 120));
      const bloom = svg('path', { d: arcD(cx, cy, rimR, s.a0, s.a1), class: 'con-sector__bloom', pathLength: 1, 'stroke-dasharray': '0 1' });
      const fill = svg('path', { d: arcD(cx, cy, rimR, s.a0, s.a1), class: 'con-sector__fill', pathLength: 1, 'stroke-dasharray': '0 1' });
      dial.append(bloom, fill);
      sectorFills.set(s.id, { fill, bloom, ids: s.ids });
      for (const a of [s.a0, s.a1]) {
        const [x0, y0] = polar(cx, cy, rimR - 5, a);
        const [x1, y1] = polar(cx, cy, rimR + 8, a);
        dial.appendChild(svg('path', { d: `M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`, class: 'con-rim con-rim--major' }));
      }
      // the name runs clockwise from the sector's leading edge on the top half, and reads upright
      // (counter-clockwise from the trailing edge) on the lower half
      const { word, count, textLen, spanDeg, lo, withCount } = rimPlan[si];
      const mid = lo + spanDeg / 2;
      const lower = mid > 95 && mid < 265;
      const start = lower ? lo + spanDeg : lo;
      const pid = `con-rim-${s.id}-${Math.round(R)}`;
      const r = lower ? nameR + rimPx * 0.72 : nameR;
      const [x0, y0] = polar(cx, cy, r, start);
      const endDeg = lower ? start - 179 : start + 179;
      const [x1, y1] = polar(cx, cy, r, endDeg);
      rimWords.appendChild(svg('path', { id: pid, d: `M ${round2(x0)} ${round2(y0)} A ${round2(r)} ${round2(r)} 0 0 ${lower ? 0 : 1} ${round2(x1)} ${round2(y1)}`, fill: 'none', stroke: 'none' }));
      const text = svg('text', { class: 'con-sector__name' });
      const tp = svg('textPath', { href: `#${pid}` });
      tp.appendChild(doc.createTextNode(withCount ? `${word}  ` : word));
      const c = svg('tspan', { class: 'con-sector__count' });
      c.textContent = count;
      if (withCount) tp.appendChild(c);
      text.appendChild(tp);
      rimWords.appendChild(text);
      sectorFills.get(s.id).count = c;
      // the words' footprint, for the label solver. At the type floor the band grows to three
      // radii covering the glyphs' real ascent and descent (a 12px face stands ~rimPx*1.5 off its
      // baseline) plus air either side; a roomy dial keeps the original two tight radii.
      const rimRadii = tight ? [nameR - rimPx * 1.6, nameR - rimPx * 0.4, nameR + rimPx * 1.9] : [nameR - rimPx * 0.2, nameR + rimPx * 0.9];
      // ui-polish-435: at the tight dial the footprint also leads the word by 10px along the arc, so a
      // star name set just before the word's first glyph (Drive Tuning against DRIVES at 960×540)
      // keeps clear air instead of reading as one run.
      for (let k = tight ? -2 : 0; k <= Math.ceil(textLen / 5); k += 1) {
        const deg = lower ? start - (k * 5 / nameR) * (180 / Math.PI) : start + (k * 5 / nameR) * (180 / Math.PI);
        for (const rr of rimRadii) {
          const [px0, py0] = polar(cx, cy, rr, deg);
          rimPoints.push({ x: px0, y: py0 });
        }
      }
    }
    layer.appendChild(rimWords);

    // ---- beams: each prerequisite a transfer orbit, spiralling in from the parent's orbit to the
    // child's, so a link follows the dial instead of cutting a chord across it ------------------------
    const beams = svg('g', { class: 'con-beams' });
    beamNodes = [];
    const segs = [];
    for (const n of data.nodes) {
      const to = stars[n.id];
      if (!to) continue;
      for (const p of n.prereqs || []) {
        const from = stars[p];
        if (!from) continue;
        const pts = transferPoints(cx, cy, from, to, bodyR + 3);
        const bst = beamState(p, n.id);
        const litLink = bst === 'lit' || bst === 'open';
        if (pts.length < 2) continue;
        const d = 'M ' + pts.map(([x, y]) => `${round2(x)} ${round2(y)}`).join(' L ');
        let len = 0;
        for (let i = 1; i < pts.length; i += 1) {
          len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          segs.push({ x1: pts[i - 1][0], y1: pts[i - 1][1], x2: pts[i][0], y2: pts[i][1], from: p, to: n.id, w: litLink ? 8 : 1 });
        }
        const g = svg('g', { class: 'con-beam', 'data-from': p, 'data-to': n.id });
        // the sweep's tail is 70 px of the link, whatever its length
        g.style.setProperty('--con-tl', (Math.min(0.6, 70 / Math.max(1, len))).toFixed(3));
        g.style.setProperty('--con-sd', `${Math.round(Math.max(420, Math.min(760, 300 + len * 1.4)))}ms`);
        const bloom = svg('path', { d, class: 'con-beam__bloom' });
        const core = delayed(svg('path', { d, class: 'con-beam__core', pathLength: 1 }), 420 + to.depth * 70);
        const need = svg('path', { d, class: 'con-beam__need' });
        g.append(bloom, core, need);
        for (const cls of ['con-beam__fillbloom', 'con-beam__fill', 'con-beam__tail2', 'con-beam__tail', 'con-beam__headbloom', 'con-beam__head']) {
          g.appendChild(svg('path', { d, class: cls, pathLength: 1 }));
        }
        beams.appendChild(g);
        beamNodes.push({ g, from: p, to: n.id, d, depth: to.depth, len });
      }
    }
    layer.appendChild(beams);

    // ---- stars -----------------------------------------------------------------------------------------
    const starG = svg('g', { class: 'con-stars' });
    starNodes = new Map();
    for (const n of data.nodes) {
      const s = stars[n.id];
      if (!s) continue;
      const g = delayed(svg('g', { class: 'con-star', 'data-node': n.id, transform: `translate(${round2(s.x)} ${round2(s.y)})` }), 200 + s.depth * 60);
      const art = data.art && data.art[s.branch];
      // the produced star: its spikes stand out past the body when open, and it is the whole star once researched.
      // Its spikes reach ~70% of the sprite's half-width. Every star's marks fit the room it has to its own
      // nearest star (the Pilot Tree packs 76: 6-14 px apart in its tight wedges on a phone or at 960 wide,
      // 26 px and up at 1440): the halo keeps to about half-way, so halos no longer pool into one haze; the
      // sprite keeps its spikes short of the neighbour's core (2x the room), so an owned skill is still the
      // brightest, largest mark; a star with room keeps the full glow.
      const room = Number.isFinite(s.near) ? s.near : starGap;
      const A = Math.min(bodyR * 5.2, Math.max(bodyR * 2.6, room * 2));
      g.appendChild(svg('circle', { r: round2(Math.min(bodyR * 2.4, Math.max(bodyR * 1.3, room * 0.62))), class: 'con-star__halo', fill: 'url(#con-glow)' }));
      if (art) g.appendChild(svg('image', { class: 'con-star__art', href: art, x: round2(-A / 2), y: round2(-A / 2), width: round2(A), height: round2(A), preserveAspectRatio: 'xMidYMid meet' }));
      g.appendChild(svg('circle', { r: round2(bodyR + 5), class: 'con-star__need' }));
      // a locked star's soft collar (10 px of stroke where it has room) stops short of the neighbour's: at a
      // fixed 10 px, a phone's 10 px stars 6-12 px apart wore 20 px collars that piled into grey clusters
      const collar = Math.max(2, Math.min(10, room - 2 * bodyR - 1));
      g.appendChild(svg('circle', { r: round2(bodyR), class: 'con-star__rim', style: `stroke-width:${round2(collar)}px` }));
      g.appendChild(svg('circle', { r: round2(bodyR), class: 'con-star__disc' }));
      const glyph = data.glyphs && data.glyphs[n.id];
      if (glyph) {
        const gs = bodyR * 1.18;
        const gl = svg('g', { class: 'con-star__glyph', transform: `translate(${round2(-gs / 2)} ${round2(-gs / 2)}) scale(${(gs / 24).toFixed(4)})` });
        gl.innerHTML = glyph;
        g.appendChild(gl);
      }
      starG.appendChild(g);
      starNodes.set(n.id, g);
    }
    layer.appendChild(starG);

    // ---- the chosen star's reticle and the Hand ------------------------------------------------------------
    reticle = svg('g', { class: 'con-reticle' });
    const rg = svg('g');
    const r0 = bodyR + 5;
    const r1 = bodyR + 10;
    const tick = [];
    for (const a of [45, 135, 225, 315]) {
      const [x0, y0] = polar(0, 0, r0, a);
      const [x1, y1] = polar(0, 0, r1, a);
      tick.push(`M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`);
    }
    rg.append(svg('circle', { r: round2(r1 + 1.5) }), svg('path', { d: tick.join(' ') }));
    reticle.appendChild(rg);
    layer.appendChild(reticle);
    const hand = svg('g', { class: 'con-hand' });
    handBloom = svg('path', { class: 'con-hand__bloom', d: 'M 0 0' });
    handArm = svg('path', { class: 'con-hand__arm', d: 'M 0 0' });
    handTip = svg('path', { class: 'con-hand__tip', d: 'M 0 0' });
    handPulse = svg('path', { class: 'con-hand__pulse', d: 'M 0 0', pathLength: 1 });
    hand.append(handBloom, handArm, handTip, handPulse);
    layer.appendChild(hand);
    layer.append(
      svg('circle', { cx: round2(cx), cy: round2(cy), r: 8.5, class: 'con-hand__hubring' }),
      svg('circle', { cx: round2(cx), cy: round2(cy), r: 4.6, class: 'con-hand__hub' }),
      svg('circle', { cx: round2(cx), cy: round2(cy), r: 1.6, class: 'con-hand__pin' }),
    );

    // ---- labels: solve, then build the star buttons ----------------------------------------------------------
    // the tier numerals stand on every orbit at 12 o'clock; the guard covers the glyph plus the
    // air a name needs under it (a label ending 4px above a numeral reads as riding it)
    const tierRects = radii.map((r) => ({ x: cx - 14, y: cy - r - 11, w: 28, h: 22 }));
    const discs = [];
    // every star keeps its reticle's room (bodyR + 11.5), so a name never runs into a chosen star's ring
    for (const [id, s] of Object.entries(stars)) discs.push({ id, x: s.x, y: s.y, r: bodyR + 12 });
    discs.push({ id: '__core', x: cx, y: cy, r: coreR + 8 });
    const chosenId = chosen;
    const neighbours = new Set();
    if (chosenId) {
      for (const n of data.nodes) {
        if (n.id === chosenId) for (const p of n.prereqs || []) neighbours.add(p);
        if ((n.prereqs || []).includes(chosenId)) neighbours.add(n.id);
      }
    }
    const rankOf = (id) => {
      if (id === chosenId) return 0;
      const st = stateOf(id);
      if (st === 'available') return 1;
      if (st === 'researched') return 1;
      if (neighbours.has(id)) return 3;
      return 4;
    };
    // a price is set upper case, wide and spaced: it is measured as it is set, in the document
    const costProbe = doc.createElement('span');
    costProbe.className = 'con-label__cost';
    costProbe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;margin:0';
    starLayer.appendChild(costProbe);
    const costWidth = (text) => {
      costProbe.textContent = text;
      const w = costProbe.offsetWidth;
      return w > 0 ? w : measureText(String(text).toUpperCase(), costPx, 'label') * 1.24;
    };
    const items = data.nodes.filter((n) => stars[n.id]).map((n) => {
      const s = stars[n.id];
      // a price is carried by what you can research now; the dark stars are names (the reading has any price)
      const cost = showCost && stateOf(n.id) === 'available' ? String((data.costs && data.costs[n.id]) || '') : '';
      const costW = cost ? costWidth(cost) + 2 : 0;
      const one = measureText(n.name, px, 'read');
      const boxes = [];
      const mk = (lines) => {
        const w = Math.ceil(Math.max(costW, ...lines.map((l) => measureText(l, px, 'read')))) + 8;
        return { w, h: lines.length * nameLH + (cost ? costLH + 2 : 0), nameH: nameLH, lines, cost };
      };
      boxes.push(mk([n.name]));
      const two = wrapText(n.name, Math.max(56, one * 0.62), px);
      // a two-line name breaks between words: a wrap that splits one word ("Foundati / ons") is no place
      if (two.length === 2 && !splitsWord(two[0], two[1])) boxes.push(mk(two));
      // a locked star's name leaves the sky: it reads through the Lens, and when the star is hovered, focused or chosen.
      // On a tight dial the band around 12 o'clock inside the rim words' reach cannot carry both an
      // arc word and a two-line name: the title keep-out and the numerals fill it, and the name
      // wedges onto the ring or grazes the arc text. Such a star condenses to a dropped label too —
      // its star light, hover, focus and the Lens still name it — so the constellation condenses
      // instead of colliding (P10, the 1366x768 bar).
      const sRad = Math.hypot(s.x - cx, s.y - cy);
      const fromTop = Math.abs(Math.atan2(s.x - cx, cy - s.y));
      const rest = stateOf(n.id) !== 'locked'
        && !(tight && n.id !== chosenId && fromTop < Math.PI / 4 && sRad < nameR + rimPx * 2.5);
      const body = (id, t) => (stateOf(id) === 'researched' ? { x: t.x, y: t.y, r: bodyR + 1, spike: bodyR * 1.6 } : { x: t.x, y: t.y, r: bodyR + 1 });
      const others = [];
      for (const [oid, t] of Object.entries(stars)) if (oid !== n.id) others.push(body(oid, t));
      const assoc = { own: body(n.id, s), others, margin: 20, soft: 4 };
      return { id: n.id, star: { x: s.x, y: s.y, ox: s.x - cx, oy: s.y - cy }, boxes, gap: bodyR + 12, rank: rankOf(n.id), depth: s.depth, rest, assoc };
    });
    const bounds = { x: 6, y: 4, w: geo.W - 12, h: geo.H - 8 };
    // within a rank, the label with the fewest free places goes first
    // a name beside the screen's title would read as part of its line: it keeps a wide berth to the right
    // (the berth is the heading's: the line under it only keeps its own margin)
    const titleRects = (geo.avoid || []).map((r, i) => ({ x: r.x, y: r.y, w: r.w + (i === 0 ? 120 : 12), h: r.h + 6 }));
    const statics = { discs, rects: [...tierRects, ...titleRects], points: rimPoints, bounds, pointSlack: tight ? 4 : 2 };
    for (const it of items) it.room = freePlaces(it, statics);
    items.sort((a, b) => (a.rank - b.rank) || (a.room - b.room) || (a.depth - b.depth));
    const solved = solveLabels(items, { discs, segs, rects: statics.rects, points: rimPoints, bounds, pointSlack: tight ? 4 : 2 });
    labelRects = new Map();
    for (const [id, sol] of Object.entries(solved)) if (sol && !sol.dropped) labelRects.set(id, sol.rect);
    allLabelRects = new Map();
    for (const [id, sol] of Object.entries(solved)) if (sol) allLabelRects.set(id, sol.rect);
    const leaders = svg('g', { class: 'con-leaders' });
    for (const [id, sol] of Object.entries(solved)) {
      if (!sol || sol.dropped || !sol.leader) continue;
      const s = stars[id];
      const r = sol.rect;
      // the leader stops 3 px short of the label's plate: the words' box grown by the plate's margins
      const nx = Math.max(r.x - PLATE_X, Math.min(s.x, r.x + r.w + PLATE_X));
      const ny = Math.max(r.y - PLATE_Y, Math.min(s.y, r.y + r.h + PLATE_Y));
      const d = Math.hypot(nx - s.x, ny - s.y) || 1;
      const a0 = bodyR + 4;
      const a1 = Math.max(a0 + 4, d - 3);
      const ux = (nx - s.x) / d;
      const uy = (ny - s.y) / d;
      leaders.appendChild(svg('path', { class: 'con-leader', d: `M ${round2(s.x + ux * a0)} ${round2(s.y + uy * a0)} L ${round2(s.x + ux * a1)} ${round2(s.y + uy * a1)}` }));
    }
    layer.insertBefore(leaders, starG);
    covers = new Map();
    for (const [id, sol] of Object.entries(solved)) {
      if (!sol || !sol.dropped) continue;
      const under = [];
      for (const [other, o] of Object.entries(solved)) {
        if (other === id || !o || o.dropped) continue;
        if (hit(sol.rect, o.rect, 6)) under.push(other);
      }
      if (under.length) covers.set(id, under);
    }

    // a rebuild under the player's focus (fonts landing, a resize, a research) keeps focus on the same star
    const active = doc.activeElement;
    const focusedNode = active && starLayer.contains(active) && active.dataset ? active.dataset.node : null;
    starLayer.textContent = '';
    buttons = new Map();
    const labelDelayBase = 520;
    // a label stands in its star's button, whose corner sits half a button up and left of the star
    const btnHalf = (parseFloat(host.style.getPropertyValue('--con-btn')) || 30) / 2;
    for (const n of data.nodes) {
      const s = stars[n.id];
      if (!s) continue;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'con-star-btn';
      b.dataset.node = n.id;
      b.tabIndex = -1;
      b.style.left = `${round2(s.x)}px`;
      b.style.top = `${round2(s.y)}px`;
      // the phone glass lifts every button to a 44 px touch height; a star's button keeps its own square (taps
      // between stars resolve to the nearest one below), or each would reach over its neighbours
      b.style.setProperty('min-height', '0px', 'important');
      b.style.setProperty('min-width', '0px', 'important');
      const sol = solved[n.id];
      if (sol) {
        const label = doc.createElement('span');
        label.className = `con-label con-label-in is-${sol.dir.k}${sol.dropped ? ' is-dropped' : ''}`;
        label.setAttribute('aria-hidden', 'true');
        label.style.left = `${round2(sol.rect.x - s.x + btnHalf)}px`;
        label.style.top = `${round2(sol.rect.y - s.y + btnHalf)}px`;
        label.style.width = `${Math.ceil(sol.rect.w)}px`;
        delayed(label, labelDelayBase + s.depth * 50);
        for (const line of sol.box.lines) {
          const nameEl = doc.createElement('span');
          nameEl.className = 'con-label__name';
          nameEl.textContent = line;
          label.appendChild(nameEl);
        }
        if (sol.box.cost) {
          const c = doc.createElement('span');
          c.className = 'con-label__cost';
          c.textContent = sol.box.cost;
          label.appendChild(c);
        }
        b.appendChild(label);
      }
      b.addEventListener('click', () => { if (typeof onPick === 'function') onPick(n.id, 'click'); });
      b.addEventListener('focus', () => {
        if (!restoring && chosen !== n.id && typeof onPick === 'function') onPick(n.id, 'focus');
        markHot(n.id, true);
      });
      b.addEventListener('blur', () => markHot(n.id, false));
      b.addEventListener('pointerenter', () => markHot(n.id, true));
      b.addEventListener('pointerleave', () => { if (doc.activeElement !== b) markHot(n.id, false); });
      starLayer.appendChild(b);
      buttons.set(n.id, b);
    }
    paint({ instant: true });
    if (focusedNode && buttons.get(focusedNode)) {
      // giving focus back is not a choice: the star keeps focus, the chosen star stays chosen
      restoring = true;
      try { buttons.get(focusedNode).focus({ preventScroll: true }); } catch (_) { /* focus is a nicety */ }
      restoring = false;
    }
    if (pendingArrive && motion) runArrival();
    pendingArrive = false;
  }

  function markHot(id, on) {
    const g = starNodes.get(id);
    if (g) g.classList.toggle('is-hot', !!on);
    if (on) hot.add(id); else hot.delete(id);
    markCovered();
  }

  function markCovered() {
    const covered = new Set();
    for (const id of [...hot, chosen]) for (const other of covers.get(id) || []) covered.add(other);
    for (const [id, b] of buttons) {
      const label = b.firstElementChild;
      if (label) label.classList.toggle('is-covered', covered.has(id) && !hot.has(id) && id !== chosen);
    }
  }

  function paint({ instant = false } = {}) {
    if (!geo || !data) return;
    lensDirty = true;
    const researched = (id) => stateOf(id) === 'researched';
    for (const [id, g] of starNodes) {
      const st = stateOf(id);
      if (g.getAttribute('data-state') !== st) g.setAttribute('data-state', st);
      const ready = st === 'available' && !!(data.ready && data.ready[id]);
      g.classList.toggle('is-ready', ready);
      const b = buttons.get(id);
      if (b) {
        b.dataset.state = st;
        b.classList.toggle('is-ready', ready);
        b.classList.toggle('is-chosen', id === chosen);
        if (id === chosen) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        const name = (data.nodes.find((n) => n.id === id) || {}).name || id;
        const words = data.words || {};
        const word = st === 'researched' ? (words.researched || 'researched') : st === 'available' ? (ready ? (words.ready || 'ready to research') : 'open') : 'locked';
        const cost = st === 'researched' ? '' : String((data.costs && data.costs[id]) || '');
        b.setAttribute('aria-label', `${name}, ${word}${cost ? ', ' + cost : ''}`);
      }
    }
    // roving tab stop: the chosen star
    let stop = chosen && buttons.get(chosen);
    if (!stop) stop = buttons.values().next().value;
    for (const b of buttons.values()) b.tabIndex = b === stop ? 0 : -1;
    const path = chosen ? ancestors(chosen) : new Set();
    for (const [id, g] of starNodes) g.classList.toggle('is-need', path.has(id) && !researched(id));
    if (chosen) path.add(chosen);
    for (const bm of beamNodes) {
      const st = beamState(bm.from, bm.to);
      if (bm.g.getAttribute('data-state') !== st) bm.g.setAttribute('data-state', st);
      const onPath = path.has(bm.from) && path.has(bm.to);
      bm.g.classList.toggle('is-path', onPath);
      setPulse(bm, (st === 'open' && stateOf(bm.to) === 'available') || (onPath && st !== 'lit'));
    }
    for (const [, s] of sectorFills) {
      const k = s.ids.length ? s.ids.filter(researched).length / s.ids.length : 0;
      s.fill.setAttribute('stroke-dasharray', `${round2(k)} 1`);
      s.bloom.setAttribute('stroke-dasharray', `${round2(k)} 1`);
      if (s.count) s.count.textContent = `${s.ids.filter(researched).length}/${s.ids.length}`;
    }
    if (coreFill) {
      const all = data.nodes.length || 1;
      const k = data.nodes.filter((n) => researched(n.id)).length / all;
      coreFill.setAttribute('stroke-dasharray', `${round2(k)} 1`);
      if (coreBloom) coreBloom.setAttribute('stroke-dasharray', `${round2(k)} 1`);
    }
    aim({ instant });
    markCovered();
  }

  function setPulse(bm, on) {
    const has = bm.pulse && bm.pulse.parentNode;
    if (!on || reducedMotion()) { if (has) { bm.pulse.remove(); bm.pulse = null; } return; }
    if (has) return;
    const g = svg('g');
    const dur = Math.max(1.6, Math.min(3.6, bm.len / 70));
    // Start partway along the link. A positive delay paints every waiting
    // circle at SVG origin, leaving a blue dot over the heading.
    const begin = `-${(phaseOf(`${bm.from}>${bm.to}`) * dur).toFixed(2)}s`;
    for (const [cls, r] of [['con-pulse-bloom', 5.5], ['con-pulse', 2.1]]) {
      const c = svg('circle', { r, class: cls });
      const m = svg('animateMotion', { dur: `${dur.toFixed(2)}s`, repeatCount: 'indefinite', path: bm.d, begin, calcMode: 'spline', keyTimes: '0;1', keySplines: '.45 0 .55 1' });
      c.appendChild(m);
      g.appendChild(c);
    }
    bm.g.appendChild(g);
    bm.pulse = g;
  }

  function aim({ instant = false } = {}) {
    if (!active) return;
    if (!geo) return;
    const s = chosen && geo.stars[chosen];
    if (!s) { if (reticle) reticle.setAttribute('opacity', '0'); length.set(0, { instant: true }); return; }
    reticle.removeAttribute('opacity');
    reticle.setAttribute('transform', `translate(${round2(s.x)} ${round2(s.y)})`);
    const sr = Math.max(12, Math.min(18, geo.R / 26));
    // take the short way round
    let target = s.bearing;
    while (target - bearing > 180) target -= 360;
    while (target - bearing < -180) target += 360;
    angle.set(target, { instant });
    length.set(Math.max(20, s.r - sr - 15), { instant });
    paintHand();
    clearArm();
  }

  /** Labels the Hand's arm passes under step back, so the one amber line never reads through words. */
  function clearArm() {
    if (!geo) return;
    const s = chosen && geo.stars[chosen];
    const sr = Math.max(12, Math.min(18, geo.R / 26));
    const arm = s ? (() => {
      const [x1, y1] = polar(geo.cx, geo.cy, 11, s.bearing);
      const [x2, y2] = polar(geo.cx, geo.cy, Math.max(20, s.r - sr - 15), s.bearing);
      return { x1, y1, x2, y2 };
    })() : null;
    for (const [id, b] of buttons) {
      const label = b.firstElementChild;
      if (!label) continue;
      let under = false;
      if (arm && id !== chosen && !label.classList.contains('is-dropped')) {
        const x = parseFloat(label.style.left) + geo.stars[id].x - 15;
        const y = parseFloat(label.style.top) + geo.stars[id].y - 15;
        under = segHits({ x: x - 3, y: y - 2, w: label.offsetWidth + 6 || parseFloat(label.style.width) + 6, h: (label.offsetHeight || 30) + 4 }, arm);
      }
      label.classList.toggle('is-under-hand', under);
    }
  }

  function snapReticle() {
    if (!reticle || reducedMotion()) return;
    reticle.classList.remove('is-snap');
    void reticle.getBoundingClientRect();
    reticle.classList.add('is-snap');
  }

  /** Light runs down `beams`: a hot head, an ice tail, the link lit behind it. `at(bm)` is each one's start (ms). */
  function runSweep(beamsToRun, at, { onward = false, trace = false } = {}) {
    if (reducedMotion() || !beamsToRun.length) return;
    for (const bm of beamsToRun) {
      bm.g.classList.remove('is-sweep');
      bm.g.style.setProperty('--con-d', `${Math.round(at(bm))}ms`);
      bm.g.classList.toggle('is-onward', onward || bm.g.getAttribute('data-state') !== 'lit');
      // a link you do not own never reads as owned: it stays dashed and only the head runs down it
      bm.g.classList.toggle('is-trace', trace && bm.g.getAttribute('data-state') !== 'lit');
    }
    void layer.getBoundingClientRect();
    for (const bm of beamsToRun) {
      bm.g.classList.add('is-sweep');
      const sd = parseFloat(bm.g.style.getPropertyValue('--con-sd')) || 600;
      const g = bm.g;
      setTimeout(() => g.classList.remove('is-sweep', 'is-onward', 'is-trace'), at(bm) + sd + 120);
    }
  }
  /** A choice: light runs down the chosen star's path from its roots, tier by tier. */
  function sweep(beamsToRun) {
    if (!beamsToRun.length) return;
    const minDepth = Math.min(...beamsToRun.map((b) => b.depth));
    runSweep(beamsToRun, (bm) => (bm.depth - minDepth) * 200, { trace: true });
  }
  const sweepMs = (bm) => parseFloat(bm.g.style.getPropertyValue('--con-sd')) || 600;
  /** Restart a class-driven animation on `node` and clear it after `ms`. */
  function play(node, cls, ms) {
    if (!node) return;
    node.classList.remove(cls);
    void layer.getBoundingClientRect();
    node.classList.add(cls);
    setTimeout(() => node.classList.remove(cls), ms);
  }

  function runArrival() {
    host.classList.add('is-arriving');
    clearTimeout(arriveTimer);
    arriveTimer = setTimeout(() => host.classList.remove('is-arriving'), 1500);
    // the Hand swings in from the top after the dial has drawn
    const target = chosen && geo && geo.stars[chosen];
    if (target) {
      angle.set(0, { instant: true });
      length.set(18, { instant: true });
      clearTimeout(aimTimer);
      aimTimer = setTimeout(() => aim(), 420);
    }
  }

  return {
    el: host,
    set(next) {
      data = next || null;
      if (data && data.chosen !== undefined) chosen = data.chosen;
      if (!geo) { layout(); return; }
      // a label's words change with its state (a researched star drops its cost): lay out again
      layout();
      paint();
    },
    choose(id, { instant = false, sweepPath = true } = {}) {
      const prev = chosen;
      chosen = id || null;
      paint({ instant });
      if (chosen) keepInView(chosen);
      if (!instant && prev !== chosen) {
        snapReticle();
        if (sweepPath && chosen) {
          const path = ancestors(chosen);
          path.add(chosen);
          sweep(beamNodes.filter((b) => path.has(b.from) && path.has(b.to)));
        }
      }
    },
    /** A research landed: light sweeps into each newly researched star and the star flares. */
    /**
     * A research landed -- the unlock beat. Light runs out along the Hand into the star and down the links
     * into it; the star ignites (open to researched); then light runs on down every link it opens and the
     * stars at their ends wake (locked to open), one after another.
     */
    sweepInto(ids) {
      const set = new Set(ids || []);
      if (!set.size || reducedMotion()) return;
      if (chosen && set.has(chosen) && handPulse) play(handPulse.parentNode, 'is-pulse', 560);
      const into = beamNodes.filter((b) => set.has(b.to));
      runSweep(into, () => 0);
      const igniteAt = into.length ? Math.max(...into.map(sweepMs)) - 80 : 380;
      for (const id of set) {
        const g = starNodes.get(id);
        if (!g) continue;
        g.style.setProperty('--con-ig', `${Math.round(igniteAt)}ms`);
        play(g, 'is-igniting', igniteAt + 1000);
      }
      const onAt = igniteAt + 280;
      const onward = beamNodes.filter((b) => set.has(b.from) && stateOf(b.to) === 'available');
      onward.sort((a, b) => (a.len - b.len));
      const stagger = (bm) => onAt + onward.indexOf(bm) * 90;
      runSweep(onward, stagger, { onward: true });
      for (const bm of onward) {
        const g = starNodes.get(bm.to);
        if (!g) continue;
        const wake = stagger(bm) + sweepMs(bm) - 90;
        g.style.setProperty('--con-wk', `${Math.round(wake)}ms`);
        play(g, 'is-waking', wake + 700);
      }
    },
    /** The arrival choreography on the next layout (or now, if laid out). */
    arrive() {
      if (reducedMotion()) return;
      if (geo) runArrival(); else pendingArrive = true;
    },
    focusChosen() {
      const b = chosen && buttons.get(chosen);
      if (b) { try { b.focus({ preventScroll: true }); } catch (_) { /* focus is a nicety */ } }
    },
    button: (id) => buttons.get(id) || null,
    relayout({ fonts = false } = {}) {
      // a font that changed no name's width changes nothing: a rebuild would only cut the motion under way
      if (fonts && geo && measureNow() === measureSig && sigOf(avoidNow()) === avoidSig) return;
      drawnKey = '';
      schedule();
    },
    /** Called with { zoom, moved } whenever the view changes. */
    onView(cb) { onViewCb = cb; },
    recentre() { stopGlide(); view.x = 0; view.y = 0; view.z = 1; applyView(); },
    zoomBy(k) { if (geo) zoomAt(geo.W / 2, geo.H / 2, view.z * k); },
    setActive(value) {
      active = value;
      if (active) return;
      stopGlide();
      angle.stop();
      length.stop();
      clearTimeout(aimTimer);
      clearTimeout(arriveTimer);
      pendingArrive = false;
      host.classList.remove('is-arriving');
      if (frame) cancelUiFrame(frame);
      frame = 0;
    },
    dispose() {
      this.setActive(false);
      if (ro) { try { ro.disconnect(); } catch (_) { /* gone */ } }
    },
  };
}

/**
 * Arrow keys across the constellation: the nearest star in the pressed direction (the same ranking the
 * pad's spatial focus uses: travel along the axis, a penalty for drifting across it).
 */
export function starInDirection(buttons, from, key) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!dir || !from || typeof from.getBoundingClientRect !== 'function') return null;
  const o = from.getBoundingClientRect();
  const ox = o.left + o.width / 2;
  const oy = o.top + o.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const b of buttons) {
    if (b === from) continue;
    const r = b.getBoundingClientRect();
    const dx = r.left + r.width / 2 - ox;
    const dy = r.top + r.height / 2 - oy;
    const along = dx * dir[0] + dy * dir[1];
    if (along <= 2) continue;
    const across = Math.abs(dx * dir[1] - dy * dir[0]);
    const score = along + across * 2.2;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return best;
}
