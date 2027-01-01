// Swarm arrival geometry and per-wave first-act admission. Placement never writes velocity.
// While the pilot waits, canonical damage/fuse owners hold harm; bodies keep their motion
// and resume ordinary damage after the act. The geometry tests below never park a body.
import { resolvePhysicsBodySpec, physicsBodyNativeReady } from '../core/physicsAuthority.js';
import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { SWARM_MIN_ARRIVAL_WU } from '../data/swarmMode.js';
import { foundryBoxBlocks } from '../data/foundryRooms.js';
import { HUNT_SPEED_MULT, packArchetypeFor } from '../data/aiBehaviours.js';
import { swarmCharacterFor } from '../data/swarmCharacter.js';
import { entityIndexFresh, queryTypes } from '../core/entityQuery.js';
import { queryPlacementObstacles } from './spawnClearance.js';
import {
  FOUNDRY_HALL_HALF_Z, FOUNDRY_PARTITION_X, FOUNDRY_PARTITION_GAPS, FOUNDRY_FREIGHT_LANE_Z,
  FOUNDRY_GATEHOUSE, foundryDoorsFrom, foundryGapShut, foundryGatehouseBay, foundryHallAhead, foundryHallContains,
  foundryHallOnFreightStrip, foundryHallOnPartition, foundryHallRoute, rankFoundryDoors,
} from '../data/foundryHall.js';
import { activeFoundryHall, pilotInHall, pilotReach } from './foundryHallRuntime.js';
import { lagrangeOpeningSeat } from './lagrangeCrucible.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { spaceGateForBearing, spaceGateSeat, spaceLevelRoute } from '../data/swarmSpaceLevels.js';
import { gateBearing } from '../data/swarmArenaLayout.js';
import { finite } from '../core/math.js';

export const SWARM_SPAWN_LOOKAHEAD_S = 0.75;
export const SWARM_SPAWN_RETRY_TICKS = 30;
const SOLIDS = new Set(['asteroid', 'wreck', 'station', 'ship', 'drone']);
const _placementScratch = [];
const _debutRockScratch = [];

/** Closest approach of two discs over the next horizon seconds (XZ world units). */
export function sweptDiscsOverlap(pos, radius, other, {
  horizon = SWARM_SPAWN_LOOKAHEAD_S, clearance = 8, velocity = null,
} = {}) {
  if (!other || other.alive === false || other.collides === false || !other.pos) return false;
  const rx = finite(other.pos.x) - pos.x;
  const rz = finite(other.pos.z) - pos.z;
  const vx = finite(other.vel?.x) - finite(velocity?.x);
  const vz = finite(other.vel?.z) - finite(velocity?.z);
  const reach = Math.max(0, finite(radius)) + clearanceFootprint(other) + Math.max(0, finite(clearance));
  return overlap(rx, rz, vx, vz, Math.max(0, finite(horizon)), reach * reach);
}

function overlap(rx, rz, vx, vz, horizon, reach2) {
  const speed2 = vx * vx + vz * vz;
  const t = speed2 > 1e-12
    ? Math.max(0, Math.min(horizon, -(rx * vx + rz * vz) / speed2)) : 0;
  const dx = rx + vx * t;
  const dz = rz + vz * t;
  return dx * dx + dz * dz < reach2;
}

/**
 * The footprint one body claims inside a placement check: the LARGER of its native
 * collider and its authored radius. A pending spawn spec is not an entity yet:
 * `resolvePhysicsBodySpec` can answer a default radius while the authored `radius` is the
 * hull that is about to exist — so a reserved neighbour is never treated as smaller than
 * its arriving body. Placement planners that pre-space bodies the live recheck will
 * measure must space by this same footprint, or the field silently drops what they accept.
 */
export function clearanceFootprint(other) {
  const nativeRadius = resolvePhysicsBodySpec(other)?.radius;
  const authoredRadius = finite(other && other.radius, 10);
  if (nativeRadius >= 0) return Math.max(nativeRadius, authoredRadius);
  return authoredRadius >= 0 ? authoredRadius : 10;
}

/** All live solid occupants, including the pilot and same-tick arrivals, are obstacles. */
export function swarmPlacementIsClear(state, pos, radius, options = {}) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)
    || !Number.isFinite(radius) || radius < 0) return false;
  return placementIsClear(pos, radius, options, seatOccupants(state, options));
}

function seatOccupants(state, options) {
  // Most of the Foundry is wall. A boolean test can skip those pieces
  // directly, without gathering and sorting 300 stations into Map order.
  if (options.skipHallPieces && entityIndexFresh(state)
    && state.entityList?.length === state.entities?.size) return state.entityList;
  const map = typeof state?.entities?.values === 'function';
  return queryPlacementObstacles(state, _placementScratch, map ? 'map' : 'list',
    () => map ? state.entities.values() : state?.entityList || []);
}

function solidForSeat(e, skipHall) {
  if (!e || e.alive === false || e.collides === false || !e.pos) return false;
  const part = skipHall && e.data?.foundryHallPiece;
  return (!part || part === 'obstacle') && (SOLIDS.has(e.type)
    || (e.physicsBody?.schemaVersion === 1 && e.physicsBody.material !== 'massline_sensor'));
}

// One census per Big swarm arc. A Wasp can fit between two rocks yet be
// unable to get out toward the pilot. Sweep its first approach at cruise speed.
export function foundryLightSeats(state, hall) {
  const pilot = pilotInHall(state, hall), discs = [], boxes = [], route = {};
  // Only the jambs and walls are solid. Keep the doorway open.
  for (const e of hall.solids) {
    if (e.hallPiece === 'gatehouse') boxes.push(e.pos.x, e.pos.z, e.halfX, e.halfZ);
  }
  for (const e of seatOccupants(state, { skipHallPieces: true })) {
    if (!solidForSeat(e, true) || e.id === state.playerId) continue;
    const box = !e.data?.roomDynamic && e.data?.foundryHallBox;
    if (box) boxes.push(e.pos.x, e.pos.z, box.hx, box.hz);
    else discs.push(e.pos.x, e.pos.z, clearanceFootprint(e), finite(e.vel?.x), finite(e.vel?.z));
  }
  return (angle, reach, enemyId) => {
    const radius = swarmCharacterFor(enemyId).radius, speed = packArchetypeFor(enemyId, true).speed;
    const time = Math.min(SWARM_SPAWN_LOOKAHEAD_S, reach / speed);
    // Same reach and RNG stream, nearest bearing first. An entirely blocked
    // ring waits for the next arc, just as the full ships wait at a door.
    bearings: for (let lane = 0; lane < 64; lane++) {
      const bearing = angle + (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) * Math.PI / 32;
      const dx = Math.cos(bearing), dz = Math.sin(bearing);
      const x = pilot.x + dx * reach, z = pilot.z + dz * reach;
      if (!foundryHallContains(hall, x, z, radius) || foundryHallOnPartition(hall, x, z, radius)
        || foundryHallRoute(hall, x, z, pilot.x, pilot.z, route)) continue;
      const vx = dx * speed, vz = dz * speed;
      for (let i = 0; i < boxes.length; i += 4) {
        const rx = x - boxes[i], rz = z - boxes[i + 1];
        if (foundryBoxBlocks(rx, rz, rx - vx * time, rz - vz * time,
          boxes[i + 2] + radius, boxes[i + 3] + radius)) continue bearings;
      }
      for (let i = 0; i < discs.length; i += 5) {
        const gap = discs[i + 2] + radius;
        if (overlap(discs[i] - x, discs[i + 1] - z,
          vx + discs[i + 3], vz + discs[i + 4], time, gap * gap)) continue bearings;
      }
      return { x, z };
    }
    return null;
  };
}

