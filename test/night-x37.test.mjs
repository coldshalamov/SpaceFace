// X37: _rebindTethysSavedCast joins entityList/freighters once per cast (not per slot)
// for any number of eligible slots. No freighters are read without a matching hull.
// Counters stay separate per collection: actor worldRecordId reads (entities),
// freighter row id reads (rows), and npcJobs.get calls (jobs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { traffic } from '../src/systems/traffic.js';
import { activityActorSlotById, TETHYS_ACTIVITY_SECTOR_ID as SECTOR } from '../src/data/sectorActivityPockets.js';
import { stableRecordId, RECORD_KIND } from '../src/world/worldRecords.js';

const SEED = 4242;
const RUNNER = activityActorSlotById('tethys_quiet_runner');
const KEEPER = activityActorSlotById('tethys_quiet_keeper');
const TOLL = activityActorSlotById('tethys_toll_hauler');
const idFor = (slot) => stableRecordId(SEED, SECTOR, RECORD_KIND.CONVOY, slot.worldRecordSlotId);
const recordFor = (slot, over = {}) => ({ kind: RECORD_KIND.CONVOY, recordId: idFor(slot),
  sectorId: SECTOR, trafficRole: slot.presentationRole, ...over });
const freshCounters = () => ({ actors: 0, rows: 0, jobs: 0, jobIds: [] });

function countedEntity(id, worldRecordId, counters, { alive = true, type = 'ship', role = 'hauler',
  manifest = null, slotId = undefined, intent = undefined } = {}) {
  const data = { trafficRole: role, cargoManifest: manifest, recordCreatedTick: 1 };
  if (slotId !== undefined) data.activityActorSlotId = slotId;
  if (intent !== undefined) data.intent = intent;
  let wr = worldRecordId;
  Object.defineProperty(data, 'worldRecordId', { enumerable: true, configurable: true,
    get() { counters.actors++; return wr; }, set(v) { wr = v; } });
  return { id, type, alive, homeSectorId: SECTOR, data };
}

function countedRow(id, counters, extra = {}) {
  const row = { ...extra };
  let rid = id;
  Object.defineProperty(row, 'id', { enumerable: true, configurable: true,
    get() { counters.rows++; return rid; }, set(v) { rid = v; } });
  return row;
}

function rig({ entities, freighters, records, jobMap = {}, counters = freshCounters() }) {
  const byId = {};
  for (const record of records) byId[record.recordId] = record;
  const state = { meta: { seed: SEED }, simTime: 0, tick: 0,
    world: { currentSectorId: SECTOR, records: { byId } },
    entityList: entities, entities: new Map(entities.map((e) => [e.id, e])),
    traffic: { freighters } };
  const owner = Object.create(traffic);
  owner.state = state;
  owner.helpers = { npcJobs: { get: (jobId) => { counters.jobs++; counters.jobIds.push(jobId);
    return jobMap[jobId] || null; } } };
  const reset = () => { counters.actors = 0; counters.rows = 0; counters.jobs = 0; counters.jobIds = []; };
  return { owner, state, counters, reset };
}

