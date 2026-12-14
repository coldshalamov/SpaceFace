// The rects a world label must not sit in (G16-04): the Swarm centre column's live children
// (round callouts, the ignition countdown, PILE-UP / chain words), the Stage banner, and the HUD
// corner panels. Read from the live DOM so a layout change is followed, never hard-coded; cached
// for a short real-time window because the labels re-seat every frame and a rect read forces layout.

import { setFrameInsets } from '../core/frameInsets.js';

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

function visibleRect(r) {
  if (!r) return null;
  const w = r.width ?? r.w;
  const h = r.height ?? r.h;
  const x = r.left ?? r.x;
  const y = r.top ?? r.y;
  return w > 1 && h > 1 && Number.isFinite(x) && Number.isFinite(y) ? { x, y, w, h } : null;
}

/** Keep only rects with real area, as plain {x,y,w,h}. */
export function visibleRects(list) {
  const out = [];
  for (const r of list) {
    const rect = visibleRect(r);
    if (rect) out.push(rect);
  }
  return out;
}

// The camera fits a locked shot into the open part of the frame, so this module — the one writer
// that already measures the HUD panels — publishes the bands they cover as fractions of the
// viewport. The bottom band is every panel whose top is in the lower 40% of the viewport (the open
// rectangle ends at the highest such top); the top and side bands are the panels anchored to that
// edge (a top banner, a left column, the phone deck's corner stick and wheel). setFrameInsets
// clamps the published record (0.30 a side, 0.45 left+right), so no layout squeezes the shot to
// nothing. Pure: one small record per rect refresh, never per frame.
export function frameInsetsFromRects(rects, viewportWidth, viewportHeight) {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const W = Number(viewportWidth);
  const H = Number(viewportHeight);
  if (!(W > 0) || !(H > 0) || !rects) return insets;
  let topPx = 0;
  let bottomTopPx = Infinity;
  let leftPx = 0;
  let rightLeftPx = Infinity;
  for (const raw of rects) {
    const r = visibleRect(raw);
    if (!r) continue;
    if (r.y >= H * 0.6 && r.y < bottomTopPx) bottomTopPx = r.y;
    if (r.y <= H * 0.15 && r.y + r.h > topPx) topPx = r.y + r.h;
    if (r.x <= W * 0.15 && r.x + r.w > leftPx) leftPx = r.x + r.w;
    if (r.x + r.w >= W * 0.85 && r.x < rightLeftPx) rightLeftPx = r.x;
  }
  const frac = (px, total) => { const v = px / total; return v < 0 ? 0 : v > 1 ? 1 : v; };
  if (Number.isFinite(bottomTopPx)) insets.bottom = frac(H - bottomTopPx, H);
  if (Number.isFinite(rightLeftPx)) insets.right = frac(W - rightLeftPx, W);
  insets.top = frac(topPx, H);
  insets.left = frac(leftPx, W);
  return insets;
}

const DEFAULT_TTL_MS = 800;
const defaultQuery = AVOID_SELECTORS.join(',');
// The Swarm centre column's live children change with every callout; the column itself is stable,
// so the children are walked by hand and only the stable panels go through one cached query.
const SJ_COLUMN_SELECTOR = '.sf-sj__col';
const hudQuery = HUD_AVOID_SELECTORS.filter((selector) => !selector.startsWith(SJ_COLUMN_SELECTOR)).join(',');
// The mounted HUD panels are structural: they are found once and kept, re-found only after this
// long or on a viewport resize. Re-running a 17-selector query over the whole HUD subtree on every
// read was 28 ms of every second of a round-6 Swarm fight.
const STRUCTURE_TTL_MS = 3000;
const touchQuery = TOUCH_AVOID_SELECTORS.join(',');

function byDocumentOrder(a, b) {
  return a.compareDocumentPosition(b) & 4 ? -1 : 1;
}

