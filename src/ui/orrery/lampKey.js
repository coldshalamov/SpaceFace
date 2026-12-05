// src/ui/orrery/lampKey.js — the Lamp Key (design/frontend/ORRERY.md §3.6, §4 #10): the one primary
// verb on a screen. A flat amber field with dark ink and 8px corners, a ripple on press; and for an
// irreversible verb the Hold: a line of the Hand's light that traces the key's own silhouette while the
// key is held — out from the top-right corner, down the right edge, along the foot, up the left edge and
// back across the top — with a bright bead at its head, and a short bright segment before that corner
// where the verb commits. Let go early and it empties. The line reads the hold from `--sf-hold-p` (0..1),
// which src/ui/kit/holdVerb.js clocks on the `span.dp-holdring` it appends; this module puts the drawing
// inside that span. The field wears the lit-key finish from tokens.js (owner 2026-12-04: a current game or
// a top product site, not a flat slab and not a 2002 bevel): a solid amber face with a faint fall of light,
// a pale inner edge, a soft top highlight and a low amber glow; dark type in sentence case. Pressed, it scales
// to .985. A disabled key is a dark well with a muted word.
//
// A screen dresses its existing button; the word, the handlers and the attributes stay its own.
// The station's one Lamp Key is the tab's commit verb (Accept, Trade, Buy); Undock stays a word.

import { injectOrrery } from './tokens.js';

export const LAMPKEY_STYLE_ID = 'orr-lampkey-style';
const BONE = '236 230 216';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** the hold line runs this far outside the field, so it stands on the glass and not on the amber */
const RING_OUT = 9;
/** the old field cut, in px (kept for the unused disabled rim path) */
const CUT = 13;
/** the field's corner radius, in px; the hold line runs RING_OUT outside it, so its corners are RADIUS + RING_OUT */
const RADIUS = 8;
/** the last stretch of the perimeter before the cut, where the hold commits */
const COMMIT_LEN = 40;

