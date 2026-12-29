import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR,
  MAX_RECORDS_PER_SECTOR,
  RECORD_KIND,
  RETENTION_CLASS,
  bindEntityToRecord,
  captureEntityRecord,
  createEmptyRecordsBag,
  deserializeRecordsBag,
  gcExpiredRecentMemory,
  isPermanentWorldRecord,
  normalizeRecord,
  normalizeRecordsBag,
  recordsForSector,
  serializeRecordsBag,
  upsertRecord,
} from '../src/world/worldRecords.js';
import {
  MAX_RESOURCE_BODIES,
  RESOURCE_BODY_RETENTION_CLASS,
  captureResourceBodyRecord,
  compactResourceBodyRecords,
  createEmptyResourceBodyBag,
  deserializeResourceBodyBag,
  isReclaimableResourceBody,
  normalizeResourceBodyRecord,
  serializeResourceBodyBag,
  upsertResourceBody,
} from '../src/world/resourceBodyRecords.js';

function worldRecord(recordId, overrides = {}) {
  return {
    recordId,
    kind: RECORD_KIND.NPC,
    sectorId: 'sector_test',
    homeSectorId: 'sector_test',
    pos: { x: 0, z: 0 },
    alive: true,
    outcome: 'active',
    lastSeenTick: 0,
    lastObservedT: 0,
    ...overrides,
  };
}

function resourceRecord(recordId, overrides = {}) {
  return {
    recordId,
    sectorId: 'sector_test',
    fieldId: 'field_test',
    slotId: recordId,
    pos: { x: 0, z: 0 },
    oreHp: 100,
    oreHpMax: 100,
    yieldU: 20,
    yieldRemainingU: 20,
    yieldMaxU: 20,
    pctEjected: 0,
    _oreCarry: 0,
    outcome: 'active',
    lastObservedT: 0,
    ...overrides,
  };
}

test('world retention classes normalize legacy records and fail closed on permanent overflow', () => {
  const legacyRecent = normalizeRecord(worldRecord('legacy_recent'));
  const legacyTombstone = normalizeRecord(worldRecord('legacy_dead', {
    alive: false,
    outcome: 'destroyed',
  }));
  assert.equal(legacyRecent.retentionClass, RETENTION_CLASS.RECENT);
  assert.equal(legacyTombstone.retentionClass, RETENTION_CLASS.PERMANENT);
  assert.equal(isPermanentWorldRecord(legacyTombstone), true);
  const capturedMission = captureEntityRecord({
    type: 'ship',
    alive: true,
    pos: { x: 1, z: 2 },
    homeSectorId: 'sector_test',
    data: {
      worldRecordId: 'captured_mission',
      homeSectorId: 'sector_test',
      missionTag: 'mission-1',
    },
  }, { sectorId: 'sector_test', simTime: 3 });
  assert.equal(capturedMission.retentionClass, RETENTION_CLASS.PERMANENT,
    'capture derives permanent retention from mission identity');

  const bag = createEmptyRecordsBag();
  for (let i = 0; i < MAX_RECORDS_PER_SECTOR + 4; i++) {
    upsertRecord(bag, worldRecord(`tombstone_${i}`, {
      alive: false,
      outcome: 'destroyed',
      named: true, // player-authored outcome: protected, never ambient
      lastSeenTick: i,
    }));
  }
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR + 4);
  assert.ok(bag.byId.tombstone_0, 'oldest destroyed identity survives cap pressure');
  assert.equal(bag.retentionReport.sectors.sector_test.protectedOverflow, 4);

  const named = normalizeRecord(worldRecord('named_actor', { named: true }));
  const job = normalizeRecord(worldRecord('job_actor', { jobId: 'job-1' }));
  assert.equal(named.retentionClass, RETENTION_CLASS.PERMANENT);
  assert.equal(job.retentionClass, RETENTION_CLASS.PERMANENT);
});

