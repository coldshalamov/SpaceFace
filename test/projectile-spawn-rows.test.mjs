import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';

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
