import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { SquadCommander } from '../src/ai/squad.js';
import { ObjectiveKind } from '../src/ai/contracts.js';
import { normalizeActivity } from '../src/ai/doctrine.js';
import { evaluateAdventureSense, SENSE_STATE } from '../src/ai/adventureSenses.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { tableSimAuthorityWuFromState } from '../src/render/tabletopPolicy.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { applyAIFiringIntent } from '../src/systems/aiFireIntent.js';

test('the real arena roster commits its whole pack instead of reserving all but two firing lanes', () => {
  const h = squadHarness();
  for (const enemy of h.attackers) {
    enemy.data.runCohort = 'survival';
    enemy.data.ai.forcePlayerTarget = true;
  }
  const roster = h.helpers.aiRoster.liveListSquads(60);
  const frames = h.helpers.aiSensors.liveFramesFor(roster[0].members.map(member => member.id), 60);
  const result = command(roster[0], frames, 47);
  const summary = assignmentSummary(result);
  assert.equal(summary.screenCount, 0);
  assert.equal(summary.targetCounts.reduce((sum, [, count]) => sum + count, 0), h.attackers.length);
});

test('actual SG06 sensor and roster ports allocate two light targets without a five-ship dogpile', () => {
  const h = squadHarness();
  const roster = h.helpers.aiRoster.liveListSquads(60);
  assert.equal(roster.length, 1);
  const memberIds = roster[0].members.map((member) => member.id);
  const frames = h.helpers.aiSensors.liveFramesFor(memberIds, 60);

  const first = command(roster[0], frames, 47);
  const assignments = assignmentSummary(first);
  assert.deepEqual(assignments.targetCounts, [[h.targetA.id, 2], [h.targetB.id, 2]],
    'light/medium targets accept at most two committed attackers each');
  assert.equal(assignments.screenCount, 1, 'overflow attacker screens instead of dogpiling');

  h.state.entityList.reverse();
  buildStepSpatialQuery(h.state);
  const reorderedRoster = h.helpers.aiRoster.liveListSquads(60);
  const reorderedFrames = h.helpers.aiSensors.liveFramesFor(memberIds.slice().reverse(), 60);
  assert.deepEqual(assignmentSummary(command(reorderedRoster[0], reorderedFrames, 47)), assignments,
    'entity insertion and sensor request order cannot change target allocation');

  for (let seed = 1; seed <= 100; seed++) {
    assert.deepEqual(assignmentSummary(command(roster[0], frames, seed)), assignments,
      `seed ${seed} does not chatter deterministic fire assignments`);
  }
});

test('production roster carries deterministic activity metadata into tactical cadence', () => {
  const h = squadHarness();
  const roster = h.helpers.aiRoster.liveListSquads(60);
  const authorityRadius = tableSimAuthorityWuFromState(h.state);
  const byId = new Map(h.attackers.map((entity) => [entity.id, entity]));
  for (const member of roster[0].members) {
    const entity = byId.get(member.id);
    assert.ok(entity);
    assert.equal(member.team, entity.team);
    assert.equal(member.alive, true);
    assert.equal(member.pos, entity.pos);
    assert.equal(member.passive, false);
    assert.equal(member.playerId, h.targetA.id);
    assert.equal(member.playerTeam, h.targetA.team);
    assert.equal(member.authorityOrigin, h.targetA.pos);
    assert.equal(member.authorityRadius, authorityRadius);
  }
});

test('a dense sensor frame reads observer damage once for range and contact confidence', () => {
  const h = squadHarness();
  const observer = h.attackers[0];
  observer.pos = { x: 0, z: 0 };
  observer.data.ai.sensorRange = 1000;
  const targets = Array.from({ length: 32 }, (_, i) => ship(1000 + i, 0, (i + 1) * 10, 0, null));
  installEntities(h.state, [observer, ...targets]);
  h.state.playerId = targets[0].id;
  buildStepSpatialQuery(h.state);
  const sensor = { health: 50, maxHealth: 100 };
  let reads = 0;
  h.state.combat.entities = { [observer.id]: { subsystems: {
    get subsystem_sensor() { reads++; return sensor; },
  } } };

  for (const [tick, health] of [[60, 50], [61, 75]]) {
    h.state.tick = tick;
    sensor.health = health;
    reads = 0;
    const frame = h.helpers.aiSensors.liveFramesFor([observer.id], tick, { ephemeral: true }).get(observer.id);
    const fraction = health / sensor.maxHealth;
    const range = 1000 * (0.35 + fraction * 0.65);
    assert.equal(frame.contacts.length, targets.length);
    for (const contact of frame.contacts) {
      const expected = (1 - contact.pos.x / range) * (0.55 + fraction * 0.45);
      assert.equal(contact.confidence, expected);
    }
    assert.equal(reads, 2, 'one sensor read for frame math and one for the published self subsystem view');
  }
});

