import assert from 'node:assert/strict';
import test from 'node:test';
import { combat } from '../src/systems/combat.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalBossOrder } from '../src/ai/capitalBossOrders.js';
import { AICoreBrain } from '../src/ai/core/brain.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { advanceFixedTimestep } from '../src/core/simulationRunner.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiEncounter } from '../src/systems/aiEncounter.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

// Reinforcements can use the squad commander while the champion is flying
// under its score. Count orders by the hull they actually steer.
function checkHelms(brain, state) {
  const helms = new Set();
  if (!brain?.lastResult) return helms;
  const squadIds = new Set(brain.squadShips.map(ship => ship.id));
  for (const { entityId, maneuver } of brain.lastResult.decisions) {
    assert.ok(squadIds.has(entityId), `order for non-squad pilot ${entityId}`);
    assert.equal(maneuver?.entityId, entityId);
    assert.ok(!helms.has(entityId), `duplicate squad order for ${entityId}`);
    helms.add(entityId);
  }
  for (const row of brain.units) {
    assert.equal(row.req?.entityId, row.id);
    assert.ok(!helms.has(row.id), `second helm for ${row.id}`);
    helms.add(row.id);
  }
  for (const id of helms) {
    if (capitalBossOrder(state, id)?.scoreOwnsAttacks) {
      assert.ok(!state.entities.get(id)?.data?.intent?.fire, `score and stock guns both fired for ${id}`);
    }
  }
  return helms;
}

// Play the Wing's real opener through the production scheduler. Sample the
// physics port before integration so another owner's cadence cannot mask a gap.
function fly(frameTicks, pace, wave = 10) {
  const seed = 4242, arenaId = 'helios_core';
  const encounter = [], samples = [], cues = [];
  const sim = createSimulation({ seed, systems: [spawnBudget, combat, createTacticalAISystem(),
    { ...aiEncounter, update(dt, state) {
      encounter.push([state.tick, dt]);
      aiEncounter.update.call(this, dt, state);
    } }, aiPorts, survivalWave, swarmBossTricks, createProductionCapitalBossEncounters()] });
  const { state, helpers, bus, registry } = sim;
  try {
    state.mode = 'flight';
    state.runtime = { profileId: 'production' };
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.physicsRuntime = { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } };
    const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, mass: 38, hull: 100, radius: 12 });
    state.playerId = pilot.id;
    state.run = { ...createRunState({ kind: 'survival', seed, ruleset: 'swarm' }), phase: 'active', wave, arenaId };
    bus.on('ai:telegraph', p => cues.push([state.tick, p.entityId, p.targetId, p.kind]));
    bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave, ruleset: 'swarm' }) });
    bus.emit('run:waveStarted', { wave });
    const ai = registry.get('tacticalAI');
    if (wave !== 10) {
      const phases = new Set(), kinds = new Set();
      for (let t = 0; t < 720; t++) {
        sim.step(1 / 60);
        const helms = checkHelms(ai.brain, state);
        for (const e of state.entityList) {
          if (!e.alive || e.type !== 'ship' || !e.data?.boss) continue;
          if (!ai.brain?.cast.rows.has(e)) continue; // wave owner can spawn after the tactical step
          assert.ok(helms.has(e.id), `missing helm for ${e.data.lootTableId} in wave ${wave}`);
          const row = ai.brain.records.get(e.id);
          if (e.data.lootTableId === 'pd_screen_escort' && t > 24) {
            assert.equal(row?.ward?.data.lootTableId, 'the_anvil', 'the screen protects the capital');
          }
          kinds.add(e.data.lootTableId);
          const order = capitalBossOrder(state, e.id);
          if (!order?.scoreOwnsAttacks) continue;
          phases.add(order.phase);
          assert.ok(Number.isFinite(row?.req?.torqueYaw), 'the capital score drives the yaw motor');
        }
      }
      return { phases, kinds };
    }
    let bank = 0;
    for (let frame = 0; samples.length < 120 && frame < 180; ++frame) {
      state.simCatchupIndex = 0;
      const result = advanceFixedTimestep(bank, frameTicks / 60, pace, dt => {
        if (samples.length >= 120) return false;
        sim.step(dt);
        checkHelms(ai.brain, state);
        const rows = [];
        for (const e of state.entityList) {
          if (e.data?.runCohort !== 'survival' || e.type !== 'ship') continue;
          const kind = e.data.lootTableId;
          if (kind !== 'wasp_swarmer' && kind !== 'corsair_raider') continue;
          // Put the formation inside striking range, then make the target cross its nose.
          if (state.tick === 1) {
            e.pos.x = 180;
            e.pos.z = (e.id % 9 - 4) * 35;
            e.rot = Math.PI;
          }
          const row = helpers.aiCore?.records.get(e.id);
          if (state.tick > 1) assert.ok(row, kind);
          const control = consumePhysicsCommand(e)?.control;
          rows.push([kind, e.id, row?.phase,
            row?.fire.directive.objective.targetId,
            !!e.data.intent?.fire, control?.force.x, control?.force.z, control?.torque.y]);
        }
        samples.push(rows);
        pilot.pos.z += 1.5;
        ++state.simCatchupIndex;
      });
      assert.equal(result.shedSteps, 0);
      bank = result.accumulator;
    }
    return { samples, encounter, cues };
  } finally { sim.dispose(); }
}