test('ambient kill tombstones bound per sector while authored and recipe deaths stay permanent', () => {
  const build = () => {
    const bag = createEmptyRecordsBag();
    // 30 ambient kills: a plain dead NPC whose only identity is the spawn machinery's
    // positional mint ('<hint>:<seq>:<qx>:<qz>') is memorial only, and the oldest leave.
    for (let i = 0; i < MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 6; i++) {
      upsertRecord(bag, worldRecord(`ambient_dead_${i}`, {
        alive: false,
        outcome: 'destroyed',
        identityKey: `kill:npc_wasp:${i}:104:-80`,
        lastSeenTick: i,
        lastObservedT: i,
      }));
    }
    // Authored and load-bearing tombstones are older than every ambient kill and must survive.
    // The authored-key case carries NO protective marker at all: its slot identity is the
    // anti-respawn latch the materialize gates consult, so eviction would resurrect the dead.
    upsertRecord(bag, worldRecord('authored_dead_named', {
      alive: false, outcome: 'destroyed', named: true, lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('authored_dead_mission', {
      alive: false, outcome: 'destroyed', missionId: 'mission-9', lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('authored_dead_wreck', {
      alive: false, outcome: 'destroyed', kind: RECORD_KIND.WRECK, lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('recipe_dead', {
      alive: false, outcome: 'destroyed', recordSource: 'sector_embodiment', lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('boss_dead', {
      alive: false, outcome: 'defeated', isBoss: true, lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('authored_dead_slot', {
      alive: false, outcome: 'destroyed',
      identityKey: 'ceres_cinder_service_hauler', lastSeenTick: -1,
    }));
    upsertRecord(bag, worldRecord('authored_dead_claim', {
      alive: false, outcome: 'destroyed',
      identityKey: 'claim-depot:asteroid_x:3', lastSeenTick: -1,
    }));
    return bag;
  };
  const first = build();
  const second = build();
  assert.equal(Object.keys(first.byId).length, MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 7);
  for (const id of ['authored_dead_named', 'authored_dead_mission', 'authored_dead_wreck',
    'recipe_dead', 'boss_dead', 'authored_dead_slot', 'authored_dead_claim']) {
    assert.ok(first.byId[id], `${id} must survive ambient-tombstone pressure`);
  }
  for (let i = 0; i < 6; i++) assert.equal(first.byId[`ambient_dead_${i}`], undefined,
    'oldest ambient tombstones retire first');
  for (let i = 6; i < MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 6; i++) {
    assert.ok(first.byId[`ambient_dead_${i}`], `ambient_dead_${i} is inside the remembered window`);
  }
  assert.ok(first.retentionReceipts.some((receipt) => receipt.event === 'world_records_tombstone_cap'
    && receipt.retiredRecordIds.includes('ambient_dead_0')), 'the eviction writes a bounded receipt');
  assert.equal(first.retentionReport.sectors.sector_test.retiredTombstones, 1,
    'the report describes the most recent cap transaction — one ambient tombstone per upsert');
  assert.deepEqual(Object.keys(first.byId).sort(), Object.keys(second.byId).sort(),
    'the bound is deterministic');
});

test('capture lands the semantic spawn key on the record even when a wr_* id is stamped', () => {
  // REV-F1: the ambient bound reads record.identityKey — production tombstones are minted on
  // entities that carry BOTH d.worldRecordId (wr_*) and the positional mint d.identityKey.
  // The wr_* id must stay the join key while the mint lands as the classifier, or the bound
  // can never engage on the population it exists to bound.
  const mint = 'kill:npc_wasp:3:104:-80';
  const captured = captureEntityRecord({
    type: 'ship',
    alive: false,
    pos: { x: 104, z: -80 },
    homeSectorId: 'sector_test',
    data: {
      worldRecordId: 'wr_npc_ambient_kill',
      identityKey: mint,
      durable: true,
      outcome: 'destroyed',
      durableReason: 'kill',
      enemyTypeId: 'npc_wasp',
    },
  }, { sectorId: 'sector_test', seed: 1, tick: 10, simTime: 10, identityKey: mint });
  assert.equal(captured.recordId, 'wr_npc_ambient_kill', 'the stamped id stays the join key');
  assert.equal(captured.identityKey, mint, 'the positional mint lands as the classifier');
  const bag = createEmptyRecordsBag();
  upsertRecord(bag, captured);
  const tombstone = { ...captured, alive: false, outcome: 'destroyed' };
  upsertRecord(bag, tombstone);
  assert.equal(bag.byId.wr_npc_ambient_kill.alive, false);

  // The unstamped fallback shape (kind:type:qx:qz:tag) stays positional too.
  const fallback = captureEntityRecord({
    type: 'ship',
    alive: true,
    pos: { x: 104, z: -80 },
    homeSectorId: 'sector_test',
    data: { durable: true, enemyTypeId: 'npc_wasp' },
  }, { sectorId: 'sector_test', seed: 1, tick: 10, simTime: 10 });
  assert.match(fallback.identityKey, /:-?\d+:-?\d+:[^:]*$/,
    'an unstamped durable body still derives a positional identity');

  // An entity stamped with only a wr_* id and no semantic key keeps wr_* as its identity —
  // protected, matching the conservative read for legacy shapes.
  const wrOnly = captureEntityRecord({
    type: 'ship',
    alive: true,
    pos: { x: 1, z: 2 },
    homeSectorId: 'sector_test',
    data: { worldRecordId: 'wr_legacy_only', durable: true, enemyTypeId: 'npc_wasp' },
  }, { sectorId: 'sector_test', seed: 1, tick: 10, simTime: 10 });
  assert.equal(wrOnly.identityKey, 'wr_legacy_only',
    'a bare stamped id falls through to itself rather than a fresh positional mint');
});

test('a legacy kill-stamped tombstone with no identity stays protected', () => {
  // REV-F2: durableReason 'kill' alone cannot tell a legacy ambient kill apart from an
  // authored anti-respawn latch that predates the identityKey field. Identity-less
  // tombstones are never ambient-evictable.
  const bag = createEmptyRecordsBag();
  for (let i = 0; i < MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 4; i++) {
    upsertRecord(bag, worldRecord(`ambient_${i}`, {
      alive: false, outcome: 'destroyed',
      identityKey: `kill:npc_wasp:${i}:104:-80`, lastSeenTick: i, lastObservedT: i,
    }));
  }
  upsertRecord(bag, worldRecord('legacy_authored_latch', {
    alive: false, outcome: 'destroyed', durableReason: 'kill', lastSeenTick: -1,
  }));
  assert.ok(bag.byId.legacy_authored_latch,
    'an identity-less kill-stamped tombstone survives ambient pressure');
});

test('a restored bag over both caps retires tombstones and recents in one honest report', () => {
  const build = () => {
    const raw = {};
    for (let i = 0; i < MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 6; i++) {
      raw[`amb_${i}`] = worldRecord(`amb_${i}`, {
        alive: false, outcome: 'destroyed',
        identityKey: `kill:npc_wasp:${i}:104:-80`, lastSeenTick: i, lastObservedT: i,
      });
    }
    for (let i = 0; i < 50; i++) {
      raw[`live_${i}`] = worldRecord(`live_${i}`, { lastSeenTick: 100 + i, lastObservedT: 100 + i });
    }
    return deserializeRecordsBag({ byId: raw });
  };
  const first = build();
  const second = build();
  const retiredTombstones = MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 6
    - MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR;
  const retiredRecent = (MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 50) - MAX_RECORDS_PER_SECTOR;
  const report = first.retentionReport.sectors.sector_test;
  assert.equal(Object.keys(first.byId).length, MAX_RECORDS_PER_SECTOR);
  assert.equal(report.retiredTombstones, retiredTombstones,
    'one transaction reports the tombstone lane it ran');
  assert.equal(report.retiredRecent, retiredRecent,
    'the same transaction reports the shared-cap lane without erasing the tombstone count');
  assert.ok(first.retentionReceipts.some((receipt) => receipt.event === 'world_records_tombstone_cap'
    && receipt.retiredRecordIds.includes('amb_0')), 'the tombstone receipt is bounded');
  assert.ok(first.retentionReceipts.some((receipt) => receipt.event === 'world_records_cap'),
    'the shared-cap receipt follows in the same normalize');
  for (let i = 0; i < retiredTombstones; i++) assert.equal(first.byId[`amb_${i}`], undefined);
  for (let i = retiredTombstones; i < MAX_AMBIENT_TOMBSTONE_RECORDS_PER_SECTOR + 6; i++) {
    assert.ok(first.byId[`amb_${i}`], `amb_${i} is inside the tombstone window`);
  }
  assert.deepEqual(Object.keys(first.byId).sort(), Object.keys(second.byId).sort(),
    'the combined transaction is deterministic');
});

test('recent memory cap retires deterministically while aggregate and permanent records remain', () => {
  const first = createEmptyRecordsBag();
  const second = createEmptyRecordsBag();
  for (let i = 0; i < MAX_RECORDS_PER_SECTOR + 4; i++) {
    const rec = worldRecord(`recent_${i}`, { lastSeenTick: i, lastObservedT: i });
    upsertRecord(first, rec);
    upsertRecord(second, rec);
  }
  const expected = Array.from({ length: MAX_RECORDS_PER_SECTOR }, (_, i) => `recent_${i + 4}`);
  assert.deepEqual(Object.keys(first.byId).sort(), expected.sort());
  assert.deepEqual(Object.keys(second.byId).sort(), expected);
  assert.equal(first.retentionReport.sectors.sector_test.retiredRecent, 1,
    'the report describes the most recent cap transaction');

  const aggregate = worldRecord('aggregate', {
    abstractTier: 'S4_AGGREGATE',
    lastObservedT: 0,
  });
  first.byId.aggregate = normalizeRecord(aggregate);
  assert.equal(first.byId.aggregate.retentionClass, RETENTION_CLASS.AGGREGATE);
  assert.equal(gcExpiredRecentMemory(first, 1000, 180), MAX_RECORDS_PER_SECTOR,
    'only recent records are eligible for expiry');
  assert.ok(first.byId.aggregate, 'aggregate history is not treated as recent memory');
});

test('resource capture distinguishes untouched rocks from actual mining modification', () => {
  const untouched = captureResourceBodyRecord({
    type: 'asteroid',
    alive: true,
    pos: { x: 10, z: 4 },
    data: {
      sectorId: 'sector_test',
      fieldId: 'field_test',
      activityObjectSlotId: 'slot_clean',
      oreHP: 100,
      oreHPMax: 100,
      yieldU: 20,
      pctEjected: 0,
      _oreCarry: 0,
    },
  }, { simTime: 4 });
  const mined = captureResourceBodyRecord({
    type: 'asteroid',
    alive: true,
    pos: { x: 11, z: 4 },
    data: {
      sectorId: 'sector_test',
      fieldId: 'field_test',
      activityObjectSlotId: 'slot_mined',
      oreHP: 40,
      oreHPMax: 100,
      yieldU: 20,
      pctEjected: 0.4,
      _oreCarry: 0.25,
    },
  }, { simTime: 4 });
  assert.equal(untouched.playerModified, false);
  assert.equal(untouched.retentionClass, RESOURCE_BODY_RETENTION_CLASS.RECLAIMABLE);
  assert.equal(mined.playerModified, true);
  assert.equal(mined.retentionClass, RESOURCE_BODY_RETENTION_CLASS.PROTECTED);
  assert.equal(mined.oreHp, 40);
  assert.equal(mined.pctEjected, 0.4);
  assert.equal(mined._oreCarry, 0.25);
});

test('authoritative resource compaction emits a receipt and folds into field memory', () => {
  const bag = createEmptyResourceBodyBag();
  const clean = normalizeResourceBodyRecord(resourceRecord('clean'));
  upsertResourceBody(bag, clean);
  const fieldDepletion = {
    fields: {
      field_test: {
        fieldId: 'field_test',
        sectorId: 'sector_test',
        extractedU: 8,
        destroyedCount: 1,
        depletion: 0.02,
        richnessMult: 0.989,
        lastChangedT: 1,
      },
    },
    receipts: [],
  };
  const denied = compactResourceBodyRecords(bag, { fieldDepletion });
  assert.equal(denied.retired, 0, 'compaction requires explicit authority');
  assert.ok(bag.byId.clean);

  const result = compactResourceBodyRecords(bag, {
    authoritativeRetirement: true,
    fieldDepletion,
    simTime: 12,
    tick: 48,
  });
  assert.equal(result.retired, 1);
  assert.equal(bag.byId.clean, undefined);
  assert.equal(bag.retirementReceipts.length, 1);
  assert.equal(bag.retirementReceipts[0].event, 'resource_body_retired');
  assert.equal(bag.retirementReceipts[0].fieldId, 'field_test');
  assert.equal(fieldDepletion.fields.field_test.extractedU, 8,
    'recovery compaction does not fabricate extraction');
  assert.equal(fieldDepletion.receipts[0].event, 'resource_body_retired');
  assert.equal(serializeResourceBodyBag(bag).retirementReceipts.length, 1);
});

test('modified, mission, tracked, tethered, displaced, depleted, and destroyed bodies never compact', () => {
  const bag = createEmptyResourceBodyBag();
  const protectedRecords = [
    resourceRecord('modified', { oreHp: 90, playerModified: true }),
    resourceRecord('mission', { missionOwned: true }),
    resourceRecord('tracked', { tracked: true }),
    resourceRecord('tethered', { tethered: true }),
    resourceRecord('displaced', { displaced: true }),
    resourceRecord('depleted', { outcome: 'depleted', oreHp: 0, oreHpMax: 100 }),
    resourceRecord('destroyed', { outcome: 'destroyed', oreHp: 0, oreHpMax: 100 }),
  ];
  for (const record of protectedRecords) upsertResourceBody(bag, record);
  const result = compactResourceBodyRecords(bag, {
    authoritativeRetirement: true,
    fieldDepletion: { fields: {}, receipts: [] },
  });
  assert.equal(result.retired, 0);
  for (const record of protectedRecords) assert.ok(bag.byId[record.recordId]);
  assert.equal(bag.retentionReport.protectedOverflow, 0);
  assert.equal(isReclaimableResourceBody(bag.byId.modified), false);
  assert.equal(isReclaimableResourceBody(bag.byId.mission), false);
});

test('resource cap reports protected overflow and only retires reclaimable records', () => {
  const bag = createEmptyResourceBodyBag();
  for (let i = 0; i < MAX_RESOURCE_BODIES + 3; i++) {
    upsertResourceBody(bag, resourceRecord(`protected_${i}`, {
      playerModified: true,
      oreHp: 80,
      lastObservedT: i,
    }));
  }
  assert.equal(Object.keys(bag.byId).length, MAX_RESOURCE_BODIES + 3);
  assert.equal(bag.retentionReport.protectedOverflow, 3);
  assert.ok(bag.byId.protected_0);
});

test('restore normalization enforces world/resource caps and emits honest receipts', () => {
  const worldRecent = {};
  for (let i = 0; i < 60; i++) worldRecent[`restored_recent_${i}`] = worldRecord(`restored_recent_${i}`, {
    lastSeenTick: i,
    lastObservedT: i,
  });
  const normalizedRecent = deserializeRecordsBag({ byId: worldRecent });
  assert.equal(Object.keys(normalizedRecent.byId).length, MAX_RECORDS_PER_SECTOR);
  assert.ok(normalizedRecent.retentionReceipts.some((receipt) => receipt.event === 'world_records_cap'));

  const worldPermanent = {};
  for (let i = 0; i < 60; i++) worldPermanent[`restored_dead_${i}`] = worldRecord(`restored_dead_${i}`, {
    alive: false,
    outcome: 'destroyed',
    named: true, // player-authored outcome: protected, never ambient
  });
  const normalizedPermanent = deserializeRecordsBag({ byId: worldPermanent });
  assert.equal(Object.keys(normalizedPermanent.byId).length, 60,
    'restored protected tombstones fail closed instead of being silently evicted');
  assert.equal(normalizedPermanent.retentionReport.sectors.sector_test.protectedOverflow, 12);
  assert.ok(normalizedPermanent.retentionReceipts.some((receipt) => receipt.protectedOverflow === 12));

  const resourceClean = {};
  for (let i = 0; i < 300; i++) resourceClean[`restored_clean_${i}`] = resourceRecord(`restored_clean_${i}`, {
    lastObservedT: i,
  });
  const normalizedClean = deserializeResourceBodyBag({ byId: resourceClean });
  assert.equal(Object.keys(normalizedClean.byId).length, MAX_RESOURCE_BODIES);
  assert.ok(normalizedClean.retirementReceipts.length > 0);
  assert.ok(normalizedClean.retentionReceipts.some((receipt) => receipt.event === 'resource_body_cap'));

  const resourceProtected = {};
  for (let i = 0; i < 300; i++) resourceProtected[`restored_protected_${i}`] = resourceRecord(
    `restored_protected_${i}`, { playerModified: true, oreHp: 80 },
  );
  const normalizedProtected = deserializeResourceBodyBag({ byId: resourceProtected });
  assert.equal(Object.keys(normalizedProtected.byId).length, 300,
    'restored modified bodies survive protected overflow');
  assert.equal(normalizedProtected.retentionReport.protectedOverflow, 44);
  assert.ok(normalizedProtected.retentionReceipts.some((receipt) => receipt.protectedOverflow === 44));
});

test('clean resource upserts converge to the cap without caller authority', () => {
  const bag = createEmptyResourceBodyBag();
  for (let i = 0; i < MAX_RESOURCE_BODIES + 1; i++) {
    upsertResourceBody(bag, resourceRecord(`clean_upsert_${i}`, { lastObservedT: i }));
  }
  assert.equal(Object.keys(bag.byId).length, MAX_RESOURCE_BODIES);
  assert.equal(bag.byId.clean_upsert_0, undefined, 'oldest clean record is reclaimed deterministically');
  assert.ok(bag.retirementReceipts.some((receipt) => receipt.recordId === 'clean_upsert_0'));
  assert.equal(bag.retentionReport.protectedOverflow, 0);
});

test('retention protection is monotonic across downgrade attempts', () => {
  const records = createEmptyRecordsBag();
  upsertRecord(records, worldRecord('latched_world', {
    named: true,
    name: 'The Named One',
    retentionClass: RETENTION_CLASS.PERMANENT,
  }));
  upsertRecord(records, worldRecord('latched_world', {
    named: false,
    name: null,
    retentionClass: RETENTION_CLASS.RECENT,
  }));
  assert.equal(records.byId.latched_world.retentionClass, RETENTION_CLASS.PERMANENT);
  assert.equal(records.byId.latched_world.named, true);
  assert.equal(isPermanentWorldRecord(records.byId.latched_world), true);

  const resources = createEmptyResourceBodyBag();
  upsertResourceBody(resources, resourceRecord('latched_tether', { tethered: true }));
  upsertResourceBody(resources, resourceRecord('latched_tether', { tethered: false }));
  upsertResourceBody(resources, resourceRecord('latched_displaced', { displaced: true }));
  upsertResourceBody(resources, resourceRecord('latched_displaced', { displaced: false }));
  upsertResourceBody(resources, resourceRecord('latched_depleted', {
    outcome: 'depleted', oreHp: 0,
  }));
  upsertResourceBody(resources, resourceRecord('latched_depleted', {
    outcome: 'active', oreHp: 100,
  }));
  upsertResourceBody(resources, resourceRecord('latched_destroyed', {
    outcome: 'destroyed', oreHp: 0,
  }));
  upsertResourceBody(resources, resourceRecord('latched_destroyed', {
    outcome: 'active', oreHp: 100,
  }));
  assert.equal(resources.byId.latched_tether.tethered, true);
  assert.equal(resources.byId.latched_displaced.displaced, true);
  assert.equal(resources.byId.latched_depleted.outcome, 'depleted');
  assert.equal(resources.byId.latched_destroyed.outcome, 'destroyed');
  for (const id of ['latched_tether', 'latched_displaced', 'latched_depleted', 'latched_destroyed']) {
    assert.equal(isReclaimableResourceBody(resources.byId[id]), false);
  }
});


test('bindEntityToRecord restores the semantic spawn identity on rematerialized hosts', () => {
  // A record rebound onto a fresh entity must carry identityKey forward — otherwise a
  // later kill falls back to the stable wr_* id and mints an over-protected tombstone.
  const entity = { id: 7, type: 'ship', data: {} };
  bindEntityToRecord(entity, {
    recordId: 'wr_rebound',
    identityKey: 'kill:npc_wasp:3:104:-80',
    homeSectorId: 'sector_test',
    kind: RECORD_KIND.NPC,
  });
  assert.equal(entity.data.worldRecordId, 'wr_rebound');
  assert.equal(entity.data.identityKey, 'kill:npc_wasp:3:104:-80');
  // Records without a semantic identity leave the field unset rather than fabricate one.
  const legacy = { id: 8, type: 'ship', data: {} };
  bindEntityToRecord(legacy, { recordId: 'wr_legacy', kind: RECORD_KIND.NPC });
  assert.equal(legacy.data.identityKey, undefined);
});

// --- W3: full record budget at capacity boundaries -------------------------
// Survivor rule under test (src/world/worldRecords.js): enforceSectorBound
// (line 1215) evicts only isReclaimableRecentWorldRecord rows (line 1261),
// oldest first by recordAgeRank (line 1188): lastSeenTick ascending, then
// lastObservedT ascending, then recordId ascending. Permanent rows (mission
// target, named actor, player-caused terminal loss) never enter the
// reclaimable set, so pressure can only retire recent rows or overflow.

function w3SpecialRows() {
  return [
    worldRecord('w3_mission_target', {
      kind: RECORD_KIND.MISSION_TARGET, missionId: 'mission-w3', lastSeenTick: 0, lastObservedT: 0,
    }),
    worldRecord('w3_named_actor', {
      named: true, name: 'W3 Named Actor', lastSeenTick: 0, lastObservedT: 0,
    }),
    worldRecord('w3_player_loss', {
      alive: false, outcome: 'destroyed',
      deactivation: { reason: 'player' }, identityKey: 'w3:player-loss',
      lastSeenTick: 0, lastObservedT: 0,
    }),
    worldRecord('w3_old_reclaimable', { lastSeenTick: 10, lastObservedT: 10 }),
    worldRecord('w3_recent_traffic', {
      kind: RECORD_KIND.CONVOY, trafficRole: 'hauler', lastSeenTick: 1000, lastObservedT: 1000,
    }),
  ];
}

function w3Filler(i) {
  return worldRecord(`w3_filler_${String(i).padStart(2, '0')}`, {
    lastSeenTick: 2000 + i, lastObservedT: 2000 + i,
  });
}

function w3SortedIds(bag) {
  return recordsForSector(bag, 'sector_test').map((rec) => rec.recordId).sort();
}

test('W3 capacity boundaries: cap-1 and exact cap keep every row, cap+1 evicts only the oldest reclaimable', () => {
  const bag = createEmptyRecordsBag();
  const specials = w3SpecialRows();
  for (const rec of specials) upsertRecord(bag, rec);
  for (let i = 0; i < MAX_RECORDS_PER_SECTOR - 1 - specials.length; i++) upsertRecord(bag, w3Filler(i));

  // Capacity - 1: every row present, retention classes latched as documented.
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR - 1);
  for (const rec of specials) assert.ok(bag.byId[rec.recordId], `${rec.recordId} present at cap-1`);
  assert.equal(isPermanentWorldRecord(bag.byId.w3_mission_target), true);
  assert.equal(isPermanentWorldRecord(bag.byId.w3_named_actor), true);
  assert.equal(isPermanentWorldRecord(bag.byId.w3_player_loss), true);
  assert.equal(bag.byId.w3_old_reclaimable.retentionClass, RETENTION_CLASS.RECENT);
  assert.equal(bag.byId.w3_recent_traffic.retentionClass, RETENTION_CLASS.RECENT);

  // Exact capacity: still no eviction and no cap transaction reported.
  upsertRecord(bag, w3Filler(MAX_RECORDS_PER_SECTOR - 1 - specials.length));
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR);
  for (const rec of specials) assert.ok(bag.byId[rec.recordId], `${rec.recordId} present at exact cap`);
  assert.equal(bag.retentionReport?.sectors?.sector_test, undefined);

  // Capacity + 1: exactly the oldest reclaimable row (w3_old_reclaimable,
  // lastSeenTick 10) retires; protected rows and fresh traffic survive.
  const overflowFiller = MAX_RECORDS_PER_SECTOR - 1 - specials.length + 1;
  upsertRecord(bag, w3Filler(overflowFiller));
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR);
  assert.equal(bag.byId.w3_old_reclaimable, undefined, 'oldest reclaimable row is the one evicted');
  assert.ok(bag.byId.w3_recent_traffic, 'fresh anonymous traffic survives');
  assert.ok(bag.byId.w3_mission_target, 'mission target is permanent');
  assert.ok(bag.byId.w3_named_actor, 'named actor is permanent');
  assert.ok(bag.byId.w3_player_loss, 'player-caused terminal loss is permanent');
  assert.ok(bag.byId[`w3_filler_${String(overflowFiller).padStart(2, '0')}`], 'the cap+1 insert itself persists');
  const report = bag.retentionReport.sectors.sector_test;
  assert.equal(report.retiredRecent, 1);
  assert.equal(report.protectedOverflow, 0);
  assert.ok(bag.retentionReceipts.some((r) => r.event === 'world_records_cap'
    && r.retiredRecordIds.includes('w3_old_reclaimable')));
});

test('W3 reverse insertion yields the same survivors; tied ages evict by stable recordId', () => {
  const buildRows = () => ([
    ...w3SpecialRows().slice(0, 3),
    worldRecord('w3_tie_a', { lastSeenTick: 5, lastObservedT: 5 }),
    worldRecord('w3_tie_b', { lastSeenTick: 5, lastObservedT: 5 }),
    worldRecord('w3_recent_traffic', {
      kind: RECORD_KIND.CONVOY, trafficRole: 'hauler', lastSeenTick: 1000, lastObservedT: 1000,
    }),
    ...Array.from({ length: MAX_RECORDS_PER_SECTOR + 1 - 6 }, (_, i) => w3Filler(i)),
  ]);
  const forward = createEmptyRecordsBag();
  for (const rec of buildRows()) upsertRecord(forward, rec);
  const reversed = createEmptyRecordsBag();
  for (const rec of buildRows().reverse()) upsertRecord(reversed, rec);

  // recordAgeRank: w3_tie_a and w3_tie_b share the oldest reclaimable age
  // (tick 5, observed 5); the smaller stable recordId retires first either way.
  assert.deepEqual(w3SortedIds(forward), w3SortedIds(reversed),
    'insertion order does not change the survivor set at identical timestamps');
  assert.equal(forward.byId.w3_tie_a, undefined);
  assert.equal(reversed.byId.w3_tie_a, undefined);
  assert.ok(forward.byId.w3_tie_b, 'the tied survivor stays');
  assert.ok(forward.byId.w3_mission_target && forward.byId.w3_named_actor && forward.byId.w3_player_loss);
  assert.ok(forward.byId.w3_recent_traffic);
  assert.equal(Object.keys(forward.byId).length, MAX_RECORDS_PER_SECTOR);

  // Round-trip twice via the save serialize path and via normalizeRecordsBag:
  // the survivor set is unchanged each time and evictions stay evicted.
  const survivors = w3SortedIds(forward);
  const onceSerialized = deserializeRecordsBag(serializeRecordsBag(forward));
  assert.deepEqual(w3SortedIds(onceSerialized), survivors);
  const twiceSerialized = deserializeRecordsBag(serializeRecordsBag(onceSerialized));
  assert.deepEqual(w3SortedIds(twiceSerialized), survivors);
  const twiceNormalized = normalizeRecordsBag(normalizeRecordsBag(forward));
  assert.deepEqual(w3SortedIds(twiceNormalized), survivors);
  assert.equal(twiceSerialized.byId.w3_tie_a, undefined, 'an evicted row is not resurrected by round-trips');
  assert.equal(isPermanentWorldRecord(twiceSerialized.byId.w3_player_loss), true);
});

function w3GuardRow(i) {
  const id = `w3_guard_${String(i).padStart(2, '0')}`;
  if (i % 3 === 0) {
    return worldRecord(id, {
      kind: RECORD_KIND.MISSION_TARGET, missionId: `mission-w3-${i}`, lastSeenTick: i, lastObservedT: i,
    });
  }
  if (i % 3 === 1) {
    return worldRecord(id, { named: true, name: `Guard ${i}`, lastSeenTick: i, lastObservedT: i });
  }
  return worldRecord(id, {
    alive: false, outcome: 'destroyed', deactivation: { reason: 'player' },
    identityKey: `w3:guard-loss-${i}`, lastSeenTick: i, lastObservedT: i,
  });
}

function w3GuardBag(count = MAX_RECORDS_PER_SECTOR) {
  const bag = createEmptyRecordsBag();
  for (let i = 0; i < count; i++) upsertRecord(bag, w3GuardRow(i));
  return bag;
}

test('W3 all-protected sector refuses a reclaimable insert with no phantom or partial replacement', () => {
  const bag = w3GuardBag();
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR);
  for (const rec of Object.values(bag.byId)) assert.equal(isPermanentWorldRecord(rec), true);
  const idsBefore = w3SortedIds(bag);
  const guardBefore = JSON.parse(JSON.stringify(bag.byId.w3_guard_00));

  // The only reclaimable row is the newcomer itself: enforceSectorBound
  // retires it, leaving the protected set byte-identical.
  upsertRecord(bag, worldRecord('w3_refused_reclaimable', { lastSeenTick: 3000, lastObservedT: 3000 }));
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR, 'row count unchanged by the refusal');
  assert.deepEqual(w3SortedIds(bag), idsBefore, 'no phantom row and no eviction of a protected row');
  assert.equal(bag.byId.w3_refused_reclaimable, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(bag.byId.w3_guard_00)), guardBefore,
    'no partial replacement of an existing row');
  const report = bag.retentionReport.sectors.sector_test;
  assert.equal(report.retiredRecent, 1);
  assert.equal(report.protectedOverflow, 0);

  // Freeing one slot lets the same insert persist.
  delete bag.byId.w3_guard_00;
  upsertRecord(bag, worldRecord('w3_refused_reclaimable', { lastSeenTick: 3001, lastObservedT: 3001 }));
  assert.ok(bag.byId.w3_refused_reclaimable, 'insert succeeds once a slot is free');
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR);
});

test('W3 permanent insert into an all-protected sector overflows fail-closed instead of evicting', () => {
  const bag = w3GuardBag();
  upsertRecord(bag, worldRecord('w3_guard_overflow', {
    named: true, name: 'Overflow Guard', lastSeenTick: 9999, lastObservedT: 9999,
  }));
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR + 1,
    'protected rows are never evicted to make room; the excess is reported');
  assert.ok(bag.byId.w3_guard_overflow);
  assert.ok(bag.byId.w3_guard_00, 'the oldest protected row survives');
  const report = bag.retentionReport.sectors.sector_test;
  assert.equal(report.protectedOverflow, 1);
  assert.equal(report.retiredRecent, 0);
});

test('W3 a self-evicted newcomer returns null — no phantom record to bind (W2/W3)', () => {
  const bag = w3GuardBag();
  const returned = upsertRecord(bag, worldRecord('w3_phantom', { lastSeenTick: 3000, lastObservedT: 3000 }));
  assert.equal(returned, null, 'a refused insert hands back no record');
  assert.equal(bag.byId.w3_phantom, undefined, 'and leaves no row behind');
  assert.equal(Object.keys(bag.byId).length, MAX_RECORDS_PER_SECTOR);
});
