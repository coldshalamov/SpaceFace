import assert from 'node:assert/strict';
import { test } from 'node:test';

import { syncScrollExtent } from '../src/ui/orrery/scrollExtent.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function mountScroller(doc) {
  const host = doc.createElement('div');
  const element = doc.createElement('div');
  host.appendChild(element);
  element.ownerDocument = doc;
  element.querySelector = () => element.children.find((child) => child.classList.contains('orr-extent')) ?? null;
  const layout = { height: 240, content: 720, rect: { top: 100, bottom: 340, left: 20, right: 420 } };
  const reads = { scroll: 0, client: 0, bounds: 0 };
  Object.defineProperties(element, {
    scrollHeight: { get() { reads.scroll++; return layout.content; } },
    clientHeight: { get() { reads.client++; return layout.height; } },
  });
  element.getBoundingClientRect = () => { reads.bounds++; return layout.rect; };
  element.scrollTop = 0;
  return { element, layout, reads };
}

function cue(element) {
  const rail = element.firstChild.style;
  const foot = element.nextElementSibling.style;
  return {
    overflow: element.getAttribute('data-overflow'),
    end: element.dataset.extEnd,
    thumbTop: rail['--orr-ext-top'],
    thumbHeight: rail['--orr-ext-h'],
    left: foot.left,
    top: foot.top,
  };
}

test('sync paints at once, one watch per scroller re-seats the cue each frame until it holds, scroll and resize paint at once', (t) => {
  const callbacks = [];
  const resize = new Map();
  const globals = {
    getComputedStyle: (element) => ({ position: element.style.position || 'static' }),
    requestAnimationFrame: (callback) => callbacks.push(callback),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(element) { resize.set(element, this.callback); }
    },
    innerWidth: 1440,
    innerHeight: 900,
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const flush = () => { for (const callback of callbacks.splice(0)) callback(); };
  const doc = fakeDom();
  const { element, layout, reads } = mountScroller(doc);
  element.isConnected = true;
  const drain = () => {
    let frames = 0;
    while (callbacks.length && frames < 400) { flush(); frames++; }
    return frames;
  };

  for (let sync = 0; sync < 24; sync++) syncScrollExtent(element);
  assert.deepEqual(reads, { scroll: 24, client: 24, bounds: 24 }, 'sync still measures and paints immediately');
  assert.equal(callbacks.length, 1, 'repeated syncs share one watch per scroller');
  assert.deepEqual(cue(element), {
    overflow: '1', end: '0', thumbTop: '0px', thumbHeight: '80px', left: '328px', top: '314px',
  });

  // a sheet still sliding in: the next frame's geometry re-seats the cue with no new sync
  layout.height = 300;
  layout.rect = { top: 100, bottom: 400, left: 20, right: 430 };
  flush();
  assert.deepEqual(reads, { scroll: 25, client: 25, bounds: 25 }, 'the watch reads the frame\'s layout once');
  assert.deepEqual(cue(element), {
    overflow: '1', end: '0', thumbTop: '0px', thumbHeight: '125px', left: '338px', top: '374px',
  });
  const held = drain();
  assert.equal(callbacks.length, 0, 'the watch ends once the seat has held');
  assert.ok(held > 1 && held < 300, `the watch ends after the seat holds, not at its frame cap (${held} frames)`);
  const settledBounds = reads.bounds;

  const second = mountScroller(doc);
  second.element.isConnected = true;
  syncScrollExtent(element);
  syncScrollExtent(second.element);
  assert.equal(callbacks.length, 2, 'the next frame schedules one callback for each scroller');
  flush();
  assert.equal(reads.bounds, settledBounds + 2);
  assert.equal(second.reads.bounds, 2);

  element.scrollTop = 420;
  for (const listener of element.listeners.scroll) listener();
  assert.equal(element.listeners.scroll.length, 1);
  assert.equal(cue(element).end, '1', 'scroll hides MORE immediately at the bottom');
  assert.equal(cue(element).thumbTop, '175px');

  layout.content = 306;
  resize.get(element)();
  assert.equal(cue(element).overflow, '0', 'resize removes the cue immediately when content fits');
  assert.equal(cue(element).thumbHeight, '0px');
  drain();
  assert.equal(callbacks.length, 0, 'every watch ends once nothing moves');

  element.checkVisibility = () => false;
  syncScrollExtent(element);
  assert.equal(drain(), 1, 'a screen that is not displayed is not measured frame after frame');
  element.checkVisibility = () => true;
  resize.get(element)();
  assert.equal(callbacks.length, 1, 'showing it resizes the scroller, and the watch starts again');
  drain();

  element.isConnected = false;
  syncScrollExtent(element);
  assert.equal(drain(), 1, 'a scroller that left the page stops its watch on the next frame');
});

