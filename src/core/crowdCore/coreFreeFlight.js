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
// which transform slot moved. Not wired into the game yet (lean physics track B, step B3 hands
// free rocks, wrecks, payloads and debris over to it).

import { compileCrowdCore } from './loader.js';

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

/** A standalone crowd-core instance sized for free flight only, and its free-body table. */
export async function loadFreeFlightCore(capacity = 1024, bytes = null) {
  const module = bytes ? await WebAssembly.compile(bytes) : await compileCrowdCore();
  const instance = await WebAssembly.instantiate(module, {});
  const x = instance.exports;
  // Free capacity is max_ships + max_rocks; the other tables are minimal.
  x.cc_init(8, 1, Math.max(1, capacity - 1), 1, 1, 1, 64, 0, 0, 1, 1, 1);
  return freeTableOf(x);
}