const structureCache = new WeakMap();
function cachedDocEl(doc, entry, prop, id) {
  let el = entry[prop];
  if (!el || el.isConnected === false) el = entry[prop] = doc.getElementById(id) || null;
  return el;
}
// Only the elements whose rectangles the avoid list actually reads are observed; a panel whose size
// cannot change costs one no-op observation. The callback does exactly one thing — tag the snapshots
// dirty — so the next frame's read pass measures once, in a batch. It never reads layout itself: a
// measure (or a write followed by a measure) inside a ResizeObserver entry is what made the old
// sentinel slot a long task (SWARM-15-LOOK-1 finding 5).
const avoidSourceObservers = new WeakMap();
function observeAvoidSources(doc, elements) {
  const view = doc && doc.defaultView;
  const Observer = view && view.ResizeObserver;
  if (typeof Observer !== 'function' || !elements || !elements.length) return;
  let record = avoidSourceObservers.get(doc);
  if (!record) {
    const seen = new WeakMap();
    const observed = new Set();
    const observer = new Observer((entries) => {
      let resized = false;
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const box = entry.contentRect || (entry.borderBoxSize && entry.borderBoxSize[0]);
        const size = `${Math.round(box ? (box.inlineSize ?? box.width) : 0)}x${Math.round(box ? (box.blockSize ?? box.height) : 0)}`;
        const before = seen.get(entry.target);
        seen.set(entry.target, size);
        // observe() reports the size already on screen once; that is not a change.
        if (before !== undefined && before !== size) resized = true;
      }
      if (resized) invalidateAvoidRects(doc);
    });
    record = { observer, seen, observed };
    avoidSourceObservers.set(doc, record);
  }
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    if (!el || typeof el !== 'object' || el.isConnected === false || record.observed.has(el)) continue;
    record.observed.add(el);
    record.seen.set(el, undefined);
    try { record.observer.observe(el); } catch (_) { record.observed.delete(el); record.seen.delete(el); }
  }
  // A rebuilt HUD leaves its old panels behind; stop observing them so they can be collected.
  for (const el of record.observed) {
    if (el.isConnected === false) {
      record.observed.delete(el);
      record.seen.delete(el);
      try { record.observer.unobserve(el); } catch (_) { /* already gone */ }
    }
  }
}
function hudStructure(doc, hud, t) {
  let entry = structureCache.get(hud);
  if (entry && t - entry.at < STRUCTURE_TTL_MS && !entry.stale) {
    let colsDead = entry.columns.length === 0;
    if (!colsDead) {
      for (let i = 0; i < entry.columns.length; i++) {
        if (entry.columns[i].isConnected === false) { colsDead = true; break; }
      }
    }
    if (colsDead) {
      entry.columns = Array.from(hud.querySelectorAll(SJ_COLUMN_SELECTOR));
      observeAvoidSources(doc, entry.columns);
    }
    return entry;
  }
  if (!entry) {
    entry = {
      at: -Infinity, stale: true, panels: [], columns: [],
      stage: null, alerts: null, toasts: null, touchOverlay: null, sectorLaw: null,
    };
    structureCache.set(hud, entry);
    doc?.defaultView?.addEventListener?.('resize', () => { entry.stale = true; }, { passive: true });
  }
  entry.panels = Array.from(hud.querySelectorAll(hudQuery));
  entry.columns = Array.from(hud.querySelectorAll(SJ_COLUMN_SELECTOR));
  observeAvoidSources(doc, entry.panels.concat(entry.columns));
  entry.at = t;
  entry.stale = false;
  return entry;
}

