// The flock's moods on rows: the rush when a relay is struck, panic after a heavy paid kill, grief after any paid kill,
// and how the page tints the pack for each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRoom, DT, L } from './battle-core/broodNew.mjs';
import { open } from './battle-core/sim.mjs';
import { BROOD_AGGRESSION } from '../src/data/broodKinds.js';
import { BROOD_CASCADE_RADIUS, BROOD_PANIC_KILL_MASS, BROOD_PANIC_REFORM_S, BROOD_PANIC_SCATTER_MAX_S,
  BROOD_GRIEF_S } from '../src/data/swarmBrood.js';
import { BROOD_FLUSH_RGB, broodFlushWeight } from '../src/render/broodShapes.js';

const anger = (r) => r.w.call.anger(r.pilot.x, r.pilot.z, BROOD_AGGRESSION.radius, BROOD_AGGRESSION.seconds);
const col = (r, name, i) => r.w.body[name][i];
/** A death the pilot is paid for (credit 1) or not. */
const die = (r, i, owned = 1) => { r.w.call.hit(i, r.w.mark.GEN[i], 9999, L.C_BLAST, owned); r.step(); };
/** A heavy body (bellows, past the panic mass) with its two-hit swell already spent by the blast. */
const HEAVY = 'bellows';

test('a relay hit turns the brood in reach on the pilot, at rush speed, for the authored window', () => {
  const run = (angry) => {
    const r = newRoom('mite', { at: [[180, 0], [0, BROOD_CASCADE_RADIUS + 60]], world: open() });
    if (angry) anger(r);
    r.step(1.2);
    return r;
  };
  const calm = run(false), rush = run(true);
  assert.ok(col(rush, 'AGGR', rush.slots[0]) > 0);
  assert.equal(col(rush, 'AGGR', rush.slots[1]), 0, 'out of reach, unmoved by it');
  assert.ok(rush.dist(rush.slots[0]) < calm.dist(calm.slots[0]) - 25, `${rush.dist()} against ${calm.dist()}`);
  assert.ok(rush.speed(rush.slots[0]) > calm.speed(calm.slots[0]) * 2);
  rush.step(BROOD_AGGRESSION.seconds);
  assert.equal(col(rush, 'AGGR', rush.slots[0]), 0, 'the window expires');
  anger(rush);
  assert.equal(col(rush, 'AGGR', rush.slots[0]), BROOD_AGGRESSION.seconds, 'a second hit arms it again');
});

test('the rush follows where the pilot is now', () => {
  const r = newRoom('mite', { at: [[180, 0]] });
  anger(r);
  r.step(0.3);
  r.pilot.x = 180; r.pilot.z = 200;
  r.step(1);
  assert.ok(r.w.body.VZ[r.slots[0]] > 40, `heads for the new place: ${r.w.body.VZ[r.slots[0]]}`);
});

test('a body winding up holds its warning while the rest rush', () => {
  const r = newRoom('charger', { at: [[180, 0]] });
  assert.ok(r.until(() => r.phase() === L.WINDUP, 5) < 5);
  anger(r);
  r.step(0.3);
  assert.equal(r.phase(), L.WINDUP);
  assert.ok(r.speed() < 8, `planted: ${r.speed()}`);
});

test('a heavy paid kill scatters the pack from the corpse, then it knots back on it, then quiet', () => {
  assert.ok(BROOD_PANIC_KILL_MASS > 8);
  const r = newRoom('mite', { at: [[300, 20], [320, 0], [300, -20]] });
  const bag = r.spawn(HEAVY, 300, 0);
  r.step(DT);
  die(r, bag);
  const spot = { x: r.w.body.MPX[r.slots[0]], z: r.w.body.MPZ[r.slots[0]] };
  assert.ok(r.slots.every((i) => col(r, 'PANIC', i) > 0 && col(r, 'KNOT', i) > col(r, 'PANIC', i)), 'armed');
  const from = (i) => Math.hypot(r.w.body.X[i] - spot.x, r.w.body.Z[i] - spot.z);
  const before = r.slots.map(from);
  r.step(1);
  r.slots.forEach((i, n) => assert.ok(from(i) > before[n] + 30, 'bolts outward'));
  r.until(() => r.slots.every((i) => col(r, 'PANIC', i) === 0), BROOD_PANIC_SCATTER_MAX_S + 1);
  const out = r.slots.map(from);
  r.step(BROOD_PANIC_REFORM_S + 0.4);
  r.slots.forEach((i, n) => assert.ok(from(i) < out[n] - 30, `knots back: ${from(i)} from ${out[n]}`));
  assert.ok(r.slots.every((i) => col(r, 'GRIEF', i) > 0), 'still mourning under it');
  r.step(BROOD_GRIEF_S);
  assert.ok(r.slots.every((i) => col(r, 'KNOT', i) === 0 && col(r, 'GRIEF', i) === 0), 'then quiet');
});

