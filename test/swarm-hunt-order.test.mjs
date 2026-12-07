// S11 — the last few hostiles hunt the pilot.
//
// The Foundry hall is 5,200 WU across; a round can end with one to three Wasps parked behind a
// partition 1.8-2.4 km out, turning the finish into a 20-40 s walk. The wave owner gives the tail
// a real ATTACK_RUN order once the round is down to three non-boss hulls and none has been within
// 900 WU for six seconds of sim time. The order closes at boost speed and then fights. The boss
// is exempt (BOSS-UNSTICK-1 owns its choreography).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem, applyEngagementPosture } from '../src/systems/tacticalAI.js';
import { actions } from '../src/systems/actions.js';
import { weapons } from '../src/systems/weapons.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { combat } from '../src/systems/combat.js';
import { CombatDoctrineRuntime, applyCombatDoctrineToSelection } from '../src/ai/combatDoctrine.js';
import { movementForActivity } from '../src/ai/doctrine.js';

const DT = 1 / 60;
const SEED = 4242;

function rosterEntity(state, id, { x, z, boss = false } = {}) {
  const entity = {
    id, type: 'ship', alive: true, team: 2, radius: 12, mass: 16, hull: 55, hullMax: 55,
    pos: { x, z }, vel: { x: 0, z: 0 }, data: {
      runCohort: 'survival', ...(boss ? { boss: { kind: 'swarm', wave: 0 } } : {}), ai: {}, combat: {},
    },
  };
  state.entities.set(id, entity);
  state.entityList.push(entity);
  return entity;
}

function huntOwner(state, bus, cohort) {
  const owner = Object.create(survivalWave);
  owner.state = state;
  owner.bus = bus;
  owner._wave = 4;
  owner._cursor = 0;
  owner._swarm = { killTarget: 2 };
  owner._bossIds = new Set();
  owner._cohort = new Map();
  owner._huntAnnounced = false;
  owner._huntQuietTicks = 0;
  for (const entity of cohort) {
    owner._cohort.set(entity.id, { role: 'member', entity });
    if (entity.data.boss != null) owner._bossIds.add(entity.id);
  }
  return owner;
}

test('the hunt order waits for the quiet window, exempts the boss, and fires once', () => {
  const state = createGameState(SEED);
  const bus = createBus();
  const events = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { events.push({ event, payload }); emit(event, payload); };
  const player = rosterEntity(state, state.nextEntityId++, { x: 0, z: 0 });
  state.playerId = player.id;
  const a = rosterEntity(state, state.nextEntityId++, { x: 2400, z: 0 });
  const b = rosterEntity(state, state.nextEntityId++, { x: -1400, z: 1400 });
  const boss = rosterEntity(state, state.nextEntityId++, { x: 0, z: -2400, boss: true });
  const owner = huntOwner(state, bus, [a, b, boss]);
  for (let t = 0; t < 6 * 60 - 1; t++) {
    state.simTime += DT;
    state.tick += 1;
    owner._cursor = state.tick;
    owner._commitHunt();
  }
  assert.equal(events.filter((e) => e.event === 'swarm:hunt').length, 0,
    'the order must wait the full six seconds of quiet');
  for (let t = 0; t < 2; t++) {
    state.simTime += DT;
    state.tick += 1;
    owner._cursor = state.tick;
    owner._commitHunt();
  }
  const calls = events.filter((e) => e.event === 'swarm:hunt');
  assert.equal(calls.length, 1, 'the hunt receipt fires once for the round');
  assert.deepEqual(calls[0].payload.ids.slice().sort(), [a.id, b.id].sort(),
    'both remaining hostiles are named, the boss is not');
  for (const entity of [a, b]) {
    assert.equal(entity.data.ai.swarmHunt, true, 'the tail carries the hunt order');
    assert.equal(entity.data.ai.activity.kind, 'attack_run');
    assert.equal(entity.data.ai.activity.reason, 'swarm_hunt:4');
    assert.equal(entity.data.ai.activity.targetId, player.id, 'the order names the pilot');
  }
  assert.notEqual(boss.data.ai.swarmHunt, true, 'the boss keeps its own choreography');
  // A later pass cannot re-announce the same hunt.
  for (let t = 0; t < 30; t++) {
    state.simTime += DT;
    state.tick += 1;
    owner._cursor = state.tick;
    owner._commitHunt();
  }
  assert.equal(events.filter((e) => e.event === 'swarm:hunt').length, 1,
    'the arrow pulse is a single receipt per round');
});