function placementIsClear(pos, radius, options, occupants) {
  const skipHall = options.skipHallPieces === true;
  const useSpaceLevelBoxes = options.useSpaceLevelBoxes === true && options.velocity == null;
  for (const entity of occupants) {
    if (!solidForSeat(entity, skipHall)) continue;
    // Fixed space plates install a native box and its conservative world AABB.
    // Their circumscribed radius can cover a neighbouring debris pocket.
    const box = useSpaceLevelBoxes && entity.data?.roomKind === 'plate'
      && entity.data.roomDynamic === false && entity.physicsBody?.dynamic === false ? entity.data.levelSolidBox : null;
    if (box && Number.isFinite(box.hx) && box.hx > 0 && Number.isFinite(box.hz) && box.hz > 0
      && (entity.vel?.x ?? 0) === 0 && (entity.vel?.z ?? 0) === 0
      && Number.isFinite(entity.pos?.x) && Number.isFinite(entity.pos?.z)) {
      if (entity.alive === false || entity.collides === false) continue;
      const dx = Math.max(0, Math.abs(entity.pos.x - pos.x) - box.hx);
      const dz = Math.max(0, Math.abs(entity.pos.z - pos.z) - box.hz);
      if (Math.hypot(dx, dz) < radius + Math.max(0, finite(options.clearance, 8))) return false;
      continue;
    }
    if (sweptDiscsOverlap(pos, radius, entity, options)) return false;
  }
  return clearsReserved(pos, radius, options);
}

function clearsReserved(pos, radius, options) {
  if (options.reserved) for (const e of options.reserved) {
    if (sweptDiscsOverlap(pos, radius, e, options)) return false;
  }
  return true;
}

// A blocked door can try 192 nearby seats. Keep only discs whose relative
// sweep can reach this square. Moving to another door rebuilds the square.
// No user callback runs while a slab is borrowed. A rejected recipe can move,
// add or resize a body (or run a nested search), so discard it before resuming.
const SEAT_WINDOW = 256;
const STRIDE = 5;
let slab = new Float64Array(256 * STRIDE);
function prepareDiscs(occupants, center, radius, options, horizon) {
  const vx = finite(options.velocity?.x), vz = finite(options.velocity?.z);
  const gap = options.clearance === undefined ? 8 : Math.max(0, finite(options.clearance));
  let n = 0;
  for (const e of occupants) {
    if (!solidForSeat(e, options.skipHallPieces === true)) continue;
    const reach = radius + clearanceFootprint(e) + gap;
    const { pos, vel } = e;
    const x = pos.x, z = pos.z;
    const dx = (vel ? vel.x : 0) - vx, dz = (vel ? vel.z : 0) - vz;
    if (Math.abs(x - center.x) > SEAT_WINDOW + reach + Math.abs(dx) * horizon
      || Math.abs(z - center.z) > SEAT_WINDOW + reach + Math.abs(dz) * horizon) continue;
    if (n === slab.length) {
      const larger = new Float64Array(n * 2);
      larger.set(slab);
      slab = larger;
    }
    slab[n++] = x;
    slab[n++] = z;
    slab[n++] = dx;
    slab[n++] = dz;
    slab[n++] = reach * reach;
  }
  return n;
}

function clearsDiscs(pos, n, horizon) {
  for (let i = 0; i < n; i += STRIDE) {
    if (overlap(slab[i] - pos.x, slab[i + 1] - pos.z, slab[i + 2], slab[i + 3], horizon, slab[i + 4])) return false;
  }
  return true;
}

