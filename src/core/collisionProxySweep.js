import { physicsBodyNativeReady } from './physicsAuthority.js';
import { queryStepCandidates, queryStepVolley, STEP_MASK } from './spatialQuery.js';
// Projectile-disc narrow phase over the same resolved world primitives as Rapier/LOS.
// This is a query only: the projectile owner retains filtering, ordering and damage receipts.
import { sweepConvexHullInto } from './convexHullQuery.js';
import { proxyScaleFor, borrowProxyWorldPrimitives } from '../data/collisionProxyManifests.js';

// Bound the whole flight segment, including the measured hull overhang. The
// projectile owner still selects the earliest exact contact and resolves ties.
export function queryProxySweepCandidates(state, start, end, radius, hullPadding, out, group = null) {
  if (group) return queryStepVolley(state, start, end, radius + hullPadding, out, group);
  return queryStepCandidates(state, start, radius + hullPadding, out, STEP_MASK.COLLIDERS, end);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function circleEntry(sx, sz, dx, dz, cx, cz, r) {
  const x = sx - cx, z = sz - cz;
  const c = x * x + z * z - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a === 0) return Infinity;
  const b = x * dx + z * dz, disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}
function boxEntry(sx, sz, dx, dz, hx, hz) {
  let lo = 0, hi = 1;
  // This runs for every candidate primitive. Keep the slab test allocation-free.
  if (dx === 0) {
    if (Math.abs(sx) > hx) return Infinity;
  } else {
    const a = (-hx - sx) / dx, b = (hx - sx) / dx;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo > hi) return Infinity;
  }
  if (dz === 0) {
    if (Math.abs(sz) > hz) return Infinity;
  } else {
    const a = (-hz - sz) / dz, b = (hz - sz) / dz;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo > hi) return Infinity;
  }
  return lo;
}
// Reused frame scratch: primitiveEntry/sweepCollisionProxyInto consume the
// fields synchronously within the call, so no caller can observe a stale frame
// (the previous code allocated one object per primitive per candidate).
const FRAME = { x: 0, z: 0, c: 1, s: 0, hx: 0, hz: 0 };
const _localA = { x: 0, z: 0 }, _localB = { x: 0, z: 0 };
function frameInto(out, p) {
  if (p.kind === 'capsule') {
    const dx = p.bx - p.ax, dz = p.bz - p.az, length = Math.hypot(dx, dz);
    out.x = (p.ax + p.bx) / 2; out.z = (p.az + p.bz) / 2;
    out.c = length ? dx / length : 1; out.s = length ? dz / length : 0;
    out.hx = length / 2; out.hz = 0;
    return out;
  }
  out.x = p.x; out.z = p.z; out.c = Math.cos(p.rot); out.s = Math.sin(p.rot);
  out.hx = p.hx; out.hz = p.hz;
  return out;
}
/** How far along the step (dx, dz) from `a`, 0..1, a disc meets one world primitive; Infinity for a miss. */
export function primitiveEntry(p, a, radius, dx, dz) {
  if (p.kind === 'circle') return circleEntry(a.x, a.z, dx, dz, p.x, p.z, p.r + radius);
  const f = frameInto(FRAME, p), x = a.x - f.x, z = a.z - f.z;
  const sx = x * f.c + z * f.s, sz = -x * f.s + z * f.c;
  const vx = dx * f.c + dz * f.s, vz = -dx * f.s + dz * f.c;
  const r = radius + (p.kind === 'capsule' ? p.r : 0);
  // Minkowski sum with a disc: two rectangular strips and round corners. Merely
  // padding both box half-extents would invent solid square corners in empty space.
  if (r === 0) return boxEntry(sx, sz, vx, vz, f.hx, f.hz);
  const t = Math.min(boxEntry(sx, sz, vx, vz, f.hx + r, f.hz),
    boxEntry(sx, sz, vx, vz, f.hx, f.hz + r));
  if (t === 0 || r <= 0) return t;
  // A capsule's two corners at each end coincide. Test each round end once.
  if (f.hz === 0) return Math.min(t,
    circleEntry(sx, sz, vx, vz, -f.hx, 0, r),
    circleEntry(sx, sz, vx, vz, f.hx, 0, r));
  return Math.min(t,
    circleEntry(sx, sz, vx, vz, -f.hx, -f.hz, r),
    circleEntry(sx, sz, vx, vz, -f.hx, f.hz, r),
    circleEntry(sx, sz, vx, vz, f.hx, -f.hz, r),
    circleEntry(sx, sz, vx, vz, f.hx, f.hz, r));
}

/** compactHull is already entity-local in Rapier, without primitive approach/articulation. */
export function sweepCompactHullInto(out, entity, manifest, start, end, radius = 0) {
  if(!physicsBodyNativeReady(entity)){out.hit=false;return false;}
  if (!manifest?.compactHull) return null;
  const scale = proxyScaleFor(entity, manifest), rot = Number.isFinite(entity.rot) ? entity.rot : 0;
  const c = Math.cos(rot), s = Math.sin(rot);
  const px = entity.pos?.x || 0, pz = entity.pos?.z || 0;
  // Same local transform as the former allocating closure, written into reused
  // point scratches (sweepConvexHullInto reads them synchronously, never retains).
  const localA = _localA, localB = _localB;
  localA.x = ((start.x - px) * c + (start.z - pz) * s) / scale;
  localA.z = (-(start.x - px) * s + (start.z - pz) * c) / scale;
  localB.x = ((end.x - px) * c + (end.z - pz) * s) / scale;
  localB.z = (-(end.x - px) * s + (end.z - pz) * c) / scale;
  const result = sweepConvexHullInto(out, manifest.compactHull, localA, localB, radius / scale);
  if (result) {
    const nx = out.nx, nz = out.nz;
    out.x = start.x + (end.x - start.x) * out.t;
    out.z = start.z + (end.z - start.z) * out.t;
    out.nx = nx * c - nz * s; out.nz = nx * s + nz * c;
  }
  return result;
}

/** First projectile-centre contact with a resolved compound; false means a real gap. */
export function sweepCollisionProxyInto(out, entity, manifest, start, end, radius = 0) {
  const compact = sweepCompactHullInto(out, entity, manifest, start, end, radius);
  if (compact !== null) return compact;
  let t = Infinity, solid = null;
  const dx = end.x - start.x, dz = end.z - start.z;
  const r = Math.max(0, radius);
  for (const p of borrowProxyWorldPrimitives(entity, manifest)) {
    const entry = primitiveEntry(p, start, r, dx, dz);
    if (entry < t) { t = entry; solid = p; if (t === 0) break; }
  }
  out.hit = solid !== null;
  if (!solid) return false;
  out.t = t;
  out.x = start.x + (end.x - start.x) * t;
  out.z = start.z + (end.z - start.z) * t;
  let nx, nz;
  if (solid.kind === 'circle') {
    nx = out.x - solid.x; nz = out.z - solid.z;
  } else {
    const f = frameInto(FRAME, solid), x = out.x - f.x, z = out.z - f.z;
    const lx = x * f.c + z * f.s, lz = -x * f.s + z * f.c;
    const ox = lx - clamp(lx, -f.hx, f.hx), oz = lz - clamp(lz, -f.hz, f.hz);
    nx = ox * f.c - oz * f.s; nz = ox * f.s + oz * f.c;
  }
  let length = Math.hypot(nx, nz);
  if (!(length > 0)) {
    nx = start.x - end.x; nz = start.z - end.z;
    length = Math.hypot(nx, nz) || 1;
  }
  out.nx = nx / length; out.nz = nz / length;
  return true;
}
