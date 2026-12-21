// R388 pins for the record-scoped fast path in charonSupplyReadout actor():
// index-ready states must answer through the worldRecordCandidates proof
// (count===1 + current source + size), every proof failure must fall through
// to the original two entityList filters, and slot-only calls (recordId null)
// must keep the original filters. Pins drive the real producers
// (charonSupplyActor / charonSupplyCarrier / charonSupplyRecipient /
// charonSupplyFacts) and observe results plus real entityList.filter scan
// counts — no source-text pins.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARON_SUPPLY as C,
  charonSupplyActor,
  charonSupplyCarrier,
  charonSupplyFacts,
  charonSupplyRecipient,
} from '../src/world/charonSupplyReadout.js';

const HAULER_RECORD = 'record-hauler';
const CUTTER_RECORD = 'record-cutter';

function ent(id, data = {}) {
  return {
    id, type: 'ship', alive: true, hull: 100, occupantGeneration: 1, team: 2,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data,
  };
}

function buildIndex(state) {
  const byWorldRecordId = new Map(), byWorldRecordIdCount = new Map();
  for (const e of state.entityList) {
    const id = e.data?.worldRecordId;
    if (id == null) continue;
    if (!byWorldRecordId.has(id)) byWorldRecordId.set(id, e);
    byWorldRecordIdCount.set(id, (byWorldRecordIdCount.get(id) || 0) + 1);
  }
  return {
    __spacefaceEntityIndexV1: true, ready: true, version: 1,
    byWorldRecordId, byWorldRecordIdCount,
    _sourceList: state.entityList, _sourceLength: state.entityList.length,
    _indexedIds: new Set(state.entities.keys()), laneVersions: {},
  };
}

function makeState(indexed) {
  const player = ent('player');
  const h = ent('original-hauler', {
    activityActorSlotId: C.hauler, worldRecordId: HAULER_RECORD,
    durable: true, identityKey: `charon:activity:${C.hauler}`,
    callsign: 'CHARON HAULER', name: 'Original hauler',
  });
  const r = ent('original-cutter', {
    activityActorSlotId: C.salvor, worldRecordId: CUTTER_RECORD,
    durable: true, identityKey: `charon:activity:${C.salvor}`,
    callsign: 'CHARON CUTTER', name: 'Original cutter',
  });
  const fillers = [1, 2, 3].map(n => ent(`filler-${n}`, { worldRecordId: `record-filler-${n}` }));
  const entityList = [player, h, r, ...fillers];
  const book = {
    schema: 1, original: 6, phase: 'collect',
    haulerId: HAULER_RECORD, salvorId: CUTTER_RECORD,
    haulerReady: true, salvorReady: true,
    pods: [{ id: C.sourceId, original: 6, loose: 6, aboard: 0, delivered: 0, consumed: 0, player: 0, other: 0, lost: 0 }],
  };
  const record = (recordId, slot) => ({
    recordId, identityKey: `charon:activity:${slot}`,
    alive: true, outcome: 'active', homeSectorId: C.sectorId,
  });
  const state = {
    simTime: 10, playerId: player.id,
    entities: new Map(entityList.map(e => [e.id, e])),
    entityList,
    traffic: { freighters: [], charonSalvageSupply: book },
    world: {
      currentSectorId: C.sectorId,
      records: { byId: { [HAULER_RECORD]: record(HAULER_RECORD, C.hauler), [CUTTER_RECORD]: record(CUTTER_RECORD, C.salvor) } },
    },
    pirateParley: { squads: {} },
  };
  if (indexed) state.entityIndex = buildIndex(state);
  return { state, h, r, book, player };
}

