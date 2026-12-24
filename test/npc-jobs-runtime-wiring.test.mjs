// PQ-014 runtime WIRING tests — the adapter (npcJobsRuntime) that drives the pure npcJobs kernel
// into live entities. These pin the integration contract the kernel unit suite cannot:
//   • a producer-assigned job links to its hull and is advanced + steered while materialized
//   • save → restore round-trips the bag (kernel record + the runtime sidecar meta) and re-links
//   • sector exit → time away → re-entry preserves loop progress and advances it VIRTUALLY (no reset)
//   • the re-entry catch-up resumes across the kernel truncation cap (never silently drops transitions)
//   • exactly ONE intent writer per job hull per tick (traffic yields for jobId hulls)
//   • a terminal hauler hands its hull back on COMPLETE; a threatened job flees and resumes
//
// The harness boots the real registry via createSimulation with only the systems under test, and
// spawns plain entities — so these exercise the production code paths, not a mock of them.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { traffic } from '../src/systems/traffic.js';
import { world } from '../src/systems/world.js';
import { readFileSync } from 'node:fs';
import { OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/saveVersionWindow.js';
import { fnv1a } from '../src/save/checksum.js';
import { save } from '../src/save/saveSystem.js';
import { NPC_JOB_PHASE, NPC_JOB_KIND } from '../src/systems/npcJobs.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';

const DT = 1 / 60;

// ── route specs (short phases so a full cycle fits in a few seconds; mirrors the kernel suite) ──
const MINER_ROUTE = [{ id: 'home', pos: { x: 0, z: 0 } }, { id: 'field', pos: { x: 600, z: 0 } }];
const HAULER_ROUTE = [{ id: 'origin', pos: { x: 0, z: 0 } }, { id: 'dest', pos: { x: 800, z: 0 } }];
const PATROL_ROUTE = [
  { id: 'b0', pos: { x: 200, z: 0 } }, { id: 'b1', pos: { x: 0, z: 200 } },
  { id: 'b2', pos: { x: -200, z: 0 } }, { id: 'b3', pos: { x: 0, z: -200 } },
];
const SHORT = { speed: 100, commissionS: 1, departS: 1, approachS: 1, workS: 2, loadS: 1, unloadS: 1, dwellS: 1 };
function minerSpec(o = {}) { return { kind: NPC_JOB_KIND.MINER, route: MINER_ROUTE, sectorId: 'sector_a', ...SHORT, ...o }; }
function haulerSpec(o = {}) { return { kind: NPC_JOB_KIND.HAULER, route: HAULER_ROUTE, sectorId: 'sector_a', ...SHORT, payload: { commodity: 'ore', units: 40 }, ...o }; }
function patrolSpec(o = {}) { return { kind: NPC_JOB_KIND.PATROL, route: PATROL_ROUTE, sectorId: 'sector_a', ...SHORT, ...o }; }
// tiny zero-length legs so phase durations floor at MIN_PHASE_S → a multi-second dt exceeds the cap.
const TINY_ROUTE = [{ id: 'home', pos: { x: 0, z: 0 } }, { id: 'field', pos: { x: 0, z: 0 } }];
function tinyMinerSpec(o = {}) {
  return { kind: NPC_JOB_KIND.MINER, route: TINY_ROUTE, sectorId: 'sector_a', speed: 1,
    commissionS: 0.001, departS: 0.001, approachS: 0.001, workS: 0.001, loadS: 0.001, unloadS: 0.001, dwellS: 0.001, ...o };
}

function boot(seed = 7, systems = [npcJobsRuntime]) {
  const sim = createSimulation({ seed, systems });
  sim.state.mode = 'flight';
  sim.state.world = sim.state.world || {};
  sim.state.world.currentSectorId = 'sector_a';
  return sim;
}
function hull(sim, worldRecordId, pos = { x: 0, z: 0 }, team = 2, sectorId = 'sector_a') {
  const e = sim.spawn({ type: 'ship', team, pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6 });
  e.data = e.data || {};
  e.data.worldRecordId = worldRecordId;
  e.data.sectorId = sectorId;
  return e;
}
function despawn(state, id) {
  const i = state.entityList.findIndex((e) => e.id === id);
  if (i >= 0) state.entityList.splice(i, 1);
  state.entities.delete(id);
}
function steps(sim, n) { for (let i = 0; i < n; i++) sim.step(DT); }
function stepSeconds(sim, s) { steps(sim, Math.round(s / DT)); }

// ═══ the sim clock actually advances (precondition for all continuity math) ═══════════════════════
test('precondition: sim.step advances state.simTime', () => {
  const sim = boot();
  const t0 = sim.state.simTime;
  steps(sim, 60);
  assert.ok(sim.state.simTime > t0, `simTime must advance (was ${t0}, now ${sim.state.simTime})`);
});

// ═══ natural-ish assign links a job and the bag records it ════════════════════════════════════════
test('assign: producer links a job to its hull and the bag records the runtime meta', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const e = hull(sim, 'rec-assign');
  const jobId = sim.helpers.npcJobs.assign(e, minerSpec());
  assert.equal(jobId, 'job:rec-assign', 'jobId derives from the stable worldRecordId');
  assert.equal(e.data.jobId, jobId, 'the hull carries its jobId');
  const entry = jobs._byId()[jobId];
  assert.ok(entry, 'bag has the entry');
  assert.equal(entry.kind, NPC_JOB_KIND.MINER);
  assert.equal(entry.worldRecordId, 'rec-assign');
  assert.equal(entry.entityId, e.id);
  assert.equal(entry.sectorId, 'sector_a');
  // a hull with no stable identity cannot carry a durable job
  const e2 = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6 });
  assert.equal(sim.helpers.npcJobs.assign(e2, minerSpec()), null, 'no worldRecordId → no job');
});

