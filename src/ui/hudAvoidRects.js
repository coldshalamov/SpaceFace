// The rects a world label must not sit in (G16-04): the Swarm centre column's live children
// (round callouts, the ignition countdown, PILE-UP / chain words), the Stage banner, and the HUD
// corner panels. The plate set and its rectangles are owned by hudGeometry.js (the one measured
// HUD geometry cache): it resolves the selectors once on mount and on its layout-invalidation
// edges and keeps every rect in its ResizeObserver cache. This module only reads that cache and
// the cached viewport; it performs no DOM geometry reads of its own.
//
// It also owns the post-layout read/write batch scheduler (afterLayout) used by the HUD's deferred
// placers, which is pure scheduling and reads no geometry itself.

import { frameInsetsFromRects, visibleRects } from './hudGeometry.js';

export { frameInsetsFromRects, visibleRects };

// The one active flight warning moves every frame. The HUD publishes its
// placement before world words paint, without a DOM read or the panel cache.
export const flightWarningByState = new WeakMap();

const HUD_AVOID_SELECTORS = [
  '.sf-sj__col > *:not([hidden])',
  '.sf-swhud__round:not([hidden])',
  '.sf-leftcontext',
  '.sf-crun',
  '.sf-bars',
  '.sf-overview',
  '.sf-target',
  '.sf-mission-tracker',
  '.sf-nav-readout',
  '.sf-radar',
  '#sf-wpnstat',
  '.sf-prail__slots',
  '.sf-cargo-panel',
  '.sf-commtape',
  // The station nameplate and its status line (a discovery card, not a world body): a pickup
  // receipt seats clear of it instead of printing over the name and distance.
  '.sf-discovery-plate',
  // The flight cluster (Line Ratchet, hull/shield, power ring): 'CONCUSSION CANNON S · 500' printed over the
  // cluster's left instrument in a Swarm fight (lead look, round 12).
  '#hud .orr-ratchet',
  '#hud .orr-cluster__legend',
  '#hud .orr-cluster',
  '#hud .sf-radar-wrap',
  // The Swarm teaching card (round brief) in the left margin: world labels seat clear of it.
  '#sf-teach-lane > *',
];
const TOUCH_AVOID_SELECTORS = [
  // The phone deck (MOB-02/03): world labels printed over the vitals strip, the keys and the first-run hint
  // in a phone Swarm round (lead look 2026-11-12). Absent on desktop, so these cost nothing there.
  '.mf-status',
  '.mf-arc',
  '.mf-pause',
  '.mf-edge',
  '.mf-buttons > *',
  '.mf-dock:not([hidden])',
  '.mf-toast:not([hidden])',
  '.mf-caption:not([hidden])',
  '.mf-ghost:not([hidden]) > svg',
  '.mf-ghost-label',
];
const TOAST_SELECTOR = '.sf-toast:not(.sf-toast--out)';
const STAGE_SELECTOR = '.sf-stage__item';
const ALERT_SELECTOR = '.sf-alert';
const FIELD_BUILD_SELECTOR = '.fb-pill-btn:not([hidden])';
export const AVOID_SELECTORS = Object.freeze([
  ...HUD_AVOID_SELECTORS,
  `#sf-stage-banner ${STAGE_SELECTOR}`,
  '#sf-stage-banner #alerts > *',
  `#alerts ${ALERT_SELECTOR}`,
  `#toasts ${TOAST_SELECTOR}`,
  '#sf-sector-law',
  FIELD_BUILD_SELECTOR,
  ...TOUCH_AVOID_SELECTORS.map((selector) => `#sf-touch-overlay ${selector}`),
]);

/**
 * Where a centre-top plate (the rope class-up) sits so it overlaps neither the Swarm centre
 * column nor anything it already holds: just under the lowest column rect. Returns the top (px)
 * or null when the column is empty, in which case the plate keeps its ordinary lane seat.
 */
