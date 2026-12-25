// HUD avoid rects are served from the ONE HUD geometry cache (hudGeometry.js).
//
// hudGeometry resolves the avoid plate set once on mount and on its layout-invalidation edges
// (resize, HUD layout change, plate show/hide), measures the plates in its ResizeObserver callback
// and its post-paint task, and publishes the camera frame insets from those cached rects and the
// cached viewport. hudAvoidRects performs no querySelectorAll/getBoundingClientRect sweep of its own;
// its readers return cached rects and its invalidation funnel only schedules the clean-layout pass.
// The afterLayout batch scheduler still runs deferred HUD readers before writers in one frame pull.
// These tests use a fake document and a fake ResizeObserver — this repo has no jsdom.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AFTER_LAYOUT_BUDGET_MS, afterLayout, createAvoidRects, frameInsetsFromRects,
  invalidateAvoidRects, pullAfterLayout, setHudGeometry, writeHudPlacement,
} from '../src/ui/hudAvoidRects.js';
import { createHudGeometry } from '../src/ui/hudGeometry.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';

class FakeResizeObserver {
  constructor(callback) { this.callback = callback; this.targets = new Set(); }
  observe(el) { this.targets.add(el); }
  unobserve(el) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
  fire(entries) { this.callback(entries); }
}