test('the doctrine snapshot and maneuver carry the hunt flag for stack-driven specialists', () => {
  const self = {
    id: 2, team: 2, pos: { x: 2400, z: 0 }, vel: { x: 0, z: 0 }, rot: Math.PI, radius: 12,
    hullFraction: 1, energyFraction: 1, heatFraction: 0.1,
    subsystemFractions: {
      subsystem_drive: 1, subsystem_weapon: 1, subsystem_sensor: 1, subsystem_power: 1,
    },
    capabilities: {},
    activity: { kind: 'attack_run', reason: 'swarm_hunt:4', targetId: 1, preferredRange: 0 },
    roe: 'weapons_free', swarmHunt: true, combatDoctrineId: 'pack_pursuit', factionBehavior: null,
  };
  const player = {
    id: 1, kind: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hostile: true, alive: true, valid: true, visible: true, confidence: 1, threat: 1,
    mobilityBand: 'high', operationalMassBand: 'light', cargoBand: 'empty', tetherabilityBand: 'fair',
  };
  const runtime = new CombatDoctrineRuntime({ seed: 1 });
  const doctrine = runtime.update({
    tick: 1,
    entityId: 2,
    doctrineId: 'pack_pursuit',
    perception: { self, contacts: [player], events: [] },
    directive: { objective: { kind: 'focus', targetId: 1, reason: 'swarm_hunt:4' },
      formation: { breakFormation: false, breakReason: 'swarm_hunt_target' } },
  });
  assert.equal(doctrine.hunt, true, 'the wave order rides the doctrine snapshot');
  assert.equal(doctrine.targetId, player.id, 'the hunt names the pilot');
  const moved = applyCombatDoctrineToSelection({
    actionId: null, targetId: null, maneuver: { kind: 'orbit', targetId: null },
  }, doctrine);
  assert.equal(moved.maneuver.hunt, true, 'the maneuver receives the hunt flag');
  assert.equal(moved.maneuver.targetId, player.id, 'and the named pilot, even on an egress phase');
  const fallback = movementForActivity(
    { kind: 'hold', preferredRange: 0 },
    self.activity,
    { formation: { slot: null, velocity: null, bound: 0 }, objective: { kind: 'focus', targetId: 1 } },
    (value) => value,
  );
  assert.equal(fallback.hunt, true, 'an order without a doctrine record still carries the hunt flag');
});

test('a brawler break cannot reclassify the hunt as reposition', () => {
  const entity = {
    data: {
      ai: {
        passive: false,
        roe: 'weapons_free',
        activity: {
          kind: 'attack_run', reason: 'swarm_hunt:6', targetId: 1,
          preferredRange: 180, startedTick: 0,
        },
      },
    },
  };
  applyEngagementPosture(entity, {
    doctrineId: 'brawler_commit', phase: 'breakaway', preferredRange: 320,
  }, { tick: 500 });
  assert.equal(entity.data.ai.activity.kind, 'attack_run',
    'the wave tail keeps its authoritative hunt order through the brawler recovery beat');
  assert.equal(entity.data.ai.activity.reason, 'swarm_hunt:6');
  assert.equal(entity.data.ai.postureBaseActivity || null, null,
    'no egress posture stash parks the hunt in a stand-off');
});


