// Projectile flight. Bullets are not Rapier bodies: they fly here, once per native fixed step, with
// exactly the f32 arithmetic Rapier used for a free ghost body, and do their damage through the
// swept segment in physics.sweepProjectiles.
//
// The Rapier facts this reproduces (measured against a standalone Rapier world and the lock replays):
//  - a free body advances in N = numSolverIterations substeps of h = f32(f32(dt) / N), each
//    p = f32(p + f32(v * h)); velocity reads back as f32;
//  - a body's facing is published through its f32 unit quaternion (y = -sin(r/2), w = cos(r/2),
//    normalised in f32), so the published rot is the yaw of THAT quaternion, not the entity's own;
//  - the body is rebuilt from the entity when the entity moved more than POSE_RESYNC (a gameplay move
//    such as a bounce), and a queued bounce continuation overrides velocity and yaw.
// Known residual: on a rare tick Rapier splits the whole world step at a CCD impact time (internal to
// Rapier) and bodies land a few f32 ulps off the uniform-substep result. Bullets do not reproduce
// that, by design.
//
// `flyBatch` is the part the wasm crowd core also implements (engine/crowd-core, cc_fly_batch); this
// file is the reference the cargo and node parity tests hold it to.

export const GHOST_RESYNC_EPS2 = 1e-4;
const fr = Math.fround;

/** The kernel: advance `count` bullets `steps` native steps in place. x,z,vx,vz hold f32 values. */
export function flyBatch(x, z, vx, vz, count, steps, substeps, h) {
  for (let i = 0; i < count; i++) {
    let px = x[i], pz = z[i];
    const ax = vx[i], az = vz[i];
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < substeps; k++) {
        px = fr(px + fr(ax * h));
        pz = fr(pz + fr(az * h));
      }
    }
    x[i] = px; z[i] = pz;
  }
}

/** The yaw Rapier reads back for a body whose yaw was set to `yaw` (f32 unit quaternion). */
export function quantizedYaw(yaw) {
  let qy = fr(-Math.sin(yaw / 2)), qw = fr(Math.cos(yaw / 2));
  const qn = fr(Math.sqrt(fr(fr(qy * qy) + fr(qw * qw))));
  qy = fr(qy / qn); qw = fr(qw / qn);
  return wrapAngle(-Math.atan2(2 * (qw * qy), 1 - 2 * (qy * qy)));
}

export function wrapAngle(value) {
  let out = Number.isFinite(value) ? value : 0;
  if (Math.abs(out) > Math.PI * 3) out %= Math.PI * 2;
  while (out <= -Math.PI) out += Math.PI * 2;
  while (out > Math.PI) out -= Math.PI * 2;
  return out;
}

// The wasm crowd core runs the same kernel (engine/crowd-core cc_fly_batch). It is loaded once, async,
// from the committed .wasm; until it loads (or if it cannot) the JS reference above runs. Both are
// bit-equal (test/projectile-flight-parity.test.mjs), so which one ran never changes a replay.
let wasmFly = null;
let wasmTried = false;
export async function initProjectileFlightCore() {
  if (wasmTried) return wasmFly !== null;
  wasmTried = true;
  try {
    const { loadCrowdCore } = await import('./crowdCore/loader.js');
    const core = await loadCrowdCore({ maxXf: 8, maxShips: 8, maxRocks: 8, maxBullets: 8192, maxPickups: 8, maxHits: 8, maxCellEntries: 64, cols: 2, rows: 2 });
    wasmFly = core.fly;
  } catch { wasmFly = null; }
  return wasmFly !== null;
}
export function projectileFlightBackend() { return wasmFly ? 'wasm' : 'js'; }

let cap = 0;
let X, Z, VX, VZ;
function grow(n) {
  if (n <= cap) return;
  cap = Math.max(64, n * 2);
  X = new Float64Array(cap); Z = new Float64Array(cap); VX = new Float64Array(cap); VZ = new Float64Array(cap);
}
const batch = [];