test('production sensor batches reuse ephemeral containers without changing durable sensor truth', () => {
  const h = squadHarness();
  const roster = h.helpers.aiRoster.liveListSquads(60);
  const memberIds = roster[0].members.map((member) => member.id);
  const durable = h.helpers.aiSensors.liveFramesFor(memberIds, 60);
  const durableSnapshot = structuredClone([...durable.entries()]);

  const options = { ephemeral: true };
  const ephemeral = h.helpers.aiSensors.liveFramesFor(memberIds, 60, options);
  assert.deepEqual(structuredClone([...ephemeral.entries()]), durableSnapshot,
    'the retained production path must publish byte-equivalent decision inputs');
  const firstFrame = ephemeral.get(memberIds[0]);
  const firstContacts = firstFrame.contacts;

  const repeated = h.helpers.aiSensors.liveFramesFor(memberIds, 60, options);
  assert.equal(repeated, ephemeral, 'production batches reuse the result map');
  assert.equal(repeated.get(memberIds[0]), firstFrame, 'production batches reuse frame records');
  assert.equal(repeated.get(memberIds[0]).contacts, firstContacts,
    'production batches reuse per-member contact arrays');
  assert.notEqual(durable, ephemeral,
    'the public two-argument route remains a durable independent result');

  assert.equal(h.ports._liveSensorBatchRequests.length, 0,
    'candidate request scratch releases every request after the synchronous copy');
  for (const entry of h.ports._liveSensorBatchEntries.slice(0, memberIds.length)) {
    assert.equal(entry.request.out, entry.candidates);
    assert.equal(entry.candidates.length, 0,
      'candidate scratch releases authoritative entity references between decisions');
    assert.equal(Object.isFrozen(entry.candidates), false,
      'ephemeral candidate arrays stay reusable instead of becoming freeze-and-GC garbage');
  }
});

test('squad command keeps pilot-only contacts local and preserves debug counts', () => {
  const config = { minTacticTicks: 0, freezeResults: false };
  const commander = new SquadCommander({ seed: 47, config });
  const squad = {
    id: 'contact_boundary_wing',
    doctrine: 'scavenger',
    faction: 'fixture',
    members: [{
      id: 700,
      preferredRole: 'leader',
      capabilities: ['drive', 'sensor', 'weapon'],
    }],
  };
  commander.registerSquad(squad);

  let commandPayloadReads = 0;
  const pilotContacts = ['hazard', 'projectile', 'waypoint'].map((kind, index) => (
    { kind, id: 9900 + index, hostile: true,
      get confidence() {
        commandPayloadReads++;
        return 1;
      },
    }
  ));
  const perception = {
    tick: 60,
    self: {
      id: 700,
      team: 1,
      pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 },
      rot: 0,
      hullFraction: 1,
      disabled: false,
      tethered: false,
      capabilities: ['drive', 'sensor', 'weapon'],
      factionBehavior: null,
    },
    contacts: pilotContacts.slice(),
    events: [],
  };

  const perceptions = new Map([[700, perception]]);
  const result = commander.update(squad.id, 60, perceptions);

  assert.equal(result.tactic, 'hold_formation',
    'member-only contacts must not alter the squad command picture');
  assert.equal(commandPayloadReads, 0,
    'live squad aggregation avoids reading pilot-only payloads');
  assert.deepEqual(perception.contacts, pilotContacts,
    'pilot perception still carries hazards, projectiles, and waypoints');

  let trace;
  const traced = new SquadCommander({ seed: 47, config, trace: { emit: (entry) => { trace = entry; } } });
  traced.registerSquad(squad);
  assert.deepEqual(traced.update(squad.id, 60, perceptions), result);
  assert.equal(trace.context.hostileContacts, 2,
    'the detailed trace still counts hostile projectiles and waypoints');
});

