// ORRERY composition owned by the Credits screen (design/frontend/ORRERY.md §6 Meta —
// "Credits: Scroll Reveal over the Drift Field"). The emblem's orrery derives its step from the
// section list, so any section count spreads its bodies evenly on the orbit.
//
// The screen's own sheet (styles/credits.css) and the shared sheet injected by
// settingsLayouts.js style the classes used here; keep those class names stable.
//
// ui-polish-387: reel sections and third-party notices wear hairline cards (1px bone ~18% /
// radius 10 / faint fill) in the same family as the statistics empty-state promise-scale and
// Help terms, so the reel stops reading as unbound Newgrounds text over the drift field.
import { ensureStyle } from '../kit/style.js';
import { svg, arcD, ticksD, polar } from './svg.js';
import { createSpring } from './motion.js';

const STYLE_ID = 'sf-orrery-credits-layouts';
const BONE = '236 230 216';
const C = 'html body #screens > .k-screen.of-credits.orr-credits';

export const CREDITS_LAYOUT_CSS = `
/* reel sections (except the Notices wrapper) + each licence notice: hairline cards
   in the promise-scale family. Notices keep their own cards so the section does not
   double-box them. */
${C} .orr-cr-sec:not(:has(> .of-credits-notice)) {
  box-sizing:border-box;
  padding:clamp(12px, 1.5vh, 20px) clamp(14px, 1.5vw, 22px);
  /* the first alphas (.18/.025) vanished against the lit drift field — the Records Wall
     finding — so the card wears the house E0 face (bench 2026-11-15) */
  border:1px solid rgb(${BONE} / .3);
  border-radius:2px;
  background:var(--sf-face, rgb(8 11 16 / .8));
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5));
}
${C} .orr-cr-sec + .orr-cr-sec { margin-top:clamp(22px, 3.2vh, 48px); }
${C} .orr-cr-head { margin-bottom:14px !important; }
/* keep the Made-by display name inside the card on narrow frames */
${C} .of-credits-name {
  max-width:100% !important;
  overflow-wrap:anywhere !important;
  word-break:break-word !important;
  white-space:normal !important;
}
/* the emblem stays inside the frame: the shared sheet parks it past the right edge */
${C} > .orr-cr-orrery {
  right:16px !important;
  width:min(62vh, 36vw) !important;
  height:min(62vh, 36vw) !important;
  margin-top:calc(min(62vh, 36vw) / -2) !important;
  max-width:calc(100vw - 32px) !important;
  overflow:hidden !important;
}
${C} .of-credits-notice {
  box-sizing:border-box !important;
  padding:clamp(12px, 1.4vh, 18px) clamp(14px, 1.4vw, 20px) !important;
  margin:0 0 clamp(14px, 2vh, 22px) !important;
  border:1px solid rgb(${BONE} / .3) !important;
  border-radius:2px !important;
  background:var(--sf-face, rgb(8 11 16 / .8)) !important;
  border-image:none !important;
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5)) !important;
  clip-path:none !important;
}
/* bead sits inside the card padding instead of the old 30px left gutter */
${C} .of-credits-notice::before {
  left:clamp(12px, 1.4vw, 18px) !important;
  top:clamp(16px, 1.6vh, 22px) !important;
}
${C} .of-credits-rows {
  background:transparent !important;
  padding:2px 0 !important;
}
/* a long face name and its long author share the line and wrap; neither runs under the other */
${C} .of-credits-rows .k-row { grid-template-columns:minmax(0, 1.15fr) minmax(0, 1fr) !important; column-gap:20px !important; }
${C} .of-credits-rows .k-row__num { white-space:normal !important; text-align:right !important; text-wrap:balance; min-width:0 !important; }
${C} .of-credits-rows .k-row::before {
  left:0 !important;
}

/* phone / narrow: shrink the Made-by display so SPACEFACE clears the hairline */
@media (max-width:700px) {
  ${C} .orr-cr-sec:not(:has(> .of-credits-notice)) {
    padding:12px 12px;
  }
  ${C} .of-credits-name {
    font-size:clamp(28px, 9.2vw, 48px) !important;
    line-height:.92 !important;
  }
}

/* short frames: compress card chrome with the existing densify bands */
@media (max-height:820px) {
  ${C} .orr-cr-sec:not(:has(> .of-credits-notice)) {
    padding:10px 12px;
    border-radius:2px;
  }
  ${C} .orr-cr-sec + .orr-cr-sec { margin-top:18px; }
  ${C} .of-credits-notice {
    padding:10px 12px !important;
    margin:0 0 12px !important;
    border-radius:2px !important;
  }
}
/* ui-polish-440: a short wide window (901+ wide, 461-640 tall, e.g. 960x540). The foot row ran
   under both columns, so the reel stage stopped at the BACK row's top and the next card (TYPE)
   peeked as an empty 35px hairline box under the fade (ui-bench credits, 2026-11-09). BACK only
   needs the hang column, so the stage now runs down beside it and the next card's head reads. */
@media (min-width:901px) and (min-height:461px) and (max-height:640px) {
  html:root body #screens > .k-screen.of-credits.orr-credits {
    grid-template-areas:"title title" "hang stage" "foot stage" !important; }
}
/* The imprint sits beside a cover engraving. Its text is live, including
   the credited name, the current version and the two-line pitch. */
${C} .orr-cr-reel .orr-cr-sec[data-credits-section="made"] {
  position:relative; isolation:isolate; overflow:hidden;
  background:linear-gradient(120deg,#162534,#0a1119 80%) !important;
  border-color:#63747a !important; border-left:3px solid #ffb83e !important;
  padding:clamp(12px,2vh,22px) 16px !important;
}
${C} .orr-cr-reel .orr-cr-print { position:absolute; width:34%; top:50%; right:1%; transform:translateY(-50%); z-index:-1; }
${C} .orr-cr-reel .orr-cr-print svg { display:block; width:100%; height:auto; }
${C} .orr-cr-reel [data-credits-section="made"] > :not(.orr-cr-print) { width:66%; max-width:66%; }
${C} .orr-cr-reel [data-credits-section="made"] .of-credits-made {
  display:flex !important; align-items:flex-start !important; flex-direction:column; gap:6px;
}
${C} .orr-cr-reel [data-credits-section="made"] .of-credits-name {
  font:400 clamp(24px,2.85vw,46px)/1 var(--dp-face-stencil) !important;
  color:#ffbf47 !important; letter-spacing:0 !important; text-transform:uppercase !important; margin:0 !important;
}
${C} .orr-cr-reel [data-credits-section="made"] .of-credits-ver {
  color:#b5d5df !important; font:660 14px/1.2 var(--dp-face-read) !important; margin:0 !important;
}
${C} .orr-cr-reel [data-credits-section="made"] .k-sentence {
  font:500 clamp(14px,1.12vw,20px)/1.33 var(--dp-face-read) !important; margin-top:12px !important;
}
@media (max-height:460px) and (orientation:landscape) {
  ${C}.orr-credits { row-gap:8px !important; }
  ${C}.orr-credits .k-hang, ${C}.orr-credits .k-hang > .k-words { mask-image:none !important; }
  ${C}.orr-credits .k-hang .k-word[aria-current="true"] { box-shadow:none !important; }
  ${C} .k-hang .k-words .k-word { padding:0 11px !important; min-height:44px !important; font:660 14px/1 var(--dp-face-read) !important; }
  ${C} .k-hang .k-words .k-word::before, ${C} .k-hang .k-words .k-word::after { display:none !important; }
  ${C} .k-hang .k-words .k-word[aria-current="true"] {
    background:#ffbd3b !important; color:#0d1419 !important; clip-path:polygon(0 0,100% 0,calc(100% - 7px) 100%,0 100%); }
  ${C} .k-hang .k-words .k-word:focus-visible { outline:2px solid #fff5d1 !important; outline-offset:-3px !important; }
  ${C} .orr-cr-reel .orr-cr-print { max-width:clamp(108px,44vh,170px); }
  ${C} > .k-title .fh-body { display:none !important; }
  ${C} .orr-cr-reel [data-credits-section="made"] .orr-cr-head { margin-bottom:6px !important; }
  ${C} .orr-cr-reel [data-credits-section="made"] .k-sentence { margin-top:5px !important; }
  ${C} .orr-cr-reel [data-credits-section="made"] .of-credits-made { gap:2px; }
}
@media (max-width:560px) {
  ${C} .orr-cr-reel [data-credits-section="made"] > :not(.orr-cr-print) { width:100%; max-width:none; }
  ${C} .orr-cr-reel .orr-cr-print { display:none; }
}
@media (max-height:460px) {
  ${C} .orr-cr-sec:not(:has(> .of-credits-notice)) {
    padding:8px 10px;
    border-radius:2px;
  }
  ${C} .orr-cr-sec + .orr-cr-sec { margin-top:12px; }
  ${C} .of-credits-notice {
    padding:8px 10px !important;
    margin:0 0 8px !important;
    border-radius:2px !important;
  }
}
`;

