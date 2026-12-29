import assert from 'node:assert/strict';
import test from 'node:test';

import {
  RECORD_KIND,
  WORLD_RECORDS_SCHEMA_VERSION,
  captureEntityRecord,
  createEmptyRecordsBag,
  markRecordDestroyed,
  normalizeRecord,
  normalizeRecordsBag,
  recordShouldRematerialize,
  serializeRecordsBag,
  upsertRecord,
} from '../src/world/worldRecords.js';
import {
  MAX_RESOURCE_BODIES,
  applyResourceBodyToEntity,
  captureResourceBodyRecord,
  createEmptyResourceBodyBag,
  findResourceBodyForEntity,
  normalizeResourceBodyBag,
  shouldGarbageCollectResourceBody,
  upsertResourceBody,
} from '../src/world/resourceBodyRecords.js';
import {
  INTENT_KIND,
  advanceResourceBody,
  advanceWorldRecord,
  advanceWorldRecordInto,
  ballisticDrift,
  itineraryProgress,
  resolveScheduledWorldEvent,
} from '../src/world/worldCatchup.js';
import { SIM_TIER } from '../src/world/activityClassification.js';
import { ninthMouthBodySpec } from '../src/world/ceresNinthMouthBodies.js';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';

test('unknown extra survives two normalizes and serialize round-trip', () => {
  const first = normalizeRecord({
    recordId: 'wr_npc_extra',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 1, z: 1 },
    customLedgerNote: 'keep-me',
  });
  const second = normalizeRecord(first);
  assert.equal(second.extra.customLedgerNote, 'keep-me');
  const bag = createEmptyRecordsBag();
  upsertRecord(bag, second);
  const disk = serializeRecordsBag(bag);
  const loaded = normalizeRecordsBag(disk);
  assert.equal(loaded.byId.wr_npc_extra.extra.customLedgerNote, 'keep-me');
});

test('recapture keeps prior extra', () => {
  const entity = {
    type: 'ship',
    pos: { x: 2, z: 2 },
    homeSectorId: 'sec_helios',
    data: { defId: 'ship_wasp', homeSectorId: 'sec_helios', worldRecordId: 'wr_keep' },
    flags: { durable: true },
    alive: true,
  };
  const rec = captureEntityRecord(entity, {
    sectorId: 'sec_helios',
    seed: 1,
    recordId: 'wr_keep',
    simTime: 12,
    extra: { customLedgerNote: 'from-prior' },
  });
  assert.equal(rec.extra.customLedgerNote, 'from-prior');
});

test('destroyed records do not ballistic-drift', () => {
  const rec = normalizeRecord({
    recordId: 'wr_dead',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 0, z: 0 },
    vel: { x: 9, z: 0 },
    alive: false,
    outcome: 'destroyed',
  });
  const later = advanceWorldRecord(rec, 0, 10);
  assert.equal(later.pos.x, 0);
});

test('unresolved combat does not rewind lastExactT', () => {
  const rec = normalizeRecord({
    recordId: 'wr_fight',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 0, z: 0 },
    vel: { x: 4, z: 0 },
    lastExactT: 88,
  });
  const later = advanceWorldRecord(rec, 0, 10, { unresolvedPlayerCombat: true });
  assert.equal(later.lastExactT, 88);
  assert.equal(later.pos.x, 0);
});

test('v1 world records migrate abstract fields without dropping identity', () => {
  const legacy = normalizeRecord({
    recordId: 'wr_npc_aa',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 10, z: -4 },
    customLedgerNote: 'keep-me',
  });
  assert.ok(legacy);
  assert.equal(legacy.abstractTier, SIM_TIER.S0_EXACT);
  assert.equal(legacy.lastExactT, 0);
  assert.equal(legacy.extra.customLedgerNote, 'keep-me');
  assert.equal(WORLD_RECORDS_SCHEMA_VERSION, 3);
  const bag = normalizeRecordsBag({
    schemaId: 'spaceface.worldRecords.v1',
    schemaVersion: 1,
    byId: { wr_npc_aa: legacy },
  });
  assert.equal(bag.schemaVersion, WORLD_RECORDS_SCHEMA_VERSION);
  assert.equal(bag.byId.wr_npc_aa.recordId, 'wr_npc_aa');
});

