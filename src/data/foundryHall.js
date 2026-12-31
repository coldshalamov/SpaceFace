// FOUNDRY-HALL-1 — Madame Kiln's Foundry is ONE enclosed machine level per run.
//
// The room used to be twelve bank plates with gaps, re-anchored on the pilot every wave, over a
// deck that ended in open space. Owner (2026-11-30): bounded, with walls and objects that make an
// obstacle course — and a LEVEL, about five times the width of the first closed hall, that takes
// many screens to cross. This file is its single pure description: where it stands (an anchor
// fixed once per run), the floor height, the closed outer wall and the partitions that split it
// into a main floor and two wings, the blast doors packs arrive through, the freight line and its
// tunnels, and the fixed machinery that fills the floor. It never imports render code and never
// touches state; the sim owner (survivalArena) builds the solids from it, the arrival owner
// (swarmSafety) seats packs at its doors, the debris owner keeps loose mass inside it, and the
// render set draws the same numbers.
//
// Frame: hall-local x and z. The chase camera sits on the -z ("north") side, tilted ~60 degrees
// and never yaws, so +z ("south") is screen UP (the far side) and +x is screen LEFT. The north wall
// is the near, camera-side wall; the south wall is the far wall. The freight line crosses the main floor a short flight up-screen of the start. The interior is the rectangle |x| <= HALF_X, |z| <= HALF_Z.

import { deepFreeze } from './encounters/catalog.js';
import { foundryPlateProxy, foundryPlateShape } from './foundryPlate.js';
import { FOUNDRY_PRESS_TIMING } from './foundryMachineCycle.js';
import { ROUTE_GAP_MARGIN, ROUTE_STAGE, foundryBoxBlocks, foundryRoomAt, foundryRoomClear, foundryRoomRoute,
  foundryRoomsJoined, planFoundryRooms } from './foundryRooms.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGE_PLACES, FOUNDRY_WALLS } from './foundryStages.js';
import { FOUNDRY_ARENA_ID, FOUNDRY_FLOOR_TOP_Y } from './swarmArenaLayout.js';
import { SWARM_FLOOR_PLANS } from './swarmFloor.js';

export { FOUNDRY_FLOOR_TOP_Y, foundryBoxBlocks };
/** Interior half extents (WU): five times the first closed hall (1040 x 800). */
export const FOUNDRY_HALL_HALF_X = 2600;
export const FOUNDRY_HALL_HALF_Z = 2000;
/** Wall collider half thickness. The wall's inner face is the interior edge above. */
export const FOUNDRY_WALL_HALF_DEPTH = 24;
/** Longest wall piece (half width). Short enough that disc-based steering reads it as a wall. */
export const FOUNDRY_WALL_MAX_HALF_WIDTH = 160;
/** Pieces overlap by this much at every joint so no fast body finds a seam. */
const JOINT_OVERLAP = 2;
/**
 * Visible wall tops (world y). The far (south) wall the camera looks at stands tall; the near
 * (north) wall is a low bulwark, because the chase camera sits on the north side tilted ~60
 * degrees and never yaws: a tall wall there would bury a ship flying just inside it. Side walls
 * and partitions run along the view and stand tall. FLOOR-GRAVITY-1 sizes its wall colliders
 * off these (and may raise invisible collider tops; these are the visible ones).
 */
export const FOUNDRY_WALL_TOP_Y = Object.freeze({ north: 14, east: 44, west: 44, south: 52, partition: 44 });
/** Where the pilot stands at run start, hall-local: on the main floor, south of the furnace hearth. */
export const FOUNDRY_HALL_START = Object.freeze({ x: 0, z: 260 });
/** The freight line runs west to east a short flight up-screen of the pilot's start (z 800), through tunnels in both side walls. */
export const FOUNDRY_FREIGHT_LANE_Z = 800;
/** Half width of the lane strip nothing is parked on (containers are 18 WU in radius). */
export const FOUNDRY_FREIGHT_STRIP_HALF = 36;
export const FOUNDRY_PORTAL_HALF_WIDTH = 44;
/** Freight tunnels run this far past the wall's outer face before their end caps. */
export const FOUNDRY_TUNNEL_DEPTH = 250;
/** Freight members spawn and retire this far past the inner wall face, inside the tunnels. */
export const FOUNDRY_FREIGHT_HALF_LENGTH = FOUNDRY_HALL_HALF_X + 60;
/** The two partitions that split the level into the main floor and its wings (hall-local x). */
export const FOUNDRY_PARTITION_X = 1150;
export const FOUNDRY_DOOR_HALF_WIDTH = 56;

const D = FOUNDRY_WALL_HALF_DEPTH;
const HX = FOUNDRY_HALL_HALF_X;
const HZ = FOUNDRY_HALL_HALF_Z;
const PX = FOUNDRY_PARTITION_X;

/**
 * Wide openings through each partition (hall-local z centre, half width). The wings join the
 * main floor at the north, the middle and the south; the freight line has its own gap.
 */
export const FOUNDRY_PARTITION_GAPS = Object.freeze([
  Object.freeze({ c: -1300, h: 190 }),
  Object.freeze({ c: 0, h: 230 }),
  Object.freeze({ c: 1420, h: 190 }),
  Object.freeze({ c: FOUNDRY_FREIGHT_LANE_Z, h: 90 }),
]);

/**
 * Blast doors: where packs come in. Each is a door in a wall face with its mouth on the room
 * side. Perimeter doors open from outside the level; partition doors open from the machine bays
 * inside the partitions, on whichever face points at the fight. No door opens onto the freight
 * line or in the camera-side south wall.
 */
export const FOUNDRY_HALL_DOORS = Object.freeze([
  // North wall: two into each wing, two onto the main floor.
  Object.freeze({ id: 'door_n_w2', side: 'north', along: -2050 }),
  Object.freeze({ id: 'door_n_w1', side: 'north', along: -1500 }),
  Object.freeze({ id: 'door_n_m1', side: 'north', along: -560 }),
  Object.freeze({ id: 'door_n_m2', side: 'north', along: 560 }),
  Object.freeze({ id: 'door_n_e1', side: 'north', along: 1500 }),
  Object.freeze({ id: 'door_n_e2', side: 'north', along: 2050 }),
  // Side walls: north and south bay of each wing.
  Object.freeze({ id: 'door_w_n', side: 'west', along: -760 }),
  Object.freeze({ id: 'door_w_s', side: 'west', along: 560 }),
  Object.freeze({ id: 'door_e_n', side: 'east', along: -760 }),
  Object.freeze({ id: 'door_e_s', side: 'east', along: 560 }),
  // Partition machine bays, both faces.
  Object.freeze({ id: 'door_pw_n_main', side: 'partition_w', face: 1, along: -660 }),
  Object.freeze({ id: 'door_pw_n_wing', side: 'partition_w', face: -1, along: -660 }),
  Object.freeze({ id: 'door_pw_s_main', side: 'partition_w', face: 1, along: 600 }),
  Object.freeze({ id: 'door_pw_s_wing', side: 'partition_w', face: -1, along: 600 }),
  Object.freeze({ id: 'door_pe_n_main', side: 'partition_e', face: -1, along: -660 }),
  Object.freeze({ id: 'door_pe_n_wing', side: 'partition_e', face: 1, along: -660 }),
  Object.freeze({ id: 'door_pe_s_main', side: 'partition_e', face: -1, along: 600 }),
  Object.freeze({ id: 'door_pe_s_wing', side: 'partition_e', face: 1, along: 600 }),
]);

export const FOUNDRY_HALL_PORTALS = Object.freeze([
  Object.freeze({ id: 'portal_west', side: 'west', along: FOUNDRY_FREIGHT_LANE_Z }),
  Object.freeze({ id: 'portal_east', side: 'east', along: FOUNDRY_FREIGHT_LANE_Z }),
]);

