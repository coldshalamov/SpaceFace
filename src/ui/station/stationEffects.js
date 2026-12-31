// Orbital presentation has no independent render loop and never writes GameState.
// Pointer work is coalesced to one requested frame. Observers exist only while shown.
// Web Animations are bounded, interruptible, and cancelled on hide/dispose.
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';

const SVG = 'http://www.w3.org/2000/svg';
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
// The lists whose chosen row is the Hand's card: the job board, the yard's processes and the bar's tables.
// A selection rebuilds the rows, so the card cannot slide in place: a ghost of its frame travels from the
// row that had the Hand to the row that takes it. Factions is not among them: its Hand is the crest ring
// in the reading pane, which swings on its own, and its list only follows.
const HAND_LISTS = ['.sx-ct__rows .sx-ct-row', '.sx-ind-process__items .sx-ind-row', '.sx-bar__rows .sx-bar-row'];
const HAND_LIST = HAND_LISTS.map(sel => sel.slice(0, sel.indexOf(' '))).join(', ');
const CHOSEN = '.is-active, .is-selected, [aria-selected="true"], [aria-current="true"]';
const FLIGHT = 260; // the Hand's own beat: the frame travels, seats, and is gone
const HAND_WINDOW = 500; // ms a press's change may take to land; a held key re-arms on its repeats

export function stationMotionAllowed(state = {}, mediaReduce = false) {
  const settings = state.settings || {};
  return !mediaReduce && !settings.video?.motionReduce && !settings.accessibility?.flashReduce
    && !globalThis.document?.documentElement?.classList.contains('sf-reduce-motion')
    && !globalThis.document?.documentElement?.classList.contains('sf-reduce-flash');
}

