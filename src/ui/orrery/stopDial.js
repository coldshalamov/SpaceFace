// ORRERY Stop Scale (design/frontend/ORRERY.md §4 #8 Scale + #2 the Hand; §6 New game: the starter
// hulls as stations, difficulty as a stop selector with the Hand).
//
// A ruled line of light with a station per choice and an amber index that slides (on the shared
// spring, one slight overshoot) to the chosen station. It builds no controls: it takes a row of real
// buttons a screen already made — aria-pressed marks the choice; the screen keeps its roving focus,
// Tab stops and click handlers — and only seats them under their stations and draws the scale.
// Optional produced art per station (a hull's holo plan view) stands above the ruler.
//
// (A dial was tried first: four labelled stops on a dial narrow enough for a form column put the two
// middle labels on top of each other, and the needle crossed the hull art. A scale keeps every
// station a full column apart.)
import { ensureStyle } from '../kit/style.js';
import { svg } from './svg.js';
import { createSpring } from './motion.js';
import { injectOrrery } from './tokens.js';
import { requestUiFrame } from '../uiFrameClock.js';

const STYLE_ID = 'sf-orrery-stopscale-style';
const CSS = `
.orr-stopscale { position:relative; width:var(--orr-scale-w, 460px); height:var(--orr-scale-h, 76px); margin:4px 0 2px; }
.orr-stopscale > svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
.orr-stopscale > .orr-stopscale__row { position:absolute !important; inset:0; width:auto !important; margin:0 !important; padding:0 !important; display:block !important; }
.orr-stopscale > .orr-stopscale__row > li { position:absolute; margin:0; transform:translateX(-50%); list-style:none; text-align:center; }
.orr-turntable { position:absolute; inset:0; pointer-events:none; z-index:3; }
.orr-turntable > svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
.orr-turntable > .orr-turntable__row { position:absolute !important; inset:0; width:auto !important; margin:0 !important; padding:0 !important; display:block !important; }
.orr-turntable > .orr-turntable__row > li { position:absolute; margin:0; transform:translateX(-50%); list-style:none; text-align:center; pointer-events:auto; }
.orr-turntable__art { position:absolute; transform:translateX(-50%); pointer-events:none; opacity:1; background:center / 178% auto no-repeat;
  filter:saturate(.75) brightness(.62) drop-shadow(0 10px 8px rgb(0 0 0 / .55)); transition:opacity .22s linear, filter .22s linear; }
/* the chosen hull is the staged one: its station keeps only its word and the lit index */
.orr-turntable__art.is-on { opacity:0; }
html.sf-reduce-motion .orr-turntable__art { transition:none; }
.orr-stationrow { position:relative !important; padding-bottom:26px !important; }
.orr-stationrow > .orr-stationrow__rule { position:absolute; left:0; right:0; bottom:0; width:100%; height:20px; overflow:visible; pointer-events:none; }
/* the chosen station rests as a bright bone notch; the Hand lights amber only where the player is */
.orr-stationrow__rule .orr-stationrow__blade, .orr-stationrow__rule .orr-stationrow__bead { fill:rgb(236 230 216 / .9); }
.orr-stationrow__rule .orr-stationrow__glow { fill:rgb(236 230 216 / .5); opacity:.14; }
.orr-stationrow__rule .orr-stationrow__beam { stroke:rgb(236 230 216 / .6); opacity:.14; }
.orr-stationrow__rule path.orr-stationrow__tick { stroke:rgb(236 230 216 / .5); }
.orr-stationrow__rule path.orr-stationrow__tick.is-chosen { stroke:rgb(246 241 230 / .95); }
.orr-stationrow:is(:focus-within, :hover) .orr-stationrow__blade { fill:var(--dp-hand, #f2b950); }
.orr-stationrow:is(:focus-within, :hover) .orr-stationrow__bead { fill:var(--dp-hand-hot, #ffd98c); }
.orr-stationrow:is(:focus-within, :hover) .orr-stationrow__glow { fill:var(--dp-hand, #f2b950); opacity:.22; }
.orr-stationrow:is(:focus-within, :hover) .orr-stationrow__beam { stroke:var(--dp-hand, #f2b950); opacity:.22; }
.orr-stationrow:is(:focus-within, :hover) path.orr-stationrow__tick.is-chosen { stroke:var(--dp-hand, #f2b950); }
.orr-stopscale__art { position:absolute; transform:translate(-50%, -50%); pointer-events:none; opacity:.42;
  background:center / contain no-repeat; transition:opacity .2s linear, transform .32s var(--dp-ease-out, ease-out), filter .2s linear; }
.orr-stopscale__art.is-on { opacity:1; transform:translate(-50%, -50%) scale(1.14); filter:drop-shadow(0 0 12px rgb(223 238 255 / .4)); }
html.sf-reduce-motion .orr-stopscale__art { transition:none; }
/* the ruler stood on end: same scale, stations down a column — a pick-one whose words cannot
   share one line (a grown locale's four names past a form column's edge) still reads (D136) */
.orr-stopscale--y > .orr-stopscale__row > li { transform:none; text-align:left; }
/* a word longer than its column allowance wraps mid-token before it can paint past the ruler —
   the screens pin .k-word to nowrap, so the bound has to be important to be real (REV-D136b.4) */
.orr-stopscale--y .k-word { white-space:normal !important; overflow-wrap:anywhere; }
.orr-turntable--carousel > .orr-turntable__row > li, .orr-turntable--carousel > .orr-turntable__art { transition:left .55s cubic-bezier(.2,.9,.25,1), top .55s cubic-bezier(.2,.9,.25,1), opacity .35s ease, transform .55s cubic-bezier(.2,.9,.25,1); }
.orr-turntable--carousel > .orr-turntable__art { transform:translateX(-50%) scale(.7); transform-origin:50% 100%; opacity:.55; }
.orr-turntable--carousel > .orr-turntable__art.is-on { opacity:0; transform:translateX(-50%) scale(.7); }
html.sf-reduce-motion .orr-turntable--carousel > .orr-turntable__row > li, html.sf-reduce-motion .orr-turntable--carousel > .orr-turntable__art { transition:none; }
`;



