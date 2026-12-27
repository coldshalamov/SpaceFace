// Focused real-producer tests for the 60 Hz lean worker publication route:
// producer (leanTurnPublish.js) -> ring/MessageChannel spill (simEventRing.js) ->
// main consumer (leanTransport.js + simLaneJournal.js + renderTable.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';

import {
  createPresentationJournal,
  PRESENTATION_JOURNAL_KINDS,
} from '../src/core/presentationJournal.js';
import { createSimLaneJournal } from '../src/core/simLaneJournal.js';
import {
  createRenderTable,
  createRenderTableReader,
  createRenderTableWriter,
  RENDER_ROW,
  RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import {
  createSimEventRingBuffer,
  EVENT_KIND,
  SimEventRingConsumer,
  SimEventRingProducer,
} from '../src/core/simEventRing.js';
import {
  killFactClaimId,
  LEAN_DURABLE_KIND,
  LEAN_RECORD,
  restoreLeanPayload,
} from '../src/core/simGameplayFactChannel.js';
import {
  buildLeanDurable,
  createLeanTurnPublisher,
  writeLeanTurnRecords,
} from '../src/core/leanTurnPublish.js';
import { createLeanTransport } from '../src/core/leanTransport.js';
import { applyRenderTableRow } from '../src/sim/runtime/simReadModel.js';

const JOURNAL_STRIDE = 18;
const KIND_CODES = Object.freeze({
  [PRESENTATION_JOURNAL_KINDS.SPAWN]: 1,
  [PRESENTATION_JOURNAL_KINDS.DESTROY]: 2,
  [PRESENTATION_JOURNAL_KINDS.TRANSFORM]: 3,
  [PRESENTATION_JOURNAL_KINDS.VISUAL]: 4,
});

function packFromPresentationJournal(journal, start, end) {
  const count = Math.max(0, end - start);
  const scalars = new Float64Array(Math.max(1, count) * JOURNAL_STRIDE);
  const kinds = new Uint8Array(Math.max(1, count));
  const typeIndex = new Uint16Array(Math.max(1, count));
  const typeTable = [];
  const typeIds = new Map();
  const scratch = {};
  let i = 0;
  if (count > 0) {
    journal.visitRange(start, end, scratch, (record) => {
      const o = i * JOURNAL_STRIDE;
      scalars[o] = record.tick;
      scalars[o + 1] = record.sequence;
      scalars[o + 2] = record.entityId;
      scalars[o + 3] = record.generation;
      scalars[o + 4] = record.revision;
      scalars[o + 5] = record.x;
      scalars[o + 6] = record.y;
      scalars[o + 7] = record.z;
      scalars[o + 8] = record.prevX;
      scalars[o + 9] = record.prevY;
      scalars[o + 10] = record.prevZ;
      scalars[o + 11] = record.rot;
      scalars[o + 12] = record.bank;
      scalars[o + 13] = record.pitch;
      scalars[o + 14] = record.prevRot;
      scalars[o + 15] = record.prevBank;
      scalars[o + 16] = record.prevPitch;
      scalars[o + 17] = record.visualRevision;
      kinds[i] = KIND_CODES[record.kind] || 0;
      const typeKey = typeof record.entityType === 'string' ? record.entityType : '';
      let idx = typeIds.get(typeKey);
      if (idx === undefined) {
        idx = typeTable.length;
        typeTable.push(typeKey);
        typeIds.set(typeKey, idx);
      }
      typeIndex[i] = idx;
      i++;
    });
  }
  return { count, start, end, scalars, kinds, typeIndex, typeTable };
}

function makeEntity(id, type, occupantGeneration, x = 0, z = 0) {
  return {
    id,
    type,
    alive: true,
    team: 1,
    factionId: 'faction_free',
    occupantGeneration,
    pos: { x, y: 0, z },
    prevPos: { x, y: 0, z },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0.25,
    bank: 0,
    pitch: 0,
    angVel: 0,
    radius: 12,
    hull: 100,
    hullMax: 100,
    shield: 50,
    shieldMax: 50,
    throttle: 0.5,
    data: {},
    flags: {},
  };
}

function makeSpawnInfo(entity, overrides = {}) {
  return {
    v: 2,
    entityId: entity.id,
    occupantGeneration: entity.occupantGeneration,
    type: entity.type,
    alive: entity.alive !== false,
    team: entity.team,
    factionId: entity.factionId,
    x: entity.pos.x,
    y: entity.pos.y,
    z: entity.pos.z,
    vx: entity.vel.x,
    vz: entity.vel.z,
    rot: entity.rot,
    radius: entity.radius,
    flags: { ...entity.flags },
    vitals: {
      hull: entity.hull,
      hullMax: entity.hullMax,
      shield: entity.shield,
      shieldMax: entity.shieldMax,
      alive: entity.alive !== false,
    },
    data: structuredClone(entity.data),
    ...overrides,
  };
}

function countingJournal() {
  const inner = createSimLaneJournal();
  const normalPacks = [];
  const rebuildPacks = [];
  return {
    journal: {
      ...inner,
      applyPack(pack) {
        normalPacks.push(pack);
        return inner.applyPack(pack);
      },
      applyRebuildPack(rebuild) {
        rebuildPacks.push(rebuild.pack);
        return inner.applyRebuildPack(rebuild);
      },
    },
    inner,
    normalPacks,
    rebuildPacks,
  };
}

function readJournalRecords(journal, start, end) {
  const out = [];
  const scratch = {};
  journal.visitRange(start, end, scratch, (rec) => {
    out.push({
      kind: rec.kind,
      entityId: rec.entityId,
      generation: rec.generation,
      revision: rec.revision,
      tick: rec.tick,
      visualRevision: rec.visualRevision,
      entityType: rec.entityType,
    });
  });
  return out;
}

function postOverMessageChannel(t, message) {
  const { port1, port2 } = new MessageChannel();
  t.after(() => {
    try { port1.close(); } catch (_) { /* ignore */ }
    try { port2.close(); } catch (_) { /* ignore */ }
  });
  const received = new Promise((resolve, reject) => {
    port2.on('message', resolve);
    port2.on('messageerror', reject);
    port2.start();
  });
  const transfer = message.spill ? [message.spill.bytes] : [];
  port1.postMessage(message, transfer);
  if (message.spill) {
    assert.equal(message.spill.bytes.byteLength, 0, 'transfer detaches sender spill buffer');
  }
  return received;
}

test('buildLeanDurable compares steady 60 Hz timeEffectsSnapshot by scalar tuple without allocating key strings', () => {
  const memory = {};
  const base = {
    lifecycleGeneration: 1,
    tick: 1,
    stateTick: 10,
    simTime: 10 / 60,
    commandSequence: 4,
    timeEffectsSnapshot: { generation: 1, revision: 4, requests: { slow: 0.5 } },
  };

  // First turn ships the snapshot; the next 59 steady 60 Hz ticks ship nothing and store no key string.
  const first = buildLeanDurable(base, { memory });
  assert.ok(first && first.timeEffectsSnapshot === base.timeEffectsSnapshot);
  assert.equal(memory.timeEffectsLifecycle, 1);
  assert.equal(memory.timeEffectsGeneration, 1);
  assert.equal(memory.timeEffectsRevision, 4);
  assert.equal(Object.hasOwn(memory, 'timeEffectsKey'), false, 'steady path stores scalars, not formatted strings');

  for (let tick = 2; tick <= 60; tick++) {
    const msg = buildLeanDurable({
      ...base,
      tick,
      stateTick: 10 + tick,
      timeEffectsSnapshot: { generation: 1, revision: 4, requests: { slow: 0.5 } },
    }, { memory });
    assert.equal(msg, null, `steady tick ${tick} emits no durable message`);
    assert.equal(Object.hasOwn(memory, 'timeEffectsKey'), false);
  }

  // Revision bump ships once, then stabilizes again.
  const bumped = buildLeanDurable({ ...base, timeEffectsSnapshot: { generation: 1, revision: 5, requests: {} } }, { memory });
  assert.ok(bumped?.timeEffectsSnapshot);
  assert.equal(buildLeanDurable({ ...base, timeEffectsSnapshot: { generation: 1, revision: 5, requests: {} } }, { memory }), null);

  // Lifecycle bump ships once even when generation/revision repeat.
  const nextLife = buildLeanDurable({ ...base, lifecycleGeneration: 2, timeEffectsSnapshot: { generation: 1, revision: 5 } }, { memory });
  assert.ok(nextLife?.timeEffectsSnapshot);
  assert.equal(buildLeanDurable({ ...base, lifecycleGeneration: 2, timeEffectsSnapshot: { generation: 1, revision: 5 } }, { memory }), null);

  // null snapshot ships once per lifecycle, then skips until lifecycle changes.
  const firstNull = buildLeanDurable({ ...base, lifecycleGeneration: 2, timeEffectsSnapshot: null }, { memory });
  assert.ok(firstNull && firstNull.timeEffectsSnapshot === null);
  assert.equal(buildLeanDurable({ ...base, lifecycleGeneration: 2, timeEffectsSnapshot: null }, { memory }), null);
  const thirdLifeNull = buildLeanDurable({ ...base, lifecycleGeneration: 3, timeEffectsSnapshot: null }, { memory });
  assert.ok(thirdLifeNull && thirdLifeNull.timeEffectsSnapshot === null);

  // Unrevisioned snapshots still ship every turn (no false dedupe).
  const unrev1 = buildLeanDurable({ ...base, lifecycleGeneration: 3, timeEffectsSnapshot: { generation: 1 } }, { memory });
  const unrev2 = buildLeanDurable({ ...base, lifecycleGeneration: 3, timeEffectsSnapshot: { generation: 1 } }, { memory });
  assert.ok(unrev1?.timeEffectsSnapshot);
  assert.ok(unrev2?.timeEffectsSnapshot);

  const afterUnrevisioned = { ...base, lifecycleGeneration: 3, timeEffectsSnapshot: null };
  assert.equal(buildLeanDurable(afterUnrevisioned, { memory }).timeEffectsSnapshot, null);
  assert.equal(buildLeanDurable(afterUnrevisioned, { memory }), null);
});

test('writeLeanTurnRecords dispatches hot events directly via writeRecord, omits empty envelopes, and never mutates caller reply', () => {
  const buffer = createSimEventRingBuffer({ capacity: 1 << 16, shared: true });
  const realProducer = new SimEventRingProducer(buffer);
  const consumer = new SimEventRingConsumer(buffer);
  let writeRecordCalls = 0;
  let writeEventCalls = 0;
  let writeBusCalls = 0;
  const producerSpy = {
    get seq() { return realProducer.seq; },
    get epoch() { return realProducer.epoch; },
    writeRecord(kind, tick, payload) { writeRecordCalls++; return realProducer.writeRecord(kind, tick, payload); },
    writeEvent(type, tick, payload) { writeEventCalls++; return realProducer.writeEvent(type, tick, payload); },
    writeBusEvent(type, tick, payload) { writeBusCalls++; return realProducer.writeBusEvent(type, tick, payload); },
    takeSpill() { return realProducer.takeSpill(); },
  };

  const pj = createPresentationJournal();
  const ship = makeEntity(10, 'ship', 1, 5, -3);
  const rock = makeEntity(11, 'asteroid', 1, 20, 10);
  pj.recordSpawn(10, ship);
  pj.recordSpawn(10, rock);
  pj.recordDestroy(11, rock);
  pj.recordVisual(12, ship);
  const pack = packFromPresentationJournal(pj, 0, pj.getWriteSequence());

  const reply = {
    tick: 4,
    stateTick: 12,
    simTime: 12 / 60,
    lifecycleGeneration: 2,
    admissionGeneration: 5,
    journalFullRebuild: true,
    journalRebuildGeneration: 1,
    pack,
    spawnInfos: [makeSpawnInfo(ship), makeSpawnInfo(rock)],
    entityVitals: [[10, { hull: NaN, hullMax: 100, ttl: Infinity, alive: true }, 1]],
    events: [
      { t: 'physics:impact', p: { aId: 10, bId: undefined, dp: 4, pos: { x: 1, z: 2 }, playerInvolved: true }, lane: 'sim', m: 'flight', es: 1, s: 0.19, nativeImpact: true },
      { t: 'combat:damage', p: { attackerId: 10, targetId: 11, amount: 25, shieldDamage: 0, hullDamage: 25 }, lane: 'sim', m: 'flight', es: 1, s: 0.19 },
      { t: 'entity:destroyed', p: { id: 11, type: 'asteroid', pos: { x: 20, z: 10 }, radius: 12 }, lane: 'sim', m: 'flight', es: 1, s: 0.19 },
      { t: 'entity:killed', p: { id: 11, killerId: 10, occupantGeneration: 1, simTime: 0.19, pos: { x: 20, z: 10 } }, lane: 'sim', m: 'flight', es: 1, s: 0.19, pictureCaptured: true },
      { t: 'combat:fire', p: { ownerId: 10, dir: 0.5 }, lane: 'sim', m: 'flight', es: 1, s: 0.2 },
      { t: 'bare:ping', p: { ok: true } },
      { t: 'null:payload', p: null, lane: 'sim', m: 'flight', es: 1, s: 0.2 },
    ],
  };
  const replySnapshot = structuredClone(reply);

  const stamps = writeLeanTurnRecords(producerSpy, reply, { boundaries: [5, 12], durableSequence: 1 });
  assert.deepStrictEqual(reply, replySnapshot, 'writeLeanTurnRecords never mutates caller reply');
  assert.equal(stamps.skippedSpawns, 1, 'same-turn retired entity spawnInfo is skipped');
  assert.equal(writeEventCalls, 0, 'hot events dispatch straight through writeRecord without duplicate HOT_KIND_FOR_EVENT lookup');
  assert.equal(writeRecordCalls, 6, '1 live spawn + 1 vitals + 4 hot combat events use writeRecord');
  assert.equal(writeBusCalls, 9, '3 durable markers + rebuild + retired + visual + 3 non-hot events use writeBusEvent');

  const records = [];
  consumer.drain((rec) => records.push(rec));
  assert.equal(records.length, stamps.endSeq - stamps.firstSeq);

  // Bare event carries no $e envelope overhead on the wire.
  const bareRec = records.find((r) => r.type === 'bare:ping');
  assert.ok(bareRec);
  assert.equal(Object.hasOwn(bareRec.payload, '$e'), false, 'bare {t,p} event omits empty $e envelope');
  assert.deepStrictEqual(restoreLeanPayload(bareRec.payload), { payload: { ok: true }, envelope: null });

  // Wrapped non-plain event keeps w: 1 and null payload.
  const nullRec = records.find((r) => r.type === 'null:payload');
  assert.deepStrictEqual(restoreLeanPayload(nullRec.payload), { payload: null, envelope: { lane: 'sim', m: 'flight', es: 1, s: 0.2, w: 1 } });

  // Hot IMPACT preserves undefined hole and nativeImpact envelope.
  const impactRec = records.find((r) => r.kind === EVENT_KIND.IMPACT);
  const restoredImpact = restoreLeanPayload(impactRec.payload);
  assert.equal(Object.hasOwn(restoredImpact.payload, 'bId'), true);
  assert.equal(restoredImpact.payload.bId, undefined);
  assert.equal(restoredImpact.envelope.nativeImpact, true);

  // Hot KILL preserves killFactClaimId.
  const killRec = records.find((r) => r.kind === EVENT_KIND.KILL);
  const restoredKill = restoreLeanPayload(killRec.payload, ['claimId']);
  assert.equal(restoredKill.envelope.claimId, killFactClaimId(2, reply.events[3].p));
  assert.equal(Object.hasOwn(restoredKill.payload, 'claimId'), false);

  // Vitals NaN/Infinity survive round-trip.
  const vitalsRec = records.find((r) => r.kind === EVENT_KIND.VITALS);
  const restoredVitals = restoreLeanPayload(vitalsRec.payload, ['entityId', 'occupantGeneration']);
  assert.equal(restoredVitals.envelope.entityId, 10);
  assert.equal(restoredVitals.envelope.occupantGeneration, 1);
  assert.ok(Number.isNaN(restoredVitals.payload.hull));
  assert.equal(restoredVitals.payload.ttl, Infinity);
});

test('createLeanTransport coalesces structural+visual packs, avoids single-type Map, preserves reused-ID generations and leaks no mutable refs', () => {
  const ringBuffer = createSimEventRingBuffer({ capacity: 1 << 16, shared: true });
  const producer = new SimEventRingProducer(ringBuffer);
  const consumer = new SimEventRingConsumer(ringBuffer);
  const publisher = createLeanTurnPublisher(producer);

  const pj = createPresentationJournal();
  const renderTable = createRenderTable({ capacity: 64, shared: true });
  const tableWriter = createRenderTableWriter(renderTable);
  const tableReader = createRenderTableReader(renderTable);

  const producerState = { playerId: 20, entities: new Map(), tick: 0, simTime: 0 };
  const facadeEntities = new Map();
  const { journal, inner: laneJournal, normalPacks, rebuildPacks } = countingJournal();

  const closedVitals = [];
  const completedTicks = [];
  const replayedEvents = [];
  const destroyedBatches = [];
  let now = 0;

  const lane = {
    lifecycleGeneration: () => 1,
    applyOpen() {},
    applySpawnInfo(info) {
      facadeEntities.set(info.entityId, {
        id: info.entityId,
        type: info.type,
        alive: info.alive !== false,
        occupantGeneration: info.occupantGeneration,
        pos: { x: info.x, y: info.y, z: info.z },
        rot: info.rot,
        vel: { x: info.vx, z: info.vz },
        hull: info.vitals?.hull ?? 100,
        hullMax: info.vitals?.hullMax ?? 100,
        shield: info.vitals?.shield ?? 50,
        shieldMax: info.vitals?.shieldMax ?? 50,
      });
    },
    destroyEntities(ids) {
      destroyedBatches.push(ids.slice());
      for (const id of ids) facadeEntities.delete(id);
    },
    retireMissingFullRebuild() {},
    applyWeaponVfx() {},
    applyVitals(rows) {
      for (const [id, fields] of rows) {
        const row = facadeEntities.get(id);
        if (row) Object.assign(row, fields);
      }
    },
    applyPre() {},
    reconcile() {},
    takeEventBatch: () => ({ skip: null, stale: 0 }),
    beginEvents() {},
    endEvents() {},
    replayEvent(ev) { replayedEvents.push(ev); },
    applyPost() {},
    closeTurn({ vitals }) { closedVitals.push(vitals); },
    pushCompletedTick(rec) { completedTicks.push(rec); },
  };

  const transport = createLeanTransport({
    consumer,
    tableReader,
    journal,
    entities: facadeEntities,
    lane,
    now: () => now,
  });

  const deliverTurn = (reply, detail = false) => {
    const msg = publisher.publish(reply, detail);
    if (msg) {
      const cloned = structuredClone(msg, { transfer: msg.spill ? [msg.spill.bytes] : [] });
      transport.receiveDurable(cloned);
    }
    transport.drain(Infinity);
  };

  // Turn 1: single-type asteroid spawn burst (3 asteroids) + 2 visuals + 1 vitals row + 2 events.
  const a20 = makeEntity(20, 'asteroid', 1, 10, 20);
  const a21 = makeEntity(21, 'asteroid', 1, 30, 40);
  const a22 = makeEntity(22, 'asteroid', 1, 50, 60);
  for (const e of [a20, a21, a22]) {
    producerState.entities.set(e.id, e);
    pj.recordSpawn(1, e);
  }
  a20.presentationVisualRevision = 3;
  a21.presentationVisualRevision = 4;
  pj.recordVisual(1, a20);
  pj.recordVisual(1, a21);
  const p1End = pj.getWriteSequence();
  const pack1 = packFromPresentationJournal(pj, 0, p1End);

  deliverTurn({
    tick: 1,
    stateTick: 1,
    simTime: 1 / 60,
    lifecycleGeneration: 1,
    commandSequence: 1,
    pack: pack1,
    spawnInfos: [makeSpawnInfo(a20), makeSpawnInfo(a21), makeSpawnInfo(a22)],
    entityVitals: [[20, { hull: 75 }, 1]],
    events: [
      { t: 'combat:fire', p: { n: 1 }, lane: 'sim', m: 'flight', es: 1, s: 1 / 60 },
      { t: 'audio:cue', p: { id: 'thud' }, lane: 'presentation', m: 'flight', es: 1, s: 1 / 60 },
    ],
  }, false);

  assert.equal(normalPacks.length, 1, 'spawns + visuals in the same turn flush as ONE journal pack');
  assert.equal(normalPacks[0].count, 5);
  assert.deepStrictEqual(normalPacks[0].typeTable, ['asteroid']);
  assert.deepStrictEqual(readJournalRecords(laneJournal, 0, 5).map((r) => [r.kind, r.entityId, r.generation, r.revision, r.visualRevision]), [
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 20, 1, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 21, 1, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 22, 1, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.VISUAL, 20, 1, 2, 3],
    [PRESENTATION_JOURNAL_KINDS.VISUAL, 21, 1, 2, 4],
  ]);
  assert.equal(closedVitals.length, 1);
  assert.deepStrictEqual(closedVitals[0], [[20, { hull: 75 }]]);

  // Turn 2: reused entity ID 20 (gen 1 retired, gen 2 born same turn), retire 22, spawn multi-type
  // (ship 23 + asteroid 24), visual on live 20(gen 2) + stale visual on retired 22(gen 1).
  const a20v2 = makeEntity(20, 'ship', 2, 120, -40);
  a20v2.hull = 60;
  a20v2.shield = 20;
  a20v2.presentationVisualRevision = 9;
  const s23 = makeEntity(23, 'ship', 1, -15, 25);
  const a24 = makeEntity(24, 'asteroid', 1, 70, 80);

  // The visual becomes stale on the same tick. Recording it *after* a destroy would
  // invalidate the real journal, rather than exercising the lane's stale-life filter.
  a22.presentationVisualRevision = 7;
  pj.recordVisual(2, a22);
  pj.recordDestroy(2, a22);
  producerState.entities.delete(22);
  pj.recordDestroy(2, a20);
  pj.recordSpawn(2, a20v2);
  pj.recordSpawn(2, s23);
  pj.recordSpawn(2, a24);
  producerState.entities.set(20, a20v2);
  producerState.entities.set(23, s23);
  producerState.entities.set(24, a24);
  pj.recordVisual(2, a20v2);
  const p2End = pj.getWriteSequence();
  const pack2 = packFromPresentationJournal(pj, p1End, p2End);

  tableWriter.writeTick(producerState, 2, 2 / 60, 100, pj, { rate: 1, lifecycleGeneration: 1, stepCount: 2, appliedCommandSequence: 1 });

  deliverTurn({
    tick: 2,
    stateTick: 2,
    simTime: 2 / 60,
    lifecycleGeneration: 1,
    commandSequence: 2,
    pack: pack2,
    spawnInfos: [makeSpawnInfo(a20v2), makeSpawnInfo(s23), makeSpawnInfo(a24)],
    entityVitals: [[23, { shield: 40 }, 1]],
    events: [
      { t: 'physics:impact', p: { aId: 20, bId: 23, dp: 2, pos: { x: 0, z: 0 }, playerInvolved: false }, lane: 'sim', m: 'flight', es: 1, s: 2 / 60 },
      { t: 'sector:enter', p: { sectorId: 'foundry' }, lane: 'sim', m: 'flight', es: 1, s: 2 / 60 },
    ],
  }, false);

  assert.equal(normalPacks.length, 2, 'turn 2 structural + visual records coalesce into ONE journal pack');
  assert.deepStrictEqual(normalPacks[1].typeTable, ['asteroid', 'ship'], 'multi-type burst indexes every entity type');
  assert.deepStrictEqual(
    Array.from({ length: normalPacks[1].count }, (_, i) => normalPacks[1].typeTable[normalPacks[1].typeIndex[i]]),
    ['asteroid', 'asteroid', 'ship', 'ship', 'asteroid', 'ship'],
    'multi-type pack maps each destroy/spawn/visual record to its exact typeTable slot',
  );
  assert.deepStrictEqual(readJournalRecords(laneJournal, 5, 11).map((r) => [r.kind, r.entityId, r.generation, r.revision, r.visualRevision]), [
    [PRESENTATION_JOURNAL_KINDS.DESTROY, 22, 1, 2, 0],
    [PRESENTATION_JOURNAL_KINDS.DESTROY, 20, 1, 3, 0],
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 20, 2, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 23, 1, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.SPAWN, 24, 1, 1, 0],
    [PRESENTATION_JOURNAL_KINDS.VISUAL, 20, 2, 2, 9],
  ]);
  assert.deepStrictEqual(destroyedBatches, [[22]], 'reused id 20 keeps its facade row; retired id 22 is removed');
  assert.equal(facadeEntities.has(22), false);
  assert.equal(facadeEntities.get(20).occupantGeneration, 2);
  assert.deepStrictEqual(transport.lifeOf(20), { gen: 2, rev: 2 });
  assert.equal(transport.lifeOf(22), null);

  // Render table copies a newer published pose/hull onto the reused-id gen 2 occupant.
  a20v2.pos.x = 150;
  a20v2.hull = 45;
  tableWriter.writeTick(producerState, 3, 3 / 60, 120, pj, { rate: 1, lifecycleGeneration: 1, stepCount: 3, appliedCommandSequence: 2 });
  const slot3 = transport.readTable();
  assert.equal(slot3?.tick, 3);
  let row20Offset = -1;
  for (let r = 0, o = 0; r < slot3.rowCount; r++, o += RENDER_ROW_STRIDE) {
    if (slot3.rows[o + RENDER_ROW.ID] === 20) { row20Offset = o; break; }
  }
  assert.ok(row20Offset >= 0, 'reused id 20 is in the accepted row');
  assert.equal(applyRenderTableRow(facadeEntities.get(20), slot3.rows, row20Offset), true);
  assert.equal(facadeEntities.get(20).pos.x, 150);
  assert.equal(facadeEntities.get(20).hull, 45);

  // Turn 3: command-only turn verifies reused turn state is clean and per-turn vitals arrays stay isolated.
  deliverTurn({
    tick: 3,
    stateTick: 3,
    simTime: 3 / 60,
    lifecycleGeneration: 1,
    commandSequence: 3,
    pack: packFromPresentationJournal(pj, p2End, p2End),
    spawnInfos: [],
    entityVitals: [],
    events: [],
  }, false);

  assert.equal(normalPacks.length, 2, 'command-only turn mints no extra journal pack');
  assert.equal(closedVitals.length, 3);
  assert.notStrictEqual(closedVitals[0], closedVitals[1]);
  assert.notStrictEqual(closedVitals[1], closedVitals[2]);
  assert.equal(closedVitals[2].length, 0);

  // Mutating retained arrays/events from earlier turns never leaks into the transport.
  closedVitals[0].push([999, { corrupt: true }]);
  replayedEvents[0].t = 'corrupted';
  deliverTurn({
    tick: 4,
    stateTick: 4,
    simTime: 4 / 60,
    lifecycleGeneration: 1,
    commandSequence: 4,
    pack: packFromPresentationJournal(pj, p2End, p2End),
    spawnInfos: [],
    entityVitals: [],
    events: [{ t: 'bare:afterClose', p: { ok: true } }],
  }, false);
  assert.equal(closedVitals[3].length, 0);
  assert.equal(replayedEvents.at(-1).t, 'bare:afterClose');
  assert.equal(completedTicks.length, 2, 'only structural turns 1 and 2 pushed completed journal ticks');
});