const CSS = `
.orr-lampkey { position:relative; display:inline-flex !important; align-items:center; gap:0; min-height:44px !important; height:auto !important;
  padding:0 22px !important; margin:0; border:0 !important; border-radius:${RADIUS}px !important; background:none !important; box-shadow:none !important; clip-path:none !important;
  color:var(--dp-fin-lamp-ink, #1c1406) !important; cursor:pointer; overflow:visible !important; isolation:isolate; text-shadow:none !important;
  font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125% !important; font-variation-settings:"wdth" 125, "wght" 800 !important; font-weight:800 !important;
  font-size:15px !important; letter-spacing:0 !important; text-transform:none !important; line-height:1 !important;
  font-synthesis:none; font-variant-numeric:tabular-nums;
  transition:transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
.orr-lampkey::before { content:"" !important; position:absolute !important; z-index:-1; inset:0 !important; display:block !important; width:auto !important; height:auto !important; margin:0 !important;
  background:var(--dp-fin-lamp-face) !important; clip-path:none !important; border-radius:${RADIUS}px !important; border:0 !important;
  box-shadow:var(--dp-fin-lamp) !important;
  transition:background-color 140ms linear; }
/* the field carries no sheen: the band of light that crossed it every six seconds is retired */
.orr-lampkey::after { content:none !important; display:none !important; }
.orr-lampkey > .orr-lampkey__word { position:relative; z-index:1; }
.orr-lampkey:not(:disabled):is(:hover, :focus-visible)::before { background:var(--dp-fin-lamp-face-hot) !important; box-shadow:var(--dp-fin-lamp-hot) !important; }
.orr-lampkey:focus-visible { outline:2px solid rgb(255 217 140 / .85) !important; outline-offset:3px !important; }
/* consoleStandard's #screens focus rule (1,1,1) outranks the line above and sets border-radius:2px, so the ring
   was square and cut across the hold track's rounded corners; it follows the rounded field instead. */
#screens .orr-lampkey:focus-visible { border-radius:8px !important; }
.orr-lampkey:not(:disabled):active, .orr-lampkey.is-holding { transform:scale(.985); }
.orr-lampkey:not(:disabled):active::before, .orr-lampkey.is-holding::before {
  box-shadow:var(--dp-fin-lamp-down) !important; }
/* the key being charged stays the brightest filled shape; the travelling light is bigger than the field's edge */
.orr-lampkey.is-holding::before { background:var(--dp-fin-lamp-face-hot) !important; }
/* a disabled key is a dark key with a muted word: no amber, no sheen, no body of bone */
.orr-lampkey:disabled { cursor:default; color:rgb(242 240 234 / .64) !important; opacity:1 !important; filter:none !important; text-shadow:none !important; }
.orr-lampkey:disabled::before { background:rgb(18 20 24 / .88) !important; background-image:none !important; box-shadow:var(--dp-fin-well) !important; }
.orr-lampkey__rim { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; display:none; z-index:1; }
.orr-lampkey__rim path { fill:none; stroke:rgb(${BONE} / .5); stroke-width:1; stroke-linejoin:miter; }
.orr-lampkey:disabled .orr-lampkey__track { stroke:rgb(${BONE} / .34); }
.orr-lampkey:disabled .orr-lampkey__commit, .orr-lampkey:disabled .orr-lampkey__commit-bloom, .orr-lampkey:disabled .orr-lampkey__fill, .orr-lampkey:disabled .orr-lampkey__fillbloom { display:none; }
.orr-lampkey:disabled::after { display:none !important; inset:1px !important; animation:none !important; background:none !important; background-size:auto !important;
  clip-path:none !important; }
/* the hold: the ring span becomes a drawing laid over the key's silhouette, a little outside the field */
.orr-lampkey[data-hold] { margin-left:0 !important; margin-right:0 !important; }
.orr-lampkey .dp-holdring { position:absolute !important; left:${-RING_OUT}px !important; right:auto !important; top:${-RING_OUT}px !important; width:calc(100% + ${RING_OUT * 2}px) !important;
  height:calc(100% + ${RING_OUT * 2}px) !important; margin:0 !important; display:block !important; border-radius:${RADIUS + RING_OUT}px !important; vertical-align:baseline !important; flex:none !important;
  background:none !important; -webkit-mask:none !important; mask:none !important; pointer-events:none; overflow:visible; z-index:2; }
.orr-lampkey .dp-holdring::before, .orr-lampkey .dp-holdring::after { display:none !important; content:none !important; }
.orr-lampkey .dp-holdring > svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; display:block; }
/* at rest a faint track says "hold"; the fill is the Hand's light, its bloom under it; the commit segment is amber */
.orr-lampkey .orr-lampkey__track { fill:none; stroke:rgb(${BONE} / .5); stroke-width:1; }
.orr-lampkey .orr-lampkey__commit { fill:none; stroke:var(--dp-hand-hot, #ffd98c); stroke-width:2; }
.orr-lampkey .orr-lampkey__commit-bloom { fill:none; stroke:var(--dp-hand-hot, #ffd98c); stroke-width:8; opacity:.28; }
.orr-lampkey .orr-lampkey__fillbloom, .orr-lampkey .orr-lampkey__fill { fill:none; stroke:var(--dp-hand-hot, #ffd98c); stroke-linecap:round;
  stroke-dasharray:100 101; stroke-dashoffset:calc(100 - var(--sf-hold-p, 0) * 100); }
/* dasharray 100 101, not 100: with a bare 100 the gap is also 100, so at rest (offset 100) the next dash
   begins exactly at the path's end as a zero-length dash, and the round cap paints it as an amber dot
   on the track. A 101 gap pushes that dash past the end of the 100-unit path. */
.orr-lampkey .orr-lampkey__fill { stroke-width:3; }
.orr-lampkey .orr-lampkey__fillbloom { stroke-width:11; opacity:.36; }
/* the bead rides the same silhouette, ahead of the fill */
.orr-lampkey .dp-holdring > .orr-lampkey__bead { position:absolute; left:0; top:0; width:10px; height:10px; margin:-5px 0 0 -5px; border-radius:50%; pointer-events:none;
  background:var(--dp-hand-hot, #ffd98c); box-shadow:0 0 10px 3px rgb(255 217 140 / .7);
  offset-path:var(--orr-hold-path); offset-distance:calc(var(--sf-hold-p, 0) * 100%); offset-rotate:0deg; opacity:0; transition:opacity .12s linear; }
.orr-lampkey.is-holding .orr-lampkey__bead { opacity:1; }
/* the word under the key's left edge (default: beside, for Industry/Clips hold notes with room) */
.orr-lampkey .orr-lampkey__note { position:absolute; left:100%; right:auto; top:50%; transform:translateY(-50%); margin:0 0 0 18px; width:auto; text-align:left; pointer-events:none;
  font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px; letter-spacing:.16em; text-transform:uppercase; color:rgb(${BONE} / .62); white-space:nowrap; }
.orr-lampkey.orr-lampkey--small { min-height:38px !important; font-size:13.5px !important; }
.orr-lampkey.orr-lampkey--small .orr-lampkey__note { margin-left:14px; font-size: 12px; }
/* A hold instruction is part of the key's layout, so its words and the hold perimeter
   share one measured, focusable box. Let available width wrap the original copy instead
   of reserving an English-sized absolute note beside (or below) a narrow dossier. */
html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sx-dossier__foot .orr-lampkey.sx-ct-commit:has(.orr-lampkey__note),
.orr-lampkey.sx-ct-commit:has(.orr-lampkey__note) {
  box-sizing:border-box; flex-wrap:wrap; gap:4px 10px; justify-content:flex-start;
  min-width:0 !important; max-width:100%; min-height:44px !important;
  padding:8px 14px !important; margin-bottom:0 !important; letter-spacing:.1em !important;
}
.orr-lampkey.sx-ct-commit > .orr-lampkey__word {
  min-width:0; white-space:normal; overflow-wrap:anywhere; line-height:1.2;
}
html:root:not([data-sf-mobile="1"]) body #screens > .sx-berth.orr-station .sx-dossier__foot .orr-lampkey.sx-ct-commit .orr-lampkey__note,
.orr-lampkey.sx-ct-commit .orr-lampkey__note {
  position:static !important; transform:none !important; flex:0 1 auto; min-width:0;
  width:auto !important; max-width:100% !important; margin:0 !important;
  white-space:normal !important; overflow-wrap:anywhere; text-align:left !important;
  color:inherit; font-size:12px !important; font-stretch:100% !important;
  font-variation-settings:"wdth" 100, "wght" 650;
  letter-spacing:0 !important; line-height:1.25 !important;
}
html.sf-reduce-motion .orr-lampkey { transition:none; }
html.sf-reduce-motion .orr-lampkey:is(:hover, :focus-visible, :active, .is-holding) { transform:none; }
html.sf-reduce-motion .orr-lampkey::after { animation:none; }
`;

