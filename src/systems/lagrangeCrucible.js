// Lagrange Rift — the fixed zero-g room's two fields: a collapsed core and a burning shelf.
// The existing field kernel owns their force. Throat and slingshot helpers are pure readings;
// they never write a body's velocity, award money, or occupy another field slot.
//
// The old two-pylon installer below remains for its non-Swarm callers and recorded scenarios.
// Swarm calls planLagrangeSpaceInstall; arrival bearings never move its landmarks.

import { runStar } from '../core/runState.js';
import { boxEntry } from '../core/convexHullQuery.js';
import { sweepCollisionProxyInto } from '../core/collisionProxySweep.js';
import { foundryPlateShape } from '../data/foundryPlate.js';
import { LAGRANGE_CORE, LAGRANGE_PLANET } from '../data/lagrangeLevel.js';

export const LAGRANGE_ARENA_ID = 'lagrange_crucible';

/** The throat of a star nobody has fed. It opens to LAGRANGE_STAR.throat as the star fills. */
export const LAGRANGE_THROAT_RADIUS = 60;
export const LAGRANGE_THROAT_STRENGTH = 780;
export const LAGRANGE_SLINGSHOT_INNER_RADIUS = 350;
export const LAGRANGE_SLINGSHOT_OUTER_RADIUS = 750;
export const LAGRANGE_SLINGSHOT_MULTIPLIER = 1.6;

// ---- the star you feed ------------------------------------------------------------------------------

/** What the pilot throws in makes it grow; full, it swells and lets go (src/systems/lagrangeStar.js runs it). */
export const LAGRANGE_STAR = Object.freeze({
  /** Full. A wasp or a small rock is about 6 of it, a big rock 12. */
  full: 60,
  /** As near to full as it gets without the pilot: what falls in by itself never sets it off. */
  brim: 57,
  throat: 155,
  /** Pull it adds to the room's own at full. A wasp's engine is worth 96. */
  pull: 155,
  swellS: 2,
  /** The shove: how far it reaches, how fast its front travels, and what it gives a hull beside the star. */
  reach: 1150,
  frontSpeed: 1000,
  push: 760,
});

/** How full the star is, 0 to 1. This and `lagrangeStarSwell` are all anyone else reads of it. Pure. */
export function lagrangeStarFill(state) {
  const star = state?.run?.arenaId === LAGRANGE_ARENA_ID ? runStar(state.run) : null;
  return star ? Math.min(1, star.mass / LAGRANGE_STAR.full) : 0;
}

/** How far into its swell it is, 0 to 1, or -1 when it is not swelling. Pure. */
export function lagrangeStarSwell(state) {
  const at = state?.run?.arenaId === LAGRANGE_ARENA_ID ? runStar(state.run).swellAt : null;
  const t = at === null ? -1 : ((state.simTime || 0) - at) / LAGRANGE_STAR.swellS;
  return t >= 0 && t <= 1.05 ? Math.min(1, t) : -1;
}

/** Is it swelling, or is its shove still on the way out? The round waits for that to end. Pure. */
export function lagrangeStarBusy(state) {
  const at = state?.run?.arenaId === LAGRANGE_ARENA_ID ? state.run.telemetry?.star?.swellAt : null;
  if (!Number.isFinite(at)) return false;
  const t = state.simTime - at;
  return t >= 0 && t <= LAGRANGE_STAR.swellS + LAGRANGE_STAR.reach / LAGRANGE_STAR.frontSpeed + 0.1;
}

export function lagrangeStarThroat(fill) {
  return LAGRANGE_THROAT_RADIUS + (LAGRANGE_STAR.throat - LAGRANGE_THROAT_RADIUS) * fill;
}

/** The shove's strength `d` out from the star, 1 to 0. Pure. */
export function lagrangeShoveAt(d) {
  return Math.max(0, 1 - d / LAGRANGE_STAR.reach) ** 0.8;
}

function blocksPassage(solid, from, to, radius = 0) {
  const { pos: at, levelBox: box, collisionProxyManifest: proxy } = solid;
  if (!box || boxEntry(from.x - at.x, from.z - at.z, to.x - from.x, to.z - from.z,
    box.hx + radius, box.hz + radius) >= 1) return false;
  if (!proxy) return true;
  // A pilot inside a jaw can still see the star. Trace through the same
  // curved steel and plate orientation survivalArena gives the native body.
  const rot = solid.kind === 'plate' ? foundryPlateShape(solid).rot : solid.rot;
  const hit = {};
  return sweepCollisionProxyInto(hit, { pos: at, rot, radius: solid.radius }, proxy, from, to, radius)
    && hit.t < 1;
}