test('the Wing and its chaff think, warn and steer on the same ticks through slow frames and pace assist', () => {
  const normal = fly(1, 1);
  assert.equal(normal.samples.length, 120);
  const all = normal.samples.flat();
  for (const kind of ['wasp_swarmer', 'corsair_raider']) {
    assert.ok(all.some(row => row[0] === kind && row[2] != null && Number.isFinite(row[5])), kind);
  }
  assert.ok(normal.cues.length);
  assert.ok(all.some(row => row[4]), 'a warning led to fire');
  assert.equal(normal.encounter.length, 20);
  for (const pace of [1, 0.88]) {
    const slow = fly(3, pace);
    assert.deepEqual(slow.encounter, normal.encounter, '10 Hz encounter time is neither dropped nor duplicated');
    assert.deepEqual(slow.cues, normal.cues);
    for (let i = 0; i < 120; ++i) assert.deepEqual(slow.samples[i], normal.samples[i], `tick ${i + 1} pace ${pace}`);
  }
});

test('capital scores own the tell and strike while every champion and escort has one helm', () => {
  for (const [wave, kind] of [[5, 'dreadnought_boss'], [15, 'mirrorjaw_foreman'], [20, 'yardmaster'],
    [25, 'the_anvil'], [30, 'forge_regent']]) {
    const { phases, kinds } = fly(1, 1, wave);
    assert.ok(kinds.has(kind), kind);
    if (wave === 25) assert.ok(kinds.has('pd_screen_escort') && kinds.has('bruiser_brawler'));
    assert.ok(phases.has('tell') && phases.has('active'), kind + ' ' + [...phases]);
  }
});

test('a moving pilot sees a new collision course even when neither ship changes grid cells', () => {
  const brain = new AICoreBrain({ seed: 7 });
  const ctx = { bus: createBus() };
  const player = { id: 1, occupantGeneration: 1, type: 'ship', alive: true, team: 0,
    pos: { x: -321, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, rot: 0, data: {} };
  const wasp = { id: 2, occupantGeneration: 2, type: 'ship', alive: true, team: 1,
    pos: { x: -149, z: 0 }, vel: { x: -300, z: 0 }, radius: 12, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: 'wasp_swarmer', ai: { activity: { kind: 'attack_run' } } } };
  const ships = [player, wasp];
  const state = { playerId: player.id, entities: new Map(ships.map(e => [e.id, e])), entityList: ships,
    tick: 0, simTime: 0, input: { actions: {} }, run: { kind: 'survival', phase: 'active' } };
  function closingDanger() {
    state.simTime = ++state.tick / 60;
    brain.step(state, ctx, ships, state.tick);
    assert.equal(brain.units.length, 1);
    return brain.danger[brain.danger.length / 2]; // straight ahead along -X
  }
  assert.equal(closingDanger(), 0);
  const membership = brain.shipGridVersion;
  // Both centres remain in cells -1 and -3. The left edge of the Wasp's
  // 170 WU query moves from -319 to -322, crossing the -320 seam.
  wasp.pos.x = -152;
  assert.ok(closingDanger() > 0, 'the newly included player is on a collision course');
  assert.equal(brain.shipGridVersion, membership);
  ships[0] = { ...player, occupantGeneration: 3, vel: { x: -300, z: 0 } };
  state.entities.set(player.id, ships[0]);
  assert.equal(closingDanger(), 0, 'the replacement in the same cell has matching velocity');
  assert.equal(brain.shipGridVersion, membership);
  wasp.pos.x = -149;
  assert.equal(closingDanger(), 0);
  ships[0].pos.x = -310;
  ships[0].vel.x = 0;
  assert.ok(closingDanger() > 0, 'a neighbor changing cells enters an unchanged query');
  assert.notEqual(brain.shipGridVersion, membership);
});
