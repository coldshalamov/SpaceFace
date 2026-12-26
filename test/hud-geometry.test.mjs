// Rule: CSS owns the HUD layout and one geometry owner (hudGeometry.js) measures it where the browser has
// already laid out (one ResizeObserver delivery). Per-frame HUD code reads that cache and
// never asks the DOM where a plate is or how tall its content is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHudGeometry } from '../src/ui/hudGeometry.js';
import {
  afterLayout, cachedHudRect, cachedHudViewport, createAvoidRects, invalidateAvoidRects, pullAfterLayout, setHudGeometry,
} from '../src/ui/hudAvoidRects.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';

function fakeObserver() {
  const observed = new Set();
  let callback = null;
  return {
    make(cb) { callback = cb; return this; },
    observe(el) { observed.add(el); },
    unobserve(el) { observed.delete(el); },
    disconnect() { observed.clear(); },
    observed,
    fire(els) { callback(els.map((target) => ({ target }))); },
  };
}

function plate(rect, scrollHeight = rect.height) {
  const reads = { rect: 0, scroll: 0, style: 0 };
  let armed = false;
  const el = {
    isConnected: true,
    ownerDocument: { defaultView: { getComputedStyle: () => { reads.style += 1; if (armed) throw new Error('getComputedStyle read in a frame'); return { display: 'block', visibility: 'visible', opacity: '1', rowGap: '6px' }; } } },
    getBoundingClientRect() { reads.rect += 1; if (armed) throw new Error('getBoundingClientRect read in a frame'); return { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, width: rect.width, height: rect.height }; },
    get scrollHeight() { reads.scroll += 1; if (armed) throw new Error('scrollHeight read in a frame'); return scrollHeight; },
    get offsetHeight() { if (armed) throw new Error('offsetHeight read in a frame'); return rect.height; },
    get offsetWidth() { if (armed) throw new Error('offsetWidth read in a frame'); return rect.width; },
  };
  return { el, reads, arm() { armed = true; }, move(next, scroll = next.height) { rect = next; scrollHeight = scroll; } };
}

test('plates are measured only where layout is clean, then every per-frame read comes from the cache', () => {
  const ro = fakeObserver();
  const g = createHudGeometry({ windowRef: null, makeObserver: (cb) => ro.make(cb), onChange: () => {} });
  const lane = plate({ x: 100, y: 20, width: 300, height: 90 }, 140);
  assert.equal(g.rect(lane.el), null, 'unseen plate: no rectangle yet');
  assert.equal(lane.reads.rect, 0, 'registering a plate reads nothing');
  assert.ok(ro.observed.has(lane.el), 'the plate is handed to the ResizeObserver');
  assert.equal(g.scrollHeight(lane.el), null);
  assert.equal(g.style(lane.el), null);
  ro.fire([lane.el]); // the observer callback is where reads are allowed
  assert.equal(lane.reads.rect, 1, 'one read inside the observer callback');
  lane.arm(); // from here on any DOM measurement throws, like the throw-on-read frame in the brief
  for (let frame = 0; frame < 120; frame += 1) {
    assert.equal(g.rect(lane.el).height, 90);
    assert.equal(g.scrollHeight(lane.el), 140);
    assert.equal(g.style(lane.el).rowGap, '6px');
  }
  assert.equal(lane.reads.rect, 1, '120 frames of per-frame reads touched the DOM zero more times');
  assert.equal(lane.reads.scroll, 1);
  assert.equal(lane.reads.style, 1);
});

test('a real size change notifies once so the placers re-seat; an unchanged measurement does not', async () => {
  const ro = fakeObserver();
  let changes = 0;
  const g = createHudGeometry({ windowRef: null, makeObserver: (cb) => ro.make(cb), onChange: () => { changes += 1; } });
  const lane = plate({ x: 0, y: 0, width: 300, height: 60 });
  g.rect(lane.el);
  ro.fire([lane.el]); await Promise.resolve();
  assert.equal(changes, 1, 'first measurement');
  ro.fire([lane.el]); await Promise.resolve();
  assert.equal(changes, 1, 'same numbers: quiet');
  lane.move({ x: 0, y: 0, width: 300, height: 120 }, 150);
  ro.fire([lane.el]); await Promise.resolve();
  assert.equal(changes, 2, 'it grew: re-seat once');
  assert.equal(g.scrollHeight(lane.el), 150);
});