/** Is one of the room's fixed hulls (`solids`) between the star and here? Pure. */
export function lagrangeSheltered(core, pos, solids) {
  for (const solid of solids) if (blocksPassage(solid, core, pos)) return true;
  return false;
}

/** Is the pilot pointing at the star? The line from his ship through the pointer has to cross its throat. Pure. */
export function lagrangeStarAimed(state, core) {
  const pilot = state?.entities?.get?.(state.playerId)?.pos, aim = state?.input?.aimWorld;
  if (!pilot || !Number.isFinite(aim?.x) || !Number.isFinite(aim?.z)) return false;
  const ax = aim.x - pilot.x, az = aim.z - pilot.z, a = Math.hypot(ax, az);
  const cx = core.x - pilot.x, cz = core.z - pilot.z;
  return a > 1 && ax * cx + az * cz > 0 && Math.abs(ax * cz - az * cx) / a < 110;
}

// A ship in the open mouth first has to back out. Aim for the furthest
// reachable corner on its own side. A wide turn here runs into the rim.
function roundJaw(solid, core, x, z, out) {
  const { pos, levelBox: box } = solid;
  const side = Math.sign(pos.z - core.z);
  const across = x - pos.x, along = side * (z - pos.z);
  if (Math.abs(across) > box.hx + 90 || along < -box.hz - 200 || along > box.hz + 120) return false;
  const from = { x, z };
  out.x = pos.x;
  out.z = pos.z + side * (box.hz + 52);
  if (!blocksPassage(solid, from, out, 22)) return true;
  out.x = pos.x + (across < 0 ? -1 : 1) * (box.hx + 45);
  if (!blocksPassage(solid, from, out, 22)) return true;
  out.z = pos.z - side * (box.hz + 52);
  if (blocksPassage(solid, from, out, 22)) out.x = x;
  return true;
}

/**
 * Where a ship that can read the room goes while the star swells: behind the nearest hull that will hide it,
 * or straight out. False when there is nothing to run from here. Pure.
 */
export function lagrangeStarFlee(state, level, x, z, out) {
  if (lagrangeStarSwell(state) < 0) return false;
  const core = level.vortex, dx = x - core.x, dz = z - core.z, d = Math.hypot(dx, dz);
  if (!(d < LAGRANGE_STAR.reach) || !(d > 1)) return false;
  let near = 260;
  out.x = x + dx / d * 400; out.z = z + dz / d * 400;
  for (const solid of level.solids) {
    const { pos, levelBox: box } = solid;
    if (!box) continue;
    if (solid.spaceStructure === 'containment-jaw' && roundJaw(solid, core, x, z, out)) return true;
    const sx = pos.x - core.x, sz = pos.z - core.z, s = Math.hypot(sx, sz) || 1;
    const behind = Math.max(box.hx, box.hz) + 40;
    const hx = pos.x + sx / s * behind, hz = pos.z + sz / s * behind, way = Math.hypot(hx - x, hz - z);
    if (way < near) { near = way; out.x = hx; out.z = hz; }
  }
  return true;
}

/** Wave-10 boss is a role over the existing dreadnought hull, not a new model. */
export const LAGRANGE_BOSS_ROLE = Object.freeze({
  id: 'tidal_engine',
  hullId: 'dreadnought_boss',
  role: 'elite',
  law: LAGRANGE_ARENA_ID,
  vanes: 2,
  method: 'thrown_mass',
  invulnerable: false,
});

/** Distance from the fight anchor to each pylon. Overlap at the midpoint is the saddle. */
export const LAGRANGE_PYLON_SEP = 180;
/** Room-scale, gentler than a player Well (240 / 190). */
export const LAGRANGE_WELL_RADIUS = 500;
export const LAGRANGE_WELL_STRENGTH = 110;
export const LAGRANGE_WELL_FALLOFF = 1.2;

function along(at, bearing, distance) {
  return { x: at.x + bearing.x * distance, z: at.z + bearing.z * distance };
}