// ═══ a materialized job advances and STEERS its hull (single writer, civilian intent) ═════════════
test('materialized: the job advances phases and writes the civilian transit intent toward the target', () => {
  const sim = boot();
  const e = hull(sim, 'rec-drive');
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const job = jobs._byId()['job:rec-drive'].job;
  assert.equal(job.phase, NPC_JOB_PHASE.COMMISSION, 'starts in commission');
  // Drive until the miner enters its first transit leg toward the field (+x).
  let guard = 0;
  while (job.phase !== NPC_JOB_PHASE.TRANSIT && guard++ < 600) sim.step(DT);
  assert.equal(job.phase, NPC_JOB_PHASE.TRANSIT, 'reached transit');
  sim.step(DT);
  assert.ok(e.data.intent, 'runtime wrote an intent');
  const profile = resolvePropulsionProfile(e, sim.state);
  const expectedSpeedCommand = SHORT.speed / profile.combatSpeed;
  assert.equal(Number.isFinite(e.data.intent.moveZ), true, 'transit speed command is finite');
  assert.ok(Math.abs(e.data.intent.moveZ - expectedSpeedCommand) <= Number.EPSILON,
    `authored ${SHORT.speed} WU/s maps through the assisted ${profile.combatSpeed} WU/s envelope`);
  assert.equal(e.data.intent.brake, false, 'ordinary transit starts outside the bounded end-of-leg brake');
  assert.equal(e.data.intent.fire, false, 'civilian job hull never fires');
  assert.ok(Math.abs(e.data.intent.aimAngle) < 0.2, `aim toward field at +x (got ${e.data.intent.aimAngle})`);
});

