import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearSpeedLineRgbaCacheForTests,
  fillSpeedLineStreak,
  placeSpeedLine,
  speedLineFlow,
  quantizeSpeedLineAlpha,
  speedLineRgba,
} from '../src/render/speedLineStrokeCache.js';

test('rgba strings are reused for the same quantized color', () => {
  clearSpeedLineRgbaCacheForTests();
  const a = speedLineRgba(160, 205, 255, 0.4196);
  const b = speedLineRgba(160, 205, 255, 0.4205);
  assert.equal(a, b);
  assert.equal(speedLineRgba(160, 205, 255, 107 / 255), a);
  assert.equal(a.startsWith('rgba(160,205,255,'), true);
  assert.notEqual(speedLineRgba(160, 205, 255, 0.8), a);
});

test('alpha quantization is stable at the 0/1 edges', () => {
  assert.equal(quantizeSpeedLineAlpha(0), 0);
  assert.equal(quantizeSpeedLineAlpha(-1), 0);
  assert.equal(quantizeSpeedLineAlpha(1), 255);
  assert.equal(quantizeSpeedLineAlpha(2), 255);
});

test('recycle mutates the same streak object instead of allocating a replacement', () => {
  const streak = { uv: 1, spawnU: 1, p: 2, v: 3, len: 4, b: 5, w: 6 };
  let n = 0;
  const rng = () => {
    n += 1;
    return 0.25;
  };
  const recycled = fillSpeedLineStreak(streak, true, 400, 1280, 800, rng);
  assert.equal(recycled, streak);
  assert.equal(streak.uv, streak.spawnU);
  assert.ok(streak.uv < 0);
  assert.ok(n >= 5);
});

test('overhead streaks follow the sky sliding past in the current camera, including a quarter turn', () => {
  const e = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 5811, 220, 8319, 1];
  const camera = { matrixWorldInverse: { elements: e } };
  const flow = {};
  assert.equal(speedLineFlow(camera, 45, 0, false, flow), flow);
  assert.equal(flow.x, -1);
  assert.equal(flow.y, 0);
  e[0] = e[9] = 0; e[1] = e[8] = 1;
  speedLineFlow(camera, 45, 0, false, flow);
  assert.equal(flow.y, 1);
  const stroke = { p: -13, uv: -37 };
  assert.ok(placeSpeedLine(stroke, flow, 400, 320, 180, 0));
  assert.equal(stroke.advance, -37);
  assert.equal(stroke.cross, -13);
});

test('chase particles part in forward flight and slip together in a sideways dodge', () => {
  const camera = { matrixWorldInverse: { elements: [1,0,0,0,0,1,0,0,0,0,1,0] } };
  const flow = speedLineFlow(camera, 0, -400, true, {});
  assert.equal(flow.depth, 1);
  const a = { p: -80, elevation: 0.25, uv: 35 };
  const b = { ...a, p: 80 };
  for (const s of [a, b]) assert.ok(placeSpeedLine(s, flow, 480, 480, 270, 400));
  assert.ok(a.axisX < 0 && b.axisX > 0);
  assert.equal(a.axisY, b.axisY);
  assert.ok(Math.abs(a.cross) < 1e-5);
  speedLineFlow(camera, 200, 0, true, flow);
  for (const s of [a, b]) {
    assert.ok(placeSpeedLine(s, flow, 480, 480, 270, 400));
    assert.equal(s.axisX, -1);
  }
});