test('destroyed durable ids never rematerialize', () => {
  const bag = createEmptyRecordsBag();
  upsertRecord(bag, {
    recordId: 'wr_pirate_1',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 1, z: 1 },
  });
  markRecordDestroyed(bag, 'wr_pirate_1', { outcome: 'destroyed' });
  const rec = bag.byId.wr_pirate_1;
  assert.equal(rec.alive, false);
  assert.equal(recordShouldRematerialize(rec, 'FULL'), false);
});

test('captureEntityRecord stamps lastExactT from simTime', () => {
  const rec = captureEntityRecord({
    type: 'ship',
    pos: { x: 8, z: 2 },
    vel: { x: 1, z: 0 },
    rot: 0.2,
    homeSectorId: 'sec_helios',
    data: { defId: 'ship_kestrel', homeSectorId: 'sec_helios', trafficRole: 'hauler' },
    flags: { durable: true },
    alive: true,
  }, { seed: 7, simTime: 44.5, sectorId: 'sec_helios' });
  assert.ok(rec);
  assert.equal(rec.kind, RECORD_KIND.CONVOY);
  assert.equal(rec.lastExactT, 44.5);
  assert.equal(rec.lastObservedT, 44.5);
});

test('advanceWorldRecord ballistic drift is closed-form in simTime', () => {
  const rec = normalizeRecord({
    recordId: 'wr_a',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 0, z: 0 },
    vel: { x: 10, z: 0 },
    rot: 0,
    angVel: 0,
  });
  const later = advanceWorldRecord(rec, 0, 2.5);
  assert.equal(later.pos.x, 25);
  assert.equal(later.pos.z, 0);
  assert.equal(later.lastExactT, 2.5);
});

test('itinerary travel does not 60 Hz integrate', () => {
  const rec = normalizeRecord({
    recordId: 'wr_b',
    kind: RECORD_KIND.CONVOY,
    sectorId: 'sec_helios',
    pos: { x: 0, z: 0 },
    intent: {
      kind: INTENT_KIND.TRAVEL,
      startT: 10,
      endT: 20,
      parameters: { from: { x: 0, z: 0 }, to: { x: 100, z: 0 } },
    },
  });
  assert.equal(itineraryProgress(rec.intent, 15), 0.5);
  const later = advanceWorldRecord(rec, 10, 15);
  assert.equal(later.pos.x, 50);
});

test('unresolved player combat is never abstracted', () => {
  const rec = normalizeRecord({
    recordId: 'wr_c',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 0, z: 0 },
    vel: { x: 4, z: 0 },
  });
  const later = advanceWorldRecord(rec, 0, 10, { unresolvedPlayerCombat: true });
  assert.equal(later.pos.x, 0);
  assert.equal(later.abstractTier, SIM_TIER.S0_EXACT);
});

test('resource body ledger keys field+slot and keeps ore', () => {
  const rec = captureResourceBodyRecord({
    type: 'asteroid',
    pos: { x: 12, z: -3 },
    vel: { x: 0, z: 0 },
    oreHp: 40,
    oreHpMax: 100,
    data: {
      fieldId: 'field_helios_a',
      activityObjectSlotId: 'slot_9',
      homeSectorId: 'sec_helios',
      seams: { a: 1 },
    },
    alive: true,
  }, { seed: 3, simTime: 9, sectorId: 'sec_helios', fieldId: 'field_helios_a', slotId: 'slot_9' });
  assert.ok(rec);
  assert.equal(rec.oreHp, 40);
  assert.equal(rec.fieldId, 'field_helios_a');
  assert.equal(rec.playerModified, true);
  const bag = createEmptyResourceBodyBag();
  upsertResourceBody(bag, rec);
  const round = normalizeResourceBodyBag(bag);
  assert.equal(round.byId[rec.recordId].oreHp, 40);
});

test('resource body catch-up recovers ore by policy and does not GC tethered rocks', () => {
  const rec = captureResourceBodyRecord({
    type: 'asteroid',
    pos: { x: 0, z: 0 },
    vel: { x: 2, z: 0 },
    oreHp: 10,
    oreHpMax: 20,
    data: { fieldId: 'f', activityObjectSlotId: 's', homeSectorId: 'sec' },
    flags: { tethered: true },
    alive: true,
  }, { seed: 1, simTime: 0, sectorId: 'sec', fieldId: 'f', slotId: 's', recoveryPolicy: { oreRate: 1 } });
  const later = advanceResourceBody(rec, 0, 5);
  assert.equal(later.pos.x, 10);
  assert.equal(later.oreHp, 15);
  assert.equal(shouldGarbageCollectResourceBody(later, { fieldMayRegenerate: true }), false);
});

