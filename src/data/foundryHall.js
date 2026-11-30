// FOUNDRY-HALL-1 — Madame Kiln's Foundry is ONE enclosed machine hall per run.
//
// The room used to be twelve bank plates with gaps, re-anchored on the pilot every wave, over a
// deck that ended in open space. This file is the hall's single pure description: where it
// stands (an anchor fixed once per run), the floor height, the closed wall line with its blast
// doors and freight portals, and the helpers every placer asks before it puts a body in the room.
// It never imports render code and never touches state; the sim owner (survivalArena) builds the
// solids from it, the arrival owner (swarmSafety) seats packs at its doors, the debris owner
// (swarmArena) keeps its mass inside it, and the render set draws the same numbers.
//
// Frame: hall-local x runs east, z runs south (screen down — the chase camera looks north and
// never yaws). The interior is the rectangle |x| <= HALF_X, |z| <= HALF_Z.

import { foundryPlateShape } from './foundryPlate.js';

/** Top of the factory floor (world y). The play plane is y = 0; ships hover this far above it. */
export const FOUNDRY_FLOOR_TOP_Y = -24;
/** Interior half extents (WU). */
export const FOUNDRY_HALL_HALF_X = 520;
export const FOUNDRY_HALL_HALF_Z = 400;
/** Wall collider half thickness. The wall's inner face is the interior edge above. */
export const FOUNDRY_WALL_HALF_DEPTH = 24;
/** Longest wall piece (half width). Short pieces keep every disc-based placer honest. */
export const FOUNDRY_WALL_MAX_HALF_WIDTH = 60;
/** Pieces overlap by this much at every joint so no fast body finds a seam. */
const JOINT_OVERLAP = 2;
/**
 * Visible wall tops (world y). The far walls stand tall; the south wall is the camera-side
 * wall, so it is a cut-away bulwark that never hides a ship hugging it (the chase camera is
 * tilted ~60 degrees and looks north). FLOOR-GRAVITY-1 sizes its wall colliders off these.
 */
export const FOUNDRY_WALL_TOP_Y = Object.freeze({ north: 48, east: 40, west: 40, south: 6 });
/**
 * Where the pilot stands at run start, hall-local: just north of the hall's centre (the furnace
 * hearth), with the whole room around them. The room's loose mass and its optic fuse are laid
 * out from this pocket, exactly as they were authored around the starting pilot.
 */
export const FOUNDRY_HALL_START = Object.freeze({ x: 0, z: -40 });
/** The freight lane runs west to east along the south wall, through portals in the side walls. */
export const FOUNDRY_FREIGHT_LANE_Z = 360;
/** Half width of the lane strip nothing is parked on (containers are 18 WU in radius). */
export const FOUNDRY_FREIGHT_STRIP_HALF = 36;
export const FOUNDRY_DOOR_HALF_WIDTH = 50;
export const FOUNDRY_PORTAL_HALF_WIDTH = 44;
/** Freight tunnels run this far past the wall's outer face before their end caps. */
export const FOUNDRY_TUNNEL_DEPTH = 250;
/** Freight members spawn and retire this far past the inner wall face, inside the tunnels. */
export const FOUNDRY_FREIGHT_HALF_LENGTH = FOUNDRY_HALL_HALF_X + 60;

const D = FOUNDRY_WALL_HALF_DEPTH;
const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;

/**
 * Seven blast doors. A gate group names a side of the room; the door is where that side opens.
 * Sides are world-fixed (front = north = screen up). The south wall is the camera-side bulwark
 * with the freight line running along it, so it carries no doors: the south-west and south-east
 * gates open low on the side walls, and the rear gate's packs take whichever of those two (or
 * any other door) best matches their bearing from the pilot.
 */
export const FOUNDRY_HALL_DOORS = Object.freeze([
  Object.freeze({ id: 'door_front', gate: 'front', side: 'north', along: 0 }),
  Object.freeze({ id: 'door_ne', gate: 'ne', side: 'north', along: 330 }),
  Object.freeze({ id: 'door_nw', gate: 'nw', side: 'north', along: -330 }),
  Object.freeze({ id: 'door_west', gate: 'diagonal_a', side: 'west', along: -140 }),
  Object.freeze({ id: 'door_east', gate: 'diagonal_b', side: 'east', along: -140 }),
  Object.freeze({ id: 'door_sw', gate: 'sw', side: 'west', along: 200 }),
  Object.freeze({ id: 'door_se', gate: 'se', side: 'east', along: 200 }),
]);