/** Inject Credits hairline-card overrides after settingsLayouts so cascade wins. */
export function injectCreditsLayouts(doc = globalThis.document) {
  ensureStyle(doc, STYLE_ID, CREDITS_LAYOUT_CSS);
}

/**
 * The Credits orrery (the screen's signature): the emblem, produced art, is turned by the reel. Each
 * section is a body on its one orbit, evenly spaced (360° / sections); the amber Hand is fixed,
 * pointing back at the reel, and the orrery turns so the body being read comes round under it.
 * `setPosition(s)` takes the reel's position in sections (0 = the first, fractional between them) and
 * swings there on the Hand's spring; reduced motion goes there at once. Returns null on a document
 * without SVG.
 */
export function createCreditsOrrery(doc = globalThis.document, sections = []) {
  if (!doc || typeof doc.createElementNS !== 'function' || typeof doc.createElement !== 'function') return null;
  const el = doc.createElement('div');
  el.className = 'orr-cr-orrery';
  el.setAttribute('aria-hidden', 'true');
  const art = doc.createElement('i');
  art.className = 'orr-cr-orrery__art';
  const litWrap = doc.createElement('i');
  litWrap.className = 'orr-cr-orrery__lit';
  const litArt = doc.createElement('i');
  litArt.className = 'orr-cr-orrery__art';
  litWrap.appendChild(litArt);
  const C0 = 500;
  const ORBIT = 400;
  const STEP = 360 / Math.max(1, sections.length);
  const HAND = 270;
  const s = svg('svg', { class: 'orr-svg orr-cr-orrery__svg', viewBox: '0 0 1000 1000' });
  const rotor = svg('g', { class: 'orr-cr-orrery__rotor' });
  // the orbit the sections ride: an annulus of light with its ticks cut through, a rim core over its bloom
  rotor.appendChild(svg('circle', { cx: C0, cy: C0, r: ORBIT, fill: 'none', stroke: 'rgb(236 230 216 / .3)', 'stroke-width': 16 }));
  rotor.appendChild(svg('path', { d: ticksD(C0, C0, ORBIT + 8, 90, { len: 16, major: 0 }), stroke: 'rgb(5 7 10)', 'stroke-width': 2.5, fill: 'none' }));
  rotor.appendChild(svg('circle', { cx: C0, cy: C0, r: ORBIT + 8, fill: 'none', stroke: 'rgb(236 230 216 / .14)', 'stroke-width': 10 }));
  rotor.appendChild(svg('circle', { cx: C0, cy: C0, r: ORBIT + 8, fill: 'none', stroke: 'rgb(236 230 216 / .62)', 'stroke-width': 2.5 }));
  const bodies = sections.map((sec, i) => {
    const a = HAND + STEP * i;
    const [bx, by] = polar(C0, C0, ORBIT, a);
    const g = svg('g', { class: 'orr-cr-body' });
    g.appendChild(svg('circle', { cx: bx.toFixed(1), cy: by.toFixed(1), r: 30, class: 'orr-cr-body__halo' }));
    g.appendChild(svg('circle', { cx: bx.toFixed(1), cy: by.toFixed(1), r: 14, class: 'orr-cr-body__disc', 'stroke-width': 3 }));
    const label = svg('g', { class: 'orr-cr-body__label' });
    const num = svg('text', { x: bx.toFixed(1), y: (by - 34).toFixed(1), 'text-anchor': 'middle', class: 'orr-cr-body__num' });
    num.textContent = String(i + 1).padStart(2, '0');
    const nm = svg('text', { x: bx.toFixed(1), y: (by + 54).toFixed(1), 'text-anchor': 'middle', class: 'orr-cr-body__name' });
    // the caption under the Hand carries the ladder's short word: the full name lives in the reel head
    // right beside it, and a wide caption would reach back into the reel's own column
    nm.textContent = sec.tab || sec.label;
    label.append(num, nm);
    g.appendChild(label);
    rotor.appendChild(g);
    return { g, label, bx, by };
  });
  s.appendChild(rotor);
  // the Hand: fixed, from the hub back toward the reel, holding the current body at its tip
  // the stretch of orbit under the Hand is lit (fixed while the plate turns under it)
  const catchArc = svg('g', { class: 'orr-cr-orrery__catch' });
  catchArc.appendChild(svg('path', { d: arcD(C0, C0, ORBIT, HAND - 20, HAND + 20), stroke: 'rgb(248 244 234 / .44)', 'stroke-width': 16, fill: 'none', 'stroke-linecap': 'butt' }));
  catchArc.appendChild(svg('path', { d: arcD(C0, C0, ORBIT + 8, HAND - 20, HAND + 20), stroke: 'rgb(255 253 248 / .95)', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }));
  catchArc.appendChild(svg('path', { d: arcD(C0, C0, ORBIT, HAND - 20, HAND + 20), stroke: 'rgb(255 250 236 / .16)', 'stroke-width': 34, fill: 'none', 'stroke-linecap': 'butt' }));
  s.insertBefore(catchArc, rotor);
  const hand = svg('g', { class: 'orr-cr-orrery__hand' });
  const [h0x, h0y] = polar(C0, C0, 34, HAND);
  const [h1x, h1y] = polar(C0, C0, ORBIT - 24, HAND);
  hand.appendChild(svg('path', { d: `M ${h0x} ${h0y} L ${h1x} ${h1y}`, stroke: 'rgb(242 185 80 / .3)', 'stroke-width': 14, fill: 'none' }));
  hand.appendChild(svg('path', { d: `M ${h0x} ${h0y} L ${h1x} ${h1y}`, stroke: 'var(--dp-hand, #f2b950)', 'stroke-width': 4, fill: 'none' }));
  hand.appendChild(svg('path', { d: `M ${h1x + 12} ${h1y - 11} L ${h1x} ${h1y} L ${h1x + 12} ${h1y + 11}`, stroke: 'var(--dp-hand-hot, #ffd98c)', 'stroke-width': 4, fill: 'none', 'stroke-linejoin': 'miter' }));
  hand.appendChild(svg('circle', { cx: C0, cy: C0, r: 26, fill: 'rgb(8 10 14 / .9)', stroke: 'var(--dp-hand, #f2b950)', 'stroke-width': 4 }));
  hand.appendChild(svg('circle', { cx: C0, cy: C0, r: 8, fill: 'var(--dp-hand-hot, #ffd98c)' }));
  s.appendChild(hand);
  el.append(art, litWrap, s);

  let current = -1;
  const apply = (deg) => {
    const t = `${deg.toFixed(2)}deg`;
    el.style.setProperty('--orr-cr-turn', t);
    rotor.setAttribute('transform', `rotate(${deg.toFixed(2)} ${C0} ${C0})`);
    // the words on each body stay upright while the orrery turns
    for (const b of bodies) b.label.setAttribute('transform', `rotate(${(-deg).toFixed(2)} ${b.bx.toFixed(1)} ${b.by.toFixed(1)})`);
  };
  const spring = createSpring({ value: 0, preset: 'swing', onUpdate: apply });
  apply(0);
  const mark = (i) => {
    if (i === current) return;
    current = i;
    bodies.forEach((b, k) => b.g.classList.toggle('is-current', k === i));
  };
  mark(0);
  return {
    el,
    setPosition(pos, { instant = false } = {}) {
      const p = Math.max(0, Math.min(bodies.length - 1, Number(pos) || 0));
      spring.set(-STEP * p, { instant });
      mark(Math.round(p));
    },
    dispose() { spring.stop(); },
  };
}