test('two hostiles at 2.4 km hunted by the idle pilot close inside 900 WU in 10 s and open fire', async () => {
  const sim = createSimulation({
    seed: SEED,
    systems: [combat, createTacticalAISystem(), actions, flightV3, weapons, aiPorts],
    updateOrder: [],
  });
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  sim.helpers.combatPhysics = native;
  try {
    const state = sim.state;
    state.mode = 'flight';
    state.run = Object.assign(
      createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
      { wave: 4, phase: 'active' },
    );
    state.physicsRuntime = { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } };
    const player = sim.spawn({
      type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      radius: 8, mass: 100, hull: 100, hullMax: 100, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius: 8, mass: 100, inertiaY: 3200 },
    });
    state.playerId = player.id;
    const bearings = [[1, 0], [-0.6, 0.8]];
    const tail = bearings.map(([ux, uz]) => {
      const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: ux * 2400, z: uz * 2400 }, {});
      const e = sim.spawn(spec);
      e.data = e.data || {};
      e.data.runCohort = 'survival';
      e.data.ai = e.data.ai || {};
      // The cohort admission block from waveMaterialization, verbatim where it matters.
      e.data.ai.spawnContext = 'encounter';
      e.data.ai.forcePlayerTarget = true;
      e.data.ai.huntPlayer = true;
      e.data.ai.moraleImmune = true;
      e.data.ai.surrenderImmune = true;
      e.data.ai.activity = { kind: 'attack_run', reason: 'survival_pursuit', targetId: player.id, anchor: null };
      // A wave cohort always arrives with a wing id (waveMaterialization); the pack brain
      // groups its flights by it.
      e.data.ai.wingId = 'swarm:4:test';
      e.data.combat = { targetId: player.id };
      e.data.ai.lawful = false;
      e.data.ai.roe = 'weapons_free';
      e.data.ai.motive = 'arena_contract';
      e.data.ai.engagementTrigger = 'authorized_hostile_spawn';
      e.data.ai.combatDoctrineId = 'pack_pursuit';
      return e;
    });
    const owner = huntOwner(state, sim.bus, tail);
    // The quiet window is the unit test's subject; this run starts at the moment the order is
    // due so the measured claim is the one the packet names: 2.4 km to inside 900 WU in 10 s.
    owner._huntQuietTicks = 6 * 60 - 1;
    native.syncFromEntities(state.entityList);
    state.input.actions = {};
    state.input.aimAngle = 0;
    state.input.fire = false;
    const tai = sim.registry.get('tacticalAI');
    const fly = sim.registry.get(flightV3.name);
    const ports = sim.registry.get('aiPorts');
    const act = sim.registry.get('actions');
    let huntAt = null;
    let withinAt = null;
    let maxSpeed = 0;
    const fired = new Set();
    const start = state.simTime;
    for (let t = 0; t < 30 * 60; t++) {
      state.simTime += DT;
      state.tick += 1;
      state.spatialHash.rebuild(state.entityList);
      owner._cursor = state.tick;
      // The wave owner runs before the AI thinks, exactly as the fixed-step update runs.
      owner._commitHunt();
      if (huntAt == null && owner._huntAnnounced) huntAt = state.simTime;
      tai.update(DT, state);
      act.update(DT, state);
      fly.update(DT, state);
      ports.update(DT, state);
      native.step(DT, state.tick);
      let allInside = true;
      for (const e of tail) {
        const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
        if (d >= 900) allInside = false;
        const speed = Math.hypot(e.vel.x || 0, e.vel.z || 0);
        if (speed > maxSpeed) maxSpeed = speed;
        if (e.data.intent && e.data.intent.fire === true) fired.add(e.id);
      }
      if (huntAt != null && allInside && withinAt == null) withinAt = state.simTime - huntAt;
      if (huntAt != null && state.simTime - huntAt > 22) break;
    }
    assert.ok(huntAt != null, 'the idle pilot was alone long enough for the hunt order');
    assert.ok(withinAt != null && withinAt <= 10,
      `both hostiles must be inside 900 WU within 10 s of the hunt (${withinAt == null ? 'never' : withinAt.toFixed(2) + ' s'})`);
    assert.ok(maxSpeed > 150,
      `the hunt closes at boost speed, not cruise (max ${maxSpeed.toFixed(1)} WU/s)`);
    assert.deepEqual([...fired].sort(), tail.map((e) => e.id).sort(),
      'both hunted hulls open fire once they arrive');
    assert.ok(state.simTime - start < 30, 'the whole chase stays inside half a minute');
  } finally {
    sim.dispose();
  }
});


