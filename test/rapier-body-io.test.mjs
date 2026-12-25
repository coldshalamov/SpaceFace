// ENGINE A2: rapierBodyIO.js is the SG-02 owner's one Rapier rigid-body boundary. Its row batches
// must read exactly what the class accessors read and write exactly what the class setters write,
// and the body table must carry the post-solve and kinematics columns the owner publishes from.
import assert from 'node:assert/strict';
import test from 'node:test';

import { loadRapierCompatRuntime } from '../src/core/rapierCompatRuntime.js';
import {
  BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_STRIDE,
  readRow, writeRows,
} from '../src/core/rapierBodyIO.js';
import {
  PhysicsBodyTable, RowKinematics, POST_HAS, POST_P_DIRTY, POST_STRIDE,
} from '../src/core/physicsBodyTable.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

const R = await loadRapierCompatRuntime();
const ALL = BODY_TRANSLATION | BODY_ROTATION | BODY_LINVEL | BODY_ANGVEL;

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWorld(seed, count = 40) {
  const rnd = prng(seed);
  const span = (a) => (rnd() * 2 - 1) * a;
  const world = new R.World({ x: 0, y: 0, z: 0 });
  const table = new PhysicsBodyTable(4);
  const rows = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const desc = i % 9 === 0 ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic();
    const yaw = span(Math.PI);
    desc.setTranslation(span(50), span(0.3), span(50))
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setLinvel(span(8), 0, span(8)).setAngvel({ x: 0, y: span(2), z: 0 });
    const body = world.createRigidBody(desc);
    world.createCollider(i % 2 ? R.ColliderDesc.ball(0.5 + rnd() * 2) : R.ColliderDesc.cuboid(1, 0.5, 1 + rnd()), body);
    const rec = { body, entity: { id: `b${i}` } };
    rows[i] = table.alloc(rec, rec.entity, 0, 0);
  }
  return { world, table, rows, count };
}

function classState(world) {
  const out = [];
  world.forEachRigidBody((b) => {
    const t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
    out.push(t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z, b.isSleeping() ? 1 : 0);
  });
  return out;
}

function sameBits(a, b, label) {
  assert.equal(a.length, b.length, `${label}: length`);
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) assert.fail(`${label}: slot ${i} differs (${a[i]} vs ${b[i]})`);
  }
}

test('readRow fills each row block with exactly the class accessor values', () => {
  const { world, table, rows, count } = buildWorld(7);
  for (let s = 0; s < 20; s++) world.step();
  for (const row of rows) readRow(world, table, row, ALL);
  for (let i = 0; i < count; i++) {
    const row = rows[i];
    const body = table.records[row].body;
    const o = row * PLANAR_STRIDE;
    const t = body.translation(), q = body.rotation(), v = body.linvel(), w = body.angvel();
    sameBits(Array.from(table.post.subarray(o, o + PLANAR_STRIDE)),
      [t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z], `row ${row}`);
  }
  assert.equal(POST_STRIDE, PLANAR_STRIDE);
});

test('per-row masks read only the picked fields', () => {
  const { world, table, rows } = buildWorld(11, 6);
  world.step();
  table.post.fill(1234.5);
  const masks = Uint8Array.from([BODY_TRANSLATION, BODY_ROTATION, BODY_LINVEL, BODY_ANGVEL, 0, ALL]);
  for (let i = 0; i < rows.length; i++) readRow(world, table, rows[i], masks[i]);
  const untouched = (row, from, to) => {
    for (let k = from; k < to; k++) assert.equal(table.post[row * PLANAR_STRIDE + k], 1234.5);
  };
  untouched(rows[0], 3, 13);
  untouched(rows[1], 0, 3);
  untouched(rows[1], 7, 13);
  untouched(rows[2], 0, 7);
  untouched(rows[2], 10, 13);
  untouched(rows[3], 0, 10);
  untouched(rows[4], 0, 13);
  assert.equal(table.post[rows[5] * PLANAR_STRIDE], table.records[rows[5]].body.translation().x);
});

test('writeRows leaves stepped worlds byte-identical to the class setters', () => {
  const a = buildWorld(23);
  const b = buildWorld(23);
  const rnd = prng(99);
  for (let s = 0; s < 30; s++) {
    a.world.step();
    b.world.step();
    // Per-row masks with every combination, staged f64 values the setters round to f32.
    const masks = new Uint8Array(a.count);
    for (let i = 0; i < a.count; i++) {
      const m = Math.floor(rnd() * 16);
      masks[i] = m;
      const row = a.rows[i];
      const o = row * PLANAR_STRIDE;
      const yaw = (rnd() * 2 - 1) * Math.PI;
      const values = [rnd() * 80 - 40, 0, rnd() * 80 - 40, 0, -Math.sin(yaw / 2), 0, Math.cos(yaw / 2),
        rnd() * 20 - 10, 0, rnd() * 20 - 10, 0, rnd() * 4 - 2, 0];
      for (let k = 0; k < PLANAR_STRIDE; k++) a.table.staged[o + k] = values[k];
      // The class path, in the module's field order.
      const body = b.table.records[b.rows[i]].body;
      if (m & BODY_TRANSLATION) body.setTranslation({ x: values[0], y: values[1], z: values[2] }, true);
      if (m & BODY_ROTATION) body.setRotation({ x: values[3], y: values[4], z: values[5], w: values[6] }, true);
      if (m & BODY_LINVEL) body.setLinvel({ x: values[7], y: values[8], z: values[9] }, true);
      if (m & BODY_ANGVEL) body.setAngvel({ x: values[10], y: values[11], z: values[12] }, true);
    }
    writeRows(a.world, a.table, a.rows, a.count, masks);
    sameBits(classState(a.world), classState(b.world), `after writes, step ${s}`);
  }
  for (let s = 0; s < 30; s++) { a.world.step(); b.world.step(); }
  sameBits(classState(a.world), classState(b.world), 'after 30 free steps');
});

