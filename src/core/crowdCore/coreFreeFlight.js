// Free flight: planar rigid bodies with nothing near them fly here instead of in Rapier.
//
// The wasm crowd core runs the kernel (engine/crowd-core/src/flight.rs, cc_free_*); this file holds
// its bit-equal JS twin and the views onto the core's free-body table. Both reproduce, bit for bit
// in f32, what Rapier 0.30.1 (@dimforge/rapier3d-compat 0.19.3) does to an unconstrained dynamic
// body with Y translation and X/Z rotation locked (test/core-free-flight-parity.test.mjs runs one
// standalone Rapier world per case against both):
//  - N = numSolverIterations substeps of h = f32(f32(dt) / N), velocities read at the step start;
//    per substep x = f32(x + f32(vx*h)) (z alike) and the first-order quaternion step
//    a = f32(wy*h)*0.5, y = qy + a*qw, w = qw - a*qy, n = sqrt(y*y + w*w), q = (y/n, w/n);
//  - the velocities first take Rapier's zero force increment (v + 0: a -0 becomes +0);
//  - then once per step v *= f32(1 / f32(1 + f32(dt*linearDamping))), wy likewise with the
//    angular damping;
//  - applyImpulse: v = f32(v + f32(j*invMass)); applyTorqueImpulse about +Y:
//    wy = f32(wy + f32(m*t)), m = f32(f32(r*invI)*r), r = f32(qw*qw + qy*qy); the game's own yaw
//    kick (SG-02 owner applyYawTorqueImpulse) is instead setAngvel(wy - t/inertiaY) in f64 (yawKick).
// Every value in the table is an f32 (Float32Array columns). The rotation is Rapier's quaternion
// (0, qy, 0, qw) and wy is Rapier's angular velocity: the game's yaw is freeYawOf(qy, qw) and its
// yaw rate is -wy. The centre of mass is the body origin.
//
// Rows are dense (0..count) and order-free: removal moves the last row into the hole and reports
// which transform slot moved.
//
// B3 (behind SF_PHYS_CORE=1, src/core/physics.js): an asteroid, wreck, payload, debris or pickup
// body with nothing near it flies here instead of in Rapier. FreeFlightSet below holds those rows;
// each fixed step copies them into the core's free table, flies them and reads them back, and the
// near test (cc_near_run, twin nearPair) decides which of them Rapier must hold.

import { compileCrowdCore } from './loader.js';
import { wrapAngle } from '../projectileFlight.js';

export const FREE_NO_XF = 0xffffffff;
/** cc_ptr / cc_count table id of the free-body table. */
export const FREE_TABLE = 8;
/** Column order of the free-body table (cc_ptr(FREE_TABLE, i)); column 0 (xf) is u32, the rest f32. */
export const FREE_COLUMNS = Object.freeze(['xf', 'x', 'z', 'qy', 'qw', 'vx', 'vz', 'wy', 'linDamp', 'angDamp', 'invMass', 'invInertia']);

const fr = Math.fround;

/**
 * The JS twin of cc_free_fly: fly rows 0..n of `t` (Float32Array columns x z qy qw vx vz wy linDamp
 * angDamp) `steps` Rapier steps of timestep `dt`, each `substeps` substeps of `h`, in place.
 */
export function freeFlyBatch(t, n, steps, substeps, h, dt) {
  const { x: X, z: Z, qy: QY, qw: QW, vx: VX, vz: VZ, wy: WY, linDamp, angDamp } = t;
  h = fr(h); dt = fr(dt);
  for (let i = 0; i < n; i++) {
    const lf = fr(1 / fr(1 + fr(dt * linDamp[i])));
    const af = fr(1 / fr(1 + fr(dt * angDamp[i])));
    let x = X[i], z = Z[i], y = QY[i], w = QW[i], vx = VX[i], vz = VZ[i], wy = WY[i];
    for (let s = 0; s < steps; s++) {
      vx += 0; vz += 0; wy += 0; // Rapier's zero force increment: -0 becomes +0
      const ax = fr(vx * h), az = fr(vz * h), a = fr(wy * h) * 0.5;
      for (let k = 0; k < substeps; k++) {
        x = fr(x + ax);
        z = fr(z + az);
        const ny = fr(y + fr(a * w));
        const nw = fr(w - fr(a * y));
        const nn = fr(Math.sqrt(fr(fr(ny * ny) + fr(nw * nw))));
        y = fr(ny / nn);
        w = fr(nw / nn);
      }
      vx = fr(vx * lf); vz = fr(vz * lf); wy = fr(wy * af);
    }
    X[i] = x; Z[i] = z; QY[i] = y; QW[i] = w; VX[i] = vx; VZ[i] = vz; WY[i] = wy;
  }
}

