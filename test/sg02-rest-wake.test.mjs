import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02CombatPhysicsPort, createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse, writePhysicsControl } from '../src/core/physicsAuthority.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { ColumnVec3, TransformTable } from '../src/core/transformTable.js';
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

test('idle local scenery sleeps and wakes on command without damping tiny motion', async () => {
  const owner = await createSg02DynamicBodyOwner({ captureContactImpacts: false });
  try {
    const bodies = ['beacon', 'buoy', 'prop', 'pod', 'prop', 'pod', 'beacon'].map((type, i) => ({
      ...ore(i + 1), type, data: {}, activity: null, physicsSleeping: false,
    }));
    const [, , , , drifting, spinning, job] = bodies;
    drifting.vel.x = 0.005;
    spinning.angVel = 0.005;
    job.data.jobId = 'patrol';
    sync(owner, bodies);
    for (let i = 0; i < 170; i++) owner.step(dt, i, summary);
    for (const e of bodies.slice(0, 4)) {
      assert.equal(e.physicsSleeping, true, e.type);
      queuePhysicsImpulse(e, { x: e.mass, z: 0 });
    }
    assert.equal(job.physicsSleeping, false);
    assert.equal(drifting.vel.x, Math.fround(0.005));
    assert.ok(spinning.angVel > 0);
    owner.step(dt, 170, summary);
    for (const e of bodies.slice(0, 4)) {
      assert.equal(e.physicsSleeping, false);
      assert.ok(e.vel.x > 0);
    }
  } finally { owner.dispose(); }
});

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
    assert.equal(a.physicsSleeping, false, 'the combat port publishes an explicit wake before sync');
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

test('a planned sweep wakes the struck ore before solving and leaves a near miss asleep', async () => {
  const owner = await createSg02DynamicBodyOwner({ captureContactImpacts: false });
  try {
    const shot = ore(1, 0), target = ore(2, 14), miss = ore(3, 19);
    miss.pos.z = 7;
    sync(owner, [shot, target, miss]);
    assert.equal(owner.step(dt, 0, summary).dynamicSleeping, 3);
    const bodyRecords = owner.exportBodyRecords();
    for (const reload of [false, true]) {
      if (reload) owner.rebuildWorldFromEntities([shot, target, miss], { bodyRecords, bodyRecordsTick: 1 });
      const solve = owner.world.step;
      let before;
      owner.world.step = function (...args) {
        before = [shot, target, miss].map(e => owner.records.get(e.id).body.isSleeping());
        return solve.apply(this, args);
      };
      // Continuous force becomes motion only inside the native solver.
      writePhysicsControl(shot, { force: { x: shot.mass * 600 / dt, z: 0 } });
      owner.step(dt, 1, summary);
      assert.deepEqual(before, [false, false, true]);
      assert.ok(shot.pos.x > 0);
      assert.equal(target.physicsSleeping, false);
    }
  } finally { owner.dispose(); }
});

test('dense ore sweeps keep the exact struck bodies and exclude already awakened rows', async () => {
  const owner = await createSg02DynamicBodyOwner({ captureContactImpacts: false });
  try {
    const bodies = Array.from({ length: 48 }, (_, i) => ore(i + 1, i * 80 - 1920));
    // Give several launchers a target and a near miss. The last launches
    // consult the same query index even as earlier hits leave the rest set.
    for (let i = 0; i < 18; i += 3) {
      bodies[i + 1].pos.x = bodies[i].pos.x + 14;
      bodies[i + 2].pos.x = bodies[i].pos.x + 19;
      bodies[i + 2].pos.z = 7;
    }
    sync(owner, bodies);
    assert.equal(owner.step(dt, 0, summary).dynamicSleeping, bodies.length);
    for (let i = 0; i < 18; i += 3) {
      writePhysicsControl(bodies[i], { force: { x: bodies[i].mass * 600 / dt, z: 0 } });
    }
    const propagate = owner.world.propagateModifiedBodyPositionsToColliders;
    let flushes = 0;
    owner.world.propagateModifiedBodyPositionsToColliders = function () {
      flushes++;
      return propagate.call(this);
    };
    const solve = owner.world.step;
    owner.world.step = function (...args) {
      assert.equal(flushes, 1, 'six sweeps share the same synchronized collider poses');
      const table = owner._bodyTable;
      for (let i = 0; i < 18; i += 3) {
        assert.equal(owner.records.get(bodies[i + 1].id).body.isSleeping(), false);
        assert.equal(owner.records.get(bodies[i + 2].id).body.isSleeping(), true);
        for (const z of [0, 7, -80]) {
          const x = bodies[i + 1].pos.x;
          assert.equal(table.restingNear(x, z, 0, 0, owner.tick), table.restingNear(x, z, 0, 0));
        }
      }
      return solve.apply(this, args);
    };
    owner.step(dt, 1, summary);
  } finally { owner.dispose(); }
});

