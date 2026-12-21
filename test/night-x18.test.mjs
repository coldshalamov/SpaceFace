import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NPC_JOB_PHASE } from '../src/systems/npcJobs.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { fieldDepletion as fieldDepletionBase } from '../src/systems/fieldDepletion.js';
import { save } from '../src/save/saveSystem.js';
import { hash32 } from '../src/core/rng.js';
import {
  NPC_JOB_MIRROR_CONTRACT,
  projectNpcJobsById,
} from '../src/sim/runtime/npcJobsMirror.js';

// X18 (absorbs R261/R488): the miner-retarget pass, the job-owned persistence
// sweep and the npcJobs mirror publish must not rescan the same live scope
// per job, retain a dead/replaced entity, or widen the worker payload.
// Harness mirrors test/seam-depletion.test.mjs (real sim, real assign/retarget).

const SECTOR_ID = 'sector_test_mining_ecology';
const OLD_FIELD = 'field_old_seam';
const EXHAUSTED = 0.12; // NPC_MINER_SEAM_EXHAUSTED_DEPLETION (npcJobsRuntime)

function rock(sim, pos, fieldId) {
  return sim.spawn({
    type: 'asteroid', pos: { ...pos }, vel: { x: 0, z: 0 },
    radius: 18, data: { fieldId, typeId: 'ast_metallic', yieldU: 18 },
  });
}

function boot(seed = 104) {
  const sim = createSimulation({
    seed,
    systems: [npcJobsRuntime, fieldDepletionBase, save],
    updateOrder: [npcJobsRuntime, fieldDepletionBase],
  });
  const events = [];
  sim.bus.on('npcjobs:minerRelocated', (payload) => events.push(structuredClone(payload)));
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = SECTOR_ID;
  sim.state.player.credits = 777;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 6, flags: { persistent: true },
  });
  sim.state.playerId = player.id;
  sim.spawn({
    type: 'station', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 40, data: { stationId: 'station_test_refinery' },
  });
  const h = {
    sim,
    jobs: sim.registry.get('npcJobsRuntime'),
    events,
    oldRock: rock(sim, { x: 280, z: 0 }, OLD_FIELD),
    // Anchor (route[0] at 0,0): d2 274000 < 584000, so the sorted head is
    // [freshNear, freshFar] under the selection comparator (depletion and
    // surveyed tie at 0/null; distance decides before fieldId/tie).
    freshNear: rock(sim, { x: 520, z: 60 }, 'field_fresh_near'),
    freshFar: rock(sim, { x: 760, z: -80 }, 'field_fresh_far'),
  };
  return h;
}

function addMiner(h, recordId) {
  const hull = h.sim.spawn({
    type: 'ship', team: 2, pos: { x: h.oldRock.pos.x, z: h.oldRock.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 7,
    data: { trafficRole: 'miner', worldRecordId: recordId },
  });
  const jobId = h.sim.helpers.npcJobs.assign(hull, {
    kind: 'miner',
    sectorId: SECTOR_ID,
    route: [
      { id: 'home:station_test_refinery', label: 'Refinery', pos: { x: 0, z: 0 } },
      { id: `field:${h.oldRock.id}`, label: 'Belt', pos: { x: h.oldRock.pos.x, z: h.oldRock.pos.z }, targetRef: 'field:extra_drop' },
    ],
  });
  assert.equal(jobId, 'job:' + recordId);
  const entry = h.sim.helpers.npcJobs.get(jobId);
  // A retarget-safe stop: routeIndex 0 + UNLOAD (_minerFieldRetargetSafe).
  entry.job.phase = NPC_JOB_PHASE.UNLOAD;
  entry.job.routeIndex = 0;
  entry.job.progress = 0;
  return { hull, jobId, entry, job: entry.job };
}

function exhaust(h, simTime = 10) {
  h.sim.state.simTime = simTime;
  h.sim.state.fieldDepletion.fields[OLD_FIELD] = { depletion: EXHAUSTED };
  h.sim.bus.emit('fieldDepletion:changed', {
    fieldId: OLD_FIELD, depleted: EXHAUSTED, sectorId: SECTOR_ID, reason: 'field_depleted',
  });
}

const update = (h) => h.jobs.update(0, h.sim.state);

// The spread pick, re-derived from fixture constants only: sorted head above,
// pool = whole head (no survey marks), spread = min(4, pool.length), index =
// hash32(seed, 'miner-field-retarget-spread', oldFieldId, jobId) % spread.
function expectedPick(h, jobId, sortedHead) {
  const seed = h.sim.state.meta.seed || 1;
  const spread = Math.min(4, sortedHead.length);
  return sortedHead[hash32(seed, 'miner-field-retarget-spread', OLD_FIELD, jobId) % spread];
}

test('(a) miner retarget picks the hand-derived fresh rock and rewrites only the field waypoint', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const m = addMiner(h, 'wr_test_miner');
  const expected = expectedPick(h, m.jobId, [h.freshNear, h.freshFar]);

  exhaust(h, 10);
  // The depletion event applies field cadence at once: t=(0.12-0.04)/(0.12-0.04)=1
  // over [30..54]s -> workS 54 (_applyMinerFieldCadence via _onFieldDepletionChanged).
  assert.equal(m.job.workS, 54);

  update(h);
  assert.equal(h.events.length, 1);
  assert.deepEqual(h.events[0], {
    jobId: m.jobId,
    minerId: m.hull.id,
    fromFieldId: OLD_FIELD,
    toFieldId: expected.data.fieldId,
    fromAsteroidId: h.oldRock.id,
    toAsteroidId: expected.id,
    sectorId: SECTOR_ID,
    depletion: EXHAUSTED,
    simTime: 10,
    reason: 'field_depleted',
    surveyMark: null,
  });
  assert.equal(m.job.route[1].id, `field:${expected.id}`);
  assert.equal(m.job.route[1].label, 'Fresh Belt');
  assert.deepEqual(m.job.route[1].pos, { x: expected.pos.x, z: expected.pos.z });
  assert.equal(Object.hasOwn(m.job.route[1], 'targetRef'), false, 'stale field targetRef is deleted on retarget');
  assert.equal(m.job.route[0].id, 'home:station_test_refinery', 'home leg untouched');
  assert.equal(m.job.workS, 30, 'moved miner resets to base cadence');
  assert.equal(h.sim.state.player.credits, 777, 'retarget never writes economy');
});