test('Ceres disabled-hauler condition physically brakes the job hull until recovery clears it', () => {
  const sim = boot();
  const e = hull(sim, 'rec-disabled-hauler');
  sim.helpers.npcJobs.assign(e, haulerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const entry = jobs._byId()['job:rec-disabled-hauler'];
  let guard = 0;
  while (entry.job.phase !== NPC_JOB_PHASE.TRANSIT && guard++ < 600) sim.step(DT);
  assert.equal(entry.job.phase, NPC_JOB_PHASE.TRANSIT, 'hauler reaches its ordinary moving leg');

  jobs._drive(entry, e);
  assert.ok(e.data.intent.moveZ > 0, 'ordinary hauler follows its live job route');
  assert.equal(e.data.intent.brake, false);

  e.data.ceresCausalDisabled = true;
  jobs._drive(entry, e);
  assert.deepEqual({
    moveX: e.data.intent.moveX,
    moveZ: e.data.intent.moveZ,
    boost: e.data.intent.boost,
    brake: e.data.intent.brake,
    fire: e.data.intent.fire,
  }, { moveX: 0, moveZ: 0, boost: false, brake: true, fire: false },
  'the authored breakdown removes thrust and actively brakes the material hull');

  delete e.data.ceresCausalDisabled;
  jobs._drive(entry, e);
  assert.ok(e.data.intent.moveZ > 0, 'the same hull resumes its existing route after recovery');
  assert.equal(e.data.intent.brake, false);
});

test('Ceres tender-service presentation stamp is not a job-control seam', () => {
  const sim = boot();
  const e = hull(sim, 'rec-serviced-miner');
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const entry = jobs._byId()['job:rec-serviced-miner'];
  let guard = 0;
  while (entry.job.phase !== NPC_JOB_PHASE.TRANSIT && guard++ < 600) sim.step(DT);
  assert.equal(entry.job.phase, NPC_JOB_PHASE.TRANSIT, 'miner reaches its ordinary field leg');

  e.data.ceresCausalServiceHold = true;
  jobs._drive(entry, e);
  assert.ok(e.data.intent.moveZ > 0,
    'a decorative service stamp cannot steal movement from the job controller');
  assert.equal(e.data.intent.brake, false);
});

test('post-sink replacement aborts the obsolete batch before any same-ID successor is touched', () => {
  const sim = boot();
  const staleHullA = hull(sim, 'rec-reentrant-replace-a');
  const staleHullB = hull(sim, 'rec-reentrant-replace-b');
  const jobIdA = sim.helpers.npcJobs.assign(staleHullA, haulerSpec());
  const jobIdB = sim.helpers.npcJobs.assign(staleHullB, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const staleEntryA = jobs._byId()[jobIdA];
  const staleEntryB = jobs._byId()[jobIdB];
  const successorHullA = hull(sim, 'rec-successor-placeholder-a');
  const successorHullB = hull(sim, 'rec-successor-placeholder-b');
  const replacementA = JSON.parse(JSON.stringify(staleEntryA));
  const replacementB = JSON.parse(JSON.stringify(staleEntryB));

  const configureReplacement = (entry, entityId, progress, sequence, simTime, lastAdvanceSimT) => {
    entry.job.phase = NPC_JOB_PHASE.COMMISSION;
    entry.job.progress = progress;
    entry.job.sequence = sequence;
    entry.job.simTime = simTime;
    entry.job.materialized = true;
    entry.entityId = entityId;
    entry.lastAdvanceSimT = lastAdvanceSimT;
    entry.control = null;
  };
  configureReplacement(replacementA, successorHullA.id, 0.375, 23, 4.5, 0.5);
  configureReplacement(replacementB, successorHullB.id, 0.625, 31, 6.5, 0.75);

  let guard = 0;
  while (staleEntryA.job.phase !== NPC_JOB_PHASE.UNLOAD && guard++ < 60 * 60) sim.step(DT);
  assert.equal(staleEntryA.job.phase, NPC_JOB_PHASE.UNLOAD);
  staleEntryA.job.progress = 1 - DT / 2;

  const released = [];
  const driven = [];
  const originalRelease = jobs.release;
  const originalDrive = jobs._drive;
  jobs.release = function observeRelease(id) {
    released.push({ id, entry: this._byId()[id] });
    return originalRelease.call(this, id);
  };
  jobs._drive = function observeDrive(entry, entity) {
    driven.push({ entry, entity });
    return originalDrive.call(this, entry, entity);
  };
  delete staleHullA.data.intent;
  delete staleHullB.data.intent;
  delete successorHullA.data.intent;
  delete successorHullB.data.intent;

  const snapshot = (entry, entity, jobId) => ({
    phase: entry.job.phase,
    progress: entry.job.progress,
    sequence: entry.job.sequence,
    simTime: entry.job.simTime,
    entityId: entry.entityId,
    lastAdvanceSimT: entry.lastAdvanceSimT,
    jobId: entity.data.jobId,
    expectedJobId: jobId,
  });
  const expectedA = { ...snapshot(replacementA, successorHullA, jobIdA), jobId: jobIdA };
  const expectedB = { ...snapshot(replacementB, successorHullB, jobIdB), jobId: jobIdB };

  let replaced = false;
  sim.bus.on('npcjobs:unload', (intent) => {
    if (replaced || !intent || intent.jobId !== jobIdA) return;
    replaced = true;
    staleHullA.alive = false;
    staleHullB.alive = false;
    sim.state.entities.delete(staleHullA.id);
    sim.state.entities.delete(staleHullB.id);
    sim.state.entityList = sim.state.entityList
      .filter((entity) => entity !== staleHullA && entity !== staleHullB);
    successorHullA.data.worldRecordId = staleEntryA.worldRecordId;
    successorHullA.data.jobId = jobIdA;
    successorHullB.data.worldRecordId = staleEntryB.worldRecordId;
    successorHullB.data.jobId = jobIdB;
    sim.state.npcJobs = { byId: { [jobIdA]: replacementA, [jobIdB]: replacementB } };
  });

  sim.step(DT);

  assert.equal(replaced, true, 'the owner sink synchronously installed a new two-job run');
  assert.equal(jobs._byId()[jobIdA], replacementA);
  assert.equal(jobs._byId()[jobIdB], replacementB,
    'the obsolete loop cannot release a later same-ID successor from its stale id snapshot');
  assert.deepEqual(snapshot(replacementA, successorHullA, jobIdA), expectedA);
  assert.deepEqual(snapshot(replacementB, successorHullB, jobIdB), expectedB,
    'both restored phase/progress/sequence/entity/timestamp owners stay untouched');
  assert.deepEqual(released, [], 'no stale release targets either replacement entry');
  assert.deepEqual(driven, [], 'no stale drive writes through either obsolete entry');
  assert.equal(successorHullA.data.intent, undefined);
  assert.equal(successorHullB.data.intent, undefined);

  const progressA = replacementA.job.progress;
  const progressB = replacementB.job.progress;
  sim.step(DT);
  assert.equal(jobs._byId()[jobIdA], replacementA);
  assert.equal(jobs._byId()[jobIdB], replacementB);
  assert.equal(replacementA.job.progress > progressA, true);
  assert.equal(replacementB.job.progress > progressB, true,
    'the next legitimate runtime tick advances both restored entries');
  assert.equal(replacementA.lastAdvanceSimT, sim.state.simTime);
  assert.equal(replacementB.lastAdvanceSimT, sim.state.simTime,
    'the next legitimate tick owns both away-clock timestamps');
  assert.deepEqual(new Set(driven.map((row) => row.entry)), new Set([replacementA, replacementB]));
  assert.deepEqual(new Set(driven.map((row) => row.entity)), new Set([successorHullA, successorHullB]));
  assert.ok(successorHullA.data.intent);
  assert.ok(successorHullB.data.intent, 'both replacement hulls resume drive ownership together');
});

// ═══ save → restore round trip (kernel record + sidecar meta), then re-link ═══════════════════════
test('save/restore: serialize→deserialize preserves the job + meta and re-links on re-entry', () => {
  const sim = boot();
  const e = hull(sim, 'rec-save');
  sim.helpers.npcJobs.assign(e, minerSpec());
  stepSeconds(sim, 10); // somewhere mid-loop
  const jobs = sim.registry.get('npcJobsRuntime');
  const before = jobs._byId()['job:rec-save'];
  const savedPhase = before.job.phase, savedIdx = before.job.routeIndex, savedProg = before.job.progress;
  const savedLoop = before.job.loopCount, savedLast = before.lastAdvanceSimT;

  const blob = JSON.parse(JSON.stringify(jobs.serialize())); // JSON round-trip like a real save
  // Load into a fresh sim (hulls are cleared on load → job restores VIRTUAL).
  const sim2 = boot(7);
  const jobs2 = sim2.registry.get('npcJobsRuntime');
  jobs2.deserialize(blob);
  const restored = jobs2._byId()['job:rec-save'];
  assert.ok(restored, 'job restored');
  assert.equal(restored.job.phase, savedPhase, 'phase survives');
  assert.equal(restored.job.routeIndex, savedIdx, 'routeIndex survives');
  assert.equal(restored.job.progress, savedProg, 'progress survives');
  assert.equal(restored.job.loopCount, savedLoop, 'loopCount survives');
  assert.equal(restored.lastAdvanceSimT, savedLast, 'lastAdvanceSimT (away-clock anchor) survives');
  assert.equal(restored.entityId, null, 'restored job is virtual until its hull re-materializes');
  assert.equal(restored.job.materialized, false);

  // Re-materialize the hull in-sector (same worldRecordId) with no elapsed → re-links with no jump.
  sim2.state.simTime = savedLast;
  const e2 = hull(sim2, 'rec-save');
  sim2.bus.emit('sector:enter', { sectorId: 'sector_a' });
  const relinked = jobs2._byId()['job:rec-save'];
  assert.equal(relinked.entityId, e2.id, 're-linked to the rematerialized hull by worldRecordId');
  assert.equal(e2.data.jobId, 'job:rec-save');
  assert.equal(relinked.job.phase, savedPhase, 'no time elapsed → phase unchanged (no spurious advance)');
});

// ═══ THE headline: sector exit → time away → re-entry preserves + virtually advances the loop ═════
test('continuity: a miner loop survives exit → away → re-entry, advanced virtually, never reset', () => {
  const sim = boot();
  const e = hull(sim, 'rec-cont');
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  stepSeconds(sim, 40); // several full loops
  const entry = jobs._byId()['job:rec-cont'];
  const loopAtExit = entry.job.loopCount;
  assert.ok(loopAtExit >= 1, `miner should have looped before exit (loopCount=${loopAtExit})`);

  // Hard exit: the sector demotes → jobs virtualize (record survives, link drops).
  sim.bus.emit('sector:exit', { sectorId: 'sector_a' });
  assert.equal(entry.entityId, null, 'job virtualized on exit');
  assert.equal(entry.job.materialized, false);
  assert.equal(e.data.jobId, undefined, 'the demoted hull no longer claims the job');
  despawn(sim.state, e.id);

  // Player is elsewhere; 300s pass. The virtual job is NOT stepped per-tick — it waits.
  sim.state.world.currentSectorId = 'sector_b';
  const awaySimT = entry.lastAdvanceSimT + 300;
  sim.state.simTime = awaySimT;

  // Re-enter: the hull rematerializes with the SAME worldRecordId; the job advances the away time.
  sim.state.world.currentSectorId = 'sector_a';
  const e2 = hull(sim, 'rec-cont');
  sim.bus.emit('sector:enter', { sectorId: 'sector_a' });
  const back = jobs._byId()['job:rec-cont'];
  assert.equal(back.entityId, e2.id, 're-linked to the rematerialized hull');
  assert.equal(e2.data.jobId, 'job:rec-cont');
  assert.equal(back.job.materialized, true, 'materialized again');
  assert.ok(back.job.loopCount > loopAtExit,
    `away time advanced the loop virtually (loopCount ${loopAtExit} → ${back.job.loopCount})`);
  assert.notEqual(back.job.phase, NPC_JOB_PHASE.COMPLETE, 'a miner never completes');
});

// ═══ the re-entry catch-up resumes across the kernel truncation cap ════════════════════════════════
test('truncation-resume: a huge away interval on a tiny-phase job is fully processed (no silent drop)', () => {
  const sim = boot();
  const e = hull(sim, 'rec-trunc');
  sim.helpers.npcJobs.assign(e, tinyMinerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  steps(sim, 5); // materialize briefly
  sim.bus.emit('sector:exit', { sectorId: 'sector_a' });
  despawn(sim.state, e.id);
  const entry = jobs._byId()['job:rec-trunc'];
  const kernelSimBefore = entry.job.simTime;
  // 200s at ~thousands of transitions/s far exceeds the 100000-per-advance cap → forces truncation.
  sim.state.simTime = entry.lastAdvanceSimT + 200;
  const e2 = hull(sim, 'rec-trunc');
  sim.bus.emit('sector:enter', { sectorId: 'sector_a' });
  const back = jobs._byId()['job:rec-trunc'];
  assert.equal(back.entityId, e2.id, 're-linked after the truncating catch-up');
  assert.ok(back.job.simTime >= kernelSimBefore + 199,
    `the resume loop processed the WHOLE 200s (kernel simTime ${kernelSimBefore} → ${back.job.simTime}); a single truncated advance would freeze it short`);
  assert.ok(back.job.loopCount > 1000, `a tiny-phase miner loops thousands of times over 200s (got ${back.job.loopCount})`);
});

// ═══ exactly one intent writer per job hull per tick — traffic yields ══════════════════════════════
test('one writer: traffic yields (writes no intent) for a hull carrying a jobId', () => {
  const sim = boot(7, [npcJobsRuntime, traffic]);
  // a station so traffic.update proceeds past its no-stations guard
  sim.spawn({ type: 'station', team: 2, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 30, hull: 1000, hullMax: 1000 });
  const jobHull = hull(sim, 'rec-job', { x: 300, z: 0 });
  const plainHull = hull(sim, 'rec-plain', { x: 500, z: 0 });
  sim.helpers.npcJobs.assign(jobHull, minerSpec());
  assert.equal(jobHull.data.jobId, 'job:rec-job');
  sim.state.traffic = sim.state.traffic || { freighters: [] };
  sim.state.traffic.freighters = [
    { id: jobHull.id, role: 'miner', targetId: null, waitT: 0, nextTradeT: 5, orbitPhase: 0, dockSeq: 0, manifest: null },
    { id: plainHull.id, role: 'hauler', targetId: null, waitT: 0, nextTradeT: 5, orbitPhase: 0, dockSeq: 0, manifest: null },
  ];
  delete jobHull.data.intent;
  delete plainHull.data.intent;
  const trafficSys = sim.registry.get('npcJobsRuntime') && sim.registry.get('traffic');
  trafficSys.update(DT, sim.state);
  assert.equal(jobHull.data.intent, undefined, 'traffic yields the job hull (no second intent writer)');
  assert.ok(plainHull.data.intent && typeof plainHull.data.intent === 'object', 'traffic still steers a non-job hull');
  // and the runtime IS the one writer for the job hull
  sim.registry.get('npcJobsRuntime').update(DT, sim.state);
  assert.ok(jobHull.data.intent && typeof jobHull.data.intent === 'object', 'npcJobsRuntime is the single writer for the job hull');
});

// ═══ a terminal hauler hands the hull back on COMPLETE ════════════════════════════════════════════
test('hauler terminal: on COMPLETE the job unlinks and drops from the bag (hull reverts to ambient)', () => {
  const sim = boot();
  const e = hull(sim, 'rec-haul');
  sim.helpers.npcJobs.assign(e, haulerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  let guard = 0;
  while (jobs._byId()['job:rec-haul'] && guard++ < 60 * 60) sim.step(DT); // up to 60s
  assert.ok(guard < 60 * 60, 'hauler reached COMPLETE and was released within 60s');
  assert.equal(jobs._byId()['job:rec-haul'], undefined, 'bag no longer holds the completed hauler job');
  assert.equal(e.data.jobId, undefined, 'the hull no longer claims a job');
  assert.equal(e.alive, true, 'the hull itself survives (only the job ended)');
});

// ═══ threat → flee interrupt; clear → resume (ruling 3) ═══════════════════════════════════════════
test('flee: a nearby hostile interrupts the job into flee; removing it resumes the prior phase', () => {
  const sim = boot();
  const e = hull(sim, 'rec-flee', { x: 0, z: 0 });
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const job = jobs._byId()['job:rec-flee'].job;
  while (job.phase !== NPC_JOB_PHASE.TRANSIT) sim.step(DT); // moving, so flee is observable
  // Spawn a hostile combat ship (team 1) right next to the miner.
  const threat = sim.spawn({ type: 'ship', team: 1, pos: { x: e.pos.x + 60, z: e.pos.z }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6 });
  sim.step(DT);
  assert.equal(job.phase, NPC_JOB_PHASE.FLEE, 'a nearby hostile interrupts the job into flee');
  assert.equal(e.data.intent.moveZ, 0, 'the civilian first turns away from the threat');
  assert.equal(e.data.intent.boost, false, 'a nose-in civilian must not boost toward the threat');
  e.rot = e.data.intent.aimAngle;
  sim.step(DT);
  assert.equal(e.data.intent.boost, true, 'the aligned civilian boosts away from the threat');
  // Remove the threat; the job resumes its prior legal phase (never a reset).
  despawn(sim.state, threat.id);
  sim.step(DT);
  assert.notEqual(job.phase, NPC_JOB_PHASE.FLEE, 'with the threat gone the job resumes');
});

// PQ-143.00: a law patrol is team 1 so it can arrest a wanted player, but doctrine already refuses
// fire on an unwanted civilian. The job threat query used to treat that hull as a pirate and empty
// the Ceres yard. Pin the rule here so the identity bench cannot stay green while the yard cowers.
test('flee: a lawful-wanted-only patrol is not a predator; a weapons-free hull still is', () => {
  const sim = boot();
  const e = hull(sim, 'rec-cop', { x: 0, z: 0 });
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const job = jobs._byId()['job:rec-cop'].job;
  while (job.phase !== NPC_JOB_PHASE.TRANSIT) sim.step(DT);
  const phaseBefore = job.phase;

  const cop = sim.spawn({
    type: 'ship', team: 1, pos: { x: e.pos.x + 60, z: e.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 6,
  });
  cop.data = cop.data || {};
  cop.data.ai = { roe: 'lawful_wanted_only', doctrine: 'official' };
  sim.step(DT);
  assert.equal(
    job.phase,
    phaseBefore,
    'a policeman standing over the yard is not a reason to drop the job',
  );

  const pirate = sim.spawn({
    type: 'ship', team: 1, pos: { x: e.pos.x + 50, z: e.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 6,
  });
  pirate.data = pirate.data || {};
  pirate.data.ai = { roe: 'weapons_free' };
  sim.step(DT);
  assert.equal(job.phase, NPC_JOB_PHASE.FLEE, 'a weapons-free hull still scatters the civilian');
});

test('flee: a violence stamp still interrupts even when the nearby hull is a lawful patrol', () => {
  const sim = boot();
  const e = hull(sim, 'rec-cop-violence', { x: 0, z: 0 });
  sim.helpers.npcJobs.assign(e, minerSpec());
  const jobs = sim.registry.get('npcJobsRuntime');
  const job = jobs._byId()['job:rec-cop-violence'].job;
  while (job.phase !== NPC_JOB_PHASE.TRANSIT) sim.step(DT);

  const cop = sim.spawn({
    type: 'ship', team: 1, pos: { x: e.pos.x + 60, z: e.pos.z }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 6,
  });
  cop.data = cop.data || {};
  cop.data.ai = { roe: 'lawful_wanted_only', doctrine: 'official' };
  sim.step(DT);
  assert.notEqual(job.phase, NPC_JOB_PHASE.FLEE, 'proximity to the patrol alone must not flee');

  sim.helpers.npcJobs.interrupt('job:rec-cop-violence', {
    entityId: cop.id, x: cop.pos.x, z: cop.pos.z,
  });
  sim.step(DT);
  assert.equal(
    job.phase,
    NPC_JOB_PHASE.FLEE,
    'real violence still empties the job even if the nearby hull is lawful',
  );
});

// ═══ THE REAL Continue path: saveSystem.serialize → loadEnvelope with the runtime REGISTERED ═══════
// The other save test round-trips the bag directly; this exercises the production save envelope +
// destructive restore end-to-end (the path the browser save→Continue capture will exercise).
test('save/Continue (real envelope): a restored job relinks after its durable hull rematerializes before deserialize', () => {
  const sectorId = 'sector_helios_prime';
  const sim = createSimulation({ seed: 7, systems: [world, npcJobsRuntime, save] });
  sim.state.mode = 'flight';
  sim.state.world = sim.state.world || {};
  sim.state.world.currentSectorId = sectorId;
  // A real save envelope requires a player entity (the loadEnvelope normalizer rejects `no_player`).
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 6, flags: { persistent: true } });
  sim.state.playerId = player.id;
  const e = hull(sim, 'rec-continue', { x: 120, z: -40 }, 2, sectorId);
  e.homeSectorId = sectorId;
  e.data.homeSectorId = sectorId;
  e.data.trafficRole = 'miner';
  e.data.durable = true;
  e.data.defId = 'ship_pelican';
  sim.helpers.npcJobs.assign(e, minerSpec({ sectorId }));
  stepSeconds(sim, 8); // mid-loop
  const jobs = sim.registry.get('npcJobsRuntime');
  const beforePhase = jobs._byId()['job:rec-continue'].job.phase;
  const beforeLast = jobs._byId()['job:rec-continue'].lastAdvanceSimT;

  const saveSys = sim.registry.get('save');
  const envelope = saveSys.serialize('test-slot');
  // Bind to the live constant, not a literal. This assertion is here to prove the envelope is
  // stamped at all; hardcoding the number meant every save-version bump left it red for a
  // reason that has nothing to do with npcJobs (it read 12 against a v14 envelope).
  assert.equal(envelope.version, CURRENT_VERSION,
    `envelope stamped at the current save version (v${CURRENT_VERSION})`);
  assert.ok(envelope.data.npcJobs && envelope.data.npcJobs.byId, 'envelope carries the npcJobs bag');
  const savedJob = envelope.data.npcJobs.byId['job:rec-continue'];
  assert.ok(savedJob && savedJob.job, 'the LIVE job is serialized (registered runtime, not the {} unregistered fallback)');
  assert.equal(savedJob.job.kind, NPC_JOB_KIND.MINER);
  assert.equal(savedJob.lastAdvanceSimT, beforeLast, 'the away-clock anchor persists in the envelope');
  assert.ok(envelope.data.world.records.byId['rec-continue'],
    'world capture persists the same durable hull identity before Continue');

  // Continue: world rematerializes the durable hull during restore step 9, then the job bag is
  // deserialized (virtual) during step 13. save:loaded is the first truthful join point.
  const loaded = saveSys.loadEnvelope(JSON.parse(JSON.stringify(envelope)), 'test-continue');
  assert.equal(loaded, true, 'loadEnvelope succeeds');
  const back = jobs._byId()['job:rec-continue'];
  assert.ok(back, 'the job survived Continue');
  assert.equal(back.job.phase, beforePhase, 'phase preserved across Continue');
  assert.ok(sim.state.world.records.byId['rec-continue'],
    `world retained the durable record through Continue; records=${Object.keys(sim.state.world.records.byId).join(',')}`);
  const restoredHull = sim.state.entityList.find((candidate) => candidate && candidate.alive
    && candidate.data && candidate.data.worldRecordId === 'rec-continue');
  assert.ok(restoredHull, 'world rematerialized the durable hull during the same Continue');
  assert.equal(back.entityId, restoredHull.id, 'save:loaded relinks to the already-rematerialized hull');
  assert.equal(restoredHull.data.jobId, 'job:rec-continue');
  assert.equal(back.job.materialized, true, 'the restored current-sector job resumes immediately');
  const stable = {
    entityId: back.entityId,
    phase: back.job.phase,
    routeIndex: back.job.routeIndex,
    progress: back.job.progress,
    loopCount: back.job.loopCount,
    lastAdvanceSimT: back.lastAdvanceSimT,
  };
  sim.bus.emit('save:loaded', { slot: 'repeat-proof' });
  sim.bus.emit('sector:enter', { sectorId });
  assert.deepEqual({
    entityId: back.entityId,
    phase: back.job.phase,
    routeIndex: back.job.routeIndex,
    progress: back.job.progress,
    loopCount: back.job.loopCount,
    lastAdvanceSimT: back.lastAdvanceSimT,
  }, stable, 'repeated lifecycle notifications neither relink nor advance an already-linked job twice');
});

test('save/Continue: an outgoing virtual job cannot leave a phantom hull marker when the incoming bag is empty', () => {
  const sectorId = 'sector_helios_prime';
  const sim = createSimulation({ seed: 11, systems: [world, npcJobsRuntime, save] });
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = sectorId;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6, flags: { persistent: true },
  });
  sim.state.playerId = player.id;
  const durable = hull(sim, 'rec-stale', { x: 160, z: 20 }, 2, sectorId);
  durable.homeSectorId = sectorId;
  durable.data.homeSectorId = sectorId;
  durable.data.trafficRole = 'miner';
  durable.data.durable = true;
  durable.data.defId = 'ship_pelican';

  // This is the incoming checkpoint: it contains the durable hull but no NPC job.
  const saveSys = sim.registry.get('save');
  const envelope = saveSys.serialize('incoming-empty-jobs');
  assert.deepEqual(envelope.data.npcJobs.byId, {});
  assert.ok(envelope.data.world.records.byId['rec-stale']);

  // The outgoing run later acquired and virtualized a job. During Continue's early world re-entry,
  // that old virtual record can see the incoming hull before the empty saved bag is deserialized.
  sim.helpers.npcJobs.assign(durable, minerSpec({ sectorId }));
  sim.bus.emit('sector:exit', { sectorId });
  const outgoing = sim.registry.get('npcJobsRuntime')._byId()['job:rec-stale'];
  assert.ok(outgoing && outgoing.entityId === null, 'outgoing job is virtual and eligible for the early relink');

  assert.equal(saveSys.loadEnvelope(JSON.parse(JSON.stringify(envelope)), 'incoming-empty-jobs'), true);
  assert.deepEqual(sim.registry.get('npcJobsRuntime')._byId(), {}, 'the incoming empty bag is authoritative');
  const restoredHull = sim.state.entityList.find((candidate) => candidate && candidate.alive
    && candidate.data && candidate.data.worldRecordId === 'rec-stale');
  assert.ok(restoredHull, 'incoming durable hull rematerialized');
  assert.equal(restoredHull.data.jobId, undefined,
    'deserialize removes the outgoing runtime marker instead of leaving traffic permanently yielded');
});

// ═══ job-owned persistence: the mid-job save mark is stamped at dispatch and released at release ═
// PQ-033.02 — spawn-stamped traffic hulls never shed flags.persistent, so every hull that ever
// held a job serialized forever (save grew ~1 hull/10 cycles at ~8 KB each). The release drops
// the mark only when no other owner (mission/custody/itinerary/activity/tow/lot) needs it.
test('job-owned persistence: assign stamps the durable worker; release drops the un-anchored mark', () => {
  const sim = boot();
  const e = hull(sim, 'rec-persist');
  e.data.trafficRole = 'hauler';
  e.data.durable = true;
  assert.equal(e.flags && e.flags.persistent, undefined, 'fixture starts un-stamped');

  const jobId = sim.helpers.npcJobs.assign(e, haulerSpec());
  assert.equal(jobId, 'job:rec-persist');
  assert.equal(e.flags.persistent, true, 'taking a job restores the mid-job persistence mark');

  assert.equal(sim.helpers.npcJobs.release(jobId), true);
  assert.equal(e.data.jobId, undefined);
  assert.equal(e.flags && e.flags.persistent, undefined,
    'released un-anchored worker sheds the mark — its durable record still preserves it');
});

test('job-owned persistence: anchored workers keep the mark through release', () => {
  const sim = boot();
  const anchors = [
    ['itinerary', { itinerary: { kind: 'claim_depot', bodyId: 'b1' } }],
    ['mission', { missionId: 'msn-1' }],
    ['custody', { freightCustodyPersistence: { lotId: 'l1' } }],
    ['activity', { ceresActivityCast: true }],
    ['named lane', { namedLaneContactId: 'lane-1' }],
    ['scripted', { scenarioActorId: 'actor-1' }],
    ['manifest chain', { cargoManifest: { lines: [], totalQty: 0, custody: true } }],
    ['data-level', { persistent: true }],
  ];
  let n = 0;
  for (const [label, extra] of anchors) {
    n += 1;
    const e = hull(sim, `rec-anchor-${n}`);
    e.data.trafficRole = 'hauler';
    Object.assign(e.data, extra);
    e.flags.persistent = true; // the anchor's own owner stamped it — npcJobs never does
    const jobId = sim.helpers.npcJobs.assign(e, haulerSpec());
    assert.ok(jobId, `${label}: job assigned`);
    assert.equal(sim.helpers.npcJobs.release(jobId), true);
    assert.equal(e.flags.persistent, true,
      `${label}: another persistence owner keeps the mark through release`);
  }
});

test('job-owned persistence: a towed lot sheds its mark when the tow releases', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const tug = hull(sim, 'rec-tug');
  tug.data.trafficRole = 'tug';
  const lot = sim.spawn({ type: 'wreck', team: 2, pos: { x: 30, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 40 });
  lot.data = { towable: true, npcTowedByJobId: 'job:rec-tug' };
  lot.flags = { persistent: true };

  const entry = {
    worldRecordId: 'rec-tug',
    towAttachmentId: null,
    towTargetId: lot.id,
    towTargetRef: lot,
    towOwnerRef: tug,
    towNextScanSimT: 0,
  };
  jobs._clearTugAttachment(entry, 'npc_tow_job_released');
  assert.equal(lot.data.npcTowedByJobId, undefined, 'tow binding released');
  assert.equal(lot.flags && lot.flags.persistent, undefined,
    'the detached lot reverts to an ordinary loose body');

  // A custody-marked lot keeps its mark — the tow was not its only persistence owner.
  const custodyLot = sim.spawn({ type: 'payload', team: 2, pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 30 });
  custodyLot.data = { towable: true, npcTowedByJobId: 'job:rec-tug', manifestId: 'm-1', lotSource: { lotId: 'l-9' } };
  custodyLot.flags = { persistent: true };
  jobs._clearTugAttachment({ ...entry, towTargetId: custodyLot.id, towTargetRef: custodyLot }, 'npc_tow_job_released');
  assert.equal(custodyLot.flags.persistent, true, 'custody/provenance lot stays serialized');

  // A live-attached lot carries the occupational latch (flags.tethered + npcMasslineLatch).
  // The latch is itself a 'tethered' anchor — the release must unpin before checking anchors
  // or the mark-drop is unreachable for every real tow (review 4a).
  const latched = sim.spawn({ type: 'wreck', team: 2, pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 40 });
  latched.data = { towable: true, npcTowedByJobId: 'job:rec-tug', npcMasslineLatch: true };
  latched.flags = { persistent: true, tethered: true };
  jobs._clearTugAttachment({ ...entry, towTargetId: latched.id, towTargetRef: latched }, 'npc_tow_job_released');
  assert.equal(latched.data.npcMasslineLatch, undefined, 'latch unpinned');
  assert.equal(latched.flags.tethered, undefined, 'tethered flag cleared');
  assert.equal(latched.flags.persistent, undefined,
    'latched lot sheds its mark — the tethered anchor must not veto its own release');
});

test('job-owned persistence: a virtualized job keeps the mark through the sweep; relink restamps', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const e = hull(sim, 'rec-sweep');
  e.data.trafficRole = 'hauler';
  e.data.durable = true;
  sim.helpers.npcJobs.assign(e, haulerSpec());
  assert.equal(e.flags.persistent, true, 'dispatch stamped the mid-job mark');

  // Sector exit virtualizes the job: data.jobId is deleted while the entry lives on in byId.
  sim.bus.emit('sector:exit', { sectorId: 'sector_a' });
  assert.equal(e.data.jobId, undefined, 'exit dropped the live marker');
  const entry = jobs._byId()['job:rec-sweep'];
  assert.ok(entry && entry.entityId === null, 'job is virtual, awaiting relink');

  // The sweep must not strip the mark while the job is alive — a stripped hull shelves into
  // the far table where _tryRelink can never find it, stalling the job until proximity.
  jobs._sweepJobOwnedPersistence();
  assert.equal(e.flags.persistent, true, 'virtual job still holds the mid-job mark');

  // A rematerialized hull arrives unmarked — world records deliberately don't carry flags —
  // so relink re-binds jobId bare and the sweep re-earns the mark on the live tick. (Stamping
  // inside _tryRelink would mark hulls during save restore, where _spawnPersistentEntities
  // then culls them as stale — the mark must land on the live tick, after the envelope wins.)
  delete e.flags.persistent;
  assert.equal(jobs._tryRelink(entry, sim.state.simTime), true);
  assert.equal(e.data.jobId, 'job:rec-sweep', 'virtual job re-bound to its hull');
  assert.equal(e.flags.persistent, undefined,
    'relink re-binds without stamping — a mid-restore mark is culled as stale before the live tick');
  jobs._sweepJobOwnedPersistence();
  assert.equal(e.flags.persistent, true, 'the sweep restamps a relinked mid-job hull');
});

test('job-owned persistence: the sweep still drops the mark once the virtual job is gone', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const e = hull(sim, 'rec-sweep-gone');
  e.data.trafficRole = 'hauler';
  e.data.durable = true;
  sim.helpers.npcJobs.assign(e, haulerSpec());
  sim.bus.emit('sector:exit', { sectorId: 'sector_a' });
  assert.equal(e.data.jobId, undefined);

  // The job ended while virtual — remove it the way a completed/Released job leaves byId.
  delete jobs._byId()['job:rec-sweep-gone'];
  jobs._sweepJobOwnedPersistence();
  assert.equal(e.flags && e.flags.persistent, undefined,
    'no live entry owns the worldRecordId — the mark is dead weight and drops');
});

