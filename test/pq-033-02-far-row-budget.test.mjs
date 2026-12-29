import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FAR_ROW_BUDGET,
  FAR_ROW_ORPHAN_GRACE_S,
  FAR_ACTOR_SCHEMA,
  ensureFarActorTable,
  enforceFarRowBudget,
  insertFarActor,
  serializeFarActorTable,
  restoreFarActorTable,
  dropFarActorSector,
  promoteFarActor,
  farActorHoldsWorldRecord,
} from '../src/world/farActorTable.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';

function bareState() {
  return { world: {}, simTime: 1000 };
}

function expendableRow(state, id) {
  // Ordinary shelved ambience: no jobId, no worldRecordId anywhere.
  return insertFarActor(state, { id, type: 'ship', pos: { x: id * 10, z: 0 }, vel: { x: 0, z: 0 } }, 900);
}

// T3 helpers. `lease` on a far row is its spawn-budget claimant
// (`budgetRequester`, stamped at shelve time and re-acquired on promote);
// ownership is the durable anchors farRowIsDurable checks: a live npcJob bag
// entry, a live world-record bag entry, or an authored site owner.
function shelvedRow(state, id, { at = 900, jobId = null, data = {}, budgetRequester = null, homeSectorId = null } = {}) {
  const entity = { id, type: 'ship', pos: { x: id * 10, z: 0 }, vel: { x: 0, z: 0 }, data: { ...data } };
  if (jobId != null) entity.data.jobId = jobId;
  if (homeSectorId != null) entity.homeSectorId = homeSectorId;
  const rec = insertFarActor(state, entity, at);
  if (budgetRequester != null) rec.budgetRequester = budgetRequester;
  return rec;
}

function leaseClaimants(table) {
  const out = {};
  for (const row of table.rows) if (row.budgetRequester != null) out[row.id] = row.budgetRequester;
  return out;
}

function promoteHarness(state, budget) {
  const calls = [];
  const helpers = {
    spawnBudget: budget,
    spawnEntity: (spec) => {
      calls.push(spec);
      const ent = { id: spec.id, type: spec.type, alive: true, data: spec.data, pos: spec.pos, vel: spec.vel, activity: {} };
      if (state.entities) state.entities.set(ent.id, ent);
      return ent;
    },
  };
  return { helpers, calls };
}

test('the far table keeps its newest rows within the budget and evicts oldest-first', () => {
  const state = bareState();
  for (let id = 1; id <= FAR_ROW_BUDGET + 12; id += 1) expendableRow(state, id);
  const table = ensureFarActorTable(state);
  assert.equal(table.rows.length, FAR_ROW_BUDGET + 12, 'precondition: rows over budget before the sweep');

  const evicted = enforceFarRowBudget(state);
  assert.equal(table.rows.length, FAR_ROW_BUDGET, 'the sweep holds the table at the budget');
  assert.ok(evicted >= 12, 'the sweep evicted the overage');
  assert.equal(table.rows[0].id, 13, 'eviction is oldest-first');
  assert.equal(table.rows[table.rows.length - 1].id, FAR_ROW_BUDGET + 12, 'newest rows survive');
  assert.equal(table.byId.size, table.rows.length, 'byId tracks the surviving rows');
  for (const row of table.rows) assert.ok(table.grid.get(row._cell).includes(row), 'grid tracks the surviving rows');
});

test('a row anchoring a world record or a job relink is never evicted, even oldest', () => {
  const state = bareState();
  // Durable rows inserted FIRST (oldest positions).
  const recordRow = expendableRow(state, 1);
  recordRow.data = { worldRecordId: 'wr:convoy:1' };
  const jobRow = expendableRow(state, 2);
  jobRow.jobId = 'job:7';
  const nestedJobRow = expendableRow(state, 3);
  nestedJobRow.data = { jobId: 'job:9' };
  for (let id = 4; id <= FAR_ROW_BUDGET + 30; id += 1) expendableRow(state, id);

  enforceFarRowBudget(state);
  const table = ensureFarActorTable(state);
  assert.ok(table.rows.length <= FAR_ROW_BUDGET, 'the budget still holds');
  assert.equal(farActorHoldsWorldRecord(state, 'wr:convoy:1'), true, 'the record-anchoring row survives');
  assert.ok(table.byId.has(2), 'the job-relinking row survives');
  assert.ok(table.byId.has(3), 'the nested-job row survives');
  assert.equal(table.byId.has(4), false, 'the oldest expendable neighbour was evicted first');
});