test('(b) target death during reassignment: the next miner takes the survivor, never the corpse', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const a = addMiner(h, 'wr_miner_a');
  const b = addMiner(h, 'wr_miner_b');
  // Sorted job order is job:wr_miner_a then job:wr_miner_b (_retargetMinerJobsForField).
  const aPick = expectedPick(h, a.jobId, [h.freshNear, h.freshFar]);
  const survivor = aPick === h.freshNear ? h.freshFar : h.freshNear;
  let routeWhenKilled = null;
  h.sim.bus.on('npcjobs:minerRelocated', (p) => {
    if (p.jobId !== a.jobId) return;
    routeWhenKilled = a.job.route[1].id;
    h.sim.helpers.removeEntity(aPick.id, { immediate: true });
  });

  exhaust(h, 10);
  update(h);

  assert.equal(routeWhenKilled, `field:${aPick.id}`, 'first miner bound the rock before it died');
  assert.equal(a.job.route[1].id, `field:${aPick.id}`, 'the completed assignment stands this pass');
  assert.equal(h.sim.state.entities.get(aPick.id), undefined, 'fixture: the pick really is gone');
  // Second miner re-enumerates live rocks: pool is the sole survivor, spread 1.
  assert.equal(b.job.route[1].id, `field:${survivor.id}`);
  assert.equal(h.events.length, 2);
  assert.equal(h.events[1].jobId, b.jobId);
  assert.equal(h.events[1].toAsteroidId, survivor.id);
});

test('(c) unloaded sector: retarget parks the job on its route and drops the pending field', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const m = addMiner(h, 'wr_parked_miner');

  exhaust(h, 10);
  h.sim.state.world.currentSectorId = 'sector_elsewhere';
  update(h);

  assert.equal(h.events.length, 0);
  assert.equal(m.job.route[1].id, `field:${h.oldRock.id}`, 'other-sector jobs are skipped, route parked');
  assert.equal(h.jobs._pendingMinerFieldRetargets.size, 0, 'matched=0 so keepPending is false and the pending entry drops');

  h.sim.state.world.currentSectorId = SECTOR_ID;
  update(h);
  assert.equal(h.events.length, 0, 'dropped pending does not retry at dt=0');
  assert.equal(m.job.route[1].id, `field:${h.oldRock.id}`);
});

test('(d) same numeric id, new life: the virtual job rebinds the replacement hull, not the dead object', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const m = addMiner(h, 'wr_same_life');
  const oldHull = m.hull;
  const oldId = oldHull.id;
  const oldGen = oldHull.occupantGeneration;
  assert.ok(Number.isSafeInteger(oldGen) && oldGen > 0, 'spawn stamps the occupant generation');

  // Sector exit virtualizes the job: no live link is retained on the entry.
  h.sim.bus.emit('sector:exit', { sectorId: SECTOR_ID });
  assert.equal(m.entry.entityId, null);
  assert.equal(m.entry.entityRef, null);

  // The old hull dies while away; its numeric slot is recycled by a fresh
  // materialization of the same world record (new object, new generation).
  assert.equal(h.sim.helpers.removeEntity(oldId, { immediate: true }), true);
  const replacement = h.sim.spawn({
    type: 'ship', team: 2, pos: { x: h.oldRock.pos.x, z: h.oldRock.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 7,
    data: { trafficRole: 'miner', worldRecordId: 'wr_same_life', sectorId: SECTOR_ID },
  });
  assert.equal(replacement.id, oldId, 'fixture relies on entity id recycling');
  assert.notEqual(replacement, oldHull);
  assert.notEqual(replacement.occupantGeneration, oldGen, 'same id, new life');

  h.sim.bus.emit('sector:enter', { sectorId: SECTOR_ID });
  update(h);

  assert.equal(m.entry.entityRef, replacement, 'job binds the NEW hull object at the recycled id');
  assert.notEqual(m.entry.entityRef, oldHull, 'the dead object is not retained');
  assert.equal(m.entry.entityId, oldId);
  assert.equal(replacement.data.jobId, m.jobId);
  assert.equal(h.jobs._entryActorForCleanup(m.entry), replacement, 'cleanup resolves the exact bound object');
  const projected = projectNpcJobsById(h.jobs._byId());
  assert.equal(projected[m.jobId].entityId, oldId, 'mirror carries the numeric id; identity lives in the worker binding');
});

