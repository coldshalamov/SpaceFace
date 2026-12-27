import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { combat } from '../src/systems/combat.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_BROOD_FAMILIES } from '../src/data/swarmBrood.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createSwarmFortifyEffects } from '../src/systems/swarmFortifyEffects.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { getLoadSession } from '../src/core/loadSession.js';

function runState(sim, wave = 1) {
  sim.state.mode = 'flight';
  sim.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  sim.state.ui.screenStack = [];
  sim.state.ui.docked = false;
  getLoadSession(sim.state.render).holds.sectorShellAdmission = false;
  sim.state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'active', wave,
    seed: 8181, credits: 1000, score: 0,
  };
}

function ship(sim, { x, z, team, wave = 1, idTag = 'hostile', hull = 100 } = {}) {
  return sim.spawn({
    type: 'ship', team, factionId: team === 0 ? 'faction_player' : 'faction_brood',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 24, hull, hullMax: hull, armorHp: 0, shield: 0,
    collides: true, data: team === 0 ? { combatProfileId: 'combat_profile_standard_ship' } : {
      combatProfileId: 'combat_profile_standard_ship', runCohort: 'survival', runWave: wave,
      ai: { forcePlayerTarget: true, archetype: idTag }, weapons: [{ id: 'wpn_pulse_laser_s' }],
    },
  });
}

function fortifyEntity(sim, deviceId, x, z, marker = {}) {
  return sim.spawn({
    type: 'beacon', ownerId: sim.state.playerId, team: 0, factionId: 'faction_player',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: deviceId === 'kinetic_turret' ? 16 : 8, mass: 300, hull: 90, hullMax: 90,
    collides: true,
    data: { swarmFortify: {
      schemaVersion: 1, deviceId, requestId: 1, runWave: 1, socketId: 'front-near',
      runToken: 11, ordinal: 1, operational: true, ...marker,
    } },
  });
}

test('Tesla pair damages only current-wave hostiles intersecting its live segment at its cadence', () => {
  const bus = createBus();
  const sim = createSimulation({ seed: 8181, bus, systems: [combat] });
  runState(sim, 3); // Structures bought in an earlier wave remain operational.
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  const endpointA = fortifyEntity(sim, 'tesla_pair', -50, 0, { pairId: 'pair-a', endpointIndex: 0 });
  const endpointB = fortifyEntity(sim, 'tesla_pair', 50, 0, { pairId: 'pair-a', endpointIndex: 1 });
  const currentHostile = ship(sim, { x: 0, z: 0, team: 1, wave: 3 });
  const friendly = ship(sim, { x: 0, z: 2, team: 0 });
  const staleHostile = ship(sim, { x: 0, z: 3, team: 1, wave: 2 });
  noteSwarmPilotAction(sim.state);

  const receipts = [];
  const teslaFire = [], teslaStop = [];
  bus.on('combat:damage', (receipt) => receipts.push(receipt));
  bus.on('combat:fire', (receipt) => { if (receipt.fortifyDeviceId === 'tesla_pair') teslaFire.push(receipt); });
  bus.on('combat:beamStop', (receipt) => { if (receipt.fortifyDeviceId === 'tesla_pair') teslaStop.push(receipt); });
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const pair = [endpointA, endpointB].map((entity, endpointIndex) => ({
    entityId: entity.id, entity, deviceId: 'tesla_pair', socketId: 'front-near', requestId: 1,
    pairId: 'pair-a', endpointIndex, runToken: 11, ordinal: 1,
  }));

  effects.update(1 / 60, pair);
  const firstHull = currentHostile.hull;
  assert.ok(firstHull < 100, 'a real combat route applies the energy packet');
  assert.equal(friendly.hull, 100, 'the arc never hits its own team');
  assert.equal(staleHostile.hull, 100, 'the arc does not hit a prior wave remnant');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].attackerId, endpointA.id);
  assert.equal(receipts[0].targetId, currentHostile.id);
  assert.equal(receipts[0].origin.id, 'swarm_tesla_pair');
  assert.equal(teslaFire.length, 1);
  assert.deepEqual(teslaFire[0].from, { x: endpointA.pos.x, z: endpointA.pos.z });
  assert.deepEqual(teslaFire[0].to, { x: endpointB.pos.x, z: endpointB.pos.z });
  assert.equal(teslaFire[0].continuous, true, 'the shared beam presenter receives the actual Tesla segment');
  assert.equal(teslaStop.length, 1);
  assert.equal(teslaStop[0].beamKey, teslaFire[0].beamKey, 'the beam presenter receives the cooling stop');

  sim.state.tick = 71;
  effects.update(1 / 60, pair);
  assert.equal(currentHostile.hull, firstHull, 'the sweep respects the 72-tick cadence');
  sim.state.tick = 72;
  effects.update(1 / 60, pair);
  assert.ok(currentHostile.hull < firstHull, 'the next scheduled arc applies another real hit');
  assert.equal(receipts.length, 2);
  effects.remove(endpointA.id);
});