function makeSeatTest(state, radius, options, requireSeat = null) {
  const reusable = !options.inside && !options.useSpaceLevelBoxes;
  const sized = Number.isFinite(radius) && radius >= 0;
  let cx, cz, horizon, count = -1;
  return pos => {
    if (options.inside && !options.inside(pos)) return false;
    if (!sized || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    if (reusable) {
      if (count < 0 || Math.abs(pos.x - cx) > SEAT_WINDOW || Math.abs(pos.z - cz) > SEAT_WINDOW) {
        cx = pos.x;
        cz = pos.z;
        horizon = options.horizon === undefined ? SWARM_SPAWN_LOOKAHEAD_S : Math.max(0, finite(options.horizon));
        count = prepareDiscs(seatOccupants(state, options), pos, radius, options, horizon);
      }
      if (!clearsDiscs(pos, count, horizon) || !clearsReserved(pos, radius, options)) return false;
    } else if (!placementIsClear(pos, radius, options, seatOccupants(state, options))) return false;
    if (!requireSeat || requireSeat(pos)) return true;
    count = -1;
    return false;
  };
}

/**
 * Deterministic bounded search near the intended gate. A blocked gate returns null;
 * it never manufactures a collision, jumps through the player, or hides a ship kilometres away.
 * Search changes neither the RNG stream nor any existing body's position/velocity.
 */
export function findSwarmArrival(state, proposed, radius, options = {}) {
  if (!proposed || !Number.isFinite(proposed.x) || !Number.isFinite(proposed.z)
    || !Number.isFinite(radius) || radius < 0) return null;
  // Zero-g space levels: the wave comes through the Jump-Ring gate on its authored side and is
  // seated inside that gate's clear inward runway, never on top of a hull.
  if (options.ingress === true) {
    const space = activeSwarmSpaceLevel(state);
    if (space) {
      const seat = findSpaceGateArrival(state, space, radius, options);
      if (seat) return seat;
    }
  }
  // FOUNDRY-HALL-1: in the closed hall an arriving body comes in through a blast door.
  if (options.ingress === true) {
    const hall = activeFoundryHall(state);
    if (hall) return findFoundryDoorArrival(state, hall, proposed, radius, options);
  }
  const player = state?.entities?.get?.(state.playerId);
  const fixedAnchor = options.anchor;
  const anchor = fixedAnchor && Number.isFinite(fixedAnchor.x) && Number.isFinite(fixedAnchor.z)
    ? fixedAnchor : player?.pos || { x: 0, z: 0 };
  const dx = proposed.x - finite(anchor.x);
  const dz = proposed.z - finite(anchor.z);
  const initial = Math.hypot(dx, dz);
  const floor = Math.max(72, finite(player?.radius, 6) + radius + 32);
  const ring = Math.max(initial, floor);
  const angle = Math.atan2(dz, dx);
  // `require` — the caller's ONE extra geometric condition (the Brood debut's recipe check).
  // A candidate that clears occupancy but fails the recipe is skipped, exactly like a blocked
  // one: the search keeps walking bearings instead of widening the recipe's meaning.
  const require = typeof options.require === 'function' ? options.require : null;
  // Never behind a wall of the staged Foundry that shuts the seat off from the pilot.
  const joined = pilotReach(state);
  const canSeat = makeSeatTest(state, radius, options,
    joined ? (pos) => joined(pos) && (!require || require(pos)) : require);
  if (initial >= floor && canSeat(proposed)) {
    return { x: proposed.x, z: proposed.z };
  }
  // Preserve throw-shaped packs when only a neighbour blocks the proposed point.
  // Search their authored disc first; actual terrain may still require a wider gate berth.
  const center = options.clusterCenter;
  const clusterRadius = finite(options.clusterRadius);
  if (center && Number.isFinite(center.x) && Number.isFinite(center.z) && clusterRadius > 0) {
    for (let sample = 0; sample < 64; sample++) {
      const localAngle = angle + sample * 2.399963229728653; // golden-angle disc samples
      const r = clusterRadius * Math.sqrt(sample / 63);
      const pos = { x: center.x + Math.cos(localAngle) * r, z: center.z + Math.sin(localAngle) * r };
      if (Math.hypot(pos.x - finite(anchor.x), pos.z - finite(anchor.z)) < floor) continue;
      if (canSeat(pos)) return pos;
    }
  }
  // Nine radii, nine bearings. Keep the arrival within +/-22.5 degrees of its tell.
  for (let radial = 0; radial < 9; radial++) {
    for (let lane = 0; lane < 9; lane++) {
      const turn = (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) * Math.PI / 32;
      const r = ring + radial * 24;
      const pos = { x: finite(anchor.x) + Math.cos(angle + turn) * r,
        z: finite(anchor.z) + Math.sin(angle + turn) * r };
      if (canSeat(pos)) return pos;
    }
  }
  return null;
}

/**
 * A pack in the open rooms is this far from where the pilot will be, on its gate's side, when it
 * arrives: outside the picture and already through its ring. The rings are 1,500 WU out, and seven
 * seconds of empty space is not a fight.
 */
const SPACE_ARRIVAL_WU = 520;
/** Where the pilot will be, this far ahead (s): first choice first. */
const SPACE_ARRIVAL_LEADS_S = Object.freeze([1.2, 0.6, 0]);
/** How far ahead of a boosting pilot a pack is seated, as a speed (WU/s). Well over his real one: the pack must be there first. */
const PILOT_BOOST_LEAD_WU_S = 1100;

/**
 * Where the pilot is going (WU/s). On his boost that is the way he is pushing: a ship just turned round
 * for a run still drifts the old way, and a pack seated by its drift is left behind for good.
 */
function pilotCourse(state, player, boostSpeed = PILOT_BOOST_LEAD_WU_S) {
  const vel = { x: finite(player?.vel?.x), z: finite(player?.vel?.z) };
  if (player?.flags?.boosting !== true) return vel;
  const rot = finite(player.rot), ahead = finite(state.input?.moveZ), right = finite(state.input?.moveX);
  let x = Math.cos(rot) * ahead - Math.sin(rot) * right, z = Math.sin(rot) * ahead + Math.cos(rot) * right;
  let push = Math.hypot(x, z);
  if (push < 0.1) { x = Math.cos(rot); z = Math.sin(rot); push = 1; }
  const speed = Math.max(boostSpeed, Math.hypot(vel.x, vel.z));
  return { x: x / push * speed, z: z / push * speed };
}

const _arrivalLine = { x: 0, z: 0 };

/** Lateral seats tried inside one gate's runway before the batch defers. */
const SPACE_GATE_SEATS = Object.freeze([0, 72, -72, 144, -144, 216, -216]);

/**
 * Seat an arriving body on the side of the Jump-Ring gate chosen by the wave's authored gate group,
 * so the flare and the bodies agree: a fight's length from the pilot, or in the gate's clear inward
 * runway when he is near it, for a capital, and for a file of Darts. Lateral seats walk across the
 * mouth. Returns null when every runway is blocked.
 */
export function findSpaceGateArrival(state, level, radius, options = {}) {
  if (!level) return null;
  const bearing = gateBearing(options.gate || 'front');
  const gates = level.gates || [];
  const byGroup = gates.find((gate) => gate.gate === options.gate);
  const preferred = byGroup || spaceGateForBearing(level, bearing);
  if (!preferred) return null;
  const player = state?.entities?.get?.(state.playerId);
  const pilot = player && player.alive !== false && player.pos ? player.pos : null;
  // Lagrange opens with two of them already riding round the star, where a throw goes round.
  const orbit = Number.isInteger(options.orbitIndex) ? lagrangeOpeningSeat(level, options.orbitIndex) : null;
  if (orbit && makeSeatTest(state, radius, options)(orbit)) return orbit;
  // Try the authored side first, then the other gates in bearing order. A pilot camping one
  // ring cannot stall the wave: the pack comes in through another clear runway.
  const ordered = gates.slice().sort((a, b) => {
    if (a === preferred) return -1;
    if (b === preferred) return 1;
    const da = a.dir.x * bearing.x + a.dir.z * bearing.z;
    const db = b.dir.x * bearing.x + b.dir.z * bearing.z;
    return da - db;
  });
  const canSeat = makeSeatTest(state, radius, options);
  if (pilot && options.capital !== true && !Number.isInteger(options.fileIndex)) {
    const { at, halfX, halfZ, vortex: star } = level, pad = radius + 100;
    let x = 0, z = 0;
    const near = { ...options, useSpaceLevelBoxes: true, inside: (pos) => Math.hypot((pos.x - at.x) / (halfX - pad), (pos.z - at.z) / (halfZ - pad)) < 1
      && !(star && Math.hypot(pos.x - star.x, pos.z - star.z) < star.radius + pad)
      && Math.hypot(pos.x - pilot.x, pos.z - pilot.z) >= SWARM_MIN_ARRIVAL_WU
      // Nothing stands between them and where he will be.
      && !spaceLevelRoute(level, pos.x, pos.z, x, z, _arrivalLine) };
    const course = pilotCourse(state, player);
    for (const lead of SPACE_ARRIVAL_LEADS_S) {
      x = pilot.x + course.x * lead - at.x; z = pilot.z + course.z * lead - at.z;
      const out = Math.max(1, Math.hypot(x / (halfX - pad), z / (halfZ - pad))); // the rim stops him
      x = at.x + x / out; z = at.z + z / out;
      for (const gate of ordered) {
        const dx = gate.pos.x - x, dz = gate.pos.z - z, far = Math.hypot(dx, dz);
        if (far <= SPACE_ARRIVAL_WU) continue;
        const seat = findSwarmLocalSeat(state, { x: x + dx / far * SPACE_ARRIVAL_WU, z: z + dz / far * SPACE_ARRIVAL_WU }, radius, near);
        if (seat) return { ...seat, gateId: gate.id, gateGroup: gate.gate };
      }
    }
  }
  for (const gate of ordered) {
    // A file runs down the runway, instead of across the gate's mouth.
    if (Number.isInteger(options.fileIndex)) {
      const seat = spaceGateSeat(gate, radius);
      const depth = Math.min(gate.runwayWu - radius - 64, Math.max(0, 2 - options.fileIndex) * 54);
      seat.x += gate.dir.x * depth;
      seat.z += gate.dir.z * depth;
      if ((!pilot || Math.hypot(seat.x - pilot.x, seat.z - pilot.z) >= SWARM_MIN_ARRIVAL_WU)
        && canSeat(seat)) return { ...seat, gateId: gate.id, gateGroup: gate.gate };
    }
    for (const lateral of SPACE_GATE_SEATS) {
      const seat = spaceGateSeat(gate, radius, lateral);
      if (!seat) continue;
      if (pilot && Math.hypot(seat.x - pilot.x, seat.z - pilot.z) < SWARM_MIN_ARRIVAL_WU) continue;
      if (canSeat(seat)) {
        return { ...seat, gateId: gate.id, gateGroup: gate.gate };
      }
    }
  }
  return null;
}

/** How deep into the room a door's arrivals may be seated, beyond their own radius. */
export const FOUNDRY_DOOR_SEAT_DEPTH_WU = 190;
/** A pack arrives as one knot in a box this wide and this deep at the door, hulls included. */
export const FOUNDRY_DOOR_KNOT_WU = 120;
/** Hulls this big (capital bosses) arrive at the door nearest the pilot. */
export const FOUNDRY_CAPITAL_ARRIVAL_RADIUS = 40;
/** A capital comes through the gatehouse when the pilot is within this of its door. */
export const FOUNDRY_CAPITAL_GATE_REACH_WU = 900;
/** Doors are ranked from where the pilot is heading, this far ahead (s). */
const FOUNDRY_DOOR_LEAD_S = 1.2;
// The opposite partition at the hearth is 1,176 WU away. Keep one pack's
// width of leeway, then use the local doors of a pilot who has moved on.
const FOUNDRY_FLANK_REACH_WU = 1300;
// On release the drift is predictable for longer than an active turn.
// Meet it past the gatehouse, still clipped by the first unbreakable wall.
const FOUNDRY_COAST_LEAD_S = 1.6;
/** What a pilot makes on his boost, and a Wasp pack over a long floor with machines in its way (WU/s). */
const PILOT_BOOST_WU_S = 390;
const PACK_HUNT_WU_S = 230;
/** A pack needs about this long from a side door to the middle of the floor (s). */
const PACK_CROSSING_S = 3;
/** Faster than this a pilot is going somewhere, not dodging (WU/s). */
const UNDER_WAY_WU_S = 150;
/** A ship this far off is in the picture, or a moment from it. */
const PACK_IN_SIGHT_WU = 140;
/** The same in the hall after round one, where the walls stop the lead sooner (WU/s). */
const FOUNDRY_BOOST_LEAD_WU_S = 700;
/** Beyond this crossing the opening pack starts at the inner edge of its doorway. */
const FOUNDRY_LONG_CROSSING_WU = 1800;
const DOOR_SEAT_SAMPLES = 96;

/** He is really moving, whatever keys he holds: a boost against a crate goes nowhere. */
export function foundryUnderWay(player) {
  return !!player && Math.hypot(finite(player.vel?.x), finite(player.vel?.z)) > UNDER_WAY_WU_S;
}

// A pilot boosting away from the gatehouse can cross into a wing before
// the tail catches up. Meet that run at a real passage, never the train slot.
function openingCrossing(hall, pilot, course, margin) {
  // There is no blast door at the south wall. A straight run down the
  // open main floor needs a side pack to cut across, ahead of the train.
  if (!hall.walls && course.z > Math.abs(course.x) * 2 && pilot.z < hall.at.z + FOUNDRY_FREIGHT_LANE_Z) {
    // A boosting pilot has already passed the middle of the south floor
    // by the time a pack can cross from a side door. Aim two pack widths
    // short of the end wall, leaving room to turn and begin the dive.
    // A slower one is met where he will be when they get there.
    const z = Math.min(hall.at.z + FOUNDRY_HALL_HALF_Z - 2 * FOUNDRY_DOOR_KNOT_WU, pilot.z + course.z * PACK_CROSSING_S);
    const x = pilot.x + course.x * (z - pilot.z) / course.z;
    if (Math.abs(x - hall.at.x) < FOUNDRY_PARTITION_X - FOUNDRY_DOOR_KNOT_WU) return { x, z };
  }
  const side = Math.sign(course.x);
  if (!side || !hall.gateDoor || side * (hall.gateDoor.pos.x - hall.start.x) >= 0) return null;
  const wall = hall.at.x + side * FOUNDRY_PARTITION_X;
  const seconds = (wall - pilot.x) / course.x;
  if (seconds <= 0 || seconds > 2) return null;
  const z = pilot.z + course.z * seconds - hall.at.z;
  for (const gap of FOUNDRY_PARTITION_GAPS) {
    // A northeast run meets the shoulder of the north passage first.
    // The pack can take the bend to its mouth while the pilot rounds it.
    const reach = gap.c < 0 && !hall.walls ? Math.max(margin, 2 * FOUNDRY_DOOR_KNOT_WU) : margin;
    if (gap.c === FOUNDRY_FREIGHT_LANE_Z || Math.abs(z - gap.c) > gap.h + reach || foundryGapShut(hall, side, gap)) continue;
    const crossingZ = hall.at.z + gap.c;
    if (Math.abs(crossingZ - pilot.z) < FOUNDRY_PARTITION_X / 2) return null;
    if (!hall.walls && gap.c < 0 && z > gap.c + gap.h) {
      // The course clips the near shoulder. Intercept on the main floor
      // before the bend. Flying to the middle of the passage first lets
      // the pilot go by on the inside while the Wasps turn around.
      // Leave half a pack width for the leading ship to brake before
      // the bend. Otherwise the nose doubles back from behind the pilot.
      const inset = gap.h + 1.5 * FOUNDRY_DOOR_KNOT_WU;
      return { x: wall - side * inset, z: crossingZ + inset };
    }
    return { x: wall - side * FOUNDRY_DOOR_KNOT_WU, z: crossingZ };
  }
  return null;
}

export function foundryBoostCrossing(state, player, hall) {
  if (Math.hypot(finite(player.vel?.x), finite(player.vel?.z)) <= 60) return null;
  return openingCrossing(hall, player.pos, pilotCourse(state, player), 0);
}

// Check once as the pilot boosts out of the start pocket. An obstacle in
// this short stretch can kick the pilot sideways right as the doors open.
export function foundryBoostObstructed(state, player, hall) {
  const velocity = pilotCourse(state, player, FOUNDRY_BOOST_LEAD_WU_S);
  // Only the north doors across the main floor have this long approach.
  // The side doors need the normal beat for the pilot to finish turning.
  if (velocity.z >= 0) return false;
  const flight = (hall.at.z - FOUNDRY_HALL_HALF_Z - player.pos.z) / velocity.z;
  if (Math.abs(player.pos.x + velocity.x * flight - hall.at.x) > FOUNDRY_PARTITION_X) return false;
  const options = { velocity, clearance: 0 };
  for (const e of state.entityList || []) {
    if (e === player || !solidForSeat(e, true)) continue;
    // A machine just cleared can still overlap its conservative disc.
    if ((e.pos.x - player.pos.x) * velocity.x + (e.pos.z - player.pos.z) * velocity.z <= 0) continue;
    if (sweptDiscsOverlap(player.pos, player.radius, e, options)) return true;
  }
  return false;
}

/**
 * FOUNDRY-HALL-1 — seat an arriving body at a blast door: the nearest that faces the pilot, or
 * of several close ones the one on the side the caller proposed (rankFoundryDoors),
 * skipping any door the pilot is too close to (E4: nothing materialises inside 1.3 screens).
 * A door that a standing wall shuts off from the pilot is never used, whoever asks for it by name.
 * Seats fill the door's mouth: inside the room, inside the doorway's width, outward-in.
 * Deterministic (no RNG); null when every door is blocked — the caller defers as it would
 * at a blocked gate, and the ship comes when a door is free or a wall opens.
 */
export function findFoundryDoorArrival(state, hall, proposed, radius, options = {}) {
  const player = state?.entities?.get?.(state.playerId);
  const pilot = player && player.alive !== false && player.pos ? player.pos : null;
  // A cargo impact can briefly kick the ship sideways as a pack picks its door.
  // Lead a held boost along the pilot's push, still stopping at the hall's walls.
  const speed = pilot ? Math.hypot(finite(player.vel?.x), finite(player.vel?.z)) : 0;
  const boosting = player?.flags?.boosting === true && speed > 60;
  // A centred boost drives the nose, including Chase where W/S owns pitch.
  const leadSpeed = state?.run?.wave === 1 ? PILOT_BOOST_LEAD_WU_S : FOUNDRY_BOOST_LEAD_WU_S;
  const course = boosting ? pilotCourse(state, player, leadSpeed) : player?.vel;
  const coasting = !boosting && !state.input?.brake && !state.input?.actions?.brake
    && !state.input?.moveX && !state.input?.moveZ;
  const from = pilot ? foundryHallAhead(hall, pilot, course, coasting ? FOUNDRY_COAST_LEAD_S : FOUNDRY_DOOR_LEAD_S) : hall.at;
  const { x: nearX, z: nearZ } = pilotInHall(state, hall);
  const usable = foundryDoorsFrom(hall, nearX, nearZ);
  const gateDoor = usable.includes(hall.gateDoor) ? hall.gateDoor : null;
  const predicate = typeof options.require === 'function' ? options.require : null;
  const pilotFloor = SWARM_MIN_ARRIVAL_WU + 1e-6;
  const r = Math.max(0, finite(radius));
  const clearOptions = { ...options, skipHallPieces: true };
  // A capital hull arrives as one: a score-backed champion is flagged by its caller (its authored
  // radius can be under the stock capital radius), every other body by its radius.
  const capital = options.capital === true || r >= FOUNDRY_CAPITAL_ARRIVAL_RADIUS;
  const canSeat = makeSeatTest(state, r, clearOptions, predicate);
  // Only callbacks can retain a rejected sample. Ordinary doors need one point per search.
  const probe = predicate || options.inside ? null : { x: 0, z: 0 };
  if (gateDoor && Number.isInteger(options.fileIndex)) {
    const door = gateDoor;
    // The lone Dart is already outside the door. Its targets wait behind it,
    // leaving the flanks clear. A blocked file uses normal safe ingress.
    const lead = options.fileIndex < 0;
    const depth = lead ? -(r + 10) : FOUNDRY_GATEHOUSE.wall + r + 4 + options.fileIndex * 46;
    const pos = { x: door.pos.x - door.normal.x * depth, z: door.pos.z - door.normal.z * depth };
    if ((lead || foundryGatehouseBay(hall, pos.x, pos.z, r))
      && (!pilot || Math.hypot(pos.x - pilot.x, pos.z - pilot.z) >= pilotFloor + r) && canSeat(pos)) return pos;
  }
  // Round one opens at the gatehouse beside the start pocket: its three are seated inside the bay,
  // behind the closed door, so the door opens on camera. The seven behind them take the nearest door.
  if (gateDoor && options.openingBay) {
    const seat = findGatehouseBaySeat(hall, r, pilot, pilotFloor, canSeat, probe, true);
    if (seat) return seat;
  }
  // A capital-class hull (a round-five boss) holds its broadside where it arrives, so it comes in
  // through the door nearest the pilot (the gatehouse included) — the way an open arena seats it a
  // couple of hundred WU off — not through the bearing's door across the level.
  // Near the start pocket that door is the gatehouse: the capital is lifted into its bay and the
  // big door opens again for something much bigger.
  if (capital && pilot && gateDoor
    && Math.hypot(gateDoor.pos.x - pilot.x, gateDoor.pos.z - pilot.z) <= FOUNDRY_CAPITAL_GATE_REACH_WU) {
    const seat = findGatehouseBaySeat(hall, r, pilot, pilotFloor, canSeat, probe);
    if (seat) return seat;
  }
  // Round one: he is boosting, or going as fast as his engine takes him.
  const pursuing = (boosting || (!hall.walls && foundryUnderWay(player))) && state?.run?.wave === 1
    && !capital && !options.foundryDoorId && !options.openingBay;
  const crossing = pursuing ? openingCrossing(hall, pilot, course, FOUNDRY_DOOR_KNOT_WU) : null;
  // The machine across the northbound run can stop a boost. The near
  // side door reaches that collision while the far north door is still
  // chasing the uninterrupted course. Keep staged room orders intact.
  const blocked = pursuing && !crossing && !hall.walls && course.z < 0
    && foundryBoostObstructed(state, player, hall);
  const meeting = crossing || (blocked ? foundryHallAhead(hall, pilot, player.vel, FOUNDRY_DOOR_LEAD_S) : from);
  // Round one's pack comes to a pilot under way by the door it can meet him from soonest: one that
  // sets out behind him, at about his own speed, never gets there.
  const leaving = pursuing && !crossing && !hall.walls;
  const doors = options.foundryDoorId
    ? usable.filter((door) => door.id === options.foundryDoorId)
    : (capital && pilot
      ? usable.slice().sort((a, b) => Math.hypot(a.pos.x - pilot.x, a.pos.z - pilot.z)
        - Math.hypot(b.pos.x - pilot.x, b.pos.z - pilot.z))
      : leaving ? soonestDoors(hall, rankFoundryDoors(hall, meeting, proposed, usable), pilot,
        blocked || !boosting ? player.vel : pilotCourse(state, player, PILOT_BOOST_WU_S), blocked ? FOUNDRY_DOOR_LEAD_S : Infinity)
        : rankFoundryDoors(hall, meeting, proposed, usable));
  // At the south end the distant bay can still be the nearest door by
  // a few units. Keep it as a fallback instead of sending a second tail.
  if ((crossing || blocked) && gateDoor && doors[0] === gateDoor) doors.push(doors.shift());
  // The first two attacks from behind share a room with the front gate.
  // At the hearth only that gate is near. Use a facing door on the other
  // side for this pack, keeping the normal search if its apron is blocked.
  if (options.flank && pilot && gateDoor && doors[0] === gateDoor) {
    const gx = gateDoor.pos.x - pilot.x, gz = gateDoor.pos.z - pilot.z;
    const rear = doors.findIndex(door => {
      const dx = door.pos.x - pilot.x, dz = door.pos.z - pilot.z;
      return dx * gx + dz * gz < 0 && dx * door.normal.x + dz * door.normal.z < 0
        && Math.hypot(dx, dz) <= FOUNDRY_FLANK_REACH_WU;
    });
    if (rear > 0) doors.unshift(doors.splice(rear, 1)[0]);
  }
  for (const door of doors) {
    // The gatehouse opens from its bay: the pack is lifted in behind the shut door and bursts out
    // together. Full bay, mates still in it: wait half a second and follow them, never a far door.
    if (door.opening === true && !capital && !options.foundryDoorId) {
      const seat = findGatehouseBaySeat(hall, r, pilot, pilotFloor, canSeat, probe);
      if (seat) return seat;
      if (packInGatehouseBay(state, hall)) return null;
      continue;
    }
    const mouthX = door.pos.x + door.normal.x * (r + 10);
    const mouthZ = door.pos.z + door.normal.z * (r + 10);
    if (pilot && Math.hypot(mouthX - pilot.x, mouthZ - pilot.z) < pilotFloor + r) continue;
    // Across the doorway first, then deeper into the room. A pack stands in one tight knot; a hull
    // that finds no room in it takes the wider fan. A capital and a named door keep the fan alone.
    const tight = capital || options.foundryDoorId ? 0 : DOOR_SEAT_SAMPLES;
    // A long chase or a crossing into the middle of the floor uses the
    // inside end of this door. Both ends have the same clearance tests.
    const acrossFloor = crossing && door === doors[0]
      && Math.abs(crossing.x - hall.at.x) < FOUNDRY_PARTITION_X - FOUNDRY_DOOR_KNOT_WU;
    const advance = pursuing && tight
      && (acrossFloor || Math.hypot(mouthX - pilot.x, mouthZ - pilot.z) > FOUNDRY_LONG_CROSSING_WU);
    // A pack crossing the whole floor is already in pursuit as it leaves
    // the side door. Check that exact course against traffic and earlier
    // arrivals. Short turns and alternate doors keep their usual approach.
    let seat = canSeat, entry;
    if (acrossFloor && options.crossingSpeed > 0) {
      const dx = crossing.x - mouthX, dz = crossing.z - mouthZ;
      const distance = Math.hypot(dx, dz);
      if (distance > FOUNDRY_PARTITION_X) {
        const scale = options.crossingSpeed * HUNT_SPEED_MULT / distance;
        entry = { x: dx * scale, z: dz * scale };
        seat = makeSeatTest(state, r, { ...clearOptions, velocity: entry }, predicate);
      }
    }
    for (let sample = 0; sample < tight + DOOR_SEAT_SAMPLES; sample++) {
      const knot = sample < tight;
      const k = knot ? sample : sample - tight;
      const t = k / (DOOR_SEAT_SAMPLES - 1);
      const across = Math.max(0, knot ? FOUNDRY_DOOR_KNOT_WU / 2 - r : door.halfWidth + 30 - r);
      const offset = (knot ? Math.max(0, FOUNDRY_DOOR_KNOT_WU - 2 * r) : FOUNDRY_DOOR_SEAT_DEPTH_WU) * t * t;
      const depth = advance ? FOUNDRY_DOOR_SEAT_DEPTH_WU - offset : offset;
      const lane = ((k * 0.6180339887498949) % 1) * 2 - 1;
      const pos = probe ?? {};
      pos.x = mouthX + door.normal.x * depth + door.along.x * lane * across;
      pos.z = mouthZ + door.normal.z * depth + door.along.z * lane * across;
      if (!foundryHallContains(hall, pos.x, pos.z, r, 4) || foundryHallOnFreightStrip(hall, pos.z, r)
        || foundryHallOnPartition(hall, pos.x, pos.z, r + 4)) continue;
      if (pilot && Math.hypot(pos.x - pilot.x, pos.z - pilot.z) < pilotFloor + r) continue;
      if (seat(pos)) {
        if (entry) pos.entryVelocity = entry;
        if (crossing && door === doors[0]) pos.openingCrossing = crossing;
        return pos;
      }
    }
  }
  return null;
}

const _doorRoute = { x: 0, z: 0 };

/**
 * `doors` by how soon a pack from each has the pilot in the picture, if he holds `course` for `lasts` seconds and
 * then stops. The ones he has turned his back on come last, with the one he is about to fly through.
 */
function soonestDoors(hall, doors, pilot, course, lasts) {
  const meets = (door) => {
    const x = door.pos.x + door.normal.x * FOUNDRY_DOOR_KNOT_WU / 2, z = door.pos.z + door.normal.z * FOUNDRY_DOOR_KNOT_WU / 2;
    if ((x - pilot.x) * course.x + (z - pilot.z) * course.z < 0
      || Math.hypot(x - pilot.x - course.x / 2, z - pilot.z - course.z / 2) < SWARM_MIN_ARRIVAL_WU) return 10;
    for (let t = 0.5; t < 10; t += 0.25) {
      const at = foundryHallAhead(hall, pilot, course, Math.min(t, lasts));
      const way = foundryHallRoute(hall, x, z, at.x, at.z, _doorRoute) ? _doorRoute : at;
      if (Math.hypot(way.x - x, way.z - z) + Math.hypot(at.x - way.x, at.z - way.z) <= PACK_IN_SIGHT_WU + PACK_HUNT_WU_S * t) return t;
    }
    return 10;
  };
  // Of two that meet him together, the one he flies toward: a pack held up there is still ahead of him.
  const ahead = ({ pos }) => ((pos.x - pilot.x) * course.x + (pos.z - pilot.z) * course.z) / Math.hypot(pos.x - pilot.x, pos.z - pilot.z);
  return doors.map((door) => ({ door, t: meets(door), ahead: ahead(door) }))
    .sort((a, b) => a.t - b.t || b.ahead - a.ahead).map((row) => row.door);
}

/** A living ship of the round still stands in the gatehouse bay. */
function packInGatehouseBay(state, hall) {
  for (const e of state?.entityList || []) {
    if (e && e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival' && !e.data.letGo && e.pos
      && foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0)) return true;
  }
  return false;
}