test('(e) cancelled job: release deletes the row and no retarget or sweep resurrects it', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const m = addMiner(h, 'wr_cancelled');
  assert.equal(m.hull.flags.persistent, true, 'assign stamps the mid-job persistence mark');

  assert.equal(h.sim.helpers.npcJobs.release(m.jobId), true);
  assert.equal(h.jobs._byId()[m.jobId], undefined);
  assert.equal(m.hull.data.jobId, undefined);
  assert.notEqual(m.hull.flags?.persistent, true, 'unanchored mark sheds at release');

  exhaust(h, 10);
  update(h);
  assert.equal(h.events.length, 0);
  assert.equal(h.jobs._byId()[m.jobId], undefined, 'retarget pass does not resurrect a released job');

  h.jobs._sweepJobOwnedPersistence();
  assert.equal(h.jobs._byId()[m.jobId], undefined);
  assert.notEqual(m.hull.flags?.persistent, true, 'sweep keeps the dead mark dropped');
  assert.deepEqual(projectNpcJobsById(h.jobs._byId()), {});
});

// A worker-realm entry carrying bulk the mirror must never ship (shape pinned in (h)).
function mirrorEntry(jobId) {
  return {
    kind: 'miner',
    sectorId: SECTOR_ID,
    worldRecordId: 'wr_' + jobId,
    entityId: 42,
    control: { claimId: 'c1', holder: 77 },
    towAssist: { targetId: 9 },
    lastAdvanceSimT: 5,
    threatId: 'threat:transient',
    towTargetId: 9,
    job: {
      schema: 'npc_jobs_v1', id: jobId, kind: 'miner', phase: 'transit',
      progress: 0.25, sequence: 7, simTime: 12, materialized: true, corrupt: false,
      routeIndex: 1, loopCount: 3, heading: 1.2, speed: 44, rngSeed: 1, workS: 30,
      route: [{ id: 'field:7', pos: { x: -100, z: -200, y: 5 }, label: 'Belt', targetRef: 'field:7', workerOnly: 'drop' }],
      payload: {
        role: 'miner', activityRunSeq: 4, manifest: { iron: 3 },
        pallasSeamFinished: true, pallasSeamWaiting: false, pallasSeamUnavailable: 'yes',
        claimDepot: { bodyId: 'claim:x', legSeq: 2, extra: 'drop' },
      },
    },
  };
}

test('(f) mirror deletion: a deleted row stays deleted across projections and sweeps, holding no refs', (t) => {
  const src = { 'job:x': mirrorEntry('job:x'), 'job:y': mirrorEntry('job:y') };
  const p1 = projectNpcJobsById(src);
  assert.deepEqual(Object.keys(p1), ['job:x', 'job:y']);
  // The projection is a fresh graph: mutating worker authority afterwards
  // cannot reach the published row (no retained route/payload objects).
  src['job:y'].job.route[0].pos.x = 99999;
  src['job:y'].job.payload.claimDepot.bodyId = 'claim:mutated';
  assert.equal(p1['job:y'].job.route[0].pos.x, -100);
  assert.equal(p1['job:y'].job.payload.claimDepot.bodyId, 'claim:x');
  assert.notEqual(p1['job:y'], src['job:y']);
  assert.notEqual(p1['job:y'].job, src['job:y'].job);

  delete src['job:x'];
  const p2 = projectNpcJobsById(src);
  assert.deepEqual(Object.keys(p2), ['job:y']);
  assert.deepEqual(projectNpcJobsById(src), p2, 'republish does not resurrect the deleted row');

  // Runtime half: a released job's row stays gone through sweep + update + publish.
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const m = addMiner(h, 'wr_mirror_gone');
  h.sim.helpers.npcJobs.release(m.jobId);
  assert.equal(Object.hasOwn(projectNpcJobsById(h.jobs._byId()), m.jobId), false);
  h.jobs._sweepJobOwnedPersistence();
  update(h);
  assert.equal(Object.hasOwn(projectNpcJobsById(h.jobs._byId()), m.jobId), false);
  assert.equal(h.jobs._byId()[m.jobId], undefined);
});

