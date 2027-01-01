import { instrumentPlate } from './instrumentPlate.js';
// src/ui/orrery/crestOrbit.js — the Crest Orbit and the Standing Scale (design/frontend/ORRERY.md §6
// Station, Factions): the fourteen powers as their crests on an Orbit Ring, the chosen one large at
// the centre with the Hand swinging to it on the rim; round every crest a short arc of standing --
// red counter-clockwise when the power is against you, warm white clockwise when it is for you --
// so the whole belt's opinion of you reads at a glance. The Standing Scale is the ladder as a ruler:
// the nine tiers as ticks from Sworn Enemy to Hero, the aggro line in red, a light cursor at your rep.
//
// The rim wears the crest every small surface draws (orrery/crests.js, cut in the instrument hand):
// at 38 px the produced emblem is a grey blob. The centre holds the produced hero from
// assets/ui/generated/crests/, where it has the size to be read. A screen hands in the host, calls
// `set()` with the powers and the chosen one, and keeps its own click handling: every crest is a
// button carrying `data-fac`, the same hook the screen's rail rows carry.

import { ensureStyle } from '../kit/style.js';
import { svg, polar, arcD, ticksD } from './svg.js';
import { createSpring, reducedMotion } from './motion.js';
import { injectOrrery } from './tokens.js';
import { crestSvg } from './crests.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';
import { round2 } from '../../core/math.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

const STYLE_ID = 'orr-crest-orbit-style';
const BONE = '236 230 216';
const REP_CAP = 1000;

const CREST_ROOT = runtimeAssetUrl('assets/ui/generated/crests/', import.meta.url);
export function crestUrl(factionId) {
  const id = String(factionId || '').replace(/^faction[_-]/, '');
  return id ? `${CREST_ROOT}faction_${id}.webp` : '';
}

