import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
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
    store.visitActive(sim.state.entityIndex.projectiles, b => visible.push(b));
    assert.deepEqual(visible.slice(-next.length), next);
    assert.equal(sim.state.transforms.count, hullSlots);
    const missile = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
    host._spawnProjectile(pilot, { ...missile, defId: missile.id }, missile, 0, null, true, sim.state, {});
    const guided = sim.state.entityIndex.projectiles.at(-1);
    assert.equal(guided.data.kind, 'missile');
    assert.equal(store.boundSlot(guided), -1);
    assert.equal(sim.state.transforms.count, hullSlots + 1, 'guidance keeps a body');
  } finally { sim.dispose(); }
});
