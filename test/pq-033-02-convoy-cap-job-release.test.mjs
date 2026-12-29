// PQ-033.02 — a convoy hull refused by the alive-convoy ledger cap must not leave a phantom job.
//
// The release soak found this: every save/load roundtrip minted fresh ambient convoy identities,
// the ledger cap refused their records (by design — "excess live haulers stay ambient"), and the
// job keyed on the refused record stayed in state.npcJobs forever. The bag grew ~+4 jobs per
// roundtrip until localStorage refused the quick save at 5 MB (soak cycle 42). A job re-enters the
// world only through a persisted record — npcJobsRuntime restores every job VIRTUAL and re-links it
// by worldRecordId — so the refusal must release the job in the same breath as the phantom id.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { save } from '../src/save/saveSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import {
  MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR,
  RECORD_KIND,
  RETENTION_CLASS,
  deserializeRecordsBag,
  isPermanentWorldRecord,
  markRecordDestroyed,
  recordsForSector,
  serializeRecordsBag,
  stableRecordId,
} from '../src/world/worldRecords.js';

const SECTOR = 'sector_helios_prime';
const SEED = 47;

const HAULER_ROUTE = [
  { id: 'origin', pos: { x: 0, z: 0 }, label: 'Helios Station' },
  { id: 'dest', pos: { x: 900, z: 120 }, label: 'Ceres Depot' },
];

function boot() {
  const state = createGameState(SEED);
  state.mode = 'flight';
  state.meta.seed = SEED;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  const npcJobs = Object.assign(Object.create(npcJobsRuntime), {});
  npcJobs.init(ctx);
  return { state, bus, helpers, world, npcJobs };
}

function convoyHull(helpers, index) {
  const entity = helpers.spawnEntity({
    type: 'ship', pos: { x: 1200 + index * 40, z: 300 }, radius: 6, mass: 20,
    hull: 60, hullMax: 60, collides: true,
  });
  const identityKey = `traffic:hauler:${index}:1200:300`;
  entity.data = entity.data || {};
  entity.homeSectorId = SECTOR;
  entity.data.homeSectorId = SECTOR;
  entity.data.sectorId = SECTOR;
  entity.data.trafficRole = 'hauler';
  entity.data.identityKey = identityKey;
  entity.data.worldRecordId = stableRecordId(SEED, SECTOR, RECORD_KIND.CONVOY, identityKey);
  entity.flags = Object.assign({}, entity.flags, { persistent: true });
  return entity;
}

function assignHauler(helpers, entity) {
  return helpers.npcJobs.assign(entity, {
    kind: 'hauler', sectorId: SECTOR, route: HAULER_ROUTE, speed: 120,
    payload: { manifest: { lines: [], totalQty: 0, totalValue: 0 } },
  });
}

function stampedShip(helpers, identityKey, kind, mutate) {
  const entity = helpers.spawnEntity({
    type: 'ship', pos: { x: 600, z: 300 }, radius: 6, mass: 20,
    hull: 80, hullMax: 80, collides: true,
  });
  entity.data = entity.data || {};
  entity.homeSectorId = SECTOR;
  entity.data.homeSectorId = SECTOR;
  entity.data.sectorId = SECTOR;
  entity.data.identityKey = identityKey;
  entity.data.worldRecordId = stableRecordId(SEED, SECTOR, kind, identityKey);
  if (mutate) mutate(entity);
  return entity;
}

function convoyIdsOf(bag) {
  return recordsForSector(bag, SECTOR)
    .filter((rec) => rec.kind === RECORD_KIND.CONVOY && rec.alive !== false)
    .map((rec) => rec.recordId)
    .sort();
}