function wellSpec(center, extra = {}) {
  return {
    kind: 'well',
    center,
    radius: LAGRANGE_WELL_RADIUS,
    strength: LAGRANGE_WELL_STRENGTH,
    falloff: LAGRANGE_WELL_FALLOFF,
    ...extra,
  };
}

/**
 * PURE pylon placement. Two points, equal and opposite on `axis` through `at`.
 * The midpoint is `at` — that is the authored equilibrium.
 */
export function lagrangePylons(at, axis, sep = LAGRANGE_PYLON_SEP) {
  return {
    a: along(at, axis, -sep),
    b: along(at, axis, sep),
    saddle: { x: at.x, z: at.z },
  };
}

function perpOf(bearing) {
  return { x: -bearing.z, z: bearing.x };
}

function currentToy(id, center, dir) {
  return {
    id,
    kind: 'current',
    verb: 'carry',
    hazardType: 'debris_current',
    usable: true,
    center,
    dir: { x: dir.x, z: dir.z },
    radius: 280,
    strength: 96,
    falloff: 1.15,
    halfAngleRad: 0.48,
    edgeSoftRad: 0.12,
  };
}

function placeLagrangeToys(at, throwAxis, pylons) {
  const hold = perpOf(throwAxis);
  const shutterMid = along(at, throwAxis, 10);
  const axis = { x: throwAxis.x, z: throwAxis.z };
  const back = { x: -throwAxis.x, z: -throwAxis.z };
  return [
    {
      id: 'ridge_shutter',
      kind: 'shutter',
      verb: 'cut',
      hazardType: 'debris',
      usable: true,
      a: along(shutterMid, hold, -36),
      b: along(shutterMid, hold, 36),
    },
    currentToy('throw_current', along(pylons.a, axis, 24), axis),
    currentToy('saddle_current', along(pylons.b, back, 24), back),
  ];
}

function roomPoint(at, x, z) {
  return { x: at.x + x, z: at.z + z };
}

export function lagrangeInnerThroat(at = { x: 0, z: 0 }) {
  const center = roomPoint(at, LAGRANGE_CORE.x, LAGRANGE_CORE.z);
  return {
    id: 'crucible-inner-throat',
    kind: 'crusher',
    fieldKind: 'well',
    swallow: true,
    verb: 'kill',
    hazardType: 'debris',
    usable: true,
    solid: false,
    center,
    pos: { ...center },
    anvil: { ...center },
    radius: LAGRANGE_THROAT_RADIUS,
    strength: LAGRANGE_THROAT_STRENGTH,
    falloff: 1.15,
    anvilRadius: LAGRANGE_THROAT_RADIUS,
    cycle: { warningS: 0, surgeS: 1, calmS: 0 },
  };
}

/** PURE membership reading; the throat boundary is included and the core has no singular divide. */
export function lagrangeInnerThroatRead(pos, at = { x: 0, z: 0 }) {
  const valid = Number.isFinite(pos?.x) && Number.isFinite(pos?.z);
  const distance = valid
    ? Math.hypot(pos.x - at.x - LAGRANGE_CORE.x, pos.z - at.z - LAGRANGE_CORE.z)
    : Infinity;
  const inside = distance <= LAGRANGE_THROAT_RADIUS;
  return { distance, inside, strength: inside ? LAGRANGE_THROAT_STRENGTH : 0 };
}

/**
 * PURE slingshot reading. A pass is tangential when its sideways speed exceeds its radial
 * speed; falling straight in or sitting still is not a slingshot. Either orbit direction
 * qualifies in the inclusive 350..750 WU band. The multiplier identifies a qualifying tangential sample for the pass tracker.
 */
export function lagrangeSlingshotRead({ pos, vel, at = { x: 0, z: 0 } } = {}) {
  const valid = Number.isFinite(pos?.x) && Number.isFinite(pos?.z)
    && Number.isFinite(vel?.x) && Number.isFinite(vel?.z);
  if (!valid) {
    return { distance: Infinity, inBand: false, radialSpeed: 0, tangentSpeed: 0, multiplier: 1 };
  }
  const dx = pos.x - at.x - LAGRANGE_CORE.x;
  const dz = pos.z - at.z - LAGRANGE_CORE.z;
  const distance = Math.hypot(dx, dz);
  const radialSpeed = distance > 0 ? (dx * vel.x + dz * vel.z) / distance : 0;
  const tangentSpeed = distance > 0 ? Math.abs(dx * vel.z - dz * vel.x) / distance : 0;
  const inBand = distance >= LAGRANGE_SLINGSHOT_INNER_RADIUS
    && distance <= LAGRANGE_SLINGSHOT_OUTER_RADIUS;
  return {
    distance,
    inBand,
    radialSpeed,
    tangentSpeed,
    multiplier: inBand && tangentSpeed > Math.abs(radialSpeed)
      ? LAGRANGE_SLINGSHOT_MULTIPLIER : 1,
  };
}