export function createStationEffects({ root, app, body, dock, credits, getState }) {
  const stop = new AbortController();
  const animations = new Set();
  const perElement = new WeakMap();
  const chartData = new WeakMap();
  let visible = true, disposed = false, frame = 0, pointer = null, light = null;
  let creditValue = null, flight = null, armedAt = 0;
  let shutter = null;
  const hands = new Map();
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(enhance) : { observe() {}, disconnect() {} };
  const rail = dock.querySelector('[role=tablist]');
  const indicator = document.createElement('span');
  indicator.className = 'so-dock-indicator'; indicator.setAttribute('aria-hidden', 'true');
  dock.append(indicator);
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(updateIndicator) : { observe() {}, disconnect() {} };
  const on = (node, event, fn, options = {}) => node.addEventListener(event, fn, { ...options, signal: stop.signal });
  const allowed = () => visible && !disposed && !document.hidden && stationMotionAllowed(getState(), false);

  function syncPolicy() {
    const enabled = allowed();
    root.dataset.soMotion = enabled ? 'on' : 'off';
    root.dataset.soActive = visible && !document.hidden ? 'true' : 'false';
    if (!enabled) cancelWork();
    return enabled;
  }
  function cancelWork() {
    shutter?.remove();
    shutter = null;
    if (frame) cancelUiFrame(frame); frame = 0; pointer = null;
    for (const animation of animations) animation.cancel();
    animations.clear();
    if (light) light.removeAttribute('data-so-lit'); light = null;
    flight = null;
  }
  function animate(element, frames, options) {
    if (!element || !allowed() || !element.animate) return;
    perElement.get(element)?.cancel();
    const animation = element.animate(frames, { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)', ...options });
    perElement.set(element, animation); animations.add(animation);
    const cleanup = () => { animations.delete(animation); if (perElement.get(element) === animation) perElement.delete(element); };
    animation.addEventListener('finish', cleanup, { once: true });
    animation.addEventListener('cancel', cleanup, { once: true });
    return animation;
  }
  // The door separates at the hazard stripe. Only the print moves. The new
  // room is already mounted, so the yard can measure its ship on frame one.
  function openShutter(back) {
    if (shutter) { shutter.remove(); shutter = null; return; }
    if (!allowed() || root.ownerDocument?.defaultView?.matchMedia?.('(forced-colors: active)').matches) return;
    const panels = document.createElement('div');
    if (!panels.animate) return;
    panels.className = 'sx-shutter';
    panels.setAttribute('aria-hidden', 'true');
    if (back) panels.setAttribute('data-back', '');
    shutter = panels;
    const clear = () => {
      panels.remove();
      if (shutter === panels) shutter = null;
    };
    panels.addEventListener('animationend', clear);
    panels.addEventListener('animationcancel', clear);
    root.appendChild(panels);
  }
  function updateIndicator() {
    if (!visible || disposed) return;
    const active = dock.querySelector('[role=tab][aria-selected=true]');
    if (!active) return;
    // The underlay is placed in its own containing block, which is not always the dock: on a phone
    // the dock is display:contents and measures as an empty box at the viewport origin, so a
    // dock-relative offset sent the underlay a screen-height below the foot bar, where it stretched
    // the page past the end of the Market list and the bar rode up to the top (bench
    // station-market 844x390). Measure the box the underlay really sits in.
    const host = indicator.offsetParent || dock;
    const a = active.getBoundingClientRect(), b = host.getBoundingClientRect();
    const x = a.left - b.left - (host.clientLeft || 0) + (host.scrollLeft || 0);
    const y = a.top - b.top - (host.clientTop || 0) + (host.scrollTop || 0);
    // Fixed-size targets; only a decorative underlay translates. Read all geometry before writes.
    indicator.style.width = `${a.width}px`;
    indicator.style.height = `${a.height}px`;
    indicator.style.transform = `translate(${x}px,${y}px)`;
  }
  // Each screen names its own id attribute (data-mid, data-contact, data-blueprint…); a row without one is read by its text.
  function rowKey(row) {
    const data = row.dataset, key = Object.keys(data).sort().map(name => `${name}=${data[name]}`).join('&');
    return key || row.textContent;
  }
  // On these tabs the chosen row's card is the Hand: an amber frame on a tinted plate. A seat is kept from
  // the list's own box, so a scrolled or rebuilt list still hands off from the right place.
  function seats() {
    const now = new Map();
    for (const sel of HAND_LISTS) {
      const row = body.querySelector(`${sel}:is(${CHOSEN})`), r = row && row.getBoundingClientRect();
      if (!r || !(r.height > 0)) continue;
      const list = row.closest(sel.slice(0, sel.indexOf(' '))), box = list.getBoundingClientRect();
      now.set(sel, { row, list, key: rowKey(row), x: r.left - box.left + list.scrollLeft, y: r.top - box.top + list.scrollTop, w: r.width, h: r.height });
    }
    return now;
  }
  // A seat is measured only where a choice can move the Hand and only while the frame can be shown. A
  // press inside one of these lists arms the next change; nothing else reads layout, not a press elsewhere,
  // not a change with no press behind it, and nothing at all with motion off.
  function keepHands(e) {
    hands.clear();
    if (!allowed() || !e.target.closest?.(HAND_LIST)) return;
    for (const [sel, seat] of seats()) hands.set(sel, seat);
    armedAt = performance.now();
  }
  function trackHands() {
    if (!hands.size) return;
    if (!allowed() || performance.now() - armedAt > HAND_WINDOW) { hands.clear(); return; }
    let moved = false;
    for (const [sel, seat] of seats()) {
      const was = hands.get(sel);
      // the rows are rebuilt (the old list is gone) or redone in place; a different list still on the page
      // is another tab's, and nothing travels from it
      if (!was || (was.list.isConnected && was.list !== seat.list)) continue;
      if (was.key !== seat.key && (Math.abs(was.y - seat.y) > 2 || Math.abs(was.x - seat.x) > 2)) {
        glideHand(sel, seat.list, was, seat, seat.row); moved = true;
      }
    }
    // one change per press: the seats stay armed until the Hand moves or the window closes
    if (moved) hands.clear();
  }
  // `sel` names the list across rebuilds: the list a second choice rebuilds is a new element.
  function glideHand(sel, list, from, to, row) {
    const box = list.getBoundingClientRect();
    const seat = s => ({ x: s.x + box.left - list.scrollLeft, y: s.y + box.top - list.scrollTop, w: s.w, h: s.h });
    const end = seat(to);
    // A second choice while the last frame is still travelling continues from where that one is.
    let start = seat(from);
    if (flight && flight.sel === sel) {
      const t = Math.min(1, (performance.now() - flight.at) / FLIGHT), mix = k => flight.from[k] + (flight.to[k] - flight.from[k]) * t;
      start = { x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') };
      flight.animation.cancel();
    }
    const cs = getComputedStyle(row);
    const ink = cs.getPropertyValue('--dp-hand').trim() || '#f2b950';
    // The ghost sits with the rows, so it scrolls and clips with the list and paints over them. Rows are
    // li > button and the sheets rule the last row through `li:last-child`: it goes inside that last li,
    // where it is no row's sibling, and never makes the last row stop being the last.
    const ghost = document.createElement('span');
    ghost.className = 'so-rail-ghost'; ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = `width:${start.w}px;height:${start.h}px;border:1px solid ${ink};border-radius:${cs.borderTopLeftRadius}`;
    const last = list.lastElementChild;
    (last?.tagName === 'LI' && getComputedStyle(last).overflow === 'visible' ? last : list).append(ghost);
    const host = ghost.offsetParent || list, hb = host.getBoundingClientRect();
    const ox = hb.left + host.clientLeft - host.scrollLeft, oy = hb.top + host.clientTop - host.scrollTop;
    const pose = p => `translate(${p.x - ox}px, ${p.y - oy}px)`;
    const size = p => ({ width: `${p.w}px`, height: `${p.h}px` });
    // it settles on the new card, and the card's outline breathes out 3px as the frame lets go
    const breath = { ...end, x: end.x - 3, y: end.y - 3, w: end.w + 6, h: end.h + 6 };
    const animation = animate(ghost, [
      { transform: pose(start), ...size(start), opacity: 1 },
      { transform: pose(end), ...size(end), opacity: 1, offset: .72, easing: 'ease-out' },
      { transform: pose(breath), ...size(breath), opacity: 0 },
    ], { duration: FLIGHT });
    if (!animation) { ghost.remove(); return; }
    flight = { el: ghost, sel, animation, from: start, to: end, at: performance.now() };
    const drop = () => { ghost.remove(); if (flight && flight.el === ghost) flight = null; };
    animation.addEventListener('finish', drop, { once: true });
    animation.addEventListener('cancel', drop, { once: true });
  }
  function enhance() {
    if (!visible || disposed) return;
    for (const chart of body.querySelectorAll('svg[data-history-mids]:not([data-so-chart])')) {
      const mids = (chart.dataset.historyMids || '').split(',').map(Number);
      const path = chart.querySelector('[data-history-line]')?.getAttribute('d') || '';
      const coords = [...path.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map(m => ({ x: +m[1], y: +m[2] }));
      if (!coords.length || coords.length !== mids.length || mids.some(v => !Number.isFinite(v))) continue;
      chart.dataset.soChart = 'true';
      chart.setAttribute('preserveAspectRatio', 'none');
      chart.setAttribute('tabindex', '0');
      const originalLabel = chart.getAttribute('aria-label') || 'Price history';
      chart.setAttribute('aria-label', `${originalLabel} Use Left and Right to inspect recorded samples.`);
      const probe = document.createElementNS(SVG, 'g');
      probe.setAttribute('class', 'so-chart-probe'); probe.setAttribute('aria-hidden', 'true');
      probe.innerHTML = '<line/><circle r="3.5"/><rect rx="3" width="76" height="20"/><text/>';
      chart.append(probe);
      const data = { coords, mids, index: coords.length - 1, probe, originalLabel };
      chartData.set(chart, data);
    }
    // A diagram accompanies real empty-state copy; it contains no invented cargo or preview hull.
    // The only diagram is an empty cargo hold, so it belongs to hold and cargo states alone: on the
    // job board and the unselected brief it was a generic wireframe crate standing in for "nothing".
    for (const state of body.querySelectorAll('.sf-state--empty:not([data-so-empty])')) {
      state.dataset.soEmpty = 'true';
      const code = (state.querySelector('[data-sf-code]') || {}).dataset?.sfCode || '';
      const aboutCargo = /HOLD|CARGO/.test(code); // HOLD_EMPTY on the market's Sell side
      if (aboutCargo && !state.querySelector('img,canvas')) state.classList.add('so-empty-illustrated');
    }
    trackHands();
  }
  function probeAt(chart, index, keyboard = false) {
    const data = chartData.get(chart); if (!data) return;
    index = Math.max(0, Math.min(data.coords.length - 1, index)); data.index = index;
    const { x, y } = data.coords[index];
    const box = chart.viewBox.baseVal, width = box.width, height = box.height;
    const [line, circle, rect, text] = data.probe.children;
    const tx = Math.min(width - 80, Math.max(4, x - 38));
    const ty = y < 35 ? Math.min(height - 24, y + 10) : y - 28;
    for (const [k, v] of Object.entries({ x1: x, x2: x, y1: 4, y2: height - 4 })) line.setAttribute(k, v);
    circle.setAttribute('cx', x); circle.setAttribute('cy', y);
    rect.setAttribute('x', tx); rect.setAttribute('y', ty);
    text.setAttribute('x', tx + 38); text.setAttribute('y', ty + 14);
    text.textContent = `${fmt.format(data.mids[index])} cr`;
    chart.classList.add('is-probed');
    if (keyboard) chart.setAttribute('aria-label', `${data.originalLabel} Sample ${index + 1} of ${data.coords.length}: ${fmt.format(data.mids[index])} credits.`);
  }
  function pointerFlush() {
    frame = 0;
    if (!pointer || !visible || disposed) return;
    const { target, x, y } = pointer; pointer = null;
    const chart = target.closest?.('svg[data-so-chart]');
    if (chart) {
      const data = chartData.get(chart), rect = chart.getBoundingClientRect();
      // SVG preserveAspectRatio meet can letterbox; use its screen matrix, not a stretched ratio.
      const matrix = chart.getScreenCTM();
      if (data && matrix && rect.width) {
        const px = new DOMPoint(x, y).matrixTransform(matrix.inverse()).x;
        let best = 0; for (let i = 1; i < data.coords.length; i++) if (Math.abs(data.coords[i].x - px) < Math.abs(data.coords[best].x - px)) best = i;
        probeAt(chart, best);
      }
    }
    if (!allowed()) return;
    const host = target.closest?.('[data-so-light]');
    if (light && light !== host) light.removeAttribute('data-so-lit');
    light = host;
    if (!host) return;
    const r = host.getBoundingClientRect();
    host.style.setProperty('--so-pointer-x', `${Math.round(x - r.left)}px`);
    host.style.setProperty('--so-pointer-y', `${Math.round(y - r.top)}px`);
    host.setAttribute('data-so-lit', 'true');
  }
  on(root, 'pointermove', e => {
    if (!visible || e.pointerType === 'touch') return;
    pointer = { target: e.target, x: e.clientX, y: e.clientY };
    if (!frame) frame = requestUiFrame(pointerFlush);
  }, { passive: true });
  on(root, 'pointerleave', () => { if (light) light.removeAttribute('data-so-lit'); light = null; });
  on(body, 'pointerout', e => {
    const chart = e.target.closest?.('svg[data-so-chart]');
    if (chart && !chart.contains(e.relatedTarget) && document.activeElement !== chart) chart.classList.remove('is-probed');
  });
  on(body, 'focusin', e => { if (chartData.has(e.target)) probeAt(e.target, chartData.get(e.target).index); });
  on(body, 'focusout', e => { if (chartData.has(e.target)) e.target.classList.remove('is-probed'); });
  on(body, 'pointerdown', keepHands, { capture: true, passive: true });
  on(body, 'keydown', keepHands, { capture: true });
  on(body, 'keydown', e => {
    const data = chartData.get(e.target); if (!data) return;
    const moves = { ArrowLeft: data.index - 1, ArrowRight: data.index + 1, Home: 0, End: data.coords.length - 1 };
    if (!(e.key in moves)) return;
    e.preventDefault(); e.stopPropagation(); probeAt(e.target, moves[e.key], true);
  });
  on(document, 'visibilitychange', syncPolicy);
  on(dock, 'scroll', updateIndicator, { passive: true });
  observer.observe(body, { childList: true, subtree: true });
  resize.observe(dock); if (rail) resize.observe(rail);
  syncPolicy(); enhance();
  return {
    allowed, syncPolicy,
    navigate(back) {
      hands.clear(); syncPolicy(); enhance(); updateIndicator();
      openShutter(back);
      const title = root.querySelector(back ? '.sx-cc__name' : '.sx-dh__door');
      animate(title, [
        { translate: back ? '10px 0' : '-14px 0', scale: '.88 1.13' },
        { translate: '0 0', scale: '1.018 .96', offset: .62 },
        { translate: '0 0', scale: '1' },
      ], { duration: 265, delay: 40, fill: 'backwards' });
      const beam = body.querySelector('.sx-mkt-line');
      if (beam && allowed() && typeof beam.getTotalLength === 'function') { const n = beam.getTotalLength(); animate(beam, [{ strokeDasharray: `${n}`, strokeDashoffset: n }, { strokeDasharray: `${n}`, strokeDashoffset: 0 }], { duration: 650 }); }
    },
    credits(value) {
      const next = Math.max(0, Math.round(Number(value) || 0));
      if (creditValue === next) return;
      const previous = creditValue; creditValue = next;
      // Canonical amount settles immediately. Animation never impersonates a transaction value.
      credits.textContent = next.toLocaleString('en-US');
      if (previous !== null) {
        animate(credits, [{ transform: 'translateY(7px)', opacity: .35 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 350 });
        const delta = app.querySelector('.so-credit-delta');
        delta.textContent = `${next > previous ? '+' : '−'}${Math.abs(next - previous).toLocaleString('en-US')}`;
        animate(delta, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .75 }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 1600 });
      }
    },
    receipt() { animate(app.querySelector('.so-transfer path'), [{ strokeDasharray: '1', strokeDashoffset: 1 }, { strokeDasharray: '1', strokeDashoffset: 0 }], { duration: 550 }); },
    show() { visible = true; syncPolicy(); observer.observe(body, { childList: true, subtree: true }); resize.observe(dock); if (rail) resize.observe(rail); hands.clear(); enhance(); updateIndicator(); },
    hide() { visible = false; hands.clear(); syncPolicy(); observer.disconnect(); resize.disconnect(); cancelWork(); },
    dispose() { disposed = true; visible = false; observer.disconnect(); resize.disconnect(); cancelWork(); stop.abort(); indicator.remove(); },
  };
}