test('X37 valid multi-slot cast: one join pass, separate actors/rows/jobs counts', () => {
  const counters = freshCounters(), deadC = { actors: 0 };
  const mToll = { lines: [{ commodityId: 'x', qty: 1 }] }, mRun = { lines: [] }, mKeep = { lines: [] };
  const tollE = countedEntity(101, idFor(TOLL), counters, { role: TOLL.presentationRole, manifest: mToll });
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole, manifest: mRun });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole, manifest: mKeep });
  const fillers = [104, 105, 106, 107].map((id, i) => countedEntity(id, `wr_filler_${i}`, counters));
  const deadDup = countedEntity(108, idFor(RUNNER), deadC, { alive: false, role: RUNNER.presentationRole });
  const tollRow = countedRow(101, counters), runRow = countedRow(102, counters), keepRow = countedRow(103, counters);
  const fillerRows = [countedRow(104, counters), countedRow(105, counters)];
  const { owner } = rig({ entities: [tollE, runE, keepE, ...fillers, deadDup],
    freighters: [tollRow, runRow, keepRow, ...fillerRows],
    records: [recordFor(TOLL), recordFor(RUNNER), recordFor(KEEPER)], counters });
  owner._rebindTethysSavedCast();
  const s = { ...counters, jobIds: [...counters.jobIds].sort() };
  assert.equal(s.actors, 7, 'each alive actor worldRecordId read once (old per-slot filters: 21)');
  assert.equal(deadC.actors, 0, 'dead duplicate never read, still excluded');
  assert.equal(s.rows, 5, 'each freighter row id read once (old filters: 15)');
  assert.equal(s.jobs, 3, 'one job lookup per uniquely matched slot');
  assert.deepEqual(s.jobIds, [`job:${idFor(KEEPER)}`, `job:${idFor(RUNNER)}`, `job:${idFor(TOLL)}`].sort());
  for (const [entity, row, slot, manifest] of [[tollE, tollRow, TOLL, mToll], [runE, runRow, RUNNER, mRun],
    [keepE, keepRow, KEEPER, mKeep]]) {
    assert.equal(entity.data.activityActorSlotId, slot.id);
    assert.equal(row.worldRecordId, idFor(slot));
    assert.equal(row.activityActorSlotId, slot.id);
    assert.equal(row.manifest, manifest);
  }
  assert.equal(owner._tethysSavedCastRebindPending, false);
});

test('X37 wrong role disqualifies per site: record gate and entity gate', () => {
  const counters = freshCounters();
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: 'hauler' }); // slot wants tender
  const tollE = countedEntity(101, idFor(TOLL), counters, { role: TOLL.presentationRole });
  const runRow = countedRow(102, counters), keepRow = countedRow(103, counters), tollRow = countedRow(101, counters);
  const { owner } = rig({ entities: [runE, keepE, tollE], freighters: [runRow, keepRow, tollRow],
    records: [recordFor(RUNNER), recordFor(KEEPER), recordFor(TOLL, { trafficRole: 'patrol' })], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 3, 'join still one pass over alive actors');
  assert.equal(counters.rows, 3);
  assert.equal(counters.jobs, 2, 'toll never reaches job lookup (record gate); keeper role fails after it');
  assert.equal(runE.data.activityActorSlotId, RUNNER.id);
  assert.equal(keepE.data.activityActorSlotId, undefined);
  assert.equal(keepRow.worldRecordId, undefined);
  assert.equal(tollE.data.activityActorSlotId, undefined);
  assert.equal(tollRow.worldRecordId, undefined);
});

test('X37 duplicate entities disqualify the slot (not first-wins, not last-wins)', () => {
  const counters = freshCounters();
  const runE1 = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const runE2 = countedEntity(112, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole });
  const runRow = countedRow(102, counters), keepRow = countedRow(103, counters);
  const { owner } = rig({ entities: [runE1, runE2, keepE], freighters: [runRow, keepRow],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 3);
  assert.equal(counters.rows, 2);
  assert.equal(counters.jobs, 1, 'duplicate entity continues before any job lookup; keeper only');
  assert.equal(runE1.data.activityActorSlotId, undefined, 'first holder must not win');
  assert.equal(runE2.data.activityActorSlotId, undefined, 'last holder must not win');
  assert.equal(runRow.worldRecordId, undefined);
  assert.equal(keepE.data.activityActorSlotId, KEEPER.id);
  assert.equal(keepRow.worldRecordId, idFor(KEEPER));
});