// Every wall line: axis = which coordinate runs along it; line = the other coordinate of its
// centreline; normal = the face that looks into the room (partitions have both faces).
const SIDES = Object.freeze({
  north: Object.freeze({ axis: 'x', line: -(HZ + D), normal: Object.freeze({ x: 0, z: 1 }), from: -(HX + 2 * D), to: HX + 2 * D, top: 'north' }),
  south: Object.freeze({ axis: 'x', line: HZ + D, normal: Object.freeze({ x: 0, z: -1 }), from: -(HX + 2 * D), to: HX + 2 * D, top: 'south' }),
  west: Object.freeze({ axis: 'z', line: -(HX + D), normal: Object.freeze({ x: 1, z: 0 }), from: -(HZ + 2 * D), to: HZ + 2 * D, top: 'west' }),
  east: Object.freeze({ axis: 'z', line: HX + D, normal: Object.freeze({ x: -1, z: 0 }), from: -(HZ + 2 * D), to: HZ + 2 * D, top: 'east' }),
  partition_w: Object.freeze({ axis: 'z', line: -PX, normal: Object.freeze({ x: 1, z: 0 }), from: -(HZ + D), to: HZ + D, top: 'partition' }),
  partition_e: Object.freeze({ axis: 'z', line: PX, normal: Object.freeze({ x: -1, z: 0 }), from: -(HZ + D), to: HZ + D, top: 'partition' }),
});

export const FOUNDRY_HALL_SIDES = SIDES;

function localPoint(side, along, across = 0) {
  // across > 0 moves toward the side's normal (into the room for an outer wall).
  const s = SIDES[side];
  const k = s.line + (s.axis === 'x' ? s.normal.z : s.normal.x) * across;
  return s.axis === 'x' ? { x: along, z: k } : { x: k, z: along };
}

function openingsOn(side) {
  const out = [];
  for (const portal of FOUNDRY_HALL_PORTALS) if (portal.side === side) out.push({ c: portal.along, h: FOUNDRY_PORTAL_HALF_WIDTH });
  if (side === 'partition_w' || side === 'partition_e') for (const gap of FOUNDRY_PARTITION_GAPS) out.push({ c: gap.c, h: gap.h });
  return out.sort((a, b) => a.c - b.c);
}

function plateToy(id, piece, side, local, normal, halfWidth) {
  const shape = foundryPlateShape({ normal, halfWidth, halfDepth: D, referenceRadius: 26 });
  const alongX = Math.abs(normal.z) > 0.5;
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
    local,
    normal,
    ...shape,
    halfX: alongX ? shape.halfWidth : shape.halfDepth,
    halfZ: alongX ? shape.halfDepth : shape.halfWidth,
    collisionProxyManifest: foundryPlateProxy(shape),
  };
}

/** The outer wall line and both partitions, hall-local pieces in a fixed order (no RNG). */
function planWallPieces() {
  const pieces = [];
  for (const side of ['north', 'east', 'south', 'west', 'partition_w', 'partition_e']) {
    const s = SIDES[side];
    let cursor = s.from;
    const intervals = [];
    for (const opening of openingsOn(side)) {
      if (opening.c - opening.h > cursor) intervals.push([cursor, opening.c - opening.h]);
      cursor = opening.c + opening.h;
    }
    if (cursor < s.to) intervals.push([cursor, s.to]);
    let n = 0;
    for (const [a, b] of intervals) {
      const len = b - a;
      const count = Math.max(1, Math.ceil(len / (2 * FOUNDRY_WALL_MAX_HALF_WIDTH)));
      const step = len / count;
      for (let i = 0; i < count; i++) {
        const along = a + step * (i + 0.5);
        // Interior joints overlap; the faces at a gap or portal jamb stay exact.
        const lo = i === 0 ? 0 : JOINT_OVERLAP;
        const hi = i === count - 1 ? 0 : JOINT_OVERLAP;
        const centre = along + (hi - lo) / 2;
        const halfWidth = step / 2 + (lo + hi) / 2;
        pieces.push(plateToy(`foundry_wall_${side}_${++n}`, 'wall', side, localPoint(side, centre), s.normal, halfWidth));
      }
    }
  }
  return pieces;
}

// ---- the staged level's inner walls --------------------------------------------------------------
//
// A run with the staged level (src/data/foundryStages.js) plays in the same hall with walls inside it:
// a plate in each partition gap, the fuel store's yard on the Court side of the west freight gap, the
// Weighbridge behind it, and a shutter in the west tunnel. They are never in foundryHallDefinition():
// setFoundryHallWalls adds them to one run's own hall. With every wall open that hall is the plain one.

/** The Weighbridge's inner door. Not one of FOUNDRY_WALLS: it goes up and down, and is up unless told. */
export const FOUNDRY_WEIGHBRIDGE_SHUTTER = 'weighbridge_shutter';
/**
 * Visible tops. The box walls that run across the screen are low, so the camera sees the pilot behind them.
 * Those that run up the screen stand as tall as a partition.
 */
const INNER_LOW_TOP = FOUNDRY_WALL_TOP_Y.north;
const INNER_TALL_TOP = FOUNDRY_WALL_TOP_Y.partition;
/** The one ingot stack inside the yard, and the open floor below the yard where it stands instead. */
const YARD_STACK = Object.freeze({ x: -720, z: 600, toX: -785, toZ: 290 });

/**
 * One straight inner wall as plates, joined and overlapped like the hall's own. `wallId` is the wall that
 * takes it away, null for a box wall that stands as long as the level does.
 */
function innerWall(id, { wallId = null, side, normal, x, z, half, top }) {
  const alongX = normal.z !== 0;
  const count = Math.ceil(half / FOUNDRY_WALL_MAX_HALF_WIDTH);
  const step = 2 * half / count;
  return Array.from({ length: count }, (_, i) => {
    const off = step * (i + 0.5) - half;
    const local = alongX ? { x: x + off, z } : { x, z: z + off };
    return { ...plateToy(`foundry_inner_${id}_${i + 1}`, 'wall', side, local, normal, step / 2 + JOINT_OVERLAP), wallId, top };
  });
}

let innerWallPlan;
/** Every inner wall piece, hall-local, in the order they stand in a hall. */
export function foundryInnerWalls() {
  if (innerWallPlan) return innerWallPlan;
  const east = { x: 1, z: 0 };
  const west = { x: -1, z: 0 };
  const pieces = [];
  for (const wall of FOUNDRY_WALLS) {
    const side = wall.x === -PX ? 'partition_w' : wall.x === PX ? 'partition_e' : wall.x === -HX ? 'west' : 'yard';
    pieces.push(...innerWall(wall.id, { wallId: wall.id, side, normal: SIDES[side]?.normal ?? east,
      x: side === 'west' ? SIDES.west.line : wall.x, z: wall.z, half: wall.half, top: INNER_TALL_TOP }));
  }
  // Each box: a low wall above and below, from the partition to just past the wall with the way in.
  const { yard } = FOUNDRY_STAGE_PLACES;
  const { weighbridge } = FOUNDRY_SAFE_ROOMS;
  const weighbridgeX = weighbridge.shutter - D;
  // The overlap goes into the partition. The outer end stays flush.
  for (const [side, box, from, to] of [
    ['yard', yard, yard.x0, yard.x1 + 2 * D - JOINT_OVERLAP],
    ['weighbridge', weighbridge, weighbridge.x0 - 2 * D + JOINT_OVERLAP, weighbridge.x1],
  ]) {
    const run = { side, x: (from + to) / 2, half: (to - from) / 2, top: INNER_LOW_TOP };
    pieces.push(...innerWall(`${side}_low`, { ...run, normal: { x: 0, z: -1 }, z: box.z0 - D }));
    pieces.push(...innerWall(`${side}_high`, { ...run, normal: { x: 0, z: 1 }, z: box.z1 + D }));
  }
  // The Weighbridge's inner side: a door as wide as the freight gap across from it, wall at both ends.
  const door = FOUNDRY_PARTITION_GAPS.find((gap) => gap.c === FOUNDRY_FREIGHT_LANE_Z);
  const inner = { side: 'weighbridge', normal: west, x: weighbridgeX, top: INNER_TALL_TOP };
  for (const [id, from, to] of [['jamb_low', weighbridge.z0, door.c - door.h], ['jamb_high', door.c + door.h, weighbridge.z1]]) {
    // The overlap goes into the corner. The door's edge stays exact.
    const [a, b] = id === 'jamb_low' ? [from, to - JOINT_OVERLAP] : [from + JOINT_OVERLAP, to];
    pieces.push(...innerWall(`weighbridge_${id}`, { ...inner, z: (a + b) / 2, half: (b - a) / 2 }));
  }
  pieces.push(...innerWall(FOUNDRY_WEIGHBRIDGE_SHUTTER, { ...inner, wallId: FOUNDRY_WEIGHBRIDGE_SHUTTER, z: door.c, half: door.h }));
  innerWallPlan = deepFreeze(pieces);
  return innerWallPlan;
}