test('a released row hands its kinematics to the record view and back on adoption', () => {
  const table = new PhysicsBodyTable(2);
  const rec = { body: null, entity: { id: 'k' }, _row: -1, kinematics: null };
  rec._row = table.alloc(rec, rec.entity, 1, 2);
  rec.kinematics = table.kinematicsView(rec);
  assert.ok(rec.kinematics instanceof RowKinematics);
  assert.equal(rec.kinematics.yaw, undefined, 'no kinematics yet reads undefined');
  table.setKinematics(rec._row, 1, 2, 3, 4, 0.5, -0.25);
  assert.deepEqual(rec.kinematics.toJSON(), { x: 1, z: 2, vx: 3, vz: 4, yaw: 0.5, wy: -0.25 });
  rec.kinematics.vx = 7;
  assert.equal(table.kinVx[rec._row], 7, 'view writes reach the column');
  table.reclaim(new Map());
  assert.equal(table.isLive(rec._row), false);
  assert.equal(rec.kinematics.vx, 7, 'the view keeps the last kinematics while the record has no row');
  rec._row = table.adopt(rec, rec.entity);
  assert.equal(table.kinKnown(rec._row), true);
  assert.equal(table.kinYaw[rec._row], 0.5);
  assert.equal(table.postFlags[rec._row], 0, 'an adopted row has no readback');
});

test('a record adopted into the owner table keeps the kinematics it arrived with', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const table = owner._bodyTable;
    // A record carrying a plain kinematics object (built outside the owner).
    const plain = { entity: { id: 'plain' }, _row: -1,
      kinematics: { x: 1, z: 2, vx: 3, vz: 4, yaw: 0.5, wy: -0.5 } };
    const plainRow = owner._ensureRow(plain);
    assert.ok(table.owns(plainRow, plain));
    assert.ok(plain.kinematics instanceof RowKinematics);
    assert.deepEqual(plain.kinematics.toJSON(), { x: 1, z: 2, vx: 3, vz: 4, yaw: 0.5, wy: -0.5 });
    // A record whose view belongs to another table (a record from another owner's table).
    const other = new PhysicsBodyTable();
    const foreign = { entity: { id: 'foreign' }, _row: -1, kinematics: null };
    foreign._row = other.alloc(foreign, foreign.entity, 0, 0);
    foreign.kinematics = other.kinematicsView(foreign);
    other.setKinematics(foreign._row, 9, 8, 7, 6, 1.25, 0.75);
    const foreignRow = owner._ensureRow(foreign);
    assert.ok(table.owns(foreignRow, foreign));
    assert.equal(foreign.kinematics.table, table);
    assert.deepEqual(foreign.kinematics.toJSON(), { x: 9, z: 8, vx: 7, vz: 6, yaw: 1.25, wy: 0.75 });
    assert.equal(owner._ensureRow(foreign), foreignRow, 'an owned row is returned as is');
  } finally {
    owner.dispose?.();
  }
});

test('the owner publishes from the table: post readback flags, kin columns and the record view', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const rock = {
      id: 'rock', occupantGeneration: 1, type: 'asteroid', alive: true, radius: 6, mass: 300,
      pos: { x: 10, z: -4 }, vel: { x: 3, z: 1 }, rot: 0.2, angVel: 0.1, flags: {}, data: {},
      physicsBody: { schemaVersion: 1, radius: 6, mass: 300, inertiaY: 5400, dynamic: true, ccd: false, revision: 0 },
    };
    owner.syncFromEntities([rock]);
    for (let i = 0; i < 5; i++) owner.step(1 / 60);
    const rec = owner.records.get('rock');
    const table = owner._bodyTable;
    const row = rec._row;
    assert.ok(table.owns(row, rec));
    assert.equal(rec.postStep, undefined, 'no per-record post-step object');
    assert.equal(table.postFlags[row] & POST_HAS, POST_HAS);
    assert.equal(rec._postStepReadTick, owner.tick);
    const p = rec.body.translation();
    assert.equal(table.post[row * POST_STRIDE], p.x);
    assert.equal(table.kinX[row], p.x);
    assert.equal(rec.kinematics.x, p.x);
    assert.equal(rock.pos.x, p.x + owner._frameOrigin.x);
    assert.equal(rock.vel.x, table.kinVx[row]);
    assert.equal(rock.rot, table.kinYaw[row]);
    // A write after the readback marks the part dirty; the next readback clears it.
    owner._markPostDirty(rec, POST_P_DIRTY);
    assert.equal(table.postFlags[row] & POST_P_DIRTY, POST_P_DIRTY);
    owner.step(1 / 60);
    assert.equal(table.postFlags[row] & POST_P_DIRTY, 0);
  } finally {
    owner.dispose?.();
  }
});