test('Continue rejects retired v11 and loads an empty job bag from a supported save without one', () => {
  const sim = boot(7, [world, npcJobsRuntime, save]);
  const jobs = sim.registry.get('npcJobsRuntime');
  const id = sim.helpers.npcJobs.assign(hull(sim, 'outgoing'), minerSpec());
  assert.ok(jobs._byId()[id]);
  const file = new URL(`./fixtures/save-migrations/v${OLDEST_SUPPORTED_SAVE_VERSION}.json`, import.meta.url);
  const envelope = JSON.parse(readFileSync(file, 'utf8'));
  delete envelope.data.npcJobs;
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  const saveSys = sim.registry.get('save');
  const failures = [];
  sim.bus.on('save:error', error => failures.push(error.reason));
  assert.equal(saveSys.loadEnvelope({ ...envelope, version: 11 }, 'retired'), false);
  assert.deepEqual(failures, ['older_version']);
  assert.ok(jobs._byId()[id], 'rejected save leaves outgoing job active');
  assert.equal(saveSys.loadEnvelope(envelope, 'oldest-supported'), true);
  assert.deepEqual(jobs._byId(), {}, 'an absent job bag clears the outgoing job');
});

test('id list: update reuses one job-id list while the bag is settled', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const eA = hull(sim, 'rec-ids-a');
  const eB = hull(sim, 'rec-ids-b');
  sim.helpers.npcJobs.assign(eA, minerSpec());
  sim.helpers.npcJobs.assign(eB, minerSpec());
  steps(sim, 30);
  const first = jobs._jobIdList();
  assert.ok(Array.isArray(first));
  assert.deepEqual([...first].sort(), ['job:rec-ids-a', 'job:rec-ids-b']);
  steps(sim, 60);
  assert.equal(jobs._jobIdList(), first, 'a settled bag reuses the same list instance across updates');
  assert.deepEqual(new Set(jobs._jobIdList()), new Set(Object.keys(jobs._byId())));
});