function defaultAvoidElements(doc) {
  const hud = doc?.getElementById?.('hud');
  const uiRoot = doc?.getElementById?.('ui-root');
  if (!hud?.querySelectorAll || !uiRoot?.querySelectorAll) {
    return doc?.querySelectorAll?.(defaultQuery) || [];
  }

  // World labels refresh during HUD churn. Keep obstacle discovery inside the mounted HUD
  // and its overlay owners, away from the screens and other unchanging document subtrees.
  const structure = hudStructure(doc, hud, doc.defaultView?.performance?.now?.() ?? globalThis.performance?.now?.() ?? Date.now());
  const elements = new Set();
  const liveColumnChildren = [];
  for (const column of structure.columns) {
    const kids = column.children;
    if (kids) for (let i = 0; i < kids.length; i += 1) { if (!kids[i].hidden) { elements.add(kids[i]); liveColumnChildren.push(kids[i]); } }
  }
  for (const el of structure.panels) {
    if (el && el.isConnected !== false) elements.add(el);
  }
  const add = (root, selector) => {
    if (!root) return;
    const childCount = root.childElementCount ?? root.children?.length;
    if (childCount === 0) return;
    for (const el of root.querySelectorAll(selector)) elements.add(el);
  };
  const stage = cachedDocEl(doc, structure, 'stage', 'sf-stage-banner');
  const alerts = cachedDocEl(doc, structure, 'alerts', 'alerts');
  add(stage, STAGE_SELECTOR);
  add(alerts, stage?.contains(alerts) ? `:scope > *,${ALERT_SELECTOR}` : ALERT_SELECTOR);
  const toasts = cachedDocEl(doc, structure, 'toasts', 'toasts');
  add(toasts, TOAST_SELECTOR);
  add(uiRoot, `:scope > ${FIELD_BUILD_SELECTOR}`);
  const touchOverlay = cachedDocEl(doc, structure, 'touchOverlay', 'sf-touch-overlay');
  add(touchOverlay, touchQuery);
  // Sector law moves out of the HUD and into #ui-root in the mobile layout.
  const sectorLaw = cachedDocEl(doc, structure, 'sectorLaw', 'sf-sector-law');
  if (sectorLaw) elements.add(sectorLaw);
  // Follow real size changes instead of the clock: these are the roots whose growth moves the
  // seats, plus the live column children (the column can stay the same size while a callout swaps).
  observeAvoidSources(doc, liveColumnChildren.concat([stage, alerts, toasts, touchOverlay, sectorLaw].filter(Boolean)));
  return Array.from(elements).sort(byDocumentOrder);
}

function hasHiddenAncestor(el) {
  if (!el) return false;
  if (el.parentElement === undefined && typeof el.closest === 'function') {
    return !!el.closest('[hidden]');
  }
  for (let p = el; p; p = p.parentElement) {
    if (p.hidden || (typeof p.hasAttribute === 'function' && p.hasAttribute('hidden'))) return true;
  }
  return false;
}

// A selector list run over the whole document is the expensive part of an ad-hoc reader (every
// screen is mounted under it). The panels such a list names are mounted once, so the found nodes
// are kept for this long while they all stay connected; their rectangles are still read fresh.
const SELECTOR_NODES_KEEP_MS = 3000;
function selectorNodes(doc, query, keep) {
  if (keep && keep.els) {
    const t = doc?.defaultView?.performance?.now?.() ?? Date.now();
    let live = t - keep.at < SELECTOR_NODES_KEEP_MS;
    for (let i = 0; live && i < keep.els.length; i += 1) if (keep.els[i].isConnected === false) live = false;
    if (live) return keep.els;
  }
  const els = doc?.querySelectorAll?.(query) || [];
  if (keep) {
    keep.els = Array.from(els);
    keep.at = doc?.defaultView?.performance?.now?.() ?? Date.now();
    return keep.els;
  }
  return els;
}

// The flight HUD installs its geometry owner (hudGeometry.js) here: plate rectangles then come from its
// cache, filled where the browser has already laid out, and the sweep below never asks the DOM. With no
// reader installed (screens, tests) the sweep reads the elements itself, as before.
let avoidRectReader = null;
export function setAvoidRectReader(fn) { avoidRectReader = typeof fn === 'function' ? fn : null; }

function readRectRows(doc, query, exclude, keep = null, rectMemo = null) {
  let elements;
  try {
    elements = query === defaultQuery ? defaultAvoidElements(doc) : selectorNodes(doc, query, keep);
  }
  catch (_) { elements = []; }
  const rows = [];
  for (const el of elements) {
    if (exclude?.(el) || el.hidden || hasHiddenAncestor(el)) continue;
    let rect;
    if (rectMemo && rectMemo.has(el)) {
      rect = rectMemo.get(el);
    } else {
      rect = visibleRect(avoidRectReader ? avoidRectReader(el) : el.getBoundingClientRect?.());
      if (rectMemo) rectMemo.set(el, rect);
    }
    if (rect) rows.push({ el, rect });
  }
  return rows;
}

