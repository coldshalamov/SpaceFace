// The moths grab the pointer, a whole arm holds a wall, then it fades to twelve.
// The pointer stays exactly under the hand, however fast the hand moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBody, shape } from '../src/render/opening/thing/shape.js';

function assertFiniteActive(body) {
  assert.ok(body.data.length >= body.count * 6);
  for (let i = 0; i < body.count * 6; i += 1) {
    assert.ok(Number.isFinite(body.data[i]));
  }
}

function assertTips(body, arms) {
  assert.equal(body.tips.length, arms);
  for (const tip of body.tips) {
    assert.deepEqual(Object.keys(tip).sort(), ['x', 'y']);
    assert.ok(Number.isFinite(tip.x));
    assert.ok(Number.isFinite(tip.y));
  }
}

test('a whole arm holds the wall it reached, pointer exact under a fast hand', () => {
  const body = createBody();
  const hand = { x: 3, y: 4, vx: 900, vy: -700 };
  const reach = [
    { x: -18, y: 6 },
    { x: 10, y: 14 },
    { x: 22, y: -10 },
    { x: -24, y: -14 },
    { x: 30, y: 18 },
    { x: -28, y: 20 },
    { x: 6, y: -26 },
    { x: 26, y: 4 },
    { x: -6, y: 29 },
  ];
  const returned = shape(body, {
    grains: 9216,
    arms: 9,
    mood: 'whole',
    hand,
    hull: { x: 0, y: 0 },
    reach,
    time: 2,
    pxPerM: 4,
  });
  assert.equal(returned, body);
  assert.equal(body.count, 9216);
  assert.equal(body.pointer.x, hand.x);
  assert.equal(body.pointer.y, hand.y);
  assert.ok(body.data instanceof Float32Array);
  assertFiniteActive(body);
  assertTips(body, 9);
  assert.deepEqual(body.tips[1], { x: 10, y: 14 });
});

test('moths grab the pointer, then it fades to twelve, on the same buffer', () => {
  const body = createBody();
  const hand = { x: 3, y: 4, vx: 900, vy: -700 };
  const base = { hand, hull: { x: 0, y: 0 }, reach: [], time: 2, pxPerM: 4 };
  shape(body, { ...base, grains: 9216, arms: 9, mood: 'whole' });
  const data = body.data;
  const stages = [
    ['scrap', 12, 0],
    ['moths', 60, 0],
    ['fed', 40, 1],
  ];
  for (const [mood, grains, arms] of stages) {
    const returned = shape(body, { ...base, grains, arms, mood });
    assert.equal(returned, body);
    assert.equal(body.data, data);
    assert.equal(body.count, grains);
    assert.equal(body.pointer.x, hand.x);
    assert.equal(body.pointer.y, hand.y);
    assertTips(body, arms);
    assertFiniteActive(body);
  }
});
