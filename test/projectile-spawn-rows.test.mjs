import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { ensureActivityClassified } from '../src/world/activityRuntime.js';

test('volley holes recycle in lowest-row order, including holes on 32-row boundaries', () => {
  const sim = createSimulation({ seed: 42, systems: [weapons] });
  try {
    const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
    sim.state.playerId = pilot.id;
    const store = projectileStoreFor(sim.state);
    const host = sim.registry.get('weapons');
    const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    const fire = () => {
      host._spawnProjectile(pilot, { ...def, defId: def.id }, def, 0, null, false, sim.state, {});
      return sim.state.entityIndex.projectiles.at(-1);
    };
    const hullSlots = sim.state.transforms.count;
    const wall = Array.from({ length: 99 }, fire);
    assert.equal(sim.state.transforms.count, hullSlots, 'plain gunfire never allocates hull transforms');
    const retired = [96, 31, 64, 0, 97, 32, 95, 63, 98];
    for (const i of retired) sim.helpers.removeEntity(wall[i].id, { immediate: true });
    assert.equal(store.high, 95);
    const next = retired.map(fire);
    assert.deepEqual(next.map(b => b._slot), retired.sort((a, b) => a - b));
    assert.equal(store.high, 99);
    assert.equal(store.freeCount, 0);
    const damage = next[0].data.damage;
    wall[0].data.damage = 500;
    wall[0].ownerId = 999;
    assert.equal(next[0].ownerId, pilot.id);
    assert.equal(next[0].data.damage, damage);
    assert.equal(next[0].ttl, wall[1].ttl);
    const visible = [];
    store.visitOrdered(b => visible.push(b));
    assert.deepEqual(visible.slice(-next.length), next);
    assert.equal(sim.state.transforms.count, hullSlots);
    const missile = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
    host._spawnProjectile(pilot, { ...missile, defId: missile.id }, missile, 0, null, true, sim.state, {});
    const guided = sim.state.entityIndex.projectiles.at(-1);
    assert.equal(guided.data.kind, 'missile');
    assert.equal(store.boundSlot(guided), -1);
    assert.equal(sim.state.transforms.count, hullSlots + 1, 'guidance keeps a body');
    const ordered = [];
    store.visitOrdered((entity, slot) => ordered.push([entity, slot]));
    assert.equal(ordered.at(-1)[0], guided, 'an interactive missile stays in admission order');
    assert.equal(ordered.at(-1)[1], -1);
  } finally { sim.dispose(); }
});

test('ordered span retires on expiry and validates life around a callback slot replacement', () => {
  const sim = createSimulation({ seed: 43, systems: [weapons] });
  try {
    const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
    sim.state.playerId = pilot.id;
    const store = projectileStoreFor(sim.state);
    const host = sim.registry.get('weapons');
    const boltDef = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    const missileDef = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
    const fire = (def = boltDef, guided = false) => {
      host._spawnProjectile(pilot, { ...def, defId: def.id }, def, 0, null, guided, sim.state, {});
      return sim.state.entityIndex.projectiles.at(-1);
    };
    const order = () => {
      const out = [];
      store.visitOrdered((entity, slot) => out.push([entity, slot]));
      return out;
    };
    const first = fire(), second = fire(), third = fire();
    const missile = fire(missileDef, true);
    assert.deepEqual(order().map(([entity]) => entity), [first, second, third, missile]);
    assert.deepEqual(order().map(([, slot]) => slot), [first._slot, second._slot, third._slot, -1]);
    // Removing a middle row keeps survivor order; the next admission takes the
    // lowest free row but joins the span at its new tail.
    const reusedSlot = second._slot;
    sim.helpers.removeEntity(second.id, { immediate: true });
    assert.deepEqual(order().map(([entity]) => entity), [first, third, missile]);
    const replacement = fire();
    assert.equal(replacement._slot, reusedSlot);
    assert.deepEqual(order().map(([entity]) => entity), [first, third, missile, replacement]);
    // A visitor retires the current slot and admits a replacement into it. The
    // scan finishes the old snapshot once; the next scan sees only the new life.
    const visited = [];
    const firstSlot = first._slot;
    let spawned = null;
    store.visitOrdered((entity, slot) => {
      visited.push([entity, slot]);
      if (entity === first) {
        sim.helpers.removeEntity(first.id, { immediate: true });
        spawned = fire();
      }
    });
    assert.deepEqual(visited.map(([entity]) => entity), [first, third, missile, replacement]);
    assert.equal(spawned._slot, firstSlot);
    assert.notEqual(spawned, first);
    assert.deepEqual(order().map(([entity]) => entity), [third, missile, replacement, spawned]);
    // Expiry (death before removal) drops the dead entry and leaves the rest ordered.
    const expiredSlot = third._slot;
    third.alive = false;
    assert.deepEqual(order().map(([entity]) => entity), [missile, replacement, spawned]);
    assert.ok(!order().some(([, slot]) => slot === expiredSlot));
    sim.helpers.removeEntity(missile.id, { immediate: true });
    assert.deepEqual(order().map(([entity]) => entity), [replacement, spawned]);
  } finally { sim.dispose(); }
});

