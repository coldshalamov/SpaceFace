import assert from 'node:assert/strict';
import test from 'node:test';
import { SimVector3 } from '../src/core/entity.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { ColumnVec3, createEntityTransforms } from '../src/core/transformTable.js';

const unbudgeted = { budgetMints: false };

function rock(transforms, id, x, z) {
  const slot = transforms?.allocSlot(id);
  const pos = transforms?.vec('pos', slot) ?? new SimVector3();
  const vel = transforms?.vec('vel', slot) ?? new SimVector3();
  pos.set(x, 0, z);
  vel.set((id % 3 - 1) * 5, 0, (id % 5 - 2) * 2);
  return {
    id, alive: true, type: 'asteroid', occupantGeneration: 1, collides: true,
    radius: 4, mass: 80, pos, vel, rot: id / 90, angVel: id % 7 / 10,
    flags: {}, data: { typeId: 'ast_common_rock' },
    physicsBody: { schemaVersion: 1, radius: 4, mass: 80, dynamic: true, ccd: true, revision: 0 },
  };
}

function roster(transforms) {
  const bodies = Array.from({ length: 200 }, (_, i) => rock(transforms, i + 1, (i % 20) * 9, Math.floor(i / 20) * 9));
  return i => {
    if (i === 3) bodies.splice(1, 1);
    if (i === 4) bodies.unshift(rock(transforms, 201, 14, 3));
    if (i === 6) bodies.reverse();
    if (i === 7) {
      bodies[0].pos.x += 2;
      bodies[1].flags.noInterp = true;
      bodies[1].vel.x = 430;
    }
    if (i === 10) bodies[10].physicsBody.revision++;
    return bodies;
  };
}

test('200 column-backed bodies keep the same Rapier snapshot bits through roster changes', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const reference = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const layered = roster(createEntityTransforms()), plain = roster(null);
  try {
    for (let i = 0; i < 18; i++) {
      // Full reconciliation resolves every spec afresh from ordinary object vectors.
      reference.syncFromEntities(plain(i));
      reference.step();
      owner.syncFromEntityLayers([], layered(i), 0, null, unbudgeted);
      owner.step();
      const expected = Buffer.from(reference.world.takeSnapshot());
      assert.ok(expected.equals(owner.world.takeSnapshot()), `native snapshot differs at step ${i + 1}`);
    }
  } finally {
    reference.dispose();
    owner.dispose();
  }
});

test('a warmed roster validates recycled rows once in activity order and preserves native step order', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const transforms = createEntityTransforms();
  const bodies = Array.from({ length: 4 }, (_, i) => rock(transforms, i + 1, i * 30, 0));
  const pickup = rock(transforms, 7, 150, 0);
  pickup.type = 'pickup';
  pickup.data = {};
  bodies.push(pickup);
  const sync = () => owner.syncFromEntityLayers([], bodies, 0, null, unbudgeted);
  const descriptors = new Map();
  try {
    sync();
    const freed = owner.records.get(2)._row;
    bodies.splice(1, 1);
    sync();
    bodies.unshift(rock(transforms, 5, -30, 0));
    sync();
    sync();
    assert.equal(owner.records.get(5)._row, freed);
    // Live weapons append projectiles to the activity input, outside the Rapier roster.
    bodies.push({ id: 6, type: 'projectile', alive: true });

    const table = owner._bodyTable;
    table.orderDynamicRows(owner.dynamicRecords); // Warm the native projection before instrumenting record reads.
    const visited = [];
    const cachedProxyId = table.cachedProxyId;
    table.cachedProxyId = function (row, ...args) {
      visited.push(this.ids[row]);
      return cachedProxyId.call(this, row, ...args);
    };
    for (const record of owner.dynamicRecords) {
      const row = record._row;
      assert.equal(table.handle[row], record.body.handle);
      assert.equal(table.slot[row], ColumnVec3.slotOf(record.entity.pos));
      descriptors.set(record, Object.getOwnPropertyDescriptor(record, '_row'));
      Object.defineProperty(record, '_row', { get() { assert.fail('settled roster read a record'); } });
    }

    sync();
    assert.deepEqual(visited, [5, 1, 3, 4, 7]);
    const count = table.orderDynamicRows(owner.dynamicRecords);
    assert.deepEqual(Array.from(table.rosterRows.subarray(0, count), row => table.ids[row]), [1, 3, 4, 7, 5]);
    assert.equal(owner._diagnostics.rosterObjectVisits, 0);
    assert.equal(owner._diagnostics.syncDynamicEntities, 5);
  } finally {
    for (const [record, descriptor] of descriptors) Object.defineProperty(record, '_row', descriptor);
    owner.dispose();
  }
});


test('solver writeback follows each live motion view and cannot move a recycled slot', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const transforms = createEntityTransforms();
  const body = rock(transforms, 1, 8, 0);
  try {
    owner.syncFromEntityLayers([], [body], 0, null, unbudgeted);
    const rec = owner.records.get(body.id);
    const slot = ColumnVec3.slotOf(body.pos);
    const oldVelocity = body.vel;
    transforms.freeSlot(slot);
    const next = rock(transforms, 2, 100, 200);
    assert.equal(ColumnVec3.slotOf(next.pos), slot);
    const other = rock(transforms, 3, 50, 150);
    const liveSlot = ColumnVec3.slotOf(other.pos);
    body.pos = other.pos;
    body.pos.y = 17;
    body.vel.y = 21;
    owner._bodyTable.setKinematics(rec._row, 11, 12, 3, 4, 0, 0);
    owner._syncEntityFromKinematics(rec, rec._row);
    assert.deepEqual({ ...body.pos }, { x: 11, y: 17, z: 12 });
    assert.deepEqual({ ...oldVelocity }, { x: 3, y: 21, z: 4 });
    assert.equal(transforms.poseWriteback[liveSlot], 1);
    assert.deepEqual({ ...next.pos }, { x: 100, y: 0, z: 200 });
    assert.deepEqual({ ...next.vel }, { x: 5, y: 0, z: 0 });
    assert.equal(transforms.poseWriteback[slot], 0);
  } finally { owner.dispose(); }
});