const buildStyles = () => `
.orr-crestorbit { position:relative; width:100%; height:100%; min-height:240px; isolation:isolate; }
.orr-crestorbit::before { content:""; position:absolute; z-index:-1; left:50%; top:50%; width:112%; height:112%; transform:translate(-50%, -50%); pointer-events:none;
  background:radial-gradient(closest-side, rgb(6 8 11 / .8), rgb(6 8 11 / .58) 58%, rgb(6 8 11 / 0)); }
.orr-crestorbit > svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
.orr-crestorbit.is-off > svg, .orr-crestorbit.is-off > .orr-crest, .orr-crestorbit.is-off > .orr-crestorbit__centre { display:none; }
.orr-crest { position:absolute; display:block; width:50px; height:50px; margin:-25px 0 0 -25px; padding:0; border:0; background:none; cursor:pointer; border-radius:50%;
  transition:transform .28s var(--dp-ease-over, ease-out); }
/* the rim's crest is line work, so it needs none of the emblem's dimming to sit back on the ring —
   and it carries its own bone: the button's inherited colour is the faint one its words are reset from */
.orr-crestorbit:not(.is-pivoted) .orr-crest.is-chosen > svg { opacity:1; color:rgb(248 244 234); }
.orr-crest > svg { position:relative; display:block; width:32px; height:32px; margin:9px; opacity:.94; color:rgb(${BONE} / .92); transition:opacity .18s linear, transform .28s var(--dp-ease-over, ease-out); pointer-events:none; }
.orr-crest:is(:hover, :focus-visible) > svg { opacity:1; transform:scale(1.12); }
.orr-crest__seat { display:block; position:absolute; inset:0; border-radius:50%; pointer-events:none; background:radial-gradient(circle at 45% 28%,#26343c,#0a1219 66%,#04080c 67%); box-shadow:inset 0 1px 0 #8a969a,inset 0 -2px 0 #363d40,0 2px 5px #000; }
.orr-crest:is(:hover,:focus-visible,.is-chosen) > .orr-crest__seat { background:radial-gradient(circle at 45% 28%,#735021,#251b10 70%); box-shadow:inset 0 0 0 2px #f6bd58,0 2px 5px #000; }
.orr-crest:focus-visible { outline:2px solid #fff; outline-offset:3px; }
.orr-crest.is-chosen > svg { opacity:1; }
/* a power with no crest in the hand wears its produced emblem small, as before */
.orr-crestorbit:not(.is-pivoted) .orr-crest.is-chosen > img { opacity:1; }
.orr-crest > img { position:relative; display:block; width:38px; height:38px; margin:6px; opacity:.52; transition:opacity .18s linear, transform .28s var(--dp-ease-over, ease-out); pointer-events:none;
  filter:brightness(1.18) drop-shadow(0 0 4px rgb(0 0 0 / .8)); }
.orr-crest:is(:hover, :focus-visible) > img { opacity:.82; transform:scale(1.12); }
.orr-crest.is-chosen > img { opacity:1; }
.orr-crest.is-authority::after { display:none; }
.orr-crest__words { position:absolute; display:flex; flex-direction:column; gap:1px; pointer-events:none; white-space:nowrap; hyphens:none; word-break:keep-all; }
.orr-crest.is-south .orr-crest__words { left:50%; top:calc(100% + 14px); transform:translateX(-50%); align-items:center; }
.orr-crest.is-north .orr-crest__words { left:50%; top:auto; bottom:calc(100% + 14px); transform:translateX(-50%); align-items:center; flex-direction:column-reverse; }
.orr-crest.is-east .orr-crest__words { left:calc(100% + 12px); top:50%; transform:translateY(-50%); align-items:flex-start; }
.orr-crest.is-west .orr-crest__words { right:calc(100% + 12px); top:50%; transform:translateY(-50%); align-items:flex-end; }
.orr-crest__name { pointer-events:none;
  font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px; letter-spacing:.14em; text-transform:uppercase; color:#dbdbd6;
  paint-order:stroke; text-shadow:0 0 6px rgb(4 6 9 / .9); }
.orr-crest.is-chosen .orr-crest__name, .orr-crest:is(:hover, :focus-visible) .orr-crest__name { color:rgb(248 244 234); }
.orr-crest__rep { pointer-events:none; display:block; white-space:nowrap;
  font-family:var(--dp-face-numeral, "Archivo"); font-size: 12px; font-weight:600; letter-spacing:.02em; color:rgb(248 244 234); font-variant-numeric:tabular-nums; text-shadow:0 0 6px rgb(4 6 9 / .9); }
.orr-crest__rep.is-against { color:var(--dp-danger, #ff5038); }
.orr-crest__rep.is-zero { color:rgb(${BONE} / .5); }
.orr-crestorbit__centre { position:absolute; left:50%; top:50%; transform:translate(-50%, -50%); pointer-events:none; }
.orr-crestorbit__centre > img { display:block; width:100%; height:100%; opacity:1; filter:drop-shadow(0 3px 2px #020508); transition:opacity .22s linear; }
.orr-crestorbit__centre.is-pivot > img { opacity:.3; }
.orr-crestorbit.is-pivoted .orr-crestorbit__sunrings { opacity:.28; }
.orr-svg .orr-crestorbit__sunring { --orr-edge-a:.58; --orr-band-a:.34; --orr-w-band:6px; }
/* the sun's inner ring is a band too (it was a 2px wire at 1.3:1) */
.orr-svg .orr-crestorbit__sunring--inner { --orr-edge-a:.5; --orr-band-a:.34; --orr-w-band:5px; --orr-w-edge:1.5px; }
/* hovering a power in the list ghosts the Hand toward its crest: the orbit previews what a pick would do */
.orr-svg .orr-crestorbit__preview { stroke:var(--dp-hand, #f2b950); opacity:0; transition:opacity .16s linear; }
.orr-svg .orr-crestorbit__preview.is-on { opacity:.42; }
.orr-crest.is-previewed > svg, .orr-crest.is-previewed > img { opacity:.9; }
.orr-crest.is-previewed .orr-crest__name { color:rgb(248 244 234); }
.orr-crestorbit__armlayer { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:2; }
.orr-crestorbit__centre { z-index:1; }
.orr-crestorbit.is-armunder .orr-crestorbit__armlayer { z-index:2; }
.orr-svg .orr-hand { stroke:var(--dp-hand, #f2b950); }
.orr-crest > img { filter:grayscale(1) brightness(1.25); mix-blend-mode:screen; }
.orr-crestorbit__centre > img { mix-blend-mode:screen; }
.orr-crestorbit__centre.is-swapping > img { opacity:0; }
/* weight, not wire: the orbit is a luminous band under a crisp edge, broken at every emblem */
.orr-svg .orr-crestorbit__ring { --orr-edge-a:.62; --orr-band-a:.28; --orr-w-band:7px; stroke-linecap:butt; }
.orr-svg .orr-crestorbit__standing { stroke:rgb(248 244 234); }
.orr-svg .orr-crestorbit__standing--against { stroke:var(--dp-danger, #ff5038); }
.orr-svg .orr-crestorbit__standing--none { stroke:rgb(${BONE} / .45); }
.orr-svg .orr-crestorbit__standing-bloom { opacity:.22; }
.orr-svg .orr-crestorbit__ghost { --orr-edge-a:.5; --orr-band-a:.27; --orr-w-band:5px; stroke-linecap:butt; }
.orr-svg .orr-crestorbit__zero { stroke:rgb(${BONE} / .62); }
.orr-svg .orr-crestorbit__rel { stroke:rgb(${BONE} / .6); }
.orr-crestorbit.is-small .orr-svg .orr-crestorbit__rel { stroke-width:1.8px; }
.orr-svg .orr-crestorbit__rel.is-hostile { stroke:rgb(255 80 56 / .6); }
.orr-svg .orr-crestorbit__rel-bloom { stroke:rgb(${BONE}); opacity:.13; }
.orr-svg .orr-crestorbit__rel-bloom.is-hostile { stroke:rgb(255 80 56); opacity:.15; }
.orr-svg .orr-crestorbit__rel-beadbloom { fill:rgb(${BONE} / .2); animation:orr-crest-bead-in 260ms ease-out both; animation-delay:calc(var(--orr-delay, 0ms) + 440ms); }
.orr-svg .orr-crestorbit__rel-beadbloom.is-hostile { fill:rgb(255 80 56 / .22); }
html.sf-reduce-motion .orr-svg .orr-crestorbit__rel-beadbloom { animation:none; }
.orr-svg .orr-crestorbit__rel-bead { fill:rgb(248 244 234 / .92); animation:orr-crest-bead-in 260ms ease-out both; animation-delay:calc(var(--orr-delay, 0ms) + 440ms); }
@keyframes orr-crest-bead-in { from { opacity:0; } to { opacity:1; } }
html.sf-reduce-motion .orr-svg .orr-crestorbit__rel-bead { animation:none; }
.orr-svg .orr-crestorbit__rel-bead.is-hostile { fill:rgb(255 80 56 / .8); }
.orr-crestorbit.has-relations .orr-crest:not(.is-related):not(.is-chosen) > img { opacity:.47; }
.orr-crestorbit.has-relations .orr-crest:not(.is-related):not(.is-chosen) > svg { opacity:.82; color:#bccbd1; }
.orr-crestorbit.has-relations .orr-crest.is-related > img { opacity:.92; }
.orr-crestorbit.has-relations .orr-crest.is-related > svg { opacity:1; }
.orr-crestorbit__rise { opacity:0; animation:orr-crestorbit-rise .5s var(--dp-ease-out, ease-out) forwards; animation-delay:var(--orr-delay, 0ms); }
@keyframes orr-crestorbit-rise { to { opacity:1; } }
html.sf-reduce-motion .orr-crestorbit__rise { animation:none; opacity:1; }
html.sf-reduce-motion .orr-crest, html.sf-reduce-motion .orr-crest > img, html.sf-reduce-motion .orr-crest > svg { transition:none; }
.orr-crestorbit.is-small .orr-crest { width:40px; height:40px; margin:-20px 0 0 -20px; }
.orr-crestorbit.is-small .orr-crest > img, .orr-crestorbit.is-small .orr-crest > svg { width:30px; height:30px; margin:5px; }
.orr-crestorbit.is-small .orr-crest::before { width:48px; height:48px; margin:-24px 0 0 -24px; }
.orr-crestorbit.is-small .orr-crest__name { font-size: 12px; letter-spacing:.1em; }
.orr-crestorbit.is-small .orr-crest.is-authority::after { display:none; }
/* the standing scale: a ruler from Sworn Enemy to Hero, the light cursor at the rep */
.orr-standing { position:relative; width:100%; height:74px; }
.orr-standing > svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; }
.orr-svg .orr-standing__rule { --orr-w-band:7px; --orr-band-a:.28; --orr-w-edge:2px; --orr-edge-a:.66; }
.orr-svg .orr-standing__hostile { stroke:var(--dp-danger, #ff5038); opacity:.32; }
.orr-svg .orr-standing__tick { stroke:rgb(${BONE} / .5); }
.orr-svg .orr-standing__tick--aggro { stroke:var(--dp-danger, #ff5038); }
.orr-svg text.orr-standing__name { font-size: 12px; font-weight:650; letter-spacing:.035em; fill:#c4cdd0; text-transform:uppercase; paint-order:stroke; stroke:rgb(6 8 11 / .92); stroke-width:3px; stroke-linejoin:round; }
.orr-svg .orr-standing__bracket { stroke:rgb(${BONE} / .5); }
.orr-svg text.orr-standing__rung-detail { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-size: 12px; font-weight:650; letter-spacing:.12em; text-transform:uppercase; fill:rgb(${BONE} / .56); }
.orr-svg text.orr-standing__bracket-n { fill:rgb(248 244 234); font-family:var(--dp-face-label, "Archivo"); font-size: 12px; font-weight:650; letter-spacing:.14em; }
.orr-svg text.orr-standing__name.is-current { fill:#ffce75; }
.orr-svg.is-compact text.orr-standing__name { font-size: 12px; letter-spacing:.025em; }
.orr-svg text.orr-standing__name.is-hostile { fill:#ecae96; }
.orr-svg text.orr-standing__name.is-hostile.is-current { fill:var(--dp-danger, #ff5038); }
.orr-svg text.orr-standing__val { font-family:var(--dp-face-numeral, "Archivo"); font-size: 12px; font-weight:600; letter-spacing:.02em; fill:rgb(${BONE} / .7); paint-order:stroke; stroke:rgb(6 8 11 / .9); stroke-width:3px; }
.orr-svg text.orr-standing__val.is-hostile { fill:rgb(255 104 82); }
.orr-svg .orr-standing__cursor { stroke:rgb(248 244 234); }
.orr-svg .orr-standing__cursor-bloom { stroke:rgb(248 244 234); opacity:.25; }
.orr-svg .orr-standing__rung-leader { stroke:rgb(${BONE} / .32); }
.orr-standing text.orr-standing__rung { font-family:var(--dp-face-label, "Archivo"); font-stretch:100%; font-weight:600; font-size: 13px; letter-spacing:.01em; fill:rgb(248 244 234); }
.orr-standing text.orr-standing__rung.is-locked { fill:rgb(${BONE} / .62); }
.orr-standing text.orr-standing__rung.is-locked.is-next { fill:rgb(${BONE} / .72); }
.orr-standing text.orr-standing__rung.is-sealed { fill:rgb(${BONE} / .6); }
.orr-svg .orr-standing__rung-tick { stroke:rgb(248 244 234); }
.orr-svg .orr-standing__rung-tick.is-locked { stroke:rgb(${BONE} / .45); }
.orr-svg .orr-standing__rung-tick.is-sealed { stroke:rgb(${BONE} / .28); }
.orr-svg text.orr-standing__rep { font-family:var(--dp-face-numeral, "Archivo"); font-size:12px; font-weight:600; letter-spacing:.02em; fill:rgb(248 244 234); }
`;

