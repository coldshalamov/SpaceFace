// X25 — transform slot reuse. Allocation and dirty tracking are exercised through
// growth, repeated marks, free-and-rebind at the same numeric slot/id, and reset.
// The discriminating pins: a rebound slot/id must see only its own vector, pose-log
// and dirty state — never its predecessor's — and the pose journal reset must be
// packed-list bounded (no full-capacity sweep). Expectations are derived from the
// base contracts in src/core/transformTable.js, src/core/dirtyJournal.js and
// src/core/crowdCore/coreTransformTable.js; harness shapes mirror
// test/core-transform-table.test.mjs and test/column-vec3.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CoreTransformTable } from '../src/core/crowdCore/coreTransformTable.js';
import {
  TransformTable, ColumnVec3, bindEntityTransform, releaseEntityTransform,
} from '../src/core/transformTable.js';
import {
  DIRTY, beginDirtyTick, collectDirtyIds, dirtyCount, ensureDirtyJournal, isDirty, markDirty,
} from '../src/core/dirtyJournal.js';
import { makeEntity } from '../src/core/entity.js';

/** Slots a drain visits, plus its overflow flag (transformTable.js drainPoseChanges). */
function drainSlots(t) {
  const out = [];
  const overflow = t.drainPoseChanges((s) => out.push(s));
  return { out, overflow };
}

/** A world pos write through the slot's view: lists the slot in the pose log. */
function writePos(t, s, x = 1) { t.vec('pos', s).set(x, 0, x); }

/**
 * Minimal stand-in for the lane core the CoreTransformTable wraps (loader.js shape):
 * claimed f64 columns over a private buffer, lowest-first slot reuse, spawn-order
 * list, and reset(). Only the surface coreTransformTable.js calls is implemented.
 */
function fakeCore(capacity) {
  const next = new Int32Array(capacity).fill(-1);
  const prev = new Int32Array(capacity).fill(-1);
  const live = new Uint8Array(capacity);
  const free = [];
  let head = -1, tail = -1, count = 0, fresh = 0;
  return {
    xf: { next, live },
    claimTransformColumns() {
      return { capacity, byteOffset: 0, buffer: new ArrayBuffer(TransformTable.byteLength(capacity)) };
    },
    head: () => head,
    tail: () => tail,
    count: () => count,
    xfAlloc() {
      const s = free.length ? free.shift() : fresh++;
      live[s] = 1; prev[s] = tail; next[s] = -1;
      if (tail >= 0) next[tail] = s; else head = s;
      tail = s; count++;
      return s;
    },
    xfFree(s) {
      if (!live[s]) return 0;
      live[s] = 0;
      const p = prev[s], n = next[s];
      if (p >= 0) next[p] = n; else head = n;
      if (n >= 0) prev[n] = p; else tail = p;
      next[s] = prev[s] = -1; count--;
      free.push(s); free.sort((a, b) => a - b);
      return 1;
    },
    reset() {
      head = tail = -1; count = 0; fresh = 0; free.length = 0;
      live.fill(0); next.fill(-1); prev.fill(-1);
    },
  };
}

test('(a) allocation across the capacity boundary reuses lowest-first and keeps spawn order', () => {
  const t = new TransformTable({ capacity: 4 });
  assert.deepEqual([t.allocSlot(10), t.allocSlot(11), t.allocSlot(12), t.allocSlot(13)], [0, 1, 2, 3]);
  assert.throws(() => t.allocSlot(14), RangeError, 'fixed capacity never grows (transformTable.js:94)');
  assert.equal(t.freeSlot(1), true);
  assert.equal(t.freeSlot(1), false, 'double free is a no-op');
  assert.equal(t.allocSlot(15), 1, 'lowest freed slot is reused first');
  assert.deepEqual(
    [...t].map((s) => t.entityIds[s]), [10, 12, 13, 15],
    'the rebound slot appends at the tail of the order list',
  );
  assert.equal(t.count, 4);
});