export function seatBelowColumn(columnRects, gap = 10) {
  let bottom = -Infinity;
  for (const r of columnRects) if (r && r.h > 1 && r.y + r.h > bottom) bottom = r.y + r.h;
  return Number.isFinite(bottom) ? Math.round(bottom + gap) : null;
}

// ---------------------------------------------------------------------------------------------
// Post-layout batch scheduler (one read batch, readers before writers, bounded per frame).
//
// Reading a rectangle straight after the frame's HUD writes makes the browser lay the whole page
// out on the spot (5-118 ms a time in a round-6 Swarm fight). The browser lays the page out once per
// frame anyway, and the layout from the previous frame is still current when the next frame's
// callback starts: rectangles read at the TOP of the frame are already computed and cost nothing,
// and every write that follows them shares the frame's single layout pass.
//
// The main UI frame pulls the batch (pullAfterLayout) at its read point before any HUD write. A host
// with no UI frame (the UI bench, a test, a partial DOM) gets a timer after the current task. The
// budget keeps a burst of jobs from turning one frame into a long task; the rest rides the next frame.
// ---------------------------------------------------------------------------------------------
export const AFTER_LAYOUT_BUDGET_MS = 2;
const layoutPasses = new WeakMap();

// One-shot sizes for transient flight labels. Read the border box (unscaled
// by entrance/impact transforms) in the browser's layout delivery, then
// retire the observation before a placement can change the size again.
const sizeQueues = new WeakMap();
export function requestHudSize(el, ready) {
  const doc = el?.ownerDocument;
  const Observer = doc?.defaultView?.ResizeObserver;
  if (typeof Observer !== 'function') return false;
  let queue = sizeQueues.get(doc);
  if (!queue) {
    const pending = new WeakMap();
    const observer = new Observer(entries => {
      for (const entry of entries) {
        const node = entry.target;
        const apply = pending.get(node);
        if (!apply) continue;
        const box = entry.borderBoxSize?.[0] ?? entry.borderBoxSize;
        const width = box?.inlineSize ?? node.offsetWidth;
        const height = box?.blockSize ?? node.offsetHeight;
        if (!(width > 0 && height > 0)) continue;
        observer.unobserve(node);
        pending.delete(node);
        apply(width, height);
      }
    });
    queue = { observer, pending };
    sizeQueues.set(doc, queue);
  }
  if (!queue.pending.has(el)) queue.observer.observe(el, { box: 'border-box' });
  queue.pending.set(el, ready);
  return true;
}

export function cancelHudSize(el) {
  const queue = sizeQueues.get(el?.ownerDocument);
  if (queue?.pending.delete(el)) queue.observer.unobserve(el);
}

function layoutPassFor(doc) {
  let pass = layoutPasses.get(doc);
  if (!pass) {
    pass = { readers: new Set(), writers: new Set(), placements: [], queued: false, running: false, framed: false };
    layoutPasses.set(doc, pass);
  }
  return pass;
}

function scheduleLayoutPass(doc, pass) {
  if (pass.queued || pass.running) return;
  pass.queued = true;
  if (pass.framed) return;
  const view = doc && doc.defaultView;
  const later = view && typeof view.setTimeout === 'function'
    ? (fn) => view.setTimeout(fn, 0)
    : (typeof setTimeout === 'function' ? (fn) => setTimeout(fn, 0) : null);
  if (!later) { pass.queued = false; runAfterLayout(doc, pass); return; }
  later(() => {
    if (!pass.queued || pass.framed) return;
    pass.queued = false;
    runAfterLayout(doc, pass);
  });
}

// A seat measured by a reader must move in the same frame, after every other
// admitted read. Only use this for the final style assignments. Independent
// work like receipt reflow remains subject to the frame budget below.
export function writeHudPlacement(doc, apply) {
  const pass = layoutPasses.get(doc);
  if (pass?.reading) pass.placements.push(apply);
  else apply();
}

