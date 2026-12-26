// G16-04 — floating words merge, cap at four by priority, and seat clear of the HUD rects.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FT_MAX_LIVE, FT_PRIORITY, FT_YIELD_OPACITY, floatPriority, parseFloatWord, formatFloatWord,
  mergeFloatWord, findMergeTarget, pickEvictee, seatOutOfRects,
} from '../src/ui/floatingTextRules.js';

test('same word merges: figures sum, plain words count', () => {
  const a = parseFloatWord('+12 SHUNTED');
  mergeFloatWord(a, parseFloatWord('+256 SHUNTED'));
  assert.equal(formatFloatWord(a), '+268 SHUNTED');
  const f = parseFloatWord('FRIENDLY FIRE');
  for (let i = 0; i < 3; i++) mergeFloatWord(f, parseFloatWord('FRIENDLY FIRE'));
  assert.equal(formatFloatWord(f), 'FRIENDLY FIRE ×4');
  assert.equal(parseFloatWord('FRIENDLY FIRE ×4').count, 4);
  assert.equal(parseFloatWord('37'), null, 'a bare damage number never merges');
});

test('merge needs the same word within 1.5 s and 220 px', () => {
  const items = [{ key: 'SHUNTED', x: 100, y: 100, born: 10 }, { key: 'PRESSED', x: 100, y: 100, born: 10 }];
  assert.equal(findMergeTarget(items, 'SHUNTED', 200, 100, 11), 0);
  assert.equal(findMergeTarget(items, 'SHUNTED', 400, 100, 11), -1, 'too far');
  assert.equal(findMergeTarget(items, 'SHUNTED', 120, 100, 11.6), -1, 'too late');
  assert.equal(findMergeTarget(items, 'CAROMED', 100, 100, 10.5), -1, 'different word');
});

test('cap of four: lowest priority, then oldest, gives way; outranked newcomer is dropped', () => {
  assert.equal(FT_MAX_LIVE, 4);
  const items = [
    { priority: FT_PRIORITY.earned, born: 1 }, { priority: FT_PRIORITY.damage, born: 3 },
    { priority: FT_PRIORITY.damage, born: 2 }, { priority: FT_PRIORITY.status, born: 0 },
  ];
  assert.equal(pickEvictee(items.slice(0, 3), 0), -2, 'room below the cap');
  assert.equal(pickEvictee(items, FT_PRIORITY.damage), 2, 'oldest damage number yields');
  assert.equal(pickEvictee(items, FT_PRIORITY.earned), 2);
  const high = items.map((i) => ({ ...i, priority: FT_PRIORITY.earned }));
  assert.equal(pickEvictee(high, FT_PRIORITY.damage), -1, 'a damage number cannot evict earned words');
});

test('priorities: damage < status < earned', () => {
  assert.equal(floatPriority('sf-ft--hull'), FT_PRIORITY.damage);
  assert.equal(floatPriority('sf-ft--kill'), FT_PRIORITY.status);
  assert.equal(floatPriority('sf-ft--bounty'), FT_PRIORITY.earned);
  assert.equal(floatPriority('x', { earned: true }), FT_PRIORITY.earned);
});

test('a label under a panel slides clear; with no seat it fades to 35%', () => {
  const bounds = { w: 1280, h: 720 };
  const panel = { x: 0, y: 0, w: 300, h: 120 };
  const box = { x: 40, y: 60, w: 120, h: 24 };
  const seat = seatOutOfRects(box, [panel], bounds);
  assert.equal(seat.fade, 1);
  assert.ok(seat.y >= 124 || seat.x >= 304, 'moved out of the panel');
  assert.equal(seatOutOfRects({ x: 600, y: 300, w: 80, h: 20 }, [panel], bounds).fade, 1);
  const wall = { x: 0, y: 0, w: 1280, h: 720 };
  const none = seatOutOfRects(box, [wall], bounds);
  assert.equal(none.fade, FT_YIELD_OPACITY);
  assert.deepEqual([none.x, none.y], [box.x, box.y]);
});

