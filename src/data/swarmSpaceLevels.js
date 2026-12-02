// Zero-g Swarm space levels — the shared description of the two open-space rooms.
//
// A space level is a fixed place for the whole run (exactly like the Foundry hall): the first
// planned round fixes `at`; every later round, every wave arrival, every debris pocket and the
// render stage read the same anchor. It is open space, so:
//
//   * floorGravity === false and omitDeck === true — no bay plates, no sub-deck, no foundry hall;
//   * static setpieces are authored once and persist as solids across the run;
//   * waves arrive through perimeter jump-ring gates on a clear inward runway;
//   * loose debris rests only inside authored pockets whose ambient field pull is zero (R11).
//
// Pure data + pure geometry: no Three.js, no state, no bus. `swarmSpaceLevelRuntime.js` owns the
// once-per-run lock; `survivalArena.js` owns the bodies.

import { LAGRANGE_SPACE_LEVEL } from './lagrangeLevel.js';
import { CRYO_SPACE_LEVEL } from './cryoLevel.js';

export const SPACE_LEVEL_ARENA_IDS = Object.freeze([
  'lagrange_crucible',
  'cryo_drift',
]);

const LEVEL_FACTORIES = Object.freeze({
  lagrange_crucible: (at) => LAGRANGE_SPACE_LEVEL({ at }),
  cryo_drift: (at) => CRYO_SPACE_LEVEL({ at }),
});