/** Freight tunnels: two side walls and an end cap, so the lane leaves the level into a dead end. */
function planTunnelPieces() {
  const pieces = [];
  for (const portal of FOUNDRY_HALL_PORTALS) {
    const s = SIDES[portal.side];
    const out = Math.sign(s.line); // +1 east, -1 west
    const startX = s.line + out * D; // outer face of the wall
    const midX = startX + out * FOUNDRY_TUNNEL_DEPTH / 2;
    for (const k of [-1, 1]) {
      const local = { x: midX, z: portal.along + k * (FOUNDRY_PORTAL_HALF_WIDTH + D) };
      pieces.push(plateToy(`foundry_tunnel_${portal.side}_${k < 0 ? 'n' : 's'}`, 'tunnel', portal.side,
        local, { x: 0, z: -k }, FOUNDRY_TUNNEL_DEPTH / 2 + JOINT_OVERLAP));
    }
    const cap = { x: startX + out * (FOUNDRY_TUNNEL_DEPTH + D), z: portal.along };
    pieces.push(plateToy(`foundry_tunnel_${portal.side}_cap`, 'cap', portal.side, cap,
      { x: -out, z: 0 }, FOUNDRY_PORTAL_HALF_WIDTH + 2 * D));
  }
  return pieces;
}

function planDoors() {
  return FOUNDRY_HALL_DOORS.map((door) => {
    const s = SIDES[door.side];
    const face = door.face === -1 ? -1 : 1;
    const normal = { x: s.normal.x * face, z: s.normal.z * face };
    const centre = localPoint(door.side, door.along, face * D); // on the room-side face, mid door
    const along = s.axis === 'x' ? { x: 1, z: 0 } : { x: 0, z: 1 };
    return {
      id: door.id,
      side: door.side,
      halfWidth: FOUNDRY_DOOR_HALF_WIDTH,
      normal,
      along,
      local: centre,
    };
  });
}

// ---- the gatehouse: round one's door, on camera -------------------------------------------------
//
// Owner (2026-11-30): round one's opening ("Ten Wasps") happens ON camera. A roofed lift house stands on
// the main floor just screen-right (-x) of the start pocket, clear of the left-hand HUD, with one
// big blast door facing the pilot; round
// one's pack is lifted into its bay, the door's lamps spin up, it grinds open and the pack pours
// out, holding just inside the room until the pilot acts. Later rounds use the perimeter doors.
// Hall-local. `dir` is the side the gatehouse stands on (-1: -x, screen right); its door faces
// back toward the start pocket.
export const FOUNDRY_GATEHOUSE = Object.freeze({
  dir: -1,
  x: FOUNDRY_HALL_START.x - 360,
  z: FOUNDRY_HALL_START.z,
  // Deep enough that a capital (radius 60) fits the bay and comes out through the 144-WU door.
  hx: 80,
  hz: 90,
  top: 52,
  wall: 10,
  doorHalfWidth: 72,
});
/** The gatehouse door's room-side face (hall-local x). */
export const FOUNDRY_GATE_FACE_X = FOUNDRY_GATEHOUSE.x - FOUNDRY_GATEHOUSE.dir * FOUNDRY_GATEHOUSE.hx;
/** The gatehouse's back wall line (hall-local x of its outer face). */
export const FOUNDRY_GATE_BACK_X = FOUNDRY_GATEHOUSE.x + FOUNDRY_GATEHOUSE.dir * FOUNDRY_GATEHOUSE.hx;
export const FOUNDRY_GATE_DOOR_ID = 'door_gate';
/** A blast door's warning lamps spin up this long, then its leaves grind open over the next. */
export const FOUNDRY_GATE_LAMP_S = 1.0;
export const FOUNDRY_GATE_GRIND_S = 0.9;
export const FOUNDRY_GATE_PILOT_REACH = 170;

// A boost can reach the lift before its usual warning finishes. Open at
// least this far, with room for a ship's nose before it crosses the plane.
// Depth is positive outside. The back and sides remain solid walls.
export function foundryPilotGateStroke(depth, across, radius = 0) {
  if (depth >= FOUNDRY_GATE_PILOT_REACH || depth < -2 * FOUNDRY_GATEHOUSE.hx - radius
    || Math.abs(across) > FOUNDRY_GATEHOUSE.hz + radius) return 0;
  const travel = Math.max(1, FOUNDRY_GATE_PILOT_REACH - radius - 24);
  return Math.min(1, (FOUNDRY_GATE_PILOT_REACH - depth) / travel);
}

function blockProxy(id, hx, hz, radius) {
  return {
    schemaVersion: 1, id, referenceRadius: 'radius',
    flags: { collides: true, renderable: false, targetable: false, radarVisible: false },
    primitives: [{ kind: 'obb', id: 'body', x: 0, z: 0, angleDeg: 0, hx: hx / radius, hz: hz / radius }],
  };
}

function gatehouseBlock(id, local, hx, hz) {
  const radius = Math.hypot(hx, hz);
  return {
    id,
    kind: 'block',
    material: 'station',
    hazardType: 'debris',
    solid: true,
    hall: true,
    hallPiece: 'gatehouse',
    local,
    halfX: hx,
    halfZ: hz,
    top: FOUNDRY_GATEHOUSE.top,
    radius,
    collisionProxyManifest: blockProxy(`foundry:gatehouse:${Math.round(hx)}x${Math.round(hz)}`, hx, hz, radius),
  };
}

/** The gatehouse's walls (a bay open only through its door) and its door. */
function planGatehouse() {
  const g = FOUNDRY_GATEHOUSE;
  const w = g.wall / 2;
  const jamb = (g.hz - g.doorHalfWidth) / 2;
  const solids = [
    gatehouseBlock('foundry_gatehouse_n', { x: g.x, z: g.z - g.hz + w }, g.hx, w),
    gatehouseBlock('foundry_gatehouse_s', { x: g.x, z: g.z + g.hz - w }, g.hx, w),
    gatehouseBlock('foundry_gatehouse_back', { x: FOUNDRY_GATE_BACK_X - g.dir * w, z: g.z }, w, g.hz - g.wall),
    gatehouseBlock('foundry_gatehouse_jamb_n', { x: FOUNDRY_GATE_FACE_X + g.dir * w, z: g.z - g.doorHalfWidth - jamb }, w, jamb),
    gatehouseBlock('foundry_gatehouse_jamb_s', { x: FOUNDRY_GATE_FACE_X + g.dir * w, z: g.z + g.doorHalfWidth + jamb }, w, jamb),
  ];
  const local = { x: FOUNDRY_GATE_FACE_X, z: g.z };
  const door = {
    id: FOUNDRY_GATE_DOOR_ID,
    side: 'gatehouse',
    opening: true,
    halfWidth: g.doorHalfWidth,
    normal: { x: -g.dir, z: 0 },
    along: { x: 0, z: 1 },
    local,
  };
  return { solids, door };
}

/** True when hall-local (x, z) with `pad` is on the gatehouse footprint. */
function onGatehouse(x, z, pad = 0) {
  const g = FOUNDRY_GATEHOUSE;
  return Math.abs(x - g.x) <= g.hx + pad && Math.abs(z - g.z) <= g.hz + pad;
}

// ---- the machinery that fills the floor ------------------------------------------------------
//
// The floor is composed into working bays (a press shop, a furnace bay, rack aisles, conveyor
// runs, a gantry line) with lanes through them and open killing floors between, the way a level
// designer lays out a factory rather than a scatter. Each bay is a stamp of fixed machines (OBB
// colliders, compact enough that disc-based steering reads each one honestly) placed by an
// authored list; a piece that would land in a door mouth, on the freight strip, in a partition
// gap, in the start pocket, on the optic fuse berth or on a shop pad is left out, so the bays
// give way to the routes. At the fight camera (about 650 x 400 WU) a bay shows three to six
// machines at once.