function observedDocument() {
  const ro = fakeObserver();
  let changes = 0;
  const root = { nodeType: 1, isConnected: true, getBoundingClientRect() { assert.fail('the wake-up is not a plate'); } };
  const view = {
    innerWidth: 1280, innerHeight: 720, performance: { now: () => 0 },
    ResizeObserver: class { constructor(cb) { return ro.make(cb); } },
  };
  const doc = { documentElement: root, defaultView: view };
  pullAfterLayout(doc);
  const g = createHudGeometry({
    doc, defer: fn => afterLayout(doc, fn), onChange: () => { changes++; },
  });
  return { doc, root, ro, g, changes: () => changes };
}

test('the UI frame arms a layout delivery without measuring, and the observer merges late writes with resizing siblings', async () => {
  const { doc, root, ro, g, changes } = observedDocument();
  const a = plate({ x: 0, y: 5, width: 50, height: 20 });
  const b = plate({ x: 0, y: 25, width: 50, height: 30 });
  const c = plate({ x: 70, y: 5, width: 30, height: 20 });
  const other = plate({ x: 110, y: 5, width: 30, height: 20 });
  a.el.parentElement = b.el.parentElement = {};
  for (const p of [a, b, c, other]) g.rect(p.el);
  ro.fire([a.el, b.el, c.el, other.el]);
  await Promise.resolve();
  g.touch(b.el);
  g.refreshTouched();
  g.refreshTouched();
  assert.equal(ro.observed.has(root), false);
  assert.equal(pullAfterLayout(doc), true);
  assert.equal(b.reads.rect, 1, 'no read in a frame where earlier systems wrote the DOM');
  assert.equal(ro.observed.has(root), true);
  a.move({ x: 0, y: 5, width: 50, height: 40 });
  b.move({ x: 0, y: 45, width: 50, height: 30 });
  c.move({ x: 70, y: 9, width: 30, height: 20 }, 90);
  g.touch(c.el);
  g.refreshTouched();
  ro.fire([a.el, root]);
  assert.equal(g.rect(b.el).top, 45);
  assert.equal(g.rect(c.el).top, 9);
  assert.equal(g.scrollHeight(c.el), 90);
  assert.deepEqual([a, b, c, other].map(p => p.reads.rect), [2, 2, 2, 1]);
  assert.equal(ro.observed.has(root), false);
  assert.equal(g.has(root), false);
  assert.equal(pullAfterLayout(doc), false, 'a request made while armed joins the same delivery');
  await Promise.resolve();
  assert.equal(changes(), 2);
  g.destroy();
});

test('one-shot layout wakes repeat on position-only moves, upgrade to full reads, and retire on teardown', () => {
  const { doc, root, ro, g } = observedDocument();
  const a = plate({ x: 0, y: 5, width: 50, height: 20 });
  const b = plate({ x: 0, y: 25, width: 50, height: 30 });
  g.rect(a.el); g.rect(b.el);
  ro.fire([a.el, b.el]);
  for (const top of [20, 30]) {
    g.touch(a.el);
    g.refreshTouched();
    pullAfterLayout(doc);
    a.move({ x: 0, y: top, width: 50, height: 20 });
    assert.ok(ro.observed.has(root));
    if (top === 30) g.refresh();
    ro.fire([root]);
    assert.equal(g.rect(a.el).top, top);
    assert.equal(ro.observed.has(root), false);
  }
  assert.equal(b.reads.rect, 2, 'the second delivery honored the late full request');
  g.refresh();
  pullAfterLayout(doc);
  g.destroy();
  ro.fire([root, a.el]);
  assert.equal(ro.observed.size, 0);
  assert.equal(a.reads.rect, 3);
});