test('field lookup keeps lexical ID order and reindexes a relocated deposit', () => {
  const bag = createEmptyResourceBodyBag();
  const data = { sectorId: 's', fieldId: 'ring', slotId: '7' };
  const write = (recordId, slotId = '7') => upsertResourceBody(bag, {
    ...data, recordId, slotId, identityKey: 'slot-' + slotId, pos: { x: 5, z: 1 },
  });
  write('2');
  write('10');
  assert.equal(findResourceBodyForEntity(bag, { data }).recordId, '10');
  write('10', '8');
  assert.equal(findResourceBodyForEntity(bag, { data }).recordId, '2');
  assert.equal(findResourceBodyForEntity(bag, { data: { ...data, slotId: '8' } }).recordId, '10');
});

test('resource body bag honors max occupancy without dropping tethered rocks first', () => {
  const bag = createEmptyResourceBodyBag();
  for (let i = 0; i < MAX_RESOURCE_BODIES + 4; i++) {
    upsertResourceBody(bag, {
      recordId: `rb_${i}`,
      sectorId: 'sec',
      fieldId: 'f',
      slotId: `s${i}`,
      pos: { x: i, z: 0 },
      lastObservedT: i,
      // Untouched/recovered observations are reclaimable; tethered identity remains protected.
      playerModified: false,
      tethered: i === 0,
    }, { authoritativeRetirement: true });
  }
  assert.equal(Object.keys(bag.byId).length, MAX_RESOURCE_BODIES);
  assert.ok(bag.byId.rb_0, 'tethered first rock is retained');
});

test('resource body extra does not nest on re-normalize', () => {
  const rec = {
    recordId: 'rb_extra',
    sectorId: 'sec',
    fieldId: 'f',
    slotId: 's',
    pos: { x: 1, z: 1 },
    oddNote: 7,
  };
  const twice = normalizeResourceBodyBag({ byId: { rb_extra: rec } });
  const again = normalizeResourceBodyBag(twice);
  assert.equal(again.byId.rb_extra.extra.oddNote, 7);
  assert.equal(again.byId.rb_extra.extra.extra, undefined);
});

test('scheduled world events resolve on simTime not wall clock', () => {
  const pending = resolveScheduledWorldEvent({ id: 'e1', kind: 'dock', atT: 30 }, { simTime: 10 });
  assert.equal(pending.resolved, false);
  const due = resolveScheduledWorldEvent({ id: 'e1', kind: 'dock', atT: 30, resultSeed: 9 }, { simTime: 30 });
  assert.equal(due.resolved, true);
  assert.equal(due.resultSeed, 9);
});

test('serialize drops liveEntityId and keeps abstract intent', () => {
  const bag = createEmptyRecordsBag();
  upsertRecord(bag, {
    recordId: 'wr_x',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 1, z: 2 },
    liveEntityId: 99,
    intent: { kind: INTENT_KIND.LOITER, startT: 1, endT: 2 },
  });
  const disk = serializeRecordsBag(bag);
  assert.equal(disk.byId.wr_x.liveEntityId, undefined);
  assert.equal(disk.byId.wr_x.intent.kind, INTENT_KIND.LOITER);
});

test('destroyed resource bodies do not rematerialize as live husks', () => {
  const dead = {
    type: 'asteroid',
    alive: false,
    pos: { x: 4, z: 0 },
    data: {
      fieldId: 'field_a',
      asteroidSlotId: '3',
      sectorId: 'sec_helios',
      oreHP: 0,
      oreHPMax: 80,
    },
  };
  const bag = createEmptyResourceBodyBag();
  const rec = captureResourceBodyRecord(dead, {
    sectorId: 'sec_helios',
    fieldId: 'field_a',
    slotId: '3',
    simTime: 9,
  });
  assert.equal(rec.outcome, 'destroyed');
  upsertResourceBody(bag, rec);
  const later = advanceResourceBody(rec, 9, 40, { fieldId: 'field_a' });
  assert.equal(later.outcome, 'destroyed');
  assert.equal(later.oreHp, 0);
});

