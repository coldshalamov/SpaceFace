import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearPhysicsAuthority,
  ensurePhysicsBodySpec,
  measureThrusterAuthority,
  resolvePhysicsBodySpec,
  syncDerivedPhysicsMass,
  writePhysicsControl, writeOwnedPhysicsControl, cancelOwnedPhysicsControl, writePhysicsBodyResponse,
  queuePhysicsImpulse, consumePhysicsCommand, queueProjectileContinuation, consumeProjectileContinuation,
  watchSleepingCommands,
} from '../src/core/physicsAuthority.js';

function ship(overrides = {}) {
  return {
    id: 1,
    type: 'ship',
    radius: 8,
    mass: 20,
    ...overrides,
  };
}

test('normalized physics bodies and resolved specs are identity-stable while unchanged', () => {
  const entity = ship();
  const body = ensurePhysicsBodySpec(entity);
  assert.equal(ensurePhysicsBodySpec(entity), body,
    'hot-path normalization must not replace an already-normalized body');

  const resolved = resolvePhysicsBodySpec(entity);
  assert.equal(resolvePhysicsBodySpec(entity), resolved,
    'physics synchronization must reuse an unchanged resolved spec');

  const authority = measureThrusterAuthority(entity);
  assert.equal(measureThrusterAuthority(entity), authority,
    'unchanged body identity and revision must preserve measured thruster authority');
});

test('a native drain takes the exact control, impulses and bounce once, even after sleep and recycling', () => {
  const entity = ship({ occupantGeneration: 1 });
  const wakes = new Set(), native = {};
  const turn = { velocity: { x: 23, z: -5 }, yaw: 0 };
  watchSleepingCommands(entity, wakes);
  const stale = writeOwnedPhysicsControl(entity);
  writePhysicsControl(entity);
  assert.equal(cancelOwnedPhysicsControl(entity, stale), false);
  const receipt = writeOwnedPhysicsControl(entity, { mode: 'turn' });
  queuePhysicsImpulse(entity, { x: 4 });
  writePhysicsBodyResponse(entity, { massScale: 2 });
  queueProjectileContinuation(entity, turn);
  assert.ok(wakes.has(entity));
  const cmd = consumePhysicsCommand(entity, native);
  assert.equal(native.receipt, receipt);
  assert.equal(cmd.control.mode, 'turn');
  assert.equal(cmd.impulses[0].x, 4);
  assert.equal(cmd.bodyResponse.massScale, 2);
  assert.deepEqual(native.continuation.velocity, turn.velocity);
  assert.equal(consumePhysicsCommand(entity, native), null);
  assert.deepEqual(native, { continuation: null, receipt: null });
  assert.equal(consumeProjectileContinuation(entity), null);
  const cancelled = writeOwnedPhysicsControl(entity);
  assert.equal(cancelOwnedPhysicsControl(entity, cancelled), true);
  queueProjectileContinuation(entity, turn);
  assert.equal(consumePhysicsCommand(entity), cmd);
  assert.ok(!cmd.control && !cmd.bodyResponse && !cmd.impulses.length);
  assert.deepEqual(consumeProjectileContinuation(entity).velocity, turn.velocity);
  writeOwnedPhysicsControl(entity);
  queueProjectileContinuation(entity, turn);
  entity.occupantGeneration++;
  assert.equal(consumePhysicsCommand(entity, native), null);
  assert.deepEqual(native, { continuation: null, receipt: null });
});

test('body replacement and revision changes invalidate only the affected caches', () => {
  const entity = ship();
  const firstBody = ensurePhysicsBodySpec(entity);
  const firstResolved = resolvePhysicsBodySpec(entity);

  entity.physicsBody = { ...firstBody, radius: 12, revision: firstBody.revision + 1 };
  const replacement = ensurePhysicsBodySpec(entity);
  assert.notEqual(replacement, firstBody);
  assert.equal(replacement.radius, 12);
  assert.notEqual(resolvePhysicsBodySpec(entity), firstResolved);

  const beforeMassSync = resolvePhysicsBodySpec(entity);
  assert.equal(syncDerivedPhysicsMass(entity, 30, 900), replacement,
    'derived mass updates preserve the normalized authoring record');
  const afterMassSync = resolvePhysicsBodySpec(entity);
  assert.notEqual(afterMassSync, beforeMassSync,
    'revision changes must invalidate the resolved physics spec');
  assert.equal(afterMassSync.mass, 30);
  assert.equal(afterMassSync.inertiaY, 900);

  clearPhysicsAuthority(entity);
  assert.notEqual(ensurePhysicsBodySpec(entity), replacement,
    'explicit authority cleanup must invalidate normalization identity');
});