test('kinetic turret spends finite ammo on a canonical projectile that physics routes to damage', async () => {
  const bus = createBus();
  const sim = createSimulation({ seed: 8181, bus, systems: [physics, weapons, combat],
    updateOrder: [physics, weapons, combat] });
  runState(sim);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  const turret = fortifyEntity(sim, 'kinetic_turret', 0, 0, { ammo: 1 });
  const friendly = ship(sim, { x: 10, z: 40, team: 0 });
  const hostile = ship(sim, { x: 120, z: 0, team: 1 });
  noteSwarmPilotAction(sim.state);
  const receipts = [];
  bus.on('combat:damage', (receipt) => receipts.push(receipt));
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const structures = new Map([[turret.id, { entityId: turret.id, entity: turret, deviceId: 'kinetic_turret',
    socketId: 'front-near', requestId: 1, runToken: 11, ordinal: 1 }]]);

  effects.update(1 / 60, structures);
  const projectiles = sim.state.entityList.filter((entity) => entity.type === 'projectile' && entity.ownerId === turret.id);
  assert.equal(projectiles.length, 1);
  assert.equal(projectiles[0].data.weaponId, 'wpn_autocannon_s');
  assert.equal(projectiles[0].data.damageType, 'kinetic');
  assert.ok(projectiles[0].data.damagePacket.channels.kinetic > 0);
  assert.equal(turret.data.swarmFortify.ammo, 0);

  const physicsOwner = sim.registry.get('physics');
  assert.equal(await physicsOwner.prepareBackend(sim.state), true);
  for (let tick = 0; tick < 40; tick++) {
    physicsOwner.update(1 / 60, sim.state);
    sim.state.tick += 1;
    sim.state.simTime += 1 / 60;
  }
  assert.ok(hostile.hull < 100, 'the canonical projectile sweep routed a hit into combat damage');
  assert.equal(friendly.hull, 100, 'the turret ignores nearby same-team craft');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].attackerId, turret.id);
  assert.equal(receipts[0].targetId, hostile.id);
  assert.equal(receipts[0].origin.id, 'wpn_autocannon_s');

  const before = sim.state.entityList.filter((entity) => entity.type === 'projectile').length;
  sim.state.tick = 60;
  effects.update(1 / 60, structures);
  assert.equal(sim.state.entityList.filter((entity) => entity.type === 'projectile').length, before,
    'empty magazine prevents a second canonical shot');
  sim.dispose();
});

test('turret reload stages ammo until paid, rolls back on rejection, and holds fire through charge commit', () => {
  const bus = createBus();
  const sim = createSimulation({ seed: 8181, bus, systems: [physics, weapons, combat],
    updateOrder: [physics, weapons, combat] });
  runState(sim);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  noteSwarmPilotAction(sim.state);
  const turret = fortifyEntity(sim, 'kinetic_turret', 0, 0, { ammo: 0 });
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const structures = [{ entityId: turret.id, entity: turret, deviceId: 'kinetic_turret',
    socketId: 'front-near', requestId: 1, runToken: 11, ordinal: 1 }];
  sim.state.run.phase = 'refit';

  const rejectedPurchase = effects.prepareTurretReload(turret.id, 11, 32);
  assert.equal(rejectedPurchase.ok, true);
  assert.equal(turret.data.swarmFortify.ammo, 0, 'preparation has no visible state change');
  assert.equal(rejectedPurchase.commit().ok, true);
  assert.equal(turret.data.swarmFortify.ammo, 32, 'the purchase callback can stage its world effect');
  assert.equal(rejectedPurchase.rollback().ok, true);
  assert.equal(turret.data.swarmFortify.ammo, 0, 'a failed wallet commit restores the exact prior ammo');
  assert.equal(effects.prepareTurretReload(turret.id, 12, 32).reason, 'invalid_turret');

  const paidPurchase = effects.prepareTurretReload(turret.id, 11, 32);
  assert.equal(paidPurchase.commit().ok, true);
  sim.state.run.phase = 'active';
  ship(sim, { x: 120, z: 0, team: 1, wave: 1 });
  effects.update(1 / 60, structures);
  assert.equal(sim.state.entityList.filter((entity) => entity.type === 'projectile' && entity.ownerId === turret.id).length, 0,
    'a synchronous run:spent listener cannot fire/refund the staged magazine before finalization');
  assert.equal(paidPurchase.finalize().ok, true);
  effects.update(1 / 60, structures);
  assert.equal(sim.state.entityList.filter((entity) => entity.type === 'projectile' && entity.ownerId === turret.id).length, 1);
  assert.equal(turret.data.swarmFortify.ammo, 31);
  effects.remove(turret.id);
  sim.dispose();
});