function findGatehouseBaySeat(hall, r, pilot, pilotFloor, canSeat, probe, openingBay = false) {
  const door = hall.gateDoor;
  const g = FOUNDRY_GATEHOUSE;

  const depthSpan = Math.max(0, 2 * (g.hx - g.wall) - 2 * r - 8);
  const across = Math.max(0, g.hz - g.wall - r - 4);
  // Readable silhouettes across the opening, away from the near wall and back
  // of the shed. A blocked seat still falls through to the swept bay search.
  for (let sample = openingBay ? -3 : 0; sample < DOOR_SEAT_SAMPLES; sample++) {
    const t = sample < 0 ? 0 : (sample * 0.7548776662466927) % 1;
    const lane = sample < 0 ? (sample + 2) * 0.58 : ((sample * 0.5698402909980532) % 1) * 2 - 1;
    const depth = g.wall + r + 4 + depthSpan * t;
    const pos = probe ?? {};
    pos.x = door.pos.x - door.normal.x * depth + door.along.x * lane * across;
    pos.z = door.pos.z - door.normal.z * depth + door.along.z * lane * across;
    if (!foundryGatehouseBay(hall, pos.x, pos.z, r)) continue;
    if (pilot && Math.hypot(pos.x - pilot.x, pos.z - pilot.z) < pilotFloor + r) continue;
    if (canSeat(pos)) return pos;
  }
  return null;
}

