// The staged Foundry's rooms, the ways between them, and the next point on a ship's way from one to another.
//
// The plain hall is three rooms in a row, and foundryHallRoute answers for it alone. With inner walls up
// there are also boxes: rooms built against a partition, with one way in from the room they stand in. One
// rule covers them all: go to the way in first, and go round a box that stands between two places outside it.
// Pure geometry in hall-local coordinates. No hall, no state, no random draws.

import { deepFreeze } from '../core/deepFreeze.js';

/** A routed hull keeps this far inside a gap's edges. */
export const ROUTE_GAP_MARGIN = 56;
/** A routed hull lines up this far before a gap, then flies to this far past it. */
export const ROUTE_STAGE = 120;
/** A ship may skim a box this close before the box counts as in its way. */
const BOX_SKIRT = 30;
/** Longer than any way through the hall, so a shut gap is chosen only when every way is shut. */
const SHUT_COST = 1e6;
/** A ship lines up this much further inside a gap than it needs to be, so a nudge does not send it back. */
const AIM_INSIDE = 8;

// Endpoints relative to a fixed box's centre. A separating axis can be
// either face normal or the segment normal. Tangential travel is clear.
export function foundryBoxBlocks(x, z, tx, tz, hx, hz) {
  return !((x >= hx && tx >= hx) || (x <= -hx && tx <= -hx)
    || (z >= hz && tz >= hz) || (z <= -hz && tz <= -hz)
    || Math.abs(x * tz - z * tx) >= hx * Math.abs(tz - z) + hz * Math.abs(tx - x));
}

/** The room a point is in: a box's id, or one of the hall's three. */
export function foundryRoomAt(map, x, z) {
  for (const box of map.boxes) {
    if (z > box.z0 && z < box.z1 && (x - box.partition) * box.out >= 0 && (x - box.line) * box.out < 0) return box.id;
  }
  return x < -map.partitionX ? 'melt' : x > map.partitionX ? 'cold_side' : 'court';
}

/**
 * Cook the map once. A box is { id, room, partition, line, z0, z1 }: the room it stands in, the partition
 * it is built against, the x of the wall with its way in, and the centre lines of its low and high walls.
 * `ways` are { id, x, z, half }, every gap a ship can fly through. `machines` are fixed pieces: a corner a
 * ship turns at is moved along the box's wall line until it is clear of them.
 */
export function planFoundryRooms({ partitionX, boxes, ways, machines, depth }) {
  const map = { partitionX, depth, boxes: boxes.map((box) => {
    const out = Math.sign(box.line - box.partition);
    const corner = (z) => {
      let x = box.line + out * (depth + ROUTE_GAP_MARGIN);
      while (machines.some((m) => Math.abs(m.local.x - x) < m.halfX + BOX_SKIRT && Math.abs(m.local.z - z) < m.halfZ + BOX_SKIRT)) x += out * 8;
      return { x, z };
    };
    return { ...box, out, hx: Math.abs(box.line - box.partition) + depth, cz: (box.z0 + box.z1) / 2, hz: (box.z1 - box.z0) / 2 + depth,
      corners: [corner(box.z0 - depth - ROUTE_GAP_MARGIN), corner(box.z1 + depth + ROUTE_GAP_MARGIN)] };
  }) };
  map.ways = ways.map((way) => ({ ...way, west: foundryRoomAt(map, way.x - 1, way.z), east: foundryRoomAt(map, way.x + 1, way.z) }));
  return deepFreeze(map);
}

/** True when steel this size stands between two points, with room to skim it unless one of them is already closer. */
function inWay(cx, cz, hx, hz, ax, az, bx, bz) {
  const x = ax - cx, z = az - cz, tx = bx - cx, tz = bz - cz;
  const skirt = Math.min(BOX_SKIRT, Math.max(Math.abs(x) - hx, Math.abs(z) - hz), Math.max(Math.abs(tx) - hx, Math.abs(tz) - hz));
  return skirt >= 0 && foundryBoxBlocks(x, z, tx, tz, hx + skirt, hz + skirt);
}
/** The box reaches to its partition, so it is measured mirrored across it: both its real corners are outside. */
const boxInWay = (box, ax, az, bx, bz) => inWay(box.partition, box.cz, box.hx, box.hz, ax, az, bx, bz);

