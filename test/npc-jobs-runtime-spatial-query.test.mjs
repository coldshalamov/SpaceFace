import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { registerEntityWorldRecordId } from '../src/world/livingWorldViews.js';
import { NEAR_WORK_TOKEN_BUDGET } from '../src/core/activityScheduler.js';
import {
  buildStepSpatialQuery,
  createNearestEntityQueryService,
  findNearestEntityIdFullScan,
} from '../src/core/spatialQuery.js';
import { createJob, NPC_JOB_KIND, NPC_JOB_PHASE } from '../src/systems/npcJobs.js';
import npcJobsRuntime from '../src/systems/npcJobsRuntime.js';

function entity(id, x, z, {
  type = 'ship',
  team = 2,
  alive = true,
  collides = true,
  radius = 4,
} = {}) {
  return {
    id,
    type,
    team,
    alive,
    collides,
    radius,
    pos: { x, y: 0, z },
    rot: 0,
    data: {},
  };
}

function stateFor(entities) {
  const state = {
    mode: 'flight',
    tick: 0,
    simTime: 0,
    world: { currentSectorId: 'test-sector' },
    entityList: entities,
    entities: new Map(entities.map((value) => [value.id, value])),
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ships: entities.filter((value) => value.type === 'ship'),
    },
    npcJobs: { byId: {} },
  };
  buildStepSpatialQuery(state);
  return state;
}

function createHostileService(state, options = {}) {
  return createNearestEntityQueryService(state, {
    entityType: 'ship',
    team: 1,
    fallbackIndex: 'ships',
    ...options,
  });
}

function transitJob(id) {
  const job = createJob({
    id,
    kind: NPC_JOB_KIND.PATROL,
    route: [
      { id: 'a', pos: { x: 0, z: 0 } },
      { id: 'b', pos: { x: 100, z: 0 } },
    ],
    commissionS: 10,
  }, 47);
  job.phase = NPC_JOB_PHASE.TRANSIT;
  return job;
}

function activeHostile(entity) {
  const ai = entity && entity.data && entity.data.ai;
  return !(ai && (ai.passive === true || ai.roe === 'hold_fire'));
}