/**
 * A seat for matter the room already named a spot for — boss ballast on its authored
 * offsets, wreck pieces at the death site. The proposed point is kept when it is clear;
 * otherwise a bounded golden-angle disc walk looks for the nearest clear seat inside
 * `reach`. No seat inside the band returns null: the caller spends the slot rather than
 * placing inside a solid or teleporting the piece across the room. Deterministic,
 * allocation-bounded (64 candidates), touches no RNG and no existing body. `options`
 * is passed through to swarmPlacementIsClear verbatim — same rule as the Hive walls.
 */
export function findSwarmLocalSeat(state, proposed, radius, options = {}) {
  if (!proposed || !Number.isFinite(proposed.x) || !Number.isFinite(proposed.z)
    || !Number.isFinite(radius) || radius < 0) return null;
  const { reach = 160, ...clearance } = options;
  const canSeat = makeSeatTest(state, radius, clearance);
  if (canSeat(proposed)) {
    return { x: proposed.x, z: proposed.z };
  }
  const bound = Math.max(0, finite(reach));
  for (let sample = 1; sample < 64; sample++) {
    const a = sample * 2.399963229728653;
    const r = bound * Math.sqrt(sample / 63);
    const pos = { x: proposed.x + Math.cos(a) * r, z: proposed.z + Math.sin(a) * r };
    if (canSeat(pos)) return pos;
  }
  return null;
}