test('(a) dirty journal growth across capacity doublings preserves bits and first-mark order', () => {
  const state = {};
  beginDirtyTick(state, 1);
  markDirty(state, 3, DIRTY.POSE);
  markDirty(state, 100, DIRTY.CARGO);
  markDirty(state, 5000, DIRTY.COMBAT); // forces growColumns past 64 -> 128 -> 8192
  markDirty(state, 3, DIRTY.MEMBERSHIP);
  assert.ok(ensureDirtyJournal(state).capacity >= 5001);
  assert.deepEqual(
    collectDirtyIds(state, DIRTY.POSE | DIRTY.MEMBERSHIP | DIRTY.COMBAT | DIRTY.CARGO),
    [3, 100, 5000],
    'growth copies gen/bits; packed order is first-mark order',
  );
  assert.equal(isDirty(state, 3, DIRTY.POSE | DIRTY.MEMBERSHIP), true);
  assert.equal(isDirty(state, 3, DIRTY.COMBAT), false);
  assert.equal(isDirty(state, 100, DIRTY.CARGO), true);
  assert.equal(dirtyCount(state), 3);
});

test('(b) repeated world pose marks list each slot once, in first-mark order; writeback supersedes', () => {
  const t = new TransformTable({ capacity: 8 });
  const a = t.allocSlot(1), b = t.allocSlot(2), c = t.allocSlot(3);
  writePos(t, b); writePos(t, a); writePos(t, b, 2); writePos(t, c); writePos(t, a, 3);
  assert.deepEqual(drainSlots(t), { out: [b, a, c], overflow: false }, 'exactly once per slot per drain');
  assert.deepEqual(drainSlots(t).out, [], 'the drain opens the next window');
  writePos(t, a);
  t.notePoseWriteback(a);
  assert.deepEqual(drainSlots(t).out, [], 'a writeback over a world mark keeps it out of the drain');
});

test('(b) repeated dirty marks OR in place, keep one packed entry, and survive a same-tick re-begin', () => {
  const state = {};
  beginDirtyTick(state, 10);
  markDirty(state, 5, DIRTY.POSE);
  markDirty(state, 9, DIRTY.CARGO);
  markDirty(state, 5, DIRTY.COMBAT);
  markDirty(state, 5, DIRTY.POSE);
  assert.equal(dirtyCount(state), 2, 'one packed entry per distinct id');
  assert.deepEqual(collectDirtyIds(state, DIRTY.POSE | DIRTY.COMBAT | DIRTY.CARGO), [5, 9]);
  assert.equal(isDirty(state, 5, DIRTY.POSE | DIRTY.COMBAT), true);
  assert.equal(isDirty(state, 9, DIRTY.POSE), false);
  beginDirtyTick(state, 10); // same tick: generation unchanged, marks retained (dirtyJournal.js:75)
  assert.equal(isDirty(state, 5, DIRTY.POSE), true);
});

test('(c) a rebound slot is listed at its own first mark, never at its predecessor\'s position', () => {
  const t = new TransformTable({ capacity: 4 });
  const s0 = t.allocSlot(10), s1 = t.allocSlot(11);
  writePos(t, s0);
  writePos(t, s1);
  assert.equal(t.freeSlot(s0), true);
  const reborn = t.allocSlot(12);
  assert.equal(reborn, s0, 'lowest-first reuse hands back the same numeric slot');
  writePos(t, reborn, 9);
  assert.deepEqual(
    drainSlots(t).out, [s1, s0],
    'the replacement\'s first mark lands after s1; the predecessor entry is stale and skipped',
  );
});

test('(c) a freed slot with an undrained mark is not visited by the next drain', () => {
  const t = new TransformTable({ capacity: 4 });
  const s = t.allocSlot(7);
  writePos(t, s);
  t.freeSlot(s);
  assert.deepEqual(drainSlots(t).out, [], 'no stale visit for a slot that left the world');
});

