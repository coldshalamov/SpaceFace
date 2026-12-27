// src/ui/orrery/deathDial.js — how a run ended, as an instrument (design/frontend/ORRERY.md §6, the
// Crucible results).
//
// The ship at the centre as its bone line drawing, nose up. Round it, what was left of it when the
// killing blow landed: three gauges (shield, armour, hull) engraved with their own names, their gap
// turned to face the blow. Round those, the compass (bow, starboard, astern, port). The blow comes in
// from its bearing as a slim red blade to the hull's edge across a faint red danger wedge. Under the
// dial, the killer is named, and the last hits run left to right as a strip of ticks, each as tall as
// the damage it did, the last one the blow itself.
//
// Red is threat, and only the blow, the wedge, the emptied gauges and the hits are threat. Everything
// else is bone light. The words are the screen's own (crucible.js decides them); this only lays them
// out. No layout (node tests) or no SVG: it stands down, and the screen's rows carry the same facts.

import { el } from '../kit/dom.js';
import { ensureStyle } from '../kit/style.js';
import { svg, polar, arcD, ticksD, circularText } from './svg.js';
import { injectOrrery } from './tokens.js';
import { hullPosterUrl } from '../hullPosters.js';
import { counted } from '../numberFormat.js';
import { cancelUiFrame } from '../uiFrameClock.js';


const STYLE_ID = 'orr-death-dial-style';

const CSS = `
.orr-deathdial { position:relative; min-width:0; min-height:0; pointer-events:none; }
.orr-deathdial__pool { position:absolute; border-radius:50%; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .8), rgb(4 6 9 / .62) 40%, rgb(4 6 9 / .3) 75%, rgb(4 6 9 / 0)); }
.orr-deathdial__hull { position:absolute; pointer-events:none; opacity:.94; }
.orr-deathdial__svg { position:absolute; left:0; top:0; width:100%; height:100%; overflow:visible; }
.orr-deathdial .orr-threat-fill { fill:var(--dp-danger, #ff5038); }
.orr-deathdial__caption { position:absolute; box-sizing:border-box; text-align:center; }
.orr-deathdial__k { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:12px; letter-spacing:.28em;
  text-transform:uppercase; color:rgb(255 120 96 / .92); margin:0 0 6px; }
.orr-deathdial__name { font-family:var(--dp-face-display, "Archivo"); font-variation-settings:"wght" 760, "wdth" 120; font-size:22px; line-height:1.1;
  color:rgb(246 241 230); margin:0; text-wrap:balance; text-shadow:0 1px 0 rgb(0 0 0 / .6), 0 0 16px rgb(0 0 0 / .8); }
.orr-deathdial__detail { font-size:13px; line-height:1.4; color:rgb(236 230 216 / .8); margin:6px 0 0; text-shadow:0 0 10px rgb(0 0 0 / .8); }
.orr-deathdial__warn { font-size:12.5px; line-height:1.35; color:rgb(236 230 216 / .7); margin:4px 0 0; }
.orr-deathdial__strip { display:block; margin:14px auto 0; overflow:visible; }
.orr-deathdial__strip text { font-family:var(--dp-face-label, "Archivo"); font-size:12px; font-weight:650; fill:rgb(255 150 128 / .92); }
.orr-deathdial__strip text.orr-deathdial__strip-word { font-size:12px; letter-spacing:.24em; fill:rgb(236 230 216 / .6); }
.orr-deathdial__strip text.orr-deathdial__strip-who { font-size:12px; letter-spacing:.08em; fill:rgb(236 230 216 / .66); }
.orr-deathdial__groups { font-size:12px; line-height:1.4; color:rgb(255 150 128 / .86); margin:6px 0 0; }
/* a short plate gives the dial the room: the legend's initials already sit under the ticks */
@media (max-height:820px) {
  .orr-deathdial__groups { display:none; }
  .orr-deathdial__name { font-size:19px; }
  .orr-deathdial__warn:not(.orr-deathdial__vitals) { display:none; }
}
.orr-deathdial__vitals[hidden] { display:none; }
.orr-deathdial .orr-deathdial__gauge text { font-weight:650; letter-spacing:.14em; fill:rgb(236 230 216 / .78); }
.orr-deathdial .orr-deathdial__gauge.is-empty text { fill:rgb(255 140 118 / .92); }
.orr-deathdial .orr-deathdial__card text { font-size:12px; font-weight:650; letter-spacing:.3em; fill:rgb(236 230 216 / .52); }
.orr-deathdial .orr-deathdial__engrave text { font-size:12px; font-weight:650; letter-spacing:.3em; fill:rgb(236 230 216 / .5); }
.orr-deathdial__rise { opacity:0; animation:orr-dd-rise .6s var(--dp-ease-out, ease-out) forwards; animation-delay:var(--orr-delay, 0ms); }
@keyframes orr-dd-rise { to { opacity:1; } }
.orr-deathdial__blade { animation:orr-dd-strike .7s cubic-bezier(.2, .9, .2, 1) .5s both; transform-box:view-box; }
@keyframes orr-dd-strike { from { opacity:0; transform:var(--orr-strike-from, none); } to { opacity:1; transform:none; } }
html.sf-reduce-motion .orr-deathdial__rise, html.sf-reduce-motion .orr-deathdial__blade { animation:none; opacity:1; transform:none; }
`;