test('(g) one retarget pass does bounded work: lookups do not multiply per matched miner', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  // Second rock in field_fresh_near: per-rock reads of that field's depletion
  // and survey mark were the repeated searches the memo removes.
  rock(h.sim, { x: 540, z: 10 }, 'field_fresh_near');
  addMiner(h, 'wr_count_1');
  addMiner(h, 'wr_count_2');
  addMiner(h, 'wr_count_3');

  exhaust(h, 10); // the event's own cadence runs before counting starts

  // Base-shape derivations for a 3-miner pass (3 candidates in 2 fresh fields):
  //   cadence 3 (once per matched miner, each rescanning all jobs)
  //   asteroid 12 (retarget 3 + cadence scans 3x3)
  //   marks 12 (per-rock 3x3 selections + 3 moved receipts)
  //   depletion 12 (per matched job 3 + per-rock 3x3)
  const counts = { cadence: 0, asteroid: 0, marks: 0, depletion: 0 };
  const counted = (name, key) => {
    const orig = h.jobs[name].bind(h.jobs);
    h.jobs[name] = (...args) => { counts[key]++; return orig(...args); };
  };
  counted('_applyMinerFieldCadence', 'cadence');
  counted('_asteroidForFieldWaypoint', 'asteroid');
  counted('_freshSurveyMark', 'marks');
  counted('_fieldDepletionValue', 'depletion');

  update(h);

  assert.equal(h.events.length, 3, 'all three miners still relocate');
  assert.equal(counts.cadence, 1, 'field cadence applies once per pass, at the first match');
  assert.ok(counts.asteroid <= 6, `retarget 3 + one cadence scan 3 (base 12), got ${counts.asteroid}`);
  assert.ok(counts.marks <= 9, `2 fields x 3 selections + 3 moved receipts (base 12), got ${counts.marks}`);
  assert.ok(counts.depletion <= 7, `first-match read 1 + 2 fields x 3 selections (base 12), got ${counts.depletion}`);
});

test('(h) mirror payload shape is exactly the contracted projection — no field added or widened', () => {
  const src = { 'job:x': mirrorEntry('job:x') };
  const before = structuredClone(src);
  const projected = projectNpcJobsById(src)['job:x'];
  assert.deepEqual(src, before, 'projection never mutates worker authority');
  assert.deepEqual(projected, {
    kind: 'miner',
    sectorId: SECTOR_ID,
    worldRecordId: 'wr_job:x',
    entityId: 42,
    control: true,
    towAssist: true,
    job: {
      schema: 'npc_jobs_v1', id: 'job:x', kind: 'miner', phase: 'transit',
      progress: 0.25, sequence: 7, simTime: 12, materialized: true, corrupt: false,
      routeIndex: 1, loopCount: 3,
      route: [{ id: 'field:7', pos: { x: -100, z: -200 }, label: 'Belt', targetRef: 'field:7' }],
      payload: {
        role: 'miner', activityRunSeq: 4,
        pallasSeamFinished: true, pallasSeamWaiting: false,
        claimDepot: { bodyId: 'claim:x', legSeq: 2 },
      },
    },
  });
  assert.deepEqual(Object.keys(projected),
    ['kind', 'sectorId', 'worldRecordId', 'entityId', 'control', 'towAssist', 'job']);
  assert.deepEqual(Object.keys(projected.job),
    ['schema', 'id', 'kind', 'phase', 'progress', 'sequence', 'simTime', 'materialized', 'corrupt', 'routeIndex', 'loopCount', 'route', 'payload']);
  assert.deepEqual(Object.keys(projected.job.payload),
    ['role', 'activityRunSeq', 'pallasSeamFinished', 'pallasSeamWaiting', 'claimDepot']);
  assert.deepEqual(Object.keys(projected.job.route[0].pos), ['x', 'z']);
  assert.deepEqual(NPC_JOB_MIRROR_CONTRACT.entry, ['kind', 'sectorId', 'worldRecordId', 'entityId']);
  assert.deepEqual(NPC_JOB_MIRROR_CONTRACT.job,
    ['schema', 'id', 'kind', 'phase', 'progress', 'sequence', 'simTime', 'materialized', 'corrupt', 'routeIndex', 'loopCount', 'route', 'payload']);
  assert.deepEqual(NPC_JOB_MIRROR_CONTRACT.payload, ['role', 'activityRunSeq']);
  assert.deepEqual(NPC_JOB_MIRROR_CONTRACT.claimDepot, ['bodyId', 'legSeq']);
  assert.deepEqual(NPC_JOB_MIRROR_CONTRACT.pallasSeamFlags,
    ['pallasSeamFinished', 'pallasSeamWaiting', 'pallasSeamUnavailable']);
  // A claimDepot with no contracted keys is omitted entirely (the flag path).
  const bare = mirrorEntry('job:bare');
  bare.job.payload.claimDepot = { extra: 'drop-only' };
  assert.equal(Object.hasOwn(projectNpcJobsById({ 'job:bare': bare })['job:bare'].job.payload, 'claimDepot'), false);
});

// --- X18 mutant-kill appends (reviewer subagent-238 CHANGE) -----------------
// Cases (a)-(h) above are byte-intact; the cases below are appended only.
// Production is frozen: derivations cite npcJobsRuntime.js / npcJobsMirror.js
// as they stand at base 6bcb89e84487de01d8a0f5742554b63dd207b300.

