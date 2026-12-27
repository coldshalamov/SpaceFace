import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEntity, SimVector3 } from '../src/core/entity.js';
import {
  TransformTable, ColumnVec3, releaseEntityTransform, bindEntityTransform,
} from '../src/core/transformTable.js';

test('restored poses initialize interpolation without adopting a saved vector', () => {
  const table = new TransformTable({ capacity: 1 });
  const spec = { type: 'wreck', pos: { x: 3, z: -4 }, prevPos: { x: 99, y: 0, z: 77 } };
  for (const store of [null, table, table]) { // plain, column, then overflow
    const e = makeEntity(spec, store);
    assert.notEqual(e.prevPos, spec.prevPos);
    assert.deepEqual({ ...e.prevPos }, { x: 3, y: 0, z: -4 });
    e.pos.x = 5;
    e.prevPos.copy(e.pos);
    assert.equal(e.prevPos.x, 5);
    assert.equal(spec.prevPos.x, 99);
  }
});

const withFlag = (fn) => fn;

test('makeEntity gives pos/prevPos/vel as column views with the spec values', withFlag(() => {
  const t = new TransformTable({ capacity: 8 });
  const e = makeEntity({ type: 'ship', pos: { x: 3, z: -4 }, vel: { x: 1, z: 2 } }, t);
  assert.ok(e.pos instanceof ColumnVec3 && e.vel instanceof ColumnVec3 && e.prevPos instanceof ColumnVec3);
  assert.deepEqual({ ...e.pos }, { x: 3, y: 0, z: -4 });
  assert.deepEqual({ ...e.prevPos }, { x: 3, y: 0, z: -4 });
  assert.deepEqual(JSON.parse(JSON.stringify(e.vel)), { x: 1, y: 0, z: 2 });
  assert.deepEqual(structuredClone(e.pos), { x: 3, y: 0, z: -4 });
  assert.equal(t.count, 1);
}));

test('an entity built without a table (unit harness) holds the same values as a column one', () => {
  const t = new TransformTable({ capacity: 8 });
  const plain = makeEntity({ type: 'asteroid', pos: { x: 7, z: 9 }, vel: { x: -1, z: 0.5 } });
  const col = makeEntity({ type: 'asteroid', pos: { x: 7, z: 9 }, vel: { x: -1, z: 0.5 } }, t);
  assert.ok(plain.pos instanceof SimVector3);
  assert.ok(col.pos instanceof ColumnVec3);
  for (const f of ['pos', 'prevPos', 'vel']) assert.deepEqual({ ...col[f] }, { ...plain[f] });
});

test('release frees the slot once, and stale views keep the last value', withFlag(() => {
  const t = new TransformTable({ capacity: 4 });
  const a = makeEntity({ type: 'ship', pos: { x: 5, z: 6 } }, t);
  bindEntityTransform(t, a, 42);
  const slot = [...t][0];
  assert.equal(t.entityIds[slot], 42);
  const aliased = a.pos;
  assert.equal(releaseEntityTransform(t, a), true);
  assert.equal(releaseEntityTransform(t, a), false);
  assert.equal(t.count, 0);
  const b = makeEntity({ type: 'ship', pos: { x: -100, z: -200 } }, t);
  assert.equal(aliased.x, 5); assert.equal(aliased.z, 6); // not the next tenant's -100/-200
  assert.equal(a.pos.x, 5);
  assert.equal(b.pos.x, -100);
  a.pos.x = 99; // a retired view no longer writes into the table
  assert.equal(b.pos.x, -100);
}));

test('a full table falls back to plain vectors instead of failing the spawn', withFlag(() => {
  const t = new TransformTable({ capacity: 1 });
  const a = makeEntity({ type: 'ship' }, t);
  const b = makeEntity({ type: 'ship', pos: { x: 1, z: 1 } }, t);
  assert.ok(a.pos instanceof ColumnVec3);
  assert.ok(b.pos instanceof SimVector3);
  assert.equal(b.pos.x, 1);
}));
