// Pin and its holds as the friend draws them (src/render/friendPin.js, friendWorks.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPin, letGoAt, PIN } from '../src/render/friendPin.js';
import { createFriendWorks, WORKS_GRAINS } from '../src/render/friendWorks.js';
import { createTargetReticle } from '../src/render/targetReticle.js';

const env = { ship: { x: 0, y: 0, z: 0, r: 15 }, wpp: 0.31, scale: 1, still: false };
function pin(more) {
  const p = createPin();
  Object.assign(p, { on: true, flight: 0.1, end: 4.1, r: 12 }, more);
  p.at.x = p.fix.x = 90;
  return p;
}
function specks(p, age, e = env) {
  const out = [];
  p.age = age;
  if (p.land < 0 && age >= p.flight) p.land = p.flight;
  for (let i = 0; i < PIN.legs; i++) if (p.leg(i, e)) for (let k = 0; k < PIN.grains; k++) { const o = p.speck({}, k); if (o.a > 0.02) out.push({ ...o, i, k }); }
  return out;
}

test('every speck of a Pin is a real number and short, from the press to the last one home', () => {
  for (const post of [false, true]) {
    const p = pin({ post });
    for (let age = 0; age < 4.9; age += 1 / 60) for (const o of specks(p, age)) {
      for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat', 'violet', 'cyan']) assert.ok(Number.isFinite(o[key]), `${key} at ${age}`);
      assert.ok(Math.hypot(o.hx, o.hy, o.hz) * 2 < 14, `${Math.hypot(o.hx, o.hy, o.hz) * 2} at ${age}`);
    }
  }
});

test('it is out of your hull on the first frame and lands when the real bolt does', () => {
  const p = pin();
  assert.ok(Math.max(...specks(p, 0).map((o) => o.x)) > env.ship.r + 8);
  const half = Math.max(...specks(p, 0.05).map((o) => o.x));
  assert.ok(half > 40 && half < 65, `${half} half way`);
  assert.ok(Math.abs(Math.max(...specks(p, 0.099).map((o) => o.x)) - (90 - 12 * 0.9)) < 2);
});

test('the feet stand on the fixed point while the claws go with the hull', () => {
  const p = pin();
  specks(p, 0.1); const before = specks(p, 1);
  p.at.x += 1.5;
  const after = specks(p, 1), at = (list, i, k) => list.find((o) => o.i === i && o.k === k);
  assert.ok(Math.abs(at(after, 3, 0).x - at(before, 3, 0).x - 1.5) < 0.01);
  assert.ok(Math.abs(at(after, 3, 28).x - at(before, 3, 28).x) < 0.8, 'a foot gives by a tremble and no more');
});

test('the legs let go one at a time, the last on the last tick of the hold', () => {
  const times = [0, 1, 2, 3, 4].map((i) => letGoAt(i, 4.1, 0.1, false));
  assert.equal(Math.max(...times), 4.1);
  assert.equal(new Set(times).size, 5);
  assert.ok(Math.min(...times) >= 4.1 - PIN.slipS - 1e-9);
  const still = { ...env, still: true }, legs = (age) => new Set(specks(pinned, age, still).map((o) => o.i)).size, pinned = pin();
  specks(pinned, 0.1, still);
  assert.deepEqual([1, 2.6, 3.0, 3.4, 3.8, 4.09, 4.11].map(legs), [5, 4, 3, 2, 1, 1, 0]);
});