test('(i) spread keeps the 4th head slot: the 4th-ranked rock arrives after three smaller candidates are seated', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  // Six fresh candidates, all unsurveyed (no marks in this boot) and all at
  // field depletion 0 (no fieldDepletion entries for these fieldIds), so the
  // comparator at npcJobsRuntime.js:4304-4309 reduces to d2 from the route[0]
  // anchor (0,0): surveyed terms tie (null/null, then 0-0), then a.d2 - b.d2.
  //   1 freshNear (520, 60)   d2=274000  field_fresh_near  (boot)
  //   2 m1a       (600, 0)    d2=360000  field_x18_m1_a
  //   3 m1b       (700, 0)    d2=490000  field_x18_m1_b
  //   4 m1c       (720, 0)    d2=518400  field_x18_m1_c
  //   5 freshFar  (760, -80)  d2=584000  field_fresh_far   (boot)
  //   6 m1d       (900, 0)    d2=810000  field_x18_m1_d
  // Visitation is plain spawn/array order (livingWorldViews.js:38-45
  // visitArray, reached via forEachFieldRock at npcJobsRuntime.js:4314), so
  // the candidates are seated freshNear, freshFar, m1a, m1b, m1c, m1d -- NOT
  // in rank order. Correct running top-four (:4347-4352): m1c inserts at
  // index 3 into [freshNear, m1a, m1b, freshFar] and the :4351 truncation
  // drops the freshFar tail, leaving [freshNear, m1a, m1b, m1c]; m1d then
  // falls at the gate (at=4). No surveyed head, so spread is best.length = 4
  // (:4359, :4364). For job:wr_x18_m1 at seed 104 the spread hash32(seed,
  // 'miner-field-retarget-spread', OLD_FIELD, jobId) is 1923075467:
  // %4 = 3 (the 4th slot, m1c), %3 = 2.
  // Mutant kills, kept distinguishable by their different wrong picks:
  // - Cap gate `at < 4` -> `at < 3` at :4349: m1c is spawned AFTER the three
  //   smaller candidates freshNear/m1a/m1b are seated, so its insertion point
  //   really is at=3 and the mutant gate rejects it outright. (In the previous
  //   fixture freshFar was seated second at at=1 and merely pushed right by
  //   later insertions, so this mutant produced the identical correct pool and
  //   survived.) The mutant pool stays [freshNear, m1a, m1b, freshFar],
  //   spread 4, index %4=3 -> freshFar (field_fresh_far at 760,-80).
  // - Truncation `best.length > 4` -> `> 3` at :4351: the pool is cut to
  //   [freshNear, m1a, m1b] as soon as m1b lands and m1c, though admitted at
  //   at=3, is cut straight away; spread 3, index %3=2 -> m1b
  //   (field_x18_m1_b at 700,0).
  // Cases (a)/(b)/(g) use at most 3 candidates and cannot see either mutant.
  const m1a = rock(h.sim, { x: 600, z: 0 }, 'field_x18_m1_a');
  const m1b = rock(h.sim, { x: 700, z: 0 }, 'field_x18_m1_b');
  const m1c = rock(h.sim, { x: 720, z: 0 }, 'field_x18_m1_c');
  rock(h.sim, { x: 900, z: 0 }, 'field_x18_m1_d');
  const m = addMiner(h, 'wr_x18_m1');
  const seed = h.sim.state.meta.seed || 1;
  const spreadHash = hash32(seed, 'miner-field-retarget-spread', OLD_FIELD, m.jobId);
  assert.equal(spreadHash, 1923075467, 'hand-derived spread hash (seed 104 fixture)');
  assert.equal(spreadHash % 4, 3, 'keep-4 spread index is the 4th slot');
  assert.equal(spreadHash % 3, 2, 'keep-3 mutant spread index would be the 3rd slot');
  const head4 = [h.freshNear, m1a, m1b, m1c];
  assert.equal(head4[spreadHash % 4], m1c, 'fixture derivation: 4th slot of the correct sorted head is m1c');
  assert.equal(head4[spreadHash % 3], m1b, 'fixture derivation: truncation-mutant pool pick would be m1b');
  const capPool = [h.freshNear, m1a, m1b, h.freshFar];
  assert.equal(capPool[spreadHash % 4], h.freshFar, 'fixture derivation: cap-mutant pool pick would be freshFar (m1c rejected at the :4349 gate)');

  exhaust(h, 10);
  update(h);

  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].toAsteroidId, m1c.id);
  assert.equal(h.events[0].toFieldId, 'field_x18_m1_c');
  assert.equal(m.job.route[1].id, `field:${m1c.id}`);
  assert.deepEqual(m.job.route[1].pos, { x: 720, z: 0 });
  assert.notEqual(m.job.route[1].id, `field:${h.freshFar.id}`, 'cap-mutant pick (m1c rejected at the :4349 gate) must not be chosen');
  assert.notEqual(m.job.route[1].id, `field:${m1b.id}`, 'truncation-mutant pick (index %3=2) must not be chosen');
});

