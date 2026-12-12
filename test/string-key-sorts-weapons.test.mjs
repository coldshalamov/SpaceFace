import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { createReactiveWorld, spawnReactiveBody } from '../src/matter/reactive/world.js';
import { stepReactiveMatter } from '../src/matter/reactive/step.js';
import { recordImpulseProvenance, readRecentImpulseProvenanceHistory } from '../src/combat/impulseKernel.js';

function shuffled(input, seed) {
  const out = input.slice();
  for (let i = out.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

test('micro-barrage keeps the lock first and assigns unique secondary hulls in lexical order', () => {
  const def = WEAPONS.find(d => d.swarmSeekers);
  const weapon = { defId: def.id, slotIndex: 0 };
  const ship = id => ({ id, type: 'ship', alive: true, team: 'brood', radius: 8,
    pos: { x: 75, z: 0 }, vel: { x: 0, z: 0 }, data: {} });
  const pilot = { ...ship(1), team: 'player', pos: { x: 0, z: 0 } };
  const state = { tick: 5, simTime: 0, playerId: pilot.id, spatialHash: null };
  const locks = [];
  const host = Object.assign(Object.create(weapons), {
    state, bus: { emit() {} }, helpers: { spawnEntity(spec) { locks.push(spec.data.targetId); } },
  });
  const spec = host._attackSpecFor(weapon, def, state, pilot);
  for (let seed = 1; seed <= 12; seed++) {
    const ids = shuffled([2, 10, 9, 102, 12, 23, 'hull', 9, 2], seed);
    state.entityList = ids.map(ship);
    state.entities = new Map(state.entityList.map(e => [e.id, e]));
    const primary = state.entityList[0];
    locks.length = 0;
    host._emitProjectileVolley(pilot, weapon, def, 0, primary, true, state, spec);
    const expected = [primary.id];
    for (const id of ids.sort()) if (!expected.includes(id)) expected.push(id);
    assert.deepEqual(locks, expected.slice(0, 6));
  }
});

test('the live cone routes bodies in numeric order even when their spawn order differs', () => {
  const sim = createSimulation({ seed: 19, systems: [weapons] });
  try {
    const pilot = sim.spawn({ type: 'ship', team: 0, radius: 8, pos: { x: 0, z: 0 } });
    sim.state.playerId = pilot.id;
    const ids = shuffled([2, 8, 12, 32, 40, 111], 2);
    for (const id of ids) sim.spawn({ id, type: 'ship', team: 1, collides: true,
      pos: { x: 75 + id / 2, z: 0 }, radius: 4, mass: 5, hull: 100, hullMax: 100 });
    const host = sim.registry.get('weapons');
    const def = WEAPONS.find(row => row.id === 'wpn_flamethrower_s');
    host._emitWeaponCone(pilot, { defId: def.id }, def, 0, sim.state);
    assert.deepEqual(host._coneQueryScratch.map(b => b.id), ids.sort((a, b) => a - b));
  } finally { sim.dispose(); }
});

test('elastic contacts preserve the old lexical pair order without sorting the caller’s receipts', () => {
  const world = createReactiveWorld({ seed: 3 });
  const elastic = [2, 10, 'pod'];
  const others = [5, 51, 103];
  for (const id of elastic) spawnReactiveBody(world, { id, modelId: 'elastic_pod', x: 0, z: 0 });
  for (const id of others) spawnReactiveBody(world, { id, modelId: 'inert_puck', x: 5, z: 0 });
  const contacts = Object.freeze(shuffled(elastic.flatMap(aId => others.map(bId =>
    Object.freeze({ aId, bId, closingSpeed: 12 }))), 42));
  const expected = contacts.map(c => `${c.aId}\0${c.bId}`).sort();
  const result = stepReactiveMatter(world, { contacts, dt: 1 / 60 });
  const hits = result.impulses.filter(i => i.source === 'elastic-absorb');
  assert.deepEqual(hits.map(i => `${i.bodyId}\0${i.otherId}`), expected);
});

test('impulse history wraps, stays immutable across hits, and filters only on a consuming read', () => {
  const body = {};
  const issue = appliedTick => recordImpulseProvenance(body, { appliedTick, tag: 'direct_contact', actorId: 1 });
  for (let i = 0; i <= 32; i++) issue(i);
  const view = readRecentImpulseProvenanceHistory(body, 32, 100);
  assert.ok(Object.isFrozen(view));
  assert.deepEqual(view.map(h => h.appliedTick), Array.from({ length: 16 }, (_, i) => i + 17));
  issue(33);
  assert.equal(view.at(-1).appliedTick, 32);
  assert.equal(readRecentImpulseProvenanceHistory(body, 33, 1, true).length, 2);
  assert.equal(readRecentImpulseProvenanceHistory(body, 33, 100).length, 16);
  const kept = readRecentImpulseProvenanceHistory(body, 33, 1);
  assert.equal(readRecentImpulseProvenanceHistory(body, 33, 100), kept);
  issue(34);
  assert.deepEqual(readRecentImpulseProvenanceHistory(body, 34, 100).map(h => h.appliedTick), [32, 33, 34]);
});