export function isSpaceLevelArena(arenaId) {
  return Object.prototype.hasOwnProperty.call(LEVEL_FACTORIES, arenaId);
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function translate(point, at) {
  return { x: finite(point && point.x) + at.x, z: finite(point && point.z) + at.z };
}

/** Materialize the arena's authored level at a world anchor. Returns null for other arenas. */
export function spaceLevelFor(arenaId, at = { x: 0, z: 0 }) {
  const factory = LEVEL_FACTORIES[arenaId];
  if (!factory) return null;
  const anchor = { x: finite(at && at.x), z: finite(at && at.z) };
  const level = factory(anchor);
  if (!level) return null;
  return {
    ...level,
    arenaId,
    at: anchor,
    isSpaceLevel: true,
    floorGravity: false,
    omitDeck: true,
    gates: (level.gates || []).map((gate) => ({
      ...gate,
      pos: translate(gate.pos, anchor),
      dir: { x: finite(gate.dir && gate.dir.x), z: finite(gate.dir && gate.dir.z) },
      runwayWu: Number.isFinite(gate.runwayWu) ? gate.runwayWu : 260,
    })),
    solids: (level.solids || []).map((toy) => ({
      ...toy,
      pos: translate(toy.pos, anchor),
      ...(toy.levelBox ? { levelBox: { ...toy.levelBox } } : {}),
    })),
    setpieces: (level.setpieces || []).map((piece) => ({
      ...piece,
      prop: piece.prop ? { ...piece.prop, x: piece.prop.x + anchor.x, z: piece.prop.z + anchor.z } : null,
    })),
    debrisPockets: (level.debrisPockets || []).map((pocket) => ({
      ...pocket,
      x: finite(pocket.x) + anchor.x,
      z: finite(pocket.z) + anchor.z,
      radius: Number.isFinite(pocket.radius) ? pocket.radius : 120,
    })),
    landmarks: (level.landmarks || []).map((mark) => ({
      ...mark,
      x: finite(mark.x) + anchor.x,
      z: finite(mark.z) + anchor.z,
    })),
    corridors: (level.corridors || []).map((corridor) => ({
      ...corridor,
      a: translate(corridor.a, anchor),
      b: translate(corridor.b, anchor),
      ...(corridor.box ? { box: { ...corridor.box, ...translate(corridor.box, anchor) } } : {}),
    })),
    lanePairs: (level.lanePairs || []).map((pair) => ({
      ...pair,
      a: translate(pair.a, anchor),
      b: translate(pair.b, anchor),
    })),
    start: translate(level.start, anchor),
    planet: level.planet ? { ...level.planet, x: finite(level.planet.x) + anchor.x,
      z: finite(level.planet.z) + anchor.z } : null,
    vortex: level.vortex ? { ...level.vortex, x: finite(level.vortex.x) + anchor.x,
      z: finite(level.vortex.z) + anchor.z } : null,
    plume: level.plume ? {
      ...level.plume,
      from: translate(level.plume.from, anchor),
      to: translate(level.plume.to, anchor),
    } : null,
    localAt: { x: 0, z: 0 },
    // The authored helpers take local coordinates; expose anchor-aware wrappers.
    fieldSpot(x, z, radius = 0) {
      return typeof level.fieldSpot === 'function'
        ? level.fieldSpot(x - anchor.x, z - anchor.z, radius) : true;
    },
    zoneAt(x, z) {
      return typeof level.zoneAt === 'function'
        ? level.zoneAt(x - anchor.x, z - anchor.z) : 'cold';
    },
  };
}

/** Pick the perimeter gate a wave with this bearing should come through. */
export function spaceGateForBearing(level, bearing) {
  const bx = finite(bearing && bearing.x);
  const bz = finite(bearing && bearing.z);
  const gates = level && Array.isArray(level.gates) ? level.gates : [];
  let best = null;
  let bestDot = Infinity;
  for (const gate of gates) {
    // Gate `dir` points INTO the room, so the gate on the wave's side has dir opposite bearing.
    const dot = gate.dir.x * bx + gate.dir.z * bz;
    if (dot < bestDot) { bestDot = dot; best = gate; }
  }
  return best;
}

/** A clean seat inside a gate's runway, `radius` clear of the frame. */
export function spaceGateSeat(gate, radius, lateralWu = 0) {
  if (!gate) return null;
  const reach = Math.max(0, finite(radius)) + 64;
  const perp = { x: -gate.dir.z, z: gate.dir.x };
  return {
    x: gate.pos.x + gate.dir.x * reach + perp.x * lateralWu,
    z: gate.pos.z + gate.dir.z * reach + perp.z * lateralWu,
  };
}

/** The authored Jump-Ring identity at a world point, for HUD/arrival receipts. */
export function spaceGateAt(level, pos, maxDistanceWu = 240) {
  const gates = level && Array.isArray(level.gates) ? level.gates : [];
  let best = null;
  let bestD = maxDistanceWu * maxDistanceWu;
  for (const gate of gates) {
    const dx = finite(pos && pos.x) - gate.pos.x;
    const dz = finite(pos && pos.z) - gate.pos.z;
    const d = dx * dx + dz * dz;
    if (d <= bestD) { bestD = d; best = gate; }
  }
  return best;
}

/**
 * Approximate ambient pull at a point from the room's installed fields. `0` means the point is
 * outside every well/repulsor/cone or the field carries no strength. The audit uses this to
 * enforce "loose matter rests until touched" (R11), and the debris planner uses it too.
 */
export function spaceFieldPullAt(fields, pos) {
  let ax = 0;
  let az = 0;
  for (const field of fields || []) {
    const strength = finite(field && field.strength);
    if (!(strength > 0)) continue;
    const center = field.center;
    if (!center) continue;
    const dx = finite(pos && pos.x) - finite(center.x);
    const dz = finite(pos && pos.z) - finite(center.z);
    const dist = Math.hypot(dx, dz);
    const radius = Math.max(1, finite(field.radius, 1));
    if (dist >= radius || dist <= 1e-6) continue;
    if (field.kind === 'cone') {
      const dir = field.dir || { x: 1, z: 0 };
      const along = (dx * dir.x + dz * dir.z) / dist;
      const half = finite(field.halfAngleRad, 0.5);
      if (along < Math.cos(half)) continue;
    }
    const falloff = finite(field.falloff, 1);
    const edge = Math.pow(1 - dist / radius, falloff);
    const sign = field.kind === 'repulsor' ? -1 : 1;
    ax += (dx / dist) * strength * edge * sign;
    az += (dz / dist) * strength * edge * sign;
  }
  return { x: ax, z: az, magnitude: Math.hypot(ax, az) };
}

/** The first authored debris pocket containing the whole body disc. */
export function spaceDebrisPocketAt(level, x, z, radius = 0) {
  for (const pocket of level && level.debrisPockets || []) {
    const dx = x - pocket.x;
    const dz = z - pocket.z;
    if (Math.hypot(dx, dz) + Math.max(0, radius) <= pocket.radius) return pocket;
  }
  return null;
}

export function spaceDebrisCap(level) {
  const authored = Number.isFinite(level?.maxDebris) ? Math.trunc(level.maxDebris) : 14;
  return Math.max(0, Math.min(14, authored));
}

/**
 * R11-safe debris plan: every spot sits inside an authored pocket, clear of existing solids and
 * of the start pocket. Fill only missing pocket slots in authored order with a seeded stream.
 */
export function planSpaceDebris(level, {
  existing = [], occupied = new Map(), want = 0, rng = () => 0.5, radiusFor = size => size, accept = null,
} = {}) {
  const pockets = level && Array.isArray(level.debrisPockets) ? level.debrisPockets : [];
  const cap = spaceDebrisCap(level);
  const counts = pockets.map(pocket => Number.isFinite(pocket.count)
    ? Math.max(0, Math.min(cap, Math.trunc(pocket.count))) : null);
  let legacyPockets = counts.filter(count => count === null).length;
  let unassigned = Math.max(0, cap - counts.reduce((sum, count) => sum + (count ?? 0), 0));
  const remaining = counts.map((count, index) => {
    if (count === null) {
      // Legacy levels divide the room's unassigned budget evenly in authored order.
      count = Math.ceil(unassigned / legacyPockets);
      unassigned -= count;
      legacyPockets--;
    }
    return Math.max(0, count - (occupied.get(pockets[index].id) ?? 0));
  });
  const room = cap - [...occupied.values()].reduce((sum, count) => sum + count, 0);
  const n = Math.min(room, Math.max(0, Math.trunc(want)));
  if (n <= 0 || pockets.length === 0) return [];
  const placed = (existing || []).map(e => ({ x: e.x, z: e.z, radius: Math.max(e.radius || 0, e.footprint || 0) }));
  const start = level.start || { x: 0, z: 0 };
  const out = [];
  let attempts = remaining.reduce((sum, count) => sum + count, 0);
  for (let i = 0; attempts > 0 && out.length < n; i++) {
    const index = i % pockets.length;
    if (!remaining[index]) continue;
    const pocket = pockets[index];
    remaining[index]--;
    attempts--;
    for (let attempt = 0; attempt < 48; attempt++) {
      const size = 11 + rng() * 10;
      const angle = rng() * Math.PI * 2;
      const radius = radiusFor(size, pocket);
      const dist = Math.sqrt(rng()) * Math.max(0, pocket.radius - radius - 6);
      const x = pocket.x + Math.cos(angle) * dist;
      const z = pocket.z + Math.sin(angle) * dist;
      if (radius > pocket.radius || Math.hypot(x - start.x, z - start.z) < 180 + radius) continue;
      if (level.fieldSpot && !level.fieldSpot(x, z, radius)) continue;
      let clear = true;
      for (const other of placed) {
        if (Math.hypot(x - other.x, z - other.z) < radius + other.radius + 26) { clear = false; break; }
      }
      if (!clear || (accept && !accept({ x, z }, radius))) continue;
      out.push({
        x, z, radius: size, layoutId: 'space-pocket', pocketId: pocket.id,
        material: pocket.material || 'rock',
      });
      placed.push({ x, z, radius });
      break;
    }
  }
  return out;
}

function corridorBlocksSegment(fromX, fromZ, toX, toZ, { box, a, b, halfWidth }, pad) {
  if (!box) return false;
  // Clip the planned route against the host's padded world AABB.
  const minX = box.x - box.hx - pad;
  const maxX = box.x + box.hx + pad;
  const minZ = box.z - box.hz - pad;
  const maxZ = box.z + box.hz + pad;
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-dx, fromX - minX)) return false;
  if (!clip(dx, maxX - fromX)) return false;
  if (!clip(-dz, fromZ - minZ)) return false;
  if (!clip(dz, maxZ - fromZ)) return false;
  if (t1 < t0) return false;

  // The passage is convex, so the whole span fits if its entry and exit both fit.
  const clearanceSq = (halfWidth || 110) ** 2;
  return distanceToSegmentSquared(fromX + dx * t0, fromZ + dz * t0, a, b) > clearanceSq
    || distanceToSegmentSquared(fromX + dx * t1, fromZ + dz * t1, a, b) > clearanceSq;
}