export const FOUNDRY_HALL_PORTALS = Object.freeze([
  Object.freeze({ id: 'portal_west', side: 'west', along: FOUNDRY_FREIGHT_LANE_Z }),
  Object.freeze({ id: 'portal_east', side: 'east', along: FOUNDRY_FREIGHT_LANE_Z }),
]);

const SIDES = Object.freeze({
  // line: the wall centreline coordinate; axis: which coordinate runs along the wall;
  // normal: inward (toward the room).
  north: Object.freeze({ axis: 'x', line: -(HZ + D), normal: Object.freeze({ x: 0, z: 1 }), half: HX + 2 * D }),
  south: Object.freeze({ axis: 'x', line: HZ + D, normal: Object.freeze({ x: 0, z: -1 }), half: HX + 2 * D }),
  west: Object.freeze({ axis: 'z', line: -(HX + D), normal: Object.freeze({ x: 1, z: 0 }), half: HZ + 2 * D }),
  east: Object.freeze({ axis: 'z', line: HX + D, normal: Object.freeze({ x: -1, z: 0 }), half: HZ + 2 * D }),
});

export const FOUNDRY_HALL_SIDES = SIDES;

function localPoint(side, along, outward = 0) {
  const s = SIDES[side];
  // outward > 0 moves away from the room, along -normal.
  const across = s.line - s.normal[s.axis === 'x' ? 'z' : 'x'] * outward;
  return s.axis === 'x' ? { x: along, z: across } : { x: across, z: along };
}

function openingsOn(side) {
  const out = [];
  for (const door of FOUNDRY_HALL_DOORS) if (door.side === side) out.push({ c: door.along, h: FOUNDRY_DOOR_HALF_WIDTH });
  for (const portal of FOUNDRY_HALL_PORTALS) if (portal.side === side) out.push({ c: portal.along, h: FOUNDRY_PORTAL_HALF_WIDTH });
  return out.sort((a, b) => a.c - b.c);
}

function plateToy(id, piece, side, local, normal, halfWidth, at) {
  const shape = foundryPlateShape({ halfWidth, halfDepth: D, referenceRadius: 26 });
  return {
    id,
    kind: 'plate',
    verb: 'bank',
    material: 'plate',
    hazardType: 'debris',
    solid: true,
    hall: true,
    hallPiece: piece,
    side,
    pos: { x: at.x + local.x, z: at.z + local.z },
    local: { x: local.x, z: local.z },
    normal: { x: normal.x, z: normal.z },
    halfWidth,
    halfDepth: D,
    referenceRadius: 26,
    radius: shape.radius,
  };
}

/** The closed wall line, hall-local pieces in a fixed order (no RNG). */
function planWallPieces(at) {
  const pieces = [];
  for (const side of ['north', 'east', 'south', 'west']) {
    const s = SIDES[side];
    let cursor = -s.half;
    const intervals = [];
    for (const opening of openingsOn(side)) {
      if (opening.c - opening.h > cursor) intervals.push([cursor, opening.c - opening.h]);
      cursor = opening.c + opening.h;
    }
    if (cursor < s.half) intervals.push([cursor, s.half]);
    let n = 0;
    for (const [a, b] of intervals) {
      const len = b - a;
      const count = Math.max(1, Math.ceil(len / (2 * FOUNDRY_WALL_MAX_HALF_WIDTH)));
      const step = len / count;
      for (let i = 0; i < count; i++) {
        const along = a + step * (i + 0.5);
        // Interior joints overlap; the faces at a door or portal jamb stay exact.
        const lo = i === 0 ? 0 : JOINT_OVERLAP;
        const hi = i === count - 1 ? 0 : JOINT_OVERLAP;
        const centre = along + (hi - lo) / 2;
        const halfWidth = step / 2 + (lo + hi) / 2;
        pieces.push(plateToy(`foundry_wall_${side}_${++n}`, 'wall', side, localPoint(side, centre), s.normal, halfWidth, at));
      }
    }
  }
  return pieces;
}

/**
 * Each blast door is a notch through the wall closed at its back by the door itself: the seal
 * stands just outside the wall's outer face and overlaps the jambs, so the notch is a real
 * pocket and nothing leaves the room through it.
 */