/** applyImpulse on the plane (the JS twin of cc_free_impulse). */
export function freeImpulse(t, row, jx, jz) {
  const im = t.invMass[row];
  t.vx[row] = fr(t.vx[row] + fr(fr(jx) * im));
  t.vz[row] = fr(t.vz[row] + fr(fr(jz) * im));
}

/** applyTorqueImpulse about +Y (the JS twin of cc_free_torque_impulse). */
export function freeTorqueImpulse(t, row, torque) {
  const qy = t.qy[row], qw = t.qw[row];
  const r = fr(fr(qw * qw) + fr(qy * qy));
  const m = fr(fr(r * t.invInertia[row]) * r);
  t.wy[row] = fr(t.wy[row] + fr(m * fr(torque)));
}

/**
 * The SG-02 owner's yaw kick (sg02DynamicBodyOwner applyYawTorqueImpulse): it reads angvel().y and
 * writes setAngvel(wy - torque / inertiaY) in f64, stored as f32. This is what the game does; the
 * Rapier-API form above is what RigidBody.applyTorqueImpulse would do. JS twin of cc_free_yaw_kick.
 */
export function freeYawKick(t, row, torque, inertiaY) {
  t.wy[row] = fr(t.wy[row] - torque / inertiaY);
}

/**
 * The f32 quaternion Rapier holds for a body given the game yaw (sg02 quatFromYaw). RigidBody.setRotation
 * normalises it (`normalize` true, the default); RigidBodyDesc.setRotation stores it as given (false).
 */
export function freeQuatFromYaw(yaw, normalize = true, out = { qy: 0, qw: 1 }) {
  const qy = fr(-Math.sin(yaw / 2)), qw = fr(Math.cos(yaw / 2));
  if (!normalize) { out.qy = qy; out.qw = qw; return out; }
  const n = fr(Math.sqrt(fr(fr(qy * qy) + fr(qw * qw))));
  out.qy = fr(qy / n); out.qw = fr(qw / n);
  return out;
}

/** The game yaw of Rapier's quaternion (0, qy, 0, qw) (sg02DynamicBodyOwner yawFromQuat). */
export function freeYawOf(qy, qw) {
  return -Math.atan2(2 * (qw * qy), 1 - 2 * (qy * qy));
}

/** A JS free-body table with the core table's columns and calls (the twin backend). */
export function createFreeTable(capacity) {
  const cols = { xf: new Uint32Array(capacity).fill(FREE_NO_XF) };
  for (const name of FREE_COLUMNS) if (name !== 'xf') cols[name] = new Float32Array(capacity);
  cols.qw.fill(1);
  let count = 0;
  return {
    backend: 'js', capacity, cols,
    count: () => count,
    add(xf, x, z, qy, qw, vx, vz, wy, linDamp, angDamp, invMass, invInertia) {
      if (count >= capacity) throw new Error('free-body capacity exceeded');
      const r = count++;
      cols.xf[r] = xf; cols.x[r] = x; cols.z[r] = z; cols.qy[r] = qy; cols.qw[r] = qw;
      cols.vx[r] = vx; cols.vz[r] = vz; cols.wy[r] = wy; cols.linDamp[r] = linDamp; cols.angDamp[r] = angDamp;
      cols.invMass[r] = invMass; cols.invInertia[r] = invInertia;
      return r;
    },
    remove(row) {
      if (!(row >= 0 && row < count)) throw new Error('free-body remove of a dead row');
      const last = --count;
      if (row === last) { cols.xf[row] = FREE_NO_XF; return FREE_NO_XF; }
      for (const name of FREE_COLUMNS) cols[name][row] = cols[name][last];
      cols.xf[last] = FREE_NO_XF;
      return cols.xf[row];
    },
    reset() { for (let r = 0; r < count; r++) cols.xf[r] = FREE_NO_XF; count = 0; },
    fly(n, steps, substeps, h, dt) {
      if (n > count) throw new Error('free fly past the live rows');
      freeFlyBatch(cols, n, steps, substeps, h, dt);
    },
    impulse(row, jx, jz) { freeImpulse(cols, row, jx, jz); },
    torqueImpulse(row, torque) { freeTorqueImpulse(cols, row, torque); },
    yawKick(row, torque, inertiaY) { freeYawKick(cols, row, torque, inertiaY); },
  };
}