test('a cap refusal keeps the record and job out of the autosave but only releases them on demotion', () => {
  const { state, helpers, world, npcJobs } = boot();
  state.world.currentSectorId = SECTOR;
  const kept = [];
  for (let i = 0; i < MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR; i += 1) {
    const hull = convoyHull(helpers, i);
    kept.push({ hull, jobId: assignHauler(helpers, hull) });
  }
  for (const { jobId } of kept) assert.ok(jobId, 'a stamped convoy hull gets a durable job');

  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });
  const convoyRecords = recordsForSector(state.world.records, SECTOR)
    .filter((rec) => rec.kind === RECORD_KIND.CONVOY && rec.alive !== false);
  assert.equal(convoyRecords.length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR, 'the ledger fills to the cap');
  for (const { hull, jobId } of kept) {
    assert.equal(state.npcJobs.byId[jobId]?.worldRecordId, hull.data.worldRecordId,
      'a hull captured under the cap keeps its job');
  }

  const refused = convoyHull(helpers, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  const refusedRecordId = refused.data.worldRecordId;
  const refusedJobId = assignHauler(helpers, refused);
  assert.ok(refusedJobId, 'the refused hull is job-driven before capture');
  assert.equal(state.npcJobs.byId[refusedJobId].entityId, refused.id);

  const saver = Object.assign(Object.create(save), {
    state, registry: new Map([['world', world], ['npcJobsRuntime', npcJobs]]),
  });
  const plan = new Map(saver._saveCapturePlan());
  const records = plan.get('world')().records.byId;
  const entities = plan.get('entities')().persistent;
  const jobs = plan.get('npcJobs')().byId;
  assert.ok(records[kept[0].hull.data.worldRecordId]);
  assert.ok(entities.some(e => e.id === kept[0].hull.id));
  assert.ok(jobs[kept[0].jobId]);
  assert.equal(records[refusedRecordId], undefined);
  // The ledger has no room for it, but the pilot saw it: it comes back as passing traffic, jobless.
  assert.ok(entities.some(e => e.id === refused.id));
  assert.equal(jobs[refusedJobId], undefined);
  assert.equal(refused.data.worldRecordId, refusedRecordId);
  assert.equal(refused.data.jobId, refusedJobId);
  assert.equal(state.npcJobs.byId[refusedJobId].entityId, refused.id);

  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });

  assert.equal(state.world.records.byId[refusedRecordId], undefined,
    'the cap refuses the over-cap convoy record');
  assert.equal(refused.data.worldRecordId, undefined, 'the refused hull drops its phantom record id');
  assert.equal(state.npcJobs.byId[refusedJobId], undefined,
    'the refused hull releases its job — it could never re-link without a record');
  assert.equal(refused.data.jobId, undefined, 'the live hull is handed back to its ambient stepper');
  assert.equal(recordsForSector(state.world.records, SECTOR).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR,
    'the ledger stays at the cap');
  for (const { jobId } of kept) assert.ok(state.npcJobs.byId[jobId], 'kept hulls keep their jobs');
});

test('an over-cap refusal does not disturb an already-persisted convoy identity', () => {
  const { state, helpers, world } = boot();
  const first = convoyHull(helpers, 0);
  const jobId = assignHauler(helpers, first);
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });
  assert.ok(state.world.records.byId[first.data.worldRecordId], 'the first convoy persists');

  for (let i = 1; i < MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR; i += 1) {
    const hull = convoyHull(helpers, i);
    assignHauler(helpers, hull);
  }
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });

  const extra = convoyHull(helpers, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  assignHauler(helpers, extra);
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });

  assert.ok(state.world.records.byId[first.data.worldRecordId], 'an existing identity always refreshes');
  assert.equal(state.npcJobs.byId[jobId]?.entityId, first.id, 'the persisted hull keeps its live job link');
  assert.equal(state.world.records.byId[extra.data.worldRecordId], undefined, 'only the over-cap hull is refused');
});

// --- W3: capacity boundaries on the alive-convoy ledger ---------------------
// The convoy cap is first-come by projection order (projectSectorRecords in
// src/world/worldRecords.js counts only first-time captures); it does not use
// recordAgeRank. The generic per-sector bound (enforceSectorBound) still
// applies underneath, so survivors must also round-trip unchanged.

