import { physicsBodyNativeReady } from './physicsAuthority.js';
import { queryStepCandidates, orderStepBodies, STEP_MASK } from './spatialQuery.js';
// Projectile-disc narrow phase over the same resolved world primitives as Rapier/LOS.
// This is a query only: the projectile owner retains filtering, ordering and damage receipts.
import { boxEntry, sweepConvexHullInto } from './convexHullQuery.js';
import { proxyScaleFor, borrowProxyWorldPrimitives } from '../data/collisionProxyManifests.js';
import { clampNumber } from './math.js';

// Bound the whole flight segment, including the measured hull overhang. The
// projectile owner still selects the earliest exact contact and resolves ties.
// Fraction of a physical bin, matching the volley box margin in spatialQuery.
const SWEEP_BOX_EXTRA = 20;
export function queryProxySweepCandidates(state, start, end, radius, hullPadding, out, group = null) {
  if (!group) return queryStepCandidates(state, start, radius + hullPadding, out, STEP_MASK.COLLIDERS, end);
  const r = radius + hullPadding;
  if (!(r >= 0)) { group.radius = -1; out.length = 0; return out; }
  const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
  const top = Math.min(start.z, end.z), bottom = Math.max(start.z, end.z);
  const within = group.radius >= r && left >= group.lo.x && right <= group.hi.x && top >= group.lo.z && bottom <= group.hi.z;
  if (!within) {
    // Grow-only box: the sweep seeds the union of every segment, so one
    // gather serves the whole step. A banked round regathers a superset.
    const extra = group.seeded ? 0 : SWEEP_BOX_EXTRA;
    group.lo.x = group.lo.x === undefined ? left - extra : Math.min(group.lo.x, left - extra);
    group.lo.z = group.lo.z === undefined ? top - extra : Math.min(group.lo.z, top - extra);
    group.hi.x = group.hi.x === undefined ? right + extra : Math.max(group.hi.x, right + extra);
    group.hi.z = group.hi.z === undefined ? bottom + extra : Math.max(group.hi.z, bottom + extra);
    group.radius = Math.max(group.gatherRadius || 0, r);
    queryStepCandidates(state, group.lo, group.radius, group.rows, STEP_MASK.COLLIDERS, group.hi);
  }
  let count = 0;
  for (let i = 0; i < group.rows.length; i++) {
    const body = group.rows[i], pos = body.pos;
    const reach = r + (body.radius || 0);
    const x = pos.x;
    if (x < left - reach || x > right + reach) continue;
    const z = pos.z;
    if (z < top - reach || z > bottom + reach) continue;
    out[count++] = body;
  }
  out.length = count;
  return orderStepBodies(state, out);
}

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
// Reused frame scratch: primitiveEntry/sweepCollisionProxyInto consume the
// fields synchronously within the call, so no caller can observe a stale frame
// (the previous code allocated one object per primitive per candidate).
const FRAME = { x: 0, z: 0, c: 1, s: 0, hx: 0, hz: 0 };
const HIT_FRAME = { ...FRAME };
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
export function primitiveEntry(p, a, radius, dx, dz, frame = FRAME) {
  if (p.kind === 'circle') return circleEntry(a.x, a.z, dx, dz, p.x, p.z, p.r + radius);
  const f = frameInto(frame, p), x = a.x - f.x, z = a.z - f.z;
  const sx = x * f.c + z * f.s, sz = -x * f.s + z * f.c;
  const vx = dx * f.c + dz * f.s, vz = -dx * f.s + dz * f.c;
  const r = radius + (p.kind === 'capsule' ? p.r : 0);
  // Minkowski sum with a disc: two rectangular strips and round corners. Merely
  // padding both box half-extents would invent solid square corners in empty space.
  if (r === 0) return boxEntry(sx, sz, vx, vz, f.hx, f.hz);
  // Reject the whole rounded box before solving its two strips and corner
  // discs. Expand the segment bounds by a roundoff allowance for long rays
  // near tangency. Every possible contact still uses the original equations.
  const ex = sx + vx, ez = sz + vz;
  const slack = 1e-7 * (1 + Math.abs(sx) + Math.abs(sz) + Math.abs(vx) + Math.abs(vz));
  const reach = Math.max(0, r) + slack;
  const left = Math.min(sx, ex) - reach, right = Math.max(sx, ex) + reach;
  const top = Math.min(sz, ez) - reach, bottom = Math.max(sz, ez) + reach;
  if (left > f.hx || right < -f.hx || top > f.hz || bottom < -f.hz) return Infinity;
  let t = Math.min(boxEntry(sx, sz, vx, vz, f.hx + r, f.hz),
    boxEntry(sx, sz, vx, vz, f.hx, f.hz + r));
  if (t === 0 || r <= 0) return t;
  // Test only corners inside the same swept bounds. A capsule has one
  // centre per end, so its upper and lower corners coincide.
  if (left <= -f.hx) {
    if (top <= -f.hz) t = Math.min(t, circleEntry(sx, sz, vx, vz, -f.hx, -f.hz, r));
    if (f.hz && bottom >= f.hz) t = Math.min(t, circleEntry(sx, sz, vx, vz, -f.hx, f.hz, r));
  }
  if (right >= f.hx) {
    if (top <= -f.hz) t = Math.min(t, circleEntry(sx, sz, vx, vz, f.hx, -f.hz, r));
    if (f.hz && bottom >= f.hz) t = Math.min(t, circleEntry(sx, sz, vx, vz, f.hx, f.hz, r));
  }
  return t;
}

/** compactHull is already entity-local in Rapier, without primitive approach/articulation. */
export function sweepCompactHullInto(out, entity, manifest, start, end, radius = 0) {
  if (!physicsBodyNativeReady(entity)) {
    if (out) out.hit = false;
    return false;
  }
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
  if (result && out) {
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
  // Keep the winning frame for the contact normal. Subsequent candidates
  // can overwrite only the other scratch.
  let frame = FRAME, winner = HIT_FRAME;
  for (const p of borrowProxyWorldPrimitives(entity, manifest)) {
    const entry = primitiveEntry(p, start, r, dx, dz, frame);
    if (entry < t) {
      t = entry;
      solid = p;
      const spare = winner;
      winner = frame;
      frame = spare;
      if (t === 0) break;
    }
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
    const f = winner, x = out.x - f.x, z = out.z - f.z;
    const lx = x * f.c + z * f.s, lz = -x * f.s + z * f.c;
    const ox = lx - clampNumber(lx, -f.hx, f.hx), oz = lz - clampNumber(lz, -f.hz, f.hz);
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