// Nothing a pilot can fly beside is drawn higher. The lens is at 154 at rest.
export const ROOM_TALLEST_Y = 64;
/** Fixed obstacle kinds: half extents (WU) and visible top (world y). One table for sim and render. */
export const FOUNDRY_OBSTACLE_KINDS = Object.freeze({
  // The full machine footprint. Only its two ends are solid.
  press: Object.freeze({ hx: 62, hz: 38, top: 12 }),
  // A structural column, cut off for the camera like the roof.
  pillar: Object.freeze({ hx: 22, hz: 22, top: 34 }),
  // A smelter: a heavy hot block with a glowing mouth.
  smelter: Object.freeze({ hx: 46, hz: 46, top: 14 }),
  // A long, low machine bed (conveyor housing / lathe bed).
  bed: Object.freeze({ hx: 90, hz: 20, top: 4 }),
  // A stack of cast ingots on a pallet.
  ingots: Object.freeze({ hx: 30, hz: 24, top: 8 }),
  // A row of container racks (the authored rack kit, 91 WU per rack): shelving loaded with cargo,
  // a wall you fly along. One collider per row; the set stands a rack every 91 WU along it.
  rack2: Object.freeze({ hx: 91, hz: 25, top: 26 }),
  rack3: Object.freeze({ hx: 137, hz: 25, top: 26 }),
  // A maintenance gantry (the authored gantry frame): a narrow portal you weave between.
  gantry: Object.freeze({ hx: 11, hz: 47, top: 16 }),
  // A conveyor run (authored truss sections) carrying crates: a low wall with a lane at its ends.
  conveyor: Object.freeze({ hx: 125, hz: 16, top: 4 }),
});

/** Racks stood along a rack row's long axis (one authored rack every this many WU). */
export const FOUNDRY_RACK_PITCH = 91;

const PRESS_THROAT_HALF_WU = 46;
export const FOUNDRY_START_PRESS_ID = 'foundry_start_press';
export const FOUNDRY_CRUSHER_PRESS = Object.freeze({ id: 'foundry_crusher_press', x: 348, z: 0, yaw: 1 });
const START_COURT_OBSTACLES = [
  // Above the start, throat up-screen: the first screen's killing machine (CX-181 §1). The
  // withdrawn draft parked it beside the pilot at a quarter turn; this is where it is built.
  [FOUNDRY_START_PRESS_ID, 'press', 0, 430, 0],
  ['foundry_start_ingots_1', 'ingots', 250, 200],
  ['foundry_start_ingots_2', 'ingots', 300, 290],
  // Nothing stands under the crane's rail (FOUNDRY_CRANE: x 150, z 280 to 500, a load 40 to each side):
  // a roped billet comes down wherever the pilot takes it.
  ['foundry_start_ingots_3', 'ingots', 290, 450],
  ['foundry_start_ingots_4', 'ingots', 240, 360],
  ['foundry_start_ingots_5', 'ingots', -110, 150],
];
// R13-2: round one says "Rope it and throw it", so the ammo stands between the pilot and the
// gatehouse door, big enough to read at first control. Five rocks flank the start-to-door lane
// (door z 188-332) without sitting in it, so the pack pouring out does not plough them and the
// calm Wasps are not bumped awake; one stays on the far side. Radii stay under 14 WU: still
// 'pebble' to rockSizeClassForRadius, same mass band. Two spots are nudged off the authored ones
// so the live admission keeps them: (-200, 175) to (-215, 165), clear of the opening bank at
// (-180, 180). The far-side rock stays inside the start pocket's plate exclusion at (90, 175):
// a bank plate cannot be seeded over the round-one ammunition.
const START_COURT_ROCKS = [
  [-30, 175, 13], [-215, 165, 12], [-60, 345, 12], [-110, 365, 13], [-200, 360, 12], [90, 175, 12],
];

// Bay stamps: [kind, dx, dz, yawQuarterTurns] about the bay centre. Each fits a 650 x 460 cell.
const BAY_STAMPS = Object.freeze({
  // Press shop: four presses in a square with lanes between, pillars at the corners, ingots.
  P: Object.freeze([
    ['press', -150, -100, 0], ['press', 150, -100, 0], ['press', -150, 100, 0], ['press', 150, 100, 0],
    ['pillar', -300, -205, 0], ['pillar', 300, -205, 0], ['pillar', -300, 205, 0], ['pillar', 300, 205, 0],
    ['ingots', 0, -215, 1], ['ingots', 0, 215, 1],
  ]),
  // Furnace bay: two smelters either side of a gantry, a rack row behind, ingots cooling in front.
  F: Object.freeze([
    ['smelter', -150, 20, 0], ['smelter', 150, 20, 0], ['gantry', 0, 20, 0],
    ['rack2', 0, -175, 0],
    ['ingots', -150, 185, 0], ['ingots', 150, 185, 0],
  ]),
  // Rack aisle: two rows of three racks (a 170-WU aisle between), a pillar at each end.
  R: Object.freeze([
    ['rack3', 0, -110, 0], ['rack3', 0, 110, 0],
    ['pillar', -230, 0, 0], ['pillar', 230, 0, 0],
  ]),
  // Conveyor runs: two runs with a lane between, beds alongside, ingots at the lane mouths.
  C: Object.freeze([
    ['conveyor', -190, 0, 0], ['conveyor', 190, 0, 0],
    ['bed', -190, 120, 0], ['bed', 190, -120, 0],
    ['ingots', 0, -150, 1], ['ingots', 0, 150, 1],
  ]),
  // Gantry line: three gantry frames (slalom gates) between two machine beds, presses at the ends.
  G: Object.freeze([
    ['gantry', -160, 0, 0], ['gantry', 0, 0, 0], ['gantry', 160, 0, 0],
    ['bed', 0, -150, 0], ['bed', 0, 150, 0],
    ['press', -290, 0, 1], ['press', 290, 0, 1],
  ]),
  // Yard: ingot stacks, a pillar and a bed around open floor.
  Y: Object.freeze([
    ['ingots', -180, -120, 0], ['ingots', 150, -150, 1], ['ingots', 30, 160, 0],
    ['pillar', -200, 150, 0], ['bed', 190, 90, 1],
  ]),
});

// The level is a grid of bay cells, seven columns (two per wing, three on the main floor) by
// seven rows. Each cell names its stamp (P press, F furnace, R rack, C conveyor, G gantry, Y yard,
// a trailing ' for a quarter turn) or '.' for open floor: the start pocket and hearth, the axis to
// the Forge, the killing floor north of the hearth, and the wing floors at the partition gaps.
const BAY_COLUMNS = Object.freeze([-2225, -1525, -750, 0, 750, 1525, 2225]);
const BAY_ROWS = Object.freeze([-1560, -1060, -560, -60, 440, 1190, 1650]);
const BAY_GRID = Object.freeze([
  "R' F  P  .  F  G' R'",
  "P  G  G  R' C  F  . ",
  "G' R' R  .  G  R' P ",
  "F  .  F  .  P  .  F ",
  "C' P  Y  .  Y  G  C'",
  ".  F  R  C  F  P  G'",
  "P  R  G  .  R  C  F ",
]);

/** The level's bays: { stamp, x, z, yaw } (hall-local), row by row from the north wall. */
export const FOUNDRY_BAYS = Object.freeze(BAY_GRID.flatMap((line, row) => {
  const cells = line.trim().split(/\s+/);
  return cells.map((cell, col) => (cell === '.' ? null : Object.freeze({
    stamp: cell[0], x: BAY_COLUMNS[col], z: BAY_ROWS[row], yaw: cell.endsWith("'") ? 1 : 0,
  }))).filter(Boolean);
}));

/** Spots no fixed obstacle may cover (hall-local discs). */
function keepClearSpots(doors) {
  const spots = [];
  for (const door of doors) {
    for (const k of [0.6, 1.4, 2.2]) {
      spots.push({ x: door.local.x + door.normal.x * 90 * k, z: door.local.z + door.normal.z * 90 * k, r: 150 });
    }
  }
  // The start pocket and its opening court (the first rounds' throwables are laid out around it).
  spots.push({ x: FOUNDRY_HALL_START.x, z: FOUNDRY_HALL_START.z, r: 400 });
  // Every shop pad keeps a ring a pilot can fly through.
  const plan = SWARM_FLOOR_PLANS[FOUNDRY_ARENA_ID];
  if (plan) {
    for (const pad of [...plan.wallGuns, ...plan.crateSpots, plan.forge, ...plan.taps]) {
      if (pad && Number.isFinite(pad.dx) && Number.isFinite(pad.dz)) spots.push({ x: pad.dx, z: pad.dz, r: 110 });
    }
  }
  // The furnace hearth (the furnace rounds' kiln stands on it) and the optic fuse's berth.
  spots.push({ x: 0, z: 0, r: 200 });
  spots.push({ x: FOUNDRY_HALL_START.x, z: FOUNDRY_HALL_START.z + 142 + 96, r: 230 });
  for (const gap of FOUNDRY_PARTITION_GAPS) {
    for (const sx of [-PX, PX]) spots.push({ x: sx, z: gap.c, r: gap.h + 120 });
  }
  return spots;
}