// Transient room credit follows the launched body, without adding a saved entity field.
const SLINGSHOT_UNTIL = new WeakMap();
export function isLagrangeSlingshot(body, now) {
  return (SLINGSHOT_UNTIL.get(body) ?? -Infinity) > now;
}
export function markLagrangeSlingshot(body, now) {
  SLINGSHOT_UNTIL.set(body, now + 3);
}

// A load the pilot lets go while circling falls in toward the core, whips once round it and climbs back
// out to where he let go. There the sling throws it on along his own throw, LAGRANGE_SLINGSHOT_MULTIPLIER
// times as fast as he let it go. It falls out of the ride if something stops it or turns it back.
export const LAGRANGE_RIDE_MIN_SPEED = 45;
/** How near the core it falls. The ride dives well inside the containment jaws. */
export const LAGRANGE_RIDE_RADIUS = 300;
/** It goes round at least this fast, so a slow load is back in a few seconds too. */
export const LAGRANGE_RIDE_SPEED = 460;
const RIDE_SPEED_CAP = 1400;
/** survivalArena installs the core first, in its first fixed slot (ARENA_FIELD_SLOT_IDS). */
const LAGRANGE_CORE_FIELD_ID = 'survival_arena_field_a';
const RIDE_LAP = Math.PI * 2;
const RIDE_TURN_RATE = 10;
const RIDE_PACE_RATE = 4;
const RIDE_AHEAD = 0.3;
const RIDING_UNTIL = new WeakMap();
const SHOVED_UNTIL = new WeakMap();

/** The star has just thrown this body out: it flies, it does not go round. */
export function isLagrangeShoved(body, now) {
  return (SHOVED_UNTIL.get(body) ?? -Infinity) > now;
}
export function markLagrangeShoved(body, now) {
  SHOVED_UNTIL.set(body, now + 3);
}

/** Is this body on its way round right now? Transient, like the sling credit above. */
export function isLagrangeRide(body, tick) {
  return (RIDING_UNTIL.get(body) ?? -Infinity) >= tick;
}
export function markLagrangeRide(body, tick) {
  RIDING_UNTIL.set(body, tick + 1);
}

/** The core this room's live fields hang on, read from the fields themselves, or null in any other room. */
export function lagrangeCoreField(state, fields) {
  return state?.run?.arenaId === LAGRANGE_ARENA_ID
    ? fields.find(field => field?.id === LAGRANGE_CORE_FIELD_ID) ?? null : null;
}

/** How much of the way out it is, 1 where it was let go and 0 right round the back. Pure. */
const rideOut = lap => Math.cos(Math.max(0, Math.min(RIDE_LAP, lap)) / 2) ** 16;

/** The path: how far from the core a load let go `from` out is, `lap` radians later. Pure. */
export function lagrangeRidePath(from, lap) {
  const inner = Math.min(from, LAGRANGE_RIDE_RADIUS);
  return inner + (from - inner) * rideOut(lap);
}

/** A ride for a load this far from the core, moving like this, or null when it would not go round. */
export function startLagrangeRide(dx, dz, vx, vz) {
  const from = Math.hypot(dx, dz), speed = Math.hypot(vx, vz), across = dx * vz - dz * vx;
  if (from < LAGRANGE_SLINGSHOT_INNER_RADIUS || from > LAGRANGE_SLINGSHOT_OUTER_RADIUS
    || speed < LAGRANGE_RIDE_MIN_SPEED || Math.abs(across) <= Math.abs(dx * vx + dz * vz)) return null;
  return { from, speed, hx: vx / speed, hz: vz / speed, way: across < 0 ? -1 : 1, angle: Math.atan2(dz, dx), lap: 0 };
}

/**
 * One step of a ride. Writes the velocity it should have into `out.x`, `out.z` and answers `'round'`, or
 * `'slung'` on the step that throws it on, or null (and leaves `out`) when it has been knocked off.
 * `dive`: the pilot is pointing at the star, and past half way round it goes in there instead.
 */