test('live roster retain keeps identity while propagating pos/activity refreshes', () => {
  const h = squadHarness();
  const first = h.helpers.aiRoster.liveListSquads(60);
  const member = first[0].members[0];
  const entity = h.attackers.find((e) => e.id === member.id);
  const movedPos = { x: 999, z: -999 };
  entity.pos = movedPos;
  entity.activity = { kind: 'loiter' };
  const second = h.helpers.aiRoster.liveListSquads(61);
  assert.equal(second, first, 'unchanged membership retains the roster object');
  assert.equal(second[0].members[0].pos, movedPos, 'mutable pos refreshes onto the retained member');
  assert.equal(second[0].members[0].activity, entity.activity, 'mutable activity refreshes');

  entity.data.ai.squadId = 'reassigned_wing';
  const third = h.helpers.aiRoster.liveListSquads(62);
  assert.notEqual(third, second, 'an identity change rebuilds rather than retains');

  h.helpers.aiRoster.listSquads(63); // frozen call clears the live retain cache
  const fourth = h.helpers.aiRoster.liveListSquads(64);
  assert.notEqual(fourth, third, 'a frozen listSquads between live calls invalidates the cache');
});

test('production firing adapter holds fire for an ally in the predicted lane and recovers cleanly', () => {
  const state = createGameState(91);
  state.tick = 90;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  const shooter = ship(10, 1, 0, 0, combatAI());
  const target = ship(20, 0, 320, 0, null);
  const ally = ship(11, 1, 150, 0, combatAI());
  state.playerId = target.id;
  installEntities(state, [shooter, target, ally]);
  const decision = firingDecision(shooter.id, target.id);

  applyAIFiringIntent(decision, state);
  assert.equal(shooter.data.intent.fire, false, 'ally centered between muzzle and lead point blocks fire');
  assert.equal(shooter.data.intent.fireBlockReason, 'ally_in_lane');
  assert.equal(shooter.data.intent.fireBlockerId, ally.id);
  assert.equal(shooter.data.combat.targetId, target.id, 'holding fire keeps the tactical target');

  ally.pos.z = 80;
  applyAIFiringIntent(decision, state);
  assert.equal(shooter.data.intent.fire, true, 'off-axis ally restores fire on the next decision');
  assert.equal(shooter.data.intent.fireBlockerId, null);

  ally.pos.x = 390;
  ally.pos.z = 0;
  applyAIFiringIntent(decision, state);
  assert.equal(shooter.data.intent.fire, true, 'ally behind the target does not block the shot');
});

test('production firing scans the ready ship-like index instead of the full dense world', () => {
  const state = createGameState(191);
  state.tick = 190;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  const shooter = ship(10, 1, 0, 0, combatAI());
  const target = ship(20, 0, 320, 0, null);
  const ally = ship(11, 1, 150, 0, combatAI());
  state.playerId = target.id;
  installEntities(state, [
    shooter,
    target,
    ally,
    ...Array.from({ length: 400 }, (_, index) => ({
      id: 1_000 + index,
      type: 'asteroid',
      alive: true,
      pos: { x: index, z: index },
    })),
  ]);
  state.entityIndex = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    shipLike: [shooter, target, ally],
    stations: [],
  };
  state.entityList = new Proxy(state.entityList, {
    get(array, property, receiver) {
      if (property === 'filter' || property === Symbol.iterator) {
        throw new Error('full dense entity list must not be scanned by firing authority');
      }
      return Reflect.get(array, property, receiver);
    },
  });

  applyAIFiringIntent(firingDecision(shooter.id, target.id), state);
  assert.equal(shooter.data.intent.fire, false);
  assert.equal(shooter.data.intent.fireBlockerId, ally.id,
    'the indexed view must preserve the exact allied blocker result');
});

