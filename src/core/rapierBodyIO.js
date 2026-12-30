// Track C1 — wrapper-free batch rigid-body I/O for the pinned vendored Rapier (0.19.3).
//
// The public class accessors (`body.translation()`, `body.setLinvel(v, wake)`, ...) each wrap the
// returned wasm box in a RawVector/RawRotation object, register it with a FinalizationRegistry,
// then unregister and free it: three JS<->wasm crossings plus GC pressure per field per body. This
// module calls the same raw exports the classes call (rawrigidbodyset_rb*), reads the returned box
// straight out of wasm memory and frees it at once. No wrapper objects, no registry traffic.
//
// Layout (pinned by test/rapier-batch-io.test.mjs): a returned box is wasm-bindgen's WasmRefCell,
// a 4-byte borrow flag then the f32 payload (x,y,z for vectors, x,y,z,w for rotations). The layout
// is self-checked once per wasm instance against the raw accessor exports; on any mismatch the
// module falls back to those accessors (still wrapper-free) instead of reading guessed offsets.
//
// Values are bit-identical to the class path: both read the same f32 from the same box, and writes
// round through f32 exactly as the wasm parameter conversion does. Per body the field order is fixed:
// translation, rotation, linvel, angvel; the wake flag is passed through unchanged per call. A caller
// moving over from class setters must issue its fields in that order (or split the batch) to stay
// exact.
//
// Callers must pass live handles of `world` (a stale handle traps inside Rapier, as the class
// path does). Batch I/O exists only for worlds made by the runtime loaded through
// rapierCompatRuntime.js from the vendored bundle; `rapierBatchIOAvailable(world)` says so, and
// the owner requires this raw boundary.

import { rapierRawWasmExports } from './rapierCompatRuntime.js';

/** Floats per body in a planar body record. */
export const PLANAR_STRIDE = 13;
export const PLANAR_TX = 0;
export const PLANAR_TY = 1;
export const PLANAR_TZ = 2;
export const PLANAR_QX = 3;
export const PLANAR_QY = 4;
export const PLANAR_QZ = 5;
export const PLANAR_QW = 6;
export const PLANAR_VX = 7;
export const PLANAR_VY = 8;
export const PLANAR_VZ = 9;
export const PLANAR_WX = 10;
export const PLANAR_WY = 11;
export const PLANAR_WZ = 12;

/** Field mask bits for readPlanar / writePlanar. */
export const BODY_TRANSLATION = 1;
export const BODY_ROTATION = 2;
export const BODY_LINVEL = 4;
export const BODY_ANGVEL = 8;
export const BODY_ALL = 15;

/** Byte offset of the f32 payload inside a returned RawVector/RawRotation box (WasmRefCell). */
export const RAW_BOX_PAYLOAD_BYTE_OFFSET = 4;

const REQUIRED_EXPORTS = [
  'memory',
  'rawrigidbodyset_rbAddForce', 'rawrigidbodyset_rbAddTorque',
  'rawrigidbodyset_rbApplyImpulse', 'rawrigidbodyset_rbApplyImpulseAtPoint', 'rawrigidbodyset_rbVelocityAtPoint',
  'rawrigidbodyset_rbTranslation', 'rawrigidbodyset_rbRotation',
  'rawrigidbodyset_rbLinvel', 'rawrigidbodyset_rbAngvel',
  'rawrigidbodyset_rbSetTranslation', 'rawrigidbodyset_rbSetRotation',
  'rawrigidbodyset_rbSetLinvel', 'rawrigidbodyset_rbSetAngvel',
  'rawrigidbodyset_rbSetNextKinematicTranslation', 'rawrigidbodyset_rbSetNextKinematicRotation',
  'rawvector_new', 'rawvector_x', 'rawvector_y', 'rawvector_z',
  'rawvector_set_x', 'rawvector_set_y', 'rawvector_set_z',
  'rawrotation_new', 'rawrotation_x', 'rawrotation_y', 'rawrotation_z', 'rawrotation_w',
  '__wbg_rawvector_free', '__wbg_rawrotation_free',
];