function obstacleExtents(kind, yaw) {
  const k = FOUNDRY_OBSTACLE_KINDS[kind];
  return yaw % 2 ? { ex: k.hz, ez: k.hx } : { ex: k.hx, ez: k.hz };
}

function obstacleFootprintClear(kind, x, z, yaw, spots) {
  const { ex, ez } = obstacleExtents(kind, yaw);
  // Clear of the walls (a lane along every wall), the partitions and the freight strip.
  if (Math.abs(x) + ex > HX - 120 || Math.abs(z) + ez > HZ - 120) return false;
  if (Math.abs(Math.abs(x) - PX) < ex + D + 110) return false;
  if (Math.abs(z - FOUNDRY_FREIGHT_LANE_Z) < ez + FOUNDRY_FREIGHT_STRIP_HALF + 110) return false;
  const g = FOUNDRY_GATEHOUSE;
  if (Math.abs(x - g.x) < ex + g.hx + 90 && Math.abs(z - g.z) < ez + g.hz + 90) return false;
  // A disc test against each keep-clear spot from the box's nearest point (not its circumcircle),
  // so a long rack or conveyor is not thrown out by a spot it only passes near.
  for (const s of spots) {
    const nx = Math.max(x - ex, Math.min(x + ex, s.x));
    const nz = Math.max(z - ez, Math.min(z + ez, s.z));
    if (Math.hypot(nx - s.x, nz - s.z) < s.r) return false;
  }
  return true;
}

function rotateQuarter(dx, dz, q) {
  switch (q & 3) {
    case 1: return { x: -dz, z: dx };
    case 2: return { x: -dx, z: -dz };
    case 3: return { x: dz, z: -dx };
    default: return { x: dx, z: dz };
  }
}

// Ingot stacks and machine beds are patched scrap: the strapped rust breaks under fire, a ram or a blast.
// The sawn columns are cracked and strapped too, and fall over the way they were hit.
// Nothing in the hull or freight line gives.
export function foundryBreachId(toyId, side) {
  return `foundry-scrap-${toyId}-${side}`;
}

function planObstacleSolid({ id, kind, bay, x, z, yaw, hx, hz, pressId }) {
  const radius = Math.hypot(hx, hz);
  const breach = kind === 'bed' ? { hull: 70, radius: 17, offset: 55, mass: 170 }
    : kind === 'ingots' ? { hull: 48, radius: 11, offset: 16, mass: 90 }
      : kind === 'pillar' ? { hull: 74, radius: 20, offset: 0, mass: 240, column: true, tough: 2.2 } : null;
  return {
    id,
    kind: 'block',
    obstacle: kind,
    ...(breach ? { breach: { ...breach, alongX: hx >= hz } } : {}),
    bay,
    material: 'station',
    hazardType: 'debris',
    solid: true,
    hall: true,
    hallPiece: 'obstacle',
    local: { x, z },
    yaw,
    halfX: hx,
    halfZ: hz,
    top: FOUNDRY_OBSTACLE_KINDS[kind].top,
    radius,
    ...(pressId ? { pressId } : {}),
    collisionProxyManifest: blockProxy(`foundry:obstacle:${kind}:${yaw % 2}`, hx, hz, radius),
  };
}

function planObstacles(doors) {
  const spots = keepClearSpots(doors);
  const solids = [];
  const presses = [];
  const place = (id, kind, bay, x, z, yaw) => {
    const { ex: hx, ez: hz } = obstacleExtents(kind, yaw);
    if (kind !== 'press') {
      solids.push(planObstacleSolid({ id, kind, bay, x, z, yaw, hx, hz }));
      return;
    }
    const k = FOUNDRY_OBSTACLE_KINDS.press;
    const columnHalf = (k.hx - PRESS_THROAT_HALF_WU) / 2;
    const alongX = yaw % 2 === 0;
    presses.push({
      id, yaw,
      local: { x, z },
      halfX: alongX ? PRESS_THROAT_HALF_WU : k.hz,
      halfZ: alongX ? k.hz : PRESS_THROAT_HALF_WU,
    });
    for (const side of [-1, 1]) {
      const offset = side * (PRESS_THROAT_HALF_WU + columnHalf);
      solids.push(planObstacleSolid({
        id: side < 0 ? id : `${id}_other_column`, kind, bay, yaw, pressId: id,
        x: alongX ? x + offset : x,
        z: alongX ? z : z + offset,
        hx: alongX ? columnHalf : k.hz,
        hz: alongX ? k.hz : columnHalf,
      }));
    }
  };
  let n = 0;
  for (const { stamp: stampId, x: bx, z: bz, yaw: bayYaw } of FOUNDRY_BAYS) {
    for (const [kind, dx, dz, yaw0] of BAY_STAMPS[stampId]) {
      const off = rotateQuarter(dx, dz, bayYaw);
      const x = bx + off.x;
      const z = bz + off.z;
      const yaw = (yaw0 + bayYaw) & 3;
      if (!obstacleFootprintClear(kind, x, z, yaw, spots)) continue;
      place(`foundry_obstacle_${++n}`, kind, stampId, x, z, yaw);
    }
  }
  // The clear court excludes generic bay stamps. These authored fixtures
  // frame its flight corridors and leave both the pilot and the gate apron free.
  for (const [id, kind, x, z, yaw = 0] of START_COURT_OBSTACLES) place(id, kind, 'start', x, z, yaw);
  const crusher = FOUNDRY_CRUSHER_PRESS;
  place(crusher.id, 'press', 'crusher', crusher.x, crusher.z, crusher.yaw);
  return { solids, presses };
}

// Cook local geometry once. The renderer, door routes and physics use the same ids,
// footprints and contact faces. No run token, world pose or breach lives here.
let definition;
export function foundryHallDefinition() {
  if (definition) return definition;
  const gatehouse = planGatehouse();
  const doors = [...planDoors(), gatehouse.door];
  const obstacles = planObstacles(doors);
  const solids = [...planWallPieces(), ...planTunnelPieces(), ...gatehouse.solids, ...obstacles.solids];
  const ids = new Set();
  for (const piece of [...solids, ...doors]) {
    if (!piece.id || ids.has(piece.id) || !Number.isFinite(piece.local.x) || !Number.isFinite(piece.local.z)) {
      throw new Error(`Invalid Foundry piece or duplicate id: ${piece.id}`);
    }
    ids.add(piece.id);
  }
  const hands = obstacles.presses.find(press => press.id === FOUNDRY_START_PRESS_ID);
  const machines = [
    { id: hands.id, kind: 'press', ...hands.local, halfX: hands.halfX, halfZ: hands.halfZ, ...FOUNDRY_PRESS_TIMING },
    { id: 'foundry_hearth', kind: 'hearth', x: 0, z: 0, halfX: 70, halfZ: 70,
      warmup: 19.5, tell: 0.5, active: 1.5, period: 9 },
  ];
  for (const solid of obstacles.solids) {
    if (solid.obstacle !== 'smelter') continue;
    machines.push({
      id: solid.id, kind: 'smelter', x: solid.local.x, z: solid.local.z + solid.halfZ + 15,
      halfX: 22, halfZ: 15, warmup: 0.5 + (machines.length - 2) % 6,
      tell: 0.5, active: 1.5, period: 9,
    });
  }
  definition = deepFreeze({
    arenaId: FOUNDRY_ARENA_ID,
    halfX: HX,
    halfZ: HZ,
    floorTopY: FOUNDRY_FLOOR_TOP_Y,
    start: FOUNDRY_HALL_START,
    freightLane: { at: { x: 0, z: FOUNDRY_FREIGHT_LANE_Z }, halfLength: FOUNDRY_FREIGHT_HALF_LENGTH },
    solids,
    presses: obstacles.presses,
    machines,
    openingRocks: START_COURT_ROCKS.map(([x, z, radiusWu]) => ({ x, z, radiusWu })),
    doors,
    gateDoor: gatehouse.door,
  });
  return definition;
}

