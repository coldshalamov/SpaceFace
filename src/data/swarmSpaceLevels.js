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
import { solidsForSetpiece } from './spaceSetpieceCatalog.js';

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

/** Fit catalogue hulls along the ellipse at equal arc lengths, leaving the gate runways open. */
export function spaceRimSetpieces({ halfX, halfZ, slots, fit, setpieceId, instancePrefix, gates, collisionProxyManifest }) {
  const samples = slots * 16;
  const angleStep = (2 * Math.PI) / samples;
  const distances = [0];
  let previousX = halfX;
  let previousZ = 0;
  for (let i = 1; i <= samples; i++) {
    const x = halfX * Math.cos(i * angleStep);
    const z = halfZ * Math.sin(i * angleStep);
    distances.push(distances[i - 1] + Math.hypot(x - previousX, z - previousZ));
    previousX = x;
    previousZ = z;
  }

  const step = distances[samples] / slots;
  const pieces = [];
  let sample = 1;
  for (let slot = 0; slot < slots; slot++) {
    // A quarter-slot phase keeps the plates beside cardinal gates off their runways.
    const distance = (slot + 0.25) * step;
    while (distances[sample] < distance) sample++;
    const before = distances[sample - 1];
    const angle = (sample - 1 + (distance - before) / (distances[sample] - before)) * angleStep;
    const x = halfX * Math.cos(angle);
    const z = halfZ * Math.sin(angle);
    if (gates.some(gate => Math.hypot(gate.pos.x - x, gate.pos.z - z) < gate.runwayWu / 2 + 120)) continue;

    // Three.js and the native body use opposite yaw signs. Both long axes follow the tangent.
    const yaw = Math.atan2(-halfX * Math.sin(angle), halfZ * Math.cos(angle));
    pieces.push(solidsForSetpiece({
      id: setpieceId, instance: `${instancePrefix}-${slot}`, x, z, yaw, fit,
      extra: {
        spaceStructure: 'rim',
        normal: { x: Math.sin(yaw), z: Math.cos(yaw) },
        ...(collisionProxyManifest ? { collisionProxyManifest } : {}),
      },
    }));
  }
  return pieces;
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
 * of the pilot. Fixed stockpiles reserve their seats before the coves share the remaining cap.
 */
export function planSpaceDebris(level, {
  existing = [], occupied = new Map(), want = 0, rng = () => 0.5, radiusFor = size => size, accept = null,
  canFillPocket = () => true,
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
    const pocket = pockets[index];
    return pocket.spots ? 0 : Math.max(0, count - (occupied.get(pocket.id) ?? 0));
  });
  const room = cap - [...occupied.values()].reduce((sum, count) => sum + count, 0);
  const n = Math.min(room, Math.max(0, Math.trunc(want)));
  if (n <= 0 || pockets.length === 0) return [];
  const placed = (existing || []).map(e => ({ x: e.x, z: e.z, radius: Math.max(e.radius || 0, e.footprint || 0) }));
  const start = level.start || { x: 0, z: 0 };
  const out = [];
  function place(pocket, x, z, size, radius, material) {
    if (Math.hypot(x - pocket.x, z - pocket.z) + radius > pocket.radius
      || Math.hypot(x - start.x, z - start.z) < 180 + radius) return false;
    if (level.fieldSpot && !level.fieldSpot(x, z, radius)) return false;
    for (const other of placed) {
      if (Math.hypot(x - other.x, z - other.z) < radius + other.radius + 26) return false;
    }
    if (accept && !accept({ x, z }, radius)) return false;
    out.push({ x, z, radius: size, layoutId: 'space-pocket', pocketId: pocket.id, material });
    placed.push({ x, z, radius });
    return true;
  }

  let reserved = 0;
  let coveOccupancy = 0;
  for (const pocket of pockets) {
    const present = occupied.get(pocket.id) ?? 0;
    if (!pocket.spots) {
      coveOccupancy += present;
      continue;
    }
    if (pocket.spots.length > cap - reserved) continue;
    reserved += pocket.spots.length;
    // A fixed stockpile waits for enough room to refill as one batch.
    if (present || !canFillPocket(pocket) || n - out.length < pocket.spots.length) continue;
    const first = out.length;
    for (const spot of pocket.spots) {
      const material = spot.material || pocket.material || 'rock';
      if (!place(pocket, pocket.x + spot.dx, pocket.z + spot.dz, spot.radius,
        radiusFor(spot.radius, pocket, material), material)) break;
    }
    if (out.length - first < pocket.spots.length) {
      placed.length -= out.length - first;
      out.length = first;
    }
  }

  const limit = Math.min(n, out.length + Math.max(0, cap - reserved - coveOccupancy));
  let attempts = remaining.reduce((sum, count) => sum + count, 0);
  for (let i = 0; attempts > 0 && out.length < limit; i++) {
    const index = i % pockets.length;
    if (!remaining[index]) continue;
    const pocket = pockets[index];
    const material = pocket.material || 'rock';
    remaining[index]--;
    attempts--;
    for (let attempt = 0; attempt < 48; attempt++) {
      const size = 11 + rng() * 10;
      const angle = rng() * Math.PI * 2;
      const radius = radiusFor(size, pocket, material);
      const dist = Math.sqrt(rng()) * Math.max(0, pocket.radius - radius - 6);
      const x = pocket.x + Math.cos(angle) * dist;
      const z = pocket.z + Math.sin(angle) * dist;
      if (place(pocket, x, z, size, radius, material)) break;
    }
  }
  return out;
}

