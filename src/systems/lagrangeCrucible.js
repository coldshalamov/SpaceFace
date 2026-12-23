// Lagrange Rift — the fixed zero-g room's two fields: a collapsed core and a burning shelf.
// The existing field kernel owns their force. Throat and slingshot helpers are pure readings;
// they never write a body's velocity, award money, or occupy another field slot.
//
// The old two-pylon installer below remains for its non-Swarm callers and recorded scenarios.
// Swarm calls planLagrangeSpaceInstall; arrival bearings never move its landmarks.

import { LAGRANGE_CORE, LAGRANGE_PLANET } from '../data/lagrangeLevel.js';

export const LAGRANGE_ARENA_ID = 'lagrange_crucible';

export const LAGRANGE_THROAT_RADIUS = 95;
export const LAGRANGE_THROAT_STRENGTH = 780;
export const LAGRANGE_SLINGSHOT_INNER_RADIUS = 350;
export const LAGRANGE_SLINGSHOT_OUTER_RADIUS = 750;
export const LAGRANGE_SLINGSHOT_MULTIPLIER = 1.6;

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

// A load the pilot lets go while circling goes once round the core, at the speed and on the circle it
// was let go on. When it is back where it was let go, the sling (below) throws it on the way it was thrown,
// faster. It falls out of the ride if something stops it.
export const LAGRANGE_RIDE_MIN_SPEED = 45;
/** survivalArena installs the core first, in its first fixed slot (ARENA_FIELD_SLOT_IDS). */
const LAGRANGE_CORE_FIELD_ID = 'survival_arena_field_a';
const RIDE_LAP = Math.PI * 2;
const RIDE_TURN_RATE = 6;
const RIDE_LEAN_WU = 120;
const RIDING_UNTIL = new WeakMap();
const _turned = { x: 0, z: 0 };

/** Is this body on its way round right now? Transient, like the sling credit above. */
export function isLagrangeRide(body, tick) {
  return (RIDING_UNTIL.get(body) ?? -Infinity) >= tick;
}

/** PURE. Does a load this far from the core, moving like this, go round it? */
export function lagrangeRides(dx, dz, vx, vz) {
  const r = Math.hypot(dx, dz);
  return r >= LAGRANGE_SLINGSHOT_INNER_RADIUS && r <= LAGRANGE_SLINGSHOT_OUTER_RADIUS
    && Math.hypot(vx, vz) >= LAGRANGE_RIDE_MIN_SPEED
    && Math.abs(dx * vz - dz * vx) > Math.abs(dx * vx + dz * vz);
}

/** The core this room's live fields hang on, read from the fields themselves, or null in any other room. */
export function lagrangeCoreField(state, fields) {
  return state?.run?.arenaId === LAGRANGE_ARENA_ID
    ? fields.find(field => field?.id === LAGRANGE_CORE_FIELD_ID) ?? null : null;
}

/** PURE. The velocity one step further round the circle of `rideRadius`. The speed does not change. */
export function turnLagrangeRide(dx, dz, vx, vz, rideRadius, dt, out) {
  const r = Math.hypot(dx, dz) || 1, speed = Math.hypot(vx, vz) || 1;
  const way = dx * vz - dz * vx < 0 ? -1 : 1;
  const lean = Math.max(-0.5, Math.min(0.5, (rideRadius - r) / RIDE_LEAN_WU));
  const wantX = -dz / r * way + dx / r * lean, wantZ = dx / r * way + dz / r * lean;
  const want = Math.hypot(wantX, wantZ), share = Math.min(1, RIDE_TURN_RATE * dt);
  const x = vx / speed + (wantX / want - vx / speed) * share;
  const z = vz / speed + (wantZ / want - vz / speed) * share;
  const back = speed / (Math.hypot(x, z) || 1);
  out.x = x * back; out.z = z * back;
  return out;
}

/**
 * One step of the ride, after `stepLagrangeSlingshot` has noted this visit. Returns the velocity change
 * that keeps the load on its circle, in a reused object, or null when it is not riding.
 */
export function stepLagrangeRide(tracks, body, at, tick, dt) {
  const pass = tracks.get(body);
  if (!pass || pass.spent) return null;
  const dx = body.pos.x - at.x - LAGRANGE_CORE.x, dz = body.pos.z - at.z - LAGRANGE_CORE.z;
  if (!lagrangeRides(dx, dz, body.vel.x, body.vel.z)) return null;
  const angle = Math.atan2(dz, dx);
  if (pass.rideRadius == null) { pass.rideRadius = Math.hypot(dx, dz); pass.lap = 0; pass.rideAngle = angle; }
  pass.lap += Math.abs(Math.atan2(Math.sin(angle - pass.rideAngle), Math.cos(angle - pass.rideAngle)));
  pass.rideAngle = angle;
  RIDING_UNTIL.set(body, tick + 1);
  turnLagrangeRide(dx, dz, body.vel.x, body.vel.z, pass.rideRadius, dt, _turned);
  _turned.x -= body.vel.x; _turned.z -= body.vel.z;
  return _turned;
}

/** The rope has it again: letting go once more is a new ride. */
export function endLagrangeRide(tracks, body) {
  const pass = tracks.get(body);
  if (pass) { pass.rideRadius = null; pass.lap = 0; pass.spent = false; }
  RIDING_UNTIL.delete(body);
}

/** Track net angular travel during each visit; return the velocity change once, at the end of a ride or on the way out. */
export function stepLagrangeSlingshot(tracks, body, at, speedCap) {
  const read = lagrangeSlingshotRead({ pos: body.pos, vel: body.vel, at });
  const dx = body.pos.x - at.x - LAGRANGE_CORE.x;
  const dz = body.pos.z - at.z - LAGRANGE_CORE.z;
  const angle = Math.atan2(dz, dx);
  let pass = tracks.get(body);
  const lapped = read.inBand && pass?.lap >= RIDE_LAP && !pass.spent;
  if (read.inBand && !lapped) {
    if (!pass) tracks.set(body, { angle, travel: 0 });
    else {
      const delta = Math.atan2(Math.sin(angle - pass.angle), Math.cos(angle - pass.angle));
      if (read.multiplier > 1) pass.travel += delta;
      pass.angle = angle;
    }
    return null;
  }
  if (!pass || pass.spent) { tracks.delete(body); return null; }
  if (lapped) pass.spent = true;
  else tracks.delete(body);
  if (Math.abs(pass.travel) < 40 * Math.PI / 180 || !(read.distance > 0)) return null;
  const tx = -dz / read.distance, tz = dx / read.distance;
  const tangent = body.vel.x * tx + body.vel.z * tz;
  const radial = body.vel.x * dx / read.distance + body.vel.z * dz / read.distance;
  const allowed = Math.sqrt(Math.max(0, speedCap * speedCap - radial * radial));
  const next = Math.min(Math.abs(tangent) * LAGRANGE_SLINGSHOT_MULTIPLIER, allowed);
  const gain = Math.max(0, next - Math.abs(tangent)) * Math.sign(tangent);
  return gain ? { x: tx * gain, z: tz * gain } : null;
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