function planDoorSeals(at) {
  return FOUNDRY_HALL_DOORS.map((door) => plateToy(`foundry_seal_${door.id}`, 'seal', door.side,
    localPoint(door.side, door.along, 2 * D), SIDES[door.side].normal, FOUNDRY_DOOR_HALF_WIDTH + 24, at));
}

/** Freight tunnels: two side walls and an end cap, so the lane leaves the room into a dead end. */
function planTunnelPieces(at) {
  const pieces = [];
  for (const portal of FOUNDRY_HALL_PORTALS) {
    const s = SIDES[portal.side];
    const out = Math.sign(s.line); // +1 east, -1 west
    const startX = s.line + out * D; // outer face of the wall
    const midX = startX + out * FOUNDRY_TUNNEL_DEPTH / 2;
    for (const k of [-1, 1]) {
      const local = { x: midX, z: portal.along + k * (FOUNDRY_PORTAL_HALF_WIDTH + D) };
      pieces.push(plateToy(`foundry_tunnel_${portal.side}_${k < 0 ? 'n' : 's'}`, 'tunnel', portal.side,
        local, { x: 0, z: -k }, FOUNDRY_TUNNEL_DEPTH / 2 + JOINT_OVERLAP, at));
    }
    const cap = { x: startX + out * (FOUNDRY_TUNNEL_DEPTH + D), z: portal.along };
    pieces.push(plateToy(`foundry_tunnel_${portal.side}_cap`, 'cap', portal.side, cap,
      { x: -out, z: 0 }, FOUNDRY_PORTAL_HALF_WIDTH + 2 * D, at));
  }
  return pieces;
}

function planDoors(at) {
  return FOUNDRY_HALL_DOORS.map((door) => {
    const s = SIDES[door.side];
    const centre = localPoint(door.side, door.along, -D); // the inner face, mid door
    const along = s.axis === 'x' ? { x: 1, z: 0 } : { x: 0, z: 1 };
    return Object.freeze({
      id: door.id,
      gate: door.gate,
      side: door.side,
      halfWidth: FOUNDRY_DOOR_HALF_WIDTH,
      normal: s.normal,
      along,
      local: Object.freeze(centre),
      pos: Object.freeze({ x: at.x + centre.x, z: at.z + centre.z }),
    });
  });
}

/**
 * PURE. The whole hall for one run, anchored at `at` (the hall centre in world space).
 * `solids` is every wall, door seal and tunnel piece as room-plate toys; `doors` are the
 * arrival mouths on the inner wall face.
 */
export function planFoundryHall({ at } = {}) {
  const anchor = {
    x: at && Number.isFinite(at.x) ? at.x : 0,
    z: at && Number.isFinite(at.z) ? at.z : 0,
  };
  const walls = planWallPieces(anchor);
  const seals = planDoorSeals(anchor);
  const tunnels = planTunnelPieces(anchor);
  return {
    at: anchor,
    halfX: HX,
    halfZ: HZ,
    floorTopY: FOUNDRY_FLOOR_TOP_Y,
    start: { x: anchor.x + FOUNDRY_HALL_START.x, z: anchor.z + FOUNDRY_HALL_START.z },
    freightLane: { at: { x: anchor.x, z: anchor.z + FOUNDRY_FREIGHT_LANE_Z }, halfLength: FOUNDRY_FREIGHT_HALF_LENGTH },
    solids: [...walls, ...seals, ...tunnels],
    doors: planDoors(anchor),
  };
}

/** The hall centre for a pilot standing at the run's start position. */
export function foundryHallAnchorForStart(pos) {
  const x = pos && Number.isFinite(pos.x) ? pos.x : 0;
  const z = pos && Number.isFinite(pos.z) ? pos.z : 0;
  return { x: x - FOUNDRY_HALL_START.x, z: z - FOUNDRY_HALL_START.z };
}

/** True when a disc of `radius` at world (x, z) touches the freight lane's strip. */
export function foundryHallOnFreightStrip(hall, z, radius = 0) {
  return !!hall && Math.abs(z - hall.at.z - FOUNDRY_FREIGHT_LANE_Z)
    < FOUNDRY_FREIGHT_STRIP_HALF + Math.max(0, Number(radius) || 0) + 12;
}

