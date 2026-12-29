// What can be hit, decided once: a bullet meets the catch radius (magnet), a beam or cut the true body
// radius, and a buried row nothing at all until it emerges. Through the doors the game uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import { createPackFront } from '../../src/core/battle/packFront.js';
import { createLightRowView } from '../../src/render/lightCrowd.js';
import { lightSlot, lightState } from '../../tools/lightCrowdFixture.js';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const table = createLightTable({ kinds: { rows: [] } });
const { world } = table;
const bolt = { type: 'projectile' };
const pack = createPackFront({ table: () => table, credited: () => true, getEntity: () => bolt,
  spawn: () => false, queued: () => 0 });

const OX = 50000, OZ = -20000;
const CATCH = 34; // swarmMachine magnet_sentry: radius 4, magnetRadius 34
const from = { x: OX, z: OZ }, to = { x: OX + 200, z: OZ };

function room() {
  table.reset(1);
  table.follow(OX, OZ);
  world.f[L.F_GX] = world.f[L.F_GZ] = -L.CELL * world.caps.cols / 2;
  world.k[1 * L.K_W + L.K_CATCH] = CATCH; // kind 1 wears the magnet; kind 2 catches nothing
}
function put(x, z, { cls = L.ENEMY, radius = 8, kind = 2, buried = false } = {}) {
  const i = table.spawn(kind, cls, OX + x, OZ + z);
  world.body.RAD[i] = radius;
  world.body.HULL[i] = world.body.HULLMAX[i] = 100;
  if (buried) world.mark.PHASE[i] = L.BURIED;
  return i;
}
const grid = () => world.call.grid();

test('a bullet passing 20 wide of the magnet sentry is caught near x=72.5', () => {
  room();
  const sentry = put(100, 20, { kind: 1, radius: 4 });
  grid();
  const hit = pack.sweep({ from, to, radius: 0, projectile: bolt });
  assert.ok(hit, 'sweep should catch the sentry');
  assert.equal(hit.slot, sentry);
  const wantX = OX + 100 - Math.sqrt(CATCH * CATCH - 20 * 20);
  assert.ok(Math.abs(hit.x - wantX) < 0.05, `hit x ${hit.x}, want ${wantX}`);
  assert.ok(Math.abs(hit.t - (wantX - OX) / 200) < 0.001, `hit t ${hit.t}`);
});

test('an elevated bolt clears the pack and a dive hits the farther ship at its actual depth', () => {
  room();
  put(40, 0);
  const target = put(150, 0);
  grid();
  const high = { ...from, y: 75 };
  assert.equal(pack.sweep({ from: high, to: { ...to, y: 75 }, radius: 2 }), null);
  // The centre line crosses the target at t=.75. The two radii meet 10 units earlier.
  const hit = pack.sweep({ from: high, to: { ...to, y: -25 }, radius: 2 });
  assert.equal(hit?.slot, target);
  const entry = 0.75 - 10 / Math.hypot(200, 100);
  assert.ok(Math.abs(hit.t - entry) < 1e-6);
  assert.ok(Math.abs(hit.x - (OX + 200 * entry)) < 0.001);
});

test('the first projected circle can be the second hull a raised bolt reaches', () => {
  room();
  put(60, 0, { radius: 8 }); // projects to x=52, but at y=7 entry is x=56.13
  const first = put(65, 0, { radius: 12 }); // projects to x=53, entry is x=55.25
  grid();
  const hit = pack.sweep({ from: { ...from, y: 7 }, to: { ...to, y: 7 } });
  assert.equal(hit?.slot, first);
  assert.ok(Math.abs(hit.x - (OX + 65 - Math.sqrt(12 ** 2 - 7 ** 2))) < 0.001);
});

test('a vertical bolt reaches the spherical magnet even with no horizontal motion', () => {
  room();
  const sentry = put(100, 20, { kind: 1, radius: 4 });
  grid();
  const over = { x: OX + 100, z: OZ, y: 60 };
  const hit = pack.sweep({ from: over, to: { ...over, y: -60 } });
  assert.equal(hit?.slot, sentry);
  assert.ok(Math.abs(hit.t - (60 - Math.sqrt(CATCH ** 2 - 20 ** 2)) / 120) < 1e-6);
});

test('a beam or cut keeps the true body radius: the sentry at 20 wide is missed', () => {
  room();
  const sentry = put(100, 20, { kind: 1, radius: 4 });
  const onLine = put(150, 2, { radius: 4 });
  grid();
  assert.equal(pack.targetOnLine({ from, to, radius: 0 })?.id, `light:${onLine}:${world.mark.GEN[onLine]}`,
    'the cut finds the body actually on the line, not the magnet');
  assert.deepEqual(pack.line({ from, to, damage: 10, ownerId: 1 }), { hits: 1, killed: 0 });
  assert.equal(world.body.HULL[sentry], 100, 'the sentry took no cut damage');
  assert.equal(world.body.HULL[onLine], 90);
});

test('the caught sentry takes the hit and the round pierces on behind it', () => {
  room();
  const sentry = put(100, 20, { kind: 1, radius: 4 });
  const behind = put(180, 0, { radius: 8 });
  grid();
  const seen = [];
  for (let hit; (hit = pack.sweep({ from, to, radius: 0, projectile: bolt }));) {
    assert.equal(pack.commit(hit, { projectileId: 1, ownerId: 1, damage: 1 }).ok, true);
    seen.push(hit.slot);
  }
  assert.deepEqual(seen, [sentry, behind]);
  assert.deepEqual([world.body.HULL[sentry], world.body.HULL[behind]], [99, 99]);
});

