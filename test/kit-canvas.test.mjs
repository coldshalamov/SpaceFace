import test from 'node:test';
import assert from 'node:assert/strict';
import { fitCanvas, menuBackingRatio, backingRatio, BACKING_RATIO_MAX } from '../src/ui/kit/canvas.js';

function fakeCanvas() {
  const writes = [];
  return {
    writes, width: 300, height: 150,
    set width(v) { writes.push(['w', v]); this._w = v; },
    get width() { return this._w; },
    set height(v) { writes.push(['h', v]); this._h = v; },
    get height() { return this._h; },
    _w: 300, _h: 150,
  };
}
function fakeCtx() {
  const sets = [];
  return { sets, setTransform(...args) { sets.push(args); } };
}
function at(dpr, run) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'devicePixelRatio');
  const before = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = dpr;
  try { return run(); } finally {
    if (had) globalThis.devicePixelRatio = before; else delete globalThis.devicePixelRatio;
  }
}

test('a canvas is backed at the display pixel ratio and drawn in CSS pixels', () => {
  const canvas = fakeCanvas(), ctx = fakeCtx();
  const box = at(2, () => fitCanvas(canvas, 1728.4, 466.6, ctx));
  assert.deepEqual(box, { width: 1728, height: 467, ratio: 2 });
  assert.equal(canvas.width, 3456, 'backing store is CSS size x device pixel ratio');
  assert.equal(canvas.height, 934);
  assert.deepEqual(ctx.sets, [[2, 0, 0, 2, 0, 0]], 'the context is scaled so the caller draws in CSS pixels');
});

test('the backing ratio is capped, and a host without one backs at 1', () => {
  at(3, () => assert.equal(backingRatio(), BACKING_RATIO_MAX));
  at(1.5, () => assert.equal(backingRatio(), 1.5));
  assert.equal(backingRatio(), 1, 'node has no devicePixelRatio');
  const canvas = fakeCanvas();
  at(1, () => fitCanvas(canvas, 1280, 720));
  assert.equal(canvas.width, 1280);
  assert.equal(canvas.height, 720);
});

test('an unchanged size does not clear the canvas, a changed one rewrites only what moved', () => {
  const canvas = fakeCanvas(), ctx = fakeCtx();
  at(2, () => fitCanvas(canvas, 1000, 600, ctx));
  canvas.writes.length = 0;
  at(2, () => fitCanvas(canvas, 1000, 600, ctx));
  assert.deepEqual(canvas.writes, [], 'assigning canvas.width clears the canvas, so an unchanged box writes nothing');
  assert.equal(ctx.sets.length, 2, 'the CSS-pixel transform is restated every call: a frame may reset it');
  at(2, () => fitCanvas(canvas, 1000.4, 620, ctx));
  assert.deepEqual(canvas.writes, [['h', 1240]], 'only the height changed, so only the height is rewritten');
});

test('menu ink doubles at laptop size without changing layout, position or live HUD resolution', () => {
  const canvas = fakeCanvas(), ctx = fakeCtx();
  at(1, () => {
    const box = fitCanvas(canvas, 1280, 720, ctx, menuBackingRatio);
    assert.deepEqual(box, { width: 1280, height: 720, ratio: 2 });
    assert.deepEqual([canvas.width, canvas.height], [2560, 1440]);
    assert.deepEqual(ctx.sets[0], [2, 0, 0, 2, 0, 0]);
    fitCanvas(canvas, 1280, 720, ctx, menuBackingRatio);
    assert.equal(canvas.writes.length, 2);
    assert.equal(backingRatio(), 1);
    const wide = menuBackingRatio(1920, 1080);
    assert.ok(wide > 1 && wide < 2 && wide * wide * 1920 * 1080 <= 4096001);
    assert.equal(menuBackingRatio(3840, 2160), 1);
  });
  at(1.5, () => assert.equal(menuBackingRatio(1920, 1080), 1.5));
  at(3, () => assert.equal(menuBackingRatio(1920, 1080), 2));
});