test('(j) surveyed narrowing: relocation lands on the surveyed rock, not the unsurveyed head slot the spread would pick', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const surveyedRock = rock(h.sim, { x: 3000, z: 0 }, 'field_x18_surveyed');
  const unsurveyedC = rock(h.sim, { x: 900, z: 0 }, 'field_x18_unsurveyed_c');
  // Derivation from the comparator at npcJobsRuntime.js:4304-4309 over the
  // four candidates (freshNear/freshFar from boot, plus the two above; all
  // unsurveyed fields at live depletion 0, surveyed field live at 0.08):
  //   freshNear    (520,60)   d2=274000    dep 0     unsurveyed
  //   freshFar     (760,-80)  d2=584000    dep 0     unsurveyed
  //   unsurveyedC  (900,0)    d2=810000    dep 0     unsurveyed
  //   surveyedRock (3000,0)   d2=9000000   dep 0.08  mark 0.08
  // Term 1 ((a.surveyed == null) - (b.surveyed == null)) puts surveyedRock
  // first even though it loses terms 2-3: unsurveyed ground is thinner
  // (0 < 0.08) and nearer, so freshNear would win without the surveyed flag.
  // Sorted head is [surveyedRock, freshNear, freshFar, unsurveyedC].
  // Narrowing at :4360-4363: best[0].surveyed != null, so spread is the
  // surveyed count in the head = 1, index 0 -- surveyedRock.
  // Mutant outcome killed here: deleting the narrowing at :4360 leaves
  // spread = best.length = 4 (:4359). For job:wr_x18_survey at seed 104 the
  // spread hash is 811829319, %4 = 3, so the mutant picks head[3] =
  // unsurveyedC (field_x18_unsurveyed_c at 900,0), unsurveyed ground,
  // instead of the surveyed rock. No case (a)-(h) seeds a survey mark.
  h.sim.state.fieldDepletion.fields['field_x18_surveyed'] = { depletion: 0.08 };
  h.sim.state.simTime = 5;
  // Real mark-writing path: a surveyor WORK completion. _noteHandoffIntent
  // (kind NPC_JOB_KIND.SURVEYOR = 'surveyor', npcJobs.js:58) routes to
  // _recordSurveyorMeasurement (:1585), which writes the mark at :1613-1619
  // reading live depletion at :1617 -- the same producer idiom as
  // test/sf-078-surveyor-marks.test.mjs (fireWork). The bare surveyor entry
  // exists only to drive that writer and is removed before the update pass,
  // which therefore never processes it; the mark ledger is separate state.
  const surveyorJobId = 'job:wr_x18_surveyor';
  h.jobs._byId()[surveyorJobId] = {
    kind: 'surveyor',
    sectorId: SECTOR_ID,
    worldRecordId: 'wr_x18_surveyor',
    entityId: null,
    job: { id: surveyorJobId, kind: 'surveyor', phase: 'work', route: [], payload: null, loopCount: 0 },
  };
  h.jobs._invalidateJobIds();
  h.jobs._noteHandoffIntent({
    event: 'npcjobs:work', jobId: surveyorJobId, kind: 'surveyor',
    pos: { x: surveyedRock.pos.x, z: surveyedRock.pos.z },
    waypointId: `field:${surveyedRock.id}`, completed: true, seq: 1, simTime: 5,
  });
  delete h.jobs._byId()[surveyorJobId];
  h.jobs._invalidateJobIds();
  assert.equal(h.jobs._byId()[surveyorJobId], undefined, 'fixture surveyor entry removed before the retarget pass');

  // The sweep at (3000,0) is >1400wu from every other rock (nearest is
  // unsurveyedC at 2100wu, freshFar at ~2241wu), so exactly one field is
  // marked: the surveyed field, at the live depletion read at :1617.
  const marks = h.jobs._surveyMarks()[SECTOR_ID];
  assert.equal(marks.length, 1, 'only the surveyed field is inside the measurement sweep');
  assert.equal(marks[0].fieldId, 'field_x18_surveyed');
  assert.equal(marks[0].depletion, 0.08, 'mark depletion is the live read at :1617');
  assert.equal(marks[0].measuredAt, 5);
  assert.equal(h.jobs._freshSurveyMark(SECTOR_ID, 'field_x18_surveyed', 10)?.fieldId, 'field_x18_surveyed',
    'age 10-5=5 <= 420 (NPC_SURVEY_MARK_FRESH_S), fresh at retarget (:1638-1645)');
  assert.equal(h.jobs._freshSurveyMark(SECTOR_ID, 'field_fresh_near', 10), null, 'unsurveyed fields carry no mark');

  const m = addMiner(h, 'wr_x18_survey');
  const seed = h.sim.state.meta.seed || 1;
  const spreadHash = hash32(seed, 'miner-field-retarget-spread', OLD_FIELD, m.jobId);
  assert.equal(spreadHash, 811829319, 'hand-derived spread hash (seed 104 fixture)');
  assert.equal(spreadHash % 4, 3, 'unnarrowed spread index would be head slot 4 (unsurveyedC)');

  exhaust(h, 10);
  update(h);

  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].toAsteroidId, surveyedRock.id);
  assert.equal(h.events[0].toFieldId, 'field_x18_surveyed');
  assert.deepEqual(h.events[0].surveyMark, { fieldId: 'field_x18_surveyed', depletion: 0.08, measuredAt: 5 });
  assert.equal(m.job.route[1].id, `field:${surveyedRock.id}`);
  assert.deepEqual(m.job.route[1].pos, { x: 3000, z: 0 });
  assert.notEqual(m.job.route[1].id, `field:${unsurveyedC.id}`, 'mutant without :4360 narrowing would pick unsurveyedC (index %4=3)');
});

