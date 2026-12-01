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
  AFTER_LAYOUT_BUDGET_MS, afterLayout, createAvoidRects, refreshDueAvoidRects,
} from '../src/ui/hudAvoidRects.js';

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
