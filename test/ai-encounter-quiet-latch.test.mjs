import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import {
  aiEncounter,
} from '../src/systems/aiEncounter.js';

function boot() {
  const state = createGameState(1615);
  state.mode = 'flight';
  state.tick = 0;
  state.simTime = 0;
  state.runtime = { profileId: 'production' };
  state.meta = { seed: 1615 };
  state.world = { currentSectorId: 'sector_ceres_belt' };
  state.sector = { id: 'sector_ceres_belt' };
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0,
    radius: 8, mass: 12, hull: 100, hullMax: 100, collides: true, team: 0,
    data: { ai: { passive: true } },
  });
  state.playerId = player.id;
  player.isPlayer = true;
  for (let i = 0; i < 24; i++) {
    helpers.spawnEntity({
      type: 'ship',
      pos: { x: 400 + i * 40, z: (i % 5) * 30 },
      vel: { x: 0, z: 0 }, rot: 0,
      radius: 8, mass: 12, hull: 80, hullMax: 80, collides: true, team: 0,
      physicsSleeping: true,
      data: { ai: { passive: true } },
    });
  }
  aiEncounter.init({ state, bus, helpers, registry: null });
  return { state, bus, helpers };
}

function tick(state, n = 1) {
  for (let i = 0; i < n; i++) {
    state.tick++;
    state.simTime += 1 / 60;
    aiEncounter.update(1 / 60, state);
  }
}

test('aiEncounter quiet latch arms and skips empty shipLike work', () => {
  const { state } = boot();
  tick(state, 5);
  assert.equal(state.aiEncounterRuntime?.quietLatched, true);
  assert.ok(aiEncounter._aiEncounterQuiet);
  const armedTick = aiEncounter._aiEncounterQuiet.armedTick;
  tick(state, 10);
  assert.equal(state.aiEncounterRuntime?.quietLatched, true);
  assert.equal(aiEncounter._aiEncounterQuiet.armedTick, armedTick);
});

test('aiEncounter quiet latch wakes on reinforcement-author spawn', () => {
  const { state, helpers } = boot();
  tick(state, 4);
  assert.equal(state.aiEncounterRuntime?.quietLatched, true);

  const boss = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 120, z: 80 },
    vel: { x: 0, z: 0 }, rot: 0,
    radius: 14, mass: 80, hull: 200, hullMax: 200, collides: true, team: 1,
    data: {
      ai: { passive: false },
      reinforcements: { packageId: 'vael_wing_pair', hullThreshold: 0.3 },
      name: 'TEST BOSS',
    },
  });
  assert.ok(state.entityIndex.shipLike.includes(boss));
  tick(state, 2);
  assert.equal(state.aiEncounterRuntime?.quietLatched, false);
  assert.equal(aiEncounter._aiEncounterQuiet, null);

  // Drop hull below threshold → reinforcement command should queue + apply
  boss.hull = 40; // 20% of 200
  tick(state, 3);
  assert.equal(boss.data.ai._calledReinforcements, true);
  const owner = state.aiEncounter.owner;
  assert.ok(owner.scheduled.length >= 1 || owner.pendingReinforcements.length >= 1 || owner.spawned.length >= 1);
});

test('aiEncounter quiet latch wakes on combat:damage bus', () => {
  const { state, bus } = boot();
  tick(state, 4);
  assert.equal(state.aiEncounterRuntime?.quietLatched, true);
  const before = state.tick;
  bus.emit('combat:damage', { amount: 1 });
  tick(state, 1);
  assert.equal(aiEncounter._aiEncounterQuiet.armedTick, before + 1);
});

test('a volley does not rescan the crew or grant AI to unpiloted ships', () => {
  const { state, bus, helpers } = boot();
  const hull = helpers.spawnEntity({ type: 'ship', pos: { x: 10, z: 0 }, data: {} });
  const tug = helpers.spawnEntity({ type: 'ship', pos: { x: 70, z: 0 }, data: { trafficRole: 'tug' } });
  const net = helpers.spawnEntity({ type: 'ship', pos: { x: 90, z: 0 }, data: { role: 'customs' } });
  assert.equal(tug.data.ai, undefined);
  assert.equal(net.data.ai, undefined);
  tick(state);
  assert.ok(tug.data.ai && net.data.ai);
  assert.notEqual(tug.data.ai, net.data.ai);
  assert.equal(hull.data.ai, undefined);
  const armed = aiEncounter._aiEncounterQuiet;
  for (let i = 0; i < 20; i++) {
    const bolt = helpers.spawnEntity({ type: 'projectile', pos: { x: i, z: 0 }, data: {} });
    bus.emit('entity:spawnedBatch', { receipts: [{ entity: bolt }], count: 1 });
    helpers.removeEntity(bolt.id, { immediate: true });
    bus.flush();
    tick(state);
    assert.equal(aiEncounter._aiEncounterQuiet, armed);
  }
});