test('a label under the centre countdown column moves aside', () => {
  const column = { x: 540, y: 20, w: 200, h: 160 };
  const seat = seatOutOfRects({ x: 560, y: 100, w: 150, h: 22 }, [column], { w: 1280, h: 720 });
  assert.equal(seat.fade, 1);
  const moved = { x: seat.x, y: seat.y, w: 150, h: 22 };
  assert.ok(moved.x + moved.w <= column.x || moved.x >= column.x + column.w || moved.y >= column.y + column.h || moved.y + moved.h <= column.y);
});

import { createFloatLedger } from '../src/ui/floatingTextRules.js';

test('ledger: merges across layers, caps at four, drops an outranked newcomer', () => {
  let t = 0;
  const L = createFloatLedger({ now: () => t });
  const a = L.admit({ text: '+12 SHUNTED', x: 100, y: 100, priority: 2 });
  assert.equal(a.action, 'new');
  let shown = '';
  a.entry.refresh = (s) => { shown = s; };
  t = 0.4;
  const m = L.admit({ text: '+256 SHUNTED', x: 160, y: 90, priority: 2 });
  assert.equal(m.action, 'merged');
  assert.equal(shown, '+268 SHUNTED');
  assert.equal(L.live.length, 1);
  for (const w of ['PRESSED', 'CAROMED', 'COLLATERAL']) assert.equal(L.admit({ text: w, x: 900, y: 500, priority: 2 }).action, 'new');
  assert.equal(L.live.length, 4);
  assert.equal(L.admit({ text: '41', x: 0, y: 0, priority: 0 }).action, 'dropped');
  let evicted = false;
  L.live[0].evict = () => { evicted = true; };
  const n = L.admit({ text: 'BANKED', x: 50, y: 700, priority: 2 });
  assert.equal(n.action, 'new');
  assert.equal(L.live.length, 4);
  assert.ok(evicted, "oldest earned word gave up its seat");
  t = 5;
  assert.equal(L.admit({ text: '+3 SHUNTED', x: 100, y: 100, priority: 2 }).action, 'new', 'window elapsed: no merge');
});

import { AVOID_SELECTORS, createAvoidRects, invalidateAvoidRects, seatBelowColumn, setHudGeometry, visibleRects } from '../src/ui/hudAvoidRects.js';
import { createHudGeometry } from '../src/ui/hudGeometry.js';

test('class-up plate seats just below the Swarm centre column, or stays put with no column', () => {
  const col = visibleRects([{ left: 330, top: 10, width: 180, height: 40 }, { left: 300, top: 50, width: 240, height: 70 }]);
  assert.equal(seatBelowColumn(col), 130);
  assert.equal(seatBelowColumn([]), null);
  assert.equal(visibleRects([{ left: 0, top: 0, width: 0, height: 20 }]).length, 0);
});

function fakeObserver() {
  return {
    observed: new Set(),
    make(cb) { this.callback = cb; return this; },
    observe(el) { this.observed.add(el); },
    unobserve(el) { this.observed.delete(el); },
    disconnect() { this.observed.clear(); },
    fire(els) { this.callback(els.map((target) => ({ target }))); },
  };
}

function geometryDoc(list, stats) {
  const queue = [];
  const resizeHandlers = [];
  const view = {
    performance: { now: () => 0 },
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener(name, fn) { if (name === 'resize') resizeHandlers.push(fn); },
    setTimeout(fn) { queue.push(fn); return 1; },
  };
  const doc = {
    defaultView: view,
    documentElement: { clientWidth: 1280, clientHeight: 720 },
    querySelectorAll(selector) {
      stats.queries += 1;
      stats.queried.push(selector);
      if (selector === '.round,.toast') return list.filter((el) => el.set === 'base');
      // 541ab64020: plates are found one selector at a time, so answer singles too.
      if (selector === '.round') return list.filter((el) => el.order === 1);
      if (selector === '.toast') return list.filter((el) => el.order === 3);
      if (selector === '.pad') return list.filter((el) => el.set === 'pad');
      if (selector === '.obs') return list.slice();
      return [];
    },
    _fireResize() { for (const fn of resizeHandlers) fn(); },
    _queue: queue,
  };
  return doc;
}

