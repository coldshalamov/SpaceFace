// The Bomb as the friend draws it (src/render/friendCharge.js, friendWorks.js): plain sums, no scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BURST_GRAINS, CHARGE, createBurst } from '../src/render/friendCharge.js';
import { createFriendWorks, WORKS_GRAINS } from '../src/render/friendWorks.js';
import { chargeLoad } from '../src/systems/powerVerbs.js';

const ship = (id, x, z, y = 0) => ({ id, type: 'ship', alive: true, radius: 12, occupantGeneration: 1, rot: 0.4, pos: { x, y, z }, vel: { x: 0, z: 0 } });
function game(...foes) {
  const charge = { id: 40, type: 'charge', alive: true, occupantGeneration: 1, pos: { x: 0, y: 0, z: 0 }, vel: { x: 90, z: 0 },
    data: { ownerId: 1, chargeId: 'charge_standard', radiusScale: 1, spawnedAt: 10, armed: true } };
  const list = [charge, ...foes], state = { simTime: 10, playerId: 1, entities: new Map(list.map((e) => [e.id, e])), entityList: list };
  const works = createFriendWorks(), local = (x, z, out) => { out.x = x; out.z = z; return out; };
  const frame = { ship: { on: true, x: -60, y: 0, z: 0, r: 15, wpp: 0.3 }, winch: { x: -60, y: 2, z: 0 }, core: { on: true, x: 40, z: 0 }, body: { x: 40, y: 4, z: 0, wpp: 0.3 }, reduced: false, sparse: false, asleep: false };
  const at = (t) => { state.simTime = t; works.read(state, local, null, 0.3); const out = []; works.draw(frame, (o) => { if (o.a > 0.02) out.push({ ...o }); }); return out; };
  const arms = () => { const a = { atShip: new Uint8Array(5), away: new Uint8Array(5), left: new Float32Array(5) }; works.arms(a); return a; };
  return { charge, state, works, at, arms };
}
const edged = (g) => Array.from({ length: g.works.edgeN }, (_, i) => g.works.edges[i].id).sort();

test('the hulls with an edge are exactly the ones the blast would move, height and all', () => {
  const foes = [ship(2, 60, 0), ship(3, 129, 0), ship(4, 131, 0), ship(5, 90, 90), ship(6, 90, 95), ship(7, 80, 0, 110), ship(8, 80, 0, 100)];
  const g = game(...foes);
  g.at(11);
  const moved = foes.filter((e) => chargeLoad(e, g.charge.pos, null, { radius: 130, impulse: 2400, impulseMult: 1 })).map((e) => e.id);
  assert.deepEqual(edged(g), moved);
  assert.ok(moved.includes(3) && !moved.includes(4));
  g.charge.data.armed = false; g.at(11.05);
  assert.deepEqual(edged(g), [], 'one still in flight cannot be set off, and promises nothing');
  g.charge.data.armed = true; g.charge.data.radiusScale = 1.4;
  g.at(11.1);
  assert.ok(edged(g).includes(4), 'a wider bore reaches further, and so does the edge');
});

test('your own hull has an edge when the blast would push it, and one dropped astern reaches to its skin', () => {
  const me = { ...ship(1, 138, 0), radius: 14 }, g = game(me);
  g.at(11);
  assert.deepEqual(edged(g), []);
  g.charge.data.aftDrop = true; g.at(11.1);
  assert.ok(chargeLoad(me, g.charge.pos, me, { radius: 130, impulse: 2400, impulseMult: 1, ownerId: 1, aftDrop: true }));
  assert.deepEqual(edged(g), [1]);
});

test('it pours out of your hull in the frame of the press, and the arm stays out until the charge is back', () => {
  const g = game(ship(2, 60, 0)), first = g.at(10);
  assert.ok(first.filter((o) => Math.hypot(o.x + 60, o.z) < 25).length > 40, 'it leaves your ship');
  const held = g.at(11);
  assert.ok(held.filter((o) => Math.hypot(o.x, o.z) < 12).length > 70, 'one tight ball');
  assert.equal(g.arms().away[3], 1);
  g.charge.alive = false;
  g.works.note('charge:detonated', { id: 40, pos: g.charge.pos, radius: 130, hits: [2], ownerId: 1 }, g.state);
  g.at(11.1);
  assert.equal(g.arms().away[3], 1, 'nor while it is in pieces');
  g.at(13);
  assert.equal(g.arms().away[3], 0);
});

test('it goes off: a light on who was hit and no one else, hundreds of lights, none past the true reach, and all gone', () => {
  const g = game(ship(2, 60, 0), ship(3, 0, 80));
  g.at(11);
  g.charge.alive = false;
  g.works.note('charge:detonated', { id: 40, pos: g.charge.pos, radius: 130, hits: [2], ownerId: 1 }, g.state);
  assert.ok(g.at(11.02).length > 80, 'the first frame winds in');
  assert.deepEqual(edged(g), [2]);
  assert.ok(g.at(11.1).length > 250);
  for (let t = 11.04; t < 11.4; t += 1 / 60) for (const o of g.at(t)) assert.ok(Math.hypot(o.x, o.z) < 136, `${Math.hypot(o.x, o.z)} at ${t}`);
  assert.equal(g.at(11 + CHARGE.total + 0.05).length, 0);
  g.works.note('charge:detonated', { id: 777, pos: { x: 0, z: 0 }, radius: 84, hits: [], ownerId: 1 }, g.state);
  assert.equal(g.at(13).length, 0, 'a blast that was never one of the friend’s is not drawn as one');
});

test('there is no ring in the burst: its ends are at every distance', () => {
  const b = createBurst();
  Object.assign(b, { on: true, reach: 130, seed: 5 }); b.aim([]);
  const far = [...b.far].map((d) => d / 130);
  for (const [lo, hi] of [[0.3, 0.5], [0.5, 0.7], [0.7, 0.9]]) assert.ok(far.filter((d) => d >= lo && d < hi).length >= 2, `${lo}`);
  assert.ok(far.filter((d) => d > 0.9).length <= 3);
  for (let age = 0; age < 1.2; age += 1 / 60) { b.age = age; for (let k = 0; k < BURST_GRAINS; k++) { const o = b.speck({}, k, { ship: { x: 0, y: 0, z: 0, r: 15 }, wpp: 0.3, scale: 1 }); if (o.a > 0) for (const key of ['x', 'y', 'z', 'hx', 'hy', 'hz', 'w', 'a', 'heat']) assert.ok(Number.isFinite(o[key]), `${key} ${age}`); } }
});

test('in a crowd it keeps to its share, and another pilot’s charge is not the friend', () => {
  const g = game(...Array.from({ length: 60 }, (_, i) => ship(100 + i, (i % 10) * 12 - 50, (i / 10 | 0) * 12 - 30)));
  assert.ok(g.at(11).length <= WORKS_GRAINS && g.works.edgeN === CHARGE.edges);
  g.charge.data.ownerId = 9; g.works.clear();
  assert.equal(g.at(12).length, 0);
});