test('a light paid kill is mourned, not panicked, and only within reach; an unpaid one breaks nothing', () => {
  const room = (owned) => {
    const r = newRoom('mite', { at: [[300, 0], [300, BROOD_CASCADE_RADIUS + 80]] });
    die(r, r.spawn('mite', 330, 0), owned);
    return r;
  };
  const paid = room(1), [near, far] = paid.slots;
  assert.ok(col(paid, 'GRIEF', near) > 0 && col(paid, 'PANIC', near) === 0);
  assert.equal(col(paid, 'GRIEF', far), 0);
  assert.equal(col(room(0), 'GRIEF', near), 0);
  const heavy = newRoom('mite', { at: [[300, 0]] });
  die(heavy, heavy.spawn(HEAVY, 330, 0), 0);
  assert.equal(col(heavy, 'PANIC', heavy.slots[0]), 0, 'the mass kill must be credited');
});

test('a slot born again carries no mourning, and the same seed replays the same break', () => {
  const r = newRoom('mite', { at: [[300, 0]] });
  die(r, r.spawn(HEAVY, 330, 0));
  die(r, r.slots[0], 0);
  const again = r.spawn('mite', 300, 0);
  assert.equal(again, r.slots[0]);
  for (const name of ['PANIC', 'KNOT', 'GRIEF', 'AGGR']) assert.equal(col(r, name, again), 0, name);
  const run = () => {
    const a = newRoom('mite', { at: [[300, 20], [320, 0]], seed: 9 });
    die(a, a.spawn(HEAVY, 300, 0));
    a.step(2);
    return a.slots.map((i) => [a.w.body.X[i], a.w.body.Z[i]]);
  };
  assert.deepEqual(run(), run());
});

test('the flush: anger is hotter than panic, grief breathes slow, reduced motion holds still, a broken clock reads', () => {
  const [, panic, rush, grief] = BROOD_FLUSH_RGB;
  assert.ok(rush[0] > 2 * rush[1], 'anger is red');
  assert.ok(panic[1] >= panic[0] && panic[1] > grief[1], 'panic is pale and bright');
  assert.ok(Math.max(...grief) < 0.5, 'grief is dim');
  const swing = (mood, reduced, seconds) => {
    let low = 1, high = 0;
    for (let t = 0; t < seconds; t += 1 / 60) {
      const w = broodFlushWeight(mood, t, 0, reduced);
      low = Math.min(low, w); high = Math.max(high, w);
    }
    return { low, high };
  };
  for (const mood of [1, 2, 3]) {
    const still = swing(mood, true, 4);
    assert.ok(still.low === still.high && still.low >= 0.4, `mood ${mood} steady and not silent`);
    assert.ok(swing(mood, false, 4).high > swing(mood, false, 4).low, `mood ${mood} moves`);
    assert.ok(Number.isFinite(broodFlushWeight(mood, NaN, NaN, false)));
    assert.equal(broodFlushWeight(mood, 1.3, 0.4, false), broodFlushWeight(mood, 1.3, 0.4, false));
  }
  assert.notEqual(broodFlushWeight(1, 1, 0, false), broodFlushWeight(1, 1, 0.5, false), 'the wave runs through the pack');
  assert.ok(swing(2, false, 4).high > swing(1, false, 4).high);
  assert.ok(Math.abs(broodFlushWeight(3, 0, 0, false) - broodFlushWeight(3, 2.4, 0, false)) < 1e-6, 'a 2.4 s breath');
  assert.equal(broodFlushWeight(0, 1, 0, false), 0);
});