test('an Adventure wingman relays contact through the ready ship index or the legacy fallback', () => {
  for (const source of ['indexed', 'stale', 'unready']) {
    const h = squadHarness();
    const player = h.targetA;
    player.pos = { x: 0, z: 0 };
    const observer = h.attackers[0];
    observer.pos = { x: 1_250, z: 0 };
    observer.data.ai.perceptionRange = 900;
    const drone = { ...ship(900, observer.team, 850, 0, null), type: 'drone' };
    installEntities(h.state, [player, observer, drone]);

    if (source === 'indexed') {
      h.state.entityList = new Proxy(h.state.entityList, {
        get(list, key, receiver) {
          if (key === Symbol.iterator) throw new Error('ready wingman lookup must not scan the dense list');
          return Reflect.get(list, key, receiver);
        },
      });
    }
    h.state.entityIndex = {
      __spacefaceEntityIndexV1: true,
      ready: source !== 'unready',
      shipLike: source === 'indexed' ? [player, observer, drone] : [],
      _sourceList: h.state.entityList,
      _sourceLength: source === 'stale' ? 2 : 3,
    };

    assert.equal(evaluateAdventureSense(h.state, observer, player, { nowS: 0 }).state, SENSE_STATE.UNAWARE, source);
    assert.equal(evaluateAdventureSense(h.state, drone, player, { nowS: 1 }).state, SENSE_STATE.ENGAGED, source);
    assert.equal(evaluateAdventureSense(h.state, observer, player, { nowS: 1 }).state, SENSE_STATE.ENGAGED, source);
  }
});

function squadHarness() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 60;
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  const bus = createBus();
  const helpers = {};
  const ports = Object.create(aiPorts);
  ports.init({ state, bus, helpers, registry: { get() { return null; } } });

  const attackers = [];
  for (let index = 0; index < 5; index++) {
    attackers.push(ship(100 + index, 1, index * -18, (index - 2) * 42, combatAI({
      squadId: 'allocation_wing',
      preferredRole: index === 0 ? 'leader' : 'striker',
    })));
  }
  const targetA = ship(200, 0, 520, -90, null);
  const targetB = ship(201, 0, 540, 120, null);
  state.playerId = targetA.id;
  installEntities(state, [...attackers, targetA, targetB]);
  buildStepSpatialQuery(state);
  return { state, helpers, ports, attackers, targetA, targetB };
}

function command(roster, frames, seed) {
  const commander = new SquadCommander({ seed, config: { minTacticTicks: 0 } });
  commander.registerSquad(roster);
  return commander.update(roster.id, 60, frames, null);
}

function assignmentSummary(result) {
  const counts = new Map();
  let screenCount = 0;
  const directives = [...result.directives.values()].sort((a, b) => a.memberId - b.memberId);
  const rows = directives.map((directive) => {
    const objective = directive.objective;
    if (objective.kind === ObjectiveKind.SCREEN) screenCount++;
    else if (objective.targetId != null) counts.set(objective.targetId, (counts.get(objective.targetId) || 0) + 1);
    return [directive.memberId, objective.kind, objective.targetId];
  });
  return {
    rows,
    targetCounts: [...counts.entries()].sort((a, b) => a[0] - b[0]),
    screenCount,
  };
}

function firingDecision(entityId, targetId) {
  return {
    entityId,
    directive: {
      objective: {
        kind: ObjectiveKind.FOCUS,
        targetId,
        reason: 'combat_doctrine:interceptor_flyby:strike',
      },
    },
    action: { actionId: 'action_burst' },
    combatDoctrine: { fireWindow: true },
  };
}

function combatAI(overrides = {}) {
  return {
    squadId: 'fire_wing',
    doctrine: 'scavenger',
    preferredRole: 'striker',
    passive: false,
    motive: 'assigned_interdiction',
    engagementTrigger: 'authorized_hostile_spawn',
    zoneId: 'zone_ceres_ambush',
    approachTelegraph: 'engine_flare',
    noFireResponseWindowS: 1,
    combatDoctrineId: 'interceptor_flyby',
    roe: 'weapons_free',
    forcePlayerTarget: true,
    activity: normalizeActivity({
      kind: 'attack_run',
      reason: 'test_attack_run',
      anchor: { x: 0, z: 0 },
      leashRadius: 2600,
      startedTick: 0,
    }),
    ...overrides,
  };
}

function ship(id, team, x, z, ai) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free',
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 12,
    mass: 32,
    maxSpeed: 140,
    turnRate: 2.4,
    hull: 100,
    hullMax: 100,
    cap: 100,
    capMax: 100,
    data: {
      ...(ai ? { ai } : {}),
      intent: { fire: false },
      combat: {},
      weapons: [{ defId: 'wpn_pulse_laser_s', projSpeed: 420 }],
    },
  };
}

function installEntities(state, entities) {
  state.entities = new Map(entities.map((entity) => [entity.id, entity]));
  state.entityList = entities.slice();
}
