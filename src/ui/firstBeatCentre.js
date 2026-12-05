// The centre word for a first success (20_THE_FIRST_HOUR rule 4, "one feel in both doors").
// Swarm speaks these through its announcer column; Adventure has no such column, so this is the
// same word, same size and ink, in the same upper-centre seat, for about 1.3 s, then it hands
// back. It shares the one callout voice (calloutVoice.js): a first beat is priority 4 and outranks
// kill words, danger-grade lines still win. Reduced motion draws it still.
import { claimCalloutVoice } from './calloutVoice.js';

export const FIRST_BEAT_CENTRE_TTL_MS = 1300;
export const FIRST_BEAT_EVENT = 'callout:firstBeat';
export const FIRST_BEAT_CLEARANCE_PX = 8;
export const FIRST_BEAT_OBSTACLE_SELECTOR = '.sf-helm-offer:not([hidden]), .sf-helm-mode:not([hidden]), #alerts .sf-alert--floor:not([hidden])';
const STYLE_ID = 'sf-firstbeat-css';
const CSS = `
.sf-firstbeat { position:fixed; left:50%; top:13vh; transform:translateX(-50%); z-index:14;
  pointer-events:none; font-family:var(--dp-face-etch, var(--sf-subhead-face, system-ui, sans-serif));
  font-weight:800; font-size:30px; letter-spacing:.22em; text-transform:uppercase; white-space:nowrap;
  color:var(--dp-lamp, #f2b950); text-shadow:var(--dp-emit, 0 0 18px rgb(232 226 212 / .3));
  animation:sf-firstbeat-in .22s ease-out; }
.sf-firstbeat[hidden] { display:none; }
html.sf-reduce-motion .sf-firstbeat { animation:none; }
@keyframes sf-firstbeat-in { from { opacity:0; transform:translateX(-50%) scale(1.12); } to { opacity:1; transform:translateX(-50%) scale(1); } }
`;

/**
 * Nearest unobstructed top for the transient centre word. The berth/helm guidance is more useful
 * than the celebration, so when their boxes intersect the word steps below the guidance instead of
 * printing through it. Pure rectangle math keeps the presenter testable.
 */
export function firstBeatTopPx({ baseTopPx = 0, width = 0, height = 0, centreX = 0, obstacles = [], clearancePx = FIRST_BEAT_CLEARANCE_PX } = {}) {
  let top = Math.max(0, Number(baseTopPx) || 0);
  const w = Math.max(0, Number(width) || 0);
  const h = Math.max(0, Number(height) || 0);
  const left = (Number(centreX) || 0) - w / 2;
  const right = (Number(centreX) || 0) + w / 2;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const rect of obstacles || []) {
      if (!rect || rect.visible === false) continue;
      const r = { left: Number(rect.left), right: Number(rect.right), top: Number(rect.top), bottom: Number(rect.bottom) };
      if (![r.left, r.right, r.top, r.bottom].every(Number.isFinite) || r.right <= r.left || r.bottom <= r.top) continue;
      const horizontal = r.left < right && r.right > left;
      const vertical = r.bottom > top && r.top < top + h;
      if (horizontal && vertical) {
        const next = r.bottom + clearancePx;
        if (next > top) { top = next; moved = true; }
      }
    }
    if (!moved) break;
  }
  return Math.round(top);
}

let live = null;

export function ensureFirstBeatCentre({ bus = null, doc = globalThis.document } = {}) {
  if (live) return live;
  if (!bus || typeof bus.on !== 'function' || !doc || !doc.createElement || !doc.body) return null;
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.appendChild(style);
  }
  const node = doc.createElement('div');
  node.className = 'sf-firstbeat';
  node.hidden = true;
  node.setAttribute('role', 'status');
  doc.body.appendChild(node);
  let timer = null;
  const off = bus.on(FIRST_BEAT_EVENT, (p) => {
    const text = p && typeof p.text === 'string' ? p.text : '';
    if (!text) return;
    if (!claimCalloutVoice(`fb:${text}`, 4, FIRST_BEAT_CENTRE_TTL_MS)) return;
    node.textContent = text;
    node.hidden = false;
    // The berth offer often owns this upper-centre channel at the same instant the first throw
    // lands. Measure once and step the celebration below any live instruction it would overwrite.
    const view = doc.defaultView || globalThis;
    const innerW = Number.isFinite(view.innerWidth) ? view.innerWidth : 0;
    const innerH = Number.isFinite(view.innerHeight) ? view.innerHeight : 0;
    const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
    const width = node.offsetWidth || (rect && rect.width) || 0;
    const height = node.offsetHeight || (rect && rect.height) || 34;
    const obstacles = typeof doc.querySelectorAll === 'function'
      ? [...doc.querySelectorAll(FIRST_BEAT_OBSTACLE_SELECTOR)].map((el) => (
        typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null))
      : [];
    const baseTopPx = innerH * 0.13;
    const seatedTop = firstBeatTopPx({ baseTopPx, width, height, centreX: innerW / 2, obstacles });
    node.style.top = seatedTop === Math.round(baseTopPx) ? '' : `${seatedTop}px`;
    // Restart the entrance each time.
    node.style.animation = 'none';
    void node.offsetWidth;
    node.style.animation = '';
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { node.hidden = true; timer = null; }, FIRST_BEAT_CENTRE_TTL_MS);
  });
  live = {
    node,
    destroy() {
      if (timer) clearTimeout(timer);
      if (typeof off === 'function') off();
      if (node.parentNode) node.parentNode.removeChild(node);
      live = null;
    },
  };
  return live;
}

export function releaseFirstBeatCentre() {
  if (live) live.destroy();
}
