import { projectileTravelLimit } from '../../combat/projectileFlight.js';
import { sweepCollisionProxyInto } from '../collisionProxySweep.js';
import { resolveCraftProportions } from '../craftProportions.js';
import { stoneSweep } from './passageStone.js';

// Horizontal coordinates can be backed by the native flight columns. Height
// lives on the same projectile across bound and body-backed ammunition.
export function projectileSegmentInto(start, end, e, dt, store, boundSlot) {
  end.y = e.pos.y || 0;
  start.y = Number.isFinite(e.prevPos?.y) ? e.prevPos.y : end.y - (e.vel?.y || 0) * dt;
  const slot = boundSlot >= 0 ? boundSlot : store.boundSlot(e);
  if (slot >= 0 && store.flightReady[slot] && store.seen[slot] === store.epoch) {
    start.x = store.startX[slot]; start.z = store.startZ[slot];
    end.x = store.x[slot] + store.ox;
    end.z = store.z[slot] + store.oz;
    return slot;
  }
  end.x = e.pos.x; end.z = e.pos.z;
  if (e.prevPos && Number.isFinite(e.prevPos.x) && Number.isFinite(e.prevPos.z)) {
    start.x = e.prevPos.x; start.z = e.prevPos.z;
  } else {
    start.x = end.x - (e.vel?.x || 0) * dt;
    start.z = end.z - (e.vel?.z || 0) * dt;
  }
  return -1;
}

export function projectileSweepLimitInto(out, projectile, start, end) {
  const data = projectile && projectile.data || {};
  const origin = data.spawnPos || data.origin;
  const maxDistance = projectileTravelLimit(data);
  out.x = end.x;
  out.y = end.y || 0;
  out.z = end.z;
  out.expired = false;
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z) || !(maxDistance > 0)) return true;
  const sx = start.x - origin.x, sz = start.z - origin.z;
  const ex = end.x - origin.x, ez = end.z - origin.z;
  const sy = (start.y || 0) - (origin.y || 0), ey = out.y - (origin.y || 0);
  const max2 = maxDistance * maxDistance;
  const start2 = sx * sx + sz * sz + sy * sy;
  if (start2 >= max2) return false;
  if (ex * ex + ez * ez + ey * ey <= max2) return true;

  const dx = ex - sx, dz = ez - sz, dy = ey - sy;
  const a = dx * dx + dz * dz + dy * dy;
  if (a <= 1e-9) return false;
  const b = 2 * (sx * dx + sz * dz + sy * dy);
  const c = start2 - max2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const root = Math.sqrt(disc);
  const t0 = (-b - root) / (2 * a);
  const t1 = (-b + root) / (2 * a);
  const t = t0 >= 0 && t0 <= 1 ? t0 : (t1 >= 0 && t1 <= 1 ? t1 : 1);
  out.x = start.x + (end.x - start.x) * t;
  out.z = start.z + (end.z - start.z) * t;
  out.y = (start.y || 0) + ((end.y || 0) - (start.y || 0)) * t;
  out.expired = true;
  return true;
}

// A landmark may be wide enough to hide behind and still have open water
// under its keel. The world owner stamps height only on opted-in model skins.
export function measuredPoiCover(body) {
  const data = body.data;
  return body.type === 'fx' && data?.poi === true && data.sensorBlocking === true
    && data.sensorHalfHeight > 0 && Number.isFinite(data.sensorHalfHeight)
    && !!data.placeId && data.collisionProxy === 'skin:' + data.placeId;
}

// All sweep callers reuse these temporaries synchronously. The ship's vertical
// travel is relative to the bolt for this tick only. The exit query and the
// point test for a previous pierce use the current, stationary hull.
const A = {}, B = {};
export function heightSweep(hit, target, manifest, start, end, radius, reach, moving) {
  const y0 = start.y || 0, y1 = end.y || 0;
  const wall = target.dressingResident && target.data?.vaultBulkhead;
  const by = (target.pos.y || 0) + (wall ? wall.y : 0);
  const ay = !wall && moving && start !== end && Number.isFinite(target.prevPos?.y) ? target.prevPos.y : by;
  const sy = y0 - ay, ey = y1 - by;
  const vertical = wall ? wall.halfY + radius : reach;
  if ((sy > vertical && ey > vertical) || (sy < -vertical && ey < -vertical)) return false;
  const dx = end.x - start.x, dz = end.z - start.z, dy = ey - sy;
  if (target.dressingResident && target.data?.passageStoneScale) {
    if (!stoneSweep(hit, target, start, dx, dy, dz, radius)) return false;
  } else if (!manifest) {
    // Shields and ordinary ball colliders get an exact swept sphere. A
    // vertical graze can leave the projectile directly below the target.
    const x = start.x - target.pos.x, z = start.z - target.pos.z;
    const c = x * x + z * z + sy * sy - reach * reach;
    let t = 0;
    if (c > 0) {
      const b = x * dx + z * dz + sy * dy;
      if (b >= 0) return false;
      const a = dx * dx + dz * dz + dy * dy;
      const d = b * b - a * c;
      if (d < 0 || a < 1e-12) return false;
      t = (-b - Math.sqrt(d)) / a;
      if (t < 0 || t > 1) return false;
    }
    let nx = x + dx * t, nz = z + dz * t, ny = sy + dy * t;
    let length = Math.hypot(nx, ny, nz);
    if (length < 1e-8) {
      nx = -dx; ny = -dy; nz = -dz;
      length = Math.hypot(nx, ny, nz) || 1;
    }
    hit.t = t;
    hit.nx = nx / length; hit.ny = ny / length; hit.nz = nz / length;
  } else {
    // Proxies have real gaps and forks. Intersect their height interval
    // first, then sweep the authored boundary on just the surviving chord.
    let half = vertical;
    if (target.dressingResident && target.data?.passageKeel > 0) {
      // A suspended deck's admission radius covers its full span in XZ.
      // The surveyed keel is the vertical limit for both beams and bolts.
      half = Math.min(reach, radius + target.data.passageKeel);
    } else if (measuredPoiCover(target)) {
      half = Math.min(reach, radius + target.data.sensorHalfHeight);
    } else if (target.type === 'ship' || target.type === 'drone') {
      const p = resolveCraftProportions(target);
      const bank = Math.abs(Math.sin(target.bank || 0));
      const pitch = Math.abs(Math.sin(target.pitch || 0));
      half = Math.min(reach, radius + (target.radius || 0) *
        (p.height + bank * p.halfWidth + pitch * p.length * .5));
    }
    let lo = 0, hi = 1;
    if (Math.abs(dy) < 1e-9) {
      if (Math.abs(sy) > half) return false;
    } else {
      const a = (-half - sy) / dy, b = (half - sy) / dy;
      lo = Math.max(0, Math.min(a, b)); hi = Math.min(1, Math.max(a, b));
      if (lo > hi) return false;
    }
    A.x = start.x + dx * lo; A.z = start.z + dz * lo;
    B.x = start.x + dx * hi; B.z = start.z + dz * hi;
    if (!sweepCollisionProxyInto(hit, target, manifest, A, B, radius)) return false;
    if (lo > 0 && hit.t <= 1e-8) {
      hit.nx = hit.nz = 0;
      hit.ny = dy > 0 ? -1 : 1;
    } else hit.ny = 0;
    hit.t = lo + (hi - lo) * hit.t;
  }
  hit.hit = true;
  hit.x = start.x + dx * hit.t;
  hit.y = y0 + (y1 - y0) * hit.t;
  hit.z = start.z + dz * hit.t;
  return true;
}

