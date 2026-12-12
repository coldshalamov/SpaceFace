// Bind on change (doc 23 T3): a spawn batch arms the renderer's mesh reconcile only when a
// spawned entity could need a body from it. Missing a real spawn would leave a ship without a
// body until the residency poll found it, so every unknown reads as "arm".
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnBatchNeedsMeshReconcile, spawnedEntityOwesNoMesh } from '../src/render/spawnReconcileGate.js';
import { projectileSkipsVisualFactoryMesh } from '../src/render/weapons/recipes.js';

const cardBolt = (id) => ({ id, type: 'projectile', alive: true, data: { card: true, weaponId: 'w' } });
const meshBolt = (id) => ({ id, type: 'projectile', alive: true, data: { card: false, weaponId: 'w' } });
const skips = (entity) => entity.data.card === true;
const stateOf = (...list) => ({ entities: new Map(list.map((e) => [e.id, e])) });

test('a batch of shot-card bolts does not arm the reconcile', () => {
  const a = cardBolt(1); const b = cardBolt(2);
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(a, b), { receipts: [{ id: 1 }, { id: 2 }], count: 2 }, skips), false);
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(), { receipts: [{ id: 1, entity: a }] }, skips), false, 'a receipt may carry the entity');
});

test('one ship, rock, pickup or bodied projectile in the batch arms it', () => {
  for (const spawned of [
    { id: 9, type: 'ship', alive: true }, { id: 9, type: 'asteroid', alive: true },
    { id: 9, type: 'pickup', alive: true }, { id: 9, type: 'drone', alive: true }, meshBolt(9),
  ]) {
    const bolt = cardBolt(1);
    assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt, spawned), { receipts: [{ id: 1 }, { id: 9 }] }, skips), true, spawned.type);
  }
});

test('entities that can never get a body do not arm it', () => {
  assert.equal(spawnedEntityOwesNoMesh({ id: 1, type: 'ship', _noMesh: true }, skips), true);
  assert.equal(spawnedEntityOwesNoMesh({ id: 1, type: 'ship', alive: false }, skips), true, 'died inside the window');
  assert.equal(spawnedEntityOwesNoMesh({ id: 1, type: 'ship', alive: true }, skips), false);
  assert.equal(spawnedEntityOwesNoMesh(null, skips), false);
});

test('a projectile that does not name its weapon arms it', () => {
  const anon = { id: 1, type: 'projectile', alive: true, data: { card: true } };
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(anon), { receipts: [{ id: 1 }] }, skips), true);
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf({ id: 1, type: 'projectile', alive: true }), { receipts: [{ id: 1 }] }, skips), true);
});

test('the live entity table outranks the copy a receipt carries', () => {
  const live = { id: 1, type: 'ship', alive: true };
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(live), { receipts: [{ id: 1, entity: cardBolt(1) }] }, skips), true);
});

test('anything unreadable arms it', () => {
  const bolt = cardBolt(1);
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt), undefined, skips), true, 'no payload');
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt), {}, skips), true, 'no receipt list');
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt), { receipts: [] }, skips), true, 'empty list');
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt), { receipts: [{ id: 1 }, null] }, skips), true, 'a hole in the list');
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(bolt), { receipts: [{ id: 77 }] }, skips), true, 'an id the mirror does not know');
  assert.equal(spawnBatchNeedsMeshReconcile(null, { receipts: [{ id: 1 }] }, skips), true, 'no state');
});

test('the default rule is the build queue\'s own: energy-card weapons are mesh-less', () => {
  const pulse = { id: 1, type: 'projectile', alive: true, data: { weaponId: 'pulse_laser' } };
  const verdict = projectileSkipsVisualFactoryMesh(pulse);
  assert.equal(spawnBatchNeedsMeshReconcile(stateOf(pulse), { receipts: [{ id: 1 }] }), !verdict);
});

test('an unresolved receipt still admits later hulls in the same mixed burst', () => {
  const a = { id: 2, type: 'ship' }, b = { id: 4, type: 'ship' };
  const state = stateOf(cardBolt(1), a, cardBolt(3), b);
  const seen = [];
  const admit = body => { seen.push(body.id); return true; };
  const burst = { receipts: [1, 2, 3, 4].map(id => ({ id })) };
  assert.equal(spawnBatchNeedsMeshReconcile(state, burst, skips, admit), false);
  burst.receipts.unshift({ id: 0 });
  assert.equal(spawnBatchNeedsMeshReconcile(state, burst, skips, admit), true);
  assert.deepEqual(seen, [2, 4, 2, 4]);
});
