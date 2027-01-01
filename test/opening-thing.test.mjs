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

test('a sweep bends the forearm ahead of the hand without pulling its tip off target', () => {
  const input = { grains: 9216, arms: 9, time: 3, pxPerM: 4, mood: 'whole',
    hand: { x: 22.1, y: -8.3 }, hull: { x: 0, y: 0 } };
  const still = shape(createBody(), input);
  const fast = shape(createBody(), { ...input, hand: { ...input.hand, vx: 80 } });
  assert.deepEqual(fast.rope, input.hand);
  assert.deepEqual(fast.tips[0], input.hand);
  assert.ok(fast.spine[32 * 4] > still.spine[32 * 4]);
  assert.ok(fast.tips.every(tip => Math.hypot(tip.x, tip.y) <= 62));
});

test('the first moth crosses the beam and stays at the hull as the others arrive', () => {
  const b = createBody();
  const input = { grains: 60, arms: 0, time: 3, pxPerM: 12, mood: 'flood',
    hand: { x: 24, y: 0 }, hull: { x: 0, y: 0 } };
  shape(b, { ...input, age: 0 });
  assert.ok(b.data[0] > 24);
  shape(b, { ...input, age: .16 });
  assert.ok(Math.abs(b.data[0] - 12) < .2);
  shape(b, { ...input, age: 1.3, arms: 9, grains: 9216 });
  assert.ok(Math.hypot(b.data[0], b.data[1]) < 9);
  assert.equal(b.grade, 1);
  shape(b, { ...input, mood: 'scrap', grains: 12 });
  assert.equal(b.grade, 0);
  assert.equal(b.blue, 1);
});

test('the same count can belong to the climbing creature or the returning friend', () => {
  const b = createBody();
  const input = { grains: 320, arms: 5, time: 4, pxPerM: 6,
    hand: { x: 24, y: 12 }, hull: { x: 0, y: 0 } };
  shape(b, { ...input, mood: 'fading' });
  assert.deepEqual(b.centre, input.hull);
  assert.ok(b.grade > 0);
  shape(b, { ...input, mood: 'companion' });
  assert.deepEqual(b.centre, input.hand);
  assert.equal(b.grade, 0);
  assert.equal(b.blue, 1);
  shape(b, { ...input, mood: 'working', grains: 9216, arms: 9 });
  assert.equal(b.blue, 0);
  assert.equal(b.grade, 1);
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