test('W3 convoy ledger: cap-1 and exact cap persist, cap+1 refused cleanly, freed slot admits a new hull', () => {
  const { state, helpers, world } = boot();
  state.world.currentSectorId = SECTOR;
  const kept = [];
  const fillTo = (target) => {
    while (kept.length < target) {
      const hull = convoyHull(helpers, kept.length);
      kept.push({ hull, jobId: assignHauler(helpers, hull) });
    }
    world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });
  };

  fillTo(MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR - 1);
  assert.equal(convoyIdsOf(state.world.records).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR - 1,
    'cap-1 persists every hull');
  for (const { jobId } of kept) assert.ok(state.npcJobs.byId[jobId], 'cap-1 hulls keep their jobs');

  fillTo(MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  assert.equal(convoyIdsOf(state.world.records).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR,
    'exact cap persists every hull');

  const refused = convoyHull(helpers, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  const refusedRecordId = refused.data.worldRecordId;
  const refusedJobId = assignHauler(helpers, refused);
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });
  assert.equal(state.world.records.byId[refusedRecordId], undefined, 'cap+1 convoy record refused');
  assert.equal(refused.data.worldRecordId, undefined, 'refused hull drops its phantom record id');
  assert.equal(state.npcJobs.byId[refusedJobId], undefined, 'refused hull releases its job');
  assert.equal(refused.data.jobId, undefined, 'refused hull is handed back jobless');
  assert.equal(convoyIdsOf(state.world.records).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR,
    'ledger stays at cap after the refusal');

  // Free one slot: kept[0] takes a player-caused terminal loss, and the
  // previously refused ambient hull leaves the sector. The next hull persists.
  const [freed, ...rest] = kept;
  const freedRecordId = freed.hull.data.worldRecordId;
  freed.hull.alive = false;
  delete state.npcJobs.byId[freed.jobId];
  markRecordDestroyed(state.world.records, freedRecordId, { outcome: 'destroyed', tick: 5000 });
  refused.alive = false;
  const replacement = convoyHull(helpers, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR + 1);
  const replacementJobId = assignHauler(helpers, replacement);
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });
  assert.ok(state.world.records.byId[replacement.data.worldRecordId], 'a freed slot admits the next convoy');
  assert.ok(state.npcJobs.byId[replacementJobId], 'the admitted hull keeps its job');
  assert.equal(state.world.records.byId[refusedRecordId], undefined, 'the refusal left no phantom behind');
  assert.equal(state.npcJobs.byId[refusedJobId], undefined, 'the refused job stays released');
  assert.equal(convoyIdsOf(state.world.records).length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  for (const { jobId } of rest) assert.ok(state.npcJobs.byId[jobId], 'surviving kept hulls keep their jobs');
});

test('W3 reverse-order convoy projection refuses exactly one hull cleanly and survivors round-trip twice', () => {
  const { state, helpers, world } = boot();
  state.world.currentSectorId = SECTOR;
  const hulls = [];
  for (let i = MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR; i >= 0; i -= 1) {
    const hull = convoyHull(helpers, i);
    hulls.push({ hull, jobId: assignHauler(helpers, hull), recordId: hull.data.worldRecordId });
  }
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });

  // First-come ledger: whichever hull projects last overflows, with the same
  // clean release as forward order (no phantom record, job, or partial state).
  const refused = hulls.filter(({ hull }) => hull.data.worldRecordId === undefined);
  assert.equal(refused.length, 1, 'exactly one hull is refused at cap+1');
  assert.equal(state.world.records.byId[refused[0].recordId], undefined, 'refused record absent');
  assert.equal(state.npcJobs.byId[refused[0].jobId], undefined, 'refused job released');
  assert.equal(refused[0].hull.data.jobId, undefined, 'refused hull handed back jobless');
  const survivors = convoyIdsOf(state.world.records);
  assert.equal(survivors.length, MAX_ALIVE_CONVOY_RECORDS_PER_SECTOR);
  for (const entry of hulls) {
    if (entry === refused[0]) continue;
    assert.ok(state.world.records.byId[entry.recordId], 'kept hull record persists');
    assert.ok(state.npcJobs.byId[entry.jobId], 'kept hull job persists');
  }

  // Round-trip the records bag twice through the save serialize path: the
  // survivor set is unchanged and the refusal is not resurrected.
  const once = deserializeRecordsBag(serializeRecordsBag(state.world.records));
  assert.deepEqual(convoyIdsOf(once), survivors);
  const twice = deserializeRecordsBag(serializeRecordsBag(once));
  assert.deepEqual(convoyIdsOf(twice), survivors);
  assert.equal(twice.byId[refused[0].recordId], undefined, 'round-trips do not resurrect the refused record');
});

