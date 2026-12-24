// Exact planar convex-polygon queries. The swept disc is the polygon plus its
// edge capsules, not intersecting offset planes (which invent square corners).
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.z);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Either winding is accepted; malformed/non-convex data uses the owner's primitive fallback. */
export function convexHullWinding(hull) {
  if (!Array.isArray(hull) || hull.length < 3 || !hull.every(point)) return 0;
  let area = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    if (a.x === b.x && a.z === b.z) return 0;
    area += a.x * b.z - a.z * b.x;
  }
  if (!Number.isFinite(area) || area === 0) return 0;
  const winding = Math.sign(area);
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    for (const p of hull) {
      if (winding * ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) < -1e-12) return 0;
    }
  }
  return winding;
}

// One local plan per measured skin, shared across ships, poses and casts.
// Hand-authored or edited hulls need a new plan when any coordinate changes.
const plans = new WeakMap();
function hullPlan(hull) {
  const cached = plans.get(hull);
  if (cached && (cached.fixed || unchanged(cached.edges, hull))) return cached;
  const winding = convexHullWinding(hull);
  if (!winding) return null;
  const edges = hull.map(({ x, z }, i) => {
    const b = hull[(i + 1) % hull.length];
    const ex = b.x - x, ez = b.z - z, length = Math.hypot(ex, ez);
    return { x, z, ex, ez, length, c: ex / length, s: ez / length, square: ex * ex + ez * ez };
  });
  const plan = { winding, edges, fixed: Object.isFrozen(hull) && hull.every(Object.isFrozen) };
  plans.set(hull, plan);
  return plan;
}
function unchanged(edges, hull) {
  if (edges.length !== hull.length) return false;
  for (let i = 0; i < edges.length; i++) {
    const p = hull[i];
    if (!p || !Object.is(p.x, edges[i].x) || !Object.is(p.z, edges[i].z)) return false;
  }
  return true;
}

export function boxEntry(sx, sz, dx, dz, hx, hz, minX = -hx) {
  let lo = 0, hi = 1;
  // This runs for every candidate primitive. Keep the slab test allocation-free.
  if (dx === 0) {
    if (sx < minX || sx > hx) return Infinity;
  } else {
    const a = (minX - sx) / dx, b = (hx - sx) / dx;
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

function circleEntry(x, z, dx, dz, r) {
  const c = x * x + z * z - r * r;
  if (c <= 1e-14) return 0;
  const a = dx * dx + dz * dz;
  if (!a) return Infinity;
  const b = x * dx + z * dz, disc = b * b - a * c;
  const tolerance = 1e-14 * Math.max(1, b * b, Math.abs(a * c));
  if (disc < -tolerance) return Infinity;
  const t = (-b - Math.sqrt(Math.max(0, disc))) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}

/** null = invalid hull; false = real miss; true = first contact, including tangency. */
export function sweepConvexHullInto(out, hull, start, end, radius = 0) {
  const plan = hullPlan(hull);
  if (!plan) return null;
  const { winding, edges } = plan;
  if (out) out.hit = false;
  if (!point(start) || !point(end) || !Number.isFinite(radius)) return false;
  const r = Math.max(0, radius), dx = end.x - start.x, dz = end.z - start.z;
  let low = 0, high = 1, t = Infinity;
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i], { ex, ez } = a;
    const side = winding * (ex * (start.z - a.z) - ez * (start.x - a.x));
    const rate = winding * (ex * dz - ez * dx);
    if (rate === 0) { if (side < -1e-12) high = -1; }
    else if (rate > 0) low = Math.max(low, -side / rate);
    else high = Math.min(high, -side / rate);
    if (r > 0) {
      // Rectangle along this edge, with genuine circular endpoint caps.
      const { length, c, s } = a;
      const x = (start.x - a.x) * c + (start.z - a.z) * s;
      const z = -(start.x - a.x) * s + (start.z - a.z) * c;
      const vx = dx * c + dz * s, vz = -dx * s + dz * c;
      const entry = boxEntry(x, z, vx, vz, length, r, 0);
      if (entry < t) t = entry;
      t = Math.min(t, circleEntry(start.x - a.x, start.z - a.z, dx, dz, r));
    }
  }
  if (low <= high) t = Math.min(t, low);
  if (!Number.isFinite(t)) return false;
  if (!out) return true; // Sight rays need no contact position or normal.
  out.hit = true; out.t = t;
  out.x = start.x + dx * t; out.z = start.z + dz * t;
  let nearest = Infinity, nx = 0, nz = 0;
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i], { ex, ez, square } = a;
    const u = clamp(((out.x - a.x) * ex + (out.z - a.z) * ez) / square, 0, 1);
    const ox = out.x - a.x - u * ex, oz = out.z - a.z - u * ez;
    const distance = ox * ox + oz * oz;
    if (distance < nearest) {
      nearest = distance;
      if (distance > 1e-24 && winding * (ex * oz - ez * ox) < 0) { nx = ox; nz = oz; }
      else { nx = winding * ez; nz = -winding * ex; }
    }
  }
  const length = Math.hypot(nx, nz) || 1;
  out.nx = nx / length; out.nz = nz / length;
  return true;
}
