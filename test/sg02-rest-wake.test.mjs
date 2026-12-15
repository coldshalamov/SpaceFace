import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02CombatPhysicsPort, createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../src/core/physicsAuthority.js';
import { markFieldRockAtRest } from '../src/systems/spawnClearance.js';

const dt = 1 / 60;
const summary = { detailedDiagnostics: false };

function ore(id, x = id * 40) {
  return markFieldRockAtRest({
    id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 4, mass: 80,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    flags: {}, data: { fieldId: 'ore' },
    physicsBody: { schemaVersion: 1, radius: 4, mass: 80, dynamic: true, ccd: true, revision: 0 },
  });
}

function sync(owner, bodies) {
  owner.syncFromEntityLayers([], bodies, 1, null, { budgetMints: false });
}

test('resting ore stays queryable and wakes on the contact solve even without impact events', async () => {
  const owner = await createSg02DynamicBodyOwner({ captureContactImpacts: false });
  try {
    const a = ore(1, 0), b = ore(2, 15);
    sync(owner, [a, b]);
    assert.equal(owner.step(dt, 0, summary).dynamicSleeping, 2);
    const target = owner.records.get(b.id);
    const collider = owner.world.projectPoint({ x: 15, y: 0, z: 0 }, true).collider;
    assert.equal(collider, target.collider);
    const port = createSg02CombatPhysicsPort(owner);
    assert.ok(port.applyImpulse({ entityId: a.id, impulse: { x: a.mass * 90, z: 0 } }));
    for (let tick = 1; tick <= 10 && target.body.isSleeping(); tick++) owner.step(dt, tick, summary);
    assert.equal(target.body.isSleeping(), false);
    assert.equal(target._postStepReadTick, owner.tick);
    assert.equal(b.physicsSleeping, false);
    // The prediction margin can wake both islands before first compression.
    for (let i = 0; i < 5 && target.body.linvel().x === 0; i++) owner.step(dt, owner.tick, summary);
    assert.equal(b.vel.x, target.body.linvel().x);
    assert.equal(b.pos.x, target.body.translation().x);
    assert.ok(b.vel.x > 0);
  } finally { owner.dispose(); }
});

test('a sharp kick from rest enables the normal CCD gate for that very solve', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const body = ore(1);
    sync(owner, [body]);
    owner.step(dt, 0, summary);
    const rec = owner.records.get(body.id);
    assert.equal(body.physicsSleeping, true);
    queuePhysicsImpulse(body, { x: body.mass * 400, z: 0 });
    owner.step(dt, 1, summary);
    assert.equal(rec.body.isCcdEnabled(), true);
    assert.ok(body.vel.x > 390);
  } finally { owner.dispose(); }
});

test('sparse input and output follow native order across bit 31, table growth and row reuse', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const bodies = Array.from({ length: 70 }, (_, i) => ore(i));
    sync(owner, bodies);
    owner.step(dt, 0, summary);
    const removed = bodies.splice(2, 1)[0];
    queuePhysicsImpulse(removed, { x: 2000, z: 0 });
    sync(owner, bodies);
    const replacement = ore(102);
    bodies.unshift(replacement);
    sync(owner, bodies);
    assert.equal(owner.step(dt, 1, summary).dynamicSleeping, 70);
    assert.equal(replacement.vel.x, 0);

    // The first selection feeds the pre-solve policy. Copy it before the
    // post-solve pass can reuse the same sparse row buffer.
    const table = owner._bodyTable, stepRows = table.stepRows;
    const reads = [], read = owner._readPostStepKinematics;
    let visits;
    table.stepRows = function () {
      const rows = stepRows.call(this);
      visits ??= Array.from(rows.subarray(0, this.stepCount), row => this.records[row].entity.id);
      return rows;
    };
    owner._readPostStepKinematics = function (rec, ...args) {
      reads.push(rec.entity.id);
      return read.call(this, rec, ...args);
    };
    sync(owner, bodies);
    owner.step(dt, 2, summary);
    assert.deepEqual(visits, []);
    assert.deepEqual(reads, []);

    // Queue in the opposite order, after sync. Neither activity order nor
    // the recycled low row may reorder the native pass.
    visits = undefined;
    sync(owner, bodies);
    queuePhysicsImpulse(replacement, { x: 80, z: 0 });
    queuePhysicsTorqueImpulse(bodies[65], { y: 400 });
    queuePhysicsImpulse(bodies[33], { x: 80, z: 0 });
    queuePhysicsImpulse(bodies[32], { x: 80, z: 0 });
    const report = owner.step(dt, 3, summary);
    assert.deepEqual(visits, [32, 33, 65, 102]);
    assert.deepEqual(reads, visits);
    assert.equal(report.dynamicSleeping, 66);
    assert.ok(bodies[65].angVel > 0);
    assert.ok(replacement.pos.x > 102 * 40);
  } finally { owner.dispose(); }
});

test('a changed shape, moved pose and new occupant cannot inherit a parked row', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const shape = ore(1), moved = ore(2), reused = ore(3);
    const kicked = ore(4);
    const bodies = [shape, moved, reused, kicked];
    sync(owner, bodies);
    assert.equal(owner.step(dt, 0, summary).dynamicSleeping, 4);
    for (const e of [shape, reused, kicked]) queuePhysicsImpulse(e, { x: e.mass * 40, z: 0 });
    shape.physicsBody.radius = shape.radius = 6;
    shape.physicsBody.revision++;
    moved.pos.z = 25;
    reused.occupantGeneration++;
    reused.vel.z = 12;
    kicked.occupantGeneration++;
    queuePhysicsImpulse(kicked, { x: 0, z: kicked.mass * 5 });
    sync(owner, bodies);
    assert.equal(owner.records.get(shape.id).body.isSleeping(), false);
    assert.equal(owner.records.get(moved.id).body.translation().z, 25);
    assert.equal(owner.records.get(reused.id)._poseLife, 2);
    assert.equal(owner.step(dt, 1, summary).dynamicSleeping, 0);
    assert.ok(shape.vel.x > 0, 'same-life commands survive a shape change');
    assert.equal(reused.vel.x, 0, 'the previous occupant cannot push its successor');
    assert.equal(kicked.vel.x, 0, 'a new write cannot rearm a stale impulse');
    assert.ok(kicked.vel.z > 0, 'the new occupant still receives its own impulse');
    assert.ok(reused.pos.z > 0);
  } finally { owner.dispose(); }
});