test('a plain volley around a live wing leaves sector and activity stamps untouched, and batch removal unwinds only shot lanes', () => {
  const sim = createSimulation({ seed: 44, systems: [weapons] });
  try {
    const { state } = sim;
    const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
    const wingmate = sim.spawn({ type: 'ship', team: 0, pos: { x: 60, z: 0 } });
    state.playerId = pilot.id;
    state.mode = 'flight';
    ensureActivityClassified(state);
    const wingStamp = wingmate.activity;
    assert.ok(wingStamp, 'wingmate classified at seed');
    const idx = state.entityIndex;
    const sectorBefore = idx.laneVersions.sectorMemberships || 0;
    const classifiableBefore = idx.classifiableVersion;
    const shipLikeBefore = idx.laneVersions.shipLike || 0;
    const host = sim.registry.get('weapons');
    const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
    const shots = [];
    for (let i = 0; i < 20; i++) {
      host._spawnProjectile(pilot, { ...def, defId: def.id }, def, 0, null, false, state, {});
      shots.push(idx.projectiles.at(-1));
    }
    assert.equal(idx.laneVersions.sectorMemberships || 0, sectorBefore, 'a volley does not bump sector membership');
    assert.equal(idx.classifiableVersion, classifiableBefore, 'a volley does not bump classifiable membership');
    assert.equal(idx.laneVersions.shipLike || 0, shipLikeBefore, 'a volley does not bump the fighter lane');
    for (const shot of shots) {
      assert.equal(shot._indexSectorKey, undefined, 'plain shots never enter a sector bucket');
      assert.ok(!idx.bySectorId.get(null)?.has(shot));
      assert.ok(idx.collidables.includes(shot), 'shot stays a collidable for radius queries');
      assert.ok(idx.spatialDynamics.includes(shot), 'shot stays in the fallback spatial layer');
      assert.ok(idx.physicsDynamics.includes(shot), 'shot stays in the physics lane');
      assert.ok(idx.byType.get('projectile').has(shot), 'shot stays in the type set');
      assert.ok(state.entityList.includes(shot), 'shot stays collectable by the lifetime sweep');
      assert.equal(shot._indexType, 'projectile');
    }
    assert.equal(projectileStoreFor(state).boundCount, 20, 'every shot owns a store row');
    // The save row is the plain view over the store columns: same owner, team
    // and damage packet the live getters read.
    const row = JSON.parse(JSON.stringify(shots[0]));
    assert.equal(row.id, shots[0].id);
    assert.equal(row.type, 'projectile');
    assert.equal(row.team, shots[0].team);
    assert.equal(row.ownerId, pilot.id);
    assert.equal(row.data.kind, 'bullet');
    assert.equal(row.data.ownerId, pilot.id);
    assert.equal(row.data.damage, shots[0].data.damage);
    const after = ensureActivityClassified(state);
    assert.equal(wingmate.activity, wingStamp, 'wing stamp object untouched by the volley');
    for (const shot of shots) {
      assert.equal(shot.activity, undefined, 'plain bullets never enter activity classification');
      assert.ok(!after.exactIds.includes(shot.id), 'plain bullets stay out of the exact bucket');
    }
    // Batch removal unwinds only shot lanes and bumps no unrelated version.
    const indices = shots.map(s => state.entityList.indexOf(s)).sort((a, b) => b - a);
    sim.helpers.removeEntitiesAtIndices(indices);
    assert.equal(idx.projectiles.length, 0);
    assert.equal(idx.byType.get('projectile')?.size || 0, 0);
    assert.equal(projectileStoreFor(state).boundCount, 0);
    assert.equal(idx.laneVersions.sectorMemberships || 0, sectorBefore, 'batch removal does not bump sector membership');
    assert.equal(idx.classifiableVersion, classifiableBefore);
    assert.ok(shots.every(s => !state.entityList.includes(s) && !idx.collidables.includes(s) && !idx.spatialDynamics.includes(s)));
    assert.equal(wingmate.activity, wingStamp, 'wing stays bound after the volley retires');
    ensureActivityClassified(state);
    assert.equal(wingmate.activity, wingStamp);
  } finally { sim.dispose(); }
});

test('ordered span restores live order and drops dead rows or an invalidated life', () => {
  const store = new ProjectileStore();
  const a = { type: 'projectile', alive: true, occupantGeneration: 5 };
  const dead = { type: 'projectile', alive: false, occupantGeneration: 6 };
  const b = { type: 'projectile', alive: true, occupantGeneration: 7 };
  const ship = { type: 'ship', alive: true };
  assert.equal(store.restore([a, ship, dead, b, a]), 2);
  const seen = [];
  store.visitOrdered((entity, slot) => seen.push([entity, slot]));
  assert.deepEqual(seen.map(([entity]) => entity), [a, b]);
  assert.deepEqual(seen.map(([, slot]) => slot), [-1, -1]);
  const visited = [];
  b.occupantGeneration = 8;
  store.visitOrdered(entity => visited.push(entity));
  assert.deepEqual(visited, [a], 'a restamped life is not visited as the old entry');
});