test('mined rock ledger restores ore after a fresh spawn of the same slot', () => {
  const mined = {
    type: 'asteroid',
    pos: { x: 40, z: 2 },
    vel: { x: 0, z: 0 },
    data: {
      fieldId: 'field_a',
      asteroidSlotId: '7',
      sectorId: 'sec_helios',
      oreHP: 11,
      oreHPMax: 80,
    },
  };
  const bag = createEmptyResourceBodyBag();
  const rec = captureResourceBodyRecord(mined, {
    sectorId: 'sec_helios',
    fieldId: 'field_a',
    slotId: '7',
    simTime: 4,
  });
  upsertResourceBody(bag, rec);
  const respawn = {
    type: 'asteroid',
    pos: { x: 40, z: 2 },
    hull: 80,
    hullMax: 80,
    data: { fieldId: 'field_a', asteroidSlotId: '7', sectorId: 'sec_helios', oreHP: 80, oreHPMax: 80 },
  };
  const found = findResourceBodyForEntity(bag, respawn);
  assert.ok(found);
  applyResourceBodyToEntity(respawn, found);
  assert.equal(respawn.data.oreHP, 11);
  assert.equal(respawn.hull, 11);
});

test('world rematerialize and mining call the catch-up and resource ledgers', async () => {
  const { readFile } = await import('node:fs/promises');
  const world = await readFile(new URL('../src/systems/world.js', import.meta.url), 'utf8');
  const mining = await readFile(new URL('../src/systems/mining.js', import.meta.url), 'utf8');
  assert.match(world, /advanceWorldRecord\(rec, fromT, simTime\)/);
  assert.match(world, /_restoreResourceBody/);
  assert.match(world, /rec\.outcome === 'destroyed'/);
  assert.match(mining, /persistTouchedResourceBody/);
  assert.match(mining, /ast\.alive = false;/);
});

test('ballistic drift is linear', () => {
  const d = ballisticDrift({ x: 1, z: 2 }, { x: 3, z: -1 }, 0.1, 0.2, 2);
  assert.equal(d.pos.x, 7);
  assert.equal(d.pos.z, 0);
});

// T1 — cheap, deterministic time away (worldCatchup copy vs in-place forms).
const t1Ballistic = () => normalizeRecord({
  recordId: 'wr_t1_bal',
  kind: RECORD_KIND.NPC,
  sectorId: 'sec_helios',
  pos: { x: 1, z: 2 },
  vel: { x: 3, z: -1 },
  rot: 0.1,
  angVel: 0.2,
  shield: 10,
  shieldMax: 20,
  hull: 50,
  hullMax: 100,
  regeneration: { shieldRate: 0.5, hullRate: 0 },
});
const t1ZeroVel = () => normalizeRecord({
  recordId: 'wr_t1_zero',
  kind: RECORD_KIND.NPC,
  sectorId: 'sec_helios',
  pos: { x: 5, z: -7 },
  vel: { x: 0, z: 0 },
  rot: 0.3,
  angVel: 0,
});
const t1Destroyed = () => normalizeRecord({
  recordId: 'wr_t1_dead',
  kind: RECORD_KIND.NPC,
  sectorId: 'sec_helios',
  pos: { x: 0, z: 0 },
  vel: { x: 9, z: 0 },
  rot: 0.5,
  angVel: 1,
  alive: false,
  outcome: 'destroyed',
  lastExactT: 7,
});
// A held itinerary is one worldCatchup.heldByItinerary honors: record.itinerary
// plus a custody predicate (worldCatchup.js:126-129). The fixed ninth-mouth
// receiver is the same fixture ceres-ninth-mouth-world-records uses.
const t1Held = () => {
  const e = ninthMouthBodySpec('receiver');
  e.id = 'live:receiver';
  e.alive = true;
  ensurePhysicsBodySpec(e);
  e.vel = { x: 20, z: 0 };
  e.pos.x += 3;
  e.rot = 0.7;
  return captureEntityRecord(e);
};
const t1Kinds = [
  ['ballistic', t1Ballistic],
  ['zero velocity', t1ZeroVel],
  ['destroyed', t1Destroyed],
  ['held itinerary', t1Held],
];
const T1_DTS = [0, 1, 60, 3600];