test('(c) a rebound slot reads fresh zeroed columns, and retired views stay detached', () => {
  const t = new TransformTable({ capacity: 2 });
  const s = t.allocSlot(10);
  t.vec('pos', s).set(7, 8, 9);
  t.vec('prevPos', s).set(4, 5, 6);
  t.vec('vel', s).set(1, 2, 3);
  const held = t.vec('pos', s);
  t.freeSlot(s);
  const r = t.allocSlot(20);
  assert.equal(r, s);
  for (const f of ['pos', 'prevPos', 'vel']) {
    const v = t.vec(f, r);
    assert.deepEqual([v.x, v.y, v.z], [0, 0, 0], f + ' starts at zero for the new tenant');
  }
  assert.equal(t.entityIds[r], 20);
  assert.equal(ColumnVec3.tableOf(held), null, 'the predecessor view retired at free');
  assert.equal(held.x, 7, 'a retired view keeps its last values');
  held.x = 99;
  assert.equal(t.vec('pos', r).x, 0, 'a retired view never writes the replacement');
});

test('(c) a recycled numeric id marked mid-tick does not inherit its predecessor\'s dirty bits', () => {
  const state = { entities: new Map() };
  beginDirtyTick(state, 20);
  state.entities.set(7, { id: 7, occupantGeneration: 11 });
  markDirty(state, 7, DIRTY.COMBAT | DIRTY.CARGO);
  // Immediate removal recycled id 7 (coreSystem.js:645-650, entity.js:158) and a new
  // occupant took the number within the same tick; its spawn publish marks POSE.
  state.entities.set(7, { id: 7, occupantGeneration: 29 });
  markDirty(state, 7, DIRTY.POSE);
  assert.equal(isDirty(state, 7, DIRTY.POSE), true);
  assert.equal(isDirty(state, 7, DIRTY.COMBAT), false, 'predecessor COMBAT bit must not leak');
  assert.equal(isDirty(state, 7, DIRTY.CARGO), false, 'predecessor CARGO bit must not leak');
  assert.deepEqual(collectDirtyIds(state, DIRTY.COMBAT | DIRTY.CARGO), []);
  assert.deepEqual(
    collectDirtyIds(state, DIRTY.POSE | DIRTY.COMBAT | DIRTY.CARGO | DIRTY.MEMBERSHIP), [7],
    'still exactly one packed entry for the id',
  );
  markDirty(state, 7, DIRTY.MEMBERSHIP); // same occupant again: plain OR, as before
  assert.equal(isDirty(state, 7, DIRTY.POSE | DIRTY.MEMBERSHIP), true);
  assert.equal(dirtyCount(state), 1);
});

test('(d) across a tick boundary a recycled id starts from only its own marks', () => {
  const state = { entities: new Map([[7, { id: 7, occupantGeneration: 11 }]]) };
  beginDirtyTick(state, 30);
  markDirty(state, 7, DIRTY.POSE | DIRTY.CARGO);
  beginDirtyTick(state, 31);
  assert.equal(dirtyCount(state), 0, 'a new tick opens an empty packed list');
  assert.deepEqual(collectDirtyIds(state, DIRTY.POSE | DIRTY.CARGO | DIRTY.MEMBERSHIP), []);
  state.entities.set(7, { id: 7, occupantGeneration: 12 });
  markDirty(state, 7, DIRTY.MEMBERSHIP);
  assert.equal(isDirty(state, 7, DIRTY.MEMBERSHIP), true);
  assert.equal(isDirty(state, 7, DIRTY.POSE), false, 'first mark of the tick assigns bits, never ORs the stale row');
  assert.equal(isDirty(state, 7, DIRTY.CARGO), false);
});

test('(d) clear retires views, empties the pose log, and reuse starts clean', () => {
  const t = new TransformTable({ capacity: 4 });
  const e = makeEntity({ type: 'ship', pos: { x: 7, z: 8 } }, t);
  bindEntityTransform(t, e, 42);
  const held = e.pos;
  writePos(t, ColumnVec3.slotOf(held), 3);
  t.clear();
  assert.equal(t.count, 0);
  assert.equal(t.poseLogCount, 0);
  assert.deepEqual(drainSlots(t).out, [], 'no pre-clear mark survives the reset');
  assert.equal(ColumnVec3.tableOf(held), null, 'pre-clear views retire before row reuse');
  assert.deepEqual([held.x, held.z], [3, 3], 'a retired view keeps its final values');
  const fresh = makeEntity({ type: 'ship', pos: { x: -1, z: -2 } }, t);
  assert.equal(ColumnVec3.slotOf(fresh.pos), 0, 'slot 0 again after a reset');
  held.x = 999;
  assert.equal(fresh.pos.x, -1, 'a pre-clear view never writes the new tenant');
  assert.equal(releaseEntityTransform(t, e), false, 'the old binding generation ended at clear');
  assert.equal(releaseEntityTransform(t, fresh), true);
});