test('id list: assign, release, newGame and deserialize each dirty the list', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const eA = hull(sim, 'rec-mut-a');
  sim.helpers.npcJobs.assign(eA, minerSpec());
  const withA = jobs._jobIdList();
  assert.deepEqual([...withA], ['job:rec-mut-a']);

  const eB = hull(sim, 'rec-mut-b');
  sim.helpers.npcJobs.assign(eB, minerSpec());
  const withAB = jobs._jobIdList();
  assert.notEqual(withAB, withA, 'assign dirties the cached list');
  assert.deepEqual(new Set(withAB), new Set(['job:rec-mut-a', 'job:rec-mut-b']));

  assert.equal(sim.helpers.npcJobs.release('job:rec-mut-b'), true);
  const afterRelease = jobs._jobIdList();
  assert.notEqual(afterRelease, withAB, 'release dirties the cached list');
  assert.deepEqual([...afterRelease], ['job:rec-mut-a']);

  const blob = JSON.parse(JSON.stringify(jobs.serialize()));
  jobs.newGame();
  assert.deepEqual(jobs._jobIdList(), [], 'newGame wipes the bag and the list together');
  jobs.deserialize(blob);
  assert.deepEqual(jobs._jobIdList(), ['job:rec-mut-a'], 'deserialize restores the saved id set');
});

