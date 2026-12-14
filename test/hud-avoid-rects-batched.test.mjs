// HUD-HITCH-1: the HUD avoid rects are measured in ONE batched pass at the top of the frame.
//
// SWARM-15-LOOK-1 booked seven long frames to hudAvoidRects.ResizeObserverCallback (worst 91.8 ms):
// the observer entry itself swept the HUD and moved the receipt lane, so the browser laid the page
// out a second time before paint. The observer may only tag the rects dirty now; the next frame's
// read point measures every dirty rectangle in a single pass, readers before writers, and every
// later get() in that frame is free. These tests use a fake document and a fake ResizeObserver —
// this repo has no jsdom.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AFTER_LAYOUT_BUDGET_MS, afterLayout, createAvoidRects, frameInsetsFromRects,
  invalidateAvoidRects, refreshDueAvoidRects,
} from '../src/ui/hudAvoidRects.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';

class FakeResizeObserver {
  static all = [];
  constructor(callback) { this.callback = callback; this.targets = new Set(); FakeResizeObserver.all.push(this); }
  observe(el) { this.targets.add(el); }
  unobserve(el) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
  fire(entries) { this.callback(entries); }
}

function panel(order, stats) {
  return {
    order,
    hidden: false,
    isConnected: true,
    parentElement: null,
    width: 90,
    height: 24,
    hasAttribute: () => false,
    getBoundingClientRect() {
      stats.rectReads += 1;
      return { left: order * 10, top: 0, width: this.width, height: this.height };
    },
    compareDocumentPosition(other) { return other.order > order ? 4 : 2; },
  };
}

function fakeDoc(panels, stats, clock) {
  const hud = {
    querySelectorAll(selector) {
      stats.queries += 1;
      return String(selector).includes('.sf-sj__col') ? [] : panels;
    },
  };
  const uiRoot = { querySelectorAll: () => [], childElementCount: 0 };
  return {
    defaultView: {
      ResizeObserver: FakeResizeObserver,
      performance: { now: () => clock.t },
      addEventListener() {},
      setTimeout: (fn) => setTimeout(fn, 0),
    },
    getElementById: (id) => (id === 'hud' ? hud : id === 'ui-root' ? uiRoot : null),
    querySelectorAll: () => [],
  };
}

test('N panel size changes in a frame cause one batched read pass, not N', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const panels = Array.from({ length: 6 }, (_, i) => panel(i + 1, stats));
  const doc = fakeDoc(panels, stats, clock);
  const avoid = createAvoidRects(doc);

  refreshDueAvoidRects(doc);                       // frame 0: the UI frame owns the read point
  assert.equal(avoid.get().length, 6);             // first read is direct
  const observer = FakeResizeObserver.all.find((o) => o.targets.size > 0);
  assert.ok(observer, 'the avoid panels are observed');
  assert.equal(observer.targets.size, panels.length, 'exactly the measured panels are observed');
  assert.ok(!observer.targets.has(doc) && !observer.targets.has(doc.body), 'no document/sentinel watch');

  // The first delivery reports the size already on screen: it is not a change.
  observer.fire(panels.map((p) => ({ target: p, contentRect: { width: 90, height: 24 } })));

  // Six panels change size in the same frame, delivered as six separate notifications.
  const readsBefore = stats.rectReads;
  const queriesBefore = stats.queries;
  for (let i = 0; i < panels.length; i += 1) {
    observer.fire([{ target: panels[i], contentRect: { width: 90 + i + 1, height: 24 } }]);
  }
  assert.equal(stats.rectReads, readsBefore, 'no rectangle is read inside an observer callback');
  assert.equal(stats.queries, queriesBefore, 'no selector query inside an observer callback');

  // Frame 1: the label system asks for rects. The read is queued, never taken mid-frame.
  clock.t = 1000;
  refreshDueAvoidRects(doc);
  const readsAtFrameOne = stats.rectReads;
  avoid.get();
  avoid.get();
  assert.equal(stats.rectReads, readsAtFrameOne, 'the frame that asks measures nothing');

  // Frame 2: one batched pass reads every panel exactly once.
  clock.t = 1016;
  refreshDueAvoidRects(doc);
  assert.equal(stats.rectReads - readsAtFrameOne, panels.length,
    'six size changes cost six rectangle reads in one pass, not six passes');
  for (let i = 0; i < 8; i += 1) avoid.get();
  assert.equal(stats.rectReads - readsAtFrameOne, panels.length, 'later gets in the frame reuse the pass');
});

