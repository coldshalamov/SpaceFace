import assert from 'node:assert/strict';
import test from 'node:test';
import { ManeuverKind } from '../src/ai/contracts.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { createSimulation } from '../src/core/sim.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { aiPorts } from '../src/systems/aiPorts.js';

test('a route pilot steers off a rock and rejoins a clear course without overwriting the squad view', t => {
  const sim = createSimulation({ seed: 42, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const pilot = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, radius: 14 });
  const mate = sim.spawn({ type: 'ship', team: 2, pos: { x: -180, z: 100 }, radius: 14 });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 72, z: 3 }, radius: 23, mass: 350 });
  const sensors = sim.helpers.aiSensors;
  const atEntry = sensors.liveFramesFor([pilot.id, mate.id], sim.state.tick, { ephemeral: true });
  const course = { slot: { x: 400, z: 0 }, velocity: { x: 0, z: 0 }, bound: 0, breakFormation: true };
  const maneuver = { kind: ManeuverKind.FORMATION, enemyMindOwned: true, formationSlot: course.slot,
    formationVelocity: course.velocity, formationBound: 0, breakFormation: true, reason: 'ilex-seed-voyage' };
  const reads = [];
  const planner = new ManeuverPlanner({ trace: { emit(e) { reads.push(e.context.obstacleAvoidance); } } });
  function plan() {
    const tick = sim.state.tick;
    const perception = sensors.liveFrameFor(pilot.id, tick);
    planner.plan({ tick, entityId: pilot.id, perception, behavior: { maneuver }, directive: { formation: course } });
  }
  plan();
  sim.step(1 / 60);
  rock.pos.z = 210;
  plan();
  assert.deepEqual(reads, [true, false]);
  assert.equal(atEntry.get(pilot.id).contacts.find(c => c.id === rock.id).pos.z, 3);
});

test('one sensor batch serves the fighter, squad and delayed pilot without sharing their knowledge', t => {
  const ai = createTacticalAISystem();
  const sim = createSimulation({ seed: 87, systems: [ai, aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.tick = 119;
  state.simTime = state.tick / 60;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, mass: 38 });
  state.playerId = pilot.id;
  const spawn = (z, kind = 'reaver_pirate') => sim.spawn(makeEnemySpawnSpec(kind, 2, { x: 240, z }, { startedTick: 0 }));
  const fighter = spawn(0), squad = spawn(90, 'corsair_raider'), named = spawn(-90);
  squad.data.missionTag = 'patrol';
  named.data.ai.counterplayDoctrineId = 'cp_collateral_hold';
  const batches = [];
  const sensors = helpers.aiSensors;
  helpers.aiSensors = { ...sensors, liveFramesFor(ids, tick, options) {
    batches.push([...ids]);
    return sensors.liveFramesFor(ids, tick, options);
  } };
  sim.runTicks(1);
  assert.equal(helpers.aiCore, ai.brain);
  assert.equal(helpers.aiFighterCast.rows.get(fighter), ai.brain.records.get(fighter.id));
  assert.ok(ai.brain.has(fighter.id));
  assert.deepEqual(batches.map(ids => ids.sort()), [[fighter.id, squad.id, named.id].sort()]);
  assert.ok(ai.brain.perceptionCache.has(squad.id));
  assert.ok(!ai.brain.perceptionCache.has(named.id));
  const first = named.data.ai.counterplayMemory.delay[0].contacts.find(c => c.id === pilot.id);
  const seat = helpers.aiFighterCast.rows.get(squad);
  assert.equal(seat.doctrine, 'shield_breaker');
  pilot.pos.x = 30;
  sim.runTicks(1);
  assert.equal(helpers.aiFighterCast.rows.get(squad), seat, 'first stock assignment keeps its warning on the next turn');
  assert.equal(first.pos.x, 0);
  assert.equal(named.data.ai.counterplayMemory.delay.at(-1).contacts.find(c => c.id === pilot.id).pos.x, 30);
  assert.ok(!named.data.intent.fire);
});

test('a hot pack reports pressure without spending the next champion’s wave budget', t => {
  const ai = createTacticalAISystem({ config: { director: { respiteMinTicks: 3 } } });
  const sim = createSimulation({ seed: 87, systems: [ai, aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 4 };
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, mass: 90, data: { weapons: [{ defId: 'pulse_laser' }] } });
  state.playerId = pilot.id;
  for (let i = 0; i < 6; i++) {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 2, { x: 240, z: i * 45 }, { startedTick: 0 });
    spec.data.runCohort = 'survival';
    spec.data.ai.huntPlayer = true;
    sim.spawn(spec);
  }
  sim.runTicks(12);
  const { director, lastTelemetry } = ai.brain;
  assert.equal(ai.brain.units.length, 6);
  assert.equal(lastTelemetry.actionableContacts, 6);
  assert.equal(director.state.phase, 'build');
  assert.equal(director.state.reinforcementBudget, director.config.maxReinforcementBudget);
  assert.equal(director.state.lastReinforceTick, null);
});