test('combat hull repair preflights groups, clamps health, and rejects dead endpoints atomically', () => {
  const bus = createBus();
  const sim = createSimulation({ seed: 8181, bus, systems: [combat] });
  const first = fortifyEntity(sim, 'kinetic_turret', 0, 0);
  const second = fortifyEntity(sim, 'kinetic_turret', 40, 0);
  first.hull = 30;
  second.hull = 80;
  const receipts = [];
  bus.on('combat:hullRepair', (receipt) => receipts.push(receipt));

  const repaired = sim.helpers.repairCombatHulls([
    { entityId: first.id, amount: 90 },
    { entityId: second.id, amount: 50 },
  ], { reason: 'swarm_fortify' });
  assert.equal(repaired.ok, true);
  assert.equal(first.hull, 90);
  assert.equal(second.hull, 90);
  assert.equal(repaired.repairs[0].applied, 60);
  assert.equal(repaired.repairs[1].applied, 10);
  assert.deepEqual(receipts[0].source, { reason: 'swarm_fortify' });

  first.hull = 30;
  second.hull = 0;
  second.alive = false;
  const rejected = sim.helpers.repairCombatHulls([
    { entityId: first.id, amount: 20 },
    { entityId: second.id, amount: 20 },
  ], { reason: 'swarm_fortify' });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'entity_unavailable');
  assert.equal(first.hull, 30, 'preflight prevents partial repair when a linked endpoint is dead');
  assert.equal(receipts.length, 1, 'rejected repair does not emit a success receipt');
  sim.dispose();
});

test('prepared hull repair stays silent until finalized and can roll back a failed purchase', () => {
  const bus = createBus();
  const sim = createSimulation({ seed: 8181, bus, systems: [combat] });
  const first = fortifyEntity(sim, 'kinetic_turret', 0, 0);
  const second = fortifyEntity(sim, 'kinetic_turret', 40, 0);
  first.hull = 30;
  second.hull = 70;
  const receipts = [];
  bus.on('combat:hullRepair', (receipt) => receipts.push(receipt));

  const refused = sim.helpers.prepareRepairCombatHulls([
    { entityId: first.id, amount: 20 }, { entityId: second.id, amount: 20 },
  ], { requestId: 4 });
  assert.equal(first.hull, 30, 'preflight does not apply a free repair');
  assert.equal(refused.commit().ok, true);
  assert.equal(first.hull, 50);
  assert.equal(receipts.length, 0, 'wallet listeners do not see a success before purchase acceptance');
  assert.equal(refused.rollback(), true);
  assert.equal(first.hull, 30);
  assert.equal(second.hull, 70);
  assert.equal(receipts.length, 0, 'rollback emits no repair success');

  const accepted = sim.helpers.prepareRepairCombatHulls([
    { entityId: first.id, amount: 20 }, { entityId: second.id, amount: 20 },
  ], { requestId: 5 });
  assert.equal(accepted.commit().ok, true);
  const receipt = accepted.finalize();
  assert.equal(receipt.ok, true);
  assert.equal(accepted.finalize(), receipt, 'finalize is idempotent');
  assert.equal(receipts.length, 1);
  sim.dispose();
});