const IO_BY_EXPORTS = new WeakMap();

/** Batch I/O bound to one wasm instance's raw exports (cached per instance). */
export function bindRapierBatchIO(exports) {
  if (!exports) return null;
  const cached = IO_BY_EXPORTS.get(exports);
  if (cached) return cached;
  for (const name of REQUIRED_EXPORTS) {
    if (name === 'memory' ? !exports.memory : typeof exports[name] !== 'function') return null;
  }
  const io = createBatchIO(exports);
  IO_BY_EXPORTS.set(exports, io);
  return io;
}

/** Batch I/O for the wasm instance that owns `world`, or null when unavailable. */
export function rapierBatchIOFor(world) {
  const raw = world?.bodies?.raw;
  const binding = raw && BODY_SET.get(raw);
  if (binding && binding.world === world) return binding.io;
  const io = world?.constructor ? bindRapierBatchIO(rapierRawWasmExports(world.constructor)) : null;
  if (raw && io) BODY_SET.set(raw, { world, io });
  return io;
}
const BODY_SET = new WeakMap();

export function rapierBatchIOAvailable(world) { return rapierBatchIOFor(world) !== null; }

/**
 * Read `n` bodies into `out` (PLANAR_STRIDE floats per body, body i at i * PLANAR_STRIDE).
 * `mask` picks fields (default BODY_ALL); unpicked slots are left untouched.
 */
export function readPlanar(world, handles, n, out, mask = BODY_ALL) {
  const io = rapierBatchIOFor(world);
  if (!io) throw new Error('rapierBatchIO: world is not from the vendored Rapier runtime');
  io.readPlanar(world, handles, n, out, mask);
  return out;
}

/**
 * Write `n` bodies from `data` (same layout as readPlanar). `mask` is a number for every body or
 * an array-like of per-body masks; `wake` is a scalar for every body (truthiness, as the class
 * setters' wasm boundary converts it; default true) or an array-like per body.
 * When provided, `rows` selects the handle/data rows in write order. Masks and wakes still
 * index the batch, so the caller can submit only the changed rows without copying their data.
 */
export function writePlanar(world, handles, n, data, mask = BODY_ALL, wake = true, rows = null) {
  const io = rapierBatchIOFor(world);
  if (!io) throw new Error('rapierBatchIO: world is not from the vendored Rapier runtime');
  io.writePlanar(world, handles, n, data, mask, wake, rows);
}

// A sustained contact needs only the first positive solver count. Impact
// placement needs the first point of every solved manifold, last finite axis wins.
export function querySolverPair(world, a, b, out = null) {
  const ptr = world.narrowPhase?.raw?.__wbg_ptr;
  const query = ptr && !Object.hasOwn(world, 'contactPair') && rapierBatchIOFor(world)?.queryPair;
  if (query) return query(ptr, a.handle, b.handle, out);
  let solved = false;
  world.contactPair?.(a, b, m => {
    if (!m.numSolverContacts()) return;
    solved = true;
    if (out) {
      const p = m.solverContactPoint(0);
      if (p) copyFinitePoint(out, p.x, p.y, p.z);
    }
  });
  return solved;
}

// Collider.castShape builds five input wrappers and materializes both witnesses
// and normals. Projectiles need just the time and second normal. Keep the
// immutable inputs and current ball per pinned runtime, never a world handle.
const BALL_CASTS = new WeakMap();