export function injectLampKey(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  if (doc.getElementById(LAMPKEY_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = LAMPKEY_STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/** The key's silhouette in the ring's own box (which stands RING_OUT outside the field on every side). */
/** The key's own silhouette on the half-pixel grid, for the rim a disabled key shows. */
export function rimPathD(width, height, edges = null) {
  const W = Math.max(1, width); const H = Math.max(1, height); const c = CUT;
  const q = (n) => Math.round(n * 100) / 100;
  // edges: the straight edges' centre lines in the key's own box (each on a device pixel's centre); by default a 0.75 inset
  const l = edges ? edges.l : 0.75; const t = edges ? edges.t : 0.75;
  const r = edges ? edges.r : W - 0.75; const b = edges ? edges.b : H - 0.75;
  return `M ${q(r - c)} ${q(t)} L ${q(r)} ${q(t + c)} L ${q(r)} ${q(b)} L ${q(l)} ${q(b)} L ${q(l)} ${q(t)} Z`;
}

function layoutRim(button) {
  const rim = button.querySelector && button.querySelector(':scope > .orr-lampkey__rim');
  if (!rim || typeof button.getBoundingClientRect !== 'function') return;
  const r = button.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return;
  // the rim draws in CSS px (viewBox = the box), each straight edge on the centre of the first whole pixel inside the
  // box, so a key at a fractional position still lights one row or column per edge, like its cut
  const W = r.width; const H = r.height;
  rim.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const edges = { l: Math.ceil(r.left) + 0.5 - r.left, t: Math.ceil(r.top) + 0.5 - r.top, r: Math.floor(r.right - 0.5) + 0.5 - r.left, b: Math.floor(r.bottom - 0.5) + 0.5 - r.top };
  const path = rim.querySelector('path');
  if (path) path.setAttribute('d', rimPathD(W, H, edges));
}

export function holdPathD(width, height) {
  const W = Math.max(1, width);
  const H = Math.max(1, height);
  const R = Math.min(RADIUS + RING_OUT, (W - 1) / 2, (H - 1) / 2);
  const a = (x, y) => `A ${R} ${R} 0 0 1 ${x} ${y}`;
  // starts below the top-right corner and runs clockwise (right edge, foot, left edge, top, that corner), on the
  // half-pixel grid so a 1px track reads as one row; each corner is the field's radius grown by RING_OUT
  return `M ${W - 0.5} ${R + 0.5} L ${W - 0.5} ${H - R - 0.5} ${a(W - R - 0.5, H - 0.5)} L ${R + 0.5} ${H - 0.5} ${a(0.5, H - R - 0.5)}`
    + ` L 0.5 ${R + 0.5} ${a(R + 0.5, 0.5)} L ${W - R - 0.5} 0.5 ${a(W - 0.5, R + 0.5)} Z`;
}

function svgEl(doc, name, attrs) {
  const el = doc.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Lay the hold drawing over the key's current box. Re-run whenever the key's size changes. */
function layoutHold(button, ring) {
  if (!button || !ring || typeof button.getBoundingClientRect !== 'function') return;
  const r = button.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0)) return;
  const W = Math.round(r.width + RING_OUT * 2);
  const H = Math.round(r.height + RING_OUT * 2);
  const d = holdPathD(W, H);
  const svg = ring.querySelector('svg');
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const p of svg.querySelectorAll('.orr-lampkey__track, .orr-lampkey__fillbloom, .orr-lampkey__fill')) p.setAttribute('d', d);
    const c = Math.min(RADIUS + RING_OUT, (W - 1) / 2, (H - 1) / 2);
    for (const commit of svg.querySelectorAll('.orr-lampkey__commit, .orr-lampkey__commit-bloom')) commit.setAttribute('d', `M ${Math.max(0, W - c - COMMIT_LEN)} 0.5 L ${W - c - 0.5} 0.5`);
  }
  if (ring.style && typeof ring.style.setProperty === 'function') ring.style.setProperty('--orr-hold-path', `path("${d}")`);
}