test('hidden and replaced selectors follow the live tree at delivery, even when no plate changed size', () => {
  const { doc, root, ro, g } = observedDocument();
  const a = plate({ x: 1, y: 1, width: 50, height: 20 });
  const b = plate({ x: 70, y: 1, width: 30, height: 20 });
  const panels = [a.el];
  doc.querySelectorAll = () => panels;
  g.trackSelectors('.panel');
  ro.fire(panels);
  assert.equal(g.selectorRows('.panel').length, 1);
  g.invalidateAvoid();
  pullAfterLayout(doc);
  a.el.parentElement = { hidden: true };
  panels.push(b.el);
  ro.fire([root]);
  assert.deepEqual(g.selectorRows('.panel').map(row => row.rect.x), [70]);
  assert.ok(ro.observed.has(b.el));
  g.invalidateAvoid();
  pullAfterLayout(doc);
  b.el.isConnected = false;
  panels.pop();
  ro.fire([root, b.el]);
  assert.equal(ro.observed.has(b.el), false);
  assert.equal(g.selectorRows('.panel').length, 0);
  g.destroy();
});

test('refresh() reads in a task queued after paint, notifies on movement, and prunes plates that left the page', async () => {
  const queue = [];
  const stub = { observe() {}, unobserve() {}, disconnect() {} };
  let changes = 0;
  const g = createHudGeometry({ windowRef: null, makeObserver: () => stub, defer: (fn) => queue.push(fn), onChange: () => { changes += 1; } });
  const card = plate({ x: 10, y: 10, width: 200, height: 40 });
  g.rect(card.el); // registers; the stub observer never fires, so nothing is measured yet
  g.refresh();
  g.refresh(); // coalesced
  assert.equal(queue.length, 1, 'one deferred read however many refreshes were asked for');
  queue.shift()(); await Promise.resolve();
  assert.equal(changes, 1, 'first sight is a change');
  assert.equal(g.rect(card.el).top, 10);
  card.move({ x: 10, y: 80, width: 200, height: 40 });
  g.refresh();
  queue.shift()(); await Promise.resolve();
  assert.equal(changes, 2, 'the plate moved without resizing: refresh catches it');
  assert.equal(g.rect(card.el).top, 80);
  g.refresh();
  queue.shift()(); await Promise.resolve();
  assert.equal(changes, 2, 'unchanged geometry stays quiet');
  card.el.isConnected = false;
  g.refresh();
  queue.shift()(); await Promise.resolve();
  assert.equal(g.has(card.el), false, 'a removed plate is dropped');
});

