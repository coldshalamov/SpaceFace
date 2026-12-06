// Rule: CSS owns the HUD layout and one geometry owner (hudGeometry.js) measures it where the browser has
// already laid out (a ResizeObserver callback, a task after paint). Per-frame HUD code reads that cache and
// never asks the DOM where a plate is or how tall its content is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHudGeometry } from '../src/ui/hudGeometry.js';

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
  assert.ok(/setAvoidRectReader\(\(el\) => geometry\.rect\(el\)\)/.test(src), 'the avoid-rect sweep is fed from the cache');
  void slice;
});

test('plate A grows, plate B (laid out after A) moves without resizing: the cached rect of B changes on the next trigger', async () => {
  const ro = fakeObserver();
  const g = createHudGeometry({ windowRef: null, makeObserver: (cb) => ro.make(cb), onChange: () => {} });
  const a = plate({ x: 0, y: 0, width: 300, height: 40 });
  const b = plate({ x: 0, y: 40, width: 300, height: 40 });
  g.rect(a.el); g.rect(b.el);
  ro.fire([a.el, b.el]);
  assert.equal(g.rect(b.el).top, 40);
  a.move({ x: 0, y: 0, width: 300, height: 100 }); // A grows; B is pushed down and keeps its size
  b.move({ x: 0, y: 100, width: 300, height: 40 });
  ro.fire([a.el]); // the observer only reports A
  assert.equal(g.rect(b.el).top, 100, 'every tracked plate is re-read on any trigger');
  g.note(b.el, { top: 140 });
  assert.equal(g.rect(b.el).top, 140, 'a placer that moves a plate records the rect it wrote');
  assert.equal(g.rect(b.el).bottom, 180);
});