/** The gap a point stands in, between the posts, or null. */
function postsAt(map, room, x, z) {
  for (const way of map.ways) {
    if (Math.abs(x - way.x) < map.depth && Math.abs(z - way.z) < way.half && (way.west === room || way.east === room)) return way;
  }
  return null;
}
const sideOf = (way, room) => (way.west === room ? -1 : 1);
/** True when a straight run from this room at a point between the posts comes in through the opening, not through a post. */
function squareTo(way, side, depth, ax, az, bx, bz) {
  const face = way.x + side * depth;
  const off = (ax - face) * side;
  // Beside the opening and close to the wall, the run would go along the wall and into the post.
  if (off <= 0 || (off < BOX_SKIRT && Math.abs(az - way.z) >= way.half)) return false;
  // A point right by a post can be come at no wider than it stands.
  return Math.abs(bz + (az - bz) * (face - bx) / (ax - bx) - way.z) < Math.max(way.half - BOX_SKIRT, Math.abs(bz - way.z) + 1);
}

const turn = { on: false, x: 0, z: 0 };
/** Length of the way from a to b inside one room, round the box if it is between them. Leaves the first point to turn at in `turn`. */
function legLength(map, room, ax, az, bx, bz) {
  // Between the posts of a gap: come clear of them before turning, or square up to them before going in.
  const leaving = postsAt(map, room, ax, az);
  const entering = postsAt(map, room, bx, bz);
  if (leaving && leaving !== entering) {
    const x = leaving.x + sideOf(leaving, room) * (map.depth + BOX_SKIRT);
    const length = Math.abs(x - ax) + legLength(map, room, x, az, bx, bz);
    turn.on = true;
    turn.x = x;
    turn.z = az;
    return length;
  }
  if (entering && !leaving && !squareTo(entering, sideOf(entering, room), map.depth, ax, az, bx, bz)) {
    const x = entering.x + sideOf(entering, room) * (map.depth + BOX_SKIRT);
    const length = legLength(map, room, ax, az, x, bz) + Math.abs(bx - x);
    if (!turn.on) { turn.on = true; turn.x = x; turn.z = bz; }
    return length;
  }
  return boxLeg(map, room, ax, az, bx, bz);
}

/** The same for two points clear of every gap's posts. */
function boxLeg(map, room, ax, az, bx, bz) {
  turn.on = false;
  let box = null;
  for (const row of map.boxes) if (row.room === room && boxInWay(row, ax, az, bx, bz)) { box = row; break; }
  if (!box) return Math.hypot(bx - ax, bz - az);
  let best = Infinity;
  for (const [near, far] of [box.corners, [box.corners[1], box.corners[0]]]) {
    if (boxInWay(box, ax, az, near.x, near.z)) continue;
    let length = Math.hypot(near.x - ax, near.z - az);
    if (!boxInWay(box, near.x, near.z, bx, bz)) length += Math.hypot(bx - near.x, bz - near.z);
    // Both corners are on the way. If the far one is already in sight, the near one is behind.
    else if (boxInWay(box, ax, az, far.x, far.z)) length += Math.hypot(far.x - near.x, far.z - near.z) + Math.hypot(bx - far.x, bz - far.z);
    else continue;
    if (length < best) { best = length; turn.on = true; turn.x = near.x; turn.z = near.z; }
  }
  return best;
}

const isOpen = (walls, way) => (walls[way.id] ?? 'open') === 'open';
const linedUp = (way, z) => Math.abs(z - way.z) <= way.half - ROUTE_GAP_MARGIN;
const aimInside = (way, z) => {
  const room = way.half - ROUTE_GAP_MARGIN - AIM_INSIDE;
  return Math.max(way.z - room, Math.min(way.z + room, z));
};

/** True when the straight line meets no wall: every wall line it crosses, it crosses well inside an open gap. */
function threads(map, walls, fx, fz, tx, tz) {
  const crossesX = (line, z0, z1) => {
    if ((fx - line) * (tx - line) >= 0) return true;
    const zAt = (x) => fz + (tz - fz) * Math.max(0, Math.min(1, (x - fx) / (tx - fx)));
    const z = zAt(line);
    // A steep run can cross the line inside the gap and still clip a post at one face of the wall.
    return z < z0 || z > z1 || map.ways.some((way) => way.x === line && isOpen(walls, way) && linedUp(way, z)
      && [-map.depth, map.depth].every((face) => Math.abs(zAt(line + face) - way.z) < way.half - BOX_SKIRT));
  };
  if (!crossesX(-map.partitionX, -Infinity, Infinity) || !crossesX(map.partitionX, -Infinity, Infinity)) return false;
  return map.boxes.every((box) => {
    if (!crossesX(box.line, box.z0, box.z1)) return false;
    const cx = box.partition + box.out * box.hx / 2;
    if ([box.z0, box.z1].some((z) => inWay(cx, z, box.hx / 2, map.depth, fx, fz, tx, tz))) return false;
    return true;
  });
}