// Membership changes with full index bookkeeping (what the index owner does).
function addProper(ctx, e) {
  ctx.state.entities.set(e.id, e);
  ctx.state.entityList.push(e);
  const ix = ctx.state.entityIndex;
  if (!ix) return;
  const id = e.data?.worldRecordId;
  if (id != null) {
    if (!ix.byWorldRecordId.has(id)) ix.byWorldRecordId.set(id, e);
    ix.byWorldRecordIdCount.set(id, (ix.byWorldRecordIdCount.get(id) || 0) + 1);
  }
  ix._sourceLength = ctx.state.entityList.length;
  ix._indexedIds.add(e.id);
}
function removeProper(ctx, e) {
  ctx.state.entities.delete(e.id);
  ctx.state.entityList.splice(ctx.state.entityList.indexOf(e), 1);
  const ix = ctx.state.entityIndex;
  if (!ix) return;
  const id = e.data?.worldRecordId;
  if (id != null) {
    const n = (ix.byWorldRecordIdCount.get(id) || 0) - 1;
    if (n > 0) ix.byWorldRecordIdCount.set(id, n); else ix.byWorldRecordIdCount.delete(id);
    if (ix.byWorldRecordId.get(id) === e) ix.byWorldRecordId.delete(id);
  }
  ix._sourceLength = ctx.state.entityList.length;
  ix._indexedIds.delete(e.id);
}
// Membership changes with no index bookkeeping: the proof must reject these.
function addRaw(ctx, e) {
  ctx.state.entities.set(e.id, e);
  ctx.state.entityList.push(e);
}
function removeRaw(ctx, e) {
  ctx.state.entities.delete(e.id);
  ctx.state.entityList.splice(ctx.state.entityList.indexOf(e), 1);
}

function counted(ctx, fn) {
  const list = ctx.state.entityList, orig = list.filter;
  let scans = 0;
  list.filter = function (...args) { scans++; return orig.apply(this, args); };
  try { return { value: fn(), scans }; } finally { delete list.filter; }
}
const probeCarrier = ctx => { const p = counted(ctx, () => charonSupplyCarrier(ctx.state)); return { id: p.value?.id ?? null, scans: p.scans }; };
const probeRecipient = ctx => { const p = counted(ctx, () => charonSupplyRecipient(ctx.state)); return { id: p.value?.id ?? null, scans: p.scans }; };
const probeSlot = (ctx, slot = C.hauler) => { const p = counted(ctx, () => charonSupplyActor(ctx.state, slot)); return { id: p.value?.id ?? null, scans: p.scans }; };

function sequence(indexed) {
  const ctx = makeState(indexed);
  const out = [];
  const car = () => out.push(charonSupplyCarrier(ctx.state)?.id ?? null);
  const rec = () => out.push(charonSupplyRecipient(ctx.state)?.id ?? null);
  const slotOnly = () => out.push(charonSupplyActor(ctx.state, C.hauler)?.id ?? null);
  car();
  const dup = structuredClone(ctx.h); dup.id = 'dup-same-slot';
  addProper(ctx, dup); car(); removeProper(ctx, dup); car();
  const dupWrongSlot = structuredClone(ctx.h); dupWrongSlot.id = 'dup-wrong-slot';
  dupWrongSlot.data.activityActorSlotId = C.salvor;
  addProper(ctx, dupWrongSlot); car(); removeProper(ctx, dupWrongSlot); car();
  ctx.h.alive = false; car(); ctx.h.alive = true; car();
  ctx.h.data.activityActorSlotId = 'wrong-slot'; car();
  ctx.h.data.activityActorSlotId = C.hauler; car();
  ctx.h.data.worldRecordId = 'foreign-record'; car(); slotOnly();
  ctx.h.data.worldRecordId = HAULER_RECORD; car();
  rec();
  const dupSlotOnly = structuredClone(ctx.h); dupSlotOnly.id = 'dup-slot-only';
  dupSlotOnly.data.activityActorSlotId = C.salvor;
  addProper(ctx, dupSlotOnly); slotOnly(); removeProper(ctx, dupSlotOnly); slotOnly();
  return out;
}

test('R388 actor results identical index-ready vs index-absent incl duplicate, dead-holder and wrong-slot rows', () => {
  const expected = [
    'original-hauler', null, 'original-hauler', null, 'original-hauler',
    null, 'original-hauler', null, 'original-hauler', null,
    'original-hauler', 'original-hauler', 'original-cutter', null, 'original-hauler',
  ];
  assert.deepEqual(sequence(true), expected);
  assert.deepEqual(sequence(false), expected);
});