test('mobile cue stays right unless it would occupy the primary footer control', (t) => {
  const globals = {
    getComputedStyle: (element) => ({ position: element.style.position || 'static' }),
    requestAnimationFrame: undefined,
    ResizeObserver: undefined,
    innerWidth: 390,
    innerHeight: 844,
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const doc = fakeDom();
  // the footer's primary control, when present, stands at the bottom-right (a phone's Launch seat)
  let control = null;
  doc.elementsFromPoint = (x, y) => (control && x >= control.left && x <= control.right && y >= control.top && y <= control.bottom
    ? [{ matches: () => true }] : []);
  const { element, layout } = mountScroller(doc);
  layout.rect = { top: 100, bottom: 340, left: 12, right: 378 };
  syncScrollExtent(element);
  assert.equal(cue(element).left, '286px');
  // the cue seats flush on the fade rim, 26px above the scroller's bottom (scrollExtent.js, 2026-11-27)
  assert.equal(cue(element).top, '314px');
  layout.rect = { top: 510, bottom: 820, left: 12, right: 378 };
  syncScrollExtent(element);
  assert.equal(cue(element).left, '286px', 'nothing under the right seat: the cue stays right, off the lines\' starts');
  // the viewport floor only keeps the pill on screen (48px); a list that ends near the foot keeps its cue on its own rim
  assert.equal(cue(element).top, '794px', 'the cue sits on the list\'s own fade rim, not 98px up from the viewport floor');
  control = { left: 250, right: 390, top: 730, bottom: 800 };
  syncScrollExtent(element);
  assert.equal(cue(element).left, '26px', 'a control under the right seat sends the cue left');
  assert.equal(cue(element).top, '794px');
});

test('a zoomed screen seats the cue in its own zoomed pixels, not in viewport pixels', (t) => {
  const globals = {
    getComputedStyle: (element) => ({ position: element.style.position || 'static' }),
    requestAnimationFrame: undefined,
    ResizeObserver: undefined,
    innerWidth: 1920,
    innerHeight: 1080,
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const { element, layout } = mountScroller(fakeDom());
  layout.rect = { top: 335, bottom: 870, left: 307, right: 645 };
  syncScrollExtent(element);
  const flat = cue(element);
  // the Codex index at 1920x1080 sits inside a zoom:1.12 screen: the cue's own top/left are scaled by it
  element.nextElementSibling.currentCSSZoom = 1.12;
  syncScrollExtent(element);
  const zoomed = cue(element);
  assert.ok(Math.abs(parseFloat(zoomed.top) * 1.12 - parseFloat(flat.top)) <= 1.2, `top ${zoomed.top} x 1.12 lands on ${flat.top}`);
  assert.ok(Math.abs(parseFloat(zoomed.left) * 1.12 - parseFloat(flat.left)) <= 1.2, `left ${zoomed.left} x 1.12 lands on ${flat.left}`);
});

function stubGlobals(t, globals) {
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
}

test('the cue seats where the list lands the moment an ancestor entrance finishes, not 700ms later', async (t) => {
  stubGlobals(t, {
    getComputedStyle: (element) => ({ position: element.style.position || 'static' }),
    requestAnimationFrame: undefined,
    ResizeObserver: undefined,
    innerWidth: 1280,
    innerHeight: 720,
  });
  const doc = fakeDom();
  const { element, layout } = mountScroller(doc);
  const host = element.parentNode;
  host.contains = (node) => node === host || node === element;
  doc.timeline = {};
  let land;
  const finished = new Promise((resolve) => { land = resolve; });
  const entrance = { playState: 'running', timeline: doc.timeline, finished,
    effect: { target: host, getTiming: () => ({ iterations: 1 }) } };
  const looping = { playState: 'running', timeline: doc.timeline, finished: new Promise(() => {}),
    effect: { target: host, getTiming: () => ({ iterations: Infinity }) } };
  doc.getAnimations = () => [entrance, looping];
  // mid-entrance the Codex ladder's column is half open: the first seat lands mid-list
  layout.rect = { top: 240, bottom: 411, left: 218, right: 424 };
  syncScrollExtent(element);
  assert.equal(cue(element).top, '385px');
  layout.rect = { top: 240, bottom: 582, left: 218, right: 424 };
  land();
  await finished;
  await Promise.resolve();
  assert.equal(cue(element).top, '556px', 'the cue sits at the open list\'s foot as soon as the entrance ends');
});

test('only a band standing under the list clamps its cue, not a sibling off to one side', (t) => {
  stubGlobals(t, {
    getComputedStyle: (element) => ({ position: element.style.position || 'static' }),
    requestAnimationFrame: undefined,
    ResizeObserver: undefined,
    innerWidth: 844,
    innerHeight: 390,
  });
  const doc = fakeDom();
  const { element, layout } = mountScroller(doc);
  layout.rect = { top: 133, bottom: 342, left: 170, right: 358 };
  syncScrollExtent(element);
  const plate = doc.createElement('div');
  element.parentNode.appendChild(plate);
  // the Codex dial plate at 844x390: lower than the list's top, but beside it, not under it
  plate.getBoundingClientRect = () => ({ top: 204, bottom: 342, left: 660, right: 798, width: 138, height: 138 });
  syncScrollExtent(element);
  assert.equal(cue(element).top, '316px', 'a plate beside the list leaves the cue at the list\'s foot (its rim, not a 98px viewport floor over the third-last row)');
  plate.getBoundingClientRect = () => ({ top: 300, bottom: 342, left: 170, right: 358, width: 188, height: 42 });
  syncScrollExtent(element);
  assert.equal(cue(element).top, '274px', 'a band under the list still lifts the cue above it');
});