function obstacle(order, stats, left = order, set = 'base') {
  let current = { left, top: 0, width: 80, height: 24 };
  return {
    order,
    set,
    hidden: false,
    isConnected: true,
    parentElement: null,
    hasAttribute: () => false,
    closest: () => null,
    setLeft(next) { current = { ...current, left: next }; },
    getBoundingClientRect() { stats.reads += 1; return { ...current }; },
    compareDocumentPosition(other) { return this.order < other.order ? 4 : 2; },
  };
}

test('HUD obstacles share one geometry cache and keep consumer exclusions, extra blockers, and invalidation timing', () => {
  const stats = { reads: 0, queries: 0, queried: [] };
  const round = obstacle(1, stats);
  const pad = obstacle(2, stats, 2, 'pad');
  const toast = obstacle(3, stats);
  const list = [round, pad, toast];
  const doc = geometryDoc(list, stats);
  const ro = fakeObserver();
  const geometry = createHudGeometry({
    doc,
    avoidSelectors: ['.round', '.toast'],
    makeObserver: (cb) => ro.make(cb),
    defer: (fn) => doc._queue.push(fn),
    onChange: () => {},
  });
  setHudGeometry(doc, geometry);
  const floating = createAvoidRects(doc, { exclude: (el) => el === toast });
  const boss = createAvoidRects(doc, { extraSelectors: ['.pad'] });
  const phone = createAvoidRects(doc);
  assert.deepEqual(stats.queried, ['.round', '.toast', '.pad'], 'each selector set resolves once, one selector at a time (541ab64020)');
  assert.equal(stats.reads, 0, 'resolving selector sets measures nothing');
  ro.fire(Array.from(ro.observed));
  assert.equal(stats.reads, 3, 'each obstacle is measured once through the shared observer cache');
  const positions = (reader) => reader.get().map(({ x }) => x);
  assert.deepEqual(positions(floating), [1]);
  assert.deepEqual(positions(boss), [1, 2, 3]);
  assert.deepEqual(positions(phone), [1, 3]);
  const reads = stats.reads;
  const queries = stats.queries;
  for (let i = 0; i < 10; i += 1) { floating.get(); boss.get(); phone.get(); }
  assert.equal(stats.reads, reads, 'every reader draws from the one cache');
  assert.equal(stats.queries, queries);

  toast.hidden = true;
  invalidateAvoidRects(doc);
  assert.equal(stats.reads, reads, 'invalidation reads no rect synchronously');
  assert.equal(stats.queries, queries, 'invalidation runs no selector query synchronously');
  for (const fn of doc._queue.splice(0)) fn();
  assert.equal(stats.queries, queries + 3, 'both selector sets re-resolve once on the clean-layout edge (base set is two single-selector queries)');
  assert.equal(stats.reads, reads + 3, 'one batched re-read of the avoid plates');
  assert.deepEqual(positions(phone), [1], 'the hidden toast leaves every reader');
  assert.deepEqual(positions(boss), [1, 2]);
  assert.deepEqual(positions(floating), [1]);

  // A resize re-resolves membership too: the pad blocker left the DOM.
  const readsBeforeResize = stats.reads;
  const queriesBeforeResize = stats.queries;
  list.splice(list.indexOf(pad), 1);
  doc._fireResize();
  assert.equal(stats.reads, readsBeforeResize, 'resize reads no rect synchronously');
  for (const fn of doc._queue.splice(0)) fn();
  assert.equal(stats.queries, queriesBeforeResize + 3, 'resize re-resolves the tracked selector sets');
  assert.equal(stats.reads, readsBeforeResize + 3, 'one clean-layout re-read of the surviving observed plates');
  assert.deepEqual(positions(boss), [1]);
  void geometry;
});

