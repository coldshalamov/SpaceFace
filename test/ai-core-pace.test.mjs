import assert from 'node:assert/strict';
import test from 'node:test';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { activityForEncounterSpawn, setEntityDoctrine } from '../src/ai/doctrine.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalBossOrder } from '../src/ai/capitalBossOrders.js';
import { AICoreBrain, PACK_PHASE, isCorePackCandidate } from '../src/ai/core/brain.js';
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
            e.pos.x = 130;
            e.pos.z = (e.id % 9 - 4) * 14;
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
        pilot.pos.z += 0.6;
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

// The Dart's promise: the fuse cue is the pilot's chance to sidestep, the lane is fixed
// once at the fuse transition on the last visible lead, and after commit nothing steers —
// no live tracking, no cloak tracking, no torque. Driven through the real pack producer.
test('a Dart fixes its lane at the fuse transition and cuts steering on commit', () => {
  function dartWorld() {
    const brain = new AICoreBrain({ seed: 7 });
    const ctx = { bus: createBus() };
    const player = { id: 1, occupantGeneration: 1, type: 'ship', alive: true, team: 0,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, rot: 0, data: {} };
    const dart = { id: 2, occupantGeneration: 2, type: 'ship', alive: true, team: 1,
      pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, rot: Math.PI,
      hull: 34, hullMax: 34,
      data: { runCohort: 'survival', lootTableId: 'detonator_dart', ai: {}, weapons: [], combat: {} } };
    const ships = [player, dart];
    const state = { playerId: player.id, entities: new Map(ships.map(e => [e.id, e])), entityList: ships,
      tick: 0, simTime: 0, input: { actions: {} }, run: { kind: 'survival', phase: 'active' } };
    const step = () => {
      state.tick += 1;
      state.simTime = state.tick / 60;
      brain.step(state, ctx, ships, state.tick);
      assert.equal(brain.units.length, 1, 'the Dart is admitted to the pack');
      return brain.units[0];
    };
    const toPhase = (phase) => {
      let rec;
      for (let i = 0; i < 400; i++) {
        rec = step();
        if (rec.phase === phase) return rec;
      }
      assert.fail(`dart never reached phase ${phase}`);
    };
    return { state, player, dart, step, toPhase };
  }

  // Sidestep during the lit cue: the lane must reflect the position at the transition,
  // not the stale fix from when the fuse lit.
  {
    const w = dartWorld();
    w.toPhase(PACK_PHASE.WINDUP);
    w.player.pos.z = 140;
    const rec = w.toPhase(PACK_PHASE.STRIKE);
    assert.ok(rec.strikeZ > 0.4, `lane fixed at the transition aims at the sidestep, got ${rec.strikeX},${rec.strikeZ}`);
    const laneX = rec.strikeX; const laneZ = rec.strikeZ;
    // Dodge after commit: the lane is frozen and the helm burns along the nose only.
    w.player.pos.z = 500;
    for (let i = 0; i < 5; i++) {
      const r = w.step();
      assert.equal(r.phase, PACK_PHASE.STRIKE, 'a late dodge does not cancel the commit');
      assert.equal(r.strikeX, laneX, 'committed lane does not chase the dodge');
      assert.equal(r.strikeZ, laneZ, 'committed lane does not chase the dodge');
      assert.equal(r.req.reason, 'dart_committed');
      assert.equal(r.req.forceLocal.right, 0, 'no lateral steering after commit');
      assert.equal(r.req.torqueYaw, 0, 'no torque after commit');
    }
  }

  // Cloak during the cue: the lane locks to the last seen position and the run commits
  // blind instead of tracking the live hull or aborting to recovery.
  {
    const w = dartWorld();
    w.toPhase(PACK_PHASE.WINDUP);
    w.player.pos.z = 140;
    w.step(); w.step(); // let the shared fix settle on the sidestep
    w.state.massline2 = { cloak: { active: true, radius: 50 } };
    w.player.pos.z = 600;
    const rec = w.toPhase(PACK_PHASE.STRIKE);
    assert.ok(rec.strikeZ > 0.4 && rec.strikeZ < 0.7,
      `lane locked to the last seen lead, not the cloaked hull, got z=${rec.strikeZ}`);
    const laneX = rec.strikeX; const laneZ = rec.strikeZ;
    for (let i = 0; i < 8; i++) {
      const r = w.step();
      assert.equal(r.phase, PACK_PHASE.STRIKE, 'cloak does not abort a committed Dart');
      assert.equal(r.strikeX, laneX, 'cloaked commit holds its lane');
      assert.equal(r.strikeZ, laneZ, 'cloaked commit holds its lane');
    }
  }
});