test('the flight HUD funnels no longer touch the DOM for geometry: source pins on the named placers', () => {
  const src = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8').replace(/\r/g, '');
  const slice = (name, len = 9000) => {
    const at = src.indexOf(`function ${name}(`);
    assert.ok(at > 0, name);
    return src.slice(at, at + len);
  };
  const reads = /getBoundingClientRect|\.scrollHeight(?!\()|offsetHeight|offsetWidth|getComputedStyle|getPropertyValue/;
  const bodyOf = (name, endMarker) => {
    const at = src.indexOf(`function ${name}(`);
    const end = src.indexOf(endMarker, at);
    assert.ok(at > 0 && end > at, name);
    return src.slice(at, end);
  };
  assert.ok(!/getBoundingClientRect/.test(bodyOf('readReceiptRect', 'function setReceiptStyle')), 'readReceiptRect reads the cache');
  assert.ok(!reads.test(bodyOf('placeAlertLaneInSafeBands', 'function placeCaptionInSafeSlot')), 'placeAlertLaneInSafeBands reads the cache');
  assert.ok(!reads.test(bodyOf('placeCaptionInSafeSlot', 'function placeExternalFlightCaptions')), 'placeCaptionInSafeSlot reads the cache');
  assert.ok(!reads.test(bodyOf('placeReceiptLane', 'if (typeof window !== \'undefined\' && window.addEventListener) {\n    const repositionHudOverlays')
    .replace(/\r/g, '')), 'placeReceiptLane reads the cache');
  assert.ok(!reads.test(bodyOf('publishSwarmReceiptTop', 'function placeReceiptLane')), 'publishSwarmReceiptTop reads the cache');
  assert.ok(!reads.test(bodyOf('refreshFlightTextObstacleSnapshot', 'function getFlightTextObstacles')), 'the obstacle snapshot reads the cache');
  assert.ok(!reads.test(bodyOf('placeOrdinaryCaptionInSafeBands', 'const POST_LAYOUT_PATIENCE_MS')), 'ordinary captions read the cache');
  assert.ok(/setHudGeometry\(document, geometry\)/.test(src), 'the HUD installs its geometry owner as the avoid-rect source');
  void slice;
});

// Changed rule (fh2-perf-fight-hud-bench): a trigger re-reads only the plates that fired plus their
// same-parent siblings (the pushed-down case), not every tracked plate — the old re-read-all rule
// cost ~18 rect+scrollHeight reads a frame in a fight. A placer that moved an unrelated plate touches
// it, and refreshTouched() re-reads exactly the touched plates.
test('hudGeometry resolves the avoid plate set once and hudAvoidRects reads its cache with no DOM reads', async () => {
  const savedInsets = { ...getFrameInsets() };
  try {
    setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
    const ro = fakeObserver();
    const queue = [];
    const stats = { queries: 0, reads: 0, viewportReads: 0 };
    const resizeHandlers = [];
    const makeEl = (order, rect) => ({
      order, hidden: false, isConnected: true, parentElement: null,
      getBoundingClientRect() {
        stats.reads += 1;
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      },
      compareDocumentPosition(other) { return this.order < other.order ? 4 : 2; },
      closest() { return null; },
      hasAttribute() { return false; },
    });
    const banner = makeEl(1, { left: 440, top: 8, width: 400, height: 46 });
    const column = makeEl(2, { left: 540, top: 300, width: 200, height: 80 });
    const list = [banner, column];
    const view = {
      performance: { now: () => 0 },
      addEventListener(name, fn) { if (name === 'resize') resizeHandlers.push(fn); },
      setTimeout(fn) { queue.push(fn); return 1; },
    };
    let innerWidth = 1280;
    let innerHeight = 864;
    Object.defineProperty(view, 'innerWidth', { get() { stats.viewportReads += 1; return innerWidth; } });
    Object.defineProperty(view, 'innerHeight', { get() { stats.viewportReads += 1; return innerHeight; } });
    const doc = {
      defaultView: view,
      documentElement: { clientWidth: 1280, clientHeight: 864 },
      querySelectorAll(selector) {
        stats.queries += 1;
        if (selector === '.card') return list.slice();
        return [];
      },
    };
    const g = createHudGeometry({
      doc, avoidSelectors: ['.card', '.missing'],
      makeObserver: (cb) => ro.make(cb), defer: (fn) => queue.push(fn), onChange: () => {},
    });
    setHudGeometry(doc, g);

    // Mount: the selector set is resolved once and handed to the observer; no rect is read yet.
    assert.equal(stats.queries, 2, 'one query for each selector on mount');
    assert.equal(stats.reads, 0, 'resolving the plate set reads no geometry');
    assert.deepEqual(Array.from(ro.observed), [banner, column], 'every resolved plate is observed');
    const avoid = createAvoidRects(doc);
    assert.deepEqual(avoid.get(), [], 'unmeasured plates are not served before the observer callback');

    // The ResizeObserver callback is the clean-layout measurement point.
    ro.fire([banner, column]);
    assert.equal(stats.reads, 2, 'one rectangle read per plate in the observer callback');
    let rows = avoid.get();
    assert.deepEqual(rows, [
      { x: 440, y: 8, w: 400, h: 46 },
      { x: 540, y: 300, w: 200, h: 80 },
    ]);
    const readsAfterFire = stats.reads;
    const queriesAfterMount = stats.queries;
    for (let i = 0; i < 60; i += 1) avoid.get();
    assert.equal(stats.reads, readsAfterFire, 'per-frame get() reads no rectangles');
    assert.equal(stats.queries, queriesAfterMount, 'per-frame get() runs no selector query');
    stats.viewportReads = 0;
    const cachedViewport = cachedHudViewport(doc);
    assert.deepEqual({ width: cachedViewport.width, height: cachedViewport.height }, { width: 1280, height: 864 });
    assert.equal(cachedHudRect(doc, banner).left, 440, 'single-plate lookup comes from the same cache');
    assert.equal(stats.viewportReads, 0, 'viewport is cached');

    // Frame insets were published from the measured rects and cached viewport.
    assert.ok(Math.abs(getFrameInsets().top - 54 / 864) < 1e-9);
    assert.equal(getFrameInsets().left, 0);

    // A size change re-reads only the firing plate (no query, no full sweep).
    const rectReadsBefore = stats.reads;
    const bannerRect = { left: 440, top: 8, width: 400, height: 60 };
    banner.getBoundingClientRect = () => {
      stats.reads += 1;
      return { ...bannerRect };
    };
    ro.fire([banner]);
    assert.equal(stats.reads, rectReadsBefore + 1);
    assert.equal(stats.queries, queriesAfterMount);
    assert.equal(avoid.get()[0].h, 60, 'the changed rect is served from the observer cache');

    // A HUD layout invalidation (plate show/hide or mount-time plates) resolves and re-reads on the
    // next clean-layout task, never synchronously.
    const late = makeEl(3, { left: 20, top: 700, width: 300, height: 140 });
    list.push(late);
    const readsBeforeInvalidate = stats.reads;
    const queriesBeforeInvalidate = stats.queries;
    invalidateAvoidRects(doc);
    assert.equal(stats.reads, readsBeforeInvalidate, 'no rectangle read inside the invalidation');
    assert.equal(stats.queries, queriesBeforeInvalidate, 'no selector query inside the invalidation');
    assert.equal(avoid.get().length, 2, 'the old cached rows stay until the clean-layout pass');
    assert.ok(queue.length >= 1);
    const runDeferred = queue.splice(0);
    for (const fn of runDeferred) fn();
    assert.equal(stats.queries, queriesBeforeInvalidate + 2, 'one re-resolution on the invalidation edge: a query for each selector');
    assert.equal(stats.reads, readsBeforeInvalidate + 3, 'one batched re-read of the avoid plates');
    rows = avoid.get();
    assert.deepEqual(rows.map((r) => r.x), [440, 540, 20], 'the new plate is in document order');
    assert.ok(ro.observed.has(late), 'the new plate joins the observer cache');

    // Hiding a plate (resolved set changes) removes it after the same edge.
    list.splice(1, 1);
    invalidateAvoidRects(doc);
    for (const fn of queue.splice(0)) fn();
    assert.deepEqual(avoid.get().map((r) => r.x), [440, 20], 'the hidden plate left the avoid set');

    // A viewport resize updates the cached viewport and re-seat insets; rect measurement stays in
    // the deferred clean-layout pass.
    const readsBeforeResize = stats.reads;
    innerWidth = 1280; innerHeight = 720;
    stats.viewportReads = 0;
    for (const fn of resizeHandlers) fn();
    assert.ok(stats.viewportReads >= 2, 'resize reads the viewport once');
    assert.equal(stats.reads, readsBeforeResize, 'resize itself does not force layout');
    for (const fn of queue.splice(0)) fn();
    assert.equal(stats.reads, readsBeforeResize + 3, 'the deferred pass re-reads the plates once');
    assert.equal(stats.viewportReads, 2, 'no viewport measurement in the deferred/frame path');
  } finally {
    setFrameInsets(savedInsets);
  }
});

test('selector-driven extra and custom sets share the geometry cache and document order', () => {
  const ro = fakeObserver();
  const queue = [];
  let reads = 0;
  const makeEl = (order) => ({
    order, hidden: false, isConnected: true, parentElement: null,
    getBoundingClientRect() { reads += 1; return { left: order * 10, top: 0, width: 80, height: 24 }; },
    compareDocumentPosition(other) { return this.order < other.order ? 4 : 2; },
    closest() { return null; }, hasAttribute() { return false; },
  });
  const a = makeEl(1), b = makeEl(2), c = makeEl(3);
  const doc = {
    defaultView: { performance: { now: () => 0 }, addEventListener() {}, setTimeout(fn) { queue.push(fn); return 1; } },
    querySelectorAll(selector) {
      if (selector === '.a') return [a];
      if (selector === '.b') return [b];
      if (selector === '.c') return [c];
      return [];
    },
  };
  const g = createHudGeometry({
    doc, avoidSelectors: '.a,.b', makeObserver: (cb) => ro.make(cb),
    defer: (fn) => queue.push(fn), onChange: () => {},
  });
  setHudGeometry(doc, g);
  const base = createAvoidRects(doc);
  const custom = createAvoidRects(doc, { selectors: ['.a', '.b'] });
  const extra = createAvoidRects(doc, { extraSelectors: ['.c'] });
  assert.equal(reads, 0, 'reader construction reads no rects');
  ro.fire(Array.from(ro.observed));
  assert.equal(reads, 3, 'each plate is measured once through the shared observer');
  assert.deepEqual(base.get().map((r) => r.x), [10, 20]);
  assert.deepEqual(custom.get().map((r) => r.x), [10, 20]);
  assert.deepEqual(extra.get().map((r) => r.x), [10, 20, 30], 'extra blockers merge in document order');
  const readCount = reads;
  for (let i = 0; i < 10; i += 1) { base.get(); custom.get(); extra.get(); }
  assert.equal(reads, readCount, 'all readers read the same cache without DOM reads');
});

test('a growing plate moves a sibling and its nested readout in one pass while unrelated plates wait for touch', async () => {
  const ro = fakeObserver();
  const queue = [];
  const g = createHudGeometry({ windowRef: null, makeObserver: (cb) => ro.make(cb), defer: (fn) => queue.push(fn), onChange: () => {} });
  const lane = {};
  const a = plate({ x: 0, y: 0, width: 300, height: 40 });
  const b = plate({ x: 0, y: 40, width: 300, height: 40 });
  const c = plate({ x: 500, y: 40, width: 300, height: 40 });
  const nested = plate({ x: 4, y: 46, width: 125, height: 20 });
  nested.el.parentElement = b.el;
  a.el.parentElement = lane; b.el.parentElement = lane; c.el.parentElement = {};
  // Register the child first, so the answer can't depend on registration order.
  g.rect(nested.el); g.rect(a.el); g.rect(b.el); g.rect(c.el);
  ro.fire([nested.el, a.el, b.el, c.el]);
  assert.equal(g.rect(b.el).top, 40);
  const cReads = c.reads.rect;
  a.move({ x: 0, y: 0, width: 300, height: 100 }); // A grows; B is pushed down and keeps its size
  b.move({ x: 0, y: 100, width: 300, height: 40 });
  nested.move({ x: 4, y: 106, width: 125, height: 20 });
  c.move({ x: 500, y: 100, width: 300, height: 40 }); // unrelated plate also moved, silently
  ro.fire([a.el]); // the observer only reports A
  assert.equal(g.rect(b.el).top, 100, 'the same-parent sibling pushed by A is re-read on the trigger');
  assert.equal(g.rect(nested.el).top, 106, 'the readout follows its moved parent without a second observer delivery');
  assert.equal(nested.reads.rect, 2);
  assert.equal(g.rect(c.el).top, 40, 'an unrelated plate is not re-read by someone else\'s trigger');
  assert.equal(c.reads.rect, cReads, 'no DOM read was spent on the unrelated plate');
  g.refreshTouched();
  assert.equal(queue.length, 0, 'a placement that made no changes schedules no measurement');
  g.touch(c.el);
  g.refreshTouched();
  assert.equal(queue.length, 1, 'one deferred touched sweep');
  queue.shift()();
  assert.equal(g.rect(c.el).top, 100, 'touch + refreshTouched re-reads exactly the touched plate');
  g.note(b.el, { top: 140 });
  assert.equal(g.rect(b.el).top, 140, 'a placer that moves a plate records the rect it wrote');
  assert.equal(g.rect(b.el).bottom, 180);
});