export const SWARM_FORTIFY_MEET_WU = 110;

/**
 * Where pack `index` of a wave arrives when the pilot has paid for defences: on the far side of
 * the outermost defence of a defended corridor, on the line from the field's anchor through it,
 * so the pack has to cross the hardware to reach the pilot. Corridors with nothing standing are
 * skipped; packs rotate over the defended ones in fixed order. Wave-start work only: allocates
 * one point and never touches the RNG. `fortify` is the Fortify owner's getArrivalGuards() answer.
 */
export function fortifiedArrivalCentre(fortify, index) {
  const guards = fortify?.guards, anchor = fortify?.anchor;
  if (!guards?.length || !Number.isFinite(anchor?.x) || !Number.isFinite(anchor?.z)) return null;
  const outer = new Map();
  for (const guard of guards) {
    const far = Math.hypot(guard.x - anchor.x, guard.z - anchor.z);
    const best = outer.get(guard.corridor);
    if (!best || far > best.far) outer.set(guard.corridor, { guard, far });
  }
  const corridors = [...outer.keys()].sort();
  const pick = outer.get(corridors[Math.abs(Math.trunc(index)) % corridors.length]);
  if (!pick || !(pick.far > 1e-6)) return null;
  const reach = pick.far + finite(pick.guard.radius, 12) + SWARM_FORTIFY_MEET_WU;
  return { x: anchor.x + (pick.guard.x - anchor.x) / pick.far * reach,
    z: anchor.z + (pick.guard.z - anchor.z) / pick.far * reach };
}

