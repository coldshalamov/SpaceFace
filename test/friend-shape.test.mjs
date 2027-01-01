// How the friend holds itself (src/render/friendShape.js): the sums, with no screen and no game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armPoint, createLimbs, foldNear, FRIEND, JOINTS, stepTrip, SWOOP, swoopPoint, tick, TRIP } from '../src/render/friendShape.js';

const at = (j, n, u, over = {}) => armPoint({ a: 0, b: 0 }, j, n, u, { reach: 62, gap: 14, spread: FRIEND.fanRad, order: 0, fold: 0, t: 3, ...over });

test('at work it is an exact mirror of itself about the line to your ship, and at rest it is not', () => {
  for (const n of [2, 3, 4, 5]) for (let j = 0; j < n; j++) for (const u of [0, 0.3, 0.7, 1]) {
    const one = at(j, n, u, { order: 1 }), other = at(n - 1 - j, n, u, { order: 1 });
    assert.ok(Math.abs(one.a - other.a) < 1e-9 && Math.abs(one.b + other.b) < 1e-9, `arm ${j} of ${n}`);
    assert.deepEqual(at(j, n, u, { order: 1, t: 9 }), one, 'and perfectly still');
  }
  const loose = [0, 1, 3, 4].map((j) => at(j, 5, 1));
  assert.ok(Math.abs(loose[0].b + loose[3].b) > 10, 'every whorl turns the same way');
});

test('nothing comes near the eye or round in front of the hand, whatever it is doing', () => {
  for (const order of [0, 0.5, 1]) for (const fold of [0, 0.5, 1]) for (let t = 0; t < 12; t += 0.37) {
    for (let j = 0; j < 5; j++) for (let u = 0; u <= 1; u += 0.1) {
      const p = at(j, 5, u, { order, fold, t });
      assert.ok(Math.hypot(p.a, p.b) > 12.5);
      assert.ok(p.a > -14, `the aim side is clear (${p.a.toFixed(1)})`);
    }
  }
});

test('a limb hears about a move root first, its tip within 120 ms, and swings past just once', () => {
  const limbs = createLimbs(), dt = 1 / 60, lag = (u) => 0.014 + (FRIEND.lagS - 0.014) * u;
  const home = (k) => 14 + 10 * k;
  const step = (still) => { for (let k = 0; k < JOINTS; k++) limbs.follow(0, k, home(k), 0, still ? 0 : lag(k / (JOINTS - 1)), 400, dt); limbs.settled(); };
  step(true);
  limbs.drag(0, 60); // a flick of 60 px
  const tip = JOINTS - 1, off = (k) => limbs.y[k];
  const crossed = Array(JOINTS).fill(0); let past = 0, turns = 0, last = -60;
  for (let n = 1; n <= 60; n++) {
    step();
    for (let k = 1; k < JOINTS; k++) if (!crossed[k] && off(k) >= 0) crossed[k] = n * dt;
    past = Math.max(past, off(tip));
    if (Math.abs(off(tip)) > 1.5 && Math.sign(off(tip)) !== Math.sign(last)) { turns++; last = off(tip); }
  }
  for (let k = 2; k < JOINTS; k++) assert.ok(crossed[k] >= crossed[k - 1], 'in order, from the eye out');
  assert.ok(past > 60 * 0.08 && past < 60 * 0.16, `${(past / 60 * 100).toFixed(0)}% past`);
  assert.equal(turns, 1, 'one overshoot');
  assert.ok(Math.abs(off(tip)) < 0.3, 'then it is still');
  // On a steady sweep the tip is never more than its lag behind the hand.
  for (let n = 0; n < 60; n++) { limbs.drag(0, 10); step(); }
  assert.ok(-off(tip) / 600 < FRIEND.lagS + 0.02, `${(-off(tip) / 600 * 1000).toFixed(0)} ms behind`);
});

test('the same flick looks the same at 30 and at 144 frames a second', () => {
  const ends = [30, 144].map((hz) => {
    const limbs = createLimbs();
    limbs.follow(0, 3, 50, 0, 0, 400, 0); limbs.settled(); limbs.drag(0, 40);
    for (let n = 0; n < hz / 10; n++) limbs.follow(0, 3, 50, 0, 0.09, 400, 1 / hz);
    return limbs.y[3];
  });
  assert.ok(Math.abs(ends[0] - ends[1]) < 1.5, ends.join(' '));
});

test('the swoop leaves from and comes back to each grain’s own place with no jump anywhere', () => {
  const view = { dist: 90, radius: 9, px: 0.5 }, out = { a: 0, b: 0, c: 0, grip: 0, away: 0 };
  for (const lane of [0, 0.4, 1]) for (const side of [-1, 1]) {
    const a0 = -110, b0 = 12;
    let was = { a: a0, b: b0, c: 0 }, held = 0, most = 0;
    for (let s = 0; s <= SWOOP.total + 1e-9; s += 0.001) {
      swoopPoint(out, s, view, a0, b0, lane, side);
      most = Math.max(most, Math.hypot(out.a - was.a, out.b - was.b, out.c - was.c));
      if (out.grip === 1) { held++; assert.ok(Math.hypot(out.a, out.b) < 22, 'close round it'); }
      was = { a: out.a, b: out.b, c: out.c };
    }
    assert.ok(most < 5.5, `no jump: ${most.toFixed(1)} in a thousandth of a second`);
    assert.ok(held > 100);
    assert.ok(Math.hypot(was.a - a0, was.b - b0, was.c) < 3, 'home');
  }
});

test('it folds out of the way of the hull', () => {
  assert.equal(foldNear(FRIEND.foldFrom), 0);
  assert.equal(foldNear(FRIEND.foldTo), 1);
  assert.ok(foldNear(100) > 0.3 && foldNear(100) < 0.9);
});

test('an arm is home on the frame its power is ready, however long the wait', () => {
  const dt = 1 / 60;
  for (const wait of [0.3, 0.8, 4]) {
    let trip = 0, left = wait, out = 0;
    while (left > 0) { trip = stepTrip(trip, { away: true, left }, dt); out = Math.max(out, trip); left = Math.max(0, left - dt); }
    assert.ok(out > 0.3);
    assert.ok(trip < 0.05, `${trip} on the last frame of the wait`);
    assert.equal(stepTrip(trip, { away: false, left: 0 }, dt), 0);
  }
  assert.equal(stepTrip(1, { away: true, left: 0 }, dt), 1, 'out for as long as the job lasts');
  assert.ok(stepTrip(1, { away: false, left: 0 }, dt) > 1 - dt / TRIP.homeS - 1e-9, 'a job that ends early: it still swims');
});

test('the crew steps like clockwork and never runs back', () => {
  let was = tick(0), fastest = 0, stillFrames = 0;
  for (let t = 0.01; t < 6; t += 0.01) {
    const now = tick(t), moved = now - was;
    assert.ok(moved > -0.02);
    fastest = Math.max(fastest, moved); if (Math.abs(moved) < 1e-9) stillFrames++;
    was = now;
  }
  assert.ok(stillFrames > 300, 'it rests between steps');
  assert.ok(Math.abs(tick(5.999) - 6) < 1e-6 && Math.abs(tick(6) - 6) < 1e-6, 'and keeps time');
  assert.ok(fastest < 0.12);
});