const closeTo = (actual, expected, label) => assert.ok(
  Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`,
);

function rectPanel(order, stats, rect) {
  return {
    order,
    hidden: false,
    isConnected: true,
    parentElement: null,
    hasAttribute: () => false,
    closest: () => null,
    getBoundingClientRect() {
      stats.rectReads += 1;
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    compareDocumentPosition(other) { return other.order > order ? 4 : 2; },
  };
}

// A fake document driven through the real geometry owner: selectors resolve against `panels`,
// measurements happen only when the fake ResizeObserver fires or a deferred post-paint task runs.
function geometryFixture(rects, viewport) {
  const stats = { queries: 0, rectReads: 0, viewportReads: 0 };
  const queue = [];
  const resizeHandlers = [];
  let width = viewport.w;
  let height = viewport.h;
  const view = {
    performance: { now: () => 0 },
    addEventListener(name, fn) { if (name === 'resize') resizeHandlers.push(fn); },
    setTimeout(fn) { queue.push(fn); return 1; },
  };
  Object.defineProperty(view, 'innerWidth', { get() { stats.viewportReads += 1; return width; } });
  Object.defineProperty(view, 'innerHeight', { get() { stats.viewportReads += 1; return height; } });
  const panels = rects.map((r, i) => rectPanel(i + 1, stats, r));
  const doc = {
    defaultView: view,
    documentElement: {
      get clientWidth() { return width; },
      get clientHeight() { return height; },
    },
    querySelectorAll(selector) {
      stats.queries += 1;
      return selector === '.panel' ? panels.slice() : [];
    },
    _setViewport(w, h) {
      width = w; height = h;
    },
    _fireResize() { for (const fn of resizeHandlers) fn(); },
  };
  const ro = {
    observed: new Set(),
    make(cb) { this.callback = cb; return this; },
    observe(el) { this.observed.add(el); },
    unobserve(el) { this.observed.delete(el); },
    disconnect() { this.observed.clear(); },
    fire(els) { this.callback(els.map((target) => ({ target }))); },
  };
  const geometry = createHudGeometry({
    doc,
    avoidSelectors: '.panel',
    makeObserver: (cb) => ro.make(cb),
    defer: (fn) => queue.push(fn),
    onChange: () => {},
  });
  setHudGeometry(doc, geometry);
  return { doc, view, geometry, ro, queue, stats, panels, rects };
}

test('afterLayout reads every rectangle before any writer touches the DOM', () => {
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const panels = [rectPanel(1, stats, { left: 480, top: 700, width: 320, height: 140 })];
  const resizeHandlers = [];
  const view = {
    ResizeObserver: FakeResizeObserver,
    performance: { now: () => clock.t },
    addEventListener(_event, fn) { resizeHandlers.push(fn); },
    setTimeout: (fn) => setTimeout(fn, 0),
  };
  const doc = { defaultView: view };
  const order = [];
  pullAfterLayout(doc); // the UI frame marks the document framed
  // Writers are asked first, readers second: the batch still reads before it writes.
  afterLayout(doc, () => { order.push('write'); }, { writes: true });
  afterLayout(doc, () => { panels[0].getBoundingClientRect(); order.push('read'); });
  stats.rectReads = 0;
  pullAfterLayout(doc);

  assert.deepEqual(order, ['read', 'write']);
  assert.equal(stats.rectReads, 1, 'the reader measured once, before the writer moved anything');
});

test('a pass over its budget carries the rest to the next frame instead of looping', () => {
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const view = {
    ResizeObserver: FakeResizeObserver,
    performance: { now: () => clock.t },
    addEventListener() {},
    setTimeout: (fn) => setTimeout(fn, 0),
  };
  const doc = { defaultView: view };
  pullAfterLayout(doc);
  const runs = [];
  const slow = (name) => () => { runs.push(name); clock.t += AFTER_LAYOUT_BUDGET_MS + 3; };
  afterLayout(doc, () => {
    slow('first')();
    writeHudPlacement(doc, () => runs.push('place'));
  });
  afterLayout(doc, slow('second'));

  pullAfterLayout(doc);
  assert.deepEqual(runs, ['first', 'place'], 'finish a measured seat before deferring the next read');
  clock.t += 16;
  pullAfterLayout(doc);
  assert.deepEqual(runs, ['first', 'place', 'second'], 'the carried job rides the next frame, in order');
  void stats;
});

// --- Frame insets publish (fh2-feel-frame-05): the geometry cache tells the camera where the HUD sits.

test('desktop panels publish top/bottom/left/right NDC insets from the cached geometry rects', () => {
  const saved = { ...getFrameInsets() };
  try {
    setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
    const rects = [
      { left: 440, top: 8, width: 400, height: 46 },    // top banner
      { left: 16, top: 180, width: 204, height: 170 },  // left column
      { left: 1060, top: 210, width: 204, height: 150 },// right panel
      { left: 480, top: 700, width: 320, height: 140 }, // bottom cluster
      { left: 560, top: 380, width: 160, height: 80 },  // floating middle: no band
    ];
    const fx = geometryFixture(rects, { w: 1280, h: 864 });
    const { stats, panels } = fx;
    const avoid = createAvoidRects(fx.doc);
    assert.equal(stats.queries, 1, 'the plate set is resolved once at mount');
    assert.equal(stats.rectReads, 0, 'mount resolves plates without measuring');
    assert.deepEqual(avoid.get(), [], 'no rects are served before the observer callback');

    fx.ro.fire(panels);
    assert.equal(stats.rectReads, panels.length, 'one batched measurement per plate');
    const rows = avoid.get();
    assert.equal(rows.length, 5, 'the reader returns the cached visible plates');
    const readsAfter = stats.rectReads;
    for (let i = 0; i < 30; i += 1) avoid.get();
    assert.equal(stats.rectReads, readsAfter, 'per-frame reads touch no geometry');
    assert.equal(stats.queries, 1, 'per-frame reads run no selector query');

    const ins = getFrameInsets();
    closeTo(ins.top, 54 / 864, 'top inset ends below the banner');
    closeTo(ins.bottom, (864 - 700) / 864, 'bottom inset ends above the bottom cluster');
    closeTo(ins.left, 220 / 1280, 'left inset ends right of the left column');
    closeTo(ins.right, 220 / 1280, 'right inset ends left of the right panel');

    // The pure band math agrees, and a panel floating in the middle claims no edge at all.
    assert.deepEqual(frameInsetsFromRects([{ x: 560, y: 380, w: 160, h: 80 }], 1280, 864),
      { top: 0, bottom: 0, left: 0, right: 0 });
  } finally {
    setFrameInsets(saved);
  }
});

test('the phone deck corners publish bottom and side bands, clamped so left+right fit', () => {
  const saved = { ...getFrameInsets() };
  try {
    setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
    const rects = [
      { left: 16, top: 620, width: 140, height: 180 },   // stick, bottom-left
      { left: 140, top: 700, width: 110, height: 100 },  // dock, bottom centre
      { left: 234, top: 620, width: 140, height: 180 },  // wheel, bottom-right
    ];
    const fx = geometryFixture(rects, { w: 390, h: 844 });
    const { panels } = fx;
    const avoid = createAvoidRects(fx.doc);
    fx.ro.fire(panels);
    assert.equal(avoid.get().length, 3);
    const ins = getFrameInsets();
    closeTo(ins.bottom, (844 - 620) / 844, 'bottom inset ends above the deck controls');
    assert.equal(ins.top, 0);
    // Each corner alone claims 156/390 = 0.40 of its side; setFrameInsets clamps 0.30 a side and
    // 0.45 left+right together, so both land at 0.225.
    closeTo(frameInsetsFromRects(rects, 390, 844).left, 156 / 390, 'raw left claim');
    closeTo(frameInsetsFromRects(rects, 390, 844).right, 156 / 390, 'raw right claim');
    closeTo(ins.left, 0.225, 'clamped left inset');
    closeTo(ins.right, 0.225, 'clamped right inset');
    assert.ok(ins.left + ins.right <= 0.45 + 1e-9, 'left+right never exceed the frame cap');
  } finally {
    setFrameInsets(saved);
  }
});

test('an invalidation re-reads once in the clean-layout pass and a resize updates the cached viewport without reading rects', () => {
  const saved = { ...getFrameInsets() };
  try {
    setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
    const bottomRect = { left: 480, top: 700, width: 320, height: 140 };
    const fx = geometryFixture([bottomRect], { w: 1280, h: 864 });
    const { stats, panels } = fx;
    const avoid = createAvoidRects(fx.doc);
    fx.ro.fire(panels);
    closeTo(getFrameInsets().bottom, (864 - 700) / 864, 'initial bottom inset');
    assert.equal(stats.rectReads, 1);

    // The bottom panel grows upward: the asking get() still returns the old rows and insets until
    // the geometry owner's clean-layout pass re-reads the dirty plate.
    bottomRect.top = 620;
    bottomRect.height = 224;
    invalidateAvoidRects(fx.doc);
    assert.equal(stats.rectReads, 1, 'no rectangle is read inside the invalidation');
    const rows = avoid.get();
    assert.equal(rows[0].h, 140, 'the cached row is unchanged before the pass');
    closeTo(getFrameInsets().bottom, (864 - 700) / 864, 'no mid-frame inset change');
    for (const fn of fx.queue.splice(0)) fn();
    closeTo(getFrameInsets().bottom, (864 - 620) / 864, 'the clean-layout pass republishes the bottom band');
    assert.equal(stats.rectReads, 2, 'one batched re-read, not one per get');
    assert.equal(avoid.get()[0].h, 224);
    avoid.get(); avoid.get();
    assert.equal(stats.rectReads, 2, 'steady gets reuse the cached rows');

    // A viewport resize updates the cached viewport on the event and republishes from cached rects;
    // the new panel layout is measured only in the deferred clean-layout pass.
    bottomRect.top = 540;
    bottomRect.height = 164;
    fx.doc._setViewport(1280, 720);
    stats.viewportReads = 0;
    fx.doc._fireResize();
    assert.equal(stats.viewportReads, 2, 'resize reads innerWidth and innerHeight once');
    assert.equal(stats.rectReads, 2, 'resize itself forces no rectangle read');
    for (const fn of fx.queue.splice(0)) fn();
    assert.equal(stats.rectReads, 3, 'the deferred pass re-reads the moved panel once');
    assert.equal(stats.viewportReads, 2, 'no viewport measurement in the pass or frame');
    closeTo(getFrameInsets().bottom, (720 - 540) / 720, 'resize republishes against the new viewport');
    assert.equal(avoid.get()[0].h, 164);
  } finally {
    setFrameInsets(saved);
  }
});

test('uninstalling the HUD geometry leaves readers with an empty cache and no DOM fallback', () => {
  const fx = geometryFixture([{ left: 0, top: 0, width: 100, height: 40 }], { w: 800, h: 600 });
  const { stats, panels } = fx;
  fx.ro.fire(panels);
  const avoid = createAvoidRects(fx.doc);
  assert.equal(avoid.get().length, 1);
  setHudGeometry(fx.doc, null);
  assert.deepEqual(avoid.get(), [], 'no geometry owner: no DOM reads, no fallback sweep');
  const reads = stats.rectReads;
  const queries = stats.queries;
  for (let i = 0; i < 5; i += 1) avoid.get();
  assert.equal(stats.rectReads, reads);
  assert.equal(stats.queries, queries);
});
