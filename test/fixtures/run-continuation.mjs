import assert from 'node:assert/strict';
import { parentPort, workerData } from 'node:worker_threads';
import { createSimulation } from '../../src/core/sim.js';
import { compileAttackSpec } from '../../src/combat/attackSpec.js';
import { WEAPONS } from '../../src/data/weapons.js';
import { claims } from '../../src/systems/claims.js';
import { cargo } from '../../src/systems/cargo.js';
import { weapons } from '../../src/systems/weapons.js';
import { world } from '../../src/systems/world.js';
import { barkDirector } from '../../src/systems/barkDirector.js';
import { voiceArbiter } from '../../src/ui/voiceArbiter.js';
import { save } from '../../src/save/saveSystem.js';
import { insertAsteroidFieldRock, nativeFieldRockLife, dropAsteroidFieldSector } from '../../src/world/asteroidField.js';

const sector = 'sector_helios_prime';

export function flight() {
  return createSimulation({ seed: 4242, systems: [cargo, claims, weapons, world, barkDirector, voiceArbiter, save] });
}

export function births(sim, name) {
  const { state, bus, registry } = sim;
  const player = state.entities.get(state.playerId);
  assert.equal(registry.get('claims').claim({ id: name, size: 'M', name, pos: player.pos }), true);
  const pickup = sim.spawn({ type: 'pickup', pos: player.pos,
    data: { kind: 'module', commodityId: 'mod_market_data_s', amount: 1 } });
  bus.emit('pickup:collected', { pickupId: pickup.id, collectorId: player.id,
    ...pickup.data, pos: { x: pickup.pos.x, z: pickup.pos.z } });
  sim.helpers.removeEntity(pickup.id, { immediate: true });
  const def = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
  const { spec } = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_forked_core', 1]] });
  registry.get('weapons')._emitProjectileVolley(player, { ...def, defId: def.id }, def, 0, null, false, state, spec);
  const shot = state.entityIndex.projectiles.at(-1);
  const lineage = shot.data.attackRuntime.lineageId;
  for (const e of [...state.entityIndex.projectiles]) sim.helpers.removeEntity(e.id, { immediate: true });
  return {
    claim: state.claims.bodies.at(-1).id, lineage,
    module: state.player.moduleInventory.at(-1).instanceId,
    rock: nativeFieldRockLife(insertAsteroidFieldRock(state, { homeSectorId: name })),
  };
}

export function beforeSave(sim) {
  const { state, registry } = sim;
  state.mode = 'flight';
  registry.get('world').enterSector(sector);
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200,
    radius: 10, data: { defId: 'ship_kestrel' } });
  state.playerId = player.id;
  state.player.credits = 1000000;
  state.simTime = 10;
  state.tick = 600;
  const gone = births(sim, 'retired');
  state.claims.bodies.pop();
  state.player.moduleInventory.pop();
  dropAsteroidFieldSector(state, 'retired');
  const first = speaker(sim);
  assert.equal(registry.get('barkDirector')._speak(first, 'patrol-greeting', 'pass-by'), true);
  // The other ship is already waiting. Save nine ticks into a quiet rescan,
  // so resetting the scan phase would move the first eligible hail.
  speaker(sim);
  for (let tick = 601; tick <= 610; tick++) {
    state.tick = tick;
    state.simTime = tick / 60;
    registry.get('barkDirector').update(1 / 60, state);
  }
  return gone;
}

function speaker(sim) {
  return sim.spawn({ type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 50, z: 0 },
    hull: 90, hullMax: 90, radius: 8, flags: { persistent: true }, data: { barkSituation: 'patrol-greeting' } });
}

export function afterSave(sim) {
  const { state, registry } = sim;
  const calls = [];
  sim.bus.on('barkDirector:voice', ({ t, situation, text }) => calls.push({ t, situation, text }));
  const director = registry.get('barkDirector');
  for (let i = 1; i <= 780 && !calls.length; i++) {
    state.tick++;
    state.simTime = state.tick / 60;
    director.update(1 / 60, state);
  }
  assert.equal(calls.length, 1);
  return { next: births(sim, 'new'), call: calls[0] };
}

if (workerData?.continuationSlot) {
  const sim = flight();
  try {
    const saver = sim.registry.get('save');
    assert.equal(saver.loadEnvelope(JSON.parse(workerData.continuationSlot), 'quick'), true);
    parentPort.postMessage(afterSave(sim));
  } finally {
    sim.dispose();
  }
}