export function stepLagrangeRide(ride, dx, dz, vx, vz, dt, out, dive = false) {
  const r = Math.hypot(dx, dz), speed = Math.hypot(vx, vz);
  if ((dive && ride.lap >= Math.PI) || ride.dive) {
    ride.dive = true;
    const turn = Math.min(1, RIDE_TURN_RATE * dt), going = speed || 1;
    const x = vx / going + (-dx / (r || 1) - vx / going) * turn, z = vz / going + (-dz / (r || 1) - vz / going) * turn;
    const pace = Math.max(speed, LAGRANGE_RIDE_SPEED) / (Math.hypot(x, z) || 1);
    out.x = x * pace; out.z = z * pace;
    return 'round';
  }
  const across = (dx * vz - dz * vx) * ride.way;
  if (speed < LAGRANGE_RIDE_MIN_SPEED || across <= 0 || r <= LAGRANGE_THROAT_RADIUS || r > ride.from + 120) return null;
  // A launch that takes a few steps to reach its speed counts at that speed.
  if (ride.lap < 0.1 && speed > ride.speed * 1.1) { ride.speed = speed; ride.hx = vx / speed; ride.hz = vz / speed; }
  const angle = Math.atan2(dz, dx);
  ride.lap += Math.atan2(Math.sin(angle - ride.angle), Math.cos(angle - ride.angle)) * ride.way;
  ride.angle = angle;
  const slung = Math.min(RIDE_SPEED_CAP, ride.speed * LAGRANGE_SLINGSHOT_MULTIPLIER);
  if (ride.lap >= RIDE_LAP) {
    out.x = ride.hx * slung; out.z = ride.hz * slung;
    return 'slung';
  }
  // Head for a point a little further along the path, faster the nearer the core it is.
  const ahead = angle + RIDE_AHEAD * ride.way, near = lagrangeRidePath(ride.from, ride.lap + RIDE_AHEAD);
  const toX = Math.cos(ahead) * near - dx, toZ = Math.sin(ahead) * near - dz, to = Math.hypot(toX, toZ) || 1;
  const turn = Math.min(1, RIDE_TURN_RATE * dt);
  const x = vx / speed + (toX / to - vx / speed) * turn, z = vz / speed + (toZ / to - vz / speed) * turn;
  const open = ride.lap < Math.PI ? ride.speed : slung;
  const want = open + (Math.max(LAGRANGE_RIDE_SPEED, slung) - open) * (1 - rideOut(ride.lap));
  const pace = (speed + (want - speed) * Math.min(1, RIDE_PACE_RATE * dt)) / (Math.hypot(x, z) || 1);
  out.x = x * pace; out.z = z * pace;
  return 'round';
}

/** Track net angular travel during each visit; return the velocity change once, on the way out. */
export function stepLagrangeSlingshot(tracks, body, at, speedCap) {
  const read = lagrangeSlingshotRead({ pos: body.pos, vel: body.vel, at });
  const dx = body.pos.x - at.x - LAGRANGE_CORE.x;
  const dz = body.pos.z - at.z - LAGRANGE_CORE.z;
  const angle = Math.atan2(dz, dx);
  const pass = tracks.get(body);
  if (read.inBand) {
    if (!pass) tracks.set(body, { angle, travel: 0, ride: null, spent: false });
    else {
      const delta = Math.atan2(Math.sin(angle - pass.angle), Math.cos(angle - pass.angle));
      if (read.multiplier > 1) pass.travel += delta;
      pass.angle = angle;
    }
    return null;
  }
  tracks.delete(body);
  // A load that has had its ride this visit has had its kick.
  if (!pass || pass.spent || Math.abs(pass.travel) < 40 * Math.PI / 180 || !(read.distance > 0)) return null;
  const tx = -dz / read.distance, tz = dx / read.distance;
  const tangent = body.vel.x * tx + body.vel.z * tz;
  const radial = body.vel.x * dx / read.distance + body.vel.z * dz / read.distance;
  const allowed = Math.sqrt(Math.max(0, speedCap * speedCap - radial * radial));
  const next = Math.min(Math.abs(tangent) * LAGRANGE_SLINGSHOT_MULTIPLIER, allowed);
  const gain = Math.max(0, next - Math.abs(tangent)) * Math.sign(tangent);
  return gain ? { x: tx * gain, z: tz * gain } : null;
}

