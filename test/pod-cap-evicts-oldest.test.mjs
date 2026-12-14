import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { markDroppedFreight } from '../src/systems/cargoReservations.js';
import { combat } from '../src/systems/combat.js';
import {
  MAX_CIVILIAN_MANIFEST_PAYLOADS,
  MAX_JETTISONED_CARGO_PODS,
  enforceCivilianManifestPayloadCap,
  lootShards,
  spawnJettisonedCargoPod,
} from '../src/systems/lootShards.js';
import { missionSpawningOps } from '../src/systems/missionSpawningOps.js';

const commodityId = 'cmdty_food';

function flight(t) {
  const sim = createSimulation({ seed: 1904, systems: [combat, lootShards] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  sim.state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  return sim;
}

function drop(sim, manifest, recycle) {
  const { state, helpers } = sim;
  state.tick++;
  if (manifest) {
    const hauler = sim.spawn({
      type: 'ship', team: 2, pos: { x: 100, z: 0 }, radius: 12,
      data: { cargoManifest: { lines: [{ commodityId, qty: 1 }] } },
    });
    sim.registry.get('combat').kill(hauler, state.playerId, { targetHostileToPlayer: false });
  }
  // Free the low id after the kill, so the deferred payload gets it, not the hauler.
  if (recycle) {
    helpers.removeEntity(recycle.id, { immediate: true });
    assert.equal(state.freeIds.at(-1), recycle.id);
  }
  if (!manifest) {
    return spawnJettisonedCargoPod(state, { commodityId, amount: 1, ownerId: state.playerId }, helpers);
  }
  let payloadId;
  const off = sim.bus.on('loot:manifestPayload', event => { payloadId = event.payloadId; });
  helpers.drainEntitySpawnJobs();
  off();
  return state.entities.get(payloadId);
}

for (const [name, manifest, cap] of [
  ['jettisoned cargo', false, MAX_JETTISONED_CARGO_PODS],
  ['civilian manifest', true, MAX_CIVILIAN_MANIFEST_PAYLOADS],
]) {
  test(`${name} cap keeps recycled low ids and evicts the oldest unpinned pod`, t => {
    const sim = flight(t);
    const { state } = sim;
    const low = sim.spawn({ type: 'pickup' });
    const nextLow = sim.spawn({ type: 'pickup' });
    const pinned = drop(sim, manifest);
    missionSpawningOps._stampMissionTargetIdentity.call(sim, pinned, { id: 'tow', type: 'tow_recovery' }, 0);
    const oldest = drop(sim, manifest);
    for (let i = 2; i < cap - 1; i++) drop(sim, manifest);
    const recent = drop(sim, manifest, nextLow);
    assert.equal(state.entityIndex.payloads.length, cap);

    const fresh = drop(sim, manifest, low);
    assert.ok(fresh?.alive, 'the new pod should still be live after the cap runs');
    assert.equal(state.entities.get(low.id), fresh);
    assert.equal(fresh.id, low.id);
    assert.equal(fresh.data.spawnedAtTick, state.tick);
    assert.equal(state.entities.get(pinned.id), pinned);
    assert.equal(recent.id, nextLow.id);
    assert.equal(state.entities.get(nextLow.id), recent);
    assert.equal(state.entities.has(oldest.id), false);
    assert.equal(state.entityIndex.payloads.length, cap);
  });
}

test('a legacy pod goes first, then loose cargo before freight sealed for a contract', t => {
  const sim = flight(t);
  const { state } = sim;
  const mission = { id: 'shipment', status: 'active', preloadedCargo: true, params: { cmdtyId: commodityId, qty: 1 } };
  state.missions.active.push(mission);
  const sealed = drop(sim, false);
  markDroppedFreight(state, sealed, 1);
  const loose = drop(sim, false);
  const legacy = drop(sim, false);
  delete legacy.data.spawnedAtTick; // Saved before pods carried a spawn tick.
  for (let i = 3; i <= MAX_JETTISONED_CARGO_PODS; i++) drop(sim, false);
  assert.equal(state.entities.has(legacy.id), false);
  assert.equal(state.entities.get(loose.id), loose);
  drop(sim, false);
  assert.equal(state.entities.has(loose.id), false);
  assert.equal(state.entities.get(sealed.id), sealed);
});

test('same-tick jettison keeps the new recycled id and breaks resident ties by id', t => {
  const { state, helpers, spawn } = flight(t);
  const low = spawn({ type: 'pickup' });
  const release = () => spawnJettisonedCargoPod(state, { commodityId, amount: 1 }, helpers);
  const first = release();
  for (let i = 1; i < MAX_JETTISONED_CARGO_PODS; i++) release();
  helpers.removeEntity(low.id, { immediate: true });
  const fresh = release();
  assert.equal(fresh.id, low.id);
  assert.equal(state.entities.get(low.id), fresh);
  assert.equal(state.entities.has(first.id), false);
});

test('when every manifest is pinned, the oldest still leaves at the cap', t => {
  const sim = flight(t);
  const low = sim.spawn({ type: 'pickup' });
  const first = drop(sim, true);
  const second = drop(sim, true, low);
  missionSpawningOps._stampMissionTargetIdentity.call(sim, first, { id: 'tow', type: 'tow_recovery' }, 0);
  second.data.custodyOwner = sim.state.playerId;
  assert.equal(enforceCivilianManifestPayloadCap(sim.state, sim.helpers, 1), 1);
  assert.equal(sim.state.entities.has(first.id), false);
  assert.equal(sim.state.entities.get(low.id), second);
});