const sharedHudSnapshots = new WeakMap();
const docSnapshots = new WeakMap();
// Documents whose webfont-load hook is already installed (one listener each, not one per snapshot).
const fontsWatched = new WeakSet();

// Layout-change invalidations arrive in bursts in a busy fight (every receipt card, caption and
// alert re-announces). Each one used to force a fresh querySelectorAll + getBoundingClientRect
// sweep on the next frame — the Swarm round-20 profile showed ~86 ms of forced layout per second.
// An invalidation now re-reads on the next get() only once this long has passed since the last
// read: at most ~7 reads a second, while a quiet HUD still follows a real change within a frame.
export const AVOID_RECT_INVALIDATE_COALESCE_MS = 500;

// Reading a rectangle straight after the frame's HUD writes makes the browser lay the whole page
// out on the spot (5-118 ms a time in a round-6 Swarm fight). The browser lays the page out once per
// frame anyway, and the layout from the previous frame is still current when the next frame's
// callback starts: rectangles read at the TOP of the frame are already computed and cost nothing,
// and every write that follows them shares the frame's single layout pass.
//
// This used to run the jobs inside a ResizeObserver callback on a hidden one-pixel sentinel. That
// callback was itself the long task SWARM-15-LOOK-1 booked to hudAvoidRects.ResizeObserverCallback
// (7 frames, worst 91.8 ms): the receipt lane wrote a style and then measured geometry, the avoid
// snapshot swept the HUD, all inside the observer entry, so the browser laid the page out a second
// time before paint. No rectangle is read or written from an observer any more. An observer now
// only tags the pass dirty (see observeAvoidSources below); afterLayout(doc, fn) queues fn for the
// next frame's batch, readers (opts.writes !== true) before writers, and refreshDueAvoidRects pulls
// that batch from uiRoot.frame before any HUD write. The budget keeps a burst of jobs from turning
// one frame into a long task; the rest rides the next frame.
export const AFTER_LAYOUT_BUDGET_MS = 2;
const layoutPasses = new WeakMap();

function layoutPassFor(doc) {
  let pass = layoutPasses.get(doc);
  if (!pass) {
    pass = { readers: new Set(), writers: new Set(), queued: false, running: false, framed: false };
    layoutPasses.set(doc, pass);
  }
  return pass;
}

function scheduleLayoutPass(doc, pass) {
  if (pass.queued || pass.running) return;
  pass.queued = true;
  // The game's UI frame pulls the pass itself (refreshDueAvoidRects). A host with no UI frame —
  // the UI bench, a test, a partial DOM — still has to run its ask: a timer after the current task
  // lands with the page laid out and paints at most one extra pass.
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
    for (const job of runBatch(pass.readers)) pass.readers.add(job);
    for (const job of runBatch(pass.writers)) pass.writers.add(job);
  } finally { pass.running = false; }
  if (pass.readers.size || pass.writers.size) scheduleLayoutPass(doc, pass);
  return true;
}
// A read asked for the next frame's batch that has not arrived this long later (hidden window, a
// frame that never runs) is taken directly instead.
const AFTER_LAYOUT_PATIENCE_MS = 400;

