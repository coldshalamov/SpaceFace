// ORRERY Arc Rail (design/frontend/ORRERY.md §4 #1 Orbit Ring + #2 the Hand; §6 Title, Pause).
//
// A menu set round the rim of a dial. A huge engraved emblem sits on a pivot just off the leading
// edge of the screen, drifting; the verbs ride an arc of light outside its rim, each on its own
// tick; the amber Hand swings from the pivot to whichever verb is awake (hovered, focused, or the
// primary at rest), with a spring that overshoots a little and settles, like a needle.
//
// It does NOT build the menu. It takes the list a screen already builds (kit `words()`: real
// <button data-action> elements with their aria names, notes and roving focus — the contract every
// boot check, probe and capture uses) and only POSITIONS those items and draws the instrument
// behind them. So the arc can be taken off again and the menu is exactly what it was.
//
// Motion: the emblem's drift and the arrival are compositor transforms/opacity; the Hand is the
// shared spring; nothing runs per frame at rest. Reduced motion (html.sf-reduce-motion) stills it.
import { svg, arcD, polar, circularText, ticksD } from './svg.js';
import { createSpring } from './motion.js';
import { injectOrrery } from './tokens.js';
import { requestUiFrame } from '../uiFrameClock.js';

const STYLE_ID = 'sf-orrery-arcrail-style';

const CSS = `
/* An abspos child of a grid frame honours justify/align-self: a start-aligned frame shrink-wraps it,
   and with every child absolute that is 0 x 0. So the host states its size and stretches outright. */
.orr-arcrail-host { position:absolute !important; inset:0 !important; margin:0 !important; padding:0 !important;
  width:100% !important; height:100% !important; max-width:none !important; max-height:none !important;
  place-self:stretch !important; display:block !important; grid-area:auto !important; pointer-events:none; z-index:1;
  /* The glow bed is drawn wider than the host on purpose; clip at the host edge so the bleed stays
     visual only — overflow:clip also keeps the pseudo-locale clip gate honest about text (D136). */
  overflow:clip; }
.orr-arcrail-host > .orr-arcrail__list { position:absolute !important; inset:0; display:block !important; margin:0; padding:0; }
.orr-arcrail-host > .orr-arcrail__list > li { position:absolute; margin:0; width:max-content; max-width:46vw; pointer-events:auto; }
.orr-arcrail-host > .orr-arcrail__list > li[role="presentation"] { display:none; }
.orr-arcrail-host > .orr-arcrail__extra { position:absolute !important; margin:0 !important; width:max-content; pointer-events:auto; }
/* ONE awake state. The needle, its bead on the lit tick, and light inside the awake word say what is
   current; the attention pool (a soft box behind the word), the 2 px bracket (a text cursor) and a
   word's own lamp bead would each say it a second time, so under the dial they are off. Hover moves
   focus, so keyboard and mouse can never light two words at once. */
.orr-arcrail-host.dp-attend::before, .orr-arcrail-host .dp-attend::before { display:none !important; }
.orr-arcrail-host .dp-lit__item::before, .orr-arcrail-host .dp-lit__item::after,
.orr-arcrail-host [data-dp-focus]::before { display:none !important; }
/* one weight, wide capitals, the HUD's spacing; the awake word gains light and a small step */
.orr-arcrail-host .dp-lit__item, .orr-arcrail-host .dp-lit__item--primary {
  font-size:clamp(20px, 2.7vh, 31px) !important; font-variation-settings:"wght" 600, "wdth" 118 !important;
  letter-spacing:.06em !important; color:rgb(232 226 212 / .7) !important; padding:4px 0 !important;
  text-shadow:0 1px 0 rgb(0 0 0 / .55), 0 0 16px rgb(0 0 0 / .45) !important;
  transform-origin:0 50%; transition:color .16s linear, transform .24s var(--dp-ease-out, ease-out), text-shadow .16s linear; }
.orr-arcrail-host .dp-lit__item[data-awake] {
  /* the step grows toward the dial, not past the verb's own seat — a right-anchored scale keeps
     the li's scrollWidth honest for the localization clip gate (D136) */
  color:rgb(246 241 230) !important; transform-origin:100% 50%; transform:scale(1.06);
  text-shadow:0 0 1px rgb(255 226 178 / .55), 0 0 9px rgb(255 217 140 / .2), 0 1px 0 rgb(0 0 0 / .6) !important; }
.orr-arcrail-host .dp-lit__item[aria-disabled="true"], .orr-arcrail-host .dp-lit__item:disabled {
  color:rgb(232 226 212 / .34) !important; text-shadow:0 1px 0 rgb(0 0 0 / .5) !important; }
/* a verb that waits on a screen still loading stands at rest light under the Hand, never greyed */
.orr-arcrail-host .dp-lit__item[data-awake][aria-disabled="true"] { color:rgb(232 226 212 / .7) !important; }
.orr-arcrail-host .dp-lit__item--danger[data-awake] { color:var(--dp-danger-hot, #ff7a5c) !important;
  text-shadow:0 0 22px rgb(255 80 56 / .36), 0 1px 0 rgb(0 0 0 / .6) !important; }
/* ── THE CATEGORY AND ITS VERBS (a grouped dial: pause) ──────────────────────────────────────
   A grouped row is a CATEGORY and the words it owns. The category is the HEAD: the largest quiet
   type on the dial, the brightest bone at rest, a hairline rule running out over its own row, and
   the thing the needle's stop names. Its verbs are the small print under it, a step down in size,
   weight and light. The head's size is written from the dial's own measured row pitch (build() sets
   --orr-head), so the hierarchy is the same grammar at any window height. */
.orr-svg text.orr-arcrail__legend { font-family:var(--dp-face-display, "Archivo"), sans-serif;
  font-size:var(--orr-head, 12px); font-variation-settings:"wght" 700, "wdth" 106;
  letter-spacing:.14em; fill:rgb(232 226 212 / .86); dominant-baseline:auto; transition:fill .18s linear; }
/* the emblem's lettering: its name round the rim, quiet wide capitals */
.orr-svg .orr-arcrail__lettering, .orr-svg .orr-arcrail__lettering text { font-family:var(--dp-face-display, "Archivo"), sans-serif; font-variation-settings:"wght" 600, "wdth" 112;
  letter-spacing:.2em; fill:rgb(232 226 212 / .58); }
.orr-svg .orr-arcrail__head.is-lit text.orr-arcrail__legend { fill:rgb(250 247 239 / .99); }
/* the rule under a head: a hairline of light that fades as it runs out over the held world, and
   lights amber on the row the Hand is stopped on. It is the only thing in the column that says
   "these words belong together", and it never sits behind a word. */
.orr-svg .orr-arcrail__rule { fill:none; stroke-width:1.25; stroke-linecap:round; pointer-events:none;
  transition:stroke-width .18s linear; }
.orr-svg .orr-arcrail__head.is-lit .orr-arcrail__rule { stroke-width:1.9; }
/* the head is a control, not a caption: its own band (name, rule, and the air between) takes the
   pointer, so reaching for a category lights its whole run of verbs and swings the Hand to it. */
.orr-svg .orr-arcrail__head { pointer-events:auto; cursor:pointer; }
.orr-svg .orr-arcrail__headhit { fill:transparent; }
/* the arrival: each category and its rule draw themselves down the dial, then its verbs rise under
   them — a head always leads its own words by a beat, so the hierarchy is legible while it arrives */
.orr-arcrail-host--arriving.orr-arcrail-host--grouped .orr-arcrail__head { animation:orr-head-in 460ms var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both; animation-delay:var(--orr-delay, 0ms); }
.orr-arcrail-host--arriving.orr-arcrail-host--grouped .orr-arcrail__rule { stroke-dasharray:1 1; stroke-dashoffset:1;
  animation:orr-rule-draw 560ms var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) forwards; animation-delay:var(--orr-delay, 0ms); }
.orr-arcrail-host--arriving.orr-arcrail-host--grouped > .orr-arcrail__list > li { animation:orr-row-in 400ms var(--dp-ease-out, cubic-bezier(.16,1,.3,1)) both;
  animation-delay:calc(var(--orr-i, 0) * 42ms + 170ms); }
@keyframes orr-head-in { from { opacity:0; } to { opacity:1; } }
@keyframes orr-rule-draw { to { stroke-dashoffset:0; } }
@keyframes orr-row-in { from { opacity:0; transform:translateY(9px); } to { opacity:1; transform:none; } }
html.sf-reduce-motion .orr-arcrail-host--arriving .orr-arcrail__head,
html.sf-reduce-motion .orr-arcrail-host--arriving .orr-arcrail__rule,
html.sf-reduce-motion .orr-arcrail-host--arriving > .orr-arcrail__list > li { animation:none; }
html.sf-reduce-motion .orr-arcrail-host--arriving .orr-arcrail__rule { stroke-dashoffset:0; }
/* a grouped row: the awake word lights and takes its heavier instance without GROWING into the gap
   to its neighbour; the letterform snap is part of the word's own light, not a second indicator. */
.orr-arcrail-host--grouped .dp-lit__item[data-awake] { transform:none !important; }
.orr-arcrail-host--grouped .dp-lit__item[data-awake]:not(.dp-lit__item--primary) { font-variation-settings:"wght" 740, "wdth" 96 !important; }
/* the awake word keeps its lamp AND the halo of dark it needs to read over the held world: the
   grouped halo is a later !important rule, so without this the one lit word loses its light. */
.orr-arcrail-host--grouped .dp-lit__item[data-awake] { text-shadow:0 0 1px rgb(255 226 178 / .55), 0 0 11px rgb(255 217 140 / .26),
  0 0 8px rgb(4 6 9 / .95), 0 0 20px rgb(4 6 9 / .85) !important; }
.orr-arcrail-host--grouped .dp-lit__item--primary[data-awake] { text-shadow:0 0 2px rgb(255 226 178 / .6), 0 0 20px rgb(255 217 140 / .34),
  0 0 10px rgb(4 6 9 / .95), 0 0 26px rgb(4 6 9 / .85) !important; }
/* DANGER is the same lamp driven red, and it outranks the quiet tier's tint like everything else. */
.orr-arcrail-host--grouped .dp-lit__item--danger[data-awake] { color:var(--dp-danger-hot, #ff7a5c) !important; }
/* the stacked form: the head is a line of its own above its verbs, so a verb's box is its type and
   the air the seat gave it, nothing more. The one-line form keeps the row's normal padding. */
.orr-arcrail-host--stacked .dp-lit__item { padding:1px 0 !important; }
/* …and on one line the head is centred on the row like a verb, so it never hangs off the row's own
   height: the same hierarchy, seated rather than stacked. */
.orr-arcrail-host--grouped:not(.orr-arcrail-host--stacked) .dp-lit__item { padding:2px 0 !important; }
/* the extra fine row (the title's ARCHIVE and SANDBOX) is one line on its stop, one tick for both */
.orr-arcrail-host > .orr-arcrail__extra { display:flex !important; flex-direction:row !important; flex-wrap:nowrap !important; align-items:baseline; gap:22px !important; }
.orr-arcrail-host > .orr-arcrail__extra > li { position:static !important; margin:0 !important; flex:0 0 auto !important; width:auto !important; }
@media (max-height:800px) { .orr-svg .orr-arcrail__lettering, .orr-svg .orr-arcrail__lettering text { letter-spacing:.2em; } }
/* a grouped row runs out over the held world: each word carries its own halo of dark (light, not a box) */
.orr-arcrail-host--grouped .orr-arcrail__glow { background:radial-gradient(closest-side, rgb(4 6 9 / .66), rgb(4 6 9 / .6) 45%, rgb(4 6 9 / .5) 60%, rgb(4 6 9 / .18) 82%, transparent); }
.orr-arcrail-host--grouped .dp-lit__item { text-shadow:0 0 8px rgb(4 6 9 / .95), 0 0 18px rgb(4 6 9 / .85), 0 0 32px rgb(4 6 9 / .6) !important; }
.orr-arcrail-host--grouped .orr-svg text.orr-arcrail__legend { paint-order:stroke; stroke:rgb(4 6 9 / .9); stroke-width:4px; stroke-linejoin:round; }
/* a dense dial (pause): smaller words, the primary a size up as the one lamp key.
   STATION_STANDARD §2: tracking ≤.08em, 13px floor — the .14em/12px low tier was the
   "tiny tracked low-resolution caps" the owner named on the live screen. */
.orr-arcrail-host--dense .dp-lit__item { font-size:clamp(15px, 1.95vh, 22px) !important; letter-spacing:.05em !important; }
.orr-arcrail-host--dense .dp-lit__item--primary { font-size:clamp(28px, 3.6vh, 42px) !important; letter-spacing:.04em !important; }
.orr-arcrail-host--dense li[data-tier="low"] .dp-lit__item { font-size:clamp(13px, 1.45vh, 16px) !important; letter-spacing:.06em !important;
  color:rgb(232 226 212 / .68) !important; }
.orr-arcrail-host--dense li[data-tier="low"] .dp-lit__item[data-awake] { color:rgb(246 241 230) !important; }
/* …and then the hierarchy: a grouped dial's verbs are the small print under their category's head.
   Written after the dense sizes (and never on the primary, which stays the one lamp key) so the
   column reads as a handful of sections instead of one undifferentiated list of words. The tint
   runs through --orr-word so the hover lift (one property on the <li>, no specificity fight) is the
   same lever the quiet tiers are set with. */
.orr-arcrail-host--grouped .dp-lit__item:not(.dp-lit__item--primary) { font-size:var(--orr-verb, 15px) !important;
  letter-spacing:.13em !important; font-variation-settings:"wght" 640, "wdth" 88 !important;
  color:rgb(232 226 212 / var(--orr-word, .74)) !important; }
.orr-arcrail-host--grouped li[data-tier="low"] .dp-lit__item:not(.dp-lit__item--primary) { font-size:var(--orr-verb-low, 12px) !important;
  letter-spacing:.06em !important; font-variation-settings:"wght" 600, "wdth" 82 !important;
  color:rgb(232 226 212 / var(--orr-word, .62)) !important; }
.orr-arcrail-host--grouped li[data-head-hover] { --orr-word:.95; }
.orr-arcrail-host--grouped .dp-lit__item[data-awake] { color:rgb(247 243 234) !important; }
/* the tight form (a narrow host whose longest row would still run past the right edge after the
   width split has spent the dial's spare stops): the same words in a narrower cut and closer
   tracking, the head's tracking eased too, so every verb stays on the glass instead of clipping.
   build() decides it by arithmetic and seats the gaps to match; wide hosts never take it. */
.orr-arcrail-host--grouped.orr-arcrail-host--tight .dp-lit__item:not(.dp-lit__item--primary) {
  letter-spacing:.07em !important; font-variation-settings:"wght" 640, "wdth" 76 !important; }
.orr-arcrail-host--grouped.orr-arcrail-host--tight li[data-tier="low"] .dp-lit__item:not(.dp-lit__item--primary) {
  letter-spacing:.12em !important; font-variation-settings:"wght" 600, "wdth" 74 !important; }
.orr-arcrail-host--grouped.orr-arcrail-host--tight .dp-lit__item[data-awake]:not(.dp-lit__item--primary) {
  font-variation-settings:"wght" 740, "wdth" 80 !important; }
.orr-arcrail-host--tight .orr-svg text.orr-arcrail__legend { letter-spacing:.16em; }
.orr-arcrail-host .dp-kbd { display:none !important; }
.orr-svg text.orr-arcrail__cluster { font-size: 12px; letter-spacing:.3em; fill:rgb(232 226 212 / .5); text-anchor:start; }
.orr-svg .orr-arcrail__sector text { letter-spacing:.3em; fill:rgb(232 226 212 / .72); font-weight:700; }
/* notes stay for the accessibility tree; the dial shows the fact elsewhere (the eyebrow) */
.orr-arcrail-host .dp-lit__note { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important;
  clip-path:inset(50%) !important; white-space:nowrap !important; margin:0 !important; }
/* minor stations: fine words lettered like the rim engraving */
.orr-arcrail-host .dp-lit--fine .dp-lit__item { font-size: 12px !important; letter-spacing:.32em !important; font-variation-settings:"wght" 600, "wdth" 100 !important;
  color:rgb(232 226 212 / .64) !important; }
.orr-arcrail-host .dp-lit--fine .dp-lit__item[data-awake] { color:var(--dp-ink, #e8e2d4) !important; transform:none; }
.orr-arcrail-host .dp-kbd { background:none !important; border:0 !important; box-shadow:none !important; color:rgb(232 226 212 / .5) !important;
  font-size:max(12px, .62em) !important; letter-spacing:.06em !important; padding:0 0 0 .4em !important; }
.orr-arcrail__trail { fill:none; stroke:var(--dp-hand, #f2b950); stroke-linecap:round; animation:orr-trail-fade 520ms ease-out forwards; }
@keyframes orr-trail-fade { from { opacity:.5; } to { opacity:0; } }
@media (forced-colors: active) {
  .orr-arcrail-host [data-dp-focus]::before, .orr-arcrail-host .dp-lit__item:focus-visible::before {
    display:block !important; content:""; position:absolute; left:-10px; top:14%; bottom:14%; width:2px; background:CanvasText; }
  /* a gradient paint server has no forced-colors equivalent, so a rule written as one would simply
     not be drawn and the head would lose the line that ties its verbs to it: give it CanvasText */
  .orr-svg .orr-arcrail__rule { stroke:CanvasText !important; stroke-width:2px; }
}
html.sf-reduce-motion .orr-arcrail__trail { display:none; }
/* the dial's own layer is clipped to the host: the glow pool and emblem are sized to reach past
   the verbs (that reach is the design), but they are decoration — their spill past the screen edge
   must not inflate the host's scrollWidth (D136). The verb list is a sibling, not a child of this
   root, so a real over-long row still propagates to the host and the clip check still catches it. */
.orr-arcrail { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:hidden; }
.orr-arcrail__layer { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; }
.orr-arcrail__emblem { position:absolute; border-radius:50%; pointer-events:none; opacity:.17;
  background:center / contain no-repeat; transform-origin:50% 50%;
  -webkit-mask-image:radial-gradient(circle closest-side, rgb(0 0 0 / .18) 0%, rgb(0 0 0 / .45) 48%, #000 82%);
  mask-image:radial-gradient(circle closest-side, rgb(0 0 0 / .18) 0%, rgb(0 0 0 / .45) 48%, #000 82%);
  animation:orr-emblem-drift 540s linear infinite; }
.orr-arcrail__glow { position:absolute; border-radius:50%; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .36), rgb(4 6 9 / .26) 46%, rgb(4 6 9 / .1) 72%, transparent); }
.orr-arcrail__face { animation:orr-emblem-drift 720s linear infinite; }
.orr-arcrail.is-arriving .orr-arcrail__face { animation:orr-face-in 1100ms var(--dp-ease-out, cubic-bezier(.2,.9,.25,1)) both, orr-emblem-drift 720s linear 1100ms infinite; }
@keyframes orr-face-in { from { opacity:0; transform:rotate(-24deg); } to { opacity:1; transform:none; } }
@keyframes orr-emblem-drift { to { transform:rotate(360deg); } }
.orr-arcrail__orbit { animation:orr-emblem-drift 900s linear infinite reverse; }
.orr-arcrail__tick { transition:stroke .18s linear, opacity .18s linear; }
.orr-svg text.orr-arcrail__group { letter-spacing:.3em; fill:rgb(232 226 212 / .5); }
.orr-arcrail.is-arriving .orr-arcrail__emblem { animation:orr-emblem-in 1100ms var(--dp-ease-out, cubic-bezier(.2,.9,.25,1)) both, orr-emblem-drift 540s linear 1100ms infinite; }
@keyframes orr-emblem-in { from { opacity:0; transform:rotate(-28deg) scale(.94); } to { opacity:.17; transform:none; } }
.orr-arcrail.is-arriving .orr-arcrail__rail { stroke-dasharray:1; stroke-dashoffset:1; animation:orr-rail-draw 900ms var(--dp-ease-out, ease-out) 180ms forwards; }
@keyframes orr-rail-draw { to { stroke-dashoffset:0; } }
html.sf-reduce-motion .orr-arcrail__emblem, html.sf-reduce-motion .orr-arcrail__orbit, html.sf-reduce-motion .orr-arcrail__face,
html.sf-reduce-motion .orr-arcrail.is-arriving .orr-arcrail__rail { animation:none !important; }
html.sf-reduce-motion .orr-arcrail.is-arriving .orr-arcrail__rail { stroke-dashoffset:0; }
@media (forced-colors: active) { .orr-arcrail__emblem, .orr-arcrail__glow { display:none; } }
`;