test('the serialized far table stays bounded across an endless shelving session', () => {
  const state = bareState();
  // Simulate a long dock-camper session: far more shelves than any live budget would allow.
  for (let id = 1; id <= FAR_ROW_BUDGET * 4; id += 1) {
    const row = expendableRow(state, id);
    if (id % 5 === 0) { row.type = 'wreck'; row.hull = 0; } // far-fight wreckage never expires on its own
    if (id % 7 === 0) { row.data = { worldRecordId: `wr:convoy:${id}` }; } // durable rows keep arriving too
    enforceFarRowBudget(state);
  }
  const data = serializeFarActorTable(state.world.farActors);
  assert.ok(data, 'the table serializes');
  assert.equal(data.schema, FAR_ACTOR_SCHEMA);
  assert.ok(data.rows.length <= FAR_ROW_BUDGET + 40, `serialized rows bounded (got ${data.rows.length})`);
  assert.ok(data.rows.length < FAR_ROW_BUDGET * 4, 'the save does not accumulate every actor ever shelved');
});

test('a spent orphan is swept only after its grace window; authored site rows are never spent', () => {
  // PQ-033.02 D28 residual: a shelved traffic row kept its durability exemption after the
  // 180 s recent-memory gc reclaimed its RECENT record — the one far-row channel with no
  // plateau. Two classes must NOT be swept with it:
  //   • authored world-site component rows — their data.worldRecordId is a site component id
  //     (persistenceOwner:'asteroidSites'), which captureEntityRecord refuses by design, so
  //     it can never resolve in the records bag; the first sweep ate Ceres site wrecks and
  //     turned check:pq020:ceres-topology red (materializedEntities 1 vs 15).
  //   • freshly shelved rows whose record has not landed yet (capture walks live entities on
  //     its own cadence) — the FAR_ROW_ORPHAN_GRACE_S window absorbs the transient.
  const state = {
    world: { records: { byId: { 'wr:convoy:live': { recordId: 'wr:convoy:live' } } } },
    npcJobs: { byId: { 'job:live': { job: {} } } },
    simTime: 1000,
  };
  const anchored = expendableRow(state, 1);
  anchored.data = { worldRecordId: 'wr:convoy:live' }; // record still in the bag
  const jobRow = expendableRow(state, 2);
  jobRow.jobId = 'job:live'; // job bag entry still exists

  // Authored site component, shelved long ago: never spent, whatever the bags say.
  const siteWreck = expendableRow(state, 3);
  siteWreck.virtualizedAt = 1000 - (FAR_ROW_ORPHAN_GRACE_S * 4);
  siteWreck.data = {
    persistenceOwner: 'asteroidSites',
    worldSiteId: 'world_site_ceres_cinder_sluice',
    worldSiteComponentId: 'world_site_ceres_cinder_sluice/component/wreck_1',
    worldRecordId: 'world_site_ceres_cinder_sluice/component/wreck_1',
  };

  // Unanchored id-carrying rows: swept only once the grace window has fully elapsed.
  const staleOrphan = expendableRow(state, 4);
  staleOrphan.virtualizedAt = 1000 - (FAR_ROW_ORPHAN_GRACE_S + 5);
  staleOrphan.data = { worldRecordId: 'wr:gone:old' }; // record reclaimed long ago
  const youngOrphan = expendableRow(state, 5);
  youngOrphan.virtualizedAt = 1000 - 10; // shelved moments ago; its record may still land
  youngOrphan.data = { worldRecordId: 'wr:gone:new' };
  const plain = expendableRow(state, 6); // no ids at all: the budget, not the sweep, decides

  const evicted = enforceFarRowBudget(state); // rows far under FAR_ROW_BUDGET
  const table = ensureFarActorTable(state);
  assert.equal(table.byId.has(1), true, 'the record-anchored row survives');
  assert.equal(table.byId.has(2), true, 'the job-anchored row survives');
  assert.equal(table.byId.has(3), true,
    'an authored site-component row is durable by construction (persistenceOwner/worldSiteId)');
  assert.equal(table.byId.has(4), false, 'a row whose anchors vanished past the grace window is swept');
  assert.equal(table.byId.has(5), true, 'a row still inside its grace window is not swept');
  assert.equal(table.byId.has(6), true, 'a plain under-budget row is the budget\'s business, not the sweep\'s');
  assert.equal(evicted, 1, 'exactly the one spent orphan was evicted');

  // Once the transient's grace closes with no record ever landing, it is spent too.
  state.simTime = youngOrphan.virtualizedAt + FAR_ROW_ORPHAN_GRACE_S + 1;
  enforceFarRowBudget(state);
  assert.equal(table.byId.has(5), false, 'after the grace window an still-unanchored row is swept');
  assert.equal(table.byId.has(3), true, 'the authored site row still survives the later pass');
});