export function castProjectileBall(R, collider, x, y, z, dx, dz, radius, out, dy = 0) {
  let cast = BALL_CASTS.get(R);
  if (!cast) {
    const zero = { x: 0, y: 0, z: 0 };
    cast = {
      start: R.VectorOps.intoRaw(zero), delta: R.VectorOps.intoRaw(zero), still: R.VectorOps.intoRaw(zero),
      identity: R.RotationOps.intoRaw({ x: 0, y: 0, z: 0, w: 1 }),
      ball: null, radius: null,
    };
    BALL_CASTS.set(R, cast);
  }
  if (!cast.ball || cast.radius !== radius) {
    const shape = new R.Ball(radius).intoRaw();
    cast.ball?.free();
    cast.ball = shape;
    cast.radius = radius;
  }
  cast.start.x = x; cast.start.y = y; cast.start.z = z;
  cast.delta.x = dx; cast.delta.y = dy; cast.delta.z = dz;
  // A cast that goes nowhere never reports a hit, even from inside: ask whether the ball touches instead.
  if (dx === 0 && dy === 0 && dz === 0) {
    out.t = out.nx = out.ny = out.nz = 0;
    return collider.colliderSet.raw.coIntersectsShape(collider.handle, cast.ball, cast.start, cast.identity);
  }
  const hit = collider.colliderSet.raw.coCastShape(collider.handle, cast.still, cast.ball,
    cast.start, cast.identity, cast.delta, 0, 1, true);
  if (!hit) return false;
  try {
    out.t = hit.time_of_impact();
    const normal = hit.normal2();
    try { out.nx = normal.x; out.ny = normal.y; out.nz = normal.z; }
    finally { normal.free(); }
    return true;
  } finally { hit.free(); }
}

function copyFinitePoint(out, x, y, z) {
  if (Number.isFinite(x)) out.x = x;
  if (Number.isFinite(y)) out.y = y;
  if (Number.isFinite(z)) out.z = z;
}

function rawBodySetPtr(world) {
  const raw = world && world.bodies && world.bodies.raw;
  const ptr = raw ? raw.__wbg_ptr >>> 0 : 0;
  if (!ptr) throw new Error('rapierBatchIO: world has no live rigid-body set');
  return ptr;
}