test('W3 mission, named, player-loss and anonymous rows persist beside the convoy ledger and round-trip', () => {
  const { state, helpers, world } = boot();
  state.world.currentSectorId = SECTOR;
  const mission = stampedShip(helpers, 'mission:w3-target', RECORD_KIND.MISSION_TARGET, (e) => {
    e.data.missionTag = 'mission-w3';
  });
  const named = stampedShip(helpers, 'w3:named-actor', RECORD_KIND.NPC, (e) => {
    e.data.named = true;
    e.data.name = 'W3 Named Actor';
  });
  const loss = stampedShip(helpers, 'w3:player-loss', RECORD_KIND.NPC, null);
  const anonymous = stampedShip(helpers, 'w3:anonymous-old', RECORD_KIND.NPC, null);
  const traffic = convoyHull(helpers, 0);
  const trafficJobId = assignHauler(helpers, traffic);
  world._commitSectorDurableRecords(SECTOR, { reason: 'strip_full' });

  const bag = state.world.records;
  assert.equal(recordsForSector(bag, SECTOR).length, 5);
  assert.equal(bag.byId[mission.data.worldRecordId].kind, RECORD_KIND.MISSION_TARGET);
  assert.equal(isPermanentWorldRecord(bag.byId[mission.data.worldRecordId]), true,
    'mission target is permanent');
  assert.equal(isPermanentWorldRecord(bag.byId[named.data.worldRecordId]), true,
    'named actor is permanent');
  assert.equal(bag.byId[anonymous.data.worldRecordId].retentionClass, RETENTION_CLASS.RECENT,
    'anonymous row stays reclaimable recent memory');
  assert.deepEqual(convoyIdsOf(bag), [traffic.data.worldRecordId],
    'only the traffic hull consumes an alive-convoy slot');
  assert.ok(state.npcJobs.byId[trafficJobId], 'traffic hull keeps its job');

  // Player-caused loss: the terminal latch on the persisted row.
  const lossRecordId = loss.data.worldRecordId;
  loss.alive = false;
  markRecordDestroyed(bag, lossRecordId, { outcome: 'destroyed', tick: 5000 });
  assert.equal(bag.byId[lossRecordId].outcome, 'destroyed');
  assert.equal(isPermanentWorldRecord(bag.byId[lossRecordId]), true,
    'terminal destroyed loss is permanent');

  const survivors = recordsForSector(bag, SECTOR).map((rec) => rec.recordId).sort();
  const once = deserializeRecordsBag(serializeRecordsBag(bag));
  assert.deepEqual(recordsForSector(once, SECTOR).map((rec) => rec.recordId).sort(), survivors);
  const twice = deserializeRecordsBag(serializeRecordsBag(once));
  assert.deepEqual(recordsForSector(twice, SECTOR).map((rec) => rec.recordId).sort(), survivors,
    'survivor set unchanged after two round-trips');
  assert.equal(twice.byId[lossRecordId].outcome, 'destroyed');
  assert.equal(isPermanentWorldRecord(twice.byId[lossRecordId]), true);
});