// --- T3: ownership of dormant jobs under pressure ---------------------------
// Ownership (durable): live npcJob bag entry, live world-record bag entry, or
// authored site owner (persistenceOwner/worldSiteId). A lease is only the
// spawn-budget claimant stamped on the row (`budgetRequester`): it must never
// keep a spent row alive, and a dead reference must never re-acquire a slot.

test('T3 arm A: over-budget sequence either side of the grace deadline evicts spent orphans only, durable claimants survive', () => {
  const G = FAR_ROW_ORPHAN_GRACE_S;
  const state = bareState();
  state.entities = new Map();
  state.npcJobs = { byId: {
    'job:mission-live': { job: { missionId: 'mission:live-1' } },
    'job:assignment-live': { job: {} },
  } };
  state.world.records = { byId: {
    'wr:mission-live': { recordId: 'wr:mission-live' },
    'wr:assignment-live': { recordId: 'wr:assignment-live' },
  } };
  // Oldest rows are plain ambience: budget pressure lands on them first.
  for (let id = 1; id <= 6; id += 1) expendableRow(state, id);
  // Spent orphans: job and record both gone, distinct dead claimants.
  const orphans = [];
  for (let n = 0; n < 4; n += 1) {
    orphans.push(shelvedRow(state, 10 + n, {
      at: 1000, jobId: `job:gone:${n}`, budgetRequester: `claimant:dead:${n}`,
      data: { worldRecordId: `wr:gone:${n}` },
    }));
  }
  // Returning mission worker: live mission claim carried by its job + record.
  const missionRow = shelvedRow(state, 20, {
    at: 1000, jobId: 'job:mission-live', budgetRequester: 'claimant:mission',
    data: { worldRecordId: 'wr:mission-live' },
  });
  missionRow.data.missionId = 'mission:live-1';
  // Authored site owner: durable by construction, ancient, no bag anchors.
  const siteRow = shelvedRow(state, 21, {
    at: 1000 - G * 4, budgetRequester: 'claimant:site',
    data: {
      persistenceOwner: 'asteroidSites',
      worldSiteId: 'world_site_ceres_cinder_sluice',
      worldSiteComponentId: 'world_site_ceres_cinder_sluice/component/wreck_1',
      worldRecordId: 'world_site_ceres_cinder_sluice/component/wreck_1',
    },
  });
  // Live assignment: live job and live record.
  const liveRow = shelvedRow(state, 22, {
    at: 1000, jobId: 'job:assignment-live', budgetRequester: 'claimant:live-assignment',
    data: { worldRecordId: 'wr:assignment-live' },
  });
  // Young orphan shelved at the first pass: inside grace on both sides tested.
  const youngRow = shelvedRow(state, 23, {
    at: 1000 + G - 1, jobId: 'job:gone:young', budgetRequester: 'claimant:young',
    data: { worldRecordId: 'wr:gone:young' },
  });
  for (let id = 100; id < 100 + 120; id += 1) expendableRow(state, id);
  const table = ensureFarActorTable(state);
  assert.equal(table.rows.length, FAR_ROW_BUDGET + 6, 'precondition: sequence longer than the real budget');
  assert.equal(table.byJobId.get('job:mission-live'), missionRow, 'precondition: mission job indexed on its row');

  // Just before the deadline (age G-1): no spent eviction yet; the budget
  // overage is absorbed by the six oldest plain rows.
  state.simTime = 1000 + G - 1;
  assert.equal(enforceFarRowBudget(state), 6, 'before deadline: only the oldest plain overage is evicted');
  assert.equal(table.rows.length, FAR_ROW_BUDGET, 'before deadline: table held at budget');
  for (const row of orphans) assert.equal(table.byId.has(row.id), true, `before deadline: orphan ${row.id} inside grace survives`);
  assert.deepEqual(leaseClaimants(table), {
    10: 'claimant:dead:0', 11: 'claimant:dead:1', 12: 'claimant:dead:2', 13: 'claimant:dead:3',
    20: 'claimant:mission', 21: 'claimant:site', 22: 'claimant:live-assignment', 23: 'claimant:young',
  }, 'before deadline: every lease claimant still on its row');

  // Exactly at the deadline (age G): the grace comparison is strict, not spent.
  state.simTime = 1000 + G;
  assert.equal(enforceFarRowBudget(state), 0, 'at deadline: age == grace is not yet spent');
  assert.equal(table.byId.has(10), true, 'at deadline: orphan still shelved');

  // Just past the deadline (age G+1): the four spent orphans are swept; the
  // mission worker, site owner, live assignment and young orphan survive.
  state.simTime = 1000 + G + 1;
  assert.equal(enforceFarRowBudget(state), 4, 'past deadline: exactly the spent orphans are evicted');
  assert.equal(table.rows.length, FAR_ROW_BUDGET - 4, 'past deadline: record count after the sweep');
  for (const row of orphans) {
    assert.equal(table.byId.has(row.id), false, `past deadline: spent orphan ${row.id} enforced out`);
    assert.equal(table.byJobId.has(row.jobId) && table.byJobId.get(row.jobId) === row, false,
      `past deadline: dead job reference ${row.jobId} no longer indexed`);
    assert.equal(table.grid.get(row._cell)?.includes(row) ?? false, false, `past deadline: orphan ${row.id} out of the grid`);
  }
  for (const row of [missionRow, siteRow, liveRow, youngRow]) {
    assert.equal(table.byId.has(row.id), true, `past deadline: durable row ${row.id} survives`);
    assert.ok(table.grid.get(row._cell).includes(row), `past deadline: survivor ${row.id} still in the grid`);
  }
  assert.equal(table.byJobId.get('job:mission-live'), missionRow, 'mission worker keeps its job index');
  assert.equal(table.byJobId.get('job:assignment-live'), liveRow, 'live assignment keeps its job index');
  assert.deepEqual(leaseClaimants(table), {
    20: 'claimant:mission', 21: 'claimant:site', 22: 'claimant:live-assignment', 23: 'claimant:young',
  }, 'past deadline: only survivor claimants remain — no dead claimant leases linger');
  assert.deepEqual(Object.keys(state.npcJobs.byId).sort(), ['job:assignment-live', 'job:mission-live'],
    'no live job was lost to the sweep');
  assert.deepEqual(Object.keys(state.world.records.byId).sort(), ['wr:assignment-live', 'wr:mission-live'],
    'no live record was lost to the sweep');

  // No reacquisition from a dead reference: promoting an enforced-out orphan
  // must not spawn or reserve a spawn-budget slot under its dead claimant.
  const budget = makeBudgetApi(state);
  const { helpers, calls } = promoteHarness(state, budget);
  assert.ok(!promoteFarActor(state, orphans[0].id, helpers), 'dead orphan reference does not promote');
  assert.equal(calls.length, 0, 'dead orphan reference spawns nothing');
  assert.equal(budget.current(), 0, 'dead claimant re-acquires no spawn-budget slot');
  assert.equal(budget.ownerForEntity(orphans[0].id), null, 'dead orphan id stays unbound');

  // Positive control: the live assignment still promotes and re-acquires
  // exactly one slot under its own claimant.
  const promoted = promoteFarActor(state, liveRow.id, helpers);
  assert.ok(promoted, 'live assignment promotes after the pressure passes');
  assert.equal(promoted.id, liveRow.id, 'live assignment returns under its own id');
  assert.equal(budget.ownerForEntity(liveRow.id), 'claimant:live-assignment', 'promoted row re-acquires its own claimant');
  assert.equal(budget.current(), 1, 'exactly one slot re-acquired');
  assert.equal(table.byId.has(liveRow.id), false, 'promoted row consumed from the table');
  assert.equal(table.byId.has(missionRow.id), true, 'mission row untouched by the promotion');
});