/**
 * Dress a screen's own button as the Lamp Key. With `hold`, the button carries `data-hold` and its
 * `.dp-holdring` (from attachHoldVerb) becomes the hold drawing round the key; `note` is the word
 * under the key. The fill and the bead read `--sf-hold-p` from the ring, so the caller's hold
 * clock drives both.
 */
export function dressLampKey(button, { hold = false, note = '' } = {}) {
  if (!button || typeof button.classList !== 'object') return button;
  const doc = button.ownerDocument || globalThis.document;
  injectLampKey(doc);
  button.classList.add('orr-lampkey');
  if (!button.querySelector || !button.querySelector('.orr-lampkey__word')) {
    // wrap the loose word so it can stand above the field
    const word = doc.createElement('span');
    word.className = 'orr-lampkey__word';
    const first = [...button.childNodes].find((n) => n.nodeType === 3 ? n.textContent.trim() : (n.nodeType === 1 && !n.classList.contains('dp-holdring')));
    if (first) { button.insertBefore(word, first); word.appendChild(first); }
  }
  // the rim: the silhouette a disabled key shows instead of a field (drawn along the cut, which a box shadow cannot follow)
  if (button.querySelector && !button.querySelector(':scope > .orr-lampkey__rim') && typeof doc.createElementNS === 'function') {
    const rim = svgEl(doc, 'svg', { class: 'orr-lampkey__rim', 'aria-hidden': 'true', focusable: 'false', viewBox: '0 0 100 40' });
    rim.appendChild(svgEl(doc, 'path', { d: rimPathD(100, 40), 'vector-effect': 'non-scaling-stroke' }));
    button.appendChild(rim);
    layoutRim(button);
    if (typeof ResizeObserver === 'function') { try { new ResizeObserver(() => layoutRim(button)).observe(button); } catch (_) { /* no observer, no resize */ } }
  }
  if (hold) {
    button.setAttribute('data-hold', '1');
    const ring = button.querySelector && button.querySelector('.dp-holdring');
    if (ring && !ring.querySelector('svg') && typeof doc.createElementNS === 'function') {
      const svg = svgEl(doc, 'svg', { 'aria-hidden': 'true', focusable: 'false', viewBox: '0 0 100 40' });
      svg.append(
        svgEl(doc, 'path', { class: 'orr-lampkey__track', d: holdPathD(100, 40), 'vector-effect': 'non-scaling-stroke' }),
        svgEl(doc, 'path', { class: 'orr-lampkey__commit-bloom', d: 'M 0 0 L 0 0', 'vector-effect': 'non-scaling-stroke' }),
        svgEl(doc, 'path', { class: 'orr-lampkey__commit', d: 'M 0 0 L 0 0', 'vector-effect': 'non-scaling-stroke' }),
        svgEl(doc, 'path', { class: 'orr-lampkey__fillbloom', d: holdPathD(100, 40), pathLength: 100, 'vector-effect': 'non-scaling-stroke' }),
        svgEl(doc, 'path', { class: 'orr-lampkey__fill', d: holdPathD(100, 40), pathLength: 100, 'vector-effect': 'non-scaling-stroke' }),
      );
      ring.appendChild(svg);
      const bead = doc.createElement('span');
      bead.className = 'orr-lampkey__bead';
      bead.setAttribute('aria-hidden', 'true');
      ring.appendChild(bead);
      layoutHold(button, ring);
      const raf = globalThis.requestAnimationFrame;
      if (typeof raf === 'function') raf(() => layoutHold(button, ring));
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => layoutHold(button, ring));
        ro.observe(button);
      }
    }
    if (note && button.querySelector && !button.querySelector('.orr-lampkey__note')) {
      const n = doc.createElement('span');
      n.className = 'orr-lampkey__note';
      n.setAttribute('aria-hidden', 'true');
      // Keep caller copy intact; the layout wraps it at the available width.
      n.textContent = note;
      button.appendChild(n);
    }
  }
  return button;
}