/**
 * The free-body table of a crowd-core instance, from its raw wasm exports (cc_init already called).
 * Same interface as createFreeTable; the columns are views onto the core's memory, which never grows
 * after cc_init, so they stay valid for the life of the instance.
 */
export function freeTableOf(exports) {
  const x = exports;
  const buf = x.memory.buffer;
  const capacity = x.cc_free_capacity();
  const cols = {};
  FREE_COLUMNS.forEach((name, c) => {
    cols[name] = c === 0 ? new Uint32Array(buf, x.cc_ptr(FREE_TABLE, c), capacity) : new Float32Array(buf, x.cc_ptr(FREE_TABLE, c), capacity);
  });
  return {
    backend: 'wasm', capacity, cols,
    count: () => x.cc_count(FREE_TABLE),
    // (xf, x, z, qy, qw, vx, vz, wy, linDamp, angDamp, invMass, invInertia) -> row
    add: x.cc_free_add,
    // (row) -> transform slot of the row moved into `row`, or FREE_NO_XF (the export returns an i32)
    remove: (row) => x.cc_free_remove(row) >>> 0,
    reset: x.cc_free_reset,
    fly: x.cc_free_fly,           // (n, steps, substeps, h, dt)
    impulse: x.cc_free_impulse,   // (row, jx, jz)
    torqueImpulse: x.cc_free_torque_impulse, // (row, torque): RigidBody.applyTorqueImpulse
    yawKick: x.cc_free_yaw_kick,  // (row, torque, inertiaY): the SG-02 owner's setAngvel kick
  };
}

// ---------------------------------------------------------------------------------------------
// B3: who flies here. Read per call, like SF_PHYS_CHAOS; default off.
// ---------------------------------------------------------------------------------------------

/** SF_PHYS_CORE=1 turns on the lean-physics core paths (each track reads it in its own modules). */
export function physicsCoreEnabled() {
  return globalThis.process?.env?.SF_PHYS_CORE === '1';
}

/** Rapier's default contact prediction distance (WU): contacts form this far apart. */
export const FREE_PREDICTION = 3.5;
/** Look-ahead in fixed ticks: relative speed times this covers the owner's per-tick mint budget. */
export const FREE_LOOKAHEAD_TICKS = 8;
/** A body in Rapier is offered back to free flight once every this many ticks ((tick + id) % 32). */
export const FREE_RECHECK_TICKS = 32;
/** Range scale to leave Rapier (hysteresis): twice the range that sends a body back. */
export const FREE_LEAVE_SCALE = 2;
/** Near-test hash cell (WU). */
export const NEAR_CELL = 128;
/** The body kinds that may fly here. */
export const FREE_FLIGHT_TYPES = Object.freeze(new Set(['asteroid', 'wreck', 'payload', 'debris', 'pickup']));

// Data stamps that bind a body to a job, set piece, line or feature owner that reads the body's
// native record or drives it. A body carrying any of them stays in Rapier.
const BOUND_DATA_KEYS = Object.freeze([
  'jobId', 'activityActorSlotId', 'ceresActivityCast', 'roomSolidId', 'worldRecordId',
  'tethered', 'tetherRole', 'tetherPayload', 'towTargetId', 'towlineMemberId', 'towlineBody',
  'latchedBy', 'latchNine', 'holdfastAnchored', 'holdfastClamp', 'fieldAnchor', 'rigWorkshopOwner',
  'cinderglassRole', 'salvageOutfitsVariant', 'orchardCollars',
]);

/**
 * The body-level half of the free-flight rule (the owner-level half, attachments and record
 * state, lives in physics.js): a loose planar body of a free kind, solid, centred on its origin,
 * with no presentation pin, telemetry reader or binding stamp. `ghost` is the material's flag.
 */
