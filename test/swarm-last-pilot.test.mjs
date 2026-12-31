import assert from 'node:assert/strict';
import test from 'node:test';
import { createEnemyMindState, EnemyMindRuntime } from '../src/ai/enemyMind/runtime.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { ENEMY_MIND_TUNING } from '../src/data/enemyMindTuning.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { SWARM_LAST_THREE_DOCTRINE } from '../src/data/swarmMode.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../src/systems/tacticalAI.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';

test('the last Corsair keeps flying after the wave hands its helm from the pack to the squad', t => {
  const seed = 73311;
  const ai = createTacticalAISystem({ seed, config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } });
  const sim = createSimulation({ seed, systems: [ai, aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, team: 0, player: state.player,
    pos: { x: -1900, z: -2200 }, rot: 0 }));
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    arenaId: 'helios_core', phase: 'active', wave: 2 };
  ensureFoundryHall(state);
  state.tick = 600;
  state.simTime = 10;
  const kind = 'corsair_raider';
  const spec = makeEnemySpawnSpec(kind, 1, { x: pilot.pos.x - 844, z: pilot.pos.z + 254 });
  const ship = sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(state)));
  Object.assign(ship.data, { runRole: 'elite', runCohort: 'survival', runWave: 2, foundryGateDone: true });
  Object.assign(ship.data.ai, { combatDoctrineId: 'interceptor_flyby', wingId: 'swarm:2:front', hostileTeams: [0],
    forcePlayerTarget: true, huntPlayer: true, roe: 'weapons_free', moraleImmune: true, surrenderImmune: true,
    activity: { kind: 'attack_run', targetId: pilot.id, reason: 'survival_pursuit', preferredRange: 260, startedTick: 0 } });
  sim.runTicks(8);
  assert.equal(ship.data.ai.coreOwned, true);
  Object.assign(ship.data.ai, { combatDoctrineId: SWARM_LAST_THREE_DOCTRINE, swarmLastStand: true });
  sim.runTicks(52);
  const brain = sim.registry.get('tacticalAI').brain;
  assert.ok(!brain.records.has(ship.id));
  const order = brain.lastDecisionByEntity.get(ship.id);
  const { goal } = brain.maneuver.inspect(ship.id).lastRequest;
  assert.equal(order.enemyMind.reason, 'contact_not_current');
  assert.equal(order.enemyMind.fireAllowed, false);
  assert.ok(goal.pointX > ship.pos.x + 500 && goal.pointZ < ship.pos.z - 100);
});

// R2, Hornet at rest, the last Corsair just outside reliable sensor range.
function plan({ companions = 0, committed = true, contact = {}, self = {} } = {}) {
  const runtime = new EnemyMindRuntime();
  const id = 408;
  const wing = Array.from({ length: companions + 1 }, (_, i) => ({ id: id + i, team: 1, playerId: 1, playerTeam: 0 }));
  const observations = new Map(), orders = new Map();
  for (const member of wing) {
    observations.set(member.id, { tick: 720, self: {
      id: member.id, team: 1, pos: { x: -845, z: 254 }, vel: { x: 0, z: 0 },
      arenaPursuit: true, swarmLastStand: committed, roe: 'weapons_free',
      activity: { kind: 'attack_run', targetId: 1 }, ...self,
    }, contacts: [{ id: 1, kind: 'ship', pos: { x: 0, z: 0 }, hostile: true, visible: true,
      alive: true, valid: true, ageTicks: 0, confidence: 0.449, ...contact }] });
    orders.set(member.id, { objective: { kind: 'focus', targetId: 1, targetObserved: true, reason: 'arena_pursuit' },
      formation: { slot: { x: -845, z: 254 } } });
  }
  return runtime.step({ tick: 720, simTime: 12, memory: createEnemyMindState(), rng: () => 0.5,
    roster: [{ id: 'front', members: wing }], perceptionsByEntity: observations, directivesByEntity: orders }).get(id);
}

test('a lone last-stand ship can close on a visible, low-confidence course without a firing lock', () => {
  const order = plan();
  assert.equal(order.verb, 'regroup');
  assert.equal(order.reason, 'contact_not_current');
  assert.ok(order.goal.x > -200 && order.goal.z < 100, 'close on the assigned pilot');
  assert.ok(Math.hypot(order.goal.x + 845, order.goal.z - 254) <= ENEMY_MIND_TUNING.maxGoalDistance + 1e-6);
  assert.equal(order.targetId, null);
  assert.equal(order.fireAllowed, false);
});

test('ordinary orders, a real squad and a lost contact keep their regroup station', () => {
  for (const change of [{ companions: 1 }, { committed: false }, { self: { arenaPursuit: false } },
    { self: { disabled: true } }, { contact: { visible: false } }, { contact: { ageTicks: 1 } },
    { contact: { id: 2 } }, { contact: { hostile: false } }, { contact: { valid: false } },
    { contact: { alive: false } }, { contact: { confidence: 0 } }]) {
    const order = plan(change);
    assert.equal(order.verb, 'regroup');
    assert.deepEqual(order.goal, { x: -845, z: 254 }, JSON.stringify(change));
    assert.equal(order.fireAllowed, false);
    assert.equal(order.targetId, null);
  }
});