test('(k) mirror projection skips inherited keys: only own rows are published', () => {
  // Guard at npcJobsMirror.js:192 (`if (!Object.hasOwn(byId, jobId)) continue;`)
  // inside the `for...in` at :191. for...in enumerates enumerable keys on the
  // prototype chain too, so without the guard an inherited row would be
  // projected and shipped as if it were live worker state.
  // Mutant outcome killed here: dropping the hasOwn guard at :192 projects
  // 'job:inherited' alongside 'job:own' (keys ['job:own', 'job:inherited']).
  const src = Object.create({ 'job:inherited': mirrorEntry('job:inherited') });
  src['job:own'] = mirrorEntry('job:own');
  const projected = projectNpcJobsById(src);
  assert.deepEqual(Object.keys(projected), ['job:own']);
  assert.equal(Object.hasOwn(projected, 'job:inherited'), false, 'inherited-key row must not cross the mirror');
  assert.equal(projected['job:own'].kind, 'miner', 'own row still projects normally');
  assert.equal(projected['job:own'].job.id, 'job:own');
});

test('(l) two-field retarget pass applies field cadence once per field, not once per pass', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const a = addMiner(h, 'wr_x18_cadence_a');
  const oldRockB = rock(h.sim, { x: 280, z: 300 }, 'field_x18_old_b');
  const hullB = h.sim.spawn({
    type: 'ship', team: 2, pos: { x: oldRockB.pos.x, z: oldRockB.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 7,
    data: { trafficRole: 'miner', worldRecordId: 'wr_x18_cadence_b' },
  });
  const jobIdB = h.sim.helpers.npcJobs.assign(hullB, {
    kind: 'miner',
    sectorId: SECTOR_ID,
    route: [
      { id: 'home:station_test_refinery', label: 'Refinery', pos: { x: 0, z: 0 } },
      { id: `field:${oldRockB.id}`, label: 'Belt', pos: { x: oldRockB.pos.x, z: oldRockB.pos.z }, targetRef: 'field:extra_drop' },
    ],
  });
  assert.equal(jobIdB, 'job:wr_x18_cadence_b');
  const entryB = h.sim.helpers.npcJobs.get(jobIdB);
  entryB.job.phase = NPC_JOB_PHASE.UNLOAD;
  entryB.job.routeIndex = 0;
  entryB.job.progress = 0;

  exhaust(h, 10);
  h.sim.state.fieldDepletion.fields['field_x18_old_b'] = { depletion: EXHAUSTED };
  h.sim.bus.emit('fieldDepletion:changed', {
    fieldId: 'field_x18_old_b', depleted: EXHAUSTED, sectorId: SECTOR_ID, reason: 'field_depleted',
  });
  assert.equal(h.jobs._pendingMinerFieldRetargets.size, 2, 'both exhausted fields are pending in one pass');

  // Derivation: _processMinerFieldDepletionRetargets loops the pending fields
  // (:4121-4124) calling _retargetMinerJobsForField per field; the local
  // cadenceApplied (:4158) resets per call and the first match of each field
  // applies cadence once (:4173-4175), as counted in case (g) for one field.
  // Mutant outcome killed here: hoisting cadenceApplied onto the instance
  // without a per-call reset applies cadence only for the first field, so
  // cadence calls during update would be 1, not 2 (the second miner still
  // relocates and its workS reset to base masks the skip, so the count --
  // the (g) idiom -- is the observable). The depletion events above ran
  // before counting starts, as in (g).
  let cadenceCalls = 0;
  const origCadence = h.jobs._applyMinerFieldCadence.bind(h.jobs);
  h.jobs._applyMinerFieldCadence = (...args) => { cadenceCalls++; return origCadence(...args); };
  update(h);

  assert.equal(cadenceCalls, 2, 'one cadence application per field in the two-field pass');
  assert.equal(h.events.length, 2, 'both miners relocate');
  assert.notEqual(a.job.route[1].id, `field:${h.oldRock.id}`);
  assert.notEqual(entryB.job.route[1].id, `field:${oldRockB.id}`);
});

