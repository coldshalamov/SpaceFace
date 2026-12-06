// One path: after the test-hook deletion every line of the four AI files is the shipped line.
// (a) the maneuver result is the production shape with default config; (b) none of the deleted
// bench/mutation interfaces exist on the modules; (c) the tactical stack stays deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';

import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { ContactKind, ManeuverKind } from '../src/ai/contracts.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';

test('a default ManeuverPlanner emits the production request shape: unfrozen, empty trajectory, horizon 1', () => {
  const planner = new ManeuverPlanner({ seed: 7 });
  const perception = {
    tick: 0,
    revision: 1,
    self: {
      id: 1, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 12, energyFraction: 1, heatFraction: 0,
    },
    contacts: [{
      id: 2, kind: ContactKind.SHIP, team: 2, alive: true, radius: 12,
      pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, threat: 0.5, confidence: 1, tags: [],
    }],
    events: [],
  };
  const result = planner.plan({
    tick: 0,
    entityId: 1,
    perception,
    behavior: { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 2 } },
    directive: null,
  });
  assert.ok(result, 'a plan result exists');
  assert.equal(Object.isFrozen(result), false, 'production requests are never frozen');
  assert.equal(result.trajectory.length, 0, 'the shipped trajectory is the shared empty one');
  assert.equal(result.horizonTicks, 1, 'the shipped horizon is one tick');
});

test('the deleted bench and mutation interfaces are gone from the modules', async () => {
  const deleted = [
    'forceFodderCohortMutation', 'isFodderCohortMutationForced',
    'forceSquadFrameMutation', 'isSquadFrameMutationForced',
    'setTacticalAiQuietLatchForBench', 'getTacticalAiQuietLatchForBench', 'setPackBrainEnabledForBench',
  ];
  const modules = [
    await import('../src/ai/fodderCohort.js'),
    await import('../src/ai/squadFrame.js'),
    await import('../src/systems/tacticalAI.js'),
  ];
  for (const mod of modules) {
    for (const name of deleted) {
      assert.equal(Object.prototype.hasOwnProperty.call(mod, name), false,
        `${name} must not be exported`);
    }
  }
  const planner = new ManeuverPlanner({ seed: 1 });
  assert.equal(typeof planner.getWorkCounters, 'undefined', 'no work counters on the one contact path');
});

function bootCrewed(seed) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  helpers.aiSensors = {
    frameFor(entityId, tick) {
      const self = state.entities.get(entityId);
      return {
        tick,
        self: {
          id: entityId, team: self.team, pos: self.pos, vel: self.vel || { x: 0, z: 0 }, rot: self.rot || 0,
          radius: self.radius || 12, hullFraction: 1, energyFraction: 1, heatFraction: 0,
          disabled: false, tethered: false, capabilities: ['drive', 'weapon', 'ranged'],
          subsystemFractions: {}, activity: null, roe: 'weapons_free', combatDoctrineId: null,
        },
        contacts: [], events: [],
      };
    },
  };
  helpers.aiRoster = { listSquads() { return []; }, liveListSquads() { return []; } };
  helpers.aiManeuver = { request(req) { return req; } };
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 12,
    hull: 100, hullMax: 100, collides: true, team: 1,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  const npcs = [];
  for (let i = 0; i < 6; i++) {
    npcs.push(helpers.spawnEntity({
      type: 'ship', pos: { x: 100 + i * 30, z: 60 }, vel: { x: 0, z: 0 }, radius: 8, mass: 10,
      hull: 80, hullMax: 80, collides: true, team: 2,
      data: { ai: true, intent: {} },
    }));
  }
  const tactical = createTacticalAISystem({ seed, trace: { enabled: false } });
  tactical.init({ state, bus, helpers, registry: null });
  return { state, tactical, npcs };
}

test('the one-path tactical stack is deterministic across identical runs', () => {
  const runs = [bootCrewed(47), bootCrewed(47)];
  const snapshots = [];
  for (const run of runs) {
    for (let i = 0; i < 300; i++) {
      run.state.tick = (run.state.tick | 0) + 1;
      run.state.simTime = (run.state.simTime || 0) + 1 / 60;
      run.tactical.update(1 / 60, run.state);
    }
    snapshots.push(run.npcs.map((npc) => [
      Math.round((npc.pos.x || 0) * 1e6),
      Math.round((npc.pos.z || 0) * 1e6),
      npc.data && npc.data.intent ? JSON.stringify(npc.data.intent) : '',
    ]));
  }
  assert.deepEqual(snapshots[0], snapshots[1], 'same seed, same 300 ticks, identical NPC state');
});