test('T3 arm A: durable rows alone over the budget are never evicted — live jobs win over the count', () => {
  const state = bareState();
  const durableCount = FAR_ROW_BUDGET + 2;
  const jobIds = [];
  const recordIds = [];
  for (let n = 0; n < durableCount; n += 1) { jobIds.push(`job:live:${n}`); recordIds.push(`wr:live:${n}`); }
  state.npcJobs = { byId: Object.fromEntries(jobIds.map((j) => [j, { job: {} }])) };
  state.world.records = { byId: Object.fromEntries(recordIds.map((r) => [r, { recordId: r }])) };
  // Spent orphans first (oldest), then the durable flood, then plain rows.
  for (let id = 1; id <= 3; id += 1) {
    shelvedRow(state, id, { at: 100, jobId: `job:gone:${id}`, budgetRequester: `claimant:dead:${id}`, data: { worldRecordId: `wr:gone:${id}` } });
  }
  for (let n = 0; n < durableCount; n += 1) {
    shelvedRow(state, 200 + n, {
      at: 100, jobId: `job:live:${n}`, budgetRequester: `claimant:live:${n}`,
      data: { worldRecordId: `wr:live:${n}` },
    });
  }
  for (let id = 400; id <= 404; id += 1) expendableRow(state, id);
  const table = ensureFarActorTable(state);
  assert.equal(table.rows.length, durableCount + 8, 'precondition: durable flood plus evictable rows');

  const evicted = enforceFarRowBudget(state);
  assert.equal(evicted, 8, '3 spent orphans swept + 5 plain rows budget-evicted; no durable row touched');
  assert.equal(table.rows.length, durableCount, 'record count is exactly the durable survivors, over the nominal budget');
  assert.equal(Object.keys(leaseClaimants(table)).length, durableCount, 'every durable lease claimant survives');
  assert.equal(leaseClaimants(table)[200], 'claimant:live:0', 'first durable claimant intact');
  assert.equal(leaseClaimants(table)[200 + durableCount - 1], `claimant:live:${durableCount - 1}`, 'last durable claimant intact');
  assert.equal(table.byId.has(1), false, 'oldest spent orphan enforced out');
  assert.equal(table.byId.has(400), false, 'newest plain row enforced out before any durable row');
  assert.equal(table.byJobId.size, durableCount, 'every live job still indexed on its surviving row');
  assert.deepEqual(Object.keys(state.npcJobs.byId).sort(), [...jobIds].sort(), 'no live job deleted from the bag');
});