const placeInHall = (hall, piece) => ({ ...piece, pos: { x: hall.at.x + piece.local.x, z: hall.at.z + piece.local.z } });

/**
 * Place the hall for one run. Breaking cover splices only this run's solids. `version` counts the changes
 * setFoundryHallWalls makes to them, so a list kept from `solids` is good while its version and length are.
 * `walls` and `innerWalls` are the staged level's, and null and empty in the plain hall.
 */
export function planFoundryHall({ at } = {}) {
  const hall = foundryHallDefinition();
  const anchor = {
    x: Number.isFinite(at?.x) ? at.x : 0,
    z: Number.isFinite(at?.z) ? at.z : 0,
  };
  const world = ({ x, z }) => ({ x: anchor.x + x, z: anchor.z + z });
  const place = piece => placeInHall({ at: anchor }, piece);
  const doors = hall.doors.map(door => deepFreeze(place(door)));
  return {
    ...hall,
    at: anchor,
    start: world(hall.start),
    freightLane: { ...hall.freightLane, at: world(hall.freightLane.at) },
    solids: hall.solids.map(place),
    presses: hall.presses.map(place),
    openingRocks: hall.openingRocks.map(rock => ({ ...world(rock), radiusWu: rock.radiusWu })),
    doors,
    gateDoor: doors.find(door => door.id === hall.gateDoor.id),
    version: 0,
    walls: null,
    innerWalls: [],
  };
}

/**
 * Set which walls stand in this run's hall. The only writer of `hall.walls`, `hall.innerWalls` and
 * `hall.version`. `states` is a foundryWallStates table, with FOUNDRY_WEIGHBRIDGE_SHUTTER beside it if that
 * is down. A wall that is not named, or is 'open', is away; in any other state it stands.
 *
 * With every one of FOUNDRY_WALLS open the hall is the plain hall again: no yard, no Weighbridge, and the
 * moved ingot stack back in its place. A stack the pilot broke stays broken.
 *
 * Returns the pieces that came and went as { added, removed }. Their bodies are the caller's: retire
 * `removed` before spawning `added`, because the moved stack keeps its id and is in both.
 */
export function setFoundryHallWalls(hall, states = null) {
  const stands = (id) => (states?.[id] ?? 'open') !== 'open';
  const staged = FOUNDRY_WALLS.some((wall) => stands(wall.id));
  const before = new Map(hall.innerWalls.map((piece) => [piece.id, piece]));
  const after = staged ? foundryInnerWalls().filter((piece) => piece.wallId === null || stands(piece.wallId))
    .map((piece) => before.get(piece.id) ?? placeInHall(hall, piece)) : [];
  const kept = new Set(after);
  const added = after.filter((piece) => !before.has(piece.id));
  const removed = hall.innerWalls.filter((piece) => !kept.has(piece));
  const own = hall.solids.filter((piece) => before.get(piece.id) !== piece);
  if (staged !== (hall.walls !== null)) {
    const { x, z, toX, toZ } = YARD_STACK;
    const stack = foundryHallDefinition().solids.find((piece) => piece.local.x === x && piece.local.z === z);
    const index = own.findIndex((piece) => piece.id === stack.id);
    if (index >= 0) {
      removed.push(own[index]);
      own[index] = placeInHall(hall, staged ? { ...stack, local: { x: toX, z: toZ } } : stack);
      added.push(own[index]);
    }
  }
  hall.walls = staged ? Object.freeze(Object.fromEntries(
    [...FOUNDRY_WALLS.map((wall) => wall.id), FOUNDRY_WEIGHBRIDGE_SHUTTER].map((id) => [id, states[id] ?? 'open']))) : null;
  if (added.length || removed.length) {
    hall.solids.splice(0, hall.solids.length, ...own, ...after);
    hall.innerWalls = after;
    hall.version += 1;
  }
  return { added, removed };
}

/** The hall centre for a pilot standing at the run's start position. */
export function foundryHallAnchorForStart(pos) {
  const x = pos && Number.isFinite(pos.x) ? pos.x : 0;
  const z = pos && Number.isFinite(pos.z) ? pos.z : 0;
  return { x: x - FOUNDRY_HALL_START.x, z: z - FOUNDRY_HALL_START.z };
}