test('T1 copy and in-place catch-up agree at 0/1/60/3600s and copy leaves input untouched', () => {
  const ballisticPos = {
    0: { x: 1, z: 2 },
    1: { x: 4, z: 1 },
    60: { x: 181, z: -58 },
    3600: { x: 10801, z: -3598 },
  };
  for (const [name, make] of t1Kinds) {
    for (const dt of T1_DTS) {
      const src = make();
      const before = structuredClone(src);
      const copy = advanceWorldRecord(src, 0, dt);
      // structuredClone drops normalizeRecord's stamp symbol (worldRecords.js:86),
      // so compare clones on both sides.
      assert.deepEqual(structuredClone(src), before, `${name} dt=${dt}: copy form mutated its input`);
      const intoSrc = structuredClone(before);
      const into = advanceWorldRecordInto(intoSrc, 0, dt);
      assert.equal(into, intoSrc, `${name} dt=${dt}: in-place form must return its own record`);
      assert.deepEqual(structuredClone(into), structuredClone(copy), `${name} dt=${dt}: in-place result differs from copy result`);
      assert.ok(Math.abs(copy.rot) <= Math.PI, `${name} dt=${dt}: rot stays in signed half-turn`);
      if (name === 'ballistic') assert.deepEqual(copy.pos, ballisticPos[dt]);
      if (name === 'zero velocity') assert.deepEqual(copy.pos, { x: 5, z: -7 });
      // Destroyed records return before any clock moves (worldCatchup.js:145).
      if (name === 'destroyed') assert.deepEqual(structuredClone(copy), before, `destroyed dt=${dt} must be fully frozen`);
      if (name === 'held itinerary') {
        assert.deepEqual(copy.pos, before.pos);
        assert.deepEqual(copy.vel, before.vel);
        assert.equal(copy.rot, before.rot);
        // Held records freeze pose but stamp the clocks (worldCatchup.js:150-154).
        if (dt > 0) {
          assert.equal(copy.lastExactT, dt);
          assert.equal(copy.lastObservedT, dt);
        }
      }
    }
  }
});

test('T1 one 120s ballistic advance equals two adjacent 60s advances', () => {
  const one = advanceWorldRecord(t1Ballistic(), 0, 120);
  const step1 = advanceWorldRecord(t1Ballistic(), 0, 60);
  const two = advanceWorldRecord(step1, 60, 120);
  // Closed-form drift px + vx*t (worldCatchup.js:57, 167-174) is exact for this fixture.
  assert.deepEqual(one.pos, { x: 361, z: -118 });
  assert.deepEqual(two.pos, one.pos);
  assert.deepEqual(two.vel, one.vel);
  assert.equal(two.shield, one.shield);
  assert.equal(two.hull, one.hull);
  assert.equal(two.lastExactT, 120);
  assert.equal(two.lastObservedT, one.lastObservedT);
  assert.equal(two.abstractTier, one.abstractTier);
  // Rot is re-wrapped at every step (worldCatchup.js:212), so splitting only
  // reassociates float additions: -1.0327412287183435 vs -1.0327412287183453.
  // Same 1e-12 rot tolerance as world-catchup-bounded-angle.
  assert.ok(Math.abs(one.rot - two.rot) < 1e-12, `rot split drift ${one.rot} vs ${two.rot}`);
  const into1 = advanceWorldRecordInto(t1Ballistic(), 0, 60);
  const into2 = advanceWorldRecordInto(into1, 60, 120);
  assert.equal(into2, into1);
  assert.deepEqual(into2.pos, one.pos);
  assert.ok(Math.abs(into2.rot - one.rot) < 1e-12, `in-place rot split drift ${into2.rot} vs ${one.rot}`);
});