test('(d) core table clear resets the pose journal, so a full log does not overflow the next run', () => {
  const t = new CoreTransformTable(fakeCore(4)); // poseLog length is capacity - 1 = 3
  const slots = [t.allocSlot(1), t.allocSlot(2), t.allocSlot(3)];
  for (const s of slots) writePos(t, s);
  assert.equal(t.poseLogCount, 3, 'log filled to its packed bound');
  t.clear();
  assert.equal(t.count, 0);
  assert.equal(t.poseLogCount, 0, 'the core clear resets the journal exactly like the JS clear');
  const again = [t.allocSlot(4), t.allocSlot(5), t.allocSlot(6)];
  assert.deepEqual(again, [0, 1, 2], 'core reset frees every row for lowest-first reuse');
  for (const s of again) writePos(t, s);
  const d = drainSlots(t);
  assert.equal(d.overflow, false, 'stale pre-clear entries must not consume the new log');
  assert.deepEqual(d.out, [0, 1, 2]);
});

test('(d) a core-backed spawn after free+rebind sees only its own vectors', () => {
  const t = new CoreTransformTable(fakeCore(4));
  const first = makeEntity({ type: 'ship', pos: { x: 9, z: 9 }, vel: { x: 5, z: 5 } }, t);
  const held = first.pos;
  const slotBefore = ColumnVec3.slotOf(held);
  assert.equal(releaseEntityTransform(t, first), true);
  const second = makeEntity({ type: 'ship', pos: { x: -3, z: -4 } }, t);
  assert.equal(ColumnVec3.slotOf(second.pos), slotBefore, 'same numeric slot, new tenant');
  assert.deepEqual(
    [second.pos.x, second.pos.z, second.vel.x, second.vel.z], [-3, -4, 0, 0],
    'makeEntity writes every field of the new spawn; nothing of the predecessor remains',
  );
  held.x = 77;
  assert.equal(second.pos.x, -3, 'the retired predecessor view cannot write the replacement');
});

test('(e) generations: slot generation bumps on retire; journal generation bumps per tick and skips zero', () => {
  const t = new TransformTable({ capacity: 2 });
  const e = {};
  const s = t.allocSlot(1);
  const g0 = t._slotGen[s];
  t.bind(e, s, 1);
  assert.equal(t.slotOfEntity(e), s);
  t.freeSlot(s);
  assert.equal(t._slotGen[s], g0 + 1, 'retire advances the slot generation exactly once');
  assert.equal(t.slotOfEntity(e), -1, 'the bound generation has ended');
  const s2 = t.allocSlot(2);
  assert.equal(s2, s);
  assert.equal(t.slotOfEntity(e), -1, 'rebinding the slot does not resurrect the old binding');
  writePos(t, s2);
  t.poseEpoch = 0xffffffff;
  t.beginPoseBoundary();
  assert.equal(t.poseEpoch, 1, 'pose epoch wrap resets to 1');
  assert.equal(t.poseStamp[s2], 0, 'the wrap clears every pose stamp');

  const state = {};
  const j = ensureDirtyJournal(state);
  beginDirtyTick(state, 40);
  const g1 = j.generation;
  beginDirtyTick(state, 40);
  assert.equal(j.generation, g1, 'same tick, same generation');
  beginDirtyTick(state, 41);
  assert.equal(j.generation, g1 + 1, 'a new tick advances the generation by one');
  j.generation = 0xffffffff;
  beginDirtyTick(state, 42);
  assert.equal(j.generation, 1, 'journal generation wrap skips zero');
});