test('one pass reads every rectangle before any writer touches the DOM', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const panels = [panel(1, stats)];
  const doc = fakeDoc(panels, stats, clock);
  const order = [];
  refreshDueAvoidRects(doc);                       // mark the document as framed

  // Writers are asked first, readers second: the batch still reads before it writes.
  afterLayout(doc, () => { order.push('write'); }, { writes: true });
  afterLayout(doc, () => { panels[0].getBoundingClientRect(); order.push('read'); });
  stats.rectReads = 0;
  refreshDueAvoidRects(doc);

  assert.deepEqual(order, ['read', 'write']);
  assert.equal(stats.rectReads, 1, 'the reader measured once, before the writer moved anything');
});

// --- Frame-insets publish (fh2-feel-frame-05): the HUD snapshot tells the camera where it sits.

function rectPanel(order, stats, rect) {
  return {
    order,
    hidden: false,
    isConnected: true,
    parentElement: null,
    hasAttribute: () => false,
    getBoundingClientRect() {
      stats.rectReads += 1;
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    compareDocumentPosition(other) { return other.order > order ? 4 : 2; },
  };
}

function insetDoc(panels, stats, clock, viewport, framed) {
  const resizeHandlers = [];
  const view = {
    performance: { now: () => clock.t },
    addEventListener: (_event, fn) => { resizeHandlers.push(fn); },
    setTimeout: (fn) => setTimeout(fn, 0),
    innerWidth: viewport.w,
    innerHeight: viewport.h,
  };
  if (framed) view.ResizeObserver = FakeResizeObserver;
  const hud = {
    querySelectorAll(selector) {
      stats.queries += 1;
      return String(selector).includes('.sf-sj__col') ? [] : panels;
    },
  };
  const uiRoot = { querySelectorAll: () => [], childElementCount: 0 };
  const doc = {
    defaultView: view,
    documentElement: { clientWidth: viewport.w, clientHeight: viewport.h },
    getElementById: (id) => (id === 'hud' ? hud : id === 'ui-root' ? uiRoot : null),
    querySelectorAll: () => [],
    _setViewport(w, h) {
      view.innerWidth = w; view.innerHeight = h;
      doc.documentElement.clientWidth = w; doc.documentElement.clientHeight = h;
    },
    _fireResize() { for (const fn of resizeHandlers) fn(); },
  };
  return doc;
}

const closeTo = (actual, expected, label) => assert.ok(
  Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`,
);

test('desktop panels publish top/bottom/left/right NDC insets from the measured rects', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const panels = [
    rectPanel(1, stats, { left: 440, top: 8, width: 400, height: 46 }),    // top banner
    rectPanel(2, stats, { left: 16, top: 180, width: 204, height: 170 }),  // left column
    rectPanel(3, stats, { left: 1060, top: 210, width: 204, height: 150 }), // right panel
    rectPanel(4, stats, { left: 480, top: 700, width: 320, height: 140 }), // bottom cluster
    rectPanel(5, stats, { left: 560, top: 380, width: 160, height: 80 }),  // floating middle: no band
  ];
  const doc = insetDoc(panels, stats, clock, { w: 1280, h: 864 }, false);
  const avoid = createAvoidRects(doc);

  assert.equal(avoid.get().length, 5, 'the live producer measured every panel');
  const ins = getFrameInsets();
  closeTo(ins.top, 54 / 864, 'top inset ends below the banner');
  closeTo(ins.bottom, (864 - 700) / 864, 'bottom inset ends above the bottom cluster');
  closeTo(ins.left, 220 / 1280, 'left inset ends right of the left column');
  closeTo(ins.right, 220 / 1280, 'right inset ends left of the right panel');

  // The pure band math agrees, and a panel floating in the middle claims no edge at all.
  assert.deepEqual(frameInsetsFromRects([{ x: 560, y: 380, w: 160, h: 80 }], 1280, 864),
    { top: 0, bottom: 0, left: 0, right: 0 });
  setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
});

test('the phone deck corners publish bottom and side bands, clamped so left+right fit', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const rects = [
    { left: 16, top: 620, width: 140, height: 180 },   // stick, bottom-left
    { left: 140, top: 700, width: 110, height: 100 },  // dock, bottom centre
    { left: 234, top: 620, width: 140, height: 180 },  // wheel, bottom-right
  ];
  const panels = rects.map((r, i) => rectPanel(i + 1, stats, r));
  const doc = insetDoc(panels, stats, clock, { w: 390, h: 844 }, false);
  const avoid = createAvoidRects(doc);

  avoid.get();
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
  setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
});

test('a framed refresh publishes once in the batched pass, and a resize republishes', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const bottomRect = { left: 480, top: 700, width: 320, height: 140 };
  const panels = [rectPanel(1, stats, bottomRect)];
  const doc = insetDoc(panels, stats, clock, { w: 1280, h: 864 }, true);
  let viewportReads = 0;
  for (const obj of [doc.documentElement, doc.defaultView]) {
    for (const key of (obj === doc.defaultView ? ['innerWidth', 'innerHeight'] : ['clientWidth', 'clientHeight'])) {
      let value = obj[key];
      Object.defineProperty(obj, key, {
        get() { viewportReads++; return value; }, set(next) { value = next; },
      });
    }
  }
  const avoid = createAvoidRects(doc);
  viewportReads = 0;

  refreshDueAvoidRects(doc); // the UI frame owns the read point
  avoid.get();               // first read is direct and publishes
  closeTo(getFrameInsets().bottom, (864 - 700) / 864, 'initial bottom inset');
  assert.equal(stats.rectReads, 1);

  // The bottom panel grows upward in the same frame as an invalidation: the asking get() still
  // returns the old rows and the old insets — the publish rides the frame's batched pass.
  bottomRect.top = 620;
  bottomRect.height = 224;
  invalidateAvoidRects(doc);
  clock.t = 600;
  avoid.get();
  closeTo(getFrameInsets().bottom, (864 - 700) / 864, 'no mid-frame publish');
  assert.equal(stats.rectReads, 1, 'no rectangle is read mid-frame');

  clock.t = 616;
  refreshDueAvoidRects(doc);
  closeTo(getFrameInsets().bottom, (864 - 620) / 864, 'batched pass publishes the new bottom band');
  assert.equal(stats.rectReads, 2, 'one batched read pass, not one per get');
  avoid.get(); avoid.get();
  assert.equal(stats.rectReads, 2, 'steady gets reuse the pass and publish nothing new');
  assert.equal(viewportReads, 0, 'no viewport measurement in the frame or in a dirty snapshot flush');

  // A viewport resize (the window shrinks to 720p, panel top follows) republishes on the next get.
  bottomRect.top = 540;
  bottomRect.height = 164;
  doc._setViewport(1280, 720);
  doc._fireResize();
  viewportReads = 0;
  avoid.get();
  assert.equal(viewportReads, 0, 'resize already supplied the new viewport before the first frame');
  closeTo(getFrameInsets().bottom, (720 - 540) / 720, 'resize republishes against the new viewport');
  assert.equal(stats.rectReads, 3);
  setFrameInsets({ top: 0, bottom: 0.14, left: 0, right: 0 });
});

test('a pass over its budget carries the rest to the next frame instead of looping', () => {
  FakeResizeObserver.all = [];
  const stats = { rectReads: 0, queries: 0 };
  const clock = { t: 0 };
  const doc = fakeDoc([panel(1, stats)], stats, clock);
  refreshDueAvoidRects(doc);

  const runs = [];
  const slow = (name) => () => { runs.push(name); clock.t += AFTER_LAYOUT_BUDGET_MS + 3; };
  afterLayout(doc, slow('first'));
  afterLayout(doc, slow('second'));

  refreshDueAvoidRects(doc);
  assert.deepEqual(runs, ['first'], 'the budget stops the pass after the job that spent it');
  clock.t += 16;
  refreshDueAvoidRects(doc);
  assert.deepEqual(runs, ['first', 'second'], 'the carried job rides the next frame, in order');
});