export function afterLayout(doc, fn, opts = null) {
  if (!doc || typeof fn !== 'function') return false;
  const view = doc.defaultView;
  // A host with no live window (tests, partial DOMs) has no frame to come back to: it reads
  // directly, exactly as before.
  if (!view || typeof view.ResizeObserver !== 'function') return false;
  const pass = layoutPassFor(doc);
  if (opts && opts.writes === true) pass.writers.add(fn);
  else pass.readers.add(fn);
  scheduleLayoutPass(doc, pass);
  return true;
}

/**
 * Run every ask queued for this document in one batch: readers first (every rectangle measured
 * before anything writes), then writers. Called at the top of the presented frame, before the HUD
 * writes, so the reads share the layout the last frame painted and the writes share this frame's
 * single layout pass. Also the fallback for hosts that drive afterLayout without a UI frame.
 */
export function runAfterLayout(doc, pass = doc && layoutPasses.get(doc)) {
  if (!pass || pass.running) return false;
  if (!pass.readers.size && !pass.writers.size) { pass.queued = false; return false; }
  pass.queued = false;
  pass.running = true;
  const perf = doc && doc.defaultView && doc.defaultView.performance;
  const clock = () => (perf && typeof perf.now === 'function' ? perf.now() : Date.now());
  const started = clock();
  let ran = 0;
  const runBatch = (set) => {
    const jobs = Array.from(set);
    set.clear();
    let done = 0;
    for (; done < jobs.length; done += 1) {
      // Always one job; after that only while the batch is inside its budget.
      if (ran > 0 && clock() - started > AFTER_LAYOUT_BUDGET_MS) break;
      try { jobs[done](); } catch (_) { /* one ask never blocks the rest */ }
      ran += 1;
    }
    return done < jobs.length ? jobs.slice(done) : [];
  };
  try {
    // Re-queue what the budget deferred, behind anything asked for during the pass.
    pass.reading = true;
    for (const job of runBatch(pass.readers)) pass.readers.add(job);
    pass.reading = false;
    for (const place of pass.placements) {
      try { place(); } catch (_) { /* a detached overlay cannot block its siblings */ }
    }
    pass.placements.length = 0;
    for (const job of runBatch(pass.writers)) pass.writers.add(job);
  } finally { pass.running = false; }
  if (pass.readers.size || pass.writers.size) scheduleLayoutPass(doc, pass);
  return true;
}

/**
 * The UI frame's read point (uiRoot.frame, before any HUD write): mark this document as frame-driven
 * and run the queued post-layout batch. Avoid-plate rects are refreshed by hudGeometry's own
 * ResizeObserver callback / pre-write read phase, so there is no snapshot sweep here.
 */
export function pullAfterLayout(doc) {
  if (!doc) return false;
  const pass = layoutPassFor(doc);
  pass.framed = true;
  return pass.queued ? runAfterLayout(doc, pass) : false;
}

// ---------------------------------------------------------------------------------------------
// hudGeometry registry: the flight HUD installs its geometry owner (hudGeometry.js) for its
// document here. Every avoid/selector reader below reads that cache, never the DOM.
// ---------------------------------------------------------------------------------------------
const hudGeometryByDoc = new WeakMap();

export function setHudGeometry(doc, geometry) {
  if (!doc) return;
  if (geometry) {
    hudGeometryByDoc.set(doc, geometry);
    // Resolve again on the first post-paint pass: the HUD mounts this owner before it builds its
    // plates, so the mount-time resolve sees a partial DOM and this catches the rest. Hosts with no
    // presented frame (headless fake DOMs) are left to their explicit invalidations/tests.
    if (doc.defaultView && typeof doc.defaultView.requestAnimationFrame === 'function') geometry.invalidateAvoid();
  } else {
    hudGeometryByDoc.delete(doc);
  }
}

/** Cached rectangle for one element from the HUD geometry owner, or null when unseen. */
export function cachedHudRect(doc, el) {
  const geometry = doc ? hudGeometryByDoc.get(doc) : null;
  return geometry && el ? geometry.rect(el) : null;
}