/** True when a disc of `radius` at world (x, z) lies wholly inside the outer wall line. */
export function foundryHallContains(hall, x, z, radius = 0, margin = 0) {
  if (!hall || !hall.at || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const r = Math.max(0, Number(radius) || 0) + Math.max(0, Number(margin) || 0);
  return Math.abs(x - hall.at.x) <= HX - r && Math.abs(z - hall.at.z) <= HZ - r;
}

/** Where a pilot at `pos` flying `vel` will be in `seconds`: through what breaks, up to the first thing that does not. */
export function foundryHallAhead(hall, pos, vel, seconds) {
  const dx = (Number(vel?.x) || 0) * seconds, dz = (Number(vel?.z) || 0) * seconds;
  let run = 1;
  for (const s of hall.solids || []) {
    if (s.breach) continue;
    let enter = 0, leave = run;
    for (const [from, d, at, half] of [[pos.x, dx, s.pos.x, s.halfX], [pos.z, dz, s.pos.z, s.halfZ]]) {
      if (d === 0) { if (Math.abs(from - at) > half) leave = -1; continue; }
      const a = (at - half - from) / d, b = (at + half - from) / d;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter < leave) run = enter;
  }
  const x = pos.x + dx * run, z = pos.z + dz * run;
  return {
    x: hall.at.x + Math.max(-HX, Math.min(HX, x - hall.at.x)),
    z: hall.at.z + Math.max(-HZ, Math.min(HZ, z - hall.at.z)),
  };
}

/** True when a disc of `radius` at world z touches the freight lane's strip. */
export function foundryHallOnFreightStrip(hall, z, radius = 0) {
  return !!hall && Math.abs(z - hall.at.z - FOUNDRY_FREIGHT_LANE_Z)
    < FOUNDRY_FREIGHT_STRIP_HALF + Math.max(0, Number(radius) || 0) + 12;
}

/** True when a disc of `radius` at world x overlaps a partition wall (outside its gaps) or a standing inner wall. */
export function foundryHallOnPartition(hall, x, z, radius = 0) {
  if (!hall) return false;
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const r = Math.max(0, Number(radius) || 0);
  if (hall.innerWalls?.some(({ local, halfX, halfZ }) => Math.abs(lx - local.x) < halfX + r && Math.abs(lz - local.z) < halfZ + r)) return true;
  if (Math.abs(Math.abs(lx) - PX) >= D + r) return false;
  return !FOUNDRY_PARTITION_GAPS.some((gap) => Math.abs(lz - gap.c) <= gap.h - r);
}

/**
 * True when world (x, z) is anywhere a body can physically be inside the closed level: the
 * interior (partitions aside) or a freight tunnel (closed by its end cap). Everything outside
 * this region is behind solid steel.
 */
export function foundryHallEnclosed(hall, x, z, radius = 0) {
  if (foundryHallContains(hall, x, z, radius)) return true;
  if (!hall || !hall.at) return false;
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const r = Math.max(0, Number(radius) || 0);
  const past = Math.abs(lx) - HX; // how far beyond a side wall's inner face
  return Math.abs(lz - FOUNDRY_FREIGHT_LANE_Z) <= FOUNDRY_PORTAL_HALF_WIDTH - r
    && past >= -r && past <= 2 * D + FOUNDRY_TUNNEL_DEPTH - r;
}

/**
 * Where loose mass may be parked: inside the level with a margin off the walls, off the freight
 * strip, off the partitions and out of every blast door's mouth (arrivals come in there).
 * Fixed machinery is checked by the live placement census, not here.
 */
export function foundryHallFieldSpot(hall, x, z, radius = 0) {
  if (!foundryHallContains(hall, x, z, radius, 24)) return false;
  const r = Math.max(0, Number(radius) || 0);
  if (foundryHallOnFreightStrip(hall, z, r) || foundryHallOnPartition(hall, x, z, r + 24)) return false;
  if (onGatehouse(x - hall.at.x, z - hall.at.z, r + 24)) return false;
  for (const door of hall.doors) {
    const dx = x - door.pos.x;
    const dz = z - door.pos.z;
    const across = Math.abs(dx * door.along.x + dz * door.along.z);
    const depth = dx * door.normal.x + dz * door.normal.z;
    // The gatehouse door opens beside the start pocket's court: its pack only needs a short apron.
    const mouth = door.opening === true ? 40 : 110;
    if (depth > -r && across < door.halfWidth + r + 30 && depth < mouth + r) return false;
  }
  return true;
}

/** True when world (x, z) is inside the gatehouse bay (behind its door, under its roof). */
export function foundryGatehouseBay(hall, x, z, radius = 0) {
  if (!hall || !hall.at) return false;
  const g = FOUNDRY_GATEHOUSE;
  const r = Math.max(0, Number(radius) || 0);
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const lo = Math.min(FOUNDRY_GATE_FACE_X, FOUNDRY_GATE_BACK_X) + g.wall + r;
  const hi = Math.max(FOUNDRY_GATE_FACE_X, FOUNDRY_GATE_BACK_X) - g.wall - r;
  return lx >= lo && lx <= hi && Math.abs(lz - g.z) <= g.hz - g.wall - r;
}

/** A door this near opens on, or just off, the glass: only among these does the asked side choose. */
export const FOUNDRY_DOOR_NEAR_WU = 600;
/** This far in front of a door is the room it opens into: past the wall it hangs on. */
const DOORSTEP_WU = 40;

const joinedDoors = new WeakMap();
/** Does this door open into a safe room of the staged level, where nobody may come at the pilot while he rests? */
const intoSafeRoom = (hall, door) => Object.hasOwn(FOUNDRY_SAFE_ROOMS, foundryHallRoom(hall,
  door.pos.x + door.normal.x * DOORSTEP_WU, door.pos.z + door.normal.z * DOORSTEP_WU));
/**
 * The doors a ship can come out of and fly to world (x, z) with the walls as they stand: every one in the
 * plain hall. In the staged level the doors into a safe room are retired. They are only given back to a pilot
 * no other door leads to, so that a round can never wait for ships that have no way in.
 * The list is shared and kept for as long as the walls stand so: never change it.
 */
export function foundryDoorsFrom(hall, x, z) {
  if (!hall.walls) return hall.doors;
  // Each change of the walls makes a new hall.walls, and every point of one room has the same answer.
  let byRoom = joinedDoors.get(hall.walls);
  if (!byRoom) joinedDoors.set(hall.walls, byRoom = new Map());
  const room = foundryHallRoom(hall, x, z);
  let doors = byRoom.get(room);
  if (!doors) {
    doors = hall.doors.filter((door) => foundryHallJoined(hall, door.pos.x + door.normal.x * DOORSTEP_WU,
      door.pos.z + door.normal.z * DOORSTEP_WU, x, z));
    const open = doors.filter((door) => !intoSafeRoom(hall, door));
    if (open.length) doors = open;
    byRoom.set(room, doors);
  }
  return doors;
}

/**
 * Door candidates for an arrival, best first, the gatehouse included, out of `doors` (those a ship can
 * reach `from` by, unless the caller has asked for the pilot himself): doors that face the pilot
 * within the near band, by turn from the bearing the caller asked for; then the other facing
 * doors, nearest first; then the rest (a mouth that opens away from the pilot is behind steel),
 * nearest first. Pure ordering; the seat search owns admission (and skips a door the pilot is
 * standing too close to).
 */
export function rankFoundryDoors(hall, from, toward, doors = null) {
  if (!hall || !Array.isArray(hall.doors)) return [];
  const fx = from && Number.isFinite(from.x) ? from.x : hall.at.x;
  const fz = from && Number.isFinite(from.z) ? from.z : hall.at.z;
  let want = Math.atan2((toward?.z ?? fz) - fz, (toward?.x ?? fx) - fx);
  if (!Number.isFinite(want)) want = 0;
  const ranked = (doors || foundryDoorsFrom(hall, fx, fz)).map((door, index) => {
    const dx = door.pos.x - fx;
    const dz = door.pos.z - fz;
    const far = Math.hypot(dx, dz);
    const facing = -(dx * door.normal.x + dz * door.normal.z) >= 0;
    const group = !facing ? 2 : far <= FOUNDRY_DOOR_NEAR_WU ? 0 : 1;
    const turn = Math.atan2(dz, dx) - want;
    const score = group === 0 ? Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) : far;
    return { door, index, group, score };
  });
  ranked.sort((p, q) => (p.group - q.group) || (p.score - q.score) || (p.index - q.index));
  return ranked.map((row) => row.door);
}

// Routing through the partitions. The level is three rooms in a row (west wing, main floor, east
// wing) joined by the partition gaps, so a pursuer whose straight line to its goal runs into a
// partition steers for the gap that makes the shortest path instead (a portal graph of three
// nodes: exact for this layout, a few flops per hull). The freight gap is not a route: the line
// owns it. Fixed machines are small and the ordinary local avoidance passes them.
const ROUTE_GAPS = FOUNDRY_PARTITION_GAPS.filter((gap) => gap.c !== FOUNDRY_FREIGHT_LANE_Z);

function routeRoom(lx) {
  return lx < -PX ? -1 : lx > PX ? 1 : 0;
}

// With inner walls up the hall has more rooms than three and gaps that may be shut, and the freight gap is a
// way through like any other once it is open. foundryRooms.js finds the way there. Built on first use.
let roomMap;
function roomsWithWalls() {
  if (roomMap) return roomMap;
  const { yard } = FOUNDRY_STAGE_PLACES;
  const { weighbridge } = FOUNDRY_SAFE_ROOMS;
  const door = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
  const fuel = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
  roomMap = planFoundryRooms({
    partitionX: PX,
    depth: D,
    // The turns are placed by hand between the machines that stand there: foundry-inner-walls flies every leg.
    boxes: [
      { id: 'yard', room: 'court', partition: -PX, line: fuel.x, z0: yard.z0 - D, z1: yard.z1 + D,
        // Under the moved ingots, the low corner, and between the rack's end and the pillar above.
        turns: [{ x: -770, z: 205 }, { x: -560, z: 352 }, { x: -577, z: 1137 }] },
      { id: 'weighbridge', room: 'melt', partition: -PX, line: weighbridge.shutter - D, z0: weighbridge.z0 - D, z1: weighbridge.z1 + D,
        // The lane by the wall is tight, so there is a second way past the press columns, on their far side. Then
        // round the rack that leans on the high wall.
        turns: [{ x: -1580, z: 420 }, { x: -1790, z: 440 }, { x: -1790, z: 640 }, { x: -1660, z: 660 },
          { x: -1648, z: 960 }, { x: -1648, z: 1082 }, { x: -1510, z: 1092 }] },
    ],
    ways: [...FOUNDRY_WALLS.filter((wall) => Math.abs(wall.x) <= PX),
      // A ship lines up in the lane, not in the press beyond it.
      { id: FOUNDRY_WEIGHBRIDGE_SHUTTER, x: weighbridge.shutter - D, z: door.z, half: door.half, lineUp: 56 }]
      .map(({ id, x, z, half, lineUp = ROUTE_STAGE }) => ({ id, x, z, half, lineUp })),
    machines: foundryHallDefinition().solids.filter((piece) => piece.hallPiece === 'obstacle')
      .map((piece) => (piece.local.x === YARD_STACK.x && piece.local.z === YARD_STACK.z
        ? { ...piece, local: { x: YARD_STACK.toX, z: YARD_STACK.toZ } } : piece)),
  });
  return roomMap;
}

/** Which room of the staged level a world point is in: melt, court, cold_side, yard or weighbridge. */
export function foundryHallRoom(hall, x, z) {
  return foundryRoomAt(roomsWithWalls(), x - hall.at.x, z - hall.at.z);
}

/** True when a ship at one world point can fly to the other with the walls as they stand. Always true in the plain hall. */
export function foundryHallJoined(hall, ax, az, bx, bz) {
  return !hall.walls || foundryRoomsJoined(roomsWithWalls(), hall.walls,
    ax - hall.at.x, az - hall.at.z, bx - hall.at.x, bz - hall.at.z);
}

/** True when a partition gap (a FOUNDRY_PARTITION_GAPS row, on the side of this sign of x) is shut. */
export function foundryGapShut(hall, side, gap) {
  return hall.walls != null
    && hall.walls[FOUNDRY_WALLS.find((wall) => wall.x === Math.sign(side) * PX && wall.z === gap.c).id] !== 'open';
}