test('one parked rock wakes without enumerating the active fleet', async (t) => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const bodies = Array.from({ length: 16 }, (_, i) => ore(i + 1));
    sync(owner, bodies);
    owner.step(dt, 0, summary);
    for (const body of bodies.slice(1)) queuePhysicsImpulse(body, { x: 80, z: 0 });
    const parked = owner.records.get(bodies[0].id);
    const walk = t.mock.method(owner.world.islands, 'forEachActiveRigidBodyHandle');
    assert.equal(owner.step(dt, 1, summary).dynamicSleeping, 1);
    parked.body.wakeUp();
    assert.equal(owner.step(dt, 2, summary).dynamicSleeping, 0);
    assert.equal(parked._postStepReadTick, owner.tick);
    assert.equal(walk.mock.callCount(), 0);
  } finally { owner.dispose(); }
});

test('orbit grip lifts a floor sleeper, release restores gravity and the settled load stays put', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    owner.setFloorLaw({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 } });
    const rock = ore(1);
    sync(owner, [rock]);
    const rec = owner.records.get(rock.id);
    function settle() {
      for (let i = 0; i < 400 && !owner._bodyTable.resting(rec._row); i++) owner.step(dt);
      assert.equal(rec.body.isSleeping(), true);
    }
    settle();
    const deck = rock.pos.y;
    rock.data.orbitHeld = true;
    sync(owner, [rock]);
    owner.step(dt);
    assert.ok(rock.pos.y > deck);
    for (let i = 0; i < 180; i++) owner.step(dt);
    assert.equal(rock.physicsSleeping, false);
    const raised = rock.pos.y;
    delete rock.data.orbitHeld;
    owner.step(dt);
    assert.ok(rock.pos.y < raised && rock.vel.y < 0);
    settle();
    const rest = { ...rock.pos };
    for (let i = 0; i < 10; i++) owner.step(dt);
    assert.deepEqual(rock.pos, rest);
    assert.deepEqual([rock.vel.x, rock.vel.y, rock.vel.z, rock.angVel], [0, 0, 0, 0]);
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