test('T1 backwards and zero time are a no-op in both forms, never a reverse drift', () => {
  // Rule in code: `!(dt > 0)` returns before any motion (worldCatchup.js:145).
  for (const [name, make] of t1Kinds) {
    for (const [fromT, toT] of [[100, 40], [60, 60], [0, -5]]) {
      const src = make();
      const before = structuredClone(src);
      const copy = advanceWorldRecord(src, fromT, toT);
      assert.deepEqual(structuredClone(src), before, `${name} ${fromT}->${toT}: copy form mutated its input`);
      assert.deepEqual(structuredClone(copy), before, `${name} ${fromT}->${toT}: backwards copy moved`);
      const intoSrc = structuredClone(before);
      const into = advanceWorldRecordInto(intoSrc, fromT, toT);
      assert.deepEqual(intoSrc, before, `${name} ${fromT}->${toT}: backwards in-place moved`);
      assert.deepEqual(structuredClone(into), structuredClone(copy), `${name} ${fromT}->${toT}: forms disagree backwards`);
    }
  }
  const bal = advanceWorldRecord(t1Ballistic(), 100, 40);
  assert.deepEqual(bal.pos, { x: 1, z: 2 });
  assert.equal(bal.lastExactT, 0);
});

test('T1 unresolved player combat freezes motion, vitals and outcome; no offscreen outcome invented', () => {
  const make = () => normalizeRecord({
    recordId: 'wr_t1_fight',
    kind: RECORD_KIND.NPC,
    sectorId: 'sec_helios',
    pos: { x: 1, z: 2 },
    vel: { x: 3, z: -1 },
    rot: 0.1,
    angVel: 0.2,
    shield: 10,
    shieldMax: 20,
    hull: 50,
    hullMax: 100,
    regeneration: { shieldRate: 0.5, hullRate: 0 },
    abstractTier: SIM_TIER.S2_ABSTRACT,
    lastExactT: 3,
    lastObservedT: 3,
  });
  for (const dt of T1_DTS) {
    const src = make();
    const before = structuredClone(src);
    const copy = advanceWorldRecord(src, 10, 10 + dt, { unresolvedPlayerCombat: true });
    assert.deepEqual(structuredClone(src), before, `dt=${dt}: copy form mutated its input`);
    assert.deepEqual(copy.pos, { x: 1, z: 2 }, `dt=${dt}: unresolved combat drifted`);
    assert.equal(copy.shield, 10, `dt=${dt}: unresolved combat regenerated shield`);
    assert.equal(copy.hull, 50, `dt=${dt}: unresolved combat changed hull`);
    assert.equal(copy.outcome, 'active', `dt=${dt}: catch-up invented an outcome`);
    assert.equal(copy.alive, true, `dt=${dt}: catch-up changed alive`);
    assert.equal(copy.lastExactT, 3, `dt=${dt}: unresolved combat moved lastExactT`);
    assert.equal(copy.lastObservedT, 3, `dt=${dt}: unresolved combat moved lastObservedT`);
    // dt>0 forces S0_EXACT (worldCatchup.js:146-149); dt=0 returns at line 145 first.
    assert.equal(copy.abstractTier, dt === 0 ? SIM_TIER.S2_ABSTRACT : SIM_TIER.S0_EXACT);
    const into = advanceWorldRecordInto(structuredClone(before), 10, 10 + dt, { unresolvedPlayerCombat: true });
    assert.deepEqual(structuredClone(into), structuredClone(copy), `dt=${dt}: in-place differs from copy under unresolved combat`);
  }
  // Control: the same record with combat resolved does drift, regen and stamp.
  const resolved = advanceWorldRecord(make(), 10, 70);
  assert.deepEqual(resolved.pos, { x: 181, z: -58 });
  assert.equal(resolved.shield, 20);
  assert.equal(resolved.lastExactT, 70);
  assert.equal(resolved.abstractTier, SIM_TIER.S2_ABSTRACT);
});

test('T1 copy form detaches pos/vel on frozen early returns too (documented allocating API)', () => {
  const source = { recordId: 't1-alias', alive: false, outcome: 'destroyed',
    pos: { x: 1, z: 2 }, vel: { x: 3, z: 4 }, rot: 0.5, angVel: 0 };
  const copy = advanceWorldRecord(source, 0, 60);
  assert.notEqual(copy.pos, source.pos, 'frozen copy must not alias source pos');
  assert.notEqual(copy.vel, source.vel, 'frozen copy must not alias source vel');
  copy.pos.x = 999;
  copy.vel.x = 999;
  assert.deepEqual(source.pos, { x: 1, z: 2 }, 'mutating the copy leaves the source untouched');
  assert.deepEqual(source.vel, { x: 3, z: 4 });
  const zeroDt = advanceWorldRecord(source, 60, 60);
  assert.notEqual(zeroDt.pos, source.pos, 'dt=0 copy detaches too');
});