test('a hunted Bruiser closes from the round-six standoff band and fights', async () => {
  const sim = createSimulation({
    seed: SEED,
    systems: [combat, createTacticalAISystem(), actions, flightV3, weapons, aiPorts],
    updateOrder: [],
  });
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  sim.helpers.combatPhysics = native;
  try {
    const state = sim.state;
    state.mode = 'flight';
    state.run = Object.assign(
      createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
      { wave: 6, phase: 'active' },
    );
    state.physicsRuntime = { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } };
    const player = sim.spawn({
      type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      radius: 8, mass: 100, hull: 100, hullMax: 100, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius: 8, mass: 100, inertiaY: 3200 },
    });
    state.playerId = player.id;
    const bruiser = sim.spawn(makeEnemySpawnSpec('bruiser_brawler', 1, { x: 700, z: 0 }, {}));
    bruiser.data = bruiser.data || {};
    bruiser.data.runCohort = 'survival';
    bruiser.data.ai = bruiser.data.ai || {};
    Object.assign(bruiser.data.ai, {
      spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true,
      moraleImmune: true, surrenderImmune: true, swarmLastStand: true, swarmHunt: true,
      activity: { kind: 'attack_run', reason: 'swarm_hunt:6', targetId: player.id, anchor: null },
      wingId: 'swarm:6:test', lawful: false, roe: 'weapons_free', motive: 'arena_contract',
      engagementTrigger: 'authorized_hostile_spawn', combatDoctrineId: 'brawler_commit',
    });
    bruiser.data.combat = { targetId: player.id };
    native.syncFromEntities(state.entityList);
    state.input.actions = {};
    state.input.aimAngle = 0;
    state.input.fire = false;
    const tai = sim.registry.get('tacticalAI');
    const fly = sim.registry.get(flightV3.name);
    const ports = sim.registry.get('aiPorts');
    const act = sim.registry.get('actions');
    const startD = Math.hypot(bruiser.pos.x - player.pos.x, bruiser.pos.z - player.pos.z);
    let minD = startD;
    let maxSpeed = 0;
    let fired = false;
    const samples = [];
    for (let t = 0; t < 12 * 60; t++) {
      state.simTime += DT;
      state.tick += 1;
      state.spatialHash.rebuild(state.entityList);
      tai.update(DT, state);
      act.update(DT, state);
      fly.update(DT, state);
      ports.update(DT, state);
      native.step(DT, state.tick);
      const d = Math.hypot(bruiser.pos.x - player.pos.x, bruiser.pos.z - player.pos.z);
      minD = Math.min(minD, d);
      maxSpeed = Math.max(maxSpeed, Math.hypot(bruiser.vel.x || 0, bruiser.vel.z || 0));
      fired ||= bruiser.data.intent?.fire === true;
      if (t % 60 === 0) samples.push({ s: state.simTime, d, activity: bruiser.data.ai.activity?.kind, reason: bruiser.data.ai.activity?.reason });
    }
    assert.ok(minD <= 300,
      `a hunt from the 600-800 WU standoff band must reach fighting range inside 12 s (min ${minD.toFixed(1)}; ${JSON.stringify(samples)})`);
    assert.ok(maxSpeed > 100, `the Bruiser closes as a hunt, not a drift (max ${maxSpeed.toFixed(1)})`);
    assert.equal(fired, true, 'the Bruiser opens fire after arriving');
  } finally {
    sim.dispose();
  }
});

test('a marked straggler keeps its brawler attack through the recovery beat', () => {
  const entity = {
    data: {
      ai: {
        passive: false,
        roe: 'weapons_free',
        swarmLastStand: true,
        activity: {
          kind: 'attack_run', reason: 'survival_pursuit', targetId: 1,
          preferredRange: 180, startedTick: 0,
        },
      },
    },
  };
  applyEngagementPosture(entity, {
    doctrineId: 'brawler_commit', phase: 'breakaway', preferredRange: 320,
  }, { tick: 500 });
  assert.equal(entity.data.ai.activity.kind, 'attack_run');
  assert.equal(entity.data.ai.activity.reason, 'survival_pursuit');
});