test('(f) pose journal reset does no full-capacity sweep: an unlogged stamp survives but is epoch-stale', () => {
  const t = new TransformTable({ capacity: 4 }); // poseLog length 3
  const live = [t.allocSlot(1), t.allocSlot(2), t.allocSlot(3)];
  for (const s of live) writePos(t, s);
  const dead = t.vec('pos', 3); // slot 3 never allocated: its write stamps but overflows the log
  dead.set(5, 0, 5);
  assert.equal(t.poseLogOverflow, true);
  const stampedEpoch = t.poseLogEpoch;
  t.clear();
  assert.equal(t.poseLogCount, 0);
  assert.equal(
    t._poseLogStamp[3], stampedEpoch,
    'reset visited no capacity array: live slots were cleared by retire, the rest by epoch bump',
  );
  assert.notEqual(t.poseLogEpoch, stampedEpoch, 'the epoch bump stales the survived stamp');
  const slots = [t.allocSlot(1), t.allocSlot(2), t.allocSlot(3), t.allocSlot(4)];
  assert.deepEqual(slots, [0, 1, 2, 3]);
  writePos(t, 3);
  const d = drainSlots(t);
  assert.equal(d.overflow, false);
  assert.deepEqual(d.out, [3], 'the stale stamp cannot suppress the replacement\'s first mark');
});

/**
 * Mirrors prepareStagedPublication's journal copy (coreSystem.js:292 capture(journal,'journal')):
 * scalar fields by value, typed columns freshly copied, so marks land on the copy until publish.
 */
function copiedJournalOf(journal) {
  return {
    ...journal,
    entityGen: new Uint32Array(journal.entityGen),
    entityBits: new Uint32Array(journal.entityBits),
    entityOcc: new Uint32Array(journal.entityOcc),
    ids: new Uint32Array(journal.ids),
  };
}

test('(g) fresh-id staged mark (no entities) then real-state mark same tick: spawn bits retained, occupant adopted', () => {
  const successor = { id: 7, occupantGeneration: 29 };
  const state = { entities: new Map() };
  beginDirtyTick(state, 70);
  const copiedJournal = copiedJournalOf(state.dirtyJournal);
  // Staged producer shape without entities: first mark on the copied journal stores occ 0.
  markDirty({ dirtyJournal: copiedJournal }, 7, DIRTY.MEMBERSHIP | DIRTY.POSE);
  Object.assign(state.dirtyJournal, copiedJournal); // staged publish writes the copied fields back
  state.entities.set(7, successor);
  markDirty(state, 7, DIRTY.POSE); // later same-tick real-state mark, POSE only
  assert.equal(
    isDirty(state, 7, DIRTY.MEMBERSHIP), true,
    'spawn MEMBERSHIP survives the real-state mark (pre-fix journal: false, replace-on-stored-0 lost it)',
  );
  assert.equal(isDirty(state, 7, DIRTY.MEMBERSHIP | DIRTY.POSE), true);
  assert.equal(ensureDirtyJournal(state).entityOcc[7], 29, 'stored 0 adopts the known incoming occupant');
  assert.equal(dirtyCount(state), 1);
  // The adopted occupant is the replace baseline: a later different occupant replaces, not ORs.
  state.entities.set(7, { id: 7, occupantGeneration: 31 });
  markDirty(state, 7, DIRTY.CARGO);
  assert.equal(isDirty(state, 7, DIRTY.CARGO), true);
  assert.equal(
    isDirty(state, 7, DIRTY.MEMBERSHIP | DIRTY.POSE), false,
    'replace fires from the adopted occupant (OR-without-adopt mutant: true)',
  );
  assert.equal(ensureDirtyJournal(state).entityOcc[7], 31);
});