function createRectSnapshot(doc, query, ttl, exclude, customNow = false) {
  let rows = [];
  let at = -Infinity;
  let lastReadAt = -Infinity;
  let dirty = false;
  let askedAt = -Infinity;
  let asked = false;
  const invalidate = () => { dirty = true; };
  // The flight surface fills the window. Cache its CSS-pixel size at mount and
  // resize, never make a snapshot flush layout to measure the document root.
  const view = doc?.defaultView;
  let width, height;
  function cacheViewport() {
    if (query !== defaultQuery) return;
    width = view ? view.innerWidth : doc?.documentElement?.clientWidth;
    height = view ? view.innerHeight : doc?.documentElement?.clientHeight;
  }
  function publishFrameInsets() {
    if (width > 0 && height > 0) setFrameInsets(frameInsetsFromRects(rows.map(({ rect }) => rect), width, height));
  }
  cacheViewport();
  // A viewport resize moves every panel at once: re-read on the very next get().
  const invalidateNow = () => { cacheViewport(); at = -Infinity; keptNodes.els = null; };
  view?.addEventListener?.('resize', invalidateNow, { passive: true });
  // A webfont arriving after the first paint changes every label's box without a resize or a
  // panel opening, so the cached rects would keep steering labels into text that has since grown
  // (HUD-RATE-1: cache on "resize, panel open/close or font change" — this is the font change).
  // One listener per document: the snapshots share it through a WeakSet.
  const fonts = doc && doc.fonts;
  if (fonts && typeof fonts.addEventListener === 'function' && !fontsWatched.has(doc)) {
    fontsWatched.add(doc);
    fonts.addEventListener('loadingdone', () => {
      const live = docSnapshots.get(doc);
      if (live) for (const poke of live) poke();
    });
  }
  const keptNodes = { els: null, at: -Infinity };
  const readAfterLayout = () => {
    asked = false;
    rows = readRectRows(doc, query, exclude, keptNodes);
    dirty = false;
    publishFrameInsets();
  };
  const snapshot = {
    get(t, proactive = false, rectMemo = null) {
      if (proactive === true) {
        if (at !== -Infinity && (lastReadAt === -Infinity || t - lastReadAt > 1500)) {
          return rows;
        }
      } else {
        lastReadAt = t;
      }
      const effectiveTtl = !customNow && ttl >= 200 ? Math.max(ttl, 1000) : ttl;
      const coalesceMs = AVOID_RECT_INVALIDATE_COALESCE_MS;
      if (t - at >= effectiveTtl || (dirty && t - at >= coalesceMs)) {
        // The first read and a custom clock (tests) read on the spot;
        // every later refresh waits for this frame's own layout pass.
        if (asked && t - askedAt < AFTER_LAYOUT_PATIENCE_MS) return rows;
        if (!customNow && at !== -Infinity && !asked && afterLayout(doc, readAfterLayout)) {
          asked = true;
          askedAt = t;
          at = t;
          return rows;
        }
        asked = false;
        rows = readRectRows(doc, query, exclude, keptNodes, rectMemo);
        at = t;
        dirty = false;
        publishFrameInsets();
      }
      return rows;
    },
    invalidate,
  };
  if (doc) {
    let live = docSnapshots.get(doc);
    if (!live) docSnapshots.set(doc, live = new Set());
    live.add(invalidate);
    let due = dueSnapshots.get(doc);
    if (!due) dueSnapshots.set(doc, due = new Set());
    due.add(snapshot);
  }
  return snapshot;
}

const dueSnapshots = new WeakMap();

/**
 * Read phase for the UI frame: run the queued afterLayout batch (every dirty rectangle measured in
 * one pass, readers before writers) and then refresh every snapshot that is due — all BEFORE the
 * HUD starts writing this frame. The reads share the layout the previous frame painted, so they cost
 * nothing, and the writes that follow share this frame's one layout pass. uiRoot.frame calls this
 * first.
 */
export function refreshDueAvoidRects(doc, t = (doc?.defaultView?.performance?.now() ?? globalThis.performance?.now() ?? Date.now())) {
  const pass = doc && layoutPasses.get(doc);
  if (pass) {
    pass.framed = true;
    // One batch per frame, at the frame's read point: the observer callbacks only marked it dirty.
    if (pass.queued) runAfterLayout(doc, pass);
  }
  const due = doc && dueSnapshots.get(doc);
  if (!due) return;
  const rectMemo = new Map();
  for (const snapshot of due) snapshot.get(t, true, rectMemo);
}

/**
 * The HUD's own invalidation funnels (receipt lane, caption placement, panel open/close,
 * resize) already know when obstacles moved; callers that re-publish text-obstacle
 * geometry poke this so every snapshot re-reads on its next get() instead of waiting for
 * its TTL. Rect reads therefore follow real layout changes, not the wall clock.
 */
