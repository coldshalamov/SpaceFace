// fh2-feel-verbs-godmode-readability — at a full contact-spark budget a thrown-body
// consequence always wins the seat, and low graze/bolt-bounce sparks merge per
// 20 px cell instead of flooding slots. Exercised through CombatContactVfx.emit,
// the surface vfx.js _emitCombatContact calls on the ordinary route.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CombatContactVfx } from '../src/render/vfx/combatContactVfx.js';
import {
  CONTACT_VFX_MERGE_MAX_PRIORITY, CONTACT_VFX_PRIORITY, SPARK_MERGE_CELL_PIXELS, VFX_BUDGET,
  contactVfxPriority, sparkMergeCellKey,
} from '../src/render/vfx/vfxBudget.js';

import {
  commitInstancedSpriteBuckets, createInstancedSpriteBuckets, resetInstancedSpriteBuckets,
  writeInstancedSprite, writeInstancedSpriteFields,
} from '../src/render/combat/instancedSpritePool.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';

// Sprite buckets and the particle pool on one scene, seen by a lens 100 wu up over 400 x 200 wu.
function coverHarness(coverBudget) {
  const scene = new THREE.Scene(), tex = new THREE.Texture();
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const buckets = createInstancedSpriteBuckets(scene, 128, tex, tex, tex, tex);
  const pool = createGpuParticlePool(scene, { smokeSheet: sheet, coverBudget });
  const camera = new THREE.PerspectiveCamera(90, 2, 0.1, 2000);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  pool.families.shard.mesh.onBeforeRender({ getCurrentViewport: (out) => out.set(0, 0, 1600, 800) }, scene, camera);
  pool.setCoverFrame(4, 1600 * 800);
  const write = (kind, seed, size = 20, x = 25, z = 25, priority = undefined) => writeInstancedSpriteFields(
    buckets, kind, x, 0, z, size, size, size, 0, 1, 1, 1, 0.5, 0.2, seed, 0, priority);
  return { scene, buckets, pool, write, dispose: () => { pool.dispose(); sheet.dispose(); tex.dispose(); } };
}
const seedOf = (i) => (i * 0.618033988749895) % 1;

test('sprite smoke is trimmed where it stacks, and the same clouds stay shown frame after frame', () => {
  const h = coverHarness(1.5);
  const frame = (order) => {
    resetInstancedSpriteBuckets(h.buckets);
    const shown = new Set(order.filter((i) => h.write('smoke', seedOf(i))));
    commitInstancedSpriteBuckets(h.buckets);
    return shown;
  };
  const order = Array.from({ length: 40 }, (_, i) => i + 1);
  const first = frame(order);
  assert.ok(first.size >= 8 && first.size < 40, `the pile is trimmed, not emptied: ${first.size}`);
  // Depth sorting rewrites the order every frame. It must not trade one cloud for another.
  for (const next of [order.slice().reverse(), order, order.slice(20).concat(order.slice(0, 20))]) {
    assert.deepEqual([...frame(next)].sort((a, b) => a - b), [...first].sort((a, b) => a - b));
  }
  h.dispose();
});

test('contact rings draw at full saturation and every emitter sees the same crowded cell', () => {
  const h = coverHarness(1.5);
  const puff = () => h.pool.spawnPuff(25, 0, 25, 0, 0, 1, 24, 24, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0.5);
  resetInstancedSpriteBuckets(h.buckets);
  for (let i = 1; i <= 40; i++) h.write('smoke', seedOf(i));
  const dropped = h.buckets.budgetDropped;
  assert.ok(dropped > 0);
  for (let i = 41; i <= 46; i++) assert.equal(h.write(true, seedOf(i)), true, 'a contact ring is never refused');
  assert.equal(h.buckets.budgetDropped, dropped);
  assert.equal(puff(), -1, 'pool smoke cannot pile onto a cell the sprites already filled');
  assert.equal(h.pool.coverTotal(), 0, 'the sprite charge is not copied into the pool');

  // Next frame the sprites are gone: their account restarts and the cell is free.
  resetInstancedSpriteBuckets(h.buckets);
  assert.equal(h.pool.ledger.total(), 0);
  assert.notEqual(puff(), -1);
  h.dispose();
});

test('with no cover budget the sprite buckets draw everything they are given', () => {
  const h = coverHarness(0);
  resetInstancedSpriteBuckets(h.buckets);
  for (let i = 1; i <= 60; i++) assert.equal(h.write('smoke', seedOf(i), 40), true);
  assert.equal(h.buckets.budgetDropped, 0);
  h.dispose();
});

test('a promoted fire sprite never meets a bucket count its ordinary neighbours are spared', () => {
  const h = coverHarness(1.5);
  h.buckets.budgetActive = true;
  resetInstancedSpriteBuckets(h.buckets);
  const cap = VFX_BUDGET.spriteBucketCaps.combustion;
  for (let i = 1; i <= cap + 2; i++) assert.equal(h.write('combustion', seedOf(i), 2), true);
  assert.equal(h.write('combustion', seedOf(cap + 3), 2, 25, 25, 1), true);
  // The count still guards the lanes cover never refuses, whatever the priority.
  const ringCap = VFX_BUDGET.spriteBucketCaps.ring;
  for (let i = 1; i <= ringCap; i++) assert.equal(h.write(true, seedOf(100 + i), 2), true);
  assert.equal(h.write(true, seedOf(200), 2, 25, 25, 1), false);
  h.dispose();
});

test('the object writer forwards a sprite priority, and one without it stays ordinary', () => {
  const h = coverHarness(1.5);
  resetInstancedSpriteBuckets(h.buckets);
  let i = 1;
  while (i < 100 && h.write('combustion', seedOf(i))) i++;
  assert.ok(i > 1 && i < 100, 'the cell fills before the bucket does');
  const sprite = { x: 25, y: 0, z: 25, scale: 20, roll: 0, r: 1, g: 1, b: 1, opacity: 0.5, phase: 0.2 };
  assert.equal(writeInstancedSprite(h.buckets, 'combustion', { ...sprite, seed: seedOf(101) }), false);
  assert.equal(writeInstancedSprite(h.buckets, 'combustion', { ...sprite, seed: seedOf(102), admissionPriority: 1 }), true);
  h.dispose();
});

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