function createBatchIO(X) {
  const memory = X.memory;
  const rbAddForce = X.rawrigidbodyset_rbAddForce;
  const rbAddTorque = X.rawrigidbodyset_rbAddTorque;
  const rbTranslation = X.rawrigidbodyset_rbTranslation;
  const rbRotation = X.rawrigidbodyset_rbRotation;
  const rbLinvel = X.rawrigidbodyset_rbLinvel;
  const rbAngvel = X.rawrigidbodyset_rbAngvel;
  const rbSetTranslation = X.rawrigidbodyset_rbSetTranslation;
  const rbSetRotation = X.rawrigidbodyset_rbSetRotation;
  const rbSetLinvel = X.rawrigidbodyset_rbSetLinvel;
  const rbSetAngvel = X.rawrigidbodyset_rbSetAngvel;
  const vecFree = X.__wbg_rawvector_free;
  const rotFree = X.__wbg_rawrotation_free;
  const vx = X.rawvector_x, vy = X.rawvector_y, vz = X.rawvector_z;
  const rx = X.rawrotation_x, ry = X.rawrotation_y, rz = X.rawrotation_z, rw = X.rawrotation_w;

  let f32 = new Float32Array(memory.buffer);
  // Memory growth detaches the old buffer (byteLength 0); every getter call may allocate.
  const view = () => (f32.byteLength === 0 ? (f32 = new Float32Array(memory.buffer)) : f32);
  const PAYLOAD = RAW_BOX_PAYLOAD_BYTE_OFFSET >>> 2;
  const direct = layoutMatches(X, view, PAYLOAD);

  // Each call borrows its inputs synchronously. An off-centre impulse
  // needs both vectors live at once. Both belong to the wasm instance.
  function vectorSlot() {
    const ptr = X.rawvector_new(0, 0, 0) >>> 0;
    const at = (ptr >>> 2) + PAYLOAD;
    const set = direct
      ? (x, y, z) => { const f = view(); f[at] = x; f[at + 1] = y; f[at + 2] = z; }
      : (x, y, z) => { X.rawvector_set_x(ptr, x); X.rawvector_set_y(ptr, y); X.rawvector_set_z(ptr, z); };
    return { ptr, set };
  }
  const { ptr: scratch, set: setScratch } = vectorSlot();
  const point = vectorSlot();
  function impulse(world, handle, v, wake, at) {
    const set = rawBodySetPtr(world);
    setScratch(v.x, v.y, v.z);
    if (at) {
      point.set(at.x, at.y, at.z);
      X.rawrigidbodyset_rbApplyImpulseAtPoint(set, handle, scratch, point.ptr, wake);
    } else X.rawrigidbodyset_rbApplyImpulse(set, handle, scratch, wake);
  }
  // A wake test only consumes the boolean result of a unit-time cast.
  // Skip turning a native hit into four witness/normal vectors and a collider.
  function sweepHits(a, delta, b, still) {
    const ptr = a.colliderSet?.raw?.__wbg_ptr;
    if (!ptr || !X.rawcolliderset_coCastCollider || !X.__wbg_rawcollidershapecasthit_free) {
      return !!a.castCollider(delta, b, still, 0, 1, false);
    }
    setScratch(delta.x, delta.y, delta.z);
    point.set(still.x, still.y, still.z);
    const hit = X.rawcolliderset_coCastCollider(ptr, a.handle, scratch, b.handle, point.ptr, 0, 1, false) >>> 0;
    if (hit) X.__wbg_rawcollidershapecasthit_free(hit, 0);
    return hit !== 0;
  }

  function translationInto(world, handle, out) {
    return readVectorInto(rbTranslation(rawBodySetPtr(world), handle) >>> 0, out);
  }

  // One immutable shape and rotation for a whole fracture search. This is the
  // same signed separation test as Collider.contactShape, without materializing
  // a pair of witness points and normals at each blocked position.
  function ballProbe(world, radius) {
    const set = world.colliders?.raw?.__wbg_ptr;
    if (!set || !X.rawshape_ball || !X.rawcolliderset_coContactShape || !X.rawshapecontact_distance
      || !X.__wbg_rawshapecontact_free || !X.__wbg_rawshape_free) return null;
    const shape = X.rawshape_ball(radius) >>> 0;
    const rotation = X.rawrotation_new(0, 0, 0, 1) >>> 0;
    return {
      touches(collider, at) {
        setScratch(at.x, at.y, at.z);
        const hit = X.rawcolliderset_coContactShape(set, collider.handle, shape, scratch, rotation, 0) >>> 0;
        if (!hit) return false;
        try { return X.rawshapecontact_distance(hit) <= 0; }
        finally { X.__wbg_rawshapecontact_free(hit, 0); }
      },
      free() { rotFree(rotation, 0); X.__wbg_rawshape_free(shape, 0); },
    };
  }

  function velocityAtPoint(world, handle, at, out) {
    setScratch(at.x, at.y, at.z);
    const p = X.rawrigidbodyset_rbVelocityAtPoint(rawBodySetPtr(world), handle, scratch) >>> 0;
    return readVectorInto(p, out);
  }

  // Contact callbacks borrow the event/manifold. Only the vector returned by
  // its accessor is owned here and must be freed, just like a body getter.
  function maxForceDirection(event, out) {
    const ptr = event.raw?.__wbg_ptr;
    if (!ptr || !X.rawcontactforceevent_max_force_direction) return event.maxForceDirection();
    return readVectorInto(X.rawcontactforceevent_max_force_direction(ptr) >>> 0, out);
  }

  // Match NarrowPhase.contactPair without registering short-lived pair and
  // manifold wrappers. The two owned handles nest, including on early exit.
  const queryPair = X.rawnarrowphase_contact_pair && X.rawcontactpair_numContactManifolds
    && X.rawcontactpair_contactManifold && X.rawcontactmanifold_num_solver_contacts
    && X.rawcontactmanifold_solver_contact_point && X.__wbg_rawcontactmanifold_free
    && X.__wbg_rawcontactpair_free && function (ptr, a, b, out) {
      const pair = X.rawnarrowphase_contact_pair(ptr, a, b) >>> 0;
      if (!pair) return false;
      let solved = false;
      try {
        for (let i = 0, n = X.rawcontactpair_numContactManifolds(pair) >>> 0; i < n; i++) {
          const manifold = X.rawcontactpair_contactManifold(pair, i) >>> 0;
          if (!manifold) continue;
          try {
            if (!X.rawcontactmanifold_num_solver_contacts(manifold)) continue;
            if (!out) return true;
            solved = true;
            const p = X.rawcontactmanifold_solver_contact_point(manifold, 0) >>> 0;
            if (p) {
              readVec(p, singleData, 0);
              copyFinitePoint(out, singleData[0], singleData[1], singleData[2]);
            }
          } finally { X.__wbg_rawcontactmanifold_free(manifold, 0); }
        }
      } finally { X.__wbg_rawcontactpair_free(pair, 0); }
      return solved;
    };

  function readVectorInto(p, out) {
    readVec(p, singleData, 0);
    out.x = singleData[0]; out.y = singleData[1]; out.z = singleData[2];
    return out;
  }

  // Like the velocity setters, the control calls borrow a RawVector synchronously.
  // Keep the same f32 boundary without allocating a vector and registry entry per axis.
  function addPlaneForce(world, handle, x, z) {
    setScratch(x, 0, z);
    rbAddForce(rawBodySetPtr(world), handle, scratch, true);
  }

  function addYawTorque(world, handle, y) {
    setScratch(0, y, 0);
    rbAddTorque(rawBodySetPtr(world), handle, scratch, true);
  }

  function readVec(ptr, out, o) {
    if (direct) {
      const f = view(), b = (ptr >>> 2) + PAYLOAD;
      out[o] = f[b]; out[o + 1] = f[b + 1]; out[o + 2] = f[b + 2];
    } else {
      out[o] = vx(ptr); out[o + 1] = vy(ptr); out[o + 2] = vz(ptr);
    }
    vecFree(ptr, 0);
  }

  function readBodyAt(set, h, out, o, mask) {
    if (mask & BODY_TRANSLATION) readVec(rbTranslation(set, h) >>> 0, out, o + PLANAR_TX);
    if (mask & BODY_ROTATION) {
      const p = rbRotation(set, h) >>> 0;
      if (direct) {
        const f = view(), b = (p >>> 2) + PAYLOAD;
        out[o + PLANAR_QX] = f[b]; out[o + PLANAR_QY] = f[b + 1];
        out[o + PLANAR_QZ] = f[b + 2]; out[o + PLANAR_QW] = f[b + 3];
      } else {
        out[o + PLANAR_QX] = rx(p); out[o + PLANAR_QY] = ry(p);
        out[o + PLANAR_QZ] = rz(p); out[o + PLANAR_QW] = rw(p);
      }
      rotFree(p, 0);
    }
    if (mask & BODY_LINVEL) readVec(rbLinvel(set, h) >>> 0, out, o + PLANAR_VX);
    if (mask & BODY_ANGVEL) readVec(rbAngvel(set, h) >>> 0, out, o + PLANAR_WX);
  }

  function readRow(world, handles, row, out, mask) {
    readBodyAt(rawBodySetPtr(world), handles[row], out, row * PLANAR_STRIDE, mask);
  }

  function readPlanar(world, handles, n, out, mask = BODY_ALL) {
    const set = rawBodySetPtr(world);
    if (out.length < n * PLANAR_STRIDE) throw new RangeError('rapierBatchIO: out is shorter than n * PLANAR_STRIDE');
    for (let i = 0, o = 0; i < n; i++, o += PLANAR_STRIDE) {
      readBodyAt(set, handles[i], out, o, mask);
    }
  }

  function writePlanar(world, handles, n, data, mask = BODY_ALL, wake = true, rows = null) {
    const set = rawBodySetPtr(world);
    if (rows === null && data.length < n * PLANAR_STRIDE) throw new RangeError('rapierBatchIO: data is shorter than n * PLANAR_STRIDE');
    const maskEach = typeof mask === 'number' ? -1 : 0;
    const wakeEach = wake === null || typeof wake !== 'object' ? -1 : 0;
    const allMask = maskEach ? mask | 0 : 0;
    const allWake = wakeEach ? (wake ? 1 : 0) : 0;
    for (let i = 0; i < n; i++) {
      const m = maskEach ? allMask : mask[i] | 0;
      if (!m) continue;
      const w = wakeEach ? allWake : (wake[i] ? 1 : 0);
      const row = rows === null ? i : rows[i];
      const h = handles[row];
      const o = row * PLANAR_STRIDE;
      if (m & BODY_TRANSLATION) rbSetTranslation(set, h, data[o], data[o + 1], data[o + 2], w);
      if (m & BODY_ROTATION) {
        rbSetRotation(set, h, data[o + PLANAR_QX], data[o + PLANAR_QY], data[o + PLANAR_QZ], data[o + PLANAR_QW], w);
      }
      if (m & BODY_LINVEL) {
        setScratch(data[o + PLANAR_VX], data[o + PLANAR_VY], data[o + PLANAR_VZ]);
        rbSetLinvel(set, h, scratch, w);
      }
      if (m & BODY_ANGVEL) {
        setScratch(data[o + PLANAR_WX], data[o + PLANAR_WY], data[o + PLANAR_WZ]);
        rbSetAngvel(set, h, scratch, w);
      }
    }
  }

  function setVelocity(world, handle, x, y, z, wake, angular) {
    setScratch(x, y, z);
    const set = rawBodySetPtr(world);
    if (angular) rbSetAngvel(set, handle, scratch, wake);
    else rbSetLinvel(set, handle, scratch, wake);
  }
  return Object.freeze({ readPlanar, readRow, readBodyAt, writePlanar, addPlaneForce, addYawTorque, impulse, velocityAtPoint,
    maxForceDirection, queryPair, sweepHits, translationInto, ballProbe, setVelocity, direct, scratchPtr: scratch });
}

