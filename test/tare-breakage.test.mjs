import test from 'node:test';
import assert from 'node:assert/strict';
import { createBreakage, MAKE } from '../src/features/tare/breakage.js';

const seeded = (s = 7) => () => (s = s * 16807 % 2147483647) / 2147483647;
const ball = (x, z, vx, vz, mass = 1.9, radius = 3) => ({ pos: { x, z }, vel: { x: vx, z: vz }, mass, radius });
const run = (w, b, n) => { for (let i = 0; i < n; i++) { b.pos.x += b.vel.x / 60; b.pos.z += b.vel.z / 60; w.strike(b); w.step(1 / 60); } };
const front = (w, x, y, z) => w.add({ make: 'front', x, y, z, half: [6.3, 3.5, 2] });

test('a slow bump leaves a dent and throws you back, a fast one goes through and costs you speed', () => {
  const w = createBreakage(seeded()), wall = front(w, 0, 0, 0);
  const slow = ball(0, 20, 0, -8);
  run(w, slow, 200);
  assert.equal(wall.at, null);
  assert.ok(slow.vel.z > 0 && wall.left < MAKE.front.take);
  const fast = ball(0, 20, 0, -40);
  run(w, fast, 60);
  assert.ok(wall.at !== null);
  assert.ok(fast.vel.z < 0 && fast.vel.z > -40, `came out at ${fast.vel.z}`);
  assert.ok(fast.pos.z < 0);
});

test('a door thrown level with you is yours', () => {
  const mine = [], w = createBreakage(seeded(), p => mine.push(p.name));
  front(w, 0, -2.4, 0);
  run(w, ball(0, 12, 0, -60), 40);
  assert.ok(mine.includes('door'));
});

test('cut the two hangers and the girder comes down through the walkways under it', () => {
  const w = createBreakage(seeded());
  const beam = w.add({ make: 'girder', x: 0, y: 8, z: 0, half: [31, 1.3, 1] });
  const pins = [-24, 24].map(x => w.add({ make: 'bay', x, y: 0, z: 0, half: [1, 2, 1] }));
  for (const p of pins) w.holds(p, beam);
  const under = [-1, 0, 1].map(i => front(w, i * 20, -25, 0));
  run(w, ball(-24, 10, 0, -50), 30);
  assert.ok(pins[0].at !== null && beam.at === null, 'one hanger is enough to keep it up');
  run(w, ball(24, 10, 0, -50), 30);
  assert.ok(pins[1].at !== null);
  for (let i = 0; i < 400; i++) w.step(1 / 60);
  assert.ok(beam.at !== null);
  assert.ok(under.some(t => t.at !== null), 'twenty tonnes fell on a walkway and nothing happened');
});

test('the worst second stays small: a big machine ploughs a whole wall, and the same throw gives the same wreck', () => {
  const wreck = () => {
    const w = createBreakage(seeded());
    for (let j = -9; j < 8; j++) for (let i = 0; i < 20; i++) front(w, i * 12.6, j * 7, 0);
    const b = ball(-20, 0, 120, 0, 190, 5);
    const took = [];
    let most = 0;
    for (let i = 0; i < 180; i++) {
      const t = performance.now();
      b.pos.x += b.vel.x / 60;
      w.strike(b);
      w.step(1 / 60);
      took.push(performance.now() - t);
      most = Math.max(most, w.pieces.length);
    }
    return { broke: w.things.filter(t => t.at !== null).length, most, worst: took.sort((x, y) => y - x)[3], mean: took.reduce((x, y) => x + y) / took.length, end: w.pieces.map(p => p.y.toFixed(6)).join() };
  };
  const a = wreck(), b = wreck();
  assert.ok(a.broke >= 12, `only ${a.broke} went`);
  assert.ok(a.most <= 160);
  assert.equal(a.end, b.end);
  console.log(`broke ${a.broke}, most pieces ${a.most}, fourth worst tick ${b.worst.toFixed(2)} ms, mean ${b.mean.toFixed(3)} ms`);
});