test('(m) surveyed narrowing at count 2: spread pool is both surveyed rocks, pick is the second surveyed slot', (t) => {
  const h = boot(104);
  t.after(() => h.sim.dispose());
  const surveyedA = rock(h.sim, { x: 3000, z: 0 }, 'field_x18_surveyed_a');
  const surveyedB = rock(h.sim, { x: 3000, z: 3000 }, 'field_x18_surveyed_b');
  // Derivation from the comparator at npcJobsRuntime.js:4304-4309 over the
  // four candidates (freshNear/freshFar from boot, plus the two above; all
  // unsurveyed fields at live depletion 0, both surveyed fields live at 0.08
  // with marks reading 0.08 -- see the stops below):
  //   surveyedA   (3000, 0)    d2=9000000   dep 0.08  mark 0.08
  //   surveyedB   (3000, 3000) d2=18000000  dep 0.08  mark 0.08
  //   freshNear   (520, 60)    d2=274000    dep 0     unsurveyed
  //   freshFar    (760, -80)   d2=584000    dep 0     unsurveyed
  // Term 1 ((a.surveyed == null) - (b.surveyed == null)) puts both surveyed
  // rocks ahead of the unsurveyed pair even though they lose on distance;
  // between them term 2 ties (0.08-0.08) and d2 puts surveyedA first. Sorted
  // head is [surveyedA, surveyedB, freshNear, freshFar], so the surveyed
  // count in the head at :4360-4363 is exactly 2 and spread = 2.
  // Case (j) pins count 1 (spread 1, index always 0); this case pins count 2.
  // For job:wr_x18_survey at seed 104 the spread hash is 811829319 (the same
  // jobId/hash as case (j)), %2 = 1 -> surveyedB, the second surveyed slot.
  // Mutant outcome killed here: dropping the narrowing at :4360 -- or applying
  // it only when the surveyed count is 1 -- leaves spread = best.length = 4
  // (:4359); 811829319 %4 = 3 picks head[3] = freshFar (field_fresh_far at
  // 760,-80), unsurveyed ground, instead of surveyedB. A spread hardcoded to
  // 1 would pick surveyedA instead and also fails.
  h.sim.state.fieldDepletion.fields['field_x18_surveyed_a'] = { depletion: 0.08 };
  h.sim.state.fieldDepletion.fields['field_x18_surveyed_b'] = { depletion: 0.08 };
  h.sim.state.simTime = 5;
  // Real mark-writing path, as in case (j): one surveyor WORK completion per
  // surveyed field (_noteHandoffIntent at :1435-1437 ->
  // _recordSurveyorMeasurement at :1585, mark depletion read live at :1617).
  // Each stop pos is >1400wu from every other rock (NPC_SURVEY_MARK_RANGE_WU
  // at :182) -- the two surveyed rocks are 3000wu apart and the nearest
  // unsurveyed rock is ~2241wu from surveyedA -- so each stop marks exactly
  // its own field (one mark per field, replaced by fieldId at :1621-1623)
  // and the ledger holds both marks.
  const markSurveyed = (surveyedRock) => {
    const surveyorJobId = 'job:wr_x18_surveyor';
    h.jobs._byId()[surveyorJobId] = {
      kind: 'surveyor',
      sectorId: SECTOR_ID,
      worldRecordId: 'wr_x18_surveyor',
      entityId: null,
      job: { id: surveyorJobId, kind: 'surveyor', phase: 'work', route: [], payload: null, loopCount: 0 },
    };
    h.jobs._invalidateJobIds();
    h.jobs._noteHandoffIntent({
      event: 'npcjobs:work', jobId: surveyorJobId, kind: 'surveyor',
      pos: { x: surveyedRock.pos.x, z: surveyedRock.pos.z },
      waypointId: `field:${surveyedRock.id}`, completed: true, seq: 1, simTime: 5,
    });
    delete h.jobs._byId()[surveyorJobId];
    h.jobs._invalidateJobIds();
  };
  markSurveyed(surveyedA);
  markSurveyed(surveyedB);

  const marks = h.jobs._surveyMarks()[SECTOR_ID];
  assert.equal(marks.length, 2, 'both surveyed fields carry a mark');
  assert.deepEqual(marks.map((mark) => mark.fieldId), ['field_x18_surveyed_a', 'field_x18_surveyed_b']);
  assert.equal(marks[0].depletion, 0.08, 'mark depletion is the live read at :1617');
  assert.equal(marks[1].depletion, 0.08);
  assert.equal(marks[0].measuredAt, 5);
  assert.equal(marks[1].measuredAt, 5);
  assert.equal(h.jobs._freshSurveyMark(SECTOR_ID, 'field_x18_surveyed_a', 10)?.fieldId, 'field_x18_surveyed_a',
    'age 10-5=5 <= 420 (NPC_SURVEY_MARK_FRESH_S), fresh at retarget (:1638-1645)');
  assert.equal(h.jobs._freshSurveyMark(SECTOR_ID, 'field_x18_surveyed_b', 10)?.fieldId, 'field_x18_surveyed_b');
  assert.equal(h.jobs._freshSurveyMark(SECTOR_ID, 'field_fresh_near', 10), null, 'unsurveyed fields carry no mark');

  const m = addMiner(h, 'wr_x18_survey');
  const seed = h.sim.state.meta.seed || 1;
  const spreadHash = hash32(seed, 'miner-field-retarget-spread', OLD_FIELD, m.jobId);
  assert.equal(spreadHash, 811829319, 'hand-derived spread hash (seed 104 fixture; same jobId as case (j))');
  assert.equal(spreadHash % 2, 1, 'count-2 narrowed spread index is the second surveyed slot');
  assert.equal(spreadHash % 4, 3, 'unnarrowed spread index would be head slot 4 (freshFar)');

  exhaust(h, 10);
  update(h);

  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].toAsteroidId, surveyedB.id);
  assert.equal(h.events[0].toFieldId, 'field_x18_surveyed_b');
  assert.deepEqual(h.events[0].surveyMark, { fieldId: 'field_x18_surveyed_b', depletion: 0.08, measuredAt: 5 });
  assert.equal(m.job.route[1].id, `field:${surveyedB.id}`);
  assert.deepEqual(m.job.route[1].pos, { x: 3000, z: 3000 });
  assert.notEqual(m.job.route[1].id, `field:${surveyedA.id}`, 'a spread of 1 would pick the first surveyed slot');
  assert.notEqual(m.job.route[1].id, `field:${h.freshFar.id}`, 'mutant without :4360 narrowing at count 2 would pick freshFar (index %4=3)');
});