function distanceToSegmentSquared(px, pz, a, b) {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - a.x) * vx + (pz - a.z) * vz) / len2)) : 0;
  return (px - (a.x + vx * t)) ** 2 + (pz - (a.z + vz * t)) ** 2;
}

/**
 * PURE corridor routing. Returns false when the straight line is already clear, or true and a
 * world waypoint in `out` when a solid hull stands between the two points and an authored
 * corridor crosses it.
 */
export function spaceLevelRoute(level, fromX, fromZ, toX, toZ, out) {
  if (!level || !out) return false;
  const corridors = Array.isArray(level.corridors) ? level.corridors : [];
  if (corridors.length === 0) return false;
  for (const corridor of corridors) {
    if (!corridorBlocksSegment(fromX, fromZ, toX, toZ, corridor, 12)) continue;
    const da = Math.hypot(fromX - corridor.a.x, fromZ - corridor.a.z);
    const db = Math.hypot(fromX - corridor.b.x, fromZ - corridor.b.z);
    const near = da <= db ? corridor.a : corridor.b;
    const far = da <= db ? corridor.b : corridor.a;
    // Line up at the near mouth, then aim across the open corridor to the far mouth.
    const toFar = Math.hypot(toX - far.x, toZ - far.z);
    const stage = Math.min(140, Math.max(48, (corridor.halfWidth || 110) * 0.5));
    if (Math.min(da, db) > stage) {
      out.x = near.x;
      out.z = near.z;
    } else if (toFar > stage) {
      out.x = far.x;
      out.z = far.z;
    } else {
      continue;
    }
    return true;
  }
  return false;
}

/** The primary landmark pair lanes the audit verifies (420 WU clear, routeable). */
export function spacePrimaryLanes(level) {
  const landmarks = level && Array.isArray(level.landmarks) ? level.landmarks : [];
  const out = [];
  for (let i = 0; i < landmarks.length; i++) {
    for (let j = i + 1; j < landmarks.length; j++) {
      out.push({ id: `${landmarks[i].id}->${landmarks[j].id}`, a: landmarks[i], b: landmarks[j] });
    }
  }
  return out;
}