test('T3 arm A disagreement: a live mission claim with no job/record anchor is evicted under budget pressure', () => {
  // A restored legacy row can carry data.missionId verbatim (restore appends
  // rows as-is, and the Morrow-twin migration treats missionId as identity).
  // A live mission claim is durable ownership, not a stale lease: under
  // pressure it must survive like the job/record-anchored mission worker.
  const state = { world: { records: { byId: {} } }, npcJobs: { byId: {} }, simTime: 1000 };
  restoreFarActorTable(state, {
    schema: FAR_ACTOR_SCHEMA, version: 0,
    rows: [{
      id: 1, type: 'ship', alive: true, farResident: true,
      pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
      radius: 8, mass: 20, hull: 60, hullMax: 60, shield: 0, shieldMax: 0, team: 2,
      factionId: null, homeSectorId: 'sector_alpha', hullDefId: null,
      intent: null, route: null, lastExactT: 900, nextEventAtT: -1,
      collides: true, data: { missionId: 'mission:live-1' },
      jobId: null, trafficRole: null, virtualizedAt: 900, budgetRequester: 'claimant:mission',
    }],
  });
  for (let id = 2; id <= FAR_ROW_BUDGET + 5; id += 1) expendableRow(state, id);
  const table = ensureFarActorTable(state);
  assert.equal(table.rows.length, FAR_ROW_BUDGET + 5, 'precondition: over budget with the mission row oldest');
  enforceFarRowBudget(state);
  assert.equal(table.byId.has(1), true,
    'live mission claim survives budget pressure (claimant:mission, mission:live-1 still live)');
});