test('X37 duplicate freighter rows disqualify the slot (not first-match rows[0])', () => {
  const counters = freshCounters();
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole });
  const runRow = countedRow(102, counters);
  const keepRowA = countedRow(103, counters), keepRowB = countedRow(103, counters);
  const { owner } = rig({ entities: [runE, keepE], freighters: [runRow, keepRowA, keepRowB],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 2);
  assert.equal(counters.rows, 3, 'row join reads each row id once');
  assert.equal(counters.jobs, 2, 'row-duplicate slot still does its job lookup before the row gate (old order)');
  assert.equal(runE.data.activityActorSlotId, RUNNER.id);
  assert.equal(keepE.data.activityActorSlotId, undefined);
  assert.equal(keepRowA.worldRecordId, undefined);
  assert.equal(keepRowB.worldRecordId, undefined);
});

test('X37 dead duplicate excluded; replaced live identity disqualifies', () => {
  const counters = freshCounters(), deadC = { actors: 0 };
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const deadDup = countedEntity(118, idFor(RUNNER), deadC, { alive: false, role: RUNNER.presentationRole });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole });
  const runRow = countedRow(102, counters), keepRow = countedRow(103, counters);
  const { owner, state } = rig({ entities: [runE, deadDup, keepE], freighters: [runRow, keepRow],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters });
  // Replacement: the entities map now holds a different object under keeperE's id.
  state.entities.set(keepE.id, { id: keepE.id, type: 'ship', alive: true, homeSectorId: SECTOR, data: {} });
  owner._rebindTethysSavedCast();
  assert.equal(deadC.actors, 0);
  assert.equal(counters.actors, 2, 'only alive actors are read');
  assert.equal(counters.rows, 2);
  assert.equal(counters.jobs, 2, 'keeper reaches the gate chain and fails at entities.get identity');
  assert.equal(runE.data.activityActorSlotId, RUNNER.id, 'dead twin does not disqualify');
  assert.equal(keepE.data.activityActorSlotId, undefined, 'replaced identity never stamps the stale hull');
  assert.equal(keepRow.worldRecordId, undefined);
});

test('X37 missing job stamps; flee job defers and marks pending (job lookup stays live per slot)', () => {
  const counters = freshCounters();
  const mRun = { totalQty: 6, lines: [] };
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole, manifest: mRun });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole });
  const runRow = countedRow(102, counters), keepRow = countedRow(103, counters);
  const { owner } = rig({ entities: [runE, keepE], freighters: [runRow, keepRow],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters,
    jobMap: { [`job:${idFor(KEEPER)}`]: { job: { phase: 'flee' } } } });
  owner._rebindTethysSavedCast();
  assert.equal(counters.jobs, 2);
  assert.equal(runE.data.activityActorSlotId, RUNNER.id, 'null job (missing) does not block the stamp');
  assert.equal(runRow.manifest, mRun);
  assert.equal(keepE.data.activityActorSlotId, undefined, 'flee job defers this slot only');
  assert.equal(keepRow.worldRecordId, undefined);
  assert.equal(owner._tethysSavedCastRebindPending, true);
});

test('X37 second return rebuilds the join: mutations between casts are seen (no cross-call cache)', () => {
  const counters = freshCounters();
  const mRun = { totalQty: 1 }, mKeep = { totalQty: 2 }, mKeepNew = { totalQty: 3 };
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole, manifest: mRun });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole, manifest: mKeep });
  const runRow = countedRow(102, counters), keepRow = countedRow(103, counters);
  const { owner, state, reset } = rig({ entities: [runE, keepE], freighters: [runRow, keepRow],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(runE.data.activityActorSlotId, RUNNER.id);
  assert.equal(keepE.data.activityActorSlotId, KEEPER.id);
  assert.equal(counters.actors, 2);
  assert.equal(counters.rows, 2);
  assert.equal(counters.jobs, 2);
  // Mutations between returns: runner gains a live duplicate; keeper hull is replaced.
  const runDup = countedEntity(112, idFor(RUNNER), counters, { role: RUNNER.presentationRole });
  const keepNew = countedEntity(113, idFor(KEEPER), counters, { role: KEEPER.presentationRole, manifest: mKeepNew });
  const keepNewRow = countedRow(113, counters);
  keepE.data.worldRecordId = 'wr_gone';
  state.entityList.push(runDup, keepNew);
  state.entities.set(runDup.id, runDup);
  state.entities.set(keepNew.id, keepNew);
  state.traffic.freighters.push(keepNewRow);
  reset();
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 4, 'second cast re-reads every alive actor exactly once');
  assert.equal(counters.rows, 3, 'second cast re-reads every freighter row exactly once');
  assert.equal(counters.jobs, 1, 'runner duplicate collected before job lookup; keeper replacement only');
  assert.equal(runDup.data.activityActorSlotId, undefined);
  assert.equal(runRow.manifest, mRun, 'disqualified runner row keeps its first-cast manifest');
  assert.equal(keepNew.data.activityActorSlotId, KEEPER.id,
    'rebuilt join stamps the replacement hull (a cached first-cast map would keep the gone hull)');
  assert.equal(keepNewRow.worldRecordId, idFor(KEEPER));
  assert.equal(keepNewRow.manifest, mKeepNew);
  assert.equal(keepRow.manifest, mKeep, 'gone hull row untouched on second cast');
});

