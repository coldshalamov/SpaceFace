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
  const spawn = z => sim.spawn(makeEnemySpawnSpec('reaver_pirate', 2, { x: 240, z }, { startedTick: 0 }));
  const fighter = spawn(0), squad = spawn(90), named = spawn(-90);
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
  pilot.pos.x = 30;
  sim.runTicks(1);
  assert.equal(first.pos.x, 0);
  assert.equal(named.data.ai.counterplayMemory.delay.at(-1).contacts.find(c => c.id === pilot.id).pos.x, 30);
  assert.ok(!named.data.intent.fire);
});
