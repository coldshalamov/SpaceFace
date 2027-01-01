// The Plow as the friend draws it (src/render/friendJaws.js, friendWorks.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JAWS, JAWS_OVER } from '../src/render/friendJaws.js';
import { createFriendWorks, WORKS_GRAINS } from '../src/render/friendWorks.js';

const rock = (id, x, z, r = 8) => ({ id, type: 'asteroid', alive: true, radius: r, occupantGeneration: 1, rot: 0, pos: { x, y: 0, z }, vel: { x: 0, z: 0 } });
function game(...rocks) {
  const me = { id: 1, type: 'ship', alive: true, radius: 14, occupantGeneration: 1, rot: 0, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const list = [me, ...rocks], cone = { id: 'c1', kind: 'cone', ownerId: 1, center: { x: 24, z: 0 }, dir: { x: 1, z: 0 }, radius: 260, halfAngleRad: 0.56 };
  const state = { simTime: 10, playerId: 1, entities: new Map(list.map((e) => [e.id, e])), entityList: list, fields: { active: [cone], plow: { held: [] } } };
  const works = createFriendWorks(), local = (x, z, out) => { out.x = x; out.z = z; return out; };
  const frame = { ship: { on: true, x: 0, y: 0, z: 0, r: 14, wpp: 0.3 }, winch: { x: 0, y: 2, z: 0 }, core: { on: true, x: 90, z: 60 }, body: { x: 90, y: 4, z: 60, wpp: 0.3 }, reduced: false, sparse: false, asleep: false };
  const at = (t) => {
    state.simTime = t; works.read(state, local, null, 0.3); const out = [];
    works.draw(frame, (o) => { for (const k of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat', 'violet', 'cyan']) assert.ok(Number.isFinite(o[k]), `${k} at ${t}`); if (o.a > 0.02) out.push({ ...o }); });
    return out;
  };
  const hold = (...ids) => { state.fields.plow.held = ids.map((id) => { const e = state.entities.get(id); return { id, generation: 1, f: e.pos.x, l: e.pos.z }; }); };
  return { me, state, works, at, hold, frame };
}
const around = (specks, e) => specks.filter((o) => Math.hypot(o.x - e.pos.x, o.z - e.pos.z) < e.radius * 1.35).length;

test('the jaws are there in the first frame, and nothing is drawn past the real scoop or across its mouth', () => {
  const g = game();
  assert.ok(g.at(10).length > 80);
  for (const t of [10.5, 11, 12.3]) for (const o of g.at(t)) {
    const d = Math.hypot(o.x - 24, o.z), a = Math.abs(Math.atan2(o.z, o.x - 24));
    assert.ok(d < 262, `${d}`);
    if (d > 60) assert.ok(Math.abs(a - 0.56) < 0.03, 'past the jaw there is only the true edge');
  }
});

test('every rock really held has a hand, and a rock that is only near has none', () => {
  const held = [rock(2, 90, 10), rock(3, 130, -30, 12), rock(4, 160, 22)], loose = rock(5, 105, 34), g = game(...held, loose);
  g.at(10); g.hold(2, 3, 4);
  g.at(10.5); const specks = g.at(10.8);
  for (const e of held) assert.ok(around(specks, e) >= 14, `rock ${e.id} has ${around(specks, e)}`);
  assert.equal(around(specks, loose), 0);
  g.hold(2, 4); g.at(10.9);
  assert.ok(around(g.at(11.2), held[1]) === 0, 'lost, and let go of');
});

test('the throw shuts the jaws behind the load, runs on with it, and is over', () => {
  const e = rock(2, 100, 0), g = game(e);
  g.at(10); g.hold(2); g.at(11);
  g.works.note('fields:plowLaunched', { ids: [2], dir: { x: 1, z: 0 }, speed: 340, shipVel: { x: 0, z: 0 } }, g.state);
  g.state.fields.active = []; g.hold();
  const arms = { atShip: new Uint8Array(5), away: new Uint8Array(5), left: new Float32Array(5) };
  g.at(11.05); g.works.arms(arms);
  assert.equal(arms.away[4], 1);
  e.pos.x = 100 + 340 * 0.15;
  const run = g.at(11.15);
  assert.ok(around(run, e) >= 12, 'its hand is still on it');
  assert.ok(Math.min(...run.filter((o) => Math.abs(o.z) < 12).map((o) => o.x)) > 30, 'the jaws have left the bow');
  assert.equal(g.at(11 + JAWS_OVER + 0.05).length, 0);
});

test('let go with nothing thrown it folds away, and somebody else’s scoop is not the friend', () => {
  const g = game();
  g.at(10); g.at(11); g.state.fields.active = []; g.at(11.02);
  assert.equal(g.at(11.02 + JAWS.foldS + 0.02).length, 0);
  g.state.fields.active = [{ id: 'c2', kind: 'cone', ownerId: 8, center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 260, halfAngleRad: 0.56 }];
  assert.equal(g.at(12).length, 0);
});

test('a full Landslide keeps to its share, with motion reduced too', () => {
  const rocks = Array.from({ length: 50 }, (_, i) => rock(10 + i, 60 + (i % 10) * 16, ((i / 10) | 0) * 16 - 32, 7)), g = game(...rocks);
  g.at(10); g.hold(...rocks.map((e) => e.id));
  g.at(10.5); const full = g.at(10.8);
  assert.ok(full.length <= WORKS_GRAINS);
  for (const e of rocks) assert.ok(around(full, e) >= 5, `rock ${e.id} has a hand in a full scoop`);
  g.frame.reduced = true;
  const a = g.at(10.9), b = g.at(11.2);
  assert.deepEqual(a.map((o) => [o.x, o.z]), b.map((o) => [o.x, o.z]), 'nothing moves that the load did not move');
});