test('mounted HUD readers keep obstacle document order across desktop and phone overlay roots', () => {
  const stats = { reads: 0, queries: 0, queried: [] };
  const centre = obstacle(2, stats);
  const toast = obstacle(4, stats);
  const law = obstacle(6, stats);
  const alert = obstacle(7, stats);
  const stageItem = obstacle(8, stats);
  const pill = obstacle(9, stats);
  const phonePanel = obstacle(10, stats);
  const list = [centre, toast, law, alert, stageItem, pill];
  const doc = geometryDoc(list, stats);
  const ro = fakeObserver();
  const geometry = createHudGeometry({
    doc,
    avoidSelectors: '.obs',
    makeObserver: (cb) => ro.make(cb),
    defer: (fn) => doc._queue.push(fn),
    onChange: () => {},
  });
  setHudGeometry(doc, geometry);
  ro.fire(Array.from(ro.observed));
  const reader = createAvoidRects(doc);
  const positions = () => reader.get().map(({ x }) => x);
  assert.deepEqual(positions(), [2, 4, 6, 7, 8, 9]);
  assert.equal(stats.queries, 1, 'one resolution at mount');
  for (let i = 0; i < 10; i += 1) reader.get();
  assert.equal(stats.queries, 1, 'per-frame reads never query the DOM');
  assert.equal(stats.reads, 6, 'per-frame reads never measure the DOM');

  list.push(phonePanel);
  toast.hidden = true;
  law.setLeft(9.5);
  invalidateAvoidRects(doc);
  for (const fn of doc._queue.splice(0)) fn();
  assert.deepEqual(positions(), [2, 9.5, 7, 8, 9, 10]);
  assert.equal(stats.queries, 2, 'the phone overlay joins on the next resolution edge');
  assert.ok(ro.observed.has(phonePanel), 'the new overlay plate is observed by the geometry cache');
  void geometry;
});

test('a burst of HUD layout invalidations costs no DOM read until one batched clean-layout pass', () => {
  const stats = { reads: 0, queries: 0, queried: [] };
  const el = obstacle(1, stats, 5, 'obs');
  const doc = geometryDoc([el], stats);
  const ro = fakeObserver();
  const geometry = createHudGeometry({
    doc,
    avoidSelectors: '.obs',
    makeObserver: (cb) => ro.make(cb),
    defer: (fn) => doc._queue.push(fn),
    onChange: () => {},
  });
  setHudGeometry(doc, geometry);
  ro.fire(Array.from(ro.observed));
  const reader = createAvoidRects(doc);
  assert.equal(reader.get()[0].x, 5);
  assert.equal(stats.reads, 1);
  assert.equal(stats.queries, 1);
  for (let frame = 1; frame <= 8; frame += 1) {
    invalidateAvoidRects(doc);
    assert.equal(reader.get()[0].x, 5, 'cached rows stay served while the pass is queued');
  }
  assert.equal(stats.reads, 1, 'eight invalidated frames read nothing synchronously');
  assert.equal(stats.queries, 1, 'the burst coalesces into one queued resolution');
  for (const fn of doc._queue.splice(0)) fn();
  assert.equal(stats.reads, 2, 'one batched clean-layout read after the burst');
  assert.equal(stats.queries, 2, 'one selector re-resolution after the burst');
  el.setLeft(9);
  invalidateAvoidRects(doc);
  for (const fn of doc._queue.splice(0)) fn();
  assert.equal(reader.get()[0].x, 9, 'the next pass publishes the moved plate');
});

test('the default avoid selector list still reserves the station nameplate seat', () => {
  assert.ok(AVOID_SELECTORS.includes('.sf-discovery-plate'),
    'the discovery plate is a reserved seat for world labels');
});