/**
 * The shared turntable / stop-scale material, injected on its own. A screen that mounts the yard
 * carousel without also mounting a stop scale (TRAITS-UI-1's Swarm ship ring) needs the turntable's
 * absolute row before the carousel can seat its names; this is the same sheet every stop scale uses.
 */
export function injectOrreryTurntableStyles(doc = globalThis.document) {
  if (!doc) return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, CSS);
}

/**
 * @param {object} o
 * @param {HTMLElement} o.row        the row (ul) of buttons; the one with aria-pressed="true" is the choice
 * @param {number} [o.width]         scale width in px
 * @param {Object<string,string>} [o.art]  per-button produced art: data-action -> image url
 * @param {number} [o.artSize]       art size in px
 * @param {string} [o.axis]          'x' (default) seats the stations along a horizontal ruler;
 *                                   'y' stands the ruler on its end — the stations stack, so a
 *                                   pick-one in a narrow column keeps every word whole
 */
export function createStopScale({ row, width = 460, art = null, artSize = 72, axis = 'x' } = {}) {
  const doc = (row && row.ownerDocument) || globalThis.document;
  if (!row || !doc || typeof doc.createElementNS !== 'function' || !row.parentNode) {
    return { el: null, update() {}, dispose() {} };
  }
  injectOrrery();
  ensureStyle(doc, STYLE_ID, CSS);
  const vertical = axis === 'y';
  const hasArt = !!art && !vertical;
  const ruleY = hasArt ? artSize + 26 : 16;
  // a vertical scale's ruler is a fixed inset from the left; the words stand to its right
  const ruleX = 18;
  // room under the ruler for a word and its one-line sub (a row without subs needs less)
  const hasSub = !!row.querySelector('.k-word-sub, .dp-menu__note, .dp-lit__note');
  const H = ruleY + (hasSub ? 56 : 40);
  const pad = 46;
  const minGap = 22;
  const minPad = 12;
  const wrap = doc.createElement('div');
  wrap.className = vertical ? 'orr-stopscale orr-stopscale--y' : 'orr-stopscale';
  wrap.style.setProperty('--orr-scale-w', `${width}px`);
  wrap.style.setProperty('--orr-scale-h', `${H}px`);
  row.parentNode.insertBefore(wrap, row);
  const face = svg('svg', { class: 'orr-svg', viewBox: `0 0 ${width} ${H}`, 'aria-hidden': 'true' });
  wrap.appendChild(face);
  wrap.appendChild(row);
  row.classList.add('orr-stopscale__row');

  const items = () => [...row.children].filter((li) => li.querySelector && li.querySelector('button'));
  // Stations follow content, not a fixed ruler: the measured word widths set the station
  // spacing so a longer localization widens the scale instead of clipping its labels (D34).
  // Before first layout (offsetWidth 0) the caller's width holds an even spread.
  function stationXs() {
    const lis = items();
    const n = Math.max(1, lis.length);
    const ws = lis.map((li) => Math.max(0, li.offsetWidth || 0));
    if (ws.some((w) => w <= 0)) {
      return { W: width, xs: Array.from({ length: n }, (_, i) => (n > 1 ? pad + (i * (width - pad * 2)) / (n - 1) : width / 2)) };
    }
    const sumW = ws.reduce((a, w) => a + w, 0);
    const avail = (wrap.parentNode && wrap.parentNode.clientWidth) || 0;
    const gap = avail > 0 && sumW + minGap * (n - 1) + minPad * 2 > avail
      ? Math.max(10, (avail - sumW - minPad * 2) / Math.max(1, n - 1)) : minGap;
    const W = Math.max(avail > 0 ? Math.min(width, avail) : width, sumW + gap * (n - 1) + minPad * 2);
    const extra = (W - sumW - minPad * 2) / Math.max(1, n - 1);
    const xs = [];
    let x = minPad;
    for (let i = 0; i < n; i++) {
      x += ws[i] / 2;
      xs.push(x);
      x += ws[i] / 2 + (i + 1 < n ? extra : 0);
    }
    return { W, xs };
  }

  // the same measure stood on end: each station's measured height stacks the words with one beat
  // of air, the wrap's height is what the words need — a long word can never crowd a sibling or
  // run the ruler past the column (D136)
  function stationYs() {
    const lis = items();
    const n = Math.max(1, lis.length);
    const hs = lis.map((li) => Math.max(0, li.offsetHeight || 0));
    const avail = (wrap.parentNode && wrap.parentNode.clientWidth) || 0;
    const W = avail > 0 ? Math.min(width, avail) : width;
    if (hs.some((h) => h <= 0)) {
      return { W, H: n * 34 + minPad * 2, ys: Array.from({ length: n }, (_, i) => minPad + 17 + i * 34) };
    }
    const sumH = hs.reduce((a, h) => a + h, 0);
    const beat = 12;
    const H = sumH + beat * (n - 1) + minPad * 2;
    const ys = [];
    let y = minPad;
    for (let i = 0; i < n; i++) {
      y += hs[i] / 2;
      ys.push(y);
      y += hs[i] / 2 + (i + 1 < n ? beat : 0);
    }
    return { W, H, ys };
  }

  let xs = [vertical ? 30 : width / 2];
  let stationTicks = [];
  const arts = [];
  const bloom = svg('path', { d: '', class: 'orr-bloom orr-hand', 'stroke-width': 7, opacity: '.22' });
  const blade = svg('path', { d: '', fill: 'var(--dp-hand, #f2b950)' });
  const beadBloom = svg('circle', { r: 7, fill: 'var(--dp-hand, #f2b950)', opacity: '.22' });
  const bead = svg('circle', { r: 3.4, fill: 'var(--dp-hand-hot, #ffd98c)' });
  const top = ruleY - 16;
  const paint = vertical
    ? (v) => {
      blade.setAttribute('d', `M ${ruleX} ${(v - 2).toFixed(1)} L ${ruleX + 16} ${v.toFixed(1)} L ${ruleX} ${(v + 2).toFixed(1)} Z`);
      bloom.setAttribute('d', `M ${ruleX} ${v.toFixed(1)} L ${ruleX + 16} ${v.toFixed(1)}`);
      for (const b of [bead, beadBloom]) { b.setAttribute('cx', String(ruleX)); b.setAttribute('cy', v.toFixed(1)); }
    }
    : (x) => {
      blade.setAttribute('d', `M ${(x - 2).toFixed(1)} ${ruleY} L ${x.toFixed(1)} ${top} L ${(x + 2).toFixed(1)} ${ruleY} Z`);
      bloom.setAttribute('d', `M ${x.toFixed(1)} ${ruleY} L ${x.toFixed(1)} ${top}`);
      for (const b of [bead, beadBloom]) { b.setAttribute('cx', x.toFixed(1)); b.setAttribute('cy', String(ruleY)); }
    };
  const spring = createSpring({ value: xs[0], preset: { k: 300, c: 25 }, onUpdate: paint });

  // the ruler: a line of light, fine graduations, a heavier tick at each station — rebuilt
  // whenever a relayout moves the stations
  function layout() {
    if (vertical) { layoutY(); return; }
    const geo = stationXs();
    xs = geo.xs;
    wrap.style.setProperty('--orr-scale-w', `${geo.W}px`);
    face.setAttribute('viewBox', `0 0 ${geo.W} ${H}`);
    face.textContent = '';
    const x0 = Math.max(2, xs[0] - 26);
    const x1 = Math.min(geo.W - 2, xs[xs.length - 1] + 26);
    face.appendChild(svg('path', { d: `M ${x0} ${ruleY} L ${x1} ${ruleY}`, class: 'orr-core orr-rest', 'stroke-width': 1 }));
    const fine = [];
    for (let x = x0 + 4; x < x1; x += 8) fine.push(`M ${x.toFixed(1)} ${ruleY} L ${x.toFixed(1)} ${ruleY + 4}`);
    face.appendChild(svg('path', { d: fine.join(' '), class: 'orr-core orr-faint', 'stroke-width': 1 }));
    stationTicks = xs.map((x) => {
      const t = svg('path', { d: `M ${x.toFixed(1)} ${ruleY - 6} L ${x.toFixed(1)} ${ruleY + 8}`, class: 'orr-core orr-hi', 'stroke-width': 1.5 });
      face.appendChild(t);
      return t;
    });
    face.append(bloom, blade, beadBloom, bead);
    // seat each button under its station; the art stands above it
    items().forEach((li, i) => {
      li.style.left = `${xs[i].toFixed(1)}px`;
      li.style.top = `${ruleY + 14}px`;
      if (arts[i]) arts[i].style.left = `${xs[i].toFixed(1)}px`;
    });
    current = -1;
    update({ instant: true });
  }

  // the ruler stood on end: ticks run out of a vertical line of light, the Hand points into the
  // word, and each word keeps the whole column to write itself on — nothing shares a line, so
  // nothing can collide or sever (D136)
  function layoutY() {
    const geo = stationYs();
    xs = geo.ys;
    wrap.style.setProperty('--orr-scale-w', `${geo.W}px`);
    wrap.style.setProperty('--orr-scale-h', `${geo.H}px`);
    face.setAttribute('viewBox', `0 0 ${geo.W} ${geo.H}`);
    face.textContent = '';
    const y0 = Math.max(2, xs[0] - 14);
    const y1 = Math.min(geo.H - 2, xs[xs.length - 1] + 14);
    face.appendChild(svg('path', { d: `M ${ruleX} ${y0.toFixed(1)} L ${ruleX} ${y1.toFixed(1)}`, class: 'orr-core orr-rest', 'stroke-width': 1 }));
    const fine = [];
    for (let y = y0 + 4; y < y1; y += 8) fine.push(`M ${ruleX} ${y.toFixed(1)} L ${ruleX + 4} ${y.toFixed(1)}`);
    face.appendChild(svg('path', { d: fine.join(' '), class: 'orr-core orr-faint', 'stroke-width': 1 }));
    stationTicks = xs.map((y) => {
      const t = svg('path', { d: `M ${ruleX - 6} ${y.toFixed(1)} L ${ruleX + 8} ${y.toFixed(1)}`, class: 'orr-core orr-hi', 'stroke-width': 1.5 });
      face.appendChild(t);
      return t;
    });
    face.append(bloom, blade, beadBloom, bead);
    // a word gets the rest of the column after the ruler; an extreme single token wraps rather
    // than painting into the next column
    const maxW = Math.max(60, geo.W - ruleX - 26 - 6);
    items().forEach((li, i) => {
      const h = li.offsetHeight || 30;
      li.style.left = `${ruleX + 26}px`;
      li.style.top = `${(xs[i] - h / 2).toFixed(1)}px`;
      li.style.maxWidth = `${maxW}px`;
    });
    current = -1;
    update({ instant: true });
  }

  items().forEach((li, i) => {
    const action = li.querySelector('button').dataset.action;
    if (hasArt && art[action]) {
      const img = doc.createElement('div');
      img.className = 'orr-stopscale__art';
      Object.assign(img.style, { top: `${(ruleY - 12 - artSize / 2).toFixed(1)}px`, width: `${artSize}px`, height: `${artSize}px`, backgroundImage: `url("${art[action]}")` });
      wrap.insertBefore(img, row);
      arts[i] = img;
    }
  });

  let current = -1;
  function update({ instant = false } = {}) {
    let idx = items().findIndex((li) => li.querySelector('button[aria-pressed="true"]'));
    if (idx < 0) idx = 0;
    if (idx === current && !instant) return;
    current = idx;
    spring.set(xs[idx], { instant });
    stationTicks.forEach((t, i) => {
      t.setAttribute('class', `orr-core ${i === idx ? 'orr-hand' : 'orr-hi'}`);
      t.setAttribute('opacity', i === idx ? '1' : '.5');
    });
    arts.forEach((img, i) => { if (img) img.classList.toggle('is-on', i === idx); });
  }
  // the screen flips aria-pressed on pick: follow it without the screen having to call us
  let mo = null;
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(() => update());
    mo.observe(row, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  }
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => layout());
    ro.observe(row);
    for (const li of items()) ro.observe(li);
  }
  if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') doc.fonts.ready.then(() => layout());
  if (typeof requestAnimationFrame === 'function') requestUiFrame(() => layout());
  layout();
  return {
    el: wrap,
    update,
    measure: layout,
    dispose() { spring.stop(); if (mo) mo.disconnect(); if (ro) ro.disconnect(); },
  };
}