/** Where each bearing word points, in dial degrees (0 = the bow, clockwise). */
export const BEARING_DEG = Object.freeze({ FRONT: 0, STARBOARD: 90, AFT: 180, PORT: 270 });

const INERT = Object.freeze({ active: () => false, relayout() {}, dispose() {} });

/**
 * @param {object} o
 * @param {HTMLElement} o.host an empty box the dial fills (the caption sits in its lower part)
 * @param {string} [o.hullId] the run's hull (its bone drawing stands at the centre)
 * @param {string} [o.direction] FRONT | AFT | PORT | STARBOARD | CONTACT (point blank) | unknown
 * @param {{word:string, value:number}[]} [o.vitals] what was left, 0..100, in shield/armour/hull order
 * @param {number[]} [o.hitAmounts] the last hits, oldest first (the last is the blow)
 * @param {string[]} [o.hitWeapons] the weapon behind each of those hits, same order
 * @param {{weapon:string, hits:number, amount:number}[]} [o.hitGroups] the same hits by weapon
 * @param {string} [o.hitSummary] e.g. "Last 5 hits · 74 damage"
 * @param {string} [o.engraving] set on the dial's rim opposite the blow (e.g. "Wave 6")
 * @param {{label:string, name:string, detail:string, warn?:string}} [o.caption] the killer, named
 */