test('a courier finds the nearest eligible dock through core publication, removal and ID reuse', t => {
  const sim = createSimulation({ seed: 133, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const courier = sim.spawn(entity(100, 0, 0));
  const dock = (id, x, team, collides = true) => sim.spawn(entity(id, x, 0, { type: 'station', team, collides }));
  dock(1, 3, 1);
  const open = dock(2, 90, 2);
  sim.step();
  const service = createNearestEntityQueryService(state, {
    entityType: 'station', fallbackIndex: 'stations', shadow: true,
    eligibleForRequest: (candidate, request, live) => candidate.team === live.entities.get(request.sourceEntityId).team,
  });
  const nextDock = () => {
    const entry = service.begin().request('courier', courier.id, courier.pos.x, courier.pos.z, 120);
    service.execute();
    return entry.resultId;
  };
  assert.equal(nextDock(), open.id);
  const late = dock(3, 30, 2, false);
  assert.equal(nextDock(), late.id, 'a non-colliding late dock is already in the shared grid');
  sim.helpers.removeEntity(late.id, { immediate: true });
  const replacement = dock(3, 1600, 2);
  assert.equal(replacement.id, late.id);
  assert.equal(nextDock(), open.id, 'the former occupant cannot nominate a distant replacement');
  sim.helpers.removeEntity(open.id, { immediate: true });
  assert.equal(nextDock(), null);
  assert.equal(service.getDiagnostics().spatialBatches, 4);
});

test('a fleet batch keeps each pilot’s radius and tie order across same-tick hull replacement', t => {
  const sim = createSimulation({ seed: 133, systems: [] });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const pilots = [-200, 0, 200].map((x, i) => sim.spawn(entity(101 + i, x, 0)));
  sim.spawn(entity(9, -100, 0, { team: 1 }));
  const low = sim.spawn(entity(3, 100, 0, { team: 1, collides: false }));
  sim.step();
  const service = createHostileService(sim.state, { shadow: true });
  function targets() {
    service.begin();
    for (const pilot of pilots) service.request(pilot.id, pilot.id, pilot.pos.x, 0, 160);
    service.request('boundary', pilots[1].id, 0, 0, 100);
    return service.execute().map(row => row.resultId);
  }
  assert.deepEqual(targets(), [9, 3, 3, null]);
  sim.helpers.removeEntity(low.id, { immediate: true });
  const replacement = sim.spawn(entity(3, 500, 0, { team: 1 }));
  assert.equal(replacement.id, low.id);
  assert.deepEqual(targets(), [9, 9, null, null]);
  assert.equal(service.getDiagnostics().shadowChecks, 8);
});

test('mixed numeric and string dock IDs tie in list order even when cell order is reversed', () => {
  const owner = entity(100, 0, 0);
  const a = entity('7', 80, 0, { type: 'station', collides: false });
  const b = entity(7, -80, 0, { type: 'station' });
  for (const [first, second] of [[a, b], [b, a]]) {
    const state = stateFor([owner, first, second]);
    const service = createNearestEntityQueryService(state, { entityType: 'station', shadow: true });
    const request = service.begin().request('courier', owner.id, 0, 0, 81);
    service.execute();
    assert.equal(request.resultId, first.id);
  }
});

test('eligibility is identical across spatial, fallback, spawn, shadow, and stable ties', () => {
  const owner = entity(100, 0, 0);
  const passiveNear = entity(1, 2, 0, { team: 1 });
  passiveNear.data.ai = { passive: true, roe: 'hold_fire' };
  const holdFireNear = entity(2, 3, 0, { team: 1 });
  holdFireNear.data.ai = { passive: false, roe: 'hold_fire' };
  const highTie = entity(9, 8, 0, { team: 1 });
  highTie.data.ai = { passive: false, roe: 'weapons_free' };
  const lowTie = entity(3, -8, 0, { team: 1 });
  lowTie.data.ai = { passive: false, roe: 'weapons_free' };
  const state = stateFor([owner, passiveNear, holdFireNear, highTie, lowTie]);
  const service = createHostileService(state, { eligible: activeHostile, shadow: true });

  service.begin();
  const spatial = service.request('spatial', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(spatial.resultId, lowTie.id,
    'ineligible nearer hulls do not hide the lower-id active hostile in a stable tie');
  assert.equal(findNearestEntityIdFullScan(state, spatial, {
    entityType: 'ship', team: 1, eligible: activeHostile,
  }), lowTie.id, 'the shadow oracle applies the same eligibility predicate');

  state.tick++;
  service.begin();
  const fallback = service.request('fallback', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(fallback.resultId, lowTie.id, 'before the next prelude the indexed fallback applies eligibility');
  assert.equal(service.getDiagnostics().fallbackBatches, 1);

  buildStepSpatialQuery(state);
  const spawnedPassive = entity(4, 1, 0, { team: 1 });
  spawnedPassive.data.ai = { passive: true, roe: 'hold_fire' };
  const spawnedActive = entity(5, 4, 0, { team: 1 });
  spawnedActive.data.ai = { passive: false, roe: 'weapons_free' };
  for (const candidate of [spawnedPassive, spawnedActive]) {
    state.entityList.push(candidate);
    state.entities.set(candidate.id, candidate);
    service.recordSpawn({ id: candidate.id, entity: candidate });
  }
  service.begin();
  const spawned = service.request('spawned', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(spawned.resultId, spawnedActive.id,
    'same-tick spawn supplements reject passive hulls and retain the active one');
  assert.equal(service.getDiagnostics().shadowMismatches, 0);

  const unfiltered = createHostileService(state);
  unfiltered.begin();
  const legacy = unfiltered.request('legacy-default', owner.id, 0, 0, 20);
  unfiltered.execute();
  assert.equal(legacy.resultId, spawnedPassive.id,
    'omitting eligibility preserves the prior nearest-team-member behavior');

  const diagnosticsState = stateFor([owner, passiveNear, holdFireNear, highTie, lowTie]);
  const diagnosticsFiltered = createHostileService(diagnosticsState, { eligible: activeHostile, shadow: true });
  diagnosticsFiltered.begin();
  diagnosticsFiltered.request('diagnostics-filtered', owner.id, 0, 0, 20);
  diagnosticsFiltered.execute();
  const diagnosticsDefault = createHostileService(diagnosticsState, { shadow: true });
  diagnosticsDefault.begin();
  diagnosticsDefault.request('diagnostics-default', owner.id, 0, 0, 20);
  diagnosticsDefault.execute();
  assert.deepEqual(diagnosticsFiltered.getDiagnostics(), diagnosticsDefault.getDiagnostics(),
    'eligibility changes selection, not default candidate-visit diagnostics or scratch shape');
});

test('per-request eligibility filters before nearest selection and leaves legacy queries unchanged', () => {
  const observer = entity(100, 0, 0, { team: 1 });
  const sameTeamNear = entity(1, 2, 0, { team: 1 });
  const authorizedThreat = entity(2, 8, 0, { team: 1 });
  const state = stateFor([observer, sameTeamNear, authorizedThreat]);
  const perRequest = createNearestEntityQueryService(state, {
    entityType: 'ship',
    fallbackIndex: 'ships',
    eligibleForRequest: (candidate, request, liveState) => {
      const source = liveState.entities.get(request.sourceEntityId);
      return candidate.id !== source.id && candidate.id !== sameTeamNear.id;
    },
    shadow: true,
  });
  perRequest.begin();
  const filtered = perRequest.request('observer', observer.id, 0, 0, 20);
  perRequest.execute();
  assert.equal(filtered.resultId, authorizedThreat.id,
    'a nearer candidate rejected for this observer cannot mask the farther eligible candidate');
  assert.equal(perRequest.getDiagnostics().shadowMismatches, 0,
    'the full-scan shadow oracle applies request-specific eligibility');

  const legacy = createNearestEntityQueryService(state, { entityType: 'ship', fallbackIndex: 'ships' });
  legacy.begin();
  const unchanged = legacy.request('legacy', observer.id, 0, 0, 20);
  legacy.execute();
  assert.equal(unchanged.resultId, sameTeamNear.id,
    'queries without the optional predicate retain their previous nearest-entity behavior');
});

test('nearest hostile batch preserves strict radius, live identity, and stable-id ties', () => {
  const owner = entity(100, 0, 0);
  const highTie = entity(9, 5, 0, { team: 1 });
  const lowTie = entity(3, -5, 0, { team: 1 });
  const stale = entity(1, 1, 0, { team: 1 });
  const wrongType = entity(2, 0.5, 0, { type: 'asteroid', team: 1 });
  const boundary = entity(7, 110, 0, { team: 1 });
  const state = stateFor([owner, highTie, lowTie, stale, wrongType, boundary]);
  state.entities.delete(stale.id);
  stale.alive = false;

  const service = createHostileService(state);
  service.begin();
  const nearest = service.request('near', owner.id, 0, 0, 6);
  const strictBoundary = service.request('boundary', owner.id, 100, 0, 10);
  service.execute();

  assert.equal(nearest.resultId, lowTie.id, 'equal distances use the lower stable entity id');
  assert.equal(strictBoundary.resultId, null, 'an entity exactly on the radius is excluded');
  assert.equal(service.getDiagnostics().spatialBatches, 1);
  assert.equal(service.getDiagnostics().queryRequests, 2);
});

test('nearest hostile service covers non-colliding hulls, same-tick spawns, and prelude fallback', () => {
  const owner = entity(100, 0, 0);
  const unindexed = entity(7, 4, 0, { team: 1, collides: false });
  const state = stateFor([owner, unindexed]);
  const service = createHostileService(state);

  service.begin();
  const exceptional = service.request('exceptional', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(exceptional.resultId, unindexed.id, 'the craft layer includes non-colliding hostiles');

  state.entities.delete(unindexed.id);
  unindexed.alive = false;
  service.recordDestroy({ id: unindexed.id });
  const spawned = entity(5, 3, 0, { team: 1 });
  state.entityList.push(spawned);
  state.entities.set(spawned.id, spawned);
  state.entityIndex.ships.push(spawned);
  service.recordSpawn({ id: spawned.id, entity: spawned });

  service.begin();
  const sameTick = service.request('same-tick', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(sameTick.resultId, spawned.id, 'the grid sees a birth after the prelude');

  state.tick++;
  service.begin();
  const fallback = service.request('fallback', owner.id, 0, 0, 20);
  service.execute();
  assert.equal(fallback.resultId, spawned.id, 'outside a step the service uses the indexed ship domain');
  assert.equal(service.getDiagnostics().fallbackBatches, 1);
});

test('batched hostile results match the full-scan oracle in stable request order across churn', () => {
  const firstOwner = entity(100, 0, 0);
  const secondOwner = entity(101, 100, 0);
  const highTie = entity(9, 5, 0, { team: 1 });
  const lowTie = entity(3, -5, 0, { team: 1 });
  const wrongTeam = entity(4, 1, 0, { team: 2 });
  const wrongType = entity(5, 2, 0, { type: 'asteroid', team: 1 });
  const exactBoundary = entity(7, 120, 0, { team: 1 });
  const stale = entity(8, 1, 0, { team: 1 });
  const state = stateFor([
    firstOwner,
    secondOwner,
    highTie,
    lowTie,
    wrongTeam,
    wrongType,
    exactBoundary,
    stale,
  ]);
  state.entities.delete(stale.id);
  stale.alive = false;

  const service = createHostileService(state, { shadow: true });
  service.begin();
  const first = service.request('job:zeta', firstOwner.id, 0, 0, 6);
  const second = service.request('job:alpha', secondOwner.id, 100, 0, 20);
  assert.deepEqual(
    service.getRequests().map((request) => request.requestId),
    ['job:zeta', 'job:alpha'],
    'batch output order follows stable owner request order rather than spatial bucket order',
  );
  service.execute();

  assert.equal(first.resultId, findNearestEntityIdFullScan(state, first, {
    entityType: 'ship',
    team: 1,
  }));
  assert.equal(first.resultId, lowTie.id, 'equal-distance ties select the lower stable id');
  assert.equal(second.resultId, null, 'empty and exact-radius cases remain empty');

  lowTie.alive = false;
  state.entities.delete(lowTie.id);
  service.recordDestroy({ id: lowTie.id });
  const spawned = entity(2, 2, 0, { team: 1 });
  state.entityList.push(spawned);
  state.entities.set(spawned.id, spawned);
  state.entityIndex.ships.push(spawned);
  service.recordSpawn({ id: spawned.id, entity: spawned });

  service.begin();
  const churned = service.request('job:zeta', firstOwner.id, 0, 0, 6);
  service.execute();
  assert.equal(churned.resultId, findNearestEntityIdFullScan(state, churned, {
    entityType: 'ship',
    team: 1,
  }));
  assert.equal(churned.resultId, spawned.id, 'same-tick spawn replaces a destroyed tie candidate');
  assert.deepEqual(
    {
      checks: service.getDiagnostics().shadowChecks,
      mismatches: service.getDiagnostics().shadowMismatches,
    },
    { checks: 3, mismatches: 0 },
    'the full-scan shadow oracle observes every accepted request without a mismatch',
  );
});

test('hostile-query candidate curve is flat when total population grows from 1x to 5x remotely', () => {
  function sample(totalPopulation) {
    const owner = entity(100, 0, 0);
    const localHostile = entity(1, 10, 0, { team: 1 });
    const remote = [];
    for (let index = 0; index < totalPopulation - 2; index++) {
      remote.push(entity(1000 + index, 10000 + index * 128, 10000, { team: 1 }));
    }
    const state = stateFor([owner, localHostile, ...remote]);
    const service = createHostileService(state, { shadow: true });
    service.begin();
    const request = service.request('job:scale', owner.id, 0, 0, 32);
    service.execute();
    const diagnostics = service.getDiagnostics();
    return {
      population: state.entityList.length,
      resultId: request.resultId,
      requests: diagnostics.lastBatchRequests,
      candidates: diagnostics.lastBatchCandidates,
      scratchGrowth: diagnostics.queryScratchGrowth,
      shadowMismatches: diagnostics.shadowMismatches,
    };
  }

  const current = sample(100);
  const fiveTimes = sample(500);
  assert.equal(fiveTimes.population, current.population * 5);
  assert.equal(fiveTimes.resultId, current.resultId);
  assert.deepEqual(
    { current: current.candidates, fiveTimes: fiveTimes.candidates },
    { current: 1, fiveTimes: 1 },
    'remote population does not increase the one nearby broadphase candidate visit',
  );
  assert.deepEqual(
    { requests: fiveTimes.requests, scratchGrowth: fiveTimes.scratchGrowth },
    { requests: 1, scratchGrowth: 1 },
  );
  assert.equal(current.shadowMismatches + fiveTimes.shadowMismatches, 0);
});

test('nearest hostile requests reuse their high-water storage and release candidate references', () => {
  const owner = entity(100, 0, 0);
  const near = entity(1, 10, 0, { team: 1 });
  const remote = [];
  for (let index = 0; index < 400; index++) {
    remote.push(entity(1000 + index, 10000 + index * 100, 10000, { team: 1 }));
  }
  const state = stateFor([owner, near, ...remote]);
  const service = createHostileService(state);

  service.begin();
  const first = service.request('density', owner.id, 0, 0, 32);
  service.execute();
  const firstOut = first.out;
  const firstSeen = first.seenIds;
  assert.equal(firstOut.length, 0);
  assert.equal(firstSeen.size, 0);

  service.begin();
  const second = service.request('density', owner.id, 0, 0, 32);
  service.execute();

  assert.equal(second, first, 'request records reuse the service high-water pool');
  assert.equal(second.out, firstOut, 'candidate arrays are retained');
  assert.equal(second.seenIds, firstSeen, 'dedupe storage is retained');
  assert.equal(second.resultId, near.id);
  assert.ok(
    service.getDiagnostics().lastBatchCandidates <= 4,
    'candidate work follows nearby density rather than 400 remote hostiles',
  );
  assert.equal(service.getDiagnostics().queryScratchGrowth, 1);
});

test('npcJobsRuntime batches eligible hostile queries and excludes controlled hulls', () => {
  const firstOwner = entity(100, 0, 0);
  const secondOwner = entity(101, 20, 0);
  const controlledOwner = entity(102, 40, 0);
  const hostile = entity(1, 10, 0, { team: 1 });
  const state = stateFor([firstOwner, secondOwner, controlledOwner]);
  state.entityList.push(hostile);
  state.entities.set(hostile.id, hostile);
  // Runtime authority requires the retained hull marker to agree with the job bag. Without these
  // production-shaped markers, the first entry correctly aborts the obsolete batch before it can
  // touch later entries, so this fixture would not be testing batched threat reconciliation.
  firstOwner.data.jobId = 'job:first';
  secondOwner.data.jobId = 'job:second';
  controlledOwner.data.jobId = 'job:controlled';
  state.npcJobs.byId = {
    'job:first': {
      job: { phase: NPC_JOB_PHASE.TRANSIT, corrupt: false },
      entityId: firstOwner.id,
      lastAdvanceSimT: 0,
      threatId: null,
    },
    'job:second': {
      job: { phase: NPC_JOB_PHASE.TRANSIT, corrupt: false },
      entityId: secondOwner.id,
      lastAdvanceSimT: 0,
      threatId: null,
    },
    'job:controlled': {
      job: { phase: NPC_JOB_PHASE.TRANSIT, corrupt: false },
      entityId: controlledOwner.id,
      lastAdvanceSimT: 0,
      threatId: null,
      control: { claimId: 'heist:test' },
    },
  };

  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => {};
  runtime._threatQueries = createHostileService(state);
  runtime._threatQueries.recordSpawn({ id: hostile.id, entity: hostile });

  runtime.update(0, state);

  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 1);
  assert.equal(state.npcJobs.byId['job:first'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:second'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:first'].threatId, hostile.id);
  assert.equal(state.npcJobs.byId['job:second'].threatId, hostile.id);
  assert.equal(state.npcJobs.byId['job:controlled'].job.phase, NPC_JOB_PHASE.TRANSIT);
  assert.equal(state.npcJobs.byId['job:controlled'].threatId, null);

  const ownerFacts = runtime.threatQueryDiagnostics();
  assert.equal(ownerFacts.schema, 'spaceface.npcJobsThreatQueryDiagnostics.v1');
  assert.equal(ownerFacts.available, true);
  assert.equal(ownerFacts.queryBatches, 1);
  assert.equal(ownerFacts.queryRequests, 2);
  assert.equal(ownerFacts.queryResults, 2);
  assert.equal(ownerFacts.lastBatchRequests, 2);
  ownerFacts.queryBatches = 999;
  assert.equal(runtime.threatQueryDiagnostics().queryBatches, 1,
    'the owner publishes a detached snapshot rather than mutable retained counters');
});

test('npcJobsRuntime ignores nearer passive and hold-fire team-1 hulls for flee', () => {
  const owner = entity(100, 0, 0);
  const passiveNear = entity(1, 2, 0, { team: 1 });
  passiveNear.data.ai = { passive: true, roe: 'hold_fire' };
  const holdFireNear = entity(2, 3, 0, { team: 1 });
  holdFireNear.data.ai = { passive: false, roe: 'hold_fire' };
  const activeFar = entity(5, 5, 0, { team: 1 });
  activeFar.data.ai = { passive: false, roe: 'weapons_free' };
  const state = stateFor([owner, passiveNear, holdFireNear, activeFar]);
  state.npcJobs.byId = {
    'job:owner': {
      job: { phase: NPC_JOB_PHASE.TRANSIT, corrupt: false },
      entityId: owner.id,
      lastAdvanceSimT: 0,
      threatId: null,
    },
  };
  const bus = { on() {}, emit() {} };
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => {};

  runtime.update(0, state);

  assert.equal(state.npcJobs.byId['job:owner'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, activeFar.id,
    'the farther active hostile remains visible behind nearer ineligible hulls');
});

test('npcJobsRuntime uses observer hostility before nearest selection and preserves civilian flee rules', () => {
  const owner = entity(100, 0, 0, { team: 1 });
  owner.factionId = 'faction_reach';
  owner.data.jobId = 'job:owner';
  const sameFactionAlly = entity(1, 20, 0, { team: 1 });
  sameFactionAlly.factionId = 'faction_reach';
  sameFactionAlly.data.ai = { passive: false, roe: 'weapons_free' };
  const fartherIncidentHostile = entity(5, 80, 0, { team: 1 });
  fartherIncidentHostile.factionId = 'faction_reach';
  fartherIncidentHostile.data.ai = {
    passive: false,
    roe: 'weapons_free',
    lawful: true,
    securityTargetId: owner.id,
  };
  const state = stateFor([owner, sameFactionAlly, fartherIncidentHostile]);
  state.npcJobs.byId = {
    'job:owner': { job: transitJob('job:owner'), entityId: owner.id, lastAdvanceSimT: 0, threatId: null },
  };
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => {};
  runtime.update(0, state);
  assert.equal(state.npcJobs.byId['job:owner'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, fartherIncidentHostile.id,
    'canonical same-team incident hostility survives a nearer armed ally');

  const crossTeamOwner = entity(300, 0, 0, { team: 1 });
  crossTeamOwner.data.jobId = 'job:cross-team';
  const crossTeamHostile = entity(301, 70, 0, { team: 0 });
  const crossTeamState = stateFor([crossTeamOwner, crossTeamHostile]);
  crossTeamState.npcJobs.byId = {
    'job:cross-team': {
      job: transitJob('job:cross-team'), entityId: crossTeamOwner.id, lastAdvanceSimT: 0, threatId: null,
    },
  };
  const crossTeamRuntime = Object.create(npcJobsRuntime);
  crossTeamRuntime.init({ state: crossTeamState, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  crossTeamRuntime._sink = () => {};
  crossTeamRuntime._drive = () => {};
  crossTeamRuntime.update(0, crossTeamState);
  assert.equal(crossTeamState.npcJobs.byId['job:cross-team'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(crossTeamState.npcJobs.byId['job:cross-team'].threatId, crossTeamHostile.id,
    'observer hostility can select a canonical threat outside the former team-1 prefilter');

  const neutralOwner = entity(200, 0, 0, { team: 2 });
  neutralOwner.data.jobId = 'job:neutral';
  const hostileReach = entity(201, 80, 0, { team: 1 });
  hostileReach.data.ai = { passive: false, roe: 'weapons_free' };
  const neutralState = stateFor([neutralOwner, hostileReach]);
  neutralState.npcJobs.byId = {
    'job:neutral': { job: transitJob('job:neutral'), entityId: neutralOwner.id, lastAdvanceSimT: 0, threatId: null },
  };
  const neutralRuntime = Object.create(npcJobsRuntime);
  neutralRuntime.init({ state: neutralState, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  neutralRuntime._sink = () => {};
  neutralRuntime._drive = () => {};
  neutralRuntime.update(0, neutralState);
  assert.equal(neutralState.npcJobs.byId['job:neutral'].job.phase, NPC_JOB_PHASE.FLEE,
    'neutral civilian traffic still flees an active team-1 threat');
});

test('npcJobsRuntime does not flee from a same-faction armed ally and still recognizes wanted player', () => {
  const owner = entity(100, 0, 0, { team: 1 });
  owner.factionId = 'faction_reach';
  owner.data.jobId = 'job:owner';
  const ally = entity(1, 30, 0, { team: 1 });
  ally.factionId = 'faction_reach';
  ally.data.ai = { passive: false, roe: 'weapons_free' };
  const state = stateFor([owner, ally]);
  state.npcJobs.byId = {
    'job:owner': { job: transitJob('job:owner'), entityId: owner.id, lastAdvanceSimT: 0, threatId: null },
  };
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => {};
  runtime.update(0, state);
  assert.equal(state.npcJobs.byId['job:owner'].job.phase, NPC_JOB_PHASE.TRANSIT);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, null,
    'team and faction allies remain non-hostile even with weapons-free ROE');

  const civilian = entity(200, 0, 0, { team: 2 });
  civilian.data.jobId = 'job:civilian';
  const player = entity(201, 40, 0, { team: 0 });
  const wantedState = stateFor([civilian, player]);
  wantedState.playerId = player.id;
  wantedState.player = { heat: 0.2 };
  wantedState.npcJobs.byId = {
    'job:civilian': { job: transitJob('job:civilian'), entityId: civilian.id, lastAdvanceSimT: 0, threatId: null },
  };
  const wantedRuntime = Object.create(npcJobsRuntime);
  wantedRuntime.init({ state: wantedState, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  wantedRuntime._sink = () => {};
  wantedRuntime._drive = () => {};
  wantedRuntime.update(0, wantedState);
  assert.equal(wantedState.npcJobs.byId['job:civilian'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(wantedState.npcJobs.byId['job:civilian'].threatId, player.id,
    'the explicit wanted-player proximity rule remains intact');
});

test('rotating threat slices reach every selected civilian across wrap without raising the sensor budget', () => {
  const budget = NEAR_WORK_TOKEN_BUDGET;
  const civilians = Array.from({ length: budget + 3 }, (_, i) => entity(100 + i, i, 0));
  const hostile = entity(1, 30, 0, { team: 1 });
  const state = stateFor([...civilians, hostile]);
  // Opposite insertion order to the scheduler's sorted ids, including across the wrap.
  for (const ship of [...civilians].reverse()) {
    const id = ship.data.jobId = 'job:' + ship.id;
    state.npcJobs.byId[id] = { job: transitJob(id), entityId: ship.id, lastAdvanceSimT: 0, threatId: null };
  }
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  state.tick = 100;
  buildStepSpatialQuery(state);
  runtime.update(1 / 60, state);
  const fleeing = () => civilians.filter(ship => state.npcJobs.byId[ship.data.jobId].threatId === hostile.id);
  assert.deepEqual(fleeing().map(ship => ship.id), civilians.slice(0, budget).map(ship => ship.id));
  assert.equal(runtime.threatQueryDiagnostics().lastBatchRequests, budget);
  state.tick += 4;
  buildStepSpatialQuery(state);
  state.simTime += 4 / 60;
  runtime.update(1 / 60, state);
  assert.equal(fleeing().length, civilians.length);
  assert.equal(runtime.threatQueryDiagnostics().lastBatchRequests, budget);
});

test('virtual worker misses sleep until registration, loss or a restored carrier changes the lane', t => {
  const sim = createSimulation({ seed: 17, systems: [npcJobsRuntime] });
  t.after(() => sim.dispose());
  const runtime = sim.registry.get('npcJobsRuntime');
  const { state } = sim;
  state.mode = 'flight';
  const hull = sim.spawn(entity(44, 30, 0));
  sim.step(1 / 60);
  const values = state.entities.values.bind(state.entities);
  let walks = 0;
  state.entities.values = () => { walks++; return values(); };
  const lookup = () => runtime._findEntityByRecordId('unloaded-shift');
  assert.equal(lookup(), null);
  const firstMiss = walks;
  for (let i = 0; i < 12; i++) assert.equal(lookup(), null);
  assert.equal(walks, firstMiss, 'an unchanged absent worker does not walk the world again');
  hull.data.worldRecordId = 'unloaded-shift';
  registerEntityWorldRecordId(state.entityIndex, hull);
  assert.equal(lookup(), hull);
  sim.helpers.removeEntity(hull.id, { immediate: true });
  assert.equal(lookup(), null);
  const restored = sim.spawn({ ...entity(hull.id, 10, 0), data: { worldRecordId: 'unloaded-shift' } });
  assert.equal(lookup(), restored);
});

test('npcJobsRuntime senses threats at deterministic 15 Hz while advancing and driving every fixed tick', () => {
  const owner = entity(100, 0, 0);
  const hostile = entity(1, 900, 0, { team: 1 });
  owner.data.jobId = 'job:owner';
  const state = stateFor([owner, hostile]);
  state.tick = 100;
  buildStepSpatialQuery(state);
  const job = transitJob('job:owner');
  state.npcJobs.byId = {
    'job:owner': {
      job,
      entityId: owner.id,
      lastAdvanceSimT: 0,
      threatId: null,
    },
  };

  let driveCalls = 0;
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus: { on() {}, emit() {} }, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => { driveCalls++; };
  runtime._threatQueries = createHostileService(state);

  runtime.update(1 / 60, state);
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 1, 'the first fixed tick senses immediately');
  const afterFirstAdvance = job.simTime;

  hostile.pos.x = 10;
  for (const tick of [101, 102, 103]) {
    state.tick = tick;
    buildStepSpatialQuery(state);
    state.simTime += 1 / 60;
    runtime.update(1 / 60, state);
  }
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 1, 'three intervening fixed ticks reuse the last threat decision');
  assert.equal(job.phase, NPC_JOB_PHASE.TRANSIT, 'threat reconciliation waits for the next sensor tick');
  assert.equal(driveCalls, 4, 'civilian drive still runs on every fixed tick');
  assert.ok(job.simTime > afterFirstAdvance, 'the durable job clock still advances on skipped sensor ticks');

  state.tick = 104;
  buildStepSpatialQuery(state);
  state.simTime += 1 / 60;
  runtime.update(1 / 60, state);
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 2, 'the fourth fixed tick performs the next deterministic sensor batch');
  assert.equal(job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, hostile.id);
  assert.equal(driveCalls, 5);
});

test('npcJobsRuntime entity spawn and destroy events force immediate threat refresh', () => {
  const owner = entity(100, 0, 0);
  owner.data.jobId = 'job:owner';
  const state = stateFor([owner]);
  state.tick = 200;
  buildStepSpatialQuery(state);
  state.npcJobs.byId = {
    'job:owner': {
      job: transitJob('job:owner'),
      entityId: owner.id,
      lastAdvanceSimT: 0,
      threatId: null,
    },
  };
  const listeners = new Map();
  const bus = {
    on(name, listener) {
      let list = listeners.get(name);
      if (!list) listeners.set(name, (list = []));
      list.push(listener);
    },
    off() {},
    emit(name, payload) {
      for (const listener of listeners.get(name) || []) listener(payload);
    },
  };
  const runtime = Object.create(npcJobsRuntime);
  runtime.init({ state, bus, helpers: {}, registry: {} });
  runtime._sink = () => {};
  runtime._drive = () => {};

  runtime.update(0, state);
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 1);

  state.tick = 201;
  buildStepSpatialQuery(state);
  const hostile = entity(1, 10, 0, { team: 1, collides: false });
  state.entityList.push(hostile);
  state.entities.set(hostile.id, hostile);
  state.entityIndex.ships.push(hostile);
  bus.emit('entity:spawned', { id: hostile.id, entity: hostile });
  runtime.update(0, state);
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 2, 'a same-tick spawn bypasses the ordinary four-tick cadence');
  assert.equal(state.npcJobs.byId['job:owner'].job.phase, NPC_JOB_PHASE.FLEE);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, hostile.id);

  state.tick = 202;
  buildStepSpatialQuery(state);
  hostile.alive = false;
  state.entities.delete(hostile.id);
  bus.emit('entity:destroyed', { id: hostile.id, entityId: hostile.id });
  runtime.update(0, state);
  assert.equal(runtime.threatQueryDiagnostics().spatialBatches, 3, 'a same-tick destroy also bypasses the ordinary cadence');
  assert.equal(state.npcJobs.byId['job:owner'].job.phase, NPC_JOB_PHASE.TRANSIT);
  assert.equal(state.npcJobs.byId['job:owner'].threatId, null);
});
