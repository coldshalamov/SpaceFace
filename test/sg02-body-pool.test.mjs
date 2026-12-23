import assert from 'node:assert/strict';
import test from 'node:test';

import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

const DT = 1 / 60;

// Spec-keyed retired-body pool + per-sync WASM mint/remove budgets. The pool keeps kill-wave
// retire/mint pairs off Rapier's createRigidBody/createCollider path; the budgets bound the
// WASM work that cannot be pooled, deferring the rest to later sync passes.

function debris(id, { type = 'wreck', shape = 'ball', material = 'debris', mass = 24, radius = 5, x = 0, z = 0 } = {}) {
  return {
    id,
    type,
    alive: true,
    collides: true,
    radius,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    flags: {},
    data: {},
    physicsBody: {
      schemaVersion: 1,
      radius,
      mass,
      inertiaY: mass * radius * radius,
      shape,
      dynamic: true,
      ccd: false,
      material,
      revision: 0,
    },
  };
}

function pooledCount(owner) {
  return [...owner._retiredBodyPool.values()].flat().length;
}

test('a retired debris body is disabled, pooled, and reused by a same-contract mint', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const a = debris(1, { x: 100 }), b = debris(2, { x: 300 });
    owner.syncFromEntities([a, b]);
    const bodyA = owner.records.get(1).body;
    a.alive = false;
    owner.syncFromEntities([b]);
    assert.equal(pooledCount(owner), 1, 'the dead wreck retired into the pool instead of freeing');
    assert.equal(owner.world.getRigidBody(bodyA.handle), bodyA, 'the WASM body still exists');
    assert.equal(bodyA.isEnabled(), false, 'a pooled body is disabled — no broad phase, no solver');
    const c = debris(3, { x: 900 });
    owner.syncFromEntities([b, c]);
    assert.equal(owner.records.get(3).body, bodyA, 'a same-contract mint reused the retired body');
    assert.equal(bodyA.isEnabled(), true, 'the reused body is enabled again');
    assert.equal(owner._retiredBodyPool.size, 0, 'the drained bucket was removed');
    owner.step(DT);
    assert.equal(owner.records.get(3).body.isValid(), true, 'the reused body steps normally');
  } finally { owner.dispose(); }
});

// Rapier keeps solving a disabled body's contacts, and still starts new ones where it lay, so
// switching a dead body off left an invisible wall. These two fly a live body through it.
const mover = (id, z, vz) => {
  const body = debris(id, { mass: 10, z });
  body.vel.z = vz;
  return body;
};

test('a body that dies against a moving one takes no more of its speed', async () => {
  for (const layered of [false, true]) {
    const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
    try {
      const wreck = debris(1), live = mover(2, -14, 100);
      owner.syncFromEntities([wreck, live]);
      for (let i = 0; i < 10 && live.vel.z > 95; i++) owner.step(DT);
      assert.ok(live.vel.z < 60, `they met (${live.vel.z})`);
      wreck.alive = false;
      // The wave path retires at the death itself; a plain sync finds the body gone.
      if (layered) assert.equal(owner.retireEntity(wreck), true);
      owner.syncFromEntities([live]);
      const given = live.vel.z + 60;
      assert.equal(owner.applyImpulse({ entityId: 2, impulse: { x: 0, z: 60 * 10 } }), true);
      for (let i = 0; i < 6; i++) {
        owner.step(DT);
        assert.ok(live.vel.z > given - 1, `step ${i + 1} after the death: ${live.vel.z} of ${given}`);
      }
    } finally { owner.dispose(); }
  }
});

test('nothing is left to hit where pooled bodies died, and a reused one is solid at its new place', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    // Two that touch as they die, so parking them cannot leave them solving against each other.
    const pair = [debris(1), debris(2, { z: 9.9 })];
    owner.syncFromEntities(pair);
    owner.step(DT);
    const bodies = pair.map(e => owner.records.get(e.id).body);
    for (const e of pair) e.alive = false;
    owner.syncFromEntities([]);
    assert.equal(pooledCount(owner), 2);
    for (let i = 0; i < 10; i++) owner.step(DT);

    const live = mover(3, -60, 200);
    live.physicsBody.radius = live.radius = 9; // another bucket, so it takes neither pooled body
    owner.syncFromEntities([live]);
    for (let i = 0; i < 30; i++) owner.step(DT);
    assert.ok(live.pos.z > 35, `it flew past where they died (${live.pos.z})`);
    assert.ok(live.vel.z > 199, `and lost nothing to them (${live.vel.z})`);

    const next = debris(4, { z: live.pos.z + 30 });
    const authored = next.pos.z;
    owner.syncFromEntities([live, next]);
    const reused = owner.records.get(4).body;
    assert.ok(bodies.includes(reused), 'the new wreck took a pooled body');
    assert.deepEqual([next.pos.x, next.pos.z], [0, authored]);
    const at = reused.translation();
    assert.deepEqual([at.x, at.y, Math.fround(authored)], [0, 0, at.z], 'at its own place, in the plane');
    for (let i = 0; i < 10; i++) owner.step(DT);
    assert.ok(next.vel.z > 40 && live.vel.z < 150, `and is hit like any other (${next.vel.z}, ${live.vel.z})`);
  } finally { owner.dispose(); }
});

test('a different collider contract never reuses a pooled body', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const a = debris(1, { x: 100, radius: 5 });
    owner.syncFromEntities([a]);
    const bodyA = owner.records.get(1).body;
    a.alive = false;
    owner.syncFromEntities([]);
    assert.equal(pooledCount(owner), 1);
    // Same shape family but a different material contract lands in a different bucket.
    const c = debris(3, { x: 900, radius: 5, material: 'rock' });
    owner.syncFromEntities([c]);
    assert.notEqual(owner.records.get(3).body, bodyA, 'rock must not reuse the debris body');
    assert.equal(pooledCount(owner), 1, 'the debris body stays pooled');
  } finally { owner.dispose(); }
});

