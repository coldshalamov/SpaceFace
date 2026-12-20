import assert from 'node:assert/strict';
import test from 'node:test';
import { ManeuverKind } from '../src/ai/contracts.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { createSimulation } from '../src/core/sim.js';
import { stepSpatialCellSize } from '../src/core/spatialQuery.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { getCohortRecipe } from '../src/data/squadChoreography.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { weapons } from '../src/systems/weapons.js';
import { VENT_PRESS_RADIUS_WU } from '../src/ai/ventPress.js';
import { engageEntityCloak } from '../src/systems/cloak.js';

test('player guns cannot vent, but a vent receipt reaches only engaged crews inside the step grid response radius', t => {
  const sim = createSimulation({ seed: 82, systems: [createTacticalAISystem(), aiPorts, weapons] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, data: { weapons: [{ defId: 'pulse_laser' }] } });
  state.playerId = pilot.id;
  sim.step();
  const raider = (x, targetId) => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 10,
    data: { ai: { hostileTeams: [0], roe: 'weapons_free', activity: { kind: 'attack_run', targetId } } } });
  const near = raider(VENT_PRESS_RADIUS_WU, pilot.id);
  const far = raider(VENT_PRESS_RADIUS_WU + 1, pilot.id);
  const idle = raider(100, null);
  const calls = [];
  sim.bus.on('ai:ventPress', event => calls.push(event.entityIds));
  assert.equal(sim.registry.get('weapons')._beginVent(pilot, state, pilot.data.weapons[0]), false);
  assert.deepEqual(calls, []);
  // Exercise the tactical listener independently of the retired player vent.
  sim.bus.emit('weapons:vent', { phase: 'start', ownerId: pilot.id, until: state.simTime + 1 });
  assert.deepEqual(calls, [[near.id]]);
  assert.equal(near.data.ai.activity.reason, 'vent_press');
  assert.ok(!far.data.ai.ventPress && !idle.data.ai.ventPress);
});

test('a split encounter keeps local hazards, formation lanes and per-pilot neighbour counts', t => {
  const ai = createTacticalAISystem();
  const sim = createSimulation({ seed: 47, systems: [encounterDirector, ai, aiPorts], updateOrder: [ai, aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.world.currentSectorId = 'sector_io_reach';
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, team: 0, radius: 10,
    hull: 100, hullMax: 100, pos: { x: 0, z: 0 } }).id;
  sim.step();
  const edge = stepSpatialCellSize(state) + (state.world.frameOrigin?.x ?? 0);
  const shape = ENCOUNTERS.foreman_lane_toll;
  const recipe = getCohortRecipe(shape.squad.cohortRecipe);
  const live = { id: 'toll', squadId: 'toll', sectorId: state.world.currentSectorId,
    zoneId: 'gate', shapeId: shape.id, shape, plan: {}, ids: [], roles: {} };
  const ids = sim.registry.get('encounterDirector').spawnShips(live, [edge - 1, edge + 160, edge + 1200].map(x => ({
    archetype: 'wasp_swarmer', level: 2, role: 'squad', context: 'encounter',
    factionId: 'faction_reach', cohortRecipe: recipe.id, pos: { x, z: 0 },
  })));
  const pilots = ids.map(id => state.entities.get(id));
  // Arrivals need clearance. Close ranks only after both neighbouring seats are admitted.
  pilots[1].pos.x = edge + 32;
  const wall = sim.spawn({ type: 'station', pos: { x: edge, z: 28 }, radius: 16, collides: true });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: pilots[2].pos.x, z: recipe.queryRadius },
    radius: 24, collides: true });
  sim.spawn({ type: 'prop', pos: { x: edge, z: -20 }, radius: 10, collides: false });
  sim.step();
  const cohorts = sim.helpers.aiCore.fodderCohorts;
  const stamps = pilots.map(p => p.data.ai.fodderCohort);
  assert.deepEqual(stamps.map(s => s.neighborCount), [2, 2, 1]);
  assert.ok(stamps.every(s => s.shape === recipe.shape && !s.usedSpatialHash && s.queryMode === 'cohort_radius'));
  assert.equal(cohorts.lastCost.neighborQueries, 3);
  assert.equal(cohorts.lastCost.neighborVisits, 5);
  const lanes = stamps.map(s => s.laneId);
  const avoiding = cohorts.planFor(ids[0]).slot.vz;
  wall.collides = false;
  pilots[0].pos.x += 2;
  rock.pos.z += 0.01;
  sim.step();
  assert.deepEqual(stamps.map(s => s.neighborCount), [1, 1, 0], 'a skin overlap outside the centre radius is out');
  assert.deepEqual(stamps.map(s => s.laneId), lanes);
  assert.ok(cohorts.planFor(ids[0]).slot.vz > avoiding, 'the opened lane no longer pushes the pilot away');
});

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

// SIM-32: through the live sensor port, a wing split over two far cells
// gathers per cell group while each pilot keeps its own picture: the rock
// threatens one side, the cloaked hull ghosts only for the pilot who lost it.
test('a split live wing keeps per-pilot hazards and cloak fades across cell groups', t => {
  const sim = createSimulation({ seed: 42, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  sim.step();
  const pilot = (x, z = 0) => sim.spawn({ type: 'ship', team: 2, pos: { x, z }, radius: 10,
    collides: true, data: { ai: { sensorRange: 120 } } });
  const nearA = pilot(0), nearB = pilot(30);
  const farA = pilot(6000), farB = pilot(6030);
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 60, z: 10 }, radius: 14, collides: true });
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 5965, z: 0 }, radius: 10, collides: true });
  const ids = [farB.id, nearA.id, farA.id, nearB.id];
  const sensors = helpers.aiSensors;
  const frames = sensors.liveFramesFor(ids, state.tick, { ephemeral: true });
  assert.ok(frames.get(nearA.id).contacts.some(c => c.id === rock.id), 'the near side sees the rock');
  assert.ok(!frames.get(farA.id).contacts.some(c => c.id === rock.id), 'the far side does not borrow it');
  assert.ok(helpers.inspectAIPorts().sensorSplits > 0, 'the batch split by cell group');
  // farA (35 WU) stays inside the cloak ring; farB (65 WU) loses the hull to a ghost.
  engageEntityCloak(target, 40, state.simTime);
  sim.runTicks(6);
  const cloaked = sensors.liveFramesFor(ids, state.tick, { ephemeral: true });
  assert.equal(cloaked.get(farA.id).contacts.find(c => c.id === target.id)?.visible, true);
  const ghost = cloaked.get(farB.id).contacts.find(c => c.id === target.id);
  assert.equal(ghost.visible, false);
  assert.equal(ghost.pos.x, 5965);
  assert.equal(cloaked.get(nearA.id).contacts.find(c => c.id === target.id), undefined);
});