/** Two hulls nearer than this are flown round as one (WU): a pack does not thread the gap. */
const ROUTE_JOIN_WU = 100;
/** A ship going round a hull keeps this far off its corner, and turns for it when its line passes this near a side (WU). */
const ROUTE_CORNER_WU = 110;
const ROUTE_SKIN_WU = 22;
const routeHulls = new WeakMap();

/** The room's standing hulls as footprints { x0, x1, z0, z1 }, close neighbours joined. Its rim is not among them. */
function hullsToRound(level) {
  const known = routeHulls.get(level);
  if (known) return known;
  const hulls = [];
  for (const { pos, levelBox: box, spaceStructure } of level.solids || []) {
    if (!box || spaceStructure === 'rim') continue;
    const next = { x0: pos.x - box.hx, x1: pos.x + box.hx, z0: pos.z - box.hz, z1: pos.z + box.hz };
    for (let i = hulls.length - 1; i >= 0; i--) {
      const o = hulls[i];
      if (o.x0 - next.x1 > ROUTE_JOIN_WU || next.x0 - o.x1 > ROUTE_JOIN_WU
        || o.z0 - next.z1 > ROUTE_JOIN_WU || next.z0 - o.z1 > ROUTE_JOIN_WU) continue;
      next.x0 = Math.min(next.x0, o.x0); next.x1 = Math.max(next.x1, o.x1);
      next.z0 = Math.min(next.z0, o.z0); next.z1 = Math.max(next.z1, o.z1);
      hulls.splice(i, 1);
      i = hulls.length; // it has grown: look at the rest again
    }
    hulls.push(next);
  }
  routeHulls.set(level, hulls);
  return hulls;
}

/** How far along the line a to b it runs into the hull grown by `pad`, 0 to 1; Infinity when it does not. */
function hullOnLine(hull, ax, az, bx, bz, pad) {
  let low = 0, high = 1;
  for (const [from, to, min, max] of [[ax, bx, hull.x0 - pad, hull.x1 + pad], [az, bz, hull.z0 - pad, hull.z1 + pad]]) {
    const d = to - from;
    if (Math.abs(d) < 1e-9) { if (from <= min || from >= max) return Infinity; continue; }
    const a = (min - from) / d, b = (max - from) / d;
    low = Math.max(low, Math.min(a, b)); high = Math.min(high, Math.max(a, b));
  }
  return low < high ? low : Infinity;
}

const outsideHull = (h, x, z) => Math.max(h.x0 - x, x - h.x1, h.z0 - z, z - h.z1);

/**
 * PURE. Where a ship should steer to get round the hull standing between it and (toX, toZ): writes the
 * corner on the shorter way into `out` and returns true; false when the line is clear.
 */
export function spaceLevelRoute(level, fromX, fromZ, toX, toZ, out) {
  if (!level || !out) return false;
  let hull = null, first = Infinity, skin = 0;
  for (const h of hullsToRound(level)) {
    // Either end may lie close against a hull: that is not a hull in the way.
    const pad = Math.min(ROUTE_SKIN_WU, outsideHull(h, fromX, fromZ) - 1, outsideHull(h, toX, toZ) - 1);
    if (pad < 0) continue;
    const t = hullOnLine(h, fromX, fromZ, toX, toZ, pad);
    if (t < first) { first = t; hull = h; skin = pad; }
  }
  if (!hull) return false;
  const xs = [hull.x0 - ROUTE_CORNER_WU, hull.x1 + ROUTE_CORNER_WU];
  const zs = [hull.z0 - ROUTE_CORNER_WU, hull.z1 + ROUTE_CORNER_WU];
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const x = xs[i & 1], z = zs[i >> 1];
    if (hullOnLine(hull, fromX, fromZ, x, z, skin) < 1) continue;
    let rest = Math.hypot(toX - x, toZ - z);
    if (hullOnLine(hull, x, z, toX, toZ, skin) < 1) {
      // The far side: on past one of the two corners next to this one.
      rest = Math.min(Math.abs(xs[1] - xs[0]) + Math.hypot(toX - xs[1 - (i & 1)], toZ - z),
        Math.abs(zs[1] - zs[0]) + Math.hypot(toX - x, toZ - zs[1 - (i >> 1)]));
    }
    const here = Math.hypot(x - fromX, z - fromZ);
    const way = here + rest + (here < 32 ? 1e4 : 0); // at a corner already: on to the next
    if (way < best) { best = way; out.x = x; out.z = z; }
  }
  return best < Infinity;
}