test('distinct retired contracts share a capacity and overflow uses budgeted disposal', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const capacity = 256;
    const entities = Array.from({ length: capacity + 10 }, (_, i) => debris(i + 1, {
      radius: 5 + i, x: i * 600,
    }));
    owner.syncFromEntities(entities);
    const firstBody = owner.records.get(entities[0].id).body;
    const overflow = entities.slice(capacity).map(entity => owner.records.get(entity.id).body);
    for (const entity of entities) entity.alive = false;
    owner.syncFromEntityLayers([], [], 1);

    assert.equal(pooledCount(owner), capacity);
    assert.equal(owner._retiredBodyPool.size, capacity, 'each retained body has a distinct contract');
    assert.equal(owner._retiredBodyPoolSize, capacity);
    assert.equal(owner.records.size, 0);
    assert.equal(owner.dynamicRecords.size, 0);
    assert.equal(owner._colliderOwners.size, 0);
    assert.equal(owner._retiredBodiesPendingDisposal.size, 2, 'only eight overflow bodies were freed this pass');
    for (const body of overflow.slice(0, 8)) assert.ok(owner.world.getRigidBody(body.handle) !== body);
    for (const body of overflow.slice(8)) assert.equal(body.isEnabled(), false);

    const reused = debris(1001, { radius: entities[0].radius });
    const replacement = debris(1002, { radius: 300, x: 700 });
    owner.syncFromEntityLayers([], [reused, replacement], 1);
    assert.ok(owner.records.get(reused.id).body === firstBody);
    assert.equal(owner._retiredBodiesPendingDisposal.size, 0);
    for (const body of overflow.slice(8)) assert.ok(owner.world.getRigidBody(body.handle) !== body);
    assert.equal(owner._retiredBodyPool.size, capacity - 1);
    assert.equal(owner._retiredBodyPoolSize, capacity - 1);
    replacement.alive = false;
    assert.equal(owner.retireEntity(replacement), true);
    assert.equal(owner._retiredBodyPoolSize, capacity, 'reuse leaves room for a different contract');

    const required = Array.from({ length: 13 }, (_, i) => debris(2000 + i, { x: 200000 + i * 1000, radius: 400 + i }));
    owner.syncFromEntityLayers([], [reused, ...required], 1, null, { requireDynamicMints: true });
    for (const entity of required) assert.ok(owner.records.has(entity.id), 'required live bodies mint in the same step');

    reused.alive = false;
    assert.equal(owner.retireEntity(reused), true);
    assert.equal(owner._retiredBodiesPendingDisposal.size, 1);
    owner.rebuildWorldFromEntities([]);
    assert.equal(owner._retiredBodyPool.size, 0);
    assert.equal(owner._retiredBodyPoolSize, 0);
    assert.equal(owner._retiredBodiesPendingDisposal.size, 0);
  } finally { owner.dispose(); }
});

test('failed reuse frees the disabled pool slot and removes the native body', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const original = debris(1);
    owner.syncFromEntities([original]);
    const body = owner.records.get(original.id).body;
    original.alive = false;
    owner.syncFromEntities([]);
    owner._conformPooledBody = () => { throw new Error('injected pooled body conformance failure'); };
    owner.syncFromEntities([debris(2)]);
    assert.equal(owner._pendingNativeRebuilds.has(2), true);
    assert.equal(owner._retiredBodyPool.size, 0);
    assert.equal(owner._retiredBodyPoolSize, 0);
    assert.ok(owner.world.getRigidBody(body.handle) !== body);
  } finally { owner.dispose(); }
});

test('budgeted layered sync defers excess mints and retries them on later passes', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const entities = [];
    for (let i = 0; i < 20; i++) entities.push(debris(i + 1, { x: 200 + i * 60 }));
    owner.syncFromEntityLayers([], entities, 1, null);
    assert.equal(owner.records.size, 12, 'SG02_SYNC_NATIVE_MINT_BUDGET caps fresh WASM mints at 12 per pass');
    const pending = entities[15];
    assert.equal(owner.records.has(pending.id), false, 'the 16th mint is deferred, not dropped');
    owner.syncFromEntityLayers([], entities, 1, null);
    assert.equal(owner.records.size, 20, 'the deferred mints drain on the next pass');
  } finally { owner.dispose(); }
});

test('an impulse aimed at a deferred mint parks on the entity queue and lands on arrival', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: DT });
  try {
    const entities = [];
    for (let i = 0; i < 20; i++) entities.push(debris(i + 1, { x: 200 + i * 60 }));
    owner.syncFromEntityLayers([], entities, 1, null);
    const pending = entities[15];
    assert.equal(owner.records.has(pending.id), false);
    // Before the budget fix this returned false and the hit was lost forever; now it rides
    // the entity's own command queue and applies the first step after the body lands.
    assert.equal(owner.applyImpulse({ entityId: pending.id, impulse: { x: 120, z: 0 } }), true);
    let passes = 0;
    while (!owner.records.has(pending.id) && passes++ < 4) {
      owner.syncFromEntityLayers([], entities, 1, null);
    }
    assert.equal(owner.records.has(pending.id), true);
    owner.step(DT);
    assert.ok(pending.vel.x > 0.1, `the parked impulse moved the body once minted (vel.x=${pending.vel.x})`);
  } finally { owner.dispose(); }
});