// --- PRI-11b: family debuts -----------------------------------------------------------
// The first course wave a specialist Brood family fields, ONE member lands alone beside the
// piece of the room that beats it (src/data/swarmBrood.js SWARM_BROOD_DEBUTS). Each recipe
// names the ONE geometric check below; the admission itself is the ordinary clearance/
// arrival search with that check folded in as `require`, so a near-miss that still keeps
// the recipe counts and one that breaks it does not. A room that cannot satisfy the recipe
// is not a stall — the family simply arrives the ordinary way. Wave-start work only:
// one bounded candidate list per call, no RNG, no body moved or manufactured.

function debutIdTie(a, b) {
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function debutScene(state) {
  const player = state?.entities?.get?.(state.playerId);
  if (!player?.alive || !Number.isFinite(player.pos?.x) || !Number.isFinite(player.pos?.z)) return null;
  const pilotRadius = Math.max(finite(player.radius), finite(resolvePhysicsBodySpec(player)?.radius));
  if (!(pilotRadius > 0)) return null;
  const solids = queryPlacementObstacles(state, [], 'map', () => state.entities.values());
  return { player, pilotRadius, solids };
}

/**
 * A mass the pilot can actually send at the debut member: a small free body, still and
 * alive in the room, inside the reach a first read can use. `loose` widens the court to
 * any genuine rock or wreck under the throw-and-dodge ceiling; the throwable court names
 * the arena's own debris stock. Candidates sort nearest-first, entity id breaking ties —
 * same room, same seat.
 */
function debutMassAnchors(state, player, pilotRadius, solids, loose) {
  const candidates = [];
  const rocks = queryTypes(state, ['asteroid', 'wreck'], _debutRockScratch, 'map');
  for (const rock of rocks) {
    if (!rock?.alive || rock.collides === false || rock.physicsBody === false
      || !Number.isFinite(rock.pos?.x) || !Number.isFinite(rock.pos?.z)
      || !Number.isFinite(rock.vel?.x) || !Number.isFinite(rock.vel?.z)
      || Math.hypot(rock.vel.x, rock.vel.z) > 2) continue;
    const body = resolvePhysicsBodySpec(rock);
    if (!body?.dynamic || !(body.radius > 0 && body.radius <= 9)) continue;
    if (loose) {
      if (!['asteroid', 'wreck'].includes(rock.type) || !physicsBodyNativeReady(rock)
        || !(body.mass > 0 && body.mass <= 220)
        || PHYSICS_MATERIALS[body.material]?.ghost === true
        || body.material === 'sensor' || body.material === 'massline_sensor'
        || (Number.isFinite(rock.data?.despawnAt) && rock.data.despawnAt <= finite(state.simTime) + 30)
        || (state.player?.tether?.active && state.player.tether.targetId === rock.id)) continue;
      // The pilot's reach to it is real — a mass behind a bank is not ammunition.
      const reach = { x: rock.pos.x - player.pos.x, z: rock.pos.z - player.pos.z };
      if (solids.some((o) => o !== rock && o !== player
        && sweptDiscsOverlap(player.pos, 2, o, { horizon: 1, clearance: 2, velocity: reach }))) continue;
    } else if (rock.type !== 'asteroid' || !rock.data?.swarmArenaDebris || !(rock.radius > 0)) {
      continue;
    }
    const distance = Math.hypot(rock.pos.x - player.pos.x, rock.pos.z - player.pos.z);
    if (distance < Math.max(45, pilotRadius + body.radius + 12) || distance > 120) continue;
    candidates.push({ rock, body, distance });
  }
  candidates.sort((a, b) => a.distance - b.distance || debutIdTie(a.rock.id, b.rock.id));
  return candidates;
}

/**
 * throwable / looseMass: the member lands beyond its anchor mass, on the line from the
 * pilot through it — the acid mark and the ammunition read as one picture. The `require`
 * check keeps the seat beside its own anchor, keeps that anchor's clear throw at the
 * member, and keeps the pilot a genuine crosswise escape.
 */
function debutBeyondMass(state, player, pilotRadius, solids, radius, anchors, {
  beyond, beside, escapeSpeed,
}) {
  for (const { rock, body, distance } of anchors) {
    const ux = (rock.pos.x - player.pos.x) / distance, uz = (rock.pos.z - player.pos.z) / distance;
    const rockRadius = Math.max(finite(rock.radius), finite(body.radius));
    const proposed = { x: rock.pos.x + ux * beyond, z: rock.pos.z + uz * beyond };
    const spot = findSwarmArrival(state, proposed, radius, { clearance: 8, require: (pos) => {
      // Still beside its own anchor — a wandered seat names a different court.
      if (Math.hypot(pos.x - rock.pos.x, pos.z - rock.pos.z) > beside) return false;
      // The same stone must have a clear throw at the member — not an advertised
      // shot through another bank.
      const thrown = { x: pos.x - rock.pos.x, z: pos.z - rock.pos.z };
      if (solids.some((o) => o !== rock && sweptDiscsOverlap(rock.pos, rockRadius, o,
        { horizon: 1, clearance: 2, velocity: thrown }))) return false;
      // And the pilot keeps a genuine crosswise escape from the threat's axis.
      if (![1, -1].some((side) => solids.every((o) => o === player
        || !sweptDiscsOverlap(player.pos, pilotRadius, o, { horizon: 1, clearance: 4,
          velocity: { x: -uz * side * escapeSpeed, z: ux * side * escapeSpeed } })))) return false;
      return true;
    } });
    if (spot) return { x: spot.x, z: spot.z, anchorId: rock.id };
  }
  return null;
}

/**
 * scrapeSurface: the member arrives opposite a wall the pilot can actually scrape — a
 * native-ready, non-ghost asteroid surface in the gap band, with the pilot's hull-width
 * route to its near face already proven. The member keeps the far side so the surface
 * stays behind the pilot: wall at your back, latch in front.
 */
function debutScrapeSurface(state, player, pilotRadius, solids, radius) {
  const candidates = [];
  const rocks = queryTypes(state, 'asteroid', _debutRockScratch, 'map');
  for (const rock of rocks) {
    if (!rock?.alive || rock.type !== 'asteroid' || rock.collides === false
      || rock.physicsBody === false || !physicsBodyNativeReady(rock)
      || (Number.isFinite(rock.data?.despawnAt) && rock.data.despawnAt <= finite(state.simTime) + 30)
      || !Number.isFinite(rock.pos?.x) || !Number.isFinite(rock.pos?.z)
      || !Number.isFinite(rock.vel?.x) || !Number.isFinite(rock.vel?.z)
      || Math.hypot(rock.vel.x, rock.vel.z) > 2) continue;
    const body = resolvePhysicsBodySpec(rock);
    if (!body || PHYSICS_MATERIALS[body.material]?.ghost === true
      || body.material === 'sensor' || body.material === 'massline_sensor'
      || !(finite(rock.radius) >= 8 && body.radius >= 8)) continue;
    const distance = Math.hypot(rock.pos.x - player.pos.x, rock.pos.z - player.pos.z);
    const gap = distance - body.radius - pilotRadius;
    if (gap >= 35 && gap <= 140) candidates.push({ rock, distance, body });
  }
  candidates.sort((a, b) => a.distance - b.distance || debutIdTie(a.rock.id, b.rock.id));
  for (const { rock, distance, body } of candidates) {
    const ux = (rock.pos.x - player.pos.x) / distance, uz = (rock.pos.z - player.pos.z) / distance;
    // The pilot's hull-width scrape route to the near face is real before any seat is asked.
    const contactDistance = distance - body.radius - pilotRadius;
    const scrape = { x: ux * contactDistance, z: uz * contactDistance };
    if (solids.some((o) => o !== player && o !== rock
      && sweptDiscsOverlap(player.pos, pilotRadius, o, { horizon: 1, clearance: 4, velocity: scrape }))) continue;
    const proposed = { x: player.pos.x - ux * 76, z: player.pos.z - uz * 76 };
    const spot = findSwarmArrival(state, proposed, radius, { clearance: 8, require: (pos) => {
      // The member stays on the pilot's far side from the wall — the surface behind.
      if ((pos.x - player.pos.x) * ux + (pos.z - player.pos.z) * uz >= 0) return false;
      // And the latch's own approach is unobstructed.
      const approach = { x: player.pos.x - pos.x, z: player.pos.z - pos.z };
      if (solids.some((o) => o !== player
        && sweptDiscsOverlap(pos, radius, o, { horizon: 1, clearance: 2, velocity: approach }))) return false;
      return true;
    } });
    if (spot) return { x: spot.x, z: spot.z, anchorId: rock.id };
  }
  return null;
}

/**
 * escapeLane: the member arrives in open space on a fixed bearing fan, never hidden
 * behind a bank, with the pilot's hull-width sideways escape proven on at least one
 * side — the room you can leave is the whole read for a body that bursts or shoves.
 */
function debutEscapeLane(state, player, pilotRadius, solids, radius) {
  const heading = Number.isFinite(player.rot) ? player.rot : 0;
  for (let i = 0; i < 16; i++) {
    const angle = heading + i * Math.PI / 8;
    const proposed = { x: player.pos.x + Math.cos(angle) * 130,
      z: player.pos.z + Math.sin(angle) * 130 };
    const spot = findSwarmArrival(state, proposed, radius, { clearance: 8, require: (pos) => {
      const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (!(d > 1e-6)) return false;
      // The threat approaches in open space — it never starts hidden behind a bank.
      if (solids.some((o) => o !== player && sweptDiscsOverlap(player.pos, radius, o,
        { horizon: 1, clearance: 4, velocity: { x: dx, z: dz } }))) return false;
      const ex = dx / d, ez = dz / d;
      // A genuine crosswise escape at hull width on at least one side.
      if (![1, -1].some((side) => solids.every((o) => o === player
        || !sweptDiscsOverlap(player.pos, pilotRadius, o, { horizon: 1, clearance: 4,
          velocity: { x: -ez * side * 90, z: ex * side * 90 } })))) return false;
      return true;
    } });
    if (spot) return { x: spot.x, z: spot.z, anchorId: null };
  }
  return null;
}

/**
 * The debut's seat for the recipe `needs` names, through the same clearance/arrival search
 * every Brood body uses — extended by exactly the one check the recipe requires. Returns
 * { x, z, anchorId } (anchorId is the anchor entity's id, or null for an open-lane seat),
 * or null when the room honestly cannot satisfy the recipe — scenery is never moved or
 * manufactured to make one.
 */
export function findSwarmDebutArrival(state, need, radius) {
  if (!Number.isFinite(radius) || radius <= 0) return null;
  const scene = debutScene(state);
  if (!scene) return null;
  const { player, pilotRadius, solids } = scene;
  switch (need) {
    case 'throwable':
      return debutBeyondMass(state, player, pilotRadius, solids, radius,
        debutMassAnchors(state, player, pilotRadius, solids, false),
        { beyond: 60, beside: 90, escapeSpeed: 65 });
    case 'looseMass':
      return debutBeyondMass(state, player, pilotRadius, solids, radius,
        debutMassAnchors(state, player, pilotRadius, solids, true),
        { beyond: 70, beside: 95, escapeSpeed: 90 });
    case 'scrapeSurface':
      return debutScrapeSurface(state, player, pilotRadius, solids, radius);
    case 'escapeLane':
      return debutEscapeLane(state, player, pilotRadius, solids, radius);
    default:
      return null;
  }
}

// First act belongs to one round of one run. New Game reuses the state object and
// Retry reuses the wave number, while wallet/phase changes replace the run object.
// The run owner's token survives those replacements and changes on each launch.
const pilotActs = new WeakMap();

function isCurrentPilotAct(act, run) {
  return act?.wave === run.wave && act.runToken === run.retireToken;
}

function liveFirstActFight(state) {
  const run = state && state.run;
  if (!run || run.kind !== 'survival'
    || run.ruleset !== 'swarm') return null;
  if (run.phase !== 'active' || !Number.isInteger(run.wave)) return null;
  return run;
}

/** True unless a live Swarm or Gauntlet round awaits its first pilot act. Other runs keep their existing admission. */
export function swarmPilotHasActed(state) {
  const run = liveFirstActFight(state);
  if (!run) return true;
  return isCurrentPilotAct(pilotActs.get(state), run);
}

export function noteSwarmPilotAction(state) {
  const run = liveFirstActFight(state);
  if (!run) return;
  let act = pilotActs.get(state);
  if (!isCurrentPilotAct(act, run)) {
    act = { runToken: run.retireToken, wave: run.wave, fought: false };
    pilotActs.set(state, act);
  }
  // Marked here, every tick: the pack asks only on the ticks it thinks and would miss a quick press.
  if (!act.fought && pilotGunOrPower(state.input)) act.fought = true;
}

function pilotGunOrPower(input) {
  const a = input?.actions;
  return input?.fire === true || !!(a && (a.chargeThrow || a.chargeDetonate || a.dropBomb || a.gyreSnare
    || a.throwArm || a.throwTap || a.touchThrow || a.deployWell || a.deployRepulsor || a.deployMassSeed
    || a.toggleClearingCone));
}

/** True once the pilot has picked the fight with a gun or a power. */
export function swarmPilotHasEngaged(state) {
  const run = liveFirstActFight(state);
  if (!run) return true;
  const act = pilotActs.get(state);
  return isCurrentPilotAct(act, run) && act.fought;
}

/**
 * A trigger pull, physical verb, boost, brake, or a real stick. autoFire is combat-stick mode:
 * followAutoTargetPath writes moveX/moveZ/turnIntent every tick, so those axes
 * do not count while autoFire is on. An idle pilot who left the stick on auto
 * has not acted. Input-owned manualFlightInput distinguishes real device controls
 * from those assist axes. Explicit physical verbs still count. Threshold matches
 * flight.js hasManualFlightInput.
 */
export function swarmPilotIsActing(state) {
  const input = state && state.input;
  if (!input) return false;
  // The five power edges end the calm and engage the pack together. An
  // active field (including an automatic Plow) or an aim preview is no edge.
  if (pilotGunOrPower(input)) return true;
  if (input.boost || input.brake) return true;
  const actions = input.actions;
  if (actions && (actions.tetherFire || actions.tetherCut || Math.abs(actions.reelDelta || 0) > 0.08)) return true;
  if (input.manualFlightInput === true) return true;
  if (input.autoFire) return false;
  return Math.abs(input.moveX || 0) > 0.08
    || Math.abs(input.moveZ || 0) > 0.08
    || Math.abs(input.turnIntent || 0) > 0.08;
}

/** The Swarm room's own teeth hit a new pilot at full strength, so the room still teaches. */
export function isSwarmRoomTooth(origin) {
  const kind = origin && typeof origin.kind === 'string' ? origin.kind : '';
  return kind === 'arena_slam' || kind === 'crusher_jaws';
}