// The same promise on the Adventure route: a Dart spawned by the real spawn spec and
// committed by the encounter director's own ambush assignment flies on a pack row, fixes
// its lane at the fuse transition, and keeps its helm (lane frozen, engine only) even
// after the pursuit reading lapses — it is never handed back to the squad planner
// mid-commit to re-solve an intercept against the live pilot.
test('an Adventure Dart commits on a fixed lane through the live tactical route', (t) => {
  const sim = createSimulation({ seed: 87, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.tick = 120;
  state.simTime = 2;
  state.world.currentSectorId = 'sector_ceres_belt';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, mass: 38 });
  state.playerId = pilot.id;
  const dart = sim.spawn(makeEnemySpawnSpec('detonator_dart', 3, { x: 200, z: 0 }, { startedTick: state.tick }));
  assert.equal(dart.data.runCohort, undefined, 'Adventure dart carries no Swarm cohort stamp');
  const row = () => sim.helpers.aiFighterCast.rows.get(dart);
  dart.rot = Math.PI;
  setEntityDoctrine(dart, { activity: activityForEncounterSpawn(
    { id: 'snare', phase: 'conflict', shapeId: 'ambush_snare',
      anchor: { x: dart.pos.x, z: dart.pos.z } },
    { targetId: pilot.id, role: 'squad' }, { tick: state.tick }) });
  sim.runTicks(3);
  assert.equal(isCorePackCandidate(dart, state), true, 'Adventure dart is a pack candidate');
  assert.equal(sim.helpers.aiCore.has(dart.id), true, 'the pack brain claims the Adventure dart');
  assert.equal(row().owner, 'pack', 'the dart sits on a pack pilot row');

  const toPhase = (phase) => {
    for (let i = 0; i < 1500; i++) {
      sim.runTicks(1);
      if (row()?.phase === phase) return row();
    }
    assert.fail(`Adventure dart never reached phase ${phase} (owner ${row()?.owner})`);
  };
  toPhase(PACK_PHASE.WINDUP);
  pilot.pos.z += 140; // sidestep during the lit cue: the lane must follow this lead
  const rec = toPhase(PACK_PHASE.STRIKE);
  assert.ok(rec.strikeZ > 0.3, `lane fixed at the transition aims at the sidestep, got ${rec.strikeX},${rec.strikeZ}`);
  const laneX = rec.strikeX; const laneZ = rec.strikeZ;

  // Break the pursuit reading outright (hold-fire order through the real doctrine setter:
  // the pursuit no longer reads weapons-free, so admission lapses): the committed dart
  // keeps its helm and its lane; only grip, death or the tumble exits may take it now.
  pilot.pos.z += 4000;
  setEntityDoctrine(dart, { activity: dart.data.ai.activity, roe: 'hold_fire' });
  for (let i = 0; i < 6; i++) {
    sim.runTicks(1);
    const r = row();
    assert.equal(r.owner, 'pack', 'a committed Adventure dart is not handed back mid-run');
    assert.equal(r.phase, PACK_PHASE.STRIKE, 'the commit survives the lapsed pursuit');
    assert.equal(r.strikeX, laneX, 'committed lane does not chase the dodge');
    assert.equal(r.strikeZ, laneZ, 'committed lane does not chase the dodge');
    assert.equal(r.req.reason, 'dart_committed');
    assert.equal(r.req.forceLocal.right, 0, 'no lateral steering after commit');
    assert.equal(r.req.torqueYaw, 0, 'no torque after commit');
  }
});