/** Cached CSS viewport size { width, height } from the HUD geometry owner. */
export function cachedHudViewport(doc) {
  const geometry = doc ? hudGeometryByDoc.get(doc) : null;
  return geometry ? geometry.viewport() : null;
}

/**
 * The HUD's own invalidation funnels (receipt lane, caption placement, panel open/close, resize,
 * a plate show/hide) already know when obstacles moved. They poke this so the geometry owner
 * resolves the plate set and re-reads the avoid plates on its next clean-layout pass, instead of
 * waiting for a timer. Never reads layout here.
 */
export function invalidateAvoidRects(doc) {
  const geometry = doc ? hudGeometryByDoc.get(doc) : null;
  if (geometry) geometry.invalidateAvoid();
}

const EMPTY_RECTS = Object.freeze([]);

function cachedReader(doc, resolveRows, exclude) {
  let source = null;
  let sourceVersion = -1;
  let cache = EMPTY_RECTS;
  return {
    get() {
      const geometry = doc ? hudGeometryByDoc.get(doc) : null;
      if (!geometry) return EMPTY_RECTS;
      if (!geometry.directMode && sourceVersion === geometry.revision) return cache;
      sourceVersion = geometry.revision;
      let rows = resolveRows(geometry);
      if (exclude) rows = rows.filter(({ el }) => !exclude(el));
      if (rows === source) return cache;
      source = rows;
      cache = rows.length ? rows.map(({ rect }) => rect) : EMPTY_RECTS;
      return cache;
    },
    invalidate() {
      const geometry = doc ? hudGeometryByDoc.get(doc) : null;
      if (geometry) geometry.invalidateAvoid();
    },
  };
}

/**
 * @param {Document} doc
 * @param {{ selectors?: readonly string[], extraSelectors?: readonly string[], exclude?: (el: Element) => boolean }} [opts]
 */
export function createAvoidRects(doc, opts = {}) {
  const geometry = doc ? hudGeometryByDoc.get(doc) : null;
  const customSelectors = Array.isArray(opts.selectors) && opts.selectors.length ? opts.selectors : null;
  const extraSelectors = Array.isArray(opts.extraSelectors) && opts.extraSelectors.length ? opts.extraSelectors : null;
  const exclude = typeof opts.exclude === 'function' ? opts.exclude : null;
  let baseKey = '';
  let extraKey = '';
  if (geometry) {
    baseKey = customSelectors ? geometry.trackSelectors(customSelectors) : geometry.defaultKey;
    extraKey = extraSelectors ? geometry.trackSelectors(extraSelectors) : '';
  }
  return cachedReader(doc, (g) => {
    const base = customSelectors ? (baseKey || g.trackSelectors(customSelectors)) : g.defaultKey;
    const extra = extraKey || (extraSelectors ? g.trackSelectors(extraSelectors) : '');
    if (extra) return g.rowsForKeys([base, extra].filter(Boolean));
    if (customSelectors) return g.rowsForKeys([base]);
    return g.avoidRows();
  }, exclude);
}

/**
 * Cached rects of an ad-hoc selector list for a per-frame placement pass: the same geometry cache
 * (resolved once, re-resolved on invalidation, rects from the ResizeObserver cache) as the HUD avoid
 * list, so the frame never queries the DOM or forces layout itself. Returns { get(): {x,y,w,h}[], invalidate() }.
 * @param {Document} doc
 * @param {string} selectors comma list
 * @param {{ exclude?: (el: Element) => boolean }} [opts]
 */
export function createSelectorRects(doc, selectors, opts = {}) {
  const geometry = doc ? hudGeometryByDoc.get(doc) : null;
  const exclude = typeof opts?.exclude === 'function' ? opts.exclude : null;
  if (geometry) geometry.trackSelectors(selectors);
  return cachedReader(doc, (g) => g.selectorRows(selectors), exclude);
}