// Allocate one vector and one rotation, compare the payload read from memory against the raw
// accessors, free both. True only when the pinned WasmRefCell layout holds for this instance.
function layoutMatches(X, view, payload) {
  let v = 0, q = 0;
  try {
    v = X.rawvector_new(1.25, -2.5, 3.75) >>> 0;
    q = X.rawrotation_new(0.125, -0.25, 0.5, 0.75) >>> 0;
    if ((v & 3) !== 0 || (q & 3) !== 0) return false;
    const f = view(), bv = (v >>> 2) + payload, bq = (q >>> 2) + payload;
    return f[bv] === X.rawvector_x(v) && f[bv + 1] === X.rawvector_y(v) && f[bv + 2] === X.rawvector_z(v)
      && f[bv] === 1.25 && f[bv + 1] === -2.5 && f[bv + 2] === 3.75
      && f[bq] === X.rawrotation_x(q) && f[bq + 1] === X.rawrotation_y(q)
      && f[bq + 2] === X.rawrotation_z(q) && f[bq + 3] === X.rawrotation_w(q)
      && f[bq + 3] === 0.75;
  } catch (_) {
    return false;
  } finally {
    if (v) X.__wbg_rawvector_free(v, 0);
    if (q) X.__wbg_rawrotation_free(q, 0);
  }
}