test('a buried row is passed over by shots, discs and pointers; hurt refuses it until it emerges', () => {
  room();
  const buried = put(100, 0, { buried: true });
  const exposed = put(150, 0);
  grid();
  assert.equal(table.enemies(), 2, 'counting the living still counts the buried row');
  // The shot line: the exposed row behind is hit, at its own edge.
  const hit = pack.sweep({ from, to, radius: 0, projectile: bolt });
  assert.equal(hit?.slot, exposed);
  assert.ok(Math.abs(hit.x - (OX + 142)) < 0.05, `hit x ${hit.x}`);
  // Pointer targeting on the same line, and near a point.
  assert.equal(pack.targetOnLine({ from, to, radius: 0 })?.id, `light:${exposed}:${world.mark.GEN[exposed]}`);
  const near = pack.targetsNear({ x: OX + 100, z: OZ }, 60);
  assert.deepEqual(near.map((r) => r.id), [`light:${exposed}:${world.mark.GEN[exposed]}`]);
  assert.equal(pack.rowIn({ x: OX + 100, z: OZ }, 10), null);
  // The disc door and a blast through packFront.
  assert.ok(!table.disc(OX + 100, OZ, 10).includes(buried), 'disc must not answer with the buried row');
  assert.deepEqual(pack.strike({ pos: { x: OX + 100, z: OZ }, radius: 60, damage: 10, ownerId: 1 }), { hits: 1, killed: 0 });
  assert.equal(world.body.HULL[buried], 100, 'the blast left the buried row whole');
  assert.equal(world.body.HULL[exposed], 90);
  // hurt refuses a buried row — except the deliberate room clear.
  assert.equal(table.hit(buried, 10, L.C_SHOT, true), 0);
  assert.equal(world.body.HULL[buried], 100);
  assert.equal(table.hit(buried, 10, L.C_CLEAR, true), 10);
  // Emergence (brood.blood sets PHASE to IDLE): now it can be hit again.
  world.body.HULL[buried] = 100;
  world.mark.PHASE[buried] = L.IDLE;
  grid();
  assert.equal(table.hit(buried, 10, L.C_SHOT, true), 10);
  assert.equal(pack.sweep({ from, to, radius: 0, projectile: bolt })?.slot, buried);
});

test('the row view other code picks from hides a buried row', () => {
  const slotB = lightSlot([
    { slot: 3, gen: 1, x: OX + 100, z: OZ, state: lightState(1, L.BURIED) },
    { slot: 4, gen: 1, x: OX + 150, z: OZ, state: lightState(1, 0) },
  ], { x: OX, z: OZ });
  const view = createLightRowView(() => ({ slotA: null, slotB, alpha: 1, spanS: 0 }));
  assert.equal(view.body('light:3:1'), null, 'a buried row has no pickable body');
  assert.ok(view.body('light:4:1'));
  const near = view.near({ x: OX + 100, z: OZ }, 60, []);
  assert.ok(!near.some((r) => r.id === 'light:3:1'));
  assert.ok(near.some((r) => r.id === 'light:4:1'));
});

test('bt_first: earliest by (time, slot), skips left out, a stale generation falls away', () => {
  assert.equal(typeof table.first, 'function', 'the table.first door (bt_first) is missing');
  room();
  const a = put(120, 0);
  const b = put(120, 0); // stacked: same time, the lower slot first
  assert.ok(a < b);
  grid();
  assert.equal(table.first(OX, OZ, OX + 200, OZ, 0, []), a);
  assert.ok(Math.abs(world.times[0] - 112 / 200) < 0.001, `time ${world.times[0]}`);
  assert.equal(table.first(OX, OZ, OX + 200, OZ, 0, [a]), b);
  assert.equal(table.first(OX, OZ, OX + 200, OZ, 0, [a, b]), -1);
  // Through a bolt: commit a, sweep again finds b; free a and a new life reuses the slot
  // with a new generation, and the old skip must not hide it.
  const firstHit = pack.sweep({ from, to, radius: 0, projectile: bolt });
  assert.equal(firstHit.slot, a);
  assert.ok(pack.commit(firstHit, { projectileId: 1, ownerId: 1, damage: 1 }).ok);
  assert.equal(pack.sweep({ from, to, radius: 0, projectile: bolt })?.slot, b);
  table.free(a);
  const c = put(90, 0);
  assert.equal(c, a, 'the free chain is last out, first in');
  assert.notEqual(world.mark.GEN[c], firstHit.life);
  grid();
  assert.equal(pack.sweep({ from, to, radius: 0, projectile: bolt })?.slot, c);
});

test('a recycled projectile cannot commit an old sweep or inherit its predecessor’s hits', () => {
  room();
  const a = put(60, 0), b = put(120, 0);
  grid();
  const projectile = { id: 38, occupantGeneration: 100, type: 'projectile', alive: true };
  const door = createPackFront({ table: () => table, credited: () => true, getEntity: () => projectile });
  const sweep = () => door.sweep({ from, to, projectile });
  const commit = hit => door.commit(hit, { projectileId: projectile.id, ownerId: 1, damage: 5 });
  const old = sweep();
  assert.equal(old.slot, a);
  assert.ok(commit(old).ok);
  const next = sweep();
  assert.equal(next.slot, b);
  projectile.occupantGeneration++;
  assert.equal(commit(next).ok, false, 'a late hit cannot be charged to the replacement');
  assert.equal(world.body.HULL[b], 100);
  const fresh = sweep();
  assert.equal(fresh.slot, a, 'the new bolt can hit the first body again');
  assert.ok(commit(fresh).ok);
  assert.equal(commit(fresh).ok, false);
  assert.equal(world.body.HULL[a], 90);
  const pending = sweep();
  assert.equal(pending.slot, b);
  projectile.alive = false;
  assert.equal(commit(pending).ok, false);
  assert.equal(world.body.HULL[b], 100, 'a retired bolt cannot hit again');
});