test('T3 arm B: restoring an older shelf follows current durable fields — a stale lease does not resurrect its claimant', () => {
  const G = FAR_ROW_ORPHAN_GRACE_S;
  // Older shelf: at serialize time the worker's job and record were live.
  const older = bareState();
  older.npcJobs = { byId: { 'job:w': { job: {} } } };
  older.world.records = { byId: { 'wr:w': { recordId: 'wr:w' }, 'wr:kept': { recordId: 'wr:kept' } } };
  shelvedRow(older, 9, {
    at: 1000, jobId: 'job:w', budgetRequester: 'claimant:old-worker',
    data: { worldRecordId: 'wr:w' },
  });
  shelvedRow(older, 10, {
    at: 1000, budgetRequester: 'claimant:kept', data: { worldRecordId: 'wr:kept' },
  });
  const payload = JSON.parse(JSON.stringify(serializeFarActorTable(older.world.farActors)));

  // Restored later: the job was released and its record reclaimed; only
  // wr:kept is still durable. Owner bags are present — the anchors are gone.
  const state = bareState();
  state.entities = new Map();
  state.simTime = 1000 + G + 50;
  state.npcJobs = { byId: {} };
  state.world.records = { byId: { 'wr:kept': { recordId: 'wr:kept' } } };
  const budget = makeBudgetApi(state);
  const table = restoreFarActorTable(state, payload);
  assert.deepEqual(table.rows.map((r) => r.id).sort((a, b) => a - b), [9, 10], 'older rows restore verbatim');
  assert.equal(leaseClaimants(table)[9], 'claimant:old-worker', 'the stale lease is still stamped on the restored row');
  assert.equal(budget.current(), 0, 'restore alone resurrects no spawn-budget claimant');

  assert.equal(enforceFarRowBudget(state), 1, 'past grace with dead anchors, the older worker row is spent');
  assert.deepEqual(table.rows.map((r) => r.id), [10], 'ownership follows the current durable fields, not the older row');
  assert.deepEqual(leaseClaimants(table), { 10: 'claimant:kept' }, 'no lease survives for claimant:old-worker');

  const { helpers, calls } = promoteHarness(state, budget);
  assert.ok(!promoteFarActor(state, 9, helpers), 'the dead older reference does not promote');
  assert.equal(calls.length, 0, 'the dead older reference spawns nothing');
  assert.equal(budget.current(), 0, 'the stale lease does not resurrect claimant:old-worker in the budget');
  assert.equal(budget.ownerForEntity(9), null, 'the older row id stays unbound');

  const kept = promoteFarActor(state, 10, helpers);
  assert.ok(kept, 'the still-durable older row promotes');
  assert.equal(budget.ownerForEntity(10), 'claimant:kept', 'durable row re-acquires its own claimant');
  assert.equal(budget.current(), 1, 'exactly the durable claimant is re-acquired');
});