const clampRep = (r) => Math.max(-REP_CAP, Math.min(REP_CAP, Number(r) || 0));

/**
 * @param {HTMLElement} host
 * @param {{ crestSize?: number, centreSize?: number }} [opts]
 */
export function createCrestOrbit(host, { crestSize = 50, centreSize = 150 } = {}) {
  const doc = host && host.ownerDocument ? host.ownerDocument : globalThis.document;
  const inert = { el: host, set() {}, relayout() {}, active: () => false, dispose() {} };
  if (!host || !doc || typeof doc.createElementNS !== 'function' || typeof host.getBoundingClientRect !== 'function') return inert;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
  host.classList.add('orr-crestorbit', 'is-off');
  const layer = svg('svg', { class: 'orr-svg', 'aria-hidden': 'true', focusable: 'false' });
  host.appendChild(layer);
  const centre = doc.createElement('span');
  centre.className = 'orr-crestorbit__centre';
  centre.setAttribute('aria-hidden', 'true');
  const centreImg = doc.createElement('img');
  centreImg.alt = '';
  centreImg.decoding = 'sync';
  centreImg.draggable = false;
  centre.appendChild(centreImg);
  host.appendChild(centre);
  const armLayer = svg('svg', { class: 'orr-svg orr-crestorbit__armlayer', 'aria-hidden': 'true', focusable: 'false' });
  host.appendChild(armLayer);

  let data = null;
  let frame = 0;
  let ro = null;
  let on = false;
  let drawnKey = '';
  let hand = null;
  let geo = null;
  let crestEls = new Map();
  let arrived = false;
  let handDeg = 0;
  let armFromRim = false;
  let relG = null;
  // the set of chords last drawn: they are built (and drawn in) once per set, and only moved on later frames
  let relKey = '';
  let previewId = null;
  let previewPath = null;
  let previewSeat = null;
  const spring = createSpring({ value: 0, preset: 'swing', onUpdate: (v) => paintHand(v) });

  const schedule = () => {
    if (frame) return;
    frame = requestUiFrame(() => { frame = 0; layout(); });
  };
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => schedule()); ro.observe(host); }

  function paintHand(deg) {
    handDeg = deg;
    if (!hand || !geo) return;
    const { cx, cy, R } = geo;
    // the arm rises from the sun's outer ring (never across the emblem) to the seat ring round the chosen crest
    const r0 = geo.socketR;
    const cs0 = geo.cs || crestSize;
    const r1 = R - cs0 / 2 - 13;
    const [x0, y0] = polar(cx, cy, r0, deg);
    const [x1, y1] = polar(cx, cy, r1, deg);
    hand.bloom.setAttribute('d', `M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`);
    hand.core.setAttribute('d', `M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`);
    const [bx, by] = polar(cx, cy, r1, deg);
    hand.bead.setAttribute('cx', round2(bx));
    hand.bead.setAttribute('cy', round2(by));
    // the seat: one amber ring round the chosen crest, outside its standing arc, where the arm lands
    const [sx, sy] = polar(cx, cy, R, deg);
    hand.seat.setAttribute('cx', round2(sx));
    hand.seat.setAttribute('cy', round2(sy));
    hand.seat.setAttribute('r', round2(cs0 / 2 + 11));
    // the arm's footing: a short bone arc on the sun's ring, centred on the arm
    hand.tip.setAttribute('d', r0 > 0 ? arcD(cx, cy, r0, deg - 12, deg + 12) : '');
    paintRelations(deg);
  }

  // the relations: from the sun's ring (the authority chosen) or the chosen crest's seat to each related crest's
  // emblem edge; a rim-to-rim beam bows toward the centre so it clears the sun; hostile ones red, all under the Hand
  function paintRelations(deg) {
    if (!relG || !geo || !data) return;
    // allies draw first, rivals last; each chord draws from its origin out to the crest, its bead lands after it
    const rels = (Array.isArray(data.relations) ? data.relations : []).slice().sort((a, b) => Number(a.weight < 0) - Number(b.weight < 0));
    const key = `${data.selectedId}|${rels.map((r) => `${r.id}:${r.weight < 0 ? 'h' : 'a'}`).join(',')}`;
    const rebuild = key !== relKey;
    if (rebuild) { relG.textContent = ''; relKey = key; }
    let order = 0;
    const n = data.items.length;
    const chosenIdx = Math.max(0, data.items.findIndex((i) => i.id === data.selectedId));
    const fromSun = !!(data.authorityId && data.items[chosenIdx] && data.items[chosenIdx].id === data.authorityId);
    const { cx, cy, R, cs, centreNow } = geo;
    const related = new Set();
    for (const rel of rels) {
      const k = data.items.findIndex((i) => i.id === rel.id);
      if (k < 0 || k === chosenIdx) continue;
      related.add(rel.id);
      const tDeg = (360 * k) / n;
      const [tx, ty] = polar(cx, cy, R - 36, tDeg);
      let d;
      if (fromSun) {
        const [sx, sy] = polar(cx, cy, geo.socketR, tDeg);
        d = `M ${round2(sx)} ${round2(sy)} L ${round2(tx)} ${round2(ty)}`;
      } else {
        // from the chosen crest's seat, bowing through the interior with a minimum radius that clears the sun's ring
        const [ox, oy] = polar(cx, cy, R - cs / 2 - 11, deg);
        const mid = (deg + tDeg) / 2 + (Math.abs(((tDeg - deg) % 360 + 540) % 360 - 180) > 180 ? 180 : 0);
        const rc = Math.max(centreNow / 2 + 40, R * 0.45);
        const [mx, my] = polar(cx, cy, rc, mid);
        d = `M ${round2(ox)} ${round2(oy)} Q ${round2(mx)} ${round2(my)} ${round2(tx)} ${round2(ty)}`;
      }
      const hostile = rel.weight < 0;
      const [bx, by] = polar(cx, cy, R - 36, tDeg);
      if (!rebuild) {
        for (const el of relG.querySelectorAll(`[data-rel="${rel.id}"]`)) {
          if (el.tagName.toLowerCase() === 'circle') { el.setAttribute('cx', round2(bx)); el.setAttribute('cy', round2(by)); } else el.setAttribute('d', d);
        }
        continue;
      }
      const delay = `--orr-delay:${order * 90 + (hostile ? 180 : 0)}ms`;
      order += 1;
      relG.appendChild(svg('path', { d, class: `orr-bloom orr-crestorbit__rel-bloom orr-draw${hostile ? ' is-hostile' : ''}`, 'stroke-width': 8, pathLength: 1, style: delay, 'data-rel': rel.id }));
      relG.appendChild(svg('path', { d, class: `orr-core orr-crestorbit__rel orr-draw${hostile ? ' is-hostile' : ''}`, 'stroke-width': 1.8, pathLength: 1, style: delay, 'data-rel': rel.id }));
      relG.appendChild(svg('circle', { cx: round2(bx), cy: round2(by), r: 6.5, class: `orr-crestorbit__rel-beadbloom${hostile ? ' is-hostile' : ''}`, style: delay, 'data-rel': rel.id }));
      relG.appendChild(svg('circle', { cx: round2(bx), cy: round2(by), r: 3.2, class: `orr-crestorbit__rel-bead${hostile ? ' is-hostile' : ''}`, style: delay, 'data-rel': rel.id }));
    }
    host.classList.toggle('has-relations', related.size > 0);
    for (const [id, el] of crestEls) el.classList.toggle('is-related', related.has(id));
  }

  // the preview: a 40% amber arm from the sun's ring toward a hovered power's crest, never replacing the Hand
  function paintPreview() {
    for (const [id, el] of crestEls) el.classList.toggle('is-previewed', !!previewId && id === previewId && !el.classList.contains('is-chosen'));
    if (!geo || !data || !Array.isArray(data.items)) return;
    const i = previewId ? data.items.findIndex((it) => it.id === previewId) : -1;
    const chosen = data.items.findIndex((it) => it.id === data.selectedId);
    if (!previewPath || previewPath.parentNode !== armLayer) {
      previewPath = svg('path', { class: 'orr-core orr-crestorbit__preview', 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none' });
      armLayer.insertBefore(previewPath, armLayer.firstChild);
      // and a ghost of the seat ring the Hand would land in, so the preview reads even along a relation chord
      previewSeat = svg('circle', { class: 'orr-core orr-crestorbit__preview', 'stroke-width': 2, fill: 'none' });
      armLayer.insertBefore(previewSeat, previewPath);
    }
    if (i < 0 || i === chosen) { previewPath.classList.remove('is-on'); previewSeat.classList.remove('is-on'); return; }
    const { cx, cy, R, cs } = geo;
    const deg = (360 * i) / data.items.length;
    const [x0, y0] = polar(cx, cy, geo.socketR, deg);
    const [x1, y1] = polar(cx, cy, R - cs / 2 - 13, deg);
    previewPath.setAttribute('d', `M ${round2(x0)} ${round2(y0)} L ${round2(x1)} ${round2(y1)}`);
    previewPath.classList.add('is-on');
    const [sx, sy] = polar(cx, cy, R, deg);
    previewSeat.setAttribute('cx', round2(sx));
    previewSeat.setAttribute('cy', round2(sy));
    previewSeat.setAttribute('r', round2(cs / 2 + 11));
    previewSeat.classList.add('is-on');
  }

  function standDown() {
    on = false;
    host.classList.add('is-off');
    layer.textContent = '';
    for (const el of crestEls.values()) if (el.parentNode) el.parentNode.removeChild(el);
    crestEls = new Map();
    hand = null;
  }

  let nameW = null;
  let fontsPending = false;
  // each power's rim name, measured in the host's own type (media rules re-track it), or null off the DOM
  function measureNames(items) {
    if (typeof doc.createElement !== 'function') return null;
    // a real crest button with its words span, so every kit and media rule that styles the rim names applies
    const probe = doc.createElement('button');
    probe.type = 'button';
    probe.tabIndex = -1;
    probe.className = 'orr-crest';
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute; left:0; top:0; visibility:hidden; pointer-events:none;';
    const words = doc.createElement('span');
    words.className = 'orr-crest__words';
    words.style.cssText = 'position:absolute; display:flex; flex-direction:column; white-space:nowrap; left:0; top:0; margin:0; padding:0;';
    const name = doc.createElement('span');
    name.className = 'orr-crest__name';
    words.appendChild(name);
    probe.appendChild(words);
    host.appendChild(probe);
    const out = new Map();
    let any = false;
    for (const item of items) {
      name.textContent = String(item.short || item.name || '').toUpperCase();
      const w = name.getBoundingClientRect().width;
      if (w > 0) any = true;
      out.set(item.id, w);
    }
    probe.remove();
    // measured in the fallback face while the label font still loads: measure again once it lands
    const fonts = doc.fonts;
    if (fonts && fonts.status !== 'loaded' && !fontsPending && fonts.ready && typeof fonts.ready.then === 'function') {
      fontsPending = true;
      fonts.ready.then(() => { fontsPending = false; if (!host.isConnected) return; nameW = null; drawnKey = ''; schedule(); });
    }
    return any ? out : null;
  }

  function layout() {
    const W = host.clientWidth || 0;
    const H = host.clientHeight || 0;
    if (!data || !Array.isArray(data.items) || !data.items.length || W < 240 || H < 220) { standDown(); return; }
    const key = `${W}x${H}|${data.items.map((i) => `${i.id}:${Math.round(i.rep)}`).join(',')}|${data.authorityId}`;
    const rebuilt = key !== drawnKey;
    drawnKey = key;
    on = true;
    host.classList.remove('is-off');
    const n = data.items.length;
    const cx = W / 2;
    const cy = H / 2;
    const small = Math.min(W, H) < 340;
    const cs = small ? Math.round(crestSize * 0.8) : crestSize;
    // the words sit outside the crests: at east and west they need their own room, so a wide-enough
    // host is bounded by its height and a narrow one by its width less a name's length
    let R = Math.max(90, Math.min(H / 2 - cs / 2 - 48, W / 2 - cs / 2 - (small ? 80 : 118)));
    // ...and where the names can be measured, every flank name keeps its own run inside the host:
    // FULFILLMENT and UNDERSTORY outran the flat 118px allowance and the stage cut them at the west
    if (rebuilt || !nameW) nameW = measureNames(data.items);
    if (nameW) {
      let fit = H / 2 - cs / 2 - 48;
      data.items.forEach((item, i) => {
        const deg = (360 * i) / n;
        if (deg < 14 || deg > 346 || (deg > 166 && deg < 194)) return;
        const reach = Math.abs(Math.sin(deg * Math.PI / 180));
        if (reach > 0.05) fit = Math.min(fit, (W / 2 - cs / 2 - 16 - (nameW.get(item.id) || 0)) / reach);
      });
      R = Math.max(90, fit);
    }
    // The enamel recess and the link sockets scale with the engraved face.
    const centreNow = R >= 165 ? R * .60 : small ? Math.round(centreSize * .7) : centreSize;
    const socketR = R >= 165 ? R * .42 : centreNow / 2 + 18;
    geo = { cx, cy, R, cs, centreNow, socketR };
    host.classList.toggle('is-small', small);
    const arriveNow = !arrived && !reducedMotion();
    const rise = (node, delay) => { if (!arriveNow) return node; node.classList.add('orr-crestorbit__rise'); node.style.setProperty('--orr-delay', `${delay}ms`); return node; };

    if (rebuilt) {
      layer.textContent = '';
      armLayer.textContent = '';
      layer.setAttribute('viewBox', `0 0 ${W} ${H}`);
      armLayer.setAttribute('viewBox', `0 0 ${W} ${H}`);
      // the ring, its drifting scale
      const rings = svg('g', {});
      if (R >= 165) rings.appendChild(instrumentPlate(cx, cy, R, 'authority'));
      // the ring breaks 5px short of every crest, so the emblem stands on the ring instead of on a disc over it
      // the ring breaks at the emblem's own edge (the art is 38/50 of the button), not at the old plate's
      const gapDeg = Math.asin(Math.min(0.9, (cs * 0.38 + 3) / R)) * 180 / Math.PI;
      const ringD = n > 0
        ? Array.from({ length: n }, (_, i) => arcD(cx, cy, R, (360 * i) / n + gapDeg, (360 * (i + 1)) / n - gapDeg)).join(' ')
        : arcD(cx, cy, R, 0, 360);
      rings.appendChild(svg('path', { d: ringD, class: 'orr-band orr-crestorbit__ring' }));
      rings.appendChild(svg('path', { d: ringD, class: 'orr-edge orr-crestorbit__ring' }));
      const drift = svg('g', { class: 'orr-drift', style: `transform-origin:${round2(cx)}px ${round2(cy)}px; --orr-drift-s:720s` });
      // the drift field runs inside the crests, under the arm, where it cuts no figure and no name
      drift.appendChild(svg('path', { d: ticksD(cx, cy, R - cs / 2 - 12, 56, { len: 3, major: 4, majorLen: 8, inward: true }), class: 'orr-tick', style: 'stroke:rgb(236 230 216 / .26)' }));
      rings.appendChild(drift);
      if (R < 165) {
        const sunRings = svg('g', { class: 'orr-crestorbit__sunrings' });
        sunRings.appendChild(svg('path', { d: arcD(cx, cy, centreNow / 2 + 4, 0, 360), class: 'orr-band orr-crestorbit__sunring--inner' }));
        sunRings.appendChild(svg('path', { d: arcD(cx, cy, centreNow / 2 + 4, 0, 360), class: 'orr-edge orr-crestorbit__sunring--inner' }));
        sunRings.appendChild(svg('path', { d: arcD(cx, cy, centreNow / 2 + 18, 0, 360), class: 'orr-band orr-crestorbit__sunring' }));
        sunRings.appendChild(svg('path', { d: arcD(cx, cy, centreNow / 2 + 18, 0, 360), class: 'orr-edge orr-crestorbit__sunring' }));
        rings.appendChild(sunRings);
      }
      layer.appendChild(rise(rings, 0));
      // the chosen power's relations: beams of light across the orbit's interior, drawn under the Hand
      relG = svg('g', { class: 'orr-crestorbit__relations' });
      relKey = '';
      armLayer.appendChild(relG);
      // the Hand: a bloom and a core from the centre crest to the rim, a bead where it meets the crest
      const hg = svg('g', { class: 'orr-crestorbit__hand' });
      hand = {
        bloom: svg('path', { d: '', class: 'orr-bloom orr-hand', 'stroke-width': 11, opacity: '.22' }),
        core: svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 2.6 }),
        bead: svg('circle', { r: 4, fill: 'var(--dp-hand-hot, #ffd98c)' }),
        tip: svg('path', { d: '', class: 'orr-core orr-hand', 'stroke-width': 2.2 }),
        seat: svg('circle', { r: 0, fill: 'none', class: 'orr-core orr-hand orr-crestorbit__seat', 'stroke-width': 2, opacity: '.9' }),
      };
      hg.append(hand.bloom, hand.core, hand.tip, hand.seat, hand.bead);
      armLayer.appendChild(rise(hg, 360));
      // the crests on the ring, each with its standing arc
      const stale = new Map(crestEls);
      crestEls = new Map();
      data.items.forEach((item, i) => {
        const deg = (360 * i) / n;
        const [x, y] = polar(cx, cy, R, deg);
        const rep = clampRep(item.rep);
        const r = cs / 2 + 6;
        // a ghost ring carries every arc; the arc grows from the crest's top, one step of 30 degrees per
        // tier from neutral: clockwise for a gain, counter-clockwise against you
        const steps = Number.isFinite(item.tierSteps) ? item.tierSteps : Math.sign(rep) * Math.min(4, Math.ceil(Math.abs(rep) / 250));
        // the arc's sweep carries magnitude: 22 degrees per tier band, the fraction inside the band included
        const pos = Number.isFinite(item.bandPos) ? item.bandPos : steps;
        const sweep = Math.max(12, Math.min(150, Math.abs(pos) * 22));
        const arcs = svg('g', {});
        arcs.appendChild(svg('path', { d: arcD(x, y, r, -50, 50), class: 'orr-band orr-crestorbit__ghost' }));
        arcs.appendChild(svg('path', { d: arcD(x, y, r, -50, 50), class: 'orr-edge orr-crestorbit__ghost' }));
        // the zero tick on every crest: the arc's direction reads against it
        const [zx0, zy0] = polar(x, y, r - 2, 0); const [zx1, zy1] = polar(x, y, r + 4, 0);
        arcs.appendChild(svg('path', { d: `M ${round2(zx0)} ${round2(zy0)} L ${round2(zx1)} ${round2(zy1)}`, class: 'orr-core orr-crestorbit__zero', 'stroke-width': 2 }));
        if (steps || Math.abs(pos) > 0.05) {
          const cls = item.hostile ? 'orr-crestorbit__standing orr-crestorbit__standing--against' : 'orr-crestorbit__standing';
          const d = rep < 0 ? arcD(x, y, r, -sweep, 0) : arcD(x, y, r, 0, sweep);
          arcs.appendChild(svg('path', { d, class: `orr-bloom ${cls} orr-crestorbit__standing-bloom`, 'stroke-width': 7, opacity: '.24' }));
          arcs.appendChild(svg('path', { d, class: `orr-core ${cls}`, 'stroke-width': 3.4, 'stroke-linecap': 'butt' }));
        }
        layer.appendChild(rise(arcs, 120 + i * 30));
        let btn = stale.get(item.id);
        if (!btn) {
          btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'orr-crest';
          btn.setAttribute('data-fac', item.id);
          const mark = crestSvg(item.id, 38, 'orr-crest__mark');
          if (mark) btn.insertAdjacentHTML('afterbegin', mark);
          else {
            const img = doc.createElement('img');
            img.alt = '';
            img.decoding = 'sync';
            img.draggable = false;
            img.src = crestUrl(item.id);
            btn.appendChild(img);
          }
          const seat = doc.createElement('span');
          seat.className = 'orr-crest__seat';
          seat.setAttribute('aria-hidden', 'true');
          btn.insertBefore(seat, btn.firstChild);
          const words = doc.createElement('span');
          words.className = 'orr-crest__words';
          const name = doc.createElement('span');
          name.className = 'orr-crest__name';
          const figure = doc.createElement('span');
          figure.className = 'orr-crest__rep';
          words.append(name, figure);
          btn.appendChild(words);
          host.appendChild(btn);
        } else stale.delete(item.id);
        btn.setAttribute('aria-label', `${item.name}, ${item.tierName || ''} ${rep > 0 ? '+' : ''}${rep}`.trim());
        btn.querySelector('.orr-crest__name').textContent = String(item.short || item.name || '').toUpperCase();
        const figure = btn.querySelector('.orr-crest__rep');
        // nothing to say at zero: the ring's zero tick already says it
        figure.textContent = rep === 0 ? '' : (rep > 0 ? `+${rep}` : `−${Math.abs(rep)}`);
        figure.classList.toggle('is-against', !!item.hostile);
        figure.classList.toggle('is-zero', rep === 0);
        btn.style.left = `${round2(x)}px`;
        btn.style.top = `${round2(y)}px`;
        // the words face outward: above at the top of the ring, below at the foot, beside on the flanks
        const side = deg < 14 || deg > 346 ? 'north' : deg > 166 && deg < 194 ? 'south' : deg <= 180 ? 'east' : 'west';
        for (const s of ['north', 'south', 'east', 'west']) btn.classList.toggle(`is-${s}`, s === side);
        // placed inline: a kit reset on a button's spans had left the words static and stacked under the emblem
        const wordsEl = btn.querySelector('.orr-crest__words');
        if (wordsEl) {
          const base = 'position:absolute; display:flex; flex-direction:column; gap:1px; white-space:nowrap; pointer-events:none; margin:0; padding:0;';
          const by = {
            north: 'left:50%; right:auto; top:auto; bottom:calc(100% + 14px); transform:translateX(-50%); align-items:center; flex-direction:column-reverse;',
            south: 'left:50%; right:auto; bottom:auto; top:calc(100% + 14px); transform:translateX(-50%); align-items:center;',
            east: 'left:calc(100% + 12px); right:auto; bottom:auto; top:50%; transform:translateY(-50%); align-items:flex-start;',
            west: 'right:calc(100% + 12px); left:auto; bottom:auto; top:50%; transform:translateY(-50%); align-items:flex-end;',
          };
          // on the ring's upper flanks the next crest down stands close below, and its standing arc (drawn
          // over its top) rose into this name's lower half when the ring tightened (MERIDIAN on Drift's arc,
          // VERGE-LAYERS on Pitborn's, 1440x900): those names ride 7px above their crest's centre line
          const upper = (side === 'east' && deg < 90) || (side === 'west' && deg > 270);
          wordsEl.style.cssText = base + (upper ? by[side].replace('translateY(-50%)', 'translateY(calc(-50% - 7px))') : by[side]);
        }
        btn.classList.toggle('is-authority', item.id === data.authorityId);
        if (arriveNow) { btn.classList.add('orr-crestorbit__rise'); btn.style.setProperty('--orr-delay', `${160 + i * 30}ms`); }
        crestEls.set(item.id, btn);
      });
      for (const el of stale.values()) if (el.parentNode) el.parentNode.removeChild(el);
      centre.style.width = `${centreNow}px`;
      centre.style.height = `${centreNow}px`;
      arrived = true;
    }
    // the chosen one: its crest large at the centre, the Hand on its rim seat
    const idx = Math.max(0, data.items.findIndex((i) => i.id === data.selectedId));
    const chosen = data.items[idx];
    for (const [id, el] of crestEls) el.classList.toggle('is-chosen', id === (chosen && chosen.id));
    // the centre holds the station's authority (its sun); the chosen power's crest stands in the reading
    const centreId = data.authorityId || (chosen && chosen.id);
    const pivoted = !!(data.authorityId && chosen && chosen.id !== data.authorityId);
    centre.classList.toggle('is-pivot', pivoted);
    host.classList.toggle('is-pivoted', pivoted);
    armFromRim = !!(data.authorityId && chosen && chosen.id === data.authorityId);
    host.classList.toggle('is-armunder', armFromRim);
    const url = centreId === 'faction_scn' || centreId === 'scn'
      ? runtimeAssetUrl('assets/ui/kit/solar-authority.svg', import.meta.url)
      : centreId ? crestUrl(centreId) : '';
    if (centreImg.getAttribute('src') !== url) {
      centre.classList.add('is-swapping');
      const swap = () => { centreImg.src = url; centre.classList.remove('is-swapping'); };
      if (reducedMotion() || typeof setTimeout !== 'function') swap(); else setTimeout(swap, 120);
    }
    const target = (360 * idx) / n;
    let t = target;
    while (t - handDeg > 180) t -= 360;
    while (t - handDeg < -180) t += 360;
    spring.set(t, { instant: rebuilt && !data.swing });
    paintHand(spring.value);
    paintPreview();
  }

  return {
    el: host,
    /** @param {{ items: {id:string,name:string,short?:string,rep:number,tierName?:string}[], selectedId: string, authorityId?: string, swing?: boolean }} next */
    set(next) { data = next ? { ...next } : null; schedule(); },
    relayout: schedule,
    /** Ghost the Hand toward a power without choosing it (null clears). */
    preview(id) { previewId = id || null; paintPreview(); },
    active: () => on,
    dispose() {
      if (ro) ro.disconnect();
      spring.stop();
      if (frame) cancelUiFrame(frame);
      frame = 0;
      standDown();
      for (const n of [layer, centre]) if (n.parentNode) n.parentNode.removeChild(n);
      host.classList.remove('orr-crestorbit', 'is-off');
    },
  };
}