function injectStyle(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ROW_GAP = 26;
let clearSeq = 0;
let ruleSeq = 0;

/**
 * The dial's geometry for a host of W x H holding `count` verbs. Pure, so it is testable: the pivot
 * sits off the leading edge, the emblem fills most of the height, and the verbs spread
 * symmetrically about "east" (90 deg, 0 = up, clockwise) on a ring just outside the emblem.
 */
export function arcRailGeometry(W, H, count, { span = null, pivotY = 0.56, gaps = null, place = null } = {}) {
  // place(W, H) -> { pivot:{x,y}, re, centerDeg }: an emblem set where the screen wants it (the title's
  // sits behind its logotype); by default the pivot sits just inside the leading edge
  const at = typeof place === 'function' ? place(W, H) : null;
  const re = at && at.re ? at.re : clamp(H * 0.33, 210, 420);
  // the hub sits just inside the leading edge: a needle needs a visible pivot to read as one
  const pivot = at && at.pivot ? { x: at.pivot.x, y: at.pivot.y } : { x: clamp(W * 0.056, 56, 112), y: clamp(H * pivotY, re * 0.7, H - re * 0.35) };
  const ri = re + clamp(H * 0.046, 34, 56);
  const n = Math.max(1, count);
  const spread = span != null ? span : clamp(n * 12, 30, 80);
  const center = at && Number.isFinite(at.centerDeg) ? at.centerDeg : 90;
  // Equal VERTICAL rhythm, not equal angles: words are set horizontally, so what must stay even is
  // the line spacing; equal angles bunch the lines where the arc turns steep at its ends. A group
  // change adds most of a line of air.
  // a gap is an index (most of a line of extra air) or [index, lines] (that many lines of extra air)
  const gapBefore = new Map((gaps || []).map((g) => (Array.isArray(g) ? [g[0], g[1]] : [g, 0.7])));
  let units = n - 1;
  for (const [at, extraLines] of gapBefore) if (at > 0 && at < n) units += extraLines;
  // the arc runs from center - spread/2 to center + spread/2 (0 = up, clockwise); its lines are evenly spaced in y
  const rad = Math.PI / 180;
  const yA = pivot.y - ri * Math.cos((center - spread / 2) * rad);
  const yB = pivot.y - ri * Math.cos((center + spread / 2) * rad);
  const angles = [];
  let u = 0;
  for (let i = 0; i < n; i += 1) {
    if (i > 0) u += 1 + (gapBefore.get(i) || 0);
    const y = n > 1 ? yA + ((yB - yA) * u) / units : pivot.y - ri * Math.cos(center * rad);
    angles.push(Math.acos(clamp((pivot.y - y) / ri, -1, 1)) * 180 / Math.PI);
  }
  const step = n > 1 ? spread / units : 0;
  const anchors = angles.map((a) => { const [x, y] = polar(pivot.x, pivot.y, ri, a); return { a, x, y }; });
  return { W, H, re, ri, pivot, step, angles, anchors };
}

/**
 * Width pass for the grouped dial (D136): a grouped row seats head + verbs on one line from its
 * anchor; when the measured line would run past the host's right edge the row splits into
 * consecutive rows sharing the group head, each within the runway. An arc carries at most nine
 * stops (ORRERY 3.2), so a row is split only while the dial still has stops to give — a row that
 * cannot fit whole stays whole (it clips, as before; a tenth stop is worse).
 * Pure: pass it the rows list and the first-pass geometry; it answers the seated list.
 */
// the largest a head legend can draw — stacked and one-line both cap here; the width split plans
// against it so a carried measured width can never be scaled by a stale (smaller) last-pass size
const HEAD_MAX = 26;
// the row's seat on one line: head legend + bridge + verbs with a gap between each. The tight form
// (a narrow host that would still clip) closes the gap and the bridge with its narrower type.
export const ROW_SEAT = { gap: 22, bridge: 30 };
export const ROW_SEAT_TIGHT = { gap: 13, bridge: 24 };
// the head legend's tracking in each form (CSS .orr-arcrail__legend / --tight), in ems per cap
const HEAD_TRACK = 0.28;
const HEAD_TRACK_TIGHT = 0.16;

const runwayOf = (W, geo) => {
  const maxAnchorX = geo && geo.anchors && geo.anchors.length
    ? Math.max(...geo.anchors.map((a) => a.x)) : 0;
  return W - maxAnchorX - 24;
};

const headWidthFor = (headText, headSizeGuess, headWidth) => (g) => {
  // a carried measurement arrives per-em (the legend's own caps, whatever locale wrote them);
  // scale it by the size this pass is planning, else a stacked flip plans with a stale px
  const measuredEm = typeof headWidth === 'function' ? headWidth(g) : null;
  if (measuredEm > 0) return measuredEm * Math.max(18, headSizeGuess);
  return String((typeof headText === 'function' && headText(g)) || g).length * Math.max(18, headSizeGuess);
};

const seatLineW = (headW, { gap, bridge }) => (g, items) =>
  bridge + headW(g) + items.reduce((s, li) => s + (li && li.offsetWidth || 120) + gap, -gap);

/**
 * Does every grouped row of the seated list fit the runway on one line? Pure, like the split: the
 * tight form is chosen when the normal seat, split as far as the stops allow, still runs a row past
 * the right edge.
 */
export function groupedRowsFit(all, W, geo, headText, headSizeGuess = 18, headWidth = null, seatOpts = ROW_SEAT) {
  const runway = runwayOf(W, geo);
  if (!(runway > 0)) return true;
  const lineW = seatLineW(headWidthFor(headText, headSizeGuess, headWidth), seatOpts);
  return all.every((row) => !row.group || lineW(row.group, row.items) <= runway);
}

// contiguous partition of `items` into chunks.length lines minimising the longest line (small n:
// a pause row holds a handful of verbs, so every cut is tried). Returns `chunks` when nothing beats it.
function balanceChunks(items, chunks, widthOf) {
  const k = chunks.length;
  if (k < 2 || items.length > 10) return chunks;
  let best = chunks;
  let bestW = Math.max(...chunks.map(widthOf));
  const walk = (start, left, acc) => {
    if (left === 1) {
      const cand = acc.concat([items.slice(start)]);
      const w = Math.max(...cand.map(widthOf));
      if (w < bestW - 0.5) { best = cand; bestW = w; }
      return;
    }
    for (let end = start + 1; end <= items.length - (left - 1); end += 1) walk(end, left - 1, acc.concat([items.slice(start, end)]));
  };
  walk(0, k, []);
  return best;
}

export function splitGroupedRowsForWidth(all, W, geo, headText, headSizeGuess = 18, headWidth = null, seatOpts = ROW_SEAT) {
  const runway = runwayOf(W, geo);
  if (!(runway > 0)) return all;
  // head legend estimate before it is mounted: the seat pass measures getComputedTextLength at
  // the resolved head size (~1.0 em per cap once the .28 em tracking is counted), and a prior
  // build carries that measured width back in — the estimate is the first pass's fallback, so a
  // head of wide caps can never be under-planned into a clip it was judged to clear (REV-D136b.2).
  // headText answers the word the legend will draw (a carried localization); the English key
  // is the fallback, so a first pass still plans against something real.
  const lineW = seatLineW(headWidthFor(headText, headSizeGuess, headWidth), seatOpts);
  const spareStops = Math.max(0, 9 - all.length);
  // plan each overrunning row's minimal split: greedily pack verbs onto lines that each fit the runway
  const plans = new Map();
  all.forEach((row, i) => {
    if (!row.group || row.items.length < 2) return;
    const w = lineW(row.group, row.items);
    if (w <= runway) return;
    const chunks = [];
    let cur = [];
    for (const li of row.items) {
      const next = cur.concat(li);
      if (cur.length && lineW(row.group, next) > runway) { chunks.push(cur); cur = [li]; }
      else cur = next;
    }
    if (cur.length) chunks.push(cur);
    plans.set(i, { chunks, over: w - runway });
  });
  // the spare stops go to the rows that overrun furthest first: dealt in list order, a shorter row
  // above (SHIP) spent the last stop and the longest (REFERENCE, four verbs) was left whole off the
  // edge at 761–820 wide, though SHIP alone fits once the tight cut seats it. A row the budget can't
  // split stays whole, as before.
  const split = new Set();
  let spent = 0;
  for (const [i, plan] of [...plans].sort((a, b) => b[1].over - a[1].over || a[0] - b[0])) {
    if (plan.chunks.length - 1 > spareStops - spent) continue;
    spent += plan.chunks.length - 1;
    split.add(i);
  }
  const out = [];
  all.forEach((row, i) => {
    if (!split.has(i)) { out.push(row); return; }
    // …then deal the same number of lines evenly: the greedy pack can leave one verb alone on a
    // continuation row (STATISTICS under three siblings); the balanced cut keeps the stop count and
    // gives each line its fair share, the shortest longest-line wins and a tie keeps the greedy deal
    const { chunks } = plans.get(i);
    for (const items of balanceChunks(row.items, chunks, (items) => lineW(row.group, items))) out.push({ group: row.group, items });
  });
  return out.length === all.length ? all : out;
}

// The dial's face, drawn in its own line language instead of a raster emblem: orbits at three tiers
// of light (brightest outside, fading to ~6 % at the hub), a graduated scale, a sun with rays, three
// small ringed bodies, and the game's verb -- a rock on a tether swinging round the centre.
function drawFace(p, re) {
  // weight, not wire (owner 2026-09-25): every orbit is a band of light with a crisp edge, dotted orbits are
  // bold dots, the sun is a lit core in a halo, the bodies are filled worlds with a lit rim
  const g = svg('g', { class: 'orr-arcrail__face', style: `transform-origin:${p.x}px ${p.y}px`, fill: 'none' });
  const bone = (a) => `rgb(232 226 212 / ${a})`;
  // T-C1: the band's body carries the 2:1 bar itself (bone ~.3 on glass ~10 reads ~Y75), not just its
  // edge; the outer band is the brightest tier and they fade toward the hub.
  const band = (f, a, w) => {
    g.appendChild(svg('path', { d: arcD(p.x, p.y, re * f, 0, 360), stroke: bone(a), 'stroke-width': w }));
    g.appendChild(svg('path', { d: arcD(p.x, p.y, re * f, 0, 360), stroke: bone(Math.min(0.66, a * 1.5 + 0.14)), 'stroke-width': 1.25 }));
  };
  const dots = (f, a, gap) => g.appendChild(svg('path', { d: arcD(p.x, p.y, re * f, 0, 360), stroke: bone(a), 'stroke-width': 2.6, 'stroke-dasharray': `0 ${gap}`, 'stroke-linecap': 'round' }));
  band(0.9, 0.32, 10);
  dots(0.78, 0.34, 9);
  band(0.66, 0.26, 8);
  band(0.52, 0.21, 6);
  dots(0.38, 0.22, 7);
  band(0.24, 0.17, 5);
  g.appendChild(svg('path', { d: ticksD(p.x, p.y, re * 0.66 - 5, 180, { len: 4, major: 15, majorLen: 10, inward: true }), stroke: bone(0.24), 'stroke-width': 1.5 }));
  // the sun: a lit core in a halo, its rays with body
  g.appendChild(svg('circle', { cx: p.x, cy: p.y, r: re * 0.13, fill: bone(0.05) }));
  g.appendChild(svg('circle', { cx: p.x, cy: p.y, r: re * 0.075, fill: bone(0.12), stroke: bone(0.45), 'stroke-width': 1.5 }));
  g.appendChild(svg('path', { d: ticksD(p.x, p.y, re * 0.17, 24, { len: re * 0.05, inward: true }), stroke: bone(0.38), 'stroke-width': 1.5, 'stroke-linecap': 'round' }));
  // three bodies riding their orbits: filled worlds with a lit rim and a halo ring
  for (const [f, a, r] of [[0.66, 58, 10], [0.52, 128, 7], [0.9, 12, 6]]) {
    const [bx, by] = polar(p.x, p.y, re * f, a);
    g.appendChild(svg('circle', { cx: bx.toFixed(1), cy: by.toFixed(1), r: r + 7, fill: bone(0.05) }));
    g.appendChild(svg('circle', { cx: bx.toFixed(1), cy: by.toFixed(1), r, fill: 'rgb(26 24 22)', stroke: bone(0.62), 'stroke-width': 1.75 }));
    g.appendChild(svg('path', { d: arcD(bx, by, r - 2.5, 200, 340), stroke: bone(0.5), 'stroke-width': 2, 'stroke-linecap': 'round' }));
  }
  // the tether: from the centre, sagging round to a rock on the outer orbit, both with body
  const [rx, ry] = polar(p.x, p.y, re * 0.78, 152);
  const [qx, qy] = polar(p.x, p.y, re * 0.66, 104);
  g.appendChild(svg('path', { d: `M ${p.x} ${p.y} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${rx.toFixed(1)} ${ry.toFixed(1)}`, stroke: bone(0.34), 'stroke-width': 1.75, 'stroke-linecap': 'round' }));
  const rock = [0, 40, 95, 150, 205, 262, 318].map((a, i) => polar(rx, ry, [12, 9, 13, 8, 12, 10, 9][i], a)).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`);
  g.appendChild(svg('path', { d: `M ${rock.join(' L ')} Z`, stroke: bone(0.55), 'stroke-width': 1.5, 'stroke-linejoin': 'round', fill: 'rgb(34 31 28)' }));
  return g;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.host      the element that holds the list (it becomes the full-screen host)
 * @param {HTMLElement} [o.frame]   the screen root the host is lifted into: a host left inside a grid
 *                                  cell resolves its absolute box against that (auto, empty) cell
 * @param {HTMLElement} o.list      the words() <ul> whose <li> items ride the arc
 * @param {HTMLElement[]} [o.extra] further items (e.g. a fine aside row) set on the arc after the list
 * @param {string} [o.emblemUrl]    the engraved emblem art (transparent, bone line work)
 * @param {string} [o.engraving]    micro text engraved along the lower rim
 * @param {boolean} [o.grouped]     verbs sharing a data-group ride ONE tick as a row, the group's
 *                                  name engraved over it (a long menu stays a readable dial)
 * @param {boolean} [o.freeTrack]   T-S1: while the pointer is over the dial and off the verbs, the Hand
 *                                  tracks the pointer's bearing on the stop spring and the face/orbit/rim
 *                                  layers answer with differential parallax. Verb hover/focus still snaps to
 *                                  the stop; reduced motion and keyboard/gamepad paths are unchanged. Only
 *                                  the screens that pass it get it; the grouped dial never does.
 */
export function createArcRail({ host, list, frame = null, extra = [], emblemUrl = null, engraving = '', grouped = false, dense = false,
  clustered = false, span = null, pivotY = 0.56, place = null, engravingDeg = null, clearOf = null, freeTrack = false, seat = 6,
  extraGap = 0 } = {}) {
  const doc = (host && host.ownerDocument) || globalThis.document;
  // Headless shims (tests) mount screens without a real document: the rail is presentation only, so
  // it steps aside and the menu stays exactly the list the screen built.
  if (!host || !list || !doc || typeof doc.createElement !== 'function' || typeof doc.createElementNS !== 'function'
    || !host.classList || typeof host.insertBefore !== 'function') {
    return { el: null, layout() {}, rest() {}, get geometry() { return null; }, dispose() {} };
  }
  injectOrrery();
  injectStyle();
  const home = host.parentNode;
  const homeNext = host.nextSibling;
  if (frame && host.parentNode !== frame) frame.appendChild(host);
  host.classList.add('orr-arcrail-host');
  // the arrival runs on the HOST as well as the drawn face: the category heads, their rules and the
  // verbs under them come up in build order, once, and never again on a resize.
  host.classList.add('orr-arcrail-host--arriving');
  if (dense) host.classList.add('orr-arcrail-host--dense');
  if (grouped) host.classList.add('orr-arcrail-host--grouped');
  list.classList.add('orr-arcrail__list');
  // the category heads drawn by each build, each with its row index: the Hand lights one, the pointer
  // lifts one, and a resize replaces the list. The rule gradients are per rail, so two dials can
  // never claim one another's id.
  let heads = [];
  let headSize = 20;
  // A head is re-engraved every build from its English group key, but the localization bridge's
  // rewrite lives on the legend node this build throws away: carry the rendered word forward so
  // the measure — and the verbs seated behind it — answers the text the player reads (D136).
  // Keyed by the locale tag so a mid-session locale switch falls back to the source instead of
  // pinning the last locale's word.
  const headTextByGroup = new Map();
  // …and the legend's measured width beside it: the tracked capitals' advance (~1.0 em at .28 em
  // spacing) is what the split plans against — a char-count estimate alone under-plans an all-wide
  // head past the runway margin (REV-D136b.2)
  const headWidthByGroup = new Map();
  let headTextLocale = '';
  // the list the last build actually seated: after a width split a group's continuation rows are
  // stops of their own, so every interaction that indexes rows (hover, keys, heads, rest) must
  // read this — rows() would merge the chunks back and point the Hand one stop early (REV-D136.1)
  let seatedRows = [];
  // the awake ink's overhang below its layout box, carried across builds — the wake can be
  // pending (no [data-awake] node to measure) for a whole swing, and the ceiling below must not
  // go to zero for the verb about to take the weight (REV-D169.1)
  let lastAwakeDrop = 0;
  const ruleRest = `orr-rule-rest-${++ruleSeq}`;
  const ruleLit = `orr-rule-lit-${ruleSeq}`;

  const root = doc.createElement('div');
  root.className = 'orr-arcrail is-arriving';
  root.setAttribute('aria-hidden', 'true');
  const glow = doc.createElement('div');
  glow.className = 'orr-arcrail__glow';
  const emblem = doc.createElement('div');
  emblem.className = 'orr-arcrail__emblem';
  if (emblemUrl) emblem.style.backgroundImage = `url("${emblemUrl}")`;
  const layer = svg('svg', { class: 'orr-svg orr-arcrail__layer' });
  root.append(glow, emblem, layer);
  host.insertBefore(root, host.firstChild);

  for (const node of extra) node.classList.add('orr-arcrail__extra');
  const items = () => [...list.children].filter((li) => li.getAttribute('role') !== 'presentation' && !li.hidden).concat(extra);
  // Rows: each verb its own row, or (grouped) consecutive verbs of one data-group sharing a row.
  const rows = () => {
    const out = [];
    for (const li of items()) {
      const g = grouped && li.dataset ? li.dataset.group : null;
      const last = out[out.length - 1];
      if (g && last && last.group === g) last.items.push(li);
      else out.push({ group: g || null, items: [li] });
    }
    return out;
  };
  let geo = null;
  let blade = null; let bladeBloom = null; let core = null; let tail = null; let bead = null; let beadBloom = null;
  let glint = null; let glintBloom = null; let trailHost = null; let ticks = []; let leader = null;
  // T-S1: parallax wrappers round the face, the tick orbit and the rim ring. The wrapper carries the
  // translate attribute; the wrapped group's own CSS rotation animation is untouched.
  let pxFace = null; let pxOrbit = null; let pxRim = null;
  const freeOn = freeTrack === true && grouped !== true;
  // a needle's spring: one slight overshoot, settled in about a quarter second
  const handSpring = createSpring({ value: 20, preset: { k: 95, c: 11.5 }, onUpdate: (deg) => paintHand(deg) });
  let handIndex = -1;

  function paintHand(deg) {
    if (!geo || !blade) return;
    const { pivot, ri } = geo;
    const rt = ri - 8;                       // the rim: the blade ends ON the lit tick
    const [tx, ty] = polar(pivot.x, pivot.y, rt, deg);
    const [lx, ly] = polar(pivot.x, pivot.y, 4.2, deg - 90);
    const [rx, ry] = polar(pivot.x, pivot.y, 4.2, deg + 90);
    // a blade: about 8 px at the hub tapering to a true point on the rim, a pale hot core down it
    const d = `M ${lx.toFixed(1)} ${ly.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)} L ${rx.toFixed(1)} ${ry.toFixed(1)} Z`;
    blade.setAttribute('d', d);
    const [c0x, c0y] = polar(pivot.x, pivot.y, 12, deg);
    const [c1x, c1y] = polar(pivot.x, pivot.y, rt - 16, deg);
    core.setAttribute('d', `M ${c0x.toFixed(1)} ${c0y.toFixed(1)} L ${c1x.toFixed(1)} ${c1y.toFixed(1)}`);
    bladeBloom.setAttribute('d', `M ${pivot.x.toFixed(1)} ${pivot.y.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`);
    // a teardrop counterweight: narrow at the hub, swelling to a round end
    const back = deg + 180;
    const [n0x, n0y] = polar(pivot.x, pivot.y, 2.4, back - 90);
    const [n1x, n1y] = polar(pivot.x, pivot.y, 2.4, back + 90);
    const [ex, ey] = polar(pivot.x, pivot.y, 30, back);
    const [w0x, w0y] = polar(ex, ey, 6, back - 90);
    const [w1x, w1y] = polar(ex, ey, 6, back + 90);
    const [tipx, tipy] = polar(ex, ey, 6, back);
    tail.setAttribute('d', `M ${n0x.toFixed(1)} ${n0y.toFixed(1)} L ${w0x.toFixed(1)} ${w0y.toFixed(1)} Q ${polar(ex, ey, 8.5, back - 45).map((v) => v.toFixed(1)).join(' ')} ${tipx.toFixed(1)} ${tipy.toFixed(1)} Q ${polar(ex, ey, 8.5, back + 45).map((v) => v.toFixed(1)).join(' ')} ${w1x.toFixed(1)} ${w1y.toFixed(1)} L ${n1x.toFixed(1)} ${n1y.toFixed(1)} Z`);
    // the rim answers where the Hand points: a short arc of light on the orbit, centred on the needle
    const g = arcD(pivot.x, pivot.y, geo.re + 4, deg - 12, deg + 12);
    glint.setAttribute('d', g);
    glintBloom.setAttribute('d', g);
    for (const b of [bead, beadBloom]) { b.setAttribute('cx', tx.toFixed(1)); b.setAttribute('cy', ty.toFixed(1)); }
    // the awake word lights only once the tip is within a few degrees of it
    if (pendingWake !== undefined && handIndex >= 0 && Math.abs(deg - geo.angles[handIndex]) < 5) { applyWake(pendingWake); pendingWake = undefined; }
  }

  // the swing leaves a fading arc of light on the rim between where it was and where it went
  function trail(fromDeg, toDeg) {
    if (!geo || !trailHost || Math.abs(toDeg - fromDeg) < 1) return;
    const a0 = Math.min(fromDeg, toDeg);
    const a1 = Math.max(fromDeg, toDeg);
    trailHost.textContent = '';
    trailHost.appendChild(svg('path', { d: arcD(geo.pivot.x, geo.pivot.y, geo.ri - 8, a0, a1), class: 'orr-arcrail__trail', 'stroke-width': 1.4 }));
  }

  // The size the last build seated the dial for: an observer report of that same size is not a resize.
  let builtW = -1; let builtH = -1;
  // The measurements the last build was decided on. Every build runs its read pass (one layout);
  // when every number it reads — host size, verb boxes, head lengths, the probes, the painted ink —
  // equals what the previous build read, the write pass would write the same seats again, so it is
  // skipped. Words change size when fonts load or the dial's type rules apply with the host size, text
  // and fonts.status all unchanged, so the decision rests on the measured sizes, not on a signature of
  // their causes. A build that changed the page makes the NEXT build's reads differ, so the dial still
  // converges (the second pass sees painted rects the first lacked) and then stops.
  let lastKey = null;
  function build(force = false) {
    const W = host.clientWidth || doc.documentElement.clientWidth;
    const H = host.clientHeight || doc.documentElement.clientHeight;
    builtW = host.clientWidth; builtH = host.clientHeight;
    let all = rows();
    // harvest the words the last build's heads actually render before this pass re-engraves them
    const localeTag = (doc.documentElement && doc.documentElement.getAttribute('data-locale')) || '';
    if (localeTag !== headTextLocale) { headTextByGroup.clear(); headWidthByGroup.clear(); headTextLocale = localeTag; }
    if (grouped) for (const h of heads) {
      if (h && h.cont) continue;   // a continuation row's legend is blank on purpose
      const t = h && h.node && typeof h.node.querySelector === 'function' ? h.node.querySelector('.orr-arcrail__legend') : null;
      if (t && h.group != null) headTextByGroup.set(h.group, t.textContent);
      // per-em, not px: a carried width measured at last pass's head size would under- or
      // over-plan the split whenever stacked flips the size (REV: store the em ratio, the
      // split re-scales it by the size it is planning)
      // stored at the normal form's tracking: a head measured in the tight form gets back the
      // tracking it gave up, so either form can plan from it (the split re-tracks per form)
      if (h.group != null && h.w > 0) {
        const caps = String((t && t.textContent) || h.group).length;
        headWidthByGroup.set(h.group, h.w / (h.size > 0 ? h.size : 1) + (h.tight ? caps * (HEAD_TRACK - HEAD_TRACK_TIGHT) : 0));
      }
    }
    // ── READ PASS ────────────────────────────────────────────────────────────────────────────
    // Everything this build needs from the browser's layout is read here, before the first style or
    // DOM write, so the page lays out once for all of it (a read after a write is a forced layout, and
    // the old per-verb measure-then-seat loop paid one per row). The probes are the only thing mounted
    // first: they must exist to be measured, and they are read in this same pass.
    const wasTight = host.classList.contains('orr-arcrail-host--tight');
    const mountProbes = () => {
      const out = [];
      for (const row of all) {
        if (row.group == null || out.some((p) => p.g === row.group)) continue;
        const t = svg('text', { class: 'orr-arcrail__legend', x: '-9999', y: '-9999', style: 'font-size:20px' });
        t.textContent = headTextByGroup.get(row.group) ?? String(row.group).toUpperCase();
        layer.appendChild(t);
        out.push({ g: row.group, t });
      }
      return out;
    };
    // the head's width per em, measured NOW in the form being planned: a legend engraved off the
    // dial at a fixed size reads the fonts as they are this pass. A width carried from the last
    // build can predate the face loading (the fallback's caps run ~15 % narrower), which planned
    // a row whole that the loaded head then ran past the runway — or split one that fits.
    const readProbes = (probes) => {
      const fresh = new Map();
      for (const { g, t } of probes) {
        let w = 0;
        try { w = t.getComputedTextLength() || 0; } catch (_) { w = 0; }
        fresh.set(g, w > 0 ? w / 20 : null);
      }
      for (const { t } of probes) t.remove();
      return fresh;
    };
    const probes0 = grouped && !wasTight ? mountProbes() : null;
    const hostRect = grouped || typeof clearOf === 'function' ? host.getBoundingClientRect() : null;
    // clearOf: the screen's own words the dial's rings break round, read before the rail is rewritten
    const clearBoxes = typeof clearOf === 'function'
      ? (clearOf() || []).filter((e) => e && typeof e.getBoundingClientRect === 'function').map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0)
      : [];
    // Each verb's box and painted ink from the last pass, and the awake word's overhang below its box.
    // The painted rect only exists once a pass has seated the list, so the first build estimates and
    // the rebuilds converge.
    const inkOf = new Map();
    let awakeDrop = 0;
    if (grouped) {
      const inkRange = typeof doc.createRange === 'function' ? doc.createRange() : null;
      // the overhang the AWAKE verb carries below its box — any verb can take the wake next, so a
      // ceiling plans every sleeping verb as if it were already the awake one
      const awakeEl = list.querySelector('[data-awake]');
      if (awakeEl && inkRange) {
        try {
          inkRange.selectNodeContents(awakeEl);
          const tr = inkRange.getBoundingClientRect();
          const br = awakeEl.getBoundingClientRect();
          if (tr.height > 0 && br.height > 0) awakeDrop = Math.max(0, tr.bottom - br.bottom);
        } catch (_) {}
      }
      for (const row of all) for (const li of row.items) {
        const b = li.querySelector('button') || li;
        const rec = { box: b.offsetHeight || 40, offH: b.offsetHeight || 0, top: li.style.top, awake: b.hasAttribute('data-awake'), painted: null };
        if (rec.top) {
          const br = b.getBoundingClientRect();
          if (br.height > 0) {
            rec.painted = br.bottom - hostRect.top;
            if (inkRange) {
              try {
                inkRange.selectNodeContents(b);
                const tr = inkRange.getBoundingClientRect();
                if (tr.height > 0) rec.painted = Math.max(rec.painted, tr.bottom - hostRect.top);
              } catch (_) {}
            }
          }
        }
        inkOf.set(li, rec);
      }
    }
    let fresh0 = probes0 ? readProbes(probes0) : null;
    // the measured state this build would be decided on: if it is the one the last build saw, the seats
    // it would write are the seats already on the page
    const rd = (n) => (Number.isFinite(n) ? Math.round(n * 100) : 'x');
    const key = [host.clientWidth, host.clientHeight, doc.fonts ? doc.fonts.status : '', localeTag, wasTight ? 'T' : '',
      host.classList.contains('orr-arcrail-host--arriving') ? 'a' : '', root.classList.contains('is-arriving') ? 'A' : '',
      rd(awakeDrop), hostRect ? [hostRect.left, hostRect.top, hostRect.width, hostRect.height].map(rd).join(',') : '',
      clearBoxes.map((b) => [b.left, b.top, b.width, b.height].map(rd).join(',')).join(';'),
      fresh0 ? [...fresh0.entries()].map(([g, v]) => `${g}=${rd(v)}`).join(',') : '',
      all.map((row) => `${row.group ?? ''}[${row.items.map((li) => {
        const b = li.querySelector('button') || li;
        const rec = inkOf.get(li);
        return `${li.textContent}:${rd(b.offsetHeight)}:${rd(li.offsetWidth)}${rec ? `:${rec.top}:${rd(rec.painted)}:${rec.awake ? 1 : 0}` : ''}`;
      }).join('|')}]`).join(';'),
      heads.map((h) => {
        const t = h && h.node && typeof h.node.querySelector === 'function' ? h.node.querySelector('.orr-arcrail__legend') : null;
        let w = 0;
        if (t && !h.cont) { try { w = t.getComputedTextLength() || 0; } catch (_) { w = 0; } }
        return `${t ? t.textContent : ''}:${rd(w)}`;
      }).join(';')].join('#');
    if (!force && key === lastKey) return;
    lastKey = key;
    // a re-seat inside the arrival window would replay the head/rule entrances on the new nodes —
    // the entrance is a first-open gesture, not a relayout one. Strip the class once heads have
    // painted: a relayout exists because the seat was wrong, so verbs snapping to the corrected
    // seat beats heads re-fading over and over (REV)
    if (heads.length && host.classList.contains('orr-arcrail-host--arriving')) host.classList.remove('orr-arcrail-host--arriving');
    // past this line the build writes: the normal form first, the tight form only if it must
    host.classList.remove('orr-arcrail-host--tight');
    if (wasTight && grouped) fresh0 = readProbes(mountProbes());
    // clustered: every verb its own tick, a wider gap where its group changes, the group's name
    // engraved on the rim beside its cluster
    const gaps = [];
    if (clustered) all.forEach((row, i) => { if (i > 0 && (row.items[0].dataset.group || '') !== (all[i - 1].items[0].dataset.group || '')) gaps.push(i); });
    // extraGap: lines of air before the `extra` rows (the title keeps its reference line on its
    // stop when a verb is absent)
    const firstExtra = all.findIndex((row) => row.items.some((li) => extra.includes(li)));
    if (extraGap > 0 && firstExtra > 0) gaps.push([firstExtra, extraGap]);
    geo = arcRailGeometry(W, H, all.length, { span, pivotY, gaps, place });
    // A grouped row's verbs run one line right of its anchor; a longer localization can run the
    // line past the host's right edge, where the tail verbs clip (D136). Measure each row's seated
    // width and split the overruns into consecutive rows that share the head name — the dial
    // simply carries one more stop per split, the way a chapter continues over the page.
    let seatOpts = ROW_SEAT;
    if (grouped) {
      // plan at HEAD_MAX, not `headSize`: the size resolves later in this same pass, so the value
      // in scope here is the LAST pass's — a grow-transition build would under-plan the head term
      // and keep a row whole whose real head runs it past the runway (REV-D169.2)
      const headText = (g) => headTextByGroup.get(g);
      const capsOf = (g) => String(headTextByGroup.get(g) ?? g).length;
      const plan = (tight) => {
        const opts = tight ? ROW_SEAT_TIGHT : ROW_SEAT;
        // the normal form was probed in the read pass; the tight form (rare) probes under its own class
        const fresh = tight ? readProbes(mountProbes()) : fresh0;
        const carried = (g) => {
          const m = headWidthByGroup.get(g);
          return m > 0 && tight ? m - capsOf(g) * (HEAD_TRACK - HEAD_TRACK_TIGHT) : m;
        };
        const est = (g) => (fresh.get(g) > 0 ? fresh.get(g)
          : headWidthByGroup.get(g) > 0 ? carried(g) : (tight ? capsOf(g) * 0.88 : null));
        const rowsOut = splitGroupedRowsForWidth(all, W, geo, headText, HEAD_MAX, est, opts);
        const g2 = rowsOut !== all ? arcRailGeometry(W, H, rowsOut.length, { span, pivotY, gaps, place }) : geo;
        return { rowsOut, g2, opts, fits: groupedRowsFit(rowsOut, W, g2, headText, HEAD_MAX, est, opts) };
      };
      // the normal seat first, measured without the tight cut; only a host where it still runs a
      // row past the edge takes the tight form (the verbs re-measure under it before it plans)
      let chosen = plan(false);
      if (!chosen.fits) {
        host.classList.add('orr-arcrail-host--tight');
        chosen = plan(true);
      }
      seatOpts = chosen.opts;
      if (chosen.rowsOut !== all) {
        all = chosen.rowsOut;
        geo = chosen.g2;
      }
    }
    seatedRows = all;
    layer.setAttribute('viewBox', `0 0 ${W} ${H}`);
    layer.textContent = '';
    const { pivot, re, ri, angles } = geo;
    // the emblem and its glow, centred on the pivot
    const size = re * 2;
    // a pool of shadow reaching past the verbs: they read over any world (the held flight, the rock)
    const reach = ri + 420;
    // an outer orbit of fine ticks round the emblem, counter-drifting
    pxFace = svg('g', { class: 'orr-arcrail__px' });
    if (!emblemUrl) pxFace.appendChild(drawFace(pivot, re));
    layer.appendChild(pxFace);
    // the rim scale is the brightest tier: bone ticks over a soft bloom, a lit rim ring
    const orbit = svg('g', { class: 'orr-arcrail__orbit', style: `transform-origin:${pivot.x}px ${pivot.y}px` });
    const rimTicks = ticksD(pivot.x, pivot.y, re + 9, 144, { len: 3, major: 12, majorLen: 8, inward: false });
    orbit.appendChild(svg('path', { d: rimTicks, class: 'orr-bloom orr-hi', 'stroke-width': 4, opacity: '.18' }));
    orbit.appendChild(svg('path', { d: rimTicks, stroke: 'rgb(236 230 216 / .72)', 'stroke-width': 1.5, fill: 'none' }));
    pxOrbit = svg('g', { class: 'orr-arcrail__px' });
    pxOrbit.appendChild(orbit);
    layer.appendChild(pxOrbit);
    pxRim = svg('g', { class: 'orr-arcrail__px' });
    pxRim.append(
      svg('path', { d: arcD(pivot.x, pivot.y, re + 4, 0, 360), class: 'orr-bloom orr-hi', 'stroke-width': 5, opacity: '.1' }),
      svg('path', { d: arcD(pivot.x, pivot.y, re + 4, 0, 360), class: 'orr-band', style: '--orr-w-band:9px; --orr-band-a:.22' }),
      svg('path', { d: arcD(pivot.x, pivot.y, re + 4, 0, 360), class: 'orr-edge', style: '--orr-edge-a:.7; --orr-w-edge:1.75px' }),
    );
    layer.appendChild(pxRim);
    glintBloom = svg('path', { d: '', class: 'orr-bloom orr-hand', 'stroke-width': 8, opacity: '.18' });
    glint = svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 1.4, opacity: '.55' });
    layer.append(glintBloom, glint);
    // the rail: an arc of light through the verbs' ticks
    const a0 = angles[0] - 8;
    const a1 = angles[angles.length - 1] + 8;
    layer.appendChild(svg('path', { d: arcD(pivot.x, pivot.y, ri - 8, a0, a1), class: 'orr-band', style: '--orr-w-band:7px; --orr-band-a:.2' }));
    layer.appendChild(svg('path', { d: arcD(pivot.x, pivot.y, ri - 8, a0, a1), class: 'orr-core orr-rest orr-arcrail__rail', 'stroke-width': 1.5, pathLength: 1 }));
    layer.appendChild(svg('path', { d: arcD(pivot.x, pivot.y, ri - 8, a0, a1), class: 'orr-bloom orr-rest', 'stroke-width': 4, opacity: '.12' }));
    ticks = angles.map((a) => {
      const [tx0, ty0] = polar(pivot.x, pivot.y, ri - 13, a);
      const [tx1, ty1] = polar(pivot.x, pivot.y, ri - 3, a);
      const t = svg('path', { d: `M ${tx0.toFixed(1)} ${ty0.toFixed(1)} L ${tx1.toFixed(1)} ${ty1.toFixed(1)}`, class: 'orr-core orr-hi orr-arcrail__tick', 'stroke-width': 2.2 });
      layer.appendChild(t);
      return t;
    });
    if (clustered) {
      let start = 0;
      for (let i = 1; i <= all.length; i += 1) {
        const g = all[start].items[0].dataset.group;
        const next = i < all.length ? all[i].items[0].dataset.group : Symbol('end');
        if (next !== g) {
          if (g) {
            // a sector on the ring: a thin bracket arc over the cluster, its name curved along it
            const sa = angles[start] - 3;
            const sb = angles[i - 1] + 3;
            const rb = re + 22;
            layer.appendChild(svg('path', { d: arcD(pivot.x, pivot.y, rb, sa, sb), stroke: 'rgb(232 226 212 / .38)', 'stroke-width': 1, fill: 'none' }));
            for (const a of [sa, sb]) {
              const [e0x, e0y] = polar(pivot.x, pivot.y, rb - 4, a); const [e1x, e1y] = polar(pivot.x, pivot.y, rb + 1, a);
              layer.appendChild(svg('path', { d: `M ${e0x.toFixed(1)} ${e0y.toFixed(1)} L ${e1x.toFixed(1)} ${e1y.toFixed(1)}`, stroke: 'rgb(232 226 212 / .38)', 'stroke-width': 1 }));
            }
            const mid = (sa + sb) / 2;
            layer.appendChild(circularText(pivot.x, pivot.y, rb - 8, String(g).toUpperCase(),
              { startDeg: mid + 90, size: 11.5, className: 'orr-arcrail__sector', anchor: 'middle', upright: true }));
          }
          start = i;
        }
      }
    } else if (engraving) {
      // the emblem's name on its rim: a chosen bearing (the title letters its upper-left quarter) or past the verbs
      const big = engravingDeg != null;
      const words = String(typeof engraving === 'function' ? engraving(W, H) : engraving).toUpperCase();
      layer.appendChild(circularText(pivot.x, pivot.y, re + (big ? 26 : 22), words,
        { startDeg: big ? engravingDeg : a1 + 34, size: big ? (H <= 800 ? 9 : 11) : 8, className: big ? 'orr-arcrail__lettering' : 'orr-micro', anchor: 'middle', upright: true }));
    }
    // clearOf: the dial's face, rings and scales break round the screen's own words (the title's name and
    // kicker), the way a dial's rule breaks for its numeral; the Hand and the verbs stay whole
    if (typeof clearOf === 'function') {
      const hr = hostRect;
      const boxes = clearBoxes;
      if (boxes.length) {
        const id = `orr-arcrail-clear-${++clearSeq}`;
        const m = svg('mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H });
        m.appendChild(svg('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' }));
        // A clear ZONE, not a cut-out (UI polish 2026-10-12): a box knocked out of the rings left every
        // stroke ending flush against a letter, and a padded box read as a rectangle cut through the
        // dial. Instead the dial rises out of the dark BELOW the words: nothing of it is drawn above
        // their foot (plus a share of their height), and it fades up over a soft band under them, so
        // the name stands in open air with the rings coming up beneath it. A static gradient, not a
        // blur filter — the masked group holds the drifting orbit, and a filter would re-run per frame.
        const right = Math.max(...boxes.map((b) => b.left + b.width)) - hr.left;
        const foot = Math.max(...boxes.map((b) => b.top + b.height)) - hr.top;
        const h = Math.max(12, ...boxes.map((b) => b.height));
        const y0 = foot + h * 0.22;
        const y1 = y0 + h * 1.3;
        const x1 = right + h * 0.9;
        const gid = `${id}-fade`;
        const fade = svg('linearGradient', { id: gid, gradientUnits: 'userSpaceOnUse', x1: '0', y1: y0.toFixed(1), x2: '0', y2: y1.toFixed(1) });
        fade.append(
          svg('stop', { offset: '0', 'stop-color': '#000' }),
          svg('stop', { offset: '.55', 'stop-color': '#7a7a7a' }),
          svg('stop', { offset: '1', 'stop-color': '#fff' }),
        );
        m.appendChild(fade);
        m.appendChild(svg('rect', { x: 0, y: 0, width: x1.toFixed(1), height: y0.toFixed(1), fill: '#000' }));
        m.appendChild(svg('rect', { x: 0, y: y0.toFixed(1), width: x1.toFixed(1), height: (y1 - y0).toFixed(1), fill: `url(#${gid})` }));
        const defs = svg('defs'); defs.appendChild(m);
        const back = svg('g', { mask: `url(#${id})` });
        while (layer.firstChild) back.appendChild(layer.firstChild);
        layer.append(defs, back);
      }
    }
    leader = svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 1.2, opacity: '.9' });
    layer.appendChild(leader);
    // the Hand: trail, counterweight, bloom, the tapered blade, the hub cap, one bead on the rim
    trailHost = svg('g');
    tail = svg('path', { d: '', fill: 'var(--dp-hand, #f2b950)', opacity: '.8' });
    bladeBloom = svg('path', { d: '', class: 'orr-bloom orr-hand', 'stroke-width': 5, opacity: '.2' });
    blade = svg('path', { d: '', fill: 'var(--dp-hand, #f2b950)' });
    core = svg('path', { d: '', stroke: 'rgb(255 244 214)', 'stroke-width': 1, 'stroke-linecap': 'round', opacity: '.85', fill: 'none' });
    const hub = svg('g');
    // the hub: a soft glow, a dark well with a fine bone rim, and a flat amber disc at its heart
    hub.append(
      svg('circle', { cx: pivot.x, cy: pivot.y, r: 22, class: 'orr-bloom orr-hand', 'stroke-width': 10, opacity: '.12', fill: 'none' }),
      svg('circle', { cx: pivot.x, cy: pivot.y, r: 16, fill: 'rgb(4 6 9 / .92)', stroke: 'rgb(236 230 216 / .55)', 'stroke-width': 1 }),
      // a flat amber disc: light, not a lens (no gradient ball, no specular crescent)
      svg('circle', { cx: pivot.x, cy: pivot.y, r: 8, fill: 'var(--dp-hand, #f2b950)' }),
    );
    beadBloom = svg('circle', { r: 8, fill: 'var(--dp-hand, #f2b950)', opacity: '.22' });
    bead = svg('circle', { r: 3.4, fill: 'var(--dp-hand-hot, #ffd98c)' });
    layer.append(trailHost, tail, bladeBloom, blade, core, hub, beadBloom, bead);
    // the rules fade along their own length rather than sitting on the world as a drawn line: one
    // gradient in bone for the rest state, the same shape in amber for the row the Hand is on. Each
    // head owns its pair, in USER space — a hairline is a horizontal path, and a horizontal path has
    // no height, so an objectBoundingBox gradient would never render it at all.
    const mkRule = (id, x0, x1, from) => {
      const g = svg('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: x0.toFixed(1), y1: '0', x2: x1.toFixed(1), y2: '0' });
      g.append(
        svg('stop', { offset: '0', style: `stop-color:${from}`, 'stop-opacity': '.85' }),
        svg('stop', { offset: '.6', style: `stop-color:${from}`, 'stop-opacity': '.3' }),
        svg('stop', { offset: '1', style: `stop-color:${from}`, 'stop-opacity': '0' }),
      );
      return g;
    };
    const ruleDefs = grouped ? svg('defs') : null;
    if (ruleDefs) layer.appendChild(ruleDefs);
    // ── seat each row ────────────────────────────────────────────────────────────────────────
    // One row per group, seated on its tick. A grouped row is a CATEGORY and the words it owns:
    // the category is a HEAD set above its verbs on its own line, ruled off from them, and its
    // verbs are listed one step in below it. The head is a hit band (its name, its rule and the air
    // between) that focuses the row's first verb, so a category is a place you can go, not a
    // caption. A head is centred over the tick, so the Hand, the bead and the leader all point at
    // the thing they name.
    //
    // The type is written from the dial's own measured row pitch, so the head outranks its verbs by
    // the same grammar at any window height. A row has a real vertical budget — the pitch, less the
    // line the row above already spends on its verbs, less the air a head needs to breathe — and a
    // short window's budget is small enough that a head stacked over its verbs does NOT fit. So the
    // form is chosen by arithmetic, not by hope: a tall window gets the head on its own line above
    // its verbs, a short one keeps the same hierarchy on ONE line (a head far larger than the verbs,
    // with the rule between them), and neither form ever overlaps the row above.
    const pitch = all.length > 1
      ? Math.min(...all.slice(1).map((_, k) => Math.abs(geo.anchors[k + 1].y - geo.anchors[k].y)))
      : Math.max(30, H * 0.055);
    const VERB_LIFT = 13;     // a verb's own line, below its row's tick
    const HEAD_AIR = 7;       // clear space between this head's cap and the row above
    const CAP = 0.72;         // a capital's height above its baseline, in ems
    let stacked = false;
    if (grouped) {
      const mid = clamp(pitch * 0.3, 12, 19);
      const low = clamp(pitch * 0.235, 12, 15.5);
      // Each row's real height, from the buttons the screen already built (read above). The row above
      // a head is the one that sets the head's ceiling, and it is NOT a verb row: Resume is the lamp
      // key and is three times the height, so a budget that assumed "the row above is a verb" let
      // GAME's cap climb straight into RESUME on a mid-height window.
      const boxOf = (row) => row.items.reduce((m, li) => Math.max(m, inkOf.has(li) ? inkOf.get(li).box : 40), 0);
      // a pending wake sits sleeping-weight for the whole swing — including the mount pass and
      // every early convergence relayout — so no element carries the heavy ink to measure and the
      // bound goes under truth for exactly the verb the overhang exists for. Carry the last
      // measured drop: it belongs to the awake weight, not to whichever verb holds it (REV-D169.1)
      if (awakeDrop > 0) lastAwakeDrop = awakeDrop;
      awakeDrop = Math.max(awakeDrop, lastAwakeDrop);
      const bottomOf = (i) => {
        // where a row's own paint ends under the STACKED seat — the only form where this row's ink
        // bounds the head below it: in that form every verb sits VERB_LIFT under its tick, plus
        // whatever ink the layout box cannot see (the lamp key's heavier glyphs and the awake weight
        // reach below offsetHeight; D169). A rect from the previous pass is paint at that pass's seat;
        // the element moves rigidly, so its ink rides the same delta its top is about to take, and the
        // bound stays exact for the seat this pass is deciding (REV: cancel the stale anchor, don't
        // re-read it).
        let bottom = geo.anchors[i].y + VERB_LIFT + boxOf(all[i]) / 2;
        for (const li of all[i].items) {
          const rec = inkOf.get(li);
          if (!rec || !rec.top || rec.painted == null) continue;
          const drift = geo.anchors[i].y + VERB_LIFT - rec.offH / 2 - parseFloat(rec.top);
          let painted = rec.painted;
          if (!rec.awake) painted += awakeDrop;
          bottom = Math.max(bottom, painted + drift);
        }
        return bottom;
      };
      // the tallest head every row can carry: its cap must clear the row above, and its baseline
      // sits 7 px above its own tick
      const room = all.reduce((m, row, k) => {
        if (k === 0 || !row.group) return m;
        const above = bottomOf(k - 1);
        return Math.min(m, (geo.anchors[k].y - 7 - above - HEAD_AIR) / CAP);
      }, Infinity);
      stacked = room >= 13;
      headSize = stacked
        ? Math.min(HEAD_MAX, room)
        // one line: the head shares its row, so only the row's own height bounds it
        : clamp(pitch * 0.52, 13, HEAD_MAX);
      host.style.setProperty('--orr-head', `${headSize.toFixed(1)}px`);
      host.style.setProperty('--orr-verb', `${mid.toFixed(1)}px`);
      host.style.setProperty('--orr-verb-low', `${low.toFixed(1)}px`);
      host.classList.toggle('orr-arcrail-host--stacked', stacked);
    } else {
      host.classList.remove('orr-arcrail-host--stacked');
    }
    heads = [];
    // Write pass one: the heads are engraved (text and place, no measuring) ...
    const made = all.map((row, i) => {
      const { x, y } = geo.anchors[i];
      if (!(grouped && row.group)) return null;
      const head = svg('g', { class: 'orr-arcrail__head', 'data-row': String(i) });
      head.style.setProperty('--orr-delay', `${100 + i * 42}ms`);
      // stacked: the head's baseline sits on its own line above the row's tick. one line: it shares
      // the row, so it is seated on the row's centre like a verb, and only its size separates them.
      const hy = stacked ? y - 7 : y + headSize * 0.35;
      // a split row continues the row above: it carries no second copy of the name (960×540 read
      // REFERENCE twice), only its rule, and its verbs hang at the same indent as the first line's
      const prevIdx = i - 1;
      const cont = !!(prevIdx >= 0 && all[prevIdx].group === row.group && all[prevIdx].group != null);
      const legend = svg('text', { x: (x + 8).toFixed(1), y: hy.toFixed(1), class: 'orr-arcrail__legend' });
      legend.textContent = cont ? '' : (headTextByGroup.get(row.group) ?? String(row.group).toUpperCase());
      if (cont) head.setAttribute('class', 'orr-arcrail__head orr-arcrail__head--cont');
      head.appendChild(legend);
      layer.appendChild(head);
      return { head, legend, cont };
    });
    // ... then READ PASS TWO: every head's text length, every verb's height and width, in one layout
    // (the verbs' seats are written after, so none of these reads follows a seat write) ...
    const sized = new Map();
    for (const row of all) for (const li of row.items) {
      const button = li.querySelector('button') || li;
      sized.set(li, { bh: button.offsetHeight || 40, w: li.offsetWidth });
    }
    const headWs = made.map((m) => {
      if (!m || m.cont) return 0;
      let w = 0;
      try { w = m.legend.getComputedTextLength() || 0; } catch (_) { w = 0; }
      if (!(w > 0)) w = String(m.legend.textContent).length * headSize * 0.86;
      return w;
    });
    // ... then write pass two: the seats, from the sizes above.
    // (the emblem and its glow are placed here, after the reads: they size nothing the reads need)
    Object.assign(emblem.style, { width: `${size}px`, height: `${size}px`, left: `${pivot.x - re}px`, top: `${pivot.y - re}px` });
    Object.assign(glow.style, { width: `${reach * 2}px`, height: `${reach * 2}px`, left: `${pivot.x - reach}px`, top: `${pivot.y - reach}px` });
    all.forEach((row, i) => {
      const { x, y } = geo.anchors[i];
      // seat: how far past its tick a row's first word starts (a screen whose awake word steps
      // toward the dial passes more, so the stepped word never lands on the tick or the leader)
      const seatPx = typeof seat === 'function' ? Number(seat(W, H)) || 6 : seat;
      let cursor = x + seatPx;
      let rowTop = y;
      let head = null;
      let record = null;
      let headW = 0;
      const m = made[i];
      if (m) {
        head = m.head;
        const prev = heads.length ? heads[heads.length - 1] : null;
        headW = m.cont ? (prev ? prev.w : 0) : headWs[i];
        record = { node: head, row: i, group: row.group, w: headW, size: headSize, tight: seatOpts === ROW_SEAT_TIGHT, cont: m.cont, rest: `${ruleRest}-${i}`, lit: `${ruleLit}-${i}` };
        // stacked: the verbs are listed one step IN, on their own line under the head. one line: they
        // follow the head along the row, the rule's short bridge between.
        cursor = stacked ? x + 20 : x + seatOpts.bridge + headW;
      }
      let rowH = 0;
      row.items.forEach((li, k) => {
        const bh = sized.get(li).bh;
        // stacked: the verbs sit on their own line under the rule the head ruled off. one line:
        // they follow the head along the row's own line.
        const ly = stacked ? y + VERB_LIFT : y;
        // left/top only: a screen's own arrival (kit stamp) owns the item's transform
        li.style.left = `${Math.round(cursor)}px`;
        li.style.top = `${Math.round(ly - bh / 2)}px`;
        li.dataset.row = String(i);
        if (k === 0) li.style.setProperty('--orr-i', String(i));   // the arrival, in build order
        rowH = Math.max(rowH, bh);
        rowTop = Math.min(rowTop, ly - bh / 2);
        cursor += (sized.get(li).w || 120) + (grouped ? seatOpts.gap : ROW_GAP);
      });
      if (head) {
        // the rule: out from the head's end. Stacked, it divides the head from its verbs on the line
        // between them, over the width of the verbs it owns, fading as it runs out over the held world.
        // On one line it only bridges head to verbs: drawn at the head's optical centre, that height is
        // the smaller verbs' cap line, so run on under them it struck through every verb's caps
        // (960×540 read SETTINGS SAVE LOAD crossed out). It is a dash on the row's shared centre,
        // 4px off the head's end and 6px short of the first verb.
        const rx0 = stacked ? x + 16 + headW : x + 12 + headW;
        const firstVerb = x + seatOpts.bridge + headW;
        const rowEnd = stacked ? Math.max(rx0 + 40, cursor - seatOpts.gap) : Math.max(rx0 + 22, cursor - seatOpts.gap + 2);
        const rx1 = stacked ? rowEnd : Math.max(rx0 + 6, firstVerb - 6);
        const ry = stacked ? y + 1 : y;
        ruleDefs.append(
          mkRule(record.rest, rx0, rx1, 'rgb(232 226 212)'),
          mkRule(record.lit, rx0, rx1, 'var(--dp-hand, #f2b950)'),
        );
        head.appendChild(svg('path', {
          class: 'orr-arcrail__rule',
          d: `M ${rx0.toFixed(1)} ${ry.toFixed(1)} L ${rx1.toFixed(1)} ${ry.toFixed(1)}`,
          'stroke-width': 1.25, pathLength: 1, stroke: `url(#${record.rest})`,
        }));
        // …and the head's own band: name, rule and the air between, never over its verbs' boxes, so
        // the category is a target that focuses the row's first verb instead of a caption to read.
        const bandTop = stacked ? y - headSize - 8 : y - Math.max(headSize, rowH) / 2 - 4;
        const bandBottom = stacked ? Math.max(y - rowH / 2 + 3, y - 2) : bandTop + Math.max(headSize, rowH) + 8;
        head.appendChild(svg('rect', {
          class: 'orr-arcrail__headhit', x: (x + 2).toFixed(1), y: bandTop.toFixed(1),
          width: (rowEnd + 12 - x).toFixed(1), height: Math.max(14, bandBottom - bandTop).toFixed(1), rx: 3,
        }));
        heads.push(record);
      }
      if (row.group && !grouped) {
        const t = svg('text', { x: (x + 8).toFixed(1), y: (rowTop - 2).toFixed(1), 'font-size': 9, class: 'orr-arcrail__group' });
        t.textContent = String(row.group).toUpperCase();
        layer.appendChild(t);
      }
    });
    // a grouped dial's rows run out over the held world: the shadow pool stretches into an ellipse whose
    // dark core reaches the end of the longest row, so every verb reads over any world behind it
    if (grouped) {
      let maxRight = 0;
      for (const li of items()) maxRight = Math.max(maxRight, (parseFloat(li.style.left) || 0) + (sized.has(li) ? sized.get(li).w : li.offsetWidth || 0));
      const hx = Math.max(reach, (maxRight - pivot.x) / 0.6);
      Object.assign(glow.style, { width: `${Math.round(hx * 2)}px`, height: `${Math.round(reach * 2)}px`, left: `${Math.round(pivot.x - hx)}px`, top: `${Math.round(pivot.y - reach)}px` });
    }
    paintHand(handSpring.value);
    lightTick(handIndex);
    // a width split re-indexes the rows beneath the Hand: re-stop it on the awake verb's own row,
    // not the degree it last swung to (REV-D136b.7). The re-deal can keep the same index while
    // moving its angle, so the same-index guard would leave the needle on a stale degree — with
    // instant:true pointAt re-sets regardless (REV: it moves the ANGLE, not only the index).
    // A mid-swing build has no awake verb yet; its pending target owns the aim instead.
    const reStop = awakeButton || pendingWake;
    if (grouped && reStop) {
      const ai = indexOf(reStop);
      if (ai >= 0) pointAt(ai, { instant: true });
    }
  }

  function lightTick(index) {
    // a grouped dial: the row the Hand stops on is the CATEGORY it stopped at, so that category's
    // head goes bright and its rule lights amber — the row says which one it is before you read it
    if (grouped) {
      for (const head of heads) {
        const lit = head.row === index;
        head.node.classList.toggle('is-lit', lit);
        const rule = head.node.querySelector('.orr-arcrail__rule');
        if (rule) rule.setAttribute('stroke', `url(#${lit ? head.lit : head.rest})`);
      }
    }
    ticks.forEach((t, i) => {
      t.setAttribute('class', `orr-core ${i === index ? 'orr-hand' : 'orr-hi'} orr-arcrail__tick`);
      t.setAttribute('opacity', i === index ? '1' : '.5');
    });
    // the lit verb alone gets a leader from the rail out to its word
    if (leader && geo && index >= 0 && index < geo.angles.length) {
      const [x0, y0] = polar(geo.pivot.x, geo.pivot.y, geo.ri - 13, geo.angles[index]);
      const [x1, y1] = polar(geo.pivot.x, geo.pivot.y, geo.ri + 4, geo.angles[index]);
      leader.setAttribute('d', `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`);
    }
  }

  function pointAt(index, { instant = false } = {}) {
    if (!geo || index < 0 || index >= geo.angles.length) return;
    if (index === handIndex && !instant) return;
    if (handIndex >= 0 && !instant) trail(handSpring.value, geo.angles[index]);
    handIndex = index;
    handSpring.set(geo.angles[index], { instant });
    lightTick(index);
  }

  // exactly one word is awake: the hovered/focused one, else the screen's current one
  let awakeButton = null;
  let pendingWake;
  function applyWake(button) {
    if (button === awakeButton) return;
    if (awakeButton) awakeButton.removeAttribute('data-awake');
    awakeButton = button || null;
    if (awakeButton) awakeButton.setAttribute('data-awake', '');
  }
  function wake(button) {
    // the previous word goes dark at once; the new one waits for the needle (see paintHand)
    if (button === awakeButton) { pendingWake = undefined; return; }
    if (awakeButton) { awakeButton.removeAttribute('data-awake'); awakeButton = null; }
    pendingWake = button || null;
    if (handIndex >= 0 && geo && Math.abs(handSpring.value - geo.angles[handIndex]) < 5) { applyWake(pendingWake); pendingWake = undefined; }
  }
  const buttonOf = (node) => (node && typeof node.closest === 'function' ? node.closest('button') : null);
  const restButton = () => {
    for (const li of items()) {
      const b = li.querySelector('[aria-current="true"]') || null;
      if (b) return b;
    }
    return list.querySelector('.dp-lit__item--primary') || null;
  };

  const indexOf = (node) => seatedRows.findIndex((row) => row.items.some((li) => li.contains(node)));
  // ── the CATEGORY is a control ────────────────────────────────────────────────────────────
  // A head (its name, its rule, the air between) is its own target on a grouped dial. Reaching for
  // a category lifts its whole run of verbs, swings the Hand to its stop and focuses that row's
  // first verb — the same place ArrowDown would take you — so the hierarchy is something you move
  // through, not something you read past. Nothing is added to the list: it is the same buttons.
  const rowButtons = (row) => row.items.map((li) => li.querySelector('button') || li);
  const headOf = (node) => (node && typeof node.closest === 'function' ? node.closest('.orr-arcrail__head') : null);
  const liftRow = (index) => {
    for (const row of seatedRows) for (const li of row.items) {
      if (index >= 0 && li.dataset.row === String(index)) li.setAttribute('data-head-hover', '');
      else li.removeAttribute('data-head-hover');
    }
  };
  const onHeadOver = (e) => {
    const head = headOf(e.target);
    if (!head) return;
    const i = Number(head.getAttribute('data-row'));
    const row = seatedRows[i];
    if (!row) return;
    liftRow(i);
    const first = rowButtons(row)[0];
    // hover takes focus here too, so the mouse and the keyboard still share one awake word
    if (first && doc.activeElement !== first) { try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); } }
    pointAt(i);
  };
  const onHeadOut = (e) => {
    const head = headOf(e.target);
    if (!head) return;
    if (headOf(e.relatedTarget) === head) return;
    // the lift belongs to the row the pointer is really over: a verb inside it, or nothing
    const active = doc.activeElement;
    liftRow(active ? indexOf(active) : -1);
  };
  const onHeadDown = (e) => {
    const head = headOf(e.target);
    if (!head) return;
    const row = seatedRows[Number(head.getAttribute('data-row'))];
    const first = row && rowButtons(row)[0];
    if (!first) return;
    e.preventDefault();
    if (doc.activeElement !== first) { try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); } }
  };
  const restIndex = () => {
    const all = seatedRows;
    const current = all.findIndex((row) => row.items.some((li) => li.querySelector('[aria-current="true"], .dp-lit__item--primary')));
    return current >= 0 ? current : 0;
  };
  const onOver = (e) => {
    const b = buttonOf(e.target);
    const i = indexOf(e.target);
    if (i < 0 || !b) return;
    // hover takes focus, so the mouse and the keyboard share the one awake word
    if (doc.activeElement !== b) { try { b.focus({ preventScroll: true }); } catch (_) {} }
    liftRow(i);
    pointAt(i);
    wake(b);
  };
  const onFocus = (e) => { const i = indexOf(e.target); if (i >= 0) { liftRow(i); pointAt(i); wake(buttonOf(e.target)); } };
  const onLeave = () => {
    const active = doc.activeElement;
    const i = active ? indexOf(active) : -1;
    liftRow(i);
    if (i >= 0) { pointAt(i); wake(buttonOf(active)); return; }
    pointAt(restIndex());
    wake(restButton());
  };
  // a grouped dial is a grid of stops: up/down step between CATEGORIES (to the row's first verb),
  // left/right along one, Home/End to the ends. Capture phase, so the list's one-dimensional roving
  // never sees it.
  const onKey = (e) => {
    if (!grouped || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const active = doc.activeElement;
    const all = seatedRows;
    const ri0 = active ? indexOf(active) : -1;
    if (ri0 < 0) return;
    const buttons = rowButtons;
    const flat = all.flatMap(buttons);
    const at = flat.indexOf(buttonOf(active) || active);
    let target = null;
    if (e.key === 'Home') target = buttons(all[0])[0];
    else if (e.key === 'End') target = buttons(all[all.length - 1])[0];
    else if (e.key === 'ArrowDown' && ri0 < all.length - 1) target = buttons(all[ri0 + 1])[0];
    else if (e.key === 'ArrowUp' && ri0 > 0) target = buttons(all[ri0 - 1])[0];
    else if (e.key === 'ArrowRight' && at >= 0 && at < flat.length - 1) target = flat[at + 1];
    else if (e.key === 'ArrowLeft' && at > 0) target = flat[at - 1];
    // an edge of the grid is a held key, not a dead one: the needle keeps turning the short way
    // from the row the dial would have wrapped to, so Up at the top walks back down the list.
    if (!target) {
      const wrapped = e.key === 'ArrowDown' ? all[0] : e.key === 'ArrowUp' ? all[all.length - 1] : null;
      target = wrapped ? buttons(wrapped)[0] : null;
      if (target) e.preventDefault();
    }
    e.preventDefault();
    e.stopPropagation();
    if (target && typeof target.focus === 'function') target.focus();
  };
  // T-S1: the title's signature. The host itself is pointer-transparent (only the verbs take
  // events), so the free pointer is heard on the frame the host was lifted into. While the pointer is
  // over the dial and off the verbs the Hand tracks its bearing on the same stop spring (unwrapped, so
  // it never swings the long way round); the layers drift toward the pointer differentially, the deep
  // face most and the rim housing least. Verb hover/focus still snaps to the stop through pointAt;
  // reduced motion hears nothing and the layers sit at rest.
  const PX_DEPTH = [7, 4, 2];
  function paintParallax(ux, uy) {
    const groups = [pxFace, pxOrbit, pxRim];
    groups.forEach((g, i) => {
      if (!g) return;
      const m = PX_DEPTH[i];
      g.setAttribute('transform', `translate(${(ux * m).toFixed(1)} ${(uy * m).toFixed(1)})`);
    });
  }
  function clearParallax() {
    for (const g of [pxFace, pxOrbit, pxRim]) if (g) g.removeAttribute('transform');
  }
  const motionOff = () => !!(doc.documentElement && doc.documentElement.classList.contains('sf-reduce-motion'));
  const onFreeMove = (e) => {
    if (!freeOn || !geo) return;
    if (motionOff()) { clearParallax(); return; }
    if (!e || typeof e.clientX !== 'number') return;
    const hr = host.getBoundingClientRect();
    const dx = e.clientX - hr.left - geo.pivot.x;
    const dy = e.clientY - hr.top - geo.pivot.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) { clearParallax(); return; }
    const dialR = geo.re * 1.7;
    if (dist > dialR * 1.6) {
      // off the dial: the rings settle home and the Hand returns to its stop
      clearParallax();
      if (handIndex >= 0) handSpring.set(geo.angles[handIndex]);
      return;
    }
    paintParallax(dx / dist, dy / dist);
    if (dist > dialR) {
      if (handIndex >= 0) handSpring.set(geo.angles[handIndex]);
      return;
    }
    // over a verb the stop owns the Hand (onOver snaps it there); elsewhere it follows the pointer
    const t = e.target;
    if (t && typeof t.closest === 'function' && t.closest('li')) return;
    let deg = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    const cur = handSpring.value;
    while (deg - cur > 180) deg -= 360;
    while (deg - cur < -180) deg += 360;
    handSpring.set(deg);
  };
  const onFreeLeave = () => {
    if (!freeOn || !geo) return;
    clearParallax();
    if (handIndex >= 0 && !motionOff()) handSpring.set(geo.angles[handIndex]);
  };
  const freeTarget = freeOn && frame && typeof frame.addEventListener === 'function' ? frame : null;
  if (freeTarget) {
    freeTarget.addEventListener('pointermove', onFreeMove);
    freeTarget.addEventListener('pointerleave', onFreeLeave);
  }
  host.addEventListener('keydown', onKey, true);
  host.addEventListener('pointerover', onOver);
  host.addEventListener('focusin', onFocus);
  host.addEventListener('pointerleave', onLeave);
  let focusOutTimer = 0;
  const onFocusOut = () => { focusOutTimer = setTimeout(onLeave, 0); };
  host.addEventListener('focusout', onFocusOut);
  if (grouped && typeof layer.addEventListener === 'function') {
    // the heads hear the pointer on the layer they are drawn in, so a category is a target
    layer.addEventListener('pointerover', onHeadOver);
    layer.addEventListener('pointerout', onHeadOut);
    layer.addEventListener('pointerdown', onHeadDown);
  }

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    // A ResizeObserver always reports once on observe(); the mount build two lines down has already
    // seated the dial at that size, and each build costs a whole-page layout (60-70 ms mid-fight,
    // on the frame after Esc). Only a real change of the host's size re-seats.
    ro = new ResizeObserver(() => { if (host.clientWidth !== builtW || host.clientHeight !== builtH) build(); });
    ro.observe(host);
  }
  build();
  onLeave();
  // Words are measured to seat a row; they change size once fonts load and the dial's type rules
  // apply, so seat them again then (a row measured early packs its verbs on top of each other).
  const relayout = () => { if (root.isConnected) { build(); paintHand(handSpring.value); } };
  if (typeof requestAnimationFrame === 'function') requestUiFrame(() => requestUiFrame(relayout));
  // Fonts already in when the dial mounts: the mount build measured the real words, and the
  // two-frame relayout above still follows. Only a font that arrives later needs its own pass.
  if (doc.fonts && doc.fonts.status !== 'loaded' && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') doc.fonts.ready.then(relayout, () => {});
  // A grouped row's seat depends on each verb's measured width, and the DOM localization bridge
  // rewrites those words on a microtask after mount (D136): a row seated in English overruns its
  // host the moment its words widen. Re-seat the dial in the same checkpoint the text changes —
  // characterData/childList only, so the seat writes themselves (left/top, data-row) cannot loop.
  let textObserver = null;
  if (grouped && typeof MutationObserver === 'function') {
    textObserver = new MutationObserver(() => { if (root.isConnected) relayout(); });
    textObserver.observe(list, { characterData: true, childList: true, subtree: true });
    // the head legends live on the svg layer, not in the list: a rewritten legend widens the
    // head, and the row's verbs must re-seat behind it. characterData only — build() repaints
    // the layer itself, so watching its childList would re-seat on every repaint forever.
    textObserver.observe(layer, { characterData: true, subtree: true });
  }
  const arrivalTimer = setTimeout(() => {
    root.classList.remove('is-arriving');
    // the heads, their rules and the verbs' rise are a first-open arrival: they must never replay
    // when the rail re-seats itself on a resize or a late font
    host.classList.remove('orr-arcrail-host--arriving');
    // every build so far measured painted bounds through the arrival's translateY — one clean
    // pass now that the rise has settled, or a head stays under-sized for the whole session
    if (root.isConnected) relayout();
  }, 1500);

  return {
    el: root,
    layout: () => build(true),
    /** the verb at rest (the screen resolves its primary after a save scan) */
    rest() { onLeave(); },
    get geometry() { return geo; },
    dispose() {
      clearTimeout(arrivalTimer);
      clearTimeout(focusOutTimer);
      handSpring.stop();
      if (ro) ro.disconnect();
      if (textObserver) textObserver.disconnect();
      if (freeTarget) {
        freeTarget.removeEventListener('pointermove', onFreeMove);
        freeTarget.removeEventListener('pointerleave', onFreeLeave);
      }
      if (grouped && typeof layer.removeEventListener === 'function') {
        layer.removeEventListener('pointerover', onHeadOver);
        layer.removeEventListener('pointerout', onHeadOut);
        layer.removeEventListener('pointerdown', onHeadDown);
      }
      host.removeEventListener('keydown', onKey, true);
      host.removeEventListener('pointerover', onOver);
      host.removeEventListener('focusin', onFocus);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('focusout', onFocusOut);
      host.style.removeProperty('--orr-head');
      host.style.removeProperty('--orr-verb');
      host.style.removeProperty('--orr-verb-low');
      root.remove();
      wake(null);
      heads = [];
      seatedRows = [];
      host.classList.remove('orr-arcrail-host', 'orr-arcrail-host--dense', 'orr-arcrail-host--grouped',
        'orr-arcrail-host--stacked', 'orr-arcrail-host--tight', 'orr-arcrail-host--arriving');
      if (frame && home && host.parentNode === frame) home.insertBefore(host, homeNext);
      list.classList.remove('orr-arcrail__list');
      for (const li of items()) {
        li.style.left = ''; li.style.top = '';
        li.style.removeProperty('--orr-i');
        li.removeAttribute('data-row');
        li.removeAttribute('data-head-hover');
      }
    },
  };
}