test('(h) recycled-id staged spawn via fixed call-site shape replaces predecessor bits, no later mark needed', () => {
  const state = {
    entities: new Map([
      [7, { id: 7, occupantGeneration: 11 }],
      [9, { id: 9, occupantGeneration: 5 }],
    ]),
  };
  beginDirtyTick(state, 71);
  markDirty(state, 7, DIRTY.COMBAT | DIRTY.CARGO); // predecessor occupant 11
  markDirty(state, 9, DIRTY.POSE);
  const successor = { id: 7, occupantGeneration: 29 };
  const copiedJournal = copiedJournalOf(state.dirtyJournal);
  const copiedEntities = new Map(state.entities);
  copiedEntities.set(7, successor); // coreSystem.js:309 staged set, before the :312 mark
  // Fixed call site (coreSystem.js:312): the copied entities map is passed through, so
  // occupantOf on the copied-journal state sees the successor's occupant 29.
  markDirty({ dirtyJournal: copiedJournal, entities: copiedEntities }, 7, DIRTY.MEMBERSHIP | DIRTY.POSE);
  Object.assign(state.dirtyJournal, copiedJournal);
  state.entities.set(7, successor);
  // No later mark: predecessor bits must already be gone at the staged mark itself.
  assert.equal(isDirty(state, 7, DIRTY.MEMBERSHIP | DIRTY.POSE), true);
  assert.equal(
    isDirty(state, 7, DIRTY.COMBAT), false,
    'predecessor COMBAT must not leak (pre-fix call site without entities: true via OR; journal-only fix likewise)',
  );
  assert.equal(
    isDirty(state, 7, DIRTY.CARGO), false,
    'predecessor CARGO must not leak (pre-fix call site without entities: true via OR; journal-only fix likewise)',
  );
  assert.equal(ensureDirtyJournal(state).entityOcc[7], 29);
  assert.deepEqual(
    collectDirtyIds(state, DIRTY.MEMBERSHIP | DIRTY.POSE | DIRTY.COMBAT | DIRTY.CARGO), [7, 9],
    'replace keeps the predecessor packed position (preserved ordering)',
  );
});

test('(i) mapless incoming occ=0 against known stored occupant ORs bits and keeps the occupant', () => {
  const state = { entities: new Map([[7, { id: 7, occupantGeneration: 29 }]]) };
  beginDirtyTick(state, 72);
  markDirty(state, 7, DIRTY.POSE); // stored occ 29
  markDirty({ dirtyJournal: state.dirtyJournal }, 7, DIRTY.COMBAT); // no entities -> incoming occ 0
  assert.equal(
    isDirty(state, 7, DIRTY.POSE | DIRTY.COMBAT), true,
    'incoming 0 ORs, never replaces (replace-on-any-mismatch mutant: POSE false; pre-fix journal also true)',
  );
  assert.equal(ensureDirtyJournal(state).entityOcc[7], 29, 'known stored occupant kept');
  markDirty(state, 7, DIRTY.CARGO); // same known occupant: plain OR
  assert.equal(isDirty(state, 7, DIRTY.POSE | DIRTY.COMBAT | DIRTY.CARGO), true);
  assert.equal(ensureDirtyJournal(state).entityOcc[7], 29);
  assert.equal(dirtyCount(state), 1);
});

test('(j) entityOcc survives growColumns: a post-growth new occupant replaces, not adopts+ORs', () => {
  const state = { entities: new Map([[3, { id: 3, occupantGeneration: 11 }]]) };
  beginDirtyTick(state, 73);
  markDirty(state, 3, DIRTY.POSE); // stored occ 11
  assert.equal(ensureDirtyJournal(state).entityOcc[3], 11, 'pre-growth occupant is recorded');
  markDirty(state, 5000, DIRTY.COMBAT); // forces growColumns past 64 -> 8192
  assert.ok(ensureDirtyJournal(state).capacity >= 5001, 'growth actually happened');
  state.entities.set(3, { id: 3, occupantGeneration: 29 });
  markDirty(state, 3, DIRTY.MEMBERSHIP);
  assert.equal(
    isDirty(state, 3, DIRTY.POSE), false,
    'new occupant replaces across the growth (growColumns zeroing entityOcc mutant: stored 0 falls to adopt+OR, POSE leaks)',
  );
  assert.equal(isDirty(state, 3, DIRTY.MEMBERSHIP), true);
  assert.equal(ensureDirtyJournal(state).entityOcc[3], 29);
});