/**
 * The Standing Scale as markup: a ruler from -1000 to +1000 with a tick and a name per tier, the
 * hostile span red, the aggro line marked, and a light cursor with the rep at your standing.
 * @param {{ rep:number, tiers:{min:number,name:string}[], aggro?:number, width?:number }} o
 */
export function standingScaleSvg({ rep = 0, tiers = [], aggro = -150, width = 520, rungs = [], brackets = [], compact = false, rungWords = true } = {}) {
  const w = Math.max(240, width);
  // brackets (distances measured on the rule) hang above the names; the rungs hang below in rows
  const top = brackets.length ? 22 : 0;
  // a rung's word breaks at its space into two short lines, so a word's run rarely covers its neighbour;
  // the two lines stand a full 15px apart (at 11px the old tracked caps stacks touched: NEUTRAL on BOARD)
  const rungLead = 15;
  const pitch = compact ? 30 : 34;
  const rungTop = compact ? 50 : 56;
  let h = 74 + top;
  const x0 = 0; const x1 = w - 12;
  const n = Math.max(2, tiers.length);
  const cur = clampRep(rep);
  // tier-indexed: each tier is one equal step; the rep sits a fraction of the way through its tier
  const tierIndexOf = (r) => { let i = 0; tiers.forEach((t, k) => { if (r >= t.min) i = k; }); return i; };
  const posOf = (r) => {
    const i = tierIndexOf(r);
    const lo = tiers[i].min;
    const hi = i + 1 < n ? tiers[i + 1].min : REP_CAP;
    const frac = hi > lo ? Math.max(0, Math.min(1, (r - lo) / (hi - lo))) : 0;
    return Math.min(n, i + frac);
  };
  const xAt = (p) => x0 + (p / n) * (x1 - x0);
  const current = tierIndexOf(cur);
  const aggroPos = posOf(aggro);
  // a narrow scale staggers the tier names on two rows above the rule, so neighbours never
  // overprint: a name that fits its band stays put, otherwise alternate tiers rise one line
  const bandW = (x1 - x0) / n;
  // a tier name is 12px caps: ~9.4 a glyph at a short screen's .04em tracking (8.4 under-read it, so
  // neighbours touched), ~10.8 at the tall screen's .12em (9.4 there let SWORN ENEMY run into HOSTILE)
  const nameGlyph = compact ? 9.4 : 10.8;
  const nameNeed = (raw) => {
    const nm = String(raw).toUpperCase();
    const sp0 = nm.indexOf(' ');
    return nm.length * nameGlyph > bandW - 4 && sp0 > 0
      ? Math.max(sp0, nm.length - sp0 - 1) * nameGlyph : nm.length * nameGlyph;
  };
  let stagger = tiers.some((t) => nameNeed(t.name) > bandW - 4);
  // a flush end name that still needs two lines would share a baseline with its neighbour — stagger it
  if (!stagger && tiers.length) {
    const first = String(tiers[0].name).toUpperCase();
    const last = String(tiers[tiers.length - 1].name).toUpperCase();
    if (first.length * nameGlyph > bandW - 4 || last.length * nameGlyph > bandW - 4) stagger = true;
  }
  // when an even tier still splits under stagger, its top line sits ~2px from the odd row at rise 13
  // (SWORN ENEMY / HATED at 1024×768); lift the odd row so the split clears
  const staggerBand = stagger ? bandW * 2 : bandW;
  const tierName = (i) => String(tiers[i].name).toUpperCase();
  // the room a name has before it meets the next name on its own row: a middle name has its band (two on
  // a staggered scale); an end name stands flush with the rule's end, so its room runs from that end to
  // its neighbour's first letter (SWORN ENEMY met HOSTILE at 1600×900 while it fit two bands)
  const roomOf = (i) => {
    const last = tiers.length - 1;
    if (i !== 0 && i !== last) return staggerBand - 4;
    const j = i === 0 ? i + (stagger ? 2 : 1) : i - (stagger ? 2 : 1);
    if (j < 0 || j > last) return x1 - x0;
    const half = (tierName(j).length * nameGlyph) / 2;
    return (i === 0 ? xAt(j + 0.5) - half - x0 : x1 - xAt(j + 0.5) - half) - 8;
  };
  const splits = (i) => { const nm = tierName(i); return nm.includes(' ') && nm.length * nameGlyph > roomOf(i); };
  const evenSplits = stagger && tiers.some((t, i) => i % 2 === 0 && splits(i));
  const rise = evenSplits ? 24 : 13;
  const head = evenSplits ? 12 : 0;
  // how far the tallest name's caps stand above the rule (12px caps are ~9px tall)
  const nameReach = tiers.reduce((m, t, i) => {
    const lines = splits(i) ? 2 : 1;
    return Math.max(m, 13 + (stagger && i % 2 === 1 ? rise : 0) + (lines - 1) * 11 + 9);
  }, 0);
  // the bracket line rides 13px clear of the tallest name, so its drops never strike a raised tier word
  const bracketOff = Math.max(42, nameReach + 13);
  // ...and its label (caps ~9px over a 5px gap) stays inside the svg
  const y = brackets.length ? Math.max(40 + top + head, bracketOff + 16) : 40 + head;
  // the rungs' rows, assigned right to left: a rung stands one row deeper than the deepest rung that
  // stands inside its own word's run, so no leader ever drops through a neighbour's word
  // a rung word is the contract's own name as the ladder below prints it ("Recovery Work"), 13px label
  // face at normal width: ~7.4 user units a glyph (the old 12px caps at 112% and .12em ran ~10)
  const glyph = compact ? 6.8 : 7.4;
  const placed = rungs.slice().sort((a, b) => a.minRep - b.minRep).map((rung) => {
    const name = String(rung.name);
    const words = name.split(' ');
    const lines = words.length > 1 ? [words[0], words.slice(1).join(' ')] : [name];
    return { rung, name, lines, x: xAt(posOf(rung.minRep)), w: Math.max(...lines.map((l) => l.length)) * glyph, row: 0 };
  });
  for (let k = placed.length - 1; k >= 0; k -= 1) {
    let row = 0;
    for (let j = k + 1; j < placed.length; j += 1) if (placed[j].x < placed[k].x + 15 + placed[k].w + 6) row = Math.max(row, placed[j].row + 1);
    placed[k].row = row;
  }
  const rowsUsed = placed.length ? Math.max(...placed.map((q) => q.row)) + 1 : 0;
  // a scale too narrow to hang the rung words on two rows would staircase them down the column; it
  // draws the rungs as ticks instead (as a short screen does) and the caller's sentence names the next
  if (rungWords && rowsUsed > 2) rungWords = false;
  if (rungs.length && rungWords) h = y + rungTop + (rowsUsed - 1) * pitch + rungLead + 10 +(rungs.some((r) => Array.isArray(r.detail) && r.detail.length) ? 26 : 0);
  else if (rungs.length) h = y + 34 + 10;
  else h = y + 34;
  let out = `<svg class="orr-svg${compact ? ' is-compact' : ''}" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">`;
  out += `<path class="orr-band orr-standing__rule" d="M ${x0} ${y} L ${x1} ${y}"/>`;
  out += `<path class="orr-edge orr-standing__rule" d="M ${x0} ${y} L ${x1} ${y}"/>`;
  out += `<path class="orr-core orr-standing__hostile" d="M ${x0} ${y} L ${round2(xAt(aggroPos))} ${y}" stroke-width="3"/>`;
  // minor ticks every 25 points of standing: their density shows each tier's true width
  let fine = '';
  const repMin = tiers.length ? tiers[0].min : -REP_CAP;
  for (let v = Math.ceil(repMin / 25) * 25; v <= REP_CAP; v += 25) { if (tiers.some((t) => t.min === v)) continue; const x = xAt(posOf(v)); fine += `M ${round2(x)} ${y + 1} L ${round2(x)} ${y + 5.5} `; }
  out += `<path class="orr-tick" d="${fine}" style="stroke:rgb(236 230 216 / .3)"/>`;
  out += '<!--pin-->';
  // rung ticks stand where the tier values do (every rung opens on a tier line), so the values step down under them
  const valY = rungs.length && !rungWords ? y + 28 : y + 22;
  tiers.forEach((t, i) => {
    const x = xAt(i);
    const hostile = t.min <= aggro;
    const color = i === current ? '#ffc359' : hostile ? '#d36950' : t.min > 0 ? '#70bfcc' : '#949ea6';
    const span = Math.max(0, xAt(i + 1) - x - 3);
    out += `<rect x="${round2(x + 1.5)}" y="${y - 3}" width="${round2(span)}" height="6" fill="${color}" opacity="${i === current ? 1 : .68}"/>`;
    out += `<path class="orr-core orr-standing__tick${Math.abs(t.min - aggro) < 1 ? ' orr-standing__tick--aggro' : ''}" d="M ${round2(x)} ${y - 7} L ${round2(x)} ${y + 8}" stroke-width="2"/>`;
    // a tier's name sits in the middle of its band (the tick is where the band begins)
    const name = String(t.name).toUpperCase();
    const anchor = 'middle';
    const nx = xAt(i + 0.5);
    // on a staggered scale a name's neighbours stand on the other row, so it may use two bands before it splits
    const sp = name.indexOf(' ');
    const parts = splits(i) ? [name.slice(0, sp), name.slice(sp + 1)] : [name];
    const dy = stagger && i % 2 === 1 ? -rise : 0;
    parts.forEach((part, pi) => {
      const py = y - 13 + dy - (parts.length - 1 - pi) * 11;
      // the end names stand flush with the rule's own ends, so a long one never runs off the scale
      const end = i === 0 ? 'start' : i === tiers.length - 1 ? 'end' : anchor;
      const px = i === 0 ? x0 : i === tiers.length - 1 ? x1 : nx;
      out += `<text class="orr-standing__name${i === current ? ' is-current' : ''}${hostile ? ' is-hostile' : ''}" x="${round2(px)}" y="${py}" text-anchor="${end}">${part}</text>`;
    });
    // the boundary's value under its tick: a ruler is labelled like equipment
    if (i > 0) out += `<text class="orr-standing__val${hostile ? ' is-hostile' : ''}" x="${round2(x)}" y="${valY}" text-anchor="middle">${t.min > 0 ? '+' : t.min < 0 ? '\u2212' : ''}${Math.abs(t.min)}</text>`;
  });
  out += `<path class="orr-core orr-standing__tick" d="M ${round2(xAt(n))} ${y - 7} L ${round2(xAt(n))} ${y + 8}" stroke-width="2"/>`;
  const xc = xAt(posOf(cur));
  // the pin: from the bracket line (when there is one) down through the rule; it runs behind the names
  const pinTop = brackets.length ? y - bracketOff : y - 8;
  const pinD = `M ${round2(xc)} ${pinTop} L ${round2(xc)} ${y - 24} M ${round2(xc)} ${y - 9} L ${round2(xc)} ${y + 14}`;
  let pin = `<path class="orr-bloom orr-standing__cursor-bloom" d="${pinD}" stroke-width="10"/>`;
  pin += `<path class="orr-core orr-standing__cursor" d="${pinD}" stroke-width="2.4"/>`;
  pin += `<path d="M ${round2(xc - 4)} ${y + 18} L ${round2(xc)} ${y + 14} L ${round2(xc + 4)} ${y + 18}" class="orr-core orr-standing__cursor" stroke-width="1.8" fill="none"/>`;
  // dimension brackets: a line between two points of the rule with a drop at each end and the distance riding it
  brackets.forEach((b) => {
    const xa = xAt(posOf(b.from)); const xb = xAt(posOf(b.to));
    const lo = Math.min(xa, xb); const hi = Math.max(xa, xb);
    const yb = y - bracketOff;
    if (hi - lo < 1) return;
    pin += `<path class="orr-core orr-standing__bracket" d="M ${round2(lo)} ${yb} L ${round2(hi)} ${yb} M ${round2(lo)} ${yb} L ${round2(lo)} ${yb + 5} M ${round2(hi)} ${yb} L ${round2(hi)} ${yb + 5}" stroke-width="1.5"/>`;
    // a label sits outward from the cursor when asked (two brackets meeting at the cursor never overprint)
    const ba = b.anchor === 'start' ? 'start' : b.anchor === 'end' ? 'end' : 'middle';
    // 14px clears the cursor's 10px bloom, so two labels meeting at it keep a readable gutter
    const bx = ba === 'start' ? lo + 14 : ba === 'end' ? hi - 14 : (lo + hi) / 2;
    pin += `<text class="orr-standing__rep orr-standing__bracket-n" x="${round2(bx)}" y="${yb - 5}" text-anchor="${ba}">${String(b.label)}</text>`;
  });
  out = out.replace('<!--pin-->', pin);
  if (rungs.length) {
    // the contract rungs are points on this same axis: a leader down from the rule to each rung's word,
    // reached ones in the light, locked ones dim, sealed ones dimmer; the cursor already says where you are
    // rows are assigned so no leader ever drops through a neighbour's word: a rung standing inside an
    // earlier word's run takes a shallower row than that word; outside every run it takes the deepest
    placed.forEach(({ rung, lines, x, row }) => {
      const state = rung.state === 'reached' ? 'is-reached' : rung.state === 'sealed' ? 'is-sealed' : 'is-locked';
      if (!rungWords) {
        // a short screen: the rungs are ticks under the rule (reached ones in the light); the reading names the next
        out += `<path class="orr-core orr-standing__rung-tick ${state}" d="M ${round2(x)} ${y + 9} L ${round2(x)} ${y + 15}" stroke-width="2"/>`;
        return;
      }
      const rowY = y + rungTop + row * pitch;
      // the leader: down from the rule, a 45-degree elbow of 12px, the word after it
      out += `<path class="orr-core orr-standing__rung-leader" d="M ${round2(x)} ${y + 29} L ${round2(x)} ${rowY - 15} L ${round2(x + 12)} ${rowY - 3}" stroke-width="1.5"/>`;
      out += `<text class="orr-standing__rung ${state}${Array.isArray(rung.detail) && rung.detail.length ? ' is-next' : ''}" x="${round2(x + 15)}" y="${rowY}" text-anchor="start">${lines.map((l, li) => `<tspan x="${round2(x + 15)}" dy="${li ? rungLead : 0}">${l}</tspan>`).join('')}</text>`;
      if (Array.isArray(rung.detail) && rung.detail.length) {
        out += `<text class="orr-standing__rung-detail" x="${round2(x + 15)}" y="${rowY + lines.length * rungLead + 4}" text-anchor="start">${rung.detail.map((l, li) => `<tspan x="${round2(x + 15)}" dy="${li ? 11 : 0}">${String(l)}</tspan>`).join('')}</text>`;
      }
    });
  } else {
    out += `<text class="orr-standing__rep" x="${round2(xc)}" y="${y + 32}" text-anchor="middle">${cur > 0 ? '+' : ''}${cur}</text>`;
  }
  out += `</svg>`;
  return `<div class="orr-standing${rungs.length && !rungWords ? ' is-rung-ticks' : ''}" style="height:${h}px">${out}</div>`;
}
