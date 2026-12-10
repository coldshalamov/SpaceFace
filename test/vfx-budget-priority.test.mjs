// fh2-feel-verbs-godmode-readability — at a full contact-spark budget a thrown-body
// consequence always wins the seat, and low graze/bolt-bounce sparks merge per
// 20 px cell instead of flooding slots. Exercised through CombatContactVfx.emit,
// the surface vfx.js _emitCombatContact calls on the ordinary route.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CombatContactVfx } from '../src/render/vfx/combatContactVfx.js';
import {
  CONTACT_VFX_MERGE_MAX_PRIORITY, CONTACT_VFX_PRIORITY, SPARK_MERGE_CELL_PIXELS,
  contactVfxPriority, sparkMergeCellKey,
} from '../src/render/vfx/vfxBudget.js';

function harness(capacity = 24) {
  const scene = new THREE.Scene(), root = new THREE.Group();
  root.userData.visualBounds = { center: [0, 1, 0], size: [20, 8, 12] }; scene.add(root);
  const body = { id: 1, type: 'ship', alive: true, pos: { x: 20, z: 10 }, radius: 10, rot: 0, data: {} };
  const state = { simTime: 0, tick: 0, settings: { video: {} }, entities: new Map([[1, body]]), render: { scene, meshes: new Map([[1, root]]) } };
  const pool = new CombatContactVfx(scene, { capacity });
  const emit = (kind, t, x, z, tick) => {
    state.simTime = t; state.tick = tick;
    return pool.emit(kind, {
      targetId: 1, otherId: 2, tick, pos: { x, z }, normal: { x: -1, z: 0 },
      feelDeltaV: 34, deltaV: 18, incoming: { x: -90, z: 35 }, outgoing: { x: 90, z: 35 },
      subsystemId: 'drive',
    }, state);
  };
  return { pool, emit, state };
}
const live = (pool) => pool.slots.filter((s) => s.alive);

test('priority order: thrown-body consequence outranks subsystem, graze and bolt bounce', () => {
  assert.ok(CONTACT_VFX_PRIORITY.consequence > CONTACT_VFX_PRIORITY['subsystem.disabled']);
  assert.ok(CONTACT_VFX_PRIORITY['subsystem.disabled'] > CONTACT_VFX_PRIORITY['subsystem.restored']);
  assert.ok(CONTACT_VFX_PRIORITY['subsystem.restored'] > CONTACT_VFX_PRIORITY.contact);
  assert.ok(CONTACT_VFX_PRIORITY.contact > CONTACT_VFX_PRIORITY.bank);
  assert.equal(CONTACT_VFX_PRIORITY.bank, CONTACT_VFX_PRIORITY.mirror, 'both bolt-bounce legs are the lowest class');
  assert.equal(contactVfxPriority('no-such-kind'), CONTACT_VFX_PRIORITY.contact, 'an unknown kind never outranks a graze');
  assert.equal(SPARK_MERGE_CELL_PIXELS, 20);
  assert.ok(CONTACT_VFX_MERGE_MAX_PRIORITY >= CONTACT_VFX_PRIORITY.contact);
  assert.ok(CONTACT_VFX_MERGE_MAX_PRIORITY < CONTACT_VFX_PRIORITY['subsystem.restored'], 'only graze/bolt sparks merge');
  assert.equal(sparkMergeCellKey(30.2, 10.2, 2.7), sparkMergeCellKey(30.9, 10.6, 2.7), 'nearby points share a cell');
  assert.notEqual(sparkMergeCellKey(30.2, 10.4, 2.7), sparkMergeCellKey(300, 10.4, 2.7), 'far points do not');
});

test('under a full budget a consequence evicts the lowest seat; a refused seat returns false', () => {
  const h = harness(3);
  assert.equal(h.emit('bank', 0, 30, 10, 1), true);
  assert.equal(h.emit('mirror', 0.01, 300, 10, 2), true);
  assert.equal(h.emit('contact', 0.02, 600, 10, 3), true);
  assert.equal(h.pool.live, 3);
  // Pool full of low seats: the thrown-body consequence takes the bolt-bounce seat.
  assert.equal(h.emit('consequence', 0.03, 900, 10, 4), true);
  assert.equal(h.pool.live, 3, 'eviction reuses a seat, live count stays at capacity');
  assert.deepEqual(live(h.pool).map((s) => s.kind).sort(), ['consequence', 'contact', 'mirror']);
  assert.equal(live(h.pool).find((s) => s.kind === 'consequence').x, 900);
  // A bolt-bounce spark now has nowhere to go and no cell to merge into: refused.
  assert.equal(h.emit('bank', 0.04, 1200, 10, 5), false);
  assert.equal(h.pool.live, 3);
  assert.ok(!live(h.pool).some((s) => s.x === 1200), 'the refused spark drew nothing');
  h.pool.dispose();
});

test('eviction among equal priorities takes the oldest seat', () => {
  const h = harness(3);
  h.emit('bank', 0, 30, 10, 1); h.emit('bank', 0.01, 300, 10, 2); h.emit('bank', 0.02, 600, 10, 3);
  assert.equal(h.emit('contact', 0.03, 900, 10, 4), true);
  assert.deepEqual(live(h.pool).map((s) => s.x).sort((a, b) => a - b), [300, 600, 900],
    'the oldest bank seat (x=30) was evicted, never the fresh ones');
  h.pool.dispose();
});

test('low sparks merge per cell under a full budget: seat refreshed, no new slot', () => {
  const h = harness(2);
  h.emit('contact', 0, 30, 10, 1);
  h.emit('consequence', 0.01, 600, 10, 2);
  assert.equal(h.pool.live, 2);
  const seat = live(h.pool).find((s) => s.kind === 'contact');
  // Same 20 px cell (default chase distance, no camera in state): folds into the seat.
  assert.equal(h.emit('contact', 0.05, 30.4, 10.2, 3), true);
  assert.equal(h.pool.live, 2, 'merge took no fresh slot');
  assert.equal(seat.born, 0.05, 'merged seat lives from the latest spark');
  assert.equal(seat.x, 30.4, 'merged seat sits on the latest spark');
  // A low spark in a far cell cannot merge, and cannot outrank the consequence seat.
  assert.equal(h.emit('contact', 0.06, 1200, 10, 4), false);
  assert.equal(h.pool.live, 2);
  h.pool.dispose();
});

test('below a full budget nothing merges or evicts: every seat draws as before', () => {
  const h = harness(24);
  h.emit('contact', 0, 30, 10, 1);
  h.emit('bank', 0.01, 30.4, 10.2, 2);
  h.emit('mirror', 0.02, 30.6, 10.3, 3);
  assert.equal(h.pool.live, 3, 'free slots mean three separate seats, even in one cell');
  assert.deepEqual(live(h.pool).map((s) => s.kind), ['contact', 'bank', 'mirror']);
  h.pool.dispose();
});

test('a subsystem seat is never merged away by graze sparks', () => {
  const h = harness(2);
  h.emit('subsystem.disabled', 0, 30, 10, 1);
  h.emit('consequence', 0.01, 600, 10, 2);
  // Same cell, low priority: the subsystem seat is above the merge class and a
  // graze cannot evict either seat (consequence 4, subsystem 3 > contact 1).
  assert.equal(h.emit('contact', 0.02, 30.4, 10.2, 3), false);
  assert.deepEqual(live(h.pool).map((s) => s.kind).sort(), ['consequence', 'subsystem.disabled']);
  h.pool.dispose();
});