export function freeFlightKind(entity, spec, ghost = false) {
  if (!entity || entity.alive === false || entity.physicsBody === false || entity.isPlayer === true) return false;
  if (!FREE_FLIGHT_TYPES.has(entity.type)) return false;
  if (!spec || spec.dynamic !== true || !(spec.radius > 0) || spec.material === 'projectile' || ghost) return false;
  const com = spec.centerOfMass;
  if (com && ((com.x !== 0 && com.x != null) || (com.z !== 0 && com.z != null))) return false;
  if (entity.collides === false || entity.physicsTelemetryRequested === true) return false;
  if (entity.flags && entity.flags.noInterp) return false;
  const data = entity.data;
  if (data) {
    for (let i = 0; i < BOUND_DATA_KEYS.length; i++) {
      const v = data[BOUND_DATA_KEYS[i]];
      if (v !== undefined && v !== null && v !== false) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Near test. A solid is a rounded box (centre cx cz, half extents hx hz, grown by rr) moving at
// (vx, vz); a query names a solid (a circle) and a range scale k. Exactly flight.rs near_pair:
// keep the two expressions identical, so the answer never depends on which backend ran.
// ---------------------------------------------------------------------------------------------

/** cc_ptr table id of the near test; columns cx cz hx hz rr vx vz (f64), qSolid (u32), qK (f64), qOut (u8). */
export const NEAR_TABLE = 9;
export const NEAR_SOLID_COLUMNS = Object.freeze(['cx', 'cz', 'hx', 'hz', 'rr', 'vx', 'vz']);

/** True when solid b is within k * (ra + pred + |va - vb| * horizon) + k * rb of circle a. */
export function nearPair(ax, az, ar, avx, avz, k, bx, bz, bhx, bhz, brr, bvx, bvz, pred, horizon) {
  let dx = Math.abs(ax - bx) - bhx;
  if (dx < 0) dx = 0;
  let dz = Math.abs(az - bz) - bhz;
  if (dz < 0) dz = 0;
  const d = Math.sqrt(dx * dx + dz * dz);
  const rvx = avx - bvx, rvz = avz - bvz;
  const rel = Math.sqrt(rvx * rvx + rvz * rvz);
  const lim = k * (ar + pred + rel * horizon) + k * brr;
  return d <= lim;
}

function nearBrute(c, n, nq, pred, horizon) {
  const { cx, cz, hx, hz, rr, vx, vz, qSolid, qK, qOut } = c;
  let count = 0;
  for (let q = 0; q < nq; q++) {
    const a = qSolid[q], k = qK[q];
    let hit = 0;
    if (a < n) {
      const ax = cx[a], az = cz[a], ar = rr[a], avx = vx[a], avz = vz[a];
      for (let b = 0; b < n; b++) {
        if (b !== a && nearPair(ax, az, ar, avx, avz, k, cx[b], cz[b], hx[b], hz[b], rr[b], vx[b], vz[b], pred, horizon)) { hit = 1; break; }
      }
    }
    qOut[q] = hit;
    count += hit;
  }
  return count;
}

/** A JS near-test table (brute force over the exact predicate): the twin backend. */
export function createNearTable(capacity) {
  const cols = {};
  for (const name of NEAR_SOLID_COLUMNS) cols[name] = new Float64Array(capacity);
  cols.qSolid = new Uint32Array(capacity);
  cols.qK = new Float64Array(capacity);
  cols.qOut = new Uint8Array(capacity);
  return {
    backend: 'js', capacity, cols,
    run(n, nq, pred, horizon) {
      if (n > capacity || nq > capacity) throw new Error('near test past capacity');
      return nearBrute(cols, n, nq, pred, horizon);
    },
  };
}

/** The near-test table of a crowd-core instance (views onto its memory; cc_near_run). */
export function nearTableOf(exports) {
  const x = exports;
  const buf = x.memory.buffer;
  const capacity = x.cc_near_capacity();
  const cols = {};
  NEAR_SOLID_COLUMNS.forEach((name, c) => { cols[name] = new Float64Array(buf, x.cc_ptr(NEAR_TABLE, c), capacity); });
  cols.qSolid = new Uint32Array(buf, x.cc_ptr(NEAR_TABLE, 7), capacity);
  cols.qK = new Float64Array(buf, x.cc_ptr(NEAR_TABLE, 8), capacity);
  cols.qOut = new Uint8Array(buf, x.cc_ptr(NEAR_TABLE, 9), capacity);
  return {
    backend: 'wasm', capacity, cols,
    run: (n, nq, pred, horizon) => x.cc_near_run(n, nq, pred, horizon, NEAR_CELL),
  };
}

// ---------------------------------------------------------------------------------------------
// The free-flight core of this realm: one small crowd-core instance whose free table and near
// test are per-step scratch (copy in, run, read back), so any number of game states in one realm
// can use it without a holder. Until it loads (or if it cannot) the JS twins run; both are
// bit-equal, so which one ran never changes a replay.
// ---------------------------------------------------------------------------------------------

/** A standalone crowd-core instance sized for free flight (and the near test), and its free-body table. */
export async function loadFreeFlightCore(capacity = 1024, bytes = null, nearCapacity = 4096) {
  const module = bytes ? await WebAssembly.compile(bytes) : await compileCrowdCore();
  const instance = await WebAssembly.instantiate(module, {});
  const x = instance.exports;
  // Free capacity is max_ships + max_rocks; the near test is max_xf solids and max_cell_entries
  // hash entries; the other tables are minimal.
  x.cc_init(Math.max(8, nearCapacity), 1, Math.max(1, capacity - 1), 1, 1, 1, 32768, 0, 0, 1, 1, 1);
  const table = freeTableOf(x);
  table.load = x.cc_free_load;
  table.near = nearTableOf(x);
  return table;
}

let realmCore = null;
let realmCorePromise = null;
/** Load this realm's free-flight core once. Resolves to it, or null (the JS twins run). Never rejects. */
export function preloadFreeFlightCore() {
  if (!realmCorePromise) {
    realmCorePromise = loadFreeFlightCore(2048, null, 4096).then((t) => { realmCore = t; return t; }, () => null);
  }
  return realmCorePromise;
}
/** The realm's free-flight core if loaded, else null. Synchronous. */
export function freeFlightCore() { return realmCore; }

// ---------------------------------------------------------------------------------------------
// FreeFlightSet: the bodies one physics system is flying here. Rows are dense and order-free.
// The persistent per-row state is the velocity (vx vz wy, f32) and the mass properties; pose and
// rotation are rebuilt from the entity at the start of every step (x = f32(pos - origin), the
// quaternion from entity.rot), so a body rebuilt from a save flies exactly like the one that never
// left. Every value the kernel reads is an f32, as Rapier holds it.
// ---------------------------------------------------------------------------------------------

const FLY_BACK = ['x', 'z', 'qy', 'qw', 'vx', 'vz', 'wy'];
const _quat = { qy: 0, qw: 1 };

export class FreeFlightSet {
  constructor(capacity = 32) {
    this.count = 0;
    this.capacity = 0;
    this.cols = null;
    /** Row -> entity, and the global pose last published (resync check). */
    this.entities = [];
    this.pubX = null;
    this.pubZ = null;
    /** Row -> spec inertia about Y (the owner's yaw kick divides by it in f64). */
    this.inertiaY = null;
    this.rowById = new Map();
    this._grow(capacity);
  }

  _grow(capacity) {
    const old = this.cols, oldX = this.pubX, oldZ = this.pubZ, oldI = this.inertiaY;
    const cols = { xf: new Uint32Array(capacity).fill(FREE_NO_XF) };
    for (const name of FREE_COLUMNS) if (name !== 'xf') cols[name] = new Float32Array(capacity);
    cols.qw.fill(1);
    this.pubX = new Float64Array(capacity);
    this.pubZ = new Float64Array(capacity);
    this.inertiaY = new Float64Array(capacity);
    if (old) {
      for (const name of FREE_COLUMNS) cols[name].set(old[name].subarray(0, this.count));
      this.pubX.set(oldX.subarray(0, this.count));
      this.pubZ.set(oldZ.subarray(0, this.count));
      this.inertiaY.set(oldI.subarray(0, this.count));
    }
    this.cols = cols;
    this.capacity = capacity;
  }

  get size() { return this.count; }
  rowOf(id) { const r = this.rowById.get(id); return r === undefined ? -1 : r; }
  has(id) { return this.rowById.has(id); }
  entityAt(row) { return this.entities[row]; }

  /**
   * Fly `entity` from its current state: pose from the entity, velocity (vx, vz) and Rapier yaw
   * rate (wy = -angVel) given, all rounded to f32. Returns the row.
   */
  add(entity, vx, vz, wy, spec, angDamp, xf = FREE_NO_XF) {
    if (this.rowById.has(entity.id)) throw new Error('free flight: body already flying');
    if (this.count >= this.capacity) this._grow(this.capacity * 2);
    const r = this.count++;
    const c = this.cols;
    c.xf[r] = xf;
    // The attitude is minted from entity.rot as the owner mints a body, then kept exactly (f32
    // quaternion) while the body flies; only a gameplay move (resyncAttitude) rebuilds it.
    freeQuatFromYaw(finiteOr0(entity.rot), true, _quat);
    c.x[r] = 0; c.z[r] = 0; c.qy[r] = _quat.qy; c.qw[r] = _quat.qw;
    c.vx[r] = vx; c.vz[r] = vz; c.wy[r] = wy;
    c.linDamp[r] = 0;
    c.angDamp[r] = angDamp > 0 ? angDamp : 0;
    c.invMass[r] = fr(1 / fr(spec.mass));
    c.invInertia[r] = fr(1 / fr(spec.inertiaY));
    this.inertiaY[r] = spec.inertiaY;
    this.pubX[r] = +entity.pos.x;
    this.pubZ[r] = +entity.pos.z;
    this.entities[r] = entity;
    this.rowById.set(entity.id, r);
    return r;
  }

  /** Remove a row (the last row moves into it). */
  remove(row) {
    if (!(row >= 0 && row < this.count)) throw new Error('free flight: remove of a dead row');
    const e = this.entities[row];
    if (e) this.rowById.delete(e.id);
    const last = --this.count;
    if (row !== last) {
      const c = this.cols;
      for (const name of FREE_COLUMNS) c[name][row] = c[name][last];
      this.pubX[row] = this.pubX[last];
      this.pubZ[row] = this.pubZ[last];
      this.inertiaY[row] = this.inertiaY[last];
      const moved = this.entities[last];
      this.entities[row] = moved;
      this.rowById.set(moved.id, row);
    }
    this.entities[last] = undefined;
    this.cols.xf[last] = FREE_NO_XF;
  }

  clear() {
    for (let r = 0; r < this.count; r++) this.entities[r] = undefined;
    this.count = 0;
    this.rowById.clear();
  }

  /** applyImpulse on the plane (Rapier f32 math). */
  impulse(row, jx, jz) { freeImpulse(this.cols, row, jx, jz); }

  /** The owner's yaw kick: wy = f32(wy - torque / inertiaY) in f64. */
  yawKick(row, torque) { freeYawKick(this.cols, row, torque, this.inertiaY[row]); }

  /** applyImpulseAtPoint's angular half: the torque impulse (r x j).y about +Y, through the row's f32 quaternion. */
  torqueImpulse(row, torque) { freeTorqueImpulse(this.cols, row, torque); }

  /** The owner's pose resync: a gameplay move rebuilds the attitude from entity.rot. */
  resyncAttitude(row) {
    const e = this.entities[row];
    freeQuatFromYaw(finiteOr0(e && e.rot), true, _quat);
    this.cols.qy[row] = _quat.qy; this.cols.qw[row] = _quat.qw;
  }

  /** Restore an exact saved attitude (the f32 quaternion the body flew with). */
  setAttitude(row, qy, qw) {
    this.cols.qy[row] = fr(qy); this.cols.qw[row] = fr(qw);
  }

  /**
   * Fly every row `steps` Rapier steps and publish pos, vel, rot and angVel to its entity (pos and
   * vel are the entity's transform-slot columns). Position is re-read from the entity (exact: the
   * published f32 local plus the origin); the attitude is the row's own, as Rapier keeps its own. `ox, oz` is the owner's frame origin; `core` the
   * realm free-flight core or null for the JS twin.
   */
  fly(steps, substeps, h, dt, ox, oz, core = null) {
    const n = this.count;
    if (n === 0 || !(steps > 0)) return;
    const c = this.cols, ents = this.entities;
    for (let r = 0; r < n; r++) {
      const e = ents[r];
      c.x[r] = fr((+e.pos.x || 0) - ox);
      c.z[r] = fr((+e.pos.z || 0) - oz);
    }
    if (core !== null && typeof core.load === 'function' && n <= core.capacity) {
      const w = core.cols;
      for (const name of FREE_COLUMNS) w[name].set(c[name].subarray(0, n));
      core.load(n);
      core.fly(n, steps, substeps, h, dt);
      for (const name of FLY_BACK) c[name].set(w[name].subarray(0, n));
    } else {
      freeFlyBatch(c, n, steps, substeps, h, dt);
    }
    for (let r = 0; r < n; r++) {
      const e = ents[r];
      const gx = c.x[r] + ox, gz = c.z[r] + oz;
      e.pos.x = gx; e.pos.z = gz;
      e.vel.x = c.vx[r]; e.vel.z = c.vz[r];
      e.rot = wrapAngle(freeYawOf(c.qy[r], c.qw[r]));
      e.angVel = -c.wy[r] || 0; // the owner publishes -w.y || 0 (never -0)
      this.pubX[r] = gx; this.pubZ[r] = gz;
    }
  }
}

function finiteOr0(v) { return Number.isFinite(v) ? v : 0; }