// Single operations share the same raw boundary as the table passes.
const singleData = new Float64Array(PLANAR_STRIDE);
function singleIO(body) {
  const binding = BODY_SET.get(body.rawSet);
  if (!binding) throw new Error('rapierBodyIO: body has no registered world');
  return binding;
}
/** Read one current body into a caller-owned PLANAR_STRIDE row. */
export function readBodyInto(body, out, mask = BODY_ALL) {
  const { world, io } = singleIO(body);
  io.readBodyAt(rawBodySetPtr(world), body.handle, out, 0, mask);
  return out;
}
// Solver temporaries can borrow a destination. Omit it for evidence, saves
// and any value that leaves the immediate caller.
function singleRead(body, mask, offset, value = {}, rotation = false) {
  readBodyInto(body, singleData, mask);
  value.x = singleData[offset];
  value.y = singleData[offset + 1];
  value.z = singleData[offset + 2];
  if (rotation) value.w = singleData[offset + 3];
  return value;
}
export function bodyTranslation(body, out) { return singleRead(body, BODY_TRANSLATION, PLANAR_TX, out); }
export function bodyRotation(body, out) { return singleRead(body, BODY_ROTATION, PLANAR_QX, out, true); }
export function bodyLinvel(body, out) { return singleRead(body, BODY_LINVEL, PLANAR_VX, out); }
export function bodyAngvel(body, out) { return singleRead(body, BODY_ANGVEL, PLANAR_WX, out); }
// Pose setters take scalars already. Velocity setters borrow the same
// scratch vector as batch writes. Neither needs a synthetic one-row batch.
export function setBodyTranslationXYZ(body, x, y, z, wake = true) { body.rawSet.rbSetTranslation(body.handle, x, y, z, wake); }
export function setBodyTranslation(body, v, wake) { setBodyTranslationXYZ(body, v.x, v.y, v.z, wake); }
export function setBodyRotation(body, q, wake = true) { body.rawSet.rbSetRotation(body.handle, q.x, q.y, q.z, q.w, wake); }
export function setBodyYaw(body, yaw) {
  body.rawSet.rbSetRotation(body.handle, 0, -Math.sin(yaw / 2), 0, Math.cos(yaw / 2), true);
}
export function setBodyLinvelXYZ(body, x, y, z, wake = true) {
  const { world, io } = singleIO(body);
  io.setVelocity(world, body.handle, x, y, z, wake, false);
}
export function setBodyLinvel(body, v, wake) { setBodyLinvelXYZ(body, v.x, v.y, v.z, wake); }
export function setBodyAngvelXYZ(body, x, y, z, wake = true) {
  const { world, io } = singleIO(body);
  io.setVelocity(world, body.handle, x, y, z, wake, true);
}
export function setBodyAngvel(body, v, wake) { setBodyAngvelXYZ(body, v.x, v.y, v.z, wake); }
export function applyBodyImpulse(body, impulse, wake, point = null) {
  const binding = BODY_SET.get(body.rawSet);
  if (binding) binding.io.impulse(binding.world, body.handle, impulse, wake, point);
  else if (point) body.applyImpulseAtPoint(impulse, point, wake);
  else body.applyImpulse(impulse, wake);
}
export function bodyVelocityAtPoint(body, point, out) {
  const binding = BODY_SET.get(body.rawSet);
  return binding ? binding.io.velocityAtPoint(binding.world, body.handle, point, out) : body.velocityAtPoint(point);
}
export function setBodyNextKinematicTranslation(body, v) {
  body.rawSet.rbSetNextKinematicTranslation(body.handle, v.x, v.y, v.z);
}
export function setBodyType(body, type, wake) { body.setBodyType(type, wake); }
export function wakeBody(body) { body.wakeUp(); }
export function sleepBody(body) { body.sleep(); }


export function readRow(world, table, row, mask) {
  const io = rapierBatchIOFor(world);
  if (!io) throw new Error('rapierBodyIO: raw boundary unavailable');
  io.readRow(world, table.handle, row, table.post, mask);
}
export function writeRows(world, table, rows, n, mask) {
  const io = rapierBatchIOFor(world);
  if (!io) throw new Error('rapierBodyIO: raw boundary unavailable');
  io.writePlanar(world, table.handle, n, table.staged, mask, true, rows);
}
const oneRow = new Int32Array(1);
export function writeRow(world, table, row, mask) {
  oneRow[0] = row;
  writeRows(world, table, oneRow, 1, mask);
}