export function invalidateAvoidRects(doc) {
  const live = doc && docSnapshots.get(doc);
  if (live) for (const invalidate of live) invalidate();
}

/**
 * @param {Document} doc
 * @param {{ selectors?: readonly string[], extraSelectors?: readonly string[], ttlMs?: number, now?: () => number, exclude?: (el: Element) => boolean }} [opts]
 */
export function createAvoidRects(doc, opts = {}) {
  const ttl = opts.ttlMs ?? DEFAULT_TTL_MS;
  const customNow = typeof opts.now === 'function';
  const now = opts.now || (() => (doc?.defaultView?.performance?.now() ?? globalThis.performance?.now() ?? Date.now()));
  const extraQuery = opts.extraSelectors?.join(',');
  // Share the expensive default query and geometry reads across compatible TTLs (>= 200ms).
  // Short-interval test/custom readers keep their own refresh schedule.
  const shared = doc && !opts.selectors && !customNow && ttl >= 200;
  let snapshot;
  if (shared) {
    snapshot = sharedHudSnapshots.get(doc);
    if (!snapshot) {
      snapshot = createRectSnapshot(doc, defaultQuery, ttl);
      sharedHudSnapshots.set(doc, snapshot);
    }
  } else {
    const query = [opts.selectors?.join(',') ?? defaultQuery, extraQuery].filter(Boolean).join(',');
    snapshot = createRectSnapshot(doc, query, ttl, opts.exclude, customNow);
  }

  let source;
  let cache = [];
  return {
    get() {
      const rows = snapshot.get(now());
      if (source === rows) return cache;
      source = rows;
      let found = shared && opts.exclude ? rows.filter(({ el }) => !opts.exclude(el)) : rows;
      if (shared && extraQuery) {
        const existing = new Set(found.map(({ el }) => el));
        const extras = readRectRows(doc, extraQuery, (el) => existing.has(el) || opts.exclude?.(el));
        // Match querySelectorAll's document order, including ties in label seating.
        found = [...found, ...extras].sort((a, b) => byDocumentOrder(a.el, b.el));
      }
      cache = found.map(({ rect }) => rect);
      return cache;
    },
    invalidate: snapshot.invalidate,
  };
}

/**
 * Cached rects of an ad-hoc selector list for a per-frame placement pass: the same snapshot
 * machinery (TTL, resize, invalidateAvoidRects) as the HUD avoid list, so the frame never queries
 * the DOM or forces layout itself. Returns { get(): {x,y,w,h}[] , invalidate() }.
 * @param {Document} doc
 * @param {string} selectors comma list
 * @param {{ ttlMs?: number, exclude?: (el: Element) => boolean, now?: () => number }} [opts]
 */
const sharedSelectorSnapshots = new WeakMap();

export function createSelectorRects(doc, selectors, opts = {}) {
  const customNow = typeof opts.now === 'function';
  const now = opts.now || (() => (doc?.defaultView?.performance?.now() ?? globalThis.performance?.now() ?? Date.now()));
  const ttlMs = opts.ttlMs ?? 250;
  const canShare = !!(doc && !customNow);
  let snapshot;
  if (canShare) {
    let byKey = sharedSelectorSnapshots.get(doc);
    if (!byKey) sharedSelectorSnapshots.set(doc, byKey = new Map());
    const key = `${selectors}|${Math.max(ttlMs, 1000)}`;
    snapshot = byKey.get(key);
    if (!snapshot) {
      snapshot = createRectSnapshot(doc, selectors, ttlMs, undefined, false);
      byKey.set(key, snapshot);
    }
  } else {
    snapshot = createRectSnapshot(doc, selectors, ttlMs, opts.exclude, customNow);
  }
  let source;
  let cache = [];
  return {
    get() {
      const rows = snapshot.get(now());
      if (rows !== source) {
        source = rows;
        const found = canShare && opts.exclude ? rows.filter(({ el }) => !opts.exclude(el)) : rows;
        cache = found.map(({ rect }) => rect);
      }
      return cache;
    },
    invalidate: snapshot.invalidate,
  };
}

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