/** A weapon's initials, for the hit strip and its legend: "Heavy Autocannon M" -> "HA". */
export function initials(name) {
  const words = String(name || '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && w.length > 1);
  if (!words.length || /^unidentified/i.test(name)) return '?';
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

export function createDeathDial({ host, hullId = null, direction = null, vitals = [], hitAmounts = [], hitWeapons = [], hitGroups = [], hitSummary = '', engraving = '', caption = null } = {}) {
  const doc = host && host.ownerDocument;
  if (!doc || typeof doc.createElementNS !== 'function' || typeof host.getBoundingClientRect !== 'function') return INERT;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, CSS);
  host.classList.add('orr-deathdial');

  const pool = doc.createElement('div');
  pool.className = 'orr-deathdial__pool';
  const hull = doc.createElement('img');
  hull.className = 'orr-deathdial__hull';
  hull.alt = '';
  hull.decoding = 'async';
  const url = hullPosterUrl(hullId, 'jig');
  if (url) hull.src = url; else hull.hidden = true;
  const under = svg('svg', { class: 'orr-svg orr-deathdial__svg' });
  const layer = svg('svg', { class: 'orr-svg orr-deathdial__svg' });
  for (const n of [pool, under, hull, layer]) n.setAttribute('aria-hidden', 'true');

  // the caption: the killer, the tell, the last hits as a strip, the weapons behind them
  const cap = doc.createElement('div');
  cap.className = 'orr-deathdial__caption orr-deathdial__rise';
  cap.style.setProperty('--orr-delay', '900ms');
  cap.setAttribute('aria-hidden', 'true');
  const hits = hitAmounts.filter((n) => Number.isFinite(n) && n > 0);
  if (caption) {
    const line = (cls, text) => { if (!text) return; const n = doc.createElement('p'); n.className = cls; n.textContent = text; cap.appendChild(n); };
    line('orr-deathdial__k', caption.label);
    line('orr-deathdial__name', caption.name);
    line('orr-deathdial__detail', caption.detail);
    line('orr-deathdial__warn', caption.warn);
  }
  // on a small dial the gauges' readings move here, one line
  let vitalsLine = null;
  if (vitals.length) {
    vitalsLine = doc.createElement('p');
    vitalsLine.className = 'orr-deathdial__warn orr-deathdial__vitals';
    vitalsLine.textContent = vitals.map((v) => `${v.word} ${Math.round(Math.max(0, Math.min(100, Number(v.value) || 0)))}%`).join(' · ');
    vitalsLine.hidden = true;
    cap.appendChild(vitalsLine);
  }
  if (hits.length) {
    // time runs left to right; each tick is as tall as its damage; the last is the blow
    const n = hits.length;
    const pitch = 34;
    const Wd = Math.max(200, 80 + pitch * (n - 1) + 80);
    const x0 = (Wd - pitch * (n - 1)) / 2;
    const base = 56;
    const strip = svg('svg', { class: 'orr-svg orr-deathdial__strip', width: Wd, height: 86, viewBox: `0 0 ${Wd} 86` });
    const max = Math.max(...hits);
    strip.appendChild(svg('path', { d: `M ${x0 - 22} ${base} L ${x0 + pitch * (n - 1) + 22} ${base}`, class: 'orr-core orr-faint', 'stroke-width': 1 }));
    hits.forEach((amount, i) => {
      const x = x0 + pitch * i;
      const h = 6 + (30 * amount) / max;
      const last = i === n - 1;
      strip.appendChild(svg('path', { d: `M ${x} ${base} L ${x} ${base - h}`, class: 'orr-core orr-threat', 'stroke-width': last ? 4 : 2.4, opacity: last ? '1' : '.62' }));
      const t = svg('text', { x, y: base - h - 6, 'text-anchor': 'middle' });
      t.textContent = String(Math.round(amount));
      strip.appendChild(t);
      if (hitWeapons[i]) {
        const w = svg('text', { x, y: base + 12, 'text-anchor': 'middle', class: 'orr-deathdial__strip-who' });
        w.textContent = initials(hitWeapons[i]);
        strip.appendChild(w);
      }
    });
    if (hitSummary) {
      const w = svg('text', { x: Wd / 2, y: 84, 'text-anchor': 'middle', class: 'orr-deathdial__strip-word' });
      w.textContent = hitSummary.toUpperCase();
      strip.appendChild(w);
    }
    cap.appendChild(strip);
  }
  const groups = hitGroups.slice(0, 3);
  if (groups.length) {
    const list = doc.createElement('p');
    list.className = 'orr-deathdial__groups';
    list.textContent = groups.map((grp) => `${initials(grp.weapon)}  ${grp.weapon} \u2014 ${counted(grp.hits, 'hit', 'hits')}, ${grp.amount}`).join('   \u00b7   ');
    cap.appendChild(list);
  }
  host.append(pool, under, hull, layer, cap);

  const dirKey = String(direction || '').toUpperCase();
  const blowDeg = Object.prototype.hasOwnProperty.call(BEARING_DEG, dirKey) ? BEARING_DEG[dirKey] : null;
  const pointBlank = dirKey === 'CONTACT';
  let frame = 0;
  let drawn = false;
  // The ResizeObserver below delivers the host's size and the caption's measured height after
  // each layout, so a settled redraw performs zero layout reads (the old `host.clientWidth` +
  // write-then-read `cap.offsetHeight` pair forced one per draw). The direct reads only remain
  // for hosts with no observer (partial DOMs, tests) — and only when the applied width changed.
  let hostW = 0;
  let hostH = 0;
  let hostMeasured = false;
  let capH = 180;
  let capWApplied = -1;

  function draw() {
    frame = 0;
    if (ro) {
      // The observer always fires once on observe(); wait for its entry rather than reading.
      if (!hostMeasured) return;
    } else {
      hostW = host.clientWidth || 0;
      hostH = host.clientHeight || 0;
    }
    const W = hostW;
    const H = hostH;
    if (W < 260 || H < 300) return;
    // the caption always sits under the dial; the dial takes what is left, with room round it for
    // the compass words and the blade's tail
    const capW = Math.min(520, W);
    if (capW !== capWApplied) {
      cap.style.width = `${capW}px`;
      capWApplied = capW;
      if (!ro) capH = cap.offsetHeight || 180;
    }
    const room = H - capH - 24;
    const Rc = Math.max(90, Math.min(290, W / 2 - 58, room / 2 - 58));
    const cx = W / 2;
    const cy = 58 + Rc + Math.max(0, (room - 2 * (Rc + 58)) / 2);
    Object.assign(cap.style, { left: `${Math.round((W - capW) / 2)}px`, top: `${Math.round(cy + Rc + 72)}px` });
    if (vitalsLine) vitalsLine.hidden = Rc >= 150;
    const reach = Rc + 560;
    Object.assign(pool.style, { left: `${cx - reach}px`, top: `${cy - reach}px`, width: `${reach * 2}px`, height: `${reach * 2}px` });
    // the drawing: its frame is square with the ship ~0.85 of it; the ship spans ~1.05 Rc
    const size = Rc * 1.25;
    Object.assign(hull.style, { left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px` });

    for (const l of [under, layer]) { l.setAttribute('viewBox', `0 0 ${W} ${H}`); l.textContent = ''; }
    const rise = (node, delay) => {
      if (drawn) return node;
      node.classList.add('orr-deathdial__rise');
      node.style.setProperty('--orr-delay', `${delay}ms`);
      return node;
    };
    // words set on a ring, centred on a bearing, reading left to right on whichever half they sit
    // (circularText centres its words a quarter-turn on from where its path starts)
    const ringWord = (r, deg, text, className) => {
      const upright = deg > 90 && deg < 270;
      return circularText(cx, cy, r, text, { startDeg: upright ? deg + 90 : deg - 90, size: 12, anchor: 'middle', upright, className });
    };

    // the danger wedge first, under everything: 20 degrees from the centre to the rim
    if (blowDeg != null) {
      const [ax, ay] = polar(cx, cy, Rc, blowDeg - 10);
      const [bx, by] = polar(cx, cy, Rc, blowDeg + 10);
      const wedge = `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)} A ${Rc} ${Rc} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)} Z`;
      under.appendChild(rise(svg('path', { d: wedge, class: 'orr-threat-fill', opacity: '.1' }), 440));
      under.appendChild(rise(svg('path', { d: `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)} M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`, class: 'orr-core orr-threat', 'stroke-width': 1, opacity: '.55' }), 440));
    }

    // the compass
    const compass = svg('g');
    compass.append(
      svg('path', { d: arcD(cx, cy, Rc, 0, 360), class: 'orr-core orr-rest', 'stroke-width': 1 }),
      svg('path', { d: ticksD(cx, cy, Rc, 72, { len: 4, major: 9, majorLen: 11 }), class: 'orr-core orr-faint', 'stroke-width': 1 }),
    );
    layer.appendChild(rise(compass, 0));
    // the blow's own bearing is named in the caption, not on the ring its blade crosses
    const cards = [['Bow', 0], ['Starboard', 90], ['Astern', 180], ['Port', 270]].filter(([, deg]) => blowDeg !== deg);
    for (const [word, deg] of cards) {
      layer.appendChild(rise(ringWord(Rc + 16, deg, word.toUpperCase(), 'orr-deathdial__card'), 80));
    }
    // the engraving goes in the roomiest gap between two compass words, away from the blade, centred
    // so it clears both; on a dial too small for it to clear either word it is left off (the run's
    // wave is in the death line beside the dial). ~13px a letter at 12px with .3em tracking
    if (engraving) {
      const halfDeg = (text, r) => ((String(text).length * 13) / 2 / r) * (180 / Math.PI);
      const own = halfDeg(engraving, Rc + 18);
      let best = null;
      cards.forEach(([word, deg], i) => {
        const [nextWord, nextDeg0] = cards[(i + 1) % cards.length];
        const nextDeg = nextDeg0 <= deg ? nextDeg0 + 360 : nextDeg0;
        if (blowDeg != null && ((blowDeg - deg + 360) % 360) < nextDeg - deg) return;
        const from = deg + halfDeg(word, Rc + 16);
        const to = nextDeg - halfDeg(nextWord, Rc + 16);
        const room = (to - from) / 2 - own;
        const at = ((from + to) / 2) % 360;
        if (room >= 8 && (!best || room > best.room)) best = { at, room };
      });
      if (best) layer.appendChild(rise(ringWord(Rc + 18, best.at, engraving.toUpperCase(), 'orr-deathdial__engrave'), 120));
    }

    // what was left: three gauges, their gap turned to the blow, each engraved with its own name
    const gapAt = blowDeg == null ? 180 : blowDeg;
    const a0 = gapAt + 30; const a1 = gapAt + 330;
    const radii = [0.84, 0.72, 0.6].map((f) => f * Rc);
    vitals.slice(0, 3).forEach((vital, i) => {
      const r = radii[i];
      const pct = Math.max(0, Math.min(100, Number(vital.value) || 0));
      const g = svg('g', { class: `orr-deathdial__gauge${pct === 0 ? ' is-empty' : ''}` });
      // the label runs along the gauge's first stretch; the track and the reading start after it
      // the name and reading run along the outside of the gauge's first stretch, between it and the
      // next gauge out; the track runs the whole way under them
      const fs = 12;
      const rl = r + (Rc < 170 ? 9 : 12);
      const labelSpan = Math.min(140, (((String(vital.word).length + 5) * fs * 0.8) / rl) * (180 / Math.PI));
      const t0 = a0;
      const split = t0 + ((a1 - t0) * pct) / 100;
      g.appendChild(svg('path', { d: arcD(cx, cy, r, t0, a1), class: 'orr-core orr-rest', 'stroke-width': 3, opacity: '.28' }));
      if (pct > 0) g.appendChild(svg('path', { d: arcD(cx, cy, r, t0, split), class: 'orr-core orr-hi', 'stroke-width': 3, opacity: '.95' }));
      if (pct < 100) g.appendChild(svg('path', { d: arcD(cx, cy, r, split, a1), class: 'orr-core orr-threat', 'stroke-width': 1, 'stroke-dasharray': '2 3', opacity: '.7' }));
      // the emptied mark: a red cap where the gauge's reading stops
      const [c0x, c0y] = polar(cx, cy, r - 5, split);
      const [c1x, c1y] = polar(cx, cy, r + 5, split);
      g.appendChild(svg('path', { d: `M ${c0x.toFixed(1)} ${c0y.toFixed(1)} L ${c1x.toFixed(1)} ${c1y.toFixed(1)}`, class: 'orr-core orr-threat', 'stroke-width': 3 }));
      // the name and the reading, engraved along the gauge (upright on the lower half)
      const mid = a0 + 4 + labelSpan / 2;
      const norm = ((mid % 360) + 360) % 360;
      const upright = norm > 90 && norm < 270;
      const words = `${String(vital.word).toUpperCase()} ${Math.round(pct)}%`;
      // glyphs stand outward from a clockwise path and inward from an upright one: seat the path so
      // the letters always sit between this gauge and the next, never across the lit span; a small
      // dial has no room between its gauges, so its readings go in the caption instead
      if (Rc >= 150) {
        const rp = upright ? r + 6 + fs * 0.72 : r + 6;
        g.appendChild(circularText(cx, cy, rp, words, { startDeg: upright ? mid + 90 : mid - 90, size: fs, anchor: 'middle', upright }));
      }
      layer.appendChild(rise(g, 200 + i * 80));
    });

    // the blow: a slim red blade from its bearing to the hull's edge, a bright tip where it went in
    const hullHalf = (blowDeg === 90 || blowDeg === 270 ? 0.3 : 0.5) * size;
    if (blowDeg != null) {
      const tipR = hullHalf * 0.88;
      const tailR = Rc + 52;
      const [tx, ty] = polar(cx, cy, tipR, blowDeg);
      const half = (Math.atan(3 / tailR) * 180) / Math.PI;
      const [b0x, b0y] = polar(cx, cy, tailR, blowDeg - half);
      const [b1x, b1y] = polar(cx, cy, tailR, blowDeg + half);
      const blade = svg('g', { class: 'orr-deathdial__blade' });
      const [ox, oy] = polar(cx, cy, 60, blowDeg);
      blade.style.setProperty('--orr-strike-from', `translate(${(ox - cx).toFixed(1)}px, ${(oy - cy).toFixed(1)}px)`);
      blade.append(
        svg('path', { d: `M ${b0x.toFixed(1)} ${b0y.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)} L ${b1x.toFixed(1)} ${b1y.toFixed(1)}`, class: 'orr-bloom orr-threat', 'stroke-width': 8, opacity: '.18' }),
        svg('path', { d: `M ${b0x.toFixed(1)} ${b0y.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)} L ${b1x.toFixed(1)} ${b1y.toFixed(1)} Z`, class: 'orr-threat-fill', opacity: '.95' }),
        svg('circle', { cx: tx.toFixed(1), cy: ty.toFixed(1), r: 6, class: 'orr-threat-fill', opacity: '.25' }),
        svg('circle', { cx: tx.toFixed(1), cy: ty.toFixed(1), r: 2.6, fill: 'rgb(255 214 200)' }),
      );
      layer.appendChild(blade);
    } else if (pointBlank) {
      layer.appendChild(rise(svg('path', { d: arcD(cx, cy, hullHalf * 0.95, 0, 360), class: 'orr-core orr-threat', 'stroke-width': 2, 'stroke-dasharray': '3 4' }), 460));
    }
    drawn = true;
  }

  const schedule = () => {
    if (frame) return;
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf !== 'function') { draw(); return; }
    frame = raf(draw);
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
    // Cache the measured boxes the browser just laid out. The caption's own width write makes
    // its height arrive one entry later; the following draw then converges (all rise delays).
    for (const entry of entries || []) {
      const box = entry.borderBoxSize?.[0] || entry.contentRect;
      const w = box?.inlineSize ?? box?.width ?? 0;
      const h = box?.blockSize ?? box?.height ?? 0;
      if (entry.target === host) {
        if (w !== hostW || h !== hostH) { hostW = w; hostH = h; }
        hostMeasured = true;
      } else if (entry.target === cap && h > 0) {
        capH = h;
      }
    }
    schedule();
  }) : null;
  if (ro) { ro.observe(host); ro.observe(cap); }
  if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') doc.fonts.ready.then(schedule);
  schedule();

  return {
    active: () => true,
    relayout: schedule,
    dispose() {
      if (ro) ro.disconnect();
      if (frame) cancelUiFrame(frame);
      for (const n of [pool, under, hull, layer, cap]) if (n.parentNode) n.parentNode.removeChild(n);
    },
  };
}

// The same fatal blow readout belongs on the lift in landscape and with
// the cause of death in the scrollable column on a phone. Move its one
// hull image across the breakpoint, leaving the retry controls in place.
export function placeRunOverImpact(doc, card, root, facts) {
  const media = doc?.defaultView?.matchMedia?.('(max-width:760px)');
  const place = () => (media?.matches ? facts : root).appendChild(card);
  place();
  if (!media?.addEventListener) return null;
  media.addEventListener('change', place);
  return { disconnect() { media.removeEventListener('change', place); } };
}

// The damage trail is chronological. The tall strokes and the final red
// stroke reveal a big finishing shot or a volley even without the numbers.
function hitStrip(spec) {
  const hits = spec.hitAmounts.slice(-12);
  const peak = Math.max(...hits);
  const strip = el('div', 'sf-runover__hits');
  const chart = el('div', 'sf-runover__hit-chart');
  chart.setAttribute('aria-hidden', 'true');
  for (const amount of hits) {
    const stroke = el('i', 'sf-runover__hit');
    stroke.style.height = Math.max(12, Math.round(amount / peak * 100)) + '%';
    chart.appendChild(stroke);
  }
  const total = Math.round(hits.reduce((sum, amount) => sum + amount, 0));
  const read = el('div', 'sf-runover__hit-read');
  read.appendChild(el('span', '', counted(hits.length, 'hit', 'hits')));
  read.appendChild(el('strong', '', total + ' damage'));
  strip.appendChild(chart);
  strip.appendChild(read);
  return strip;
}

const RUNOVER_BEARING_INFO = Object.freeze({
  FRONT: { label: 'Hit head-on', deg: 0 },
  STARBOARD: { label: 'Hit from starboard', deg: 90 },
  AFT: { label: 'Hit from behind', deg: 180 },
  PORT: { label: 'Hit from port', deg: 270 },
  CONTACT: { label: 'Point-blank impact', deg: null, contact: true },
});

/**
 * Ring-free fatal blow readout for Swarm Run Over: the ship picture with ONE directional threat
 * arc on the side the blow came from (never concentric circles) and the last hits or surviving vitals. The card is the still of the blow; the plate's Killed-by row is the telling.
 */
export function buildRunOverImpactCard(doc, spec, stage) {
  if (!doc || typeof doc.createElement !== 'function' || !spec) return null;
  const vitals = Array.isArray(spec.vitals) ? spec.vitals : [];
  const dirKey = String(spec.direction || '').toUpperCase();
  const bearingInfo = RUNOVER_BEARING_INFO[dirKey] || null;
  if (!stage && !vitals.length) return null;

  const card = el('aside', 'sf-runover__impact');
  card.setAttribute('role', 'img');
  const history = spec.hitAmounts?.length && !vitals.some(v => v.value > 0);
  const detail = history ? spec.hitSummary : vitals.map(v => v.word + ' ' + Math.round(v.value) + '%').join(', ');
  card.setAttribute('aria-label', ['Fatal blow', bearingInfo?.label, detail].filter(Boolean).join('. '));

  // Header: Fatal blow + plain bearing callout (no bearing, no callout: the round is the plate's figure)
  const head = el('div', 'sf-runover__impact-head');
  head.appendChild(el('span', 'sf-runover__impact-kicker', 'Fatal blow'));
  if (bearingInfo) head.appendChild(el('span', 'sf-runover__impact-dir', bearingInfo.label));
  card.appendChild(head);

  // Ship stage with ONE directional threat arc (no concentric rings around the ship)
  if (stage) {
    if (typeof doc.createElementNS === 'function' && bearingInfo) {
      const NS = 'http://www.w3.org/2000/svg';
      const sNode = (tag, attrs) => {
        const n = doc.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
        return n;
      };
      const svgEl = sNode('svg', { class: 'sf-runover__arc-svg', viewBox: '0 0 240 190' });
      const cx = 120; const cy = 95; const R = 74;
      const pt = (r, deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      };
      if (bearingInfo.deg != null) {
        const d0 = bearingInfo.deg - 34;
        const d1 = bearingInfo.deg + 34;
        const [ax, ay] = pt(R, d0);
        const [bx, by] = pt(R, d1);
        const [ix, iy] = pt(40, d1);
        const [jx, jy] = pt(40, d0);
        // Subtle directional wash between arc and hull edge
        svgEl.appendChild(sNode('path', {
          d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} A ${R} ${R} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)} L ${ix.toFixed(1)} ${iy.toFixed(1)} A 40 40 0 0 0 ${jx.toFixed(1)} ${jy.toFixed(1)} Z`,
          fill: 'rgb(255 80 56 / .12)',
        }));
        // Single crisp threat arc on the side the fatal blow came from
        svgEl.appendChild(sNode('path', {
          d: `M ${ax.toFixed(1)} ${ay.toFixed(1)} A ${R} ${R} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}`,
          fill: 'none', stroke: '#ff5038', 'stroke-width': 3.5, 'stroke-linecap': 'round',
        }));
        // Incoming vector shaft + arrowhead pointing at the hull
        const [s0x, s0y] = pt(R + 12, bearingInfo.deg);
        const [tipX, tipY] = pt(50, bearingInfo.deg);
        const [w0x, w0y] = pt(60, bearingInfo.deg - 9);
        const [w1x, w1y] = pt(60, bearingInfo.deg + 9);
        svgEl.appendChild(sNode('path', {
          d: `M ${s0x.toFixed(1)} ${s0y.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)}`,
          fill: 'none', stroke: '#ff5038', 'stroke-width': 2.5, 'stroke-linecap': 'round',
        }));
        svgEl.appendChild(sNode('path', {
          d: `M ${w0x.toFixed(1)} ${w0y.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${w1x.toFixed(1)} ${w1y.toFixed(1)}`,
          fill: 'none', stroke: '#ff7a5c', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }));
      } else if (bearingInfo.contact) {
        // Four short inward collision chevrons — zero circles or rings.
        for (const deg of [45, 135, 225, 315]) {
          const [p0x, p0y] = pt(46, deg);
          const [p1x, p1y] = pt(30, deg);
          svgEl.appendChild(sNode('path', {
            d: `M ${p0x.toFixed(1)} ${p0y.toFixed(1)} L ${p1x.toFixed(1)} ${p1y.toFixed(1)}`,
            fill: 'none', stroke: '#ff5038', 'stroke-width': 3, 'stroke-linecap': 'round',
          }));
        }
      }
      stage.appendChild(svgEl);
    }
    card.appendChild(stage);
  }

  // Three empty gauges say little. In a total loss show what struck the ship.
  if (history) card.appendChild(hitStrip(spec));
  else if (vitals.length) {
    const vRow = el('div', 'sf-runover__vitals');
    for (const v of vitals.slice(0, 3)) {
      const pct = Math.round(Math.max(0, Math.min(100, Number(v.value) || 0)));
      const cell = el('div', `sf-runover__vital${pct === 0 ? ' is-empty' : ''}`);
      const top = el('div', 'sf-runover__vital-top');
      top.appendChild(el('span', 'sf-runover__vital-word', v.word));
      top.appendChild(el('span', 'sf-runover__vital-pct', `${pct}%`));
      const track = el('div', 'sf-runover__vital-track');
      const fill = el('div', 'sf-runover__vital-fill');
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      cell.appendChild(top);
      cell.appendChild(track);
      vRow.appendChild(cell);
    }
    card.appendChild(vRow);
  }

  return card;
}