test('X37 single eligible slot skips the freighter roster when the hull is absent', () => {
  const counters = freshCounters();
  const otherE = countedEntity(102, 'wr_other', counters, { role: RUNNER.presentationRole });
  const fillerE = countedEntity(104, 'wr_filler', counters);
  const rows = [countedRow(102, counters), countedRow(104, counters)];
  const { owner } = rig({ entities: [otherE, fillerE], freighters: rows,
    records: [recordFor(RUNNER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 2, 'one pass over alive actors');
  assert.equal(counters.rows, 0, 'freighters never scanned: no live entity matched');
  assert.equal(counters.jobs, 0);
  assert.equal(otherE.data.activityActorSlotId, undefined);
});

test('X37 single eligible slot joins its own freight row', () => {
  const counters = freshCounters();
  const mRun = { totalQty: 4 };
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole, manifest: mRun });
  const fillerE = countedEntity(104, 'wr_filler', counters);
  const runRow = countedRow(102, counters), fillerRow = countedRow(104, counters);
  const { owner } = rig({ entities: [runE, fillerE], freighters: [runRow, fillerRow],
    records: [recordFor(RUNNER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.actors, 2);
  assert.equal(counters.rows, 2, 'one freighter pass');
  assert.equal(counters.jobs, 1);
  assert.equal(runE.data.activityActorSlotId, RUNNER.id);
  assert.equal(runRow.worldRecordId, idFor(RUNNER));
  assert.equal(runRow.manifest, mRun);
});

test('X37 already-stamped slot is skipped untouched in a multi-slot cast', () => {
  const counters = freshCounters();
  const sentinel = { totalQty: 99 };
  const runE = countedEntity(102, idFor(RUNNER), counters, { role: RUNNER.presentationRole, intent: { x: 1 } });
  const keepE = countedEntity(103, idFor(KEEPER), counters, { role: KEEPER.presentationRole,
    slotId: KEEPER.id, intent: 'keepme', manifest: { totalQty: 5 } });
  const runRow = countedRow(102, counters);
  const keepRow = countedRow(103, counters, { worldRecordId: idFor(KEEPER),
    activityActorSlotId: KEEPER.id, manifest: sentinel });
  const { owner } = rig({ entities: [runE, keepE], freighters: [runRow, keepRow],
    records: [recordFor(RUNNER), recordFor(KEEPER)], counters });
  owner._rebindTethysSavedCast();
  assert.equal(counters.jobs, 2, 'already-stamped check still runs after the per-slot job lookup');
  assert.equal(runE.data.activityActorSlotId, RUNNER.id);
  assert.equal(runE.data.intent, null, 'stamp ran for the unstamped slot');
  assert.equal(keepE.data.intent, 'keepme', 'stamp did not run for the already-stamped slot');
  assert.equal(keepRow.manifest, sentinel, 'already-stamped row manifest untouched');
});