test('T3 arm C: sector removal clears only that sector — other sector rows, leases and job indexes intact', () => {
  const state = bareState();
  state.npcJobs = { byId: { 'job:alpha-live': { job: {} }, 'job:beta-live': { job: {} } } };
  state.world.records = { byId: {
    'wr:beta-live': { recordId: 'wr:beta-live' },
    'wr:beta-kept': { recordId: 'wr:beta-kept' },
  } };
  shelvedRow(state, 1, { jobId: 'job:alpha-live', budgetRequester: 'claimant:alpha-live', homeSectorId: 'sector_alpha' });
  shelvedRow(state, 2, { budgetRequester: 'claimant:alpha-plain', homeSectorId: 'sector_alpha' });
  shelvedRow(state, 3, { jobId: 'job:alpha-gone', budgetRequester: 'claimant:alpha-dead', homeSectorId: 'sector_alpha', data: { worldRecordId: 'wr:alpha-gone' } });
  const betaLive = shelvedRow(state, 4, { jobId: 'job:beta-live', budgetRequester: 'claimant:beta-live', homeSectorId: 'sector_beta', data: { worldRecordId: 'wr:beta-live' } });
  shelvedRow(state, 5, { budgetRequester: 'claimant:beta-plain', homeSectorId: 'sector_beta' });
  shelvedRow(state, 6, { jobId: 'job:beta-gone', budgetRequester: 'claimant:beta-kept', homeSectorId: 'sector_beta', data: { worldRecordId: 'wr:beta-kept' } });
  shelvedRow(state, 7, { budgetRequester: 'claimant:no-sector' });
  const table = ensureFarActorTable(state);
  assert.equal(table.rows.length, 7, 'precondition: two sectors plus an unsectoried row');

  assert.equal(dropFarActorSector(state, 'sector_alpha'), 3, 'exactly the alpha rows are dropped');
  assert.deepEqual(table.rows.map((r) => r.id), [4, 5, 6, 7], 'only beta and unsectoried rows survive');
  assert.deepEqual([...table.byId.keys()].sort((a, b) => a - b), [4, 5, 6, 7], 'byId tracks the survivors');
  assert.equal(table.byJobId.has('job:alpha-live'), false, 'alpha job index cleared with its sector');
  assert.equal(table.byJobId.get('job:beta-live'), betaLive, 'beta job index intact');
  assert.deepEqual(leaseClaimants(table), {
    4: 'claimant:beta-live', 5: 'claimant:beta-plain', 6: 'claimant:beta-kept', 7: 'claimant:no-sector',
  }, 'beta leases intact, alpha claimants gone with their rows');
  assert.deepEqual(serializeFarActorTable(table).rows.map((r) => r.id), [4, 5, 6, 7],
    'the serialized shelf no longer carries sector_alpha');
  assert.equal(dropFarActorSector(state, 'sector_alpha'), 0, 'a second removal of the same sector is a no-op');
});

test('T3 arm C disagreement: a far row identified only by data.sectorId escapes sector removal', () => {
  // Sibling lookups in the same file treat data.sectorId as a sector carrier
  // (findFarActorForTargetIdentity; snapshotActor falls back to it for
  // homeSectorId), and restore admits such legacy rows verbatim. Sector
  // removal must clear them with their sector, not leak them.
  const state = bareState();
  restoreFarActorTable(state, {
    schema: FAR_ACTOR_SCHEMA, version: 0,
    rows: [
      {
        id: 1, type: 'ship', alive: true, farResident: true,
        pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
        radius: 8, mass: 20, hull: 60, hullMax: 60, shield: 0, shieldMax: 0, team: 2,
        factionId: null, homeSectorId: null, hullDefId: null,
        intent: null, route: null, lastExactT: 900, nextEventAtT: -1,
        collides: true, data: { sectorId: 'sector_alpha' },
        jobId: null, trafficRole: null, virtualizedAt: 900, budgetRequester: 'claimant:alpha-legacy',
      },
      {
        id: 2, type: 'ship', alive: true, farResident: true,
        pos: { x: 20, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
        radius: 8, mass: 20, hull: 60, hullMax: 60, shield: 0, shieldMax: 0, team: 2,
        factionId: null, homeSectorId: 'sector_beta', hullDefId: null,
        intent: null, route: null, lastExactT: 900, nextEventAtT: -1,
        collides: true, data: {},
        jobId: null, trafficRole: null, virtualizedAt: 900, budgetRequester: 'claimant:beta',
      },
    ],
  });
  const table = ensureFarActorTable(state);
  assert.equal(dropFarActorSector(state, 'sector_alpha'), 1, 'the data.sectorId-only alpha row is dropped with its sector');
  assert.equal(table.byId.has(1), false, 'no sector_alpha row leaks past removal');
  assert.deepEqual(leaseClaimants(table), { 2: 'claimant:beta' }, 'beta row and lease intact');
});