// ---- from the game's own receipts ----
function game() {
  const foe = { id: 7, type: 'ship', alive: true, radius: 12, occupantGeneration: 3, rot: 0, pos: { x: 90, y: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const state = { simTime: 10, playerId: 1, entities: new Map([[7, foe]]), entityList: [foe], massSeedStakes: { list: [] } };
  const works = createFriendWorks(), local = (x, z, out) => { out.x = x - 50; out.z = z; return out; };
  const frame = { ship: { on: true, x: -50, y: 0, z: 0, r: 15, wpp: 0.3 }, winch: { x: -50, y: 2, z: 0 }, core: { on: true, x: 40, z: 0 }, body: { x: 40, y: 4, z: 0, wpp: 0.3 }, reduced: false, sparse: false, asleep: false };
  const at = (t) => { state.simTime = t; works.read(state, local, null, 0.3); let n = 0; works.draw(frame, (o) => { if (o.a > 0.02) n++; }); return n; };
  return { foe, state, works, at, note: (name, p) => works.note(name, p, state) };
}
const cast = { targetId: 7, targetGeneration: 3, ownerId: 1, from: { x: 0, z: 0 }, to: { x: 90, z: 0 }, startAt: 10.1, endAt: 14.1 };

test('a stake flies, holds on the game’s clock and ends with it; a dead target lets go at once', () => {
  const g = game();
  g.note('massSeed:stakeCast', cast);
  assert.ok(g.at(10) > 100, 'something in the frame of the press');
  g.note('massSeed:staked', { targetId: 7, pos: g.foe.pos, endAt: 14.1 });
  assert.ok(g.at(12) >= 140);
  assert.ok(g.at(14.05) < 60, 'one leg left');
  g.note('massSeed:stakeReleased', { targetId: 7 });
  assert.equal(g.at(14.9), 0);
  const h = game();
  h.note('massSeed:stakeCast', cast); h.at(10.1);
  h.note('massSeed:staked', { targetId: 7, pos: h.foe.pos, endAt: 14.1 }); h.at(11);
  h.foe.alive = false; h.at(11.02);
  assert.equal(h.at(11.9), 0);
});

test('a bolt that never bit opens on nothing, and another life in the same slot is not held', () => {
  const g = game();
  g.note('massSeed:stakeCast', cast); g.at(10.05);
  g.foe.occupantGeneration = 4;
  g.at(10.07);
  assert.ok(g.works.pins.some((p) => p.on && p.cut >= 0));
  assert.equal(g.at(10.8), 0);
});

test('a hold already running when the picture comes back is drawn, and somebody else’s is not', () => {
  const g = game();
  g.state.massSeedStakes.list = [{ targetId: 7, targetGeneration: 3, ownerId: 1, castAt: 8, startAt: 8.1, endAt: 12.1, started: true, pos: { x: 90, z: 0 } }];
  assert.ok(g.at(10) >= 140);
  const h = game();
  h.state.massSeedStakes.list = [{ targetId: 7, ownerId: 99, castAt: 8, startAt: 8.1, endAt: 12.1, started: true, pos: { x: 90, z: 0 } }];
  assert.equal(h.at(10), 0);
});

test('it never asks for more room than the draw has', () => {
  const g = game();
  for (let i = 0; i < 9; i++) g.note('massSeed:deployed', { seedId: 50 + i, ownerId: 1, spawnPos: { x: 0, z: 0 }, lockPos: { x: 60 + i, z: 9 * i }, lockAt: 10.1, expireAt: 40 });
  assert.ok(g.at(10.4) <= WORKS_GRAINS);
});

test('it is drawn with the friend’s own material, in the friend’s own place, and only while an arm is out', () => {
  const g = game(), reticle = createTargetReticle({ scene: null, eventTarget: null }), { mesh } = reticle.works;
  assert.equal(mesh.material, reticle.swarm.body.material);
  assert.equal(mesh.renderOrder, reticle.swarm.body.renderOrder);
  assert.equal(mesh.visible, false);
  const frame = { ship: { on: true, x: 0, y: 0, z: 0, r: 15 }, winch: { x: 0, y: 2, z: 0 }, core: { on: false }, body: { x: 40, y: 4, z: 0 }, into: { x: 0, y: -1, z: 0 }, fade: 1 };
  reticle.works.note('massSeed:stakeCast', cast, g.state);
  reticle.works.read(g.state, (x, z, out) => { out.x = x; out.z = z; return out; }, null, 0.3);
  assert.ok(reticle.works.draw(frame) > 100 && mesh.visible);
  assert.equal(mesh.geometry.instanceCount, reticle.works.draw(frame));
  reticle.works.clear();
  reticle.works.draw(frame);
  assert.equal(mesh.visible, false);
  reticle.dispose();
});