/** True when a disc of `radius` at world (x, z) lies wholly inside the hall interior. */
export function foundryHallContains(hall, x, z, radius = 0, margin = 0) {
  if (!hall || !hall.at || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const r = Math.max(0, Number(radius) || 0) + Math.max(0, Number(margin) || 0);
  return Math.abs(x - hall.at.x) <= HX - r && Math.abs(z - hall.at.z) <= HZ - r;
}

/**
 * True when world (x, z) is anywhere a body can physically be inside the closed hall: the
 * interior, a blast door's pocket (the notch through the wall, closed by its seal) or a freight
 * tunnel (closed by its end cap). Everything outside this region is behind solid steel.
 */
export function foundryHallEnclosed(hall, x, z, radius = 0) {
  if (foundryHallContains(hall, x, z, radius)) return true;
  if (!hall || !hall.at) return false;
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const r = Math.max(0, Number(radius) || 0);
  const pocket = (side, along, halfWidth, depth) => {
    const s = SIDES[side];
    const a = s.axis === 'x' ? lx : lz;
    const across = s.axis === 'x' ? lz : lx;
    const inner = Math.abs(s.line) - D; // inner face distance from the centre
    const out = Math.sign(s.line) * across - inner; // how far past the inner face
    return Math.abs(a - along) <= halfWidth - r && out >= -r && out <= depth - r;
  };
  for (const door of FOUNDRY_HALL_DOORS) if (pocket(door.side, door.along, FOUNDRY_DOOR_HALF_WIDTH, 2 * D)) return true;
  for (const portal of FOUNDRY_HALL_PORTALS) {
    if (pocket(portal.side, portal.along, FOUNDRY_PORTAL_HALF_WIDTH, 2 * D + FOUNDRY_TUNNEL_DEPTH)) return true;
  }
  return false;
}

/**
 * Where loose mass may be parked: inside the interior with a margin off the walls, off the
 * freight lane's strip, and out of every blast door's mouth (arrivals come in there).
 */
export function foundryHallFieldSpot(hall, x, z, radius = 0) {
  if (!foundryHallContains(hall, x, z, radius, 24)) return false;
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const r = Math.max(0, Number(radius) || 0);
  if (foundryHallOnFreightStrip(hall, z, r)) return false;
  for (const door of hall.doors) {
    const dx = x - door.pos.x;
    const dz = z - door.pos.z;
    const across = Math.abs(dx * door.along.x + dz * door.along.z);
    const depth = dx * door.normal.x + dz * door.normal.z;
    if (across < door.halfWidth + r + 30 && depth < 90 + r) return false;
  }
  return true;
}

/** Clamp a world point so a disc of `radius` sits inside the interior (with `margin`). */
export function clampIntoFoundryHall(hall, pos, radius = 0, margin = 0) {
  const r = Math.max(0, Number(radius) || 0) + Math.max(0, Number(margin) || 0);
  const lx = Math.max(-(HX - r), Math.min(HX - r, pos.x - hall.at.x));
  const lz = Math.max(-(HZ - r), Math.min(HZ - r, pos.z - hall.at.z));
  return { x: hall.at.x + lx, z: hall.at.z + lz };
}

/**
 * Door candidates for an arrival, best first: the named gate's own door, then the doors whose
 * bearing from the pilot best matches the bearing the caller proposed. Pure ordering — the seat
 * search owns admission (and skips a door the pilot is standing too close to).
 */
export function rankFoundryDoors(hall, from, toward, gate = null) {
  if (!hall || !Array.isArray(hall.doors)) return [];
  const fx = from && Number.isFinite(from.x) ? from.x : hall.at.x;
  const fz = from && Number.isFinite(from.z) ? from.z : hall.at.z;
  let want = Math.atan2((toward?.z ?? fz) - fz, (toward?.x ?? fx) - fx);
  if (!Number.isFinite(want)) want = 0;
  const ranked = hall.doors.map((door, index) => {
    const a = Math.atan2(door.pos.z - fz, door.pos.x - fx);
    const d = Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want)));
    return { door, index, d };
  });
  ranked.sort((p, q) => ((q.door.gate === gate) - (p.door.gate === gate)) || (p.d - q.d) || (p.index - q.index));
  return ranked.map((row) => row.door);
}