test('both holds and reel revisions follow live endpoints through replacement and withdrawal', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const oreA = ore(1), load = ore(2), oreB = ore(3);
    const bodies = [oreA, load, oreB];
    sync(owner, bodies);
    owner.step(dt);
    const old = owner.records.get(load.id);
    const held = () => bodies.map(e => owner.records.get(e.id)?._lines?.size ?? 0);
    assert.ok(owner.createAttachment({ attachmentId: 'legacy', ownerId: oreA.id, targetId: load.id,
      restLength: 60, spring: { canonicalizeReplay: true } }));
    assert.ok(owner.createAttachment({ attachmentId: 'modern', ownerId: oreB.id, targetId: load.id,
      restLength: 60, reelRevision: 4 }));
    assert.equal(owner.attachments.get('legacy').spring.canonicalizeReplay, false);
    for (const restLength of [55, 50]) owner.setAttachmentReel({ attachmentId: 'legacy', restLength });
    assert.deepEqual(held(), [1, 2, 1]);
    assert.equal(owner.attachments.get('legacy').reelRevision, 2);
    assert.equal(old._lines.size, 2);
    load.physicsBody.radius = load.radius = 5;
    load.physicsBody.revision++;
    sync(owner, bodies);
    const current = owner.records.get(load.id);
    assert.notEqual(current, old);
    assert.equal(old._lines.size, 0);
    assert.deepEqual(held(), [1, 2, 1]);
    assert.equal(owner.attachments.get('legacy').reelRevision, 2);
    assert.equal(current._lines.size, 2);
    const spec = oreA.physicsBody;
    oreA.physicsBody = false;
    sync(owner, bodies);
    assert.deepEqual(held(), [0, 1, 1]);
    assert.deepEqual(Array.from(current._lines, line => line.id), ['modern']);
    oreA.physicsBody = spec;
    sync(owner, bodies);
    assert.deepEqual(held(), [1, 2, 1]);
    assert.equal(owner.attachments.get('legacy').reelRevision, 2);
    assert.equal(current._lines.size, 2);
    assert.ok(owner.cutAttachment({ attachmentId: 'legacy' }));
    assert.deepEqual(held(), [0, 1, 1]);
    assert.deepEqual(Array.from(current._lines, line => line.id), ['modern']);
    assert.ok(owner.cutAttachment({ attachmentId: 'modern' }));
    for (const e of bodies) assert.equal(owner.records.get(e.id)._lines?.size || 0, 0);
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

function trackOre(entity, transforms) {
  const x = entity.pos.x, z = entity.pos.z;
  const slot = transforms.allocSlot(entity.id);
  entity.pos = transforms.vec('pos', slot);
  entity.prevPos = transforms.vec('prevPos', slot);
  entity.vel = transforms.vec('vel', slot);
  entity.pos.set(x, 0, z);
  entity.prevPos.copy(entity.pos);
  return entity;
}

test('a resting tracked ore stays untouched until its column write displaces it', async () => {
  const owner = await createSg02DynamicBodyOwner();
  try {
    const transforms = new TransformTable({ capacity: 8 });
    const a = trackOre(ore(1, 0), transforms), b = trackOre(ore(2, 300), transforms);
    const state = { transforms, entities: new Map([[a.id, a], [b.id, b]]) };
    owner.drainWorldPoseChanges(state);
    sync(owner, [a, b]);
    assert.equal(owner.step(dt, 0, summary).dynamicSleeping, 2);
    const recA = owner.records.get(a.id), recB = owner.records.get(b.id);
    let resyncs = 0;
    const resync = owner._maybeResyncBodyPose;
    owner._maybeResyncBodyPose = function (...args) {
      resyncs++;
      return resync.apply(this, args);
    };
    owner.drainWorldPoseChanges(state);
    sync(owner, [a, b]);
    assert.equal(resyncs, 0, 'an unchanged sleeping row does not take the pose reference path');
    owner.step(dt, 1, summary);
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 0, 'solver writeback is not a world change');

    // Teleport only the first ore through its transform view.
    a.pos.x = 150; a.pos.z = 20;
    owner.drainWorldPoseChanges(state);
    assert.equal(owner._worldPoseDrained, 1);
    assert.equal(owner._worldPoseResynced, 0);
    assert.equal(resyncs, 0);
    sync(owner, [a, b]);
    assert.equal(owner._worldPoseResynced, 1);
    assert.equal(resyncs, 1);
    assert.equal(recA.body.translation().x, 150);
    assert.equal(recA.body.translation().z, 20);
    assert.equal(recA.body.isSleeping(), false);
    assert.equal(recB.body.isSleeping(), true);
    assert.equal(transforms.isLive(ColumnVec3.slotOf(b.pos)), true);

    // One queued impulse applies once to the displaced body.
    queuePhysicsImpulse(a, { x: a.physicsBody.mass * 200, z: 0 });
    owner.step(dt, 2, summary);
    assert.ok(a.vel.x > 190 && a.vel.x < 210, `one impulse lands once, got ${a.vel.x}`);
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