/**
 * Fly every live projectile one native step batch. `ctx`: { steps, substeps, h, ox, oz (frame origin),
 * consumeCommand(e) -> {impulses}|null, invMassOf(e), consumeContinuation(e) -> {velocity, yaw}|null }.
 * Per-entity body state lives on `e._ghost` ({x,z,vx,vz,yaw} in the origin frame, f32 values).
 */
export function flyProjectiles(list, ctx) {
  const { steps, substeps, h, ox, oz } = ctx;
  batch.length = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive || e.type !== 'projectile' || e.physicsBody === false || !e.vel) continue;
    const pos = e.pos, vel = e.vel;
    let b = e._ghost;
    const lx = (+pos.x || 0) - ox, lz = (+pos.z || 0) - oz;
    if (b !== undefined) {
      const dx = lx - b.x, dz = lz - b.z;
      if (dx * dx + dz * dz > GHOST_RESYNC_EPS2) b = undefined; // a gameplay move: rebuild where the entity is
    }
    if (b === undefined) {
      b = e._ghost = { x: fr(lx), z: fr(lz), vx: fr(+vel.x || 0), vz: fr(+vel.z || 0), yaw: Number.isFinite(e.rot) ? e.rot : 0, rot: NaN };
    } else if (e.data && e.data.kind === 'missile') {
      // a steered round: the sim rewrites vel every tick and the body follows it
      const gx = +vel.x || 0, gz = +vel.z || 0;
      if ((b.vx - gx) * (b.vx - gx) + (b.vz - gz) * (b.vz - gz) > 1e-6) { b.vx = fr(gx); b.vz = fr(gz); }
    }
    let yawSet = b.rot !== b.rot;
    const command = ctx.consumeCommand(e);
    if (command && command.impulses && command.impulses.length) {
      const invMass = fr(1 / fr(ctx.massOf(e)));
      for (const impulse of command.impulses) {
        b.vx = fr(b.vx + fr(fr(+impulse.x || 0) * invMass));
        b.vz = fr(b.vz + fr(fr(+impulse.z || 0) * invMass));
      }
    }
    const cont = ctx.consumeContinuation(e);
    if (cont) {
      // the bounce: the body takes the entity's (already nudged) pose, the outgoing velocity and yaw
      b.x = fr(lx); b.z = fr(lz);
      b.vx = fr(+cont.velocity.x || 0); b.vz = fr(+cont.velocity.z || 0);
      b.yaw = wrapAngle(cont.yaw); yawSet = true;
    }
    if (yawSet) { b.rot = quantizedYaw(b.yaw); }
    batch.push(e);
  }
  const n = batch.length;
  if (n === 0) return;
  grow(n);
  for (let i = 0; i < n; i++) { const b = batch[i]._ghost; X[i] = b.x; Z[i] = b.z; VX[i] = b.vx; VZ[i] = b.vz; }
  if (wasmFly && n <= wasmFly.capacity) {
    wasmFly.x.set(X.subarray(0, n)); wasmFly.z.set(Z.subarray(0, n));
    wasmFly.vx.set(VX.subarray(0, n)); wasmFly.vz.set(VZ.subarray(0, n));
    wasmFly.run(n, steps, substeps, h);
    X.set(wasmFly.x.subarray(0, n)); Z.set(wasmFly.z.subarray(0, n));
  } else (ctx.fly || flyBatch)(X, Z, VX, VZ, n, steps, substeps, h);
  for (let i = 0; i < n; i++) {
    const e = batch[i], b = e._ghost;
    b.x = X[i]; b.z = Z[i];
    e.pos.x = b.x + ox; e.pos.z = b.z + oz;
    e.vel.x = b.vx; e.vel.z = b.vz;
    e.rot = b.rot;
  }
  batch.length = 0;
}