/**
 * Station ROW: the flowing form, for rows of produced-art choices (mode, build, arena tiles). The row
 * keeps its own flex flow -- each choice keeps its art and its word -- and loses its card; a ruled
 * line of light runs under the row with a tick under every choice, and the amber index slides to
 * the chosen one (aria-pressed / aria-selected). Measured from the laid-out row, re-measured when
 * the row resizes, so it follows wrapping and responsive sizes without a fixed geometry.
 */
export function createStationRow({ row } = {}) {
  const doc = (row && row.ownerDocument) || globalThis.document;
  if (!row || !doc || typeof doc.createElementNS !== 'function' || !row.parentNode || typeof row.getBoundingClientRect !== 'function') {
    return { el: null, update() {}, dispose() {} };
  }
  injectOrrery();
  ensureStyle(doc, STYLE_ID, CSS);
  row.classList.add('orr-stationrow');
  const face = svg('svg', { class: 'orr-svg orr-stationrow__rule', 'aria-hidden': 'true' });
  row.appendChild(face);
  const line = svg('path', { d: '', class: 'orr-core orr-rest', 'stroke-width': 1 });
  const fine = svg('path', { d: '', class: 'orr-core orr-faint', 'stroke-width': 1 });
  const ticks = svg('g');
  const bloom = svg('path', { d: '', class: 'orr-stationrow__beam', 'stroke-width': 7, fill: 'none', 'stroke-linecap': 'round' });
  const blade = svg('path', { d: '', class: 'orr-stationrow__blade' });
  const beadBloom = svg('circle', { r: 7, class: 'orr-stationrow__glow' });
  const bead = svg('circle', { r: 3.2, class: 'orr-stationrow__bead' });
  face.append(line, fine, ticks, bloom, blade, beadBloom, bead);
  const Y = 10;
  const buttons = () => [...row.querySelectorAll('button')];
  let xs = [];
  let current = -1;
  const paint = (x) => {
    blade.setAttribute('d', `M ${(x - 2).toFixed(1)} ${Y} L ${x.toFixed(1)} ${Y - 14} L ${(x + 2).toFixed(1)} ${Y} Z`);
    bloom.setAttribute('d', `M ${x.toFixed(1)} ${Y} L ${x.toFixed(1)} ${Y - 14}`);
    for (const b of [bead, beadBloom]) { b.setAttribute('cx', x.toFixed(1)); b.setAttribute('cy', String(Y)); }
  };
  const spring = createSpring({ value: 0, preset: { k: 300, c: 25 }, onUpdate: paint });
  function measure() {
    const rb = row.getBoundingClientRect();
    if (!rb.width) return;
    face.setAttribute('viewBox', `0 0 ${rb.width.toFixed(1)} 20`);
    xs = buttons().map((b) => { const bb = b.getBoundingClientRect(); return bb.left - rb.left + bb.width / 2; });
    // the line spans the stations (and a little air), not the whole row box
    const x0 = Math.max(0, (xs[0] ?? 0) - 36);
    const x1 = Math.min(rb.width, (xs[xs.length - 1] ?? rb.width) + 36);
    line.setAttribute('d', `M ${x0} ${Y} L ${x1.toFixed(1)} ${Y}`);
    const f = [];
    for (let x = x0 + 4; x < x1; x += 8) f.push(`M ${x.toFixed(1)} ${Y} L ${x.toFixed(1)} ${Y + 4}`);
    fine.setAttribute('d', f.join(' '));
    ticks.textContent = '';
    xs.forEach((x) => ticks.appendChild(svg('path', { d: `M ${x.toFixed(1)} ${Y - 5} L ${x.toFixed(1)} ${Y + 7}`, class: 'orr-core orr-stationrow__tick', 'stroke-width': 1.4 })));
    current = -1;
    update({ instant: true });
  }
  function update({ instant = false } = {}) {
    const list = buttons();
    let idx = list.findIndex((b) => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true');
    if (idx < 0 || !xs.length) return;
    if (idx === current && !instant) return;
    current = idx;
    spring.set(xs[idx], { instant });
    [...ticks.children].forEach((t, i) => t.classList.toggle('is-chosen', i === idx));
  }
  let mo = null;
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(() => update());
    mo.observe(row, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected'] });
  }
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => measure());
    ro.observe(row);
    for (const b of buttons()) ro.observe(b);
  }
  for (const img of row.querySelectorAll('img')) if (!img.complete) img.addEventListener('load', () => measure(), { once: true });
  if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') doc.fonts.ready.then(() => measure());
  if (typeof requestAnimationFrame === 'function') requestUiFrame(() => measure());
  measure();
  return { el: face, update, measure, dispose() { spring.stop(); if (mo) mo.disconnect(); if (ro) ro.disconnect(); face.remove(); } };
}