test('id list: a malformed entry swept during update leaves the list', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const e = hull(sim, 'rec-malformed-ok');
  sim.helpers.npcJobs.assign(e, minerSpec());
  jobs._byId()['job:malformed'] = { worldRecordId: 'rec-ghost' };
  const e2 = hull(sim, 'rec-malformed-ok2');
  sim.helpers.npcJobs.assign(e2, minerSpec());
  assert.ok(jobs._jobIdList().includes('job:malformed'), 'precondition: the tombstone id was listed');
  sim.step(DT);
  assert.equal(jobs._byId()['job:malformed'], undefined, 'update sweeps the malformed entry');
  assert.equal(jobs._jobIdList().includes('job:malformed'), false,
    'the sweep dirties the list — no stale id is iterated next tick');
});

test('id list: a job that completes offscreen is relinked out of the list, not left stale', () => {
  const sim = boot();
  const jobs = sim.registry.get('npcJobsRuntime');
  const e = hull(sim, 'rec-away-done');
  sim.helpers.npcJobs.assign(e, haulerSpec());
  steps(sim, 5);
  assert.ok(jobs._jobIdList().includes('job:rec-away-done'));

  sim.bus.emit('sector:exit', { sectorId: 'sector_a' });
  despawn(sim.state, e.id);
  const entry = jobs._byId()['job:rec-away-done'];
  assert.ok(entry && entry.entityId === null, 'the job virtualized on exit');
  sim.state.world.currentSectorId = 'sector_b';
  sim.state.simTime = entry.lastAdvanceSimT + 120;
  sim.state.world.currentSectorId = 'sector_a';
  hull(sim, 'rec-away-done');
  sim.bus.emit('sector:enter', { sectorId: 'sector_a' });

  assert.equal(jobs._byId()['job:rec-away-done'], undefined,
    'the offscreen COMPLETE relink deletes the record');
  assert.equal(jobs._jobIdList().includes('job:rec-away-done'), false,
    'the relink delete dirties the list — the finished id cannot be iterated');
});