// ---- the first round --------------------------------------------------------------------------------

/** Where the first two hulls of a run wait: riding round the star in the band a throw goes round in. */
const OPENING_ORBIT = Object.freeze([{ r: 560, angle: 0.62 }, { r: 600, angle: 0.3 }]);
/** They go to and fro across the side the round opens on: a jaw stands in the way of the rest of the circle. */
const OPENING_ARC = 0.7;
const OPENING_ORBIT_S = 45;
const OPENING_ORBIT_NEAR = 380;

/** Seat `index` of the opening orbit, in the world, or null. */
export function lagrangeOpeningSeat(level, index) {
  const seat = level?.arenaId === LAGRANGE_ARENA_ID ? OPENING_ORBIT[index] : null;
  return seat ? { x: level.vortex.x + Math.cos(seat.angle) * seat.r, z: level.vortex.z + Math.sin(seat.angle) * seat.r,
    starOrbit: true } : null;
}

/**
 * One of those two keeps to its arc until the pilot comes for it or 45 seconds are up. Writes the next
 * point on it and says true while it does.
 */
export function lagrangeOpeningOrbit(state, level, entity, out) {
  const data = entity?.data;
  if (data?.starOrbit !== true) return false;
  const pilot = state.entities.get(state.playerId);
  const from = data.starOrbitFrom ??= state.simTime;
  if (state.run?.wave !== 1 || state.simTime - from > OPENING_ORBIT_S || entity.hull < entity.hullMax
    || !pilot || Math.hypot(pilot.pos.x - entity.pos.x, pilot.pos.z - entity.pos.z) < OPENING_ORBIT_NEAR) {
    data.starOrbit = false;
    return false;
  }
  const angle = Math.atan2(entity.pos.z - level.vortex.z, entity.pos.x - level.vortex.x);
  if (Math.abs(angle) > OPENING_ARC) data.starOrbitWay = -Math.sign(angle);
  const ahead = angle + 0.35 * (data.starOrbitWay ??= -1);
  out.x = level.vortex.x + Math.cos(ahead) * 570;
  out.z = level.vortex.z + Math.sin(ahead) * 570;
  return true;
}

function reentryBurn(at) {
  return {
    id: 'crucible-reentry-burn',
    kind: 'furnace',
    verb: 'consume',
    hazardType: 'debris',
    usable: true,
    solid: false,
    pos: roomPoint(at, LAGRANGE_PLANET.x - LAGRANGE_PLANET.radius, LAGRANGE_PLANET.z),
    radius: LAGRANGE_PLANET.innerSoft,
    sourceCenter: roomPoint(at, LAGRANGE_PLANET.x, LAGRANGE_PLANET.z),
    innerRadius: LAGRANGE_PLANET.innerRadius,
    outerRadius: LAGRANGE_PLANET.innerRadius + LAGRANGE_PLANET.innerSoft,
    effect: 'reentry_burn',
  };
}

export function planLagrangeSpaceInstall({
  arenaPhase,
  at = { x: 0, z: 0 },
  lane = { x: 1, z: 0 },
  across = { x: 0, z: 1 },
  spin = 0,
} = {}) {
  void lane;
  void across;
  void spin;
  const phase = typeof arenaPhase === 'string' ? arenaPhase : 'idle';
  const coreStrength = phase === 'shutter_slow' ? 65 : 185;
  const fields = [
    {
      kind: 'well',
      center: roomPoint(at, LAGRANGE_CORE.x, LAGRANGE_CORE.z),
      radius: 1050,
      strength: coreStrength,
      falloff: 1.15,
    },
    {
      kind: 'well',
      center: roomPoint(at, LAGRANGE_PLANET.x, LAGRANGE_PLANET.z),
      innerRadius: 960,
      innerSoft: 220,
      radius: 1950,
      strength: 135,
      falloff: 1.2,
    },
  ];
  return {
    phase,
    note: phase === 'shutter_slow'
      ? 'the core is quiet; the shelf still pulls'
      : 'the core pulls west, the burning shelf pulls east; the ridge between them is calm',
    fields,
    mines: [],
    cover: false,
    // The furnace is live: survivalArena consumes `kind: 'furnace'` with
    // `effect: 'reentry_burn'` as real burning exposure inside its annulus. It is authored
    // furniture, not a third field slot.
    toys: [reentryBurn(at)],
    innerThroat: lagrangeInnerThroat(at),
  };
}