const cost = [], into = [], first = [], at = [], done = [];
/**
 * Cheapest chain of ways from one room to another, over open gaps while there are any. Returns the index of
 * the first way to take, and leaves the whole length in `chain.length`: SHUT_COST or more when a shut gap is on it.
 */
const chain = { length: 0 };
function firstWay(map, walls, from, to, fx, fz, tx, tz) {
  const { ways } = map;
  // Where the straight line would cross each gap's wall, held inside the gap.
  for (let i = 0; i < ways.length; i++) {
    const t = tx === fx ? 0 : Math.max(0, Math.min(1, (ways[i].x - fx) / (tx - fx)));
    at[i] = aimInside(ways[i], fz + (tz - fz) * t);
    cost[i] = Infinity;
    done[i] = false;
  }
  const reach = (i, room, leg, ax, az, before, start) => {
    const way = ways[i];
    const dir = way.west === room ? 1 : -1;
    const length = before + leg(map, room, ax, az, way.x - dir * ROUTE_STAGE, at[i]) + 2 * ROUTE_STAGE
      + (isOpen(walls, way) ? 0 : SHUT_COST);
    if (length < cost[i]) { cost[i] = length; into[i] = dir > 0 ? way.east : way.west; first[i] = start; }
  };
  for (let i = 0; i < ways.length; i++) if (ways[i].west === from || ways[i].east === from) reach(i, from, legLength, fx, fz, 0, i);
  let best = -1;
  chain.length = Infinity;
  for (;;) {
    let k = -1;
    for (let i = 0; i < ways.length; i++) if (!done[i] && cost[i] < (k < 0 ? Infinity : cost[k])) k = i;
    if (k < 0 || cost[k] >= chain.length) return best;
    done[k] = true;
    const room = into[k];
    const x = ways[k].x + (ways[k].east === room ? 1 : -1) * ROUTE_STAGE;
    if (room === to) {
      const length = cost[k] + legLength(map, room, x, at[k], tx, tz);
      if (length < chain.length) { chain.length = length; best = first[k]; }
    }
    for (let i = 0; i < ways.length; i++) {
      if (!done[i] && (ways[i].west === room || ways[i].east === room)) reach(i, room, boxLeg, x, at[k], cost[k], first[k]);
    }
  }
}

/**
 * Write the next point to fly to from (fx, fz) toward (tx, tz) into `out`, or return false to fly straight.
 * Never a point past a shut gap: with no open way through, a ship waits in front of the first shut gap on
 * its shortest way.
 */
export function foundryRoomRoute(map, walls, fx, fz, tx, tz, out) {
  const from = foundryRoomAt(map, fx, fz);
  const to = foundryRoomAt(map, tx, tz);
  let x = tx, z = tz;
  if (from !== to) {
    if (threads(map, walls, fx, fz, tx, tz)) return false;
    const i = firstWay(map, walls, from, to, fx, fz, tx, tz);
    if (i < 0) return false;
    const way = map.ways[i];
    const dir = way.west === from ? 1 : -1;
    // Lined up with an open gap: fly through it. Otherwise line up on the near side first.
    if (isOpen(walls, way) && linedUp(way, fz)) {
      out.x = way.x + dir * ROUTE_STAGE;
      out.z = fz;
      return true;
    }
    x = way.x - dir * ROUTE_STAGE;
    z = at[i];
  }
  legLength(map, from, fx, fz, x, z);
  if (from === to && !turn.on) return false;
  out.x = turn.on ? turn.x : x;
  out.z = turn.on ? turn.z : z;
  return true;
}

/** True when nothing on this map stands between two points: a ship can fly straight, machines aside. */
export function foundryRoomClear(map, walls, fx, fz, tx, tz) {
  const room = foundryRoomAt(map, fx, fz);
  if (room !== foundryRoomAt(map, tx, tz)) return threads(map, walls, fx, fz, tx, tz);
  legLength(map, room, fx, fz, tx, tz);
  return !turn.on;
}

/** True when a ship can fly from one point to the other without a wall being opened. */
export function foundryRoomsJoined(map, walls, fx, fz, tx, tz) {
  const from = foundryRoomAt(map, fx, fz);
  const to = foundryRoomAt(map, tx, tz);
  return from === to || (firstWay(map, walls, from, to, fx, fz, tx, tz) >= 0 && chain.length < SHUT_COST);
}