test('real-producer MessageChannel spill, split-drain durability and full-rebuild resync preserve order and atomic boundaries', async (t) => {
  const ringBuffer = createSimEventRingBuffer({ capacity: 1024, shared: true });
  const producer = new SimEventRingProducer(ringBuffer);
  const consumer = new SimEventRingConsumer(ringBuffer);
  const publisher = createLeanTurnPublisher(producer);

  const pj = createPresentationJournal();
  const ship = makeEntity(1, 'ship', 1, 0, 0);
  ship.isPlayer = true;
  pj.rebuildFrom([ship], 1);
  const rebuildPack = packFromPresentationJournal(pj, 0, pj.getWriteSequence());

  const stream = [];
  let now = 0;
  let replayCostMs = 0;
  const lane = {
    lifecycleGeneration: () => 1,
    applyOpen(d) { stream.push(['open', d.sequence]); },
    applySpawnInfo(info) { stream.push(['spawn', info.entityId]); },
    destroyEntities() {},
    retireMissingFullRebuild(start, end) { stream.push(['retireMissing', start, end]); },
    applyWeaponVfx() {},
    applyVitals() {},
    applyPre(d) { stream.push(['pre', d.sequence]); },
    reconcile() {},
    takeEventBatch: () => ({ skip: null, stale: 0 }),
    beginEvents() {},
    endEvents() {},
    replayEvent(ev) { stream.push(['event', ev.t, ev.p?.tag ?? ev.p?.id ?? null]); now += replayCostMs; },
    applyPost(d) { stream.push(['post', d.sequence ?? `cmd:${d.commandSequence}`]); },
    closeTurn({ tick }) { stream.push(['close', tick]); },
    pushCompletedTick(rec) { stream.push(['completed', rec.tick, rec.fullRebuild]); },
  };

  const transport = createLeanTransport({
    consumer,
    tableReader: null,
    journal: createSimLaneJournal(),
    entities: new Map(),
    lane,
    now: () => now,
  });

  // Turn 1: durable full-rebuild turn with a hot kill + padded events that overflow the 1 KB ring.
  const turn1Events = [
    { t: 'entity:killed', p: { id: 50, killerId: 1, occupantGeneration: 1, simTime: 0.5, tag: 'k1' }, lane: 'sim', m: 'flight', es: 1, s: 0.5 },
  ];
  for (let i = 0; i < 8; i++) {
    turn1Events.push({ t: 'combat:fire', p: { tag: `f${i}`, pad: 'p'.repeat(80) }, lane: 'sim', m: 'flight', es: 1, s: 0.5 });
  }
  const turn1Msg = publisher.publish({
    tick: 1,
    stateTick: 1,
    simTime: 0.5,
    lifecycleGeneration: 1,
    commandSequence: 1,
    journalFullRebuild: true,
    journalRebuildGeneration: 1,
    pack: rebuildPack,
    spawnInfos: [makeSpawnInfo(ship)],
    events: turn1Events,
    domainUpdates: [{ segs: ['ui', 'banner'], v: 'ready' }],
  }, true);

  assert.ok(turn1Msg && turn1Msg.sequence === 1 && turn1Msg.spill, 'turn 1 overflows 1 KB ring into transferable spill');
  const wireMsg = await postOverMessageChannel(t, turn1Msg);
  assert.equal(wireMsg.sequence, 1);
  assert.ok(wireMsg.spill && wireMsg.spill.bytes.byteLength > 0);

  // Split delivery: deliver durable metadata first without its spill -> prefix stays unclosed.
  const metaOnly = { ...wireMsg, spill: undefined };
  transport.receiveDurable(metaOnly);
  transport.drain(Infinity);
  assert.equal(stream.some(([kind]) => kind === 'close'), false, 'split drain does not close before spill lands');
  assert.equal(transport.hasPendingWork(), true);

  // Deliver the transferred spill -> turn completes in exact order with full rebuild marked.
  transport.receiveDurable({ kind: LEAN_DURABLE_KIND, sequence: 0, spill: wireMsg.spill });
  transport.drain(Infinity);
  assert.deepStrictEqual(stream, [
    ['open', 1],
    ['spawn', 1],
    ['retireMissing', 0, 1],
    ['pre', 1],
    ['event', 'entity:killed', 'k1'],
    ['event', 'combat:fire', 'f0'],
    ['event', 'combat:fire', 'f1'],
    ['event', 'combat:fire', 'f2'],
    ['event', 'combat:fire', 'f3'],
    ['event', 'combat:fire', 'f4'],
    ['event', 'combat:fire', 'f5'],
    ['event', 'combat:fire', 'f6'],
    ['event', 'combat:fire', 'f7'],
    ['post', 1],
    ['close', 1],
    ['completed', 1, true],
  ]);
  assert.equal(transport.hasPendingWork(), false);

  // Turn 2: atomic whole-event (`sector:enter`) replays all events in one slice even when each event exceeds budget.
  stream.length = 0;
  replayCostMs = 10;
  const turn2Msg = publisher.publish({
    tick: 2,
    stateTick: 2,
    simTime: 0.6,
    lifecycleGeneration: 1,
    commandSequence: 2,
    pack: packFromPresentationJournal(pj, pj.getWriteSequence(), pj.getWriteSequence()),
    spawnInfos: [],
    events: [
      { t: 'sector:enter', p: { tag: 's2' }, lane: 'sim', m: 'flight', es: 1, s: 0.6 },
      { t: 'combat:fire', p: { tag: 'after1' }, lane: 'sim', m: 'flight', es: 1, s: 0.6 },
      { t: 'combat:fire', p: { tag: 'after2' }, lane: 'sim', m: 'flight', es: 1, s: 0.6 },
    ],
  }, false);
  if (turn2Msg) transport.receiveDurable(turn2Msg);
  transport.drain(5);
  assert.deepStrictEqual(stream, [
    ['event', 'sector:enter', 's2'],
    ['event', 'combat:fire', 'after1'],
    ['event', 'combat:fire', 'after2'],
    ['post', 'cmd:2'],
    ['close', 2],
  ], 'atomic sector:enter turn never slices mid-batch');
  assert.equal(transport.diagnostics().eventSlices, 0);

  // Turn 3: non-atomic hot combat burst (DESTROY/IMPACT/DAMAGE/KILL) slices cleanly under budget.
  stream.length = 0;
  const turn3Msg = publisher.publish({
    tick: 3,
    stateTick: 3,
    simTime: 0.7,
    lifecycleGeneration: 1,
    commandSequence: 3,
    pack: packFromPresentationJournal(pj, pj.getWriteSequence(), pj.getWriteSequence()),
    spawnInfos: [],
    events: [
      { t: 'entity:destroyed', p: { id: 70, tag: 'd0' }, lane: 'sim', m: 'flight', es: 1, s: 0.7 },
      { t: 'physics:impact', p: { aId: 1, bId: 70, tag: 'i1' }, lane: 'sim', m: 'flight', es: 1, s: 0.7 },
      { t: 'combat:damage', p: { attackerId: 1, targetId: 70, amount: 10, tag: 'dm2' }, lane: 'sim', m: 'flight', es: 1, s: 0.7 },
      { t: 'entity:killed', p: { id: 70, killerId: 1, occupantGeneration: 1, simTime: 0.7, tag: 'k3' }, lane: 'sim', m: 'flight', es: 1, s: 0.7 },
    ],
  }, false);
  if (turn3Msg) transport.receiveDurable(turn3Msg);
  transport.drain(5);
  assert.equal(transport.diagnostics().eventSlices, 1, 'hot combat burst slices under tight frame budget');
  while (transport.hasPendingWork()) {
    transport.drain(5);
  }
  assert.deepStrictEqual(stream, [
    ['event', 'entity:destroyed', 'd0'],
    ['event', 'physics:impact', 'i1'],
    ['event', 'combat:damage', 'dm2'],
    ['event', 'entity:killed', 'k3'],
    ['post', 'cmd:3'],
    ['close', 3],
  ], 'sliced hot combat burst completes in exact publication order');
});