/**
 * PURE room for one Lagrange wave. Always the two-pylon law; phase retunes polarity and extras.
 * Returns the same { phase, note, fields, mines, cover, toys } shape as the Helios phase table.
 * Field ids are assigned by the caller (two-slot budget). Toys are extra furniture, not a third slot.
 */
export function planLagrangeInstall({
  arenaPhase,
  at = { x: 0, z: 0 },
  lane = { x: 1, z: 0 },
  across = { x: 0, z: 1 },
  lean = { x: 1, z: 0 },
  spin = 0,
} = {}) {
  const phase = typeof arenaPhase === 'string' ? arenaPhase : 'idle';
  const pylons = lagrangePylons(at, lane);
  let throwAxis = lane;
  let toyPylons = pylons;
  const out = { phase, note: '', fields: [], mines: [], cover: false, toys: [] };

  switch (phase) {
    // The law at rest: two equal wells. Sit on the ridge or be thrown along the axis.
    case 'idle':
    case 'shutter_slow':
      out.note = 'two pylons pull; the midpoint holds, the axis throws';
      out.fields.push(wellSpec(pylons.a), wellSpec(pylons.b));
      break;

    // Repel state: pylons shove outward. The centre becomes a recovery pocket.
    case 'furnace_active':
      out.note = 'both pylons shove; the saddle is a pocket, the rim is a throw';
      out.fields.push(
        { kind: 'repulsor', center: pylons.a, radius: 420, strength: 124, falloff: 1.2 },
        { kind: 'repulsor', center: pylons.b, radius: 420, strength: 124, falloff: 1.2 },
      );
      break;

    // Cover rocks plus the pull, so the debris is a thing you can hide in and also a thing that drifts.
    case 'loose_plate':
      out.note = 'cover on the ridge, and both pylons still pull';
      out.cover = true;
      out.fields.push(
        wellSpec(pylons.a, { damping: 0.55, strength: 96 }),
        wellSpec(pylons.b, { damping: 0.55, strength: 96 }),
      );
      break;

    // Tide: pylons shift onto the across-axis so the ridge rotates. Same KIND, new hold line.
    case 'shutter_alternating': {
      out.note = 'the ridge has rotated; hold is now across the arrival';
      const tide = lagrangePylons(at, across);
      throwAxis = across;
      toyPylons = tide;
      out.fields.push(wellSpec(tide.a), wellSpec(tide.b));
      break;
    }

    // Arrival lane is the throw axis, and the flanks of the mouth are mined.
    case 'shutter_lane_close': {
      out.note = 'the arrival is the throw axis, and the mouth is mined';
      out.fields.push(wellSpec(pylons.a), wellSpec(pylons.b));
      const flank = along(at, lane, 185);
      for (const offset of [-185, -125, 125, 185]) {
        out.mines.push({
          x: flank.x + across.x * offset,
          z: flank.z + across.z * offset,
        });
      }
      break;
    }

    // Heavy damping in both basins: the room holds you if you enter a well, and drinks dash.
    case 'absorbent_screen':
      out.note = 'both basins drink momentum; the ridge still holds, the axis still throws';
      out.fields.push(
        wellSpec(pylons.a, { damping: 2.2, strength: 72 }),
        wellSpec(pylons.b, { damping: 2.2, strength: 72 }),
      );
      break;

    // Tidal Engine: one pylon pulls, the other shoves. The saddle slides off the midpoint.
    // Same two kernel slots, opposite polarity — the boss is a field state, not a new hull.
    case 'boss': {
      out.note = 'tidal engine: one pylon pulls, one shoves, mined ring, cover';
      out.cover = true;
      out.fields.push(
        wellSpec(pylons.a, { strength: 150, radius: 520, damping: 0.5 }),
        { kind: 'repulsor', center: pylons.b, radius: 420, strength: 150, falloff: 1.25 },
      );
      for (let i = 0; i < 4; i++) {
        const angle = spin + (i / 4) * Math.PI * 2;
        out.mines.push({
          x: at.x + Math.cos(angle) * 205,
          z: at.z + Math.sin(angle) * 205,
        });
      }
      break;
    }

    default:
      out.note = 'inert room';
      break;
  }

  if (out.note && out.note !== 'inert room') {
    out.toys = placeLagrangeToys(at, throwAxis, toyPylons);
  }
  return out;
}
