// SG-02 Rapier body boundary (ENGINE Track A, step A2).
//
// The only code in the SG-02 owner that calls Rapier rigid-body getters and setters. Two shapes:
//
// SINGLE-BODY CALLS (`bodyTranslation`, `setBodyLinvel`, ...) pass straight through to the class
// accessor with the caller's exact arguments and wake flag. They exist so every rigid-body read
// and write the owner makes crosses one module, and a backend change touches only this file.
//
// ROW BATCHES (`readRows`, `writeRows`) move whole body-table rows (physicsBodyTable.js) between
// Rapier and the table's planar columns. A row's block is PLANAR_STRIDE floats in the layout the
// Track C1 batch module uses (rapierBatchIO.js): translation xyz, rotation xyzw, linvel xyz,
// angvel xyz. Per body the fields are visited in that fixed order — translation, rotation,
// linvel, angvel — so the C1 wrapper-free backend (and the later one-copy bulk build) drops in
// here without the owner changing a line: every batch call carries the Rapier world (the batch
// backends find their wasm exports through it) and the table's records carry the bodies (and
// so the handles). Today's backend is the class accessors, which need neither.
//
// EXACTNESS: Rapier stores f32. A read puts that f32 into a Float32Array column unchanged. A write
// passes the staged f64 value to the setter, which rounds it through the same f32 conversion the
// owner's direct calls made. Reads are pure; writes pass `true` as the wake flag, as every
// post-solve owner write did.

import {
  BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_STRIDE,
  PLANAR_QW, PLANAR_QX, PLANAR_QY, PLANAR_QZ, PLANAR_TX, PLANAR_TY, PLANAR_TZ,
  PLANAR_VX, PLANAR_VY, PLANAR_VZ, PLANAR_WX, PLANAR_WY, PLANAR_WZ,
} from './rapierBatchIO.js';

export {
  BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_STRIDE,
  PLANAR_QW, PLANAR_QX, PLANAR_QY, PLANAR_QZ, PLANAR_TX, PLANAR_TY, PLANAR_TZ,
  PLANAR_VX, PLANAR_VY, PLANAR_VZ, PLANAR_WX, PLANAR_WY, PLANAR_WZ,
};

// ---- single-body calls (exact pass-through) ----

export function bodyTranslation(body) { return body.translation(); }
export function bodyRotation(body) { return body.rotation(); }
export function bodyLinvel(body) { return body.linvel(); }
export function bodyAngvel(body) { return body.angvel(); }
export function setBodyTranslation(body, v, wake) { body.setTranslation(v, wake); }
export function setBodyRotation(body, q, wake) { body.setRotation(q, wake); }
export function setBodyLinvel(body, v, wake) { body.setLinvel(v, wake); }
export function setBodyAngvel(body, v, wake) { body.setAngvel(v, wake); }
export function applyBodyImpulse(body, impulse, wake) { body.applyImpulse(impulse, wake); }
export function applyBodyTorqueImpulse(body, torque, wake) { body.applyTorqueImpulse(torque, wake); }
export function setBodyNextKinematicTranslation(body, v) { body.setNextKinematicTranslation(v); }
export function setBodyNextKinematicRotation(body, q) { body.setNextKinematicRotation(q); }
export function setBodyType(body, type, wake) { body.setBodyType(type, wake); }
export function wakeBody(body) { body.wakeUp(); }
export function sleepBody(body) { body.sleep(); }

// ---- row batches ----

const _vec = { x: 0, y: 0, z: 0 };
const _quat = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Read `n` rows (`rows[i]` is a body-table row) of `world` from their bodies into `table.post`, at
 * `row * PLANAR_STRIDE`. `mask` is one field mask for every row or an array-like of per-row
 * masks indexed like `rows`. Unpicked fields keep their previous column values.
 */
export function readRows(world, table, rows, n, mask) {
  const post = table.post;
  const records = table.records;
  const each = typeof mask !== 'number';
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    const m = each ? mask[i] : mask;
    if (m === 0) continue;
    const body = records[row].body;
    const o = row * PLANAR_STRIDE;
    if (m & BODY_TRANSLATION) {
      const p = body.translation();
      post[o + PLANAR_TX] = p.x; post[o + PLANAR_TY] = p.y; post[o + PLANAR_TZ] = p.z;
    }
    if (m & BODY_ROTATION) {
      const q = body.rotation();
      post[o + PLANAR_QX] = q.x; post[o + PLANAR_QY] = q.y; post[o + PLANAR_QZ] = q.z; post[o + PLANAR_QW] = q.w;
    }
    if (m & BODY_LINVEL) {
      const v = body.linvel();
      post[o + PLANAR_VX] = v.x; post[o + PLANAR_VY] = v.y; post[o + PLANAR_VZ] = v.z;
    }
    if (m & BODY_ANGVEL) {
      const w = body.angvel();
      post[o + PLANAR_WX] = w.x; post[o + PLANAR_WY] = w.y; post[o + PLANAR_WZ] = w.z;
    }
  }
}

/** Read one row (see readRows). */
export function readRow(world, table, row, mask) {
  _oneRow[0] = row;
  readRows(world, table, _oneRow, 1, mask);
}
const _oneRow = new Int32Array(1);

/**
 * Write `n` rows of `world` from `table.staged` (same layout as `table.post`, f64 so the setter does the one
 * f32 rounding) to their bodies, with wake = true. `mask` is one mask for every row or an
 * array-like of per-row masks indexed like `rows`. A zero mask writes nothing for that row.
 */
export function writeRows(world, table, rows, n, mask) {
  const staged = table.staged;
  const records = table.records;
  const each = typeof mask !== 'number';
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    const m = each ? mask[i] : mask;
    if (m === 0) continue;
    const body = records[row].body;
    const o = row * PLANAR_STRIDE;
    if (m & BODY_TRANSLATION) {
      _vec.x = staged[o + PLANAR_TX]; _vec.y = staged[o + PLANAR_TY]; _vec.z = staged[o + PLANAR_TZ];
      body.setTranslation(_vec, true);
    }
    if (m & BODY_ROTATION) {
      _quat.x = staged[o + PLANAR_QX]; _quat.y = staged[o + PLANAR_QY];
      _quat.z = staged[o + PLANAR_QZ]; _quat.w = staged[o + PLANAR_QW];
      body.setRotation(_quat, true);
    }
    if (m & BODY_LINVEL) {
      _vec.x = staged[o + PLANAR_VX]; _vec.y = staged[o + PLANAR_VY]; _vec.z = staged[o + PLANAR_VZ];
      body.setLinvel(_vec, true);
    }
    if (m & BODY_ANGVEL) {
      _vec.x = staged[o + PLANAR_WX]; _vec.y = staged[o + PLANAR_WY]; _vec.z = staged[o + PLANAR_WZ];
      body.setAngvel(_vec, true);
    }
  }
}

/** Write one row (see writeRows). */
export function writeRow(world, table, row, mask) {
  _oneRow[0] = row;
  writeRows(world, table, _oneRow, 1, mask);
}