// Both ships are outside. Round one corner at a time, on the shed or a
// fixed machine. Endpoints are box-local and the steering point is world.
export function foundryBoxApproach(g, cx, cz, x, z, tx, tz, out, pad, forShot = false) {
  const ax = Math.abs(x) - g.hx, az = Math.abs(z) - g.hz;
  const bx = Math.abs(tx) - g.hx, bz = Math.abs(tz) - g.hz;
  // A ship in the throat is still leaving the bay. Let it finish.
  if (Math.max(ax, az) < 0 || Math.max(bx, bz) < 0) return false;
  // A ship touching a face can still fly along it or away from it.
  const clearance = forShot ? 0 : Math.min(pad, Math.max(ax, az), Math.max(bx, bz));
  if (!foundryBoxBlocks(x, z, tx, tz, g.hx + clearance, g.hz + clearance)) return false;

  // Stay on the nearer flank until past the corner. If the target is
  // off an adjacent face, take their shared corner even from the far end.
  let sx = Math.sign(x || tx) || 1, sz = Math.sign(z || tz) || 1;
  if (ax >= pad && az >= pad) {
    if (bx > bz) sx = Math.sign(tx);
    else sz = Math.sign(tz);
  } else if (ax > az) {
    if (bz >= 0) sz = Math.sign(tz);
  } else if (bx >= 0) sx = Math.sign(tx);
  out.x = cx + sx * (g.hx + pad + 24);
  out.z = cz + sz * (g.hz + pad + 24);
  return true;
}

// A pilot can fly into the spent spawn bay or leave the shed between the
// two ships. Both detours are steering only, never grounds for relocation.
export function foundryGateApproach(hall, fromX, fromZ, toX, toZ, out, radius = 10, forShot = false, exterior = true) {
  const door = hall?.gateDoor;
  if (!door || foundryGatehouseBay(hall, fromX, fromZ)
      || routeRoom(fromX - hall.at.x) !== 0 || Math.abs(fromZ - hall.at.z) > HZ) return false;
  // A yard wall on the way comes before the shed.
  if (hall.walls && !foundryRoomClear(roomsWithWalls(), hall.walls,
    fromX - hall.at.x, fromZ - hall.at.z, toX - hall.at.x, toZ - hall.at.z)) return false;

  const g = FOUNDRY_GATEHOUSE;
  const pad = Math.max(8, radius + 3);
  if (!foundryGatehouseBay(hall, toX, toZ)) {
    if (!exterior || routeRoom(toX - hall.at.x) !== 0 || Math.abs(toZ - hall.at.z) > HZ) return false;
    const cx = hall.at.x + g.x, cz = hall.at.z + g.z;
    return foundryBoxApproach(g, cx, cz, fromX - cx, fromZ - cz, toX - cx, toZ - cz, out, pad, forShot);
  }
  // Door coordinates: positive x is out on the apron, negative x inside the shed.
  const x = (fromX - door.pos.x) * door.normal.x;
  const z = fromZ - door.pos.z;
  // A skirmisher only needs its shot to clear the jamb. Keep its existing
  // angle on a narrow opening even when the whole hull could not follow.
  if (forShot && x >= -g.wall) {
    const tx = (toX - door.pos.x) * door.normal.x;
    const slope = (toZ - fromZ) / (x - tx);
    if (Math.abs(z + slope * Math.max(0, x)) < door.halfWidth
        && Math.abs(z + slope * (x + g.wall)) < door.halfWidth) return false;
  }
  const side = z < 0 ? -1 : 1;
  const throat = door.halfWidth - pad;
  if (!(throat > 0)) return false;
  const back = -2 * g.hx;
  const flank = g.hz + pad;
  let nextX, nextZ;
  if (x <= back && Math.abs(z) < flank) {
    nextX = back - pad - 24;
    nextZ = side * (flank + 24);
  } else if (x < pad && Math.abs(z) >= door.halfWidth) {
    nextX = pad + 40;
    nextZ = side * (flank + 24);
  } else {
    // Leave a clean shot alone. Check both edges of the jamb, expanded by
    // the hull radius, so an oblique approach cannot clip the inside corner.
    const tx = (toX - door.pos.x) * door.normal.x;
    const slope = (toZ - fromZ) / (x - tx);
    const near = z + slope * Math.max(0, x - pad);
    const far = z + slope * (x - Math.max(tx, -g.wall - pad));
    if (Math.max(Math.abs(near), Math.abs(far)) <= throat) return false;
    // Square up outside first, then cross the mouth before turning into a corner.
    nextX = Math.abs(z) > throat ? pad + 40 : -g.wall - pad;
    nextZ = 0;
  }
  out.x = door.pos.x + door.normal.x * nextX;
  out.z = door.pos.z + nextZ;
  return true;
}

/**
 * PURE. Where a body at world (fromX, fromZ) should steer to reach world (toX, toZ) inside the
 * level: writes a world waypoint into `out` and returns true when the straight line runs into a
 * partition; returns false (fly straight) when both points share a room, the line already passes
 * through a gap, or the body is not inside the level. With the staged level's walls up it also goes round
 * the yard and the Weighbridge, uses the freight gap once that is open, and stops short of a shut gap.
 */
export function foundryHallRoute(hall, fromX, fromZ, toX, toZ, out) {
  if (!hall || !hall.at || !out) return false;
  const fx = fromX - hall.at.x;
  const fz = fromZ - hall.at.z;
  const tx = toX - hall.at.x;
  const tz = toZ - hall.at.z;
  // Out of the gatehouse bay there is one way: its door, not the shed's side wall.
  const gate = hall.gateDoor;
  if (gate && foundryGatehouseBay(hall, fromX, fromZ, 0) && !foundryGatehouseBay(hall, toX, toZ, 0)) {
    out.x = gate.pos.x + 60 * gate.normal.x;
    out.z = Math.max(gate.pos.z - 40, Math.min(gate.pos.z + 40, fromZ));
    return true;
  }
  if (!(Math.abs(fx) <= HX && Math.abs(fz) <= HZ)) return false;
  if (hall.walls) {
    const routed = foundryRoomRoute(roomsWithWalls(), hall.walls, fx, fz, tx, tz, out);
    if (!routed) {
      if (foundryHallRoom(hall, fromX, fromZ) === foundryHallRoom(hall, toX, toZ)) return false;
      out.x = tx;
      out.z = tz;
    }
    // The shed may stand on the Court's part of the way to another room.
    const edge = Math.max(-PX, Math.min(PX, out.x));
    const part = edge === out.x ? 1 : (edge - fx) / (out.x - fx);
    const x = hall.at.x + edge, z = hall.at.z + fz + (out.z - fz) * part;
    out.x += hall.at.x;
    out.z += hall.at.z;
    return foundryGateApproach(hall, fromX, fromZ, x, z, out) || routed;
  }
  const from = routeRoom(fx);
  const to = routeRoom(tx);
  if (from === to) return false;
  // The partition to cross first: the body's own (from a wing) or the one toward the goal.
  const lineX = (from === 0 ? to : from) * PX;
  const dir = lineX > fx ? 1 : -1;
  const span = tx - fx;
  const zCross = Math.abs(span) > 1e-6 ? fz + (tz - fz) * ((lineX - fx) / span) : fz;
  for (const gap of ROUTE_GAPS) if (Math.abs(zCross - gap.c) <= gap.h - ROUTE_GAP_MARGIN) return false;
  let best = null;
  let bestZ = 0;
  let bestCost = Infinity;
  for (const gap of ROUTE_GAPS) {
    const lim = gap.h - ROUTE_GAP_MARGIN;
    const z = Math.max(gap.c - lim, Math.min(gap.c + lim, zCross));
    const cost = Math.hypot(lineX - fx, z - fz) + Math.hypot(tx - lineX, tz - z);
    if (cost < bestCost) { bestCost = cost; best = gap; bestZ = z; }
  }
  if (!best) return false;
  // Lined up with the gap: fly through it. Otherwise line up on the near side first.
  const lim = best.h - ROUTE_GAP_MARGIN;
  if (Math.abs(fz - best.c) <= lim) {
    out.x = hall.at.x + lineX + dir * ROUTE_STAGE;
    out.z = hall.at.z + fz;
  } else {
    out.x = hall.at.x + lineX - dir * ROUTE_STAGE;
    out.z = hall.at.z + bestZ;
  }
  return true;
}