test('R388 indexed fast path engages at zero scans; stale-proof sabotage falls back to the fallback result', () => {
  const ctx = makeState(true);
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });
  assert.deepEqual(probeRecipient(ctx), { id: ctx.r.id, scans: 0 });
  const facts = counted(ctx, () => charonSupplyFacts(ctx.state));
  assert.equal(facts.scans, 0, 'facts resolve both actors without a list scan');
  assert.equal(facts.value.haulerId, ctx.h.id);
  assert.equal(facts.value.salvorId, ctx.r.id);

  const fb = makeState(false);
  assert.deepEqual(probeCarrier(fb), { id: fb.h.id, scans: 2 }, 'index-absent twin uses the two original filters');

  // Second holder appended without index proof: length/size no longer match
  // the indexed stamps, so the proof must reject and the fallback must
  // produce the same null as the index-absent twin.
  const dup = structuredClone(ctx.h); dup.id = 'sabotage-dup';
  addRaw(ctx, dup);
  let p = probeCarrier(ctx);
  assert.equal(p.id, null);
  assert.ok(p.scans > 0, `sabotaged proof fell back to filters (scans:${p.scans})`);
  const dupFb = structuredClone(fb.h); dupFb.id = 'sabotage-dup';
  addRaw(fb, dupFb);
  assert.equal(probeCarrier(fb).id, p.id, 'sabotage result equals fallback result');
  removeRaw(fb, dupFb); removeRaw(ctx, dup);
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 }, 'proof restored once list and map match the stamps again');

  // Unrelated raw append: proof rejected on length/size, fallback still finds the unique actor.
  const filler = ent('sabotage-filler');
  addRaw(ctx, filler);
  p = probeCarrier(ctx);
  assert.equal(p.id, ctx.h.id);
  assert.ok(p.scans > 0, `stale-length proof fell back (scans:${p.scans})`);
  removeRaw(ctx, filler);
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });

  // In-place slot mutation: candidate proof passes, slot predicate rejects.
  ctx.h.data.activityActorSlotId = 'wrong-slot';
  p = probeCarrier(ctx);
  assert.equal(p.id, null);
  assert.ok(p.scans > 0, `wrong-slot candidate fell back (scans:${p.scans})`);
  ctx.h.data.activityActorSlotId = C.hauler;
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });

  // Alive flag cleared: candidates only requires alive !== false, so the
  // live() re-verification is what rejects this candidate.
  delete ctx.h.alive;
  p = probeCarrier(ctx);
  assert.equal(p.id, null);
  assert.ok(p.scans > 0, `non-live candidate fell back (scans:${p.scans})`);
  ctx.h.alive = true;
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });

  // In-place record mutation: indexed holder no longer carries the record id.
  ctx.h.data.worldRecordId = 'mutated-record';
  p = probeCarrier(ctx);
  assert.equal(p.id, null);
  assert.ok(p.scans > 0, `record-mismatch candidate fell back (scans:${p.scans})`);
  ctx.h.data.worldRecordId = HAULER_RECORD;
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });

  // Properly indexed duplicate: count !== 1, so the proof cannot engage.
  const dup2 = structuredClone(ctx.h); dup2.id = 'proper-dup';
  addProper(ctx, dup2);
  p = probeCarrier(ctx);
  assert.equal(p.id, null);
  assert.ok(p.scans > 0, `duplicate-count proof fell back (scans:${p.scans})`);
  removeProper(ctx, dup2);
  assert.deepEqual(probeCarrier(ctx), { id: ctx.h.id, scans: 0 });
});

test('R388 slot-only actor calls keep the original filters index-ready and index-absent', () => {
  for (const indexed of [true, false]) {
    const ctx = makeState(indexed);
    let p = probeSlot(ctx);
    assert.equal(p.id, ctx.h.id);
    assert.equal(p.scans, 2, indexed ? 'slot-only must not take the record fast path' : 'fallback uses two filters');
    const dup = structuredClone(ctx.h); dup.id = 'slot-dup';
    dup.data.activityActorSlotId = C.salvor;
    addProper(ctx, dup);
    p = probeSlot(ctx);
    assert.equal(p.id, null, 'duplicate record holder rejects slot-only resolution');
    assert.equal(p.scans, 2);
    removeProper(ctx, dup);
    assert.equal(probeSlot(ctx).id, ctx.h.id);
    // Materialize route: no book yet, slot-only resolution still works.
    ctx.state.traffic.charonSalvageSupply = undefined;
    p = probeSlot(ctx);
    assert.equal(p.id, ctx.h.id);
    assert.equal(p.scans, 2);
    ctx.state.traffic.charonSalvageSupply = ctx.book;
    assert.equal(probeSlot(ctx).id, ctx.h.id);
  }
});
