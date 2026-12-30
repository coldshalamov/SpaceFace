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
/** Room to leave beside a machine on the way round a box: a Bruiser is 20 across the beam. */
const MACHINE_SKIRT = 24;
/** Between two turning points, so a ship a little off one of them still sees the next. */
const TURN_SKIRT = 28;
/** A turn is in sight past a machine that touches the box by this much, so it is seen from right beside the box's wall. */
const SIGHT_SKIRT = 12;
/** What a machine in the way adds to a ship's run to a turn: another turn it can see is taken even if it is this much longer. */
const MACHINE_COST = 400;
/** Machines this near a box can matter on the way round it. */
const BOX_NEAR = 260;
/** No ship goes between a box and a machine this close to it: they are one obstacle. */
const BOX_JOINED = 40;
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
 * Cook the map once. A box is { id, room, partition, line, z0, z1, turns }: the room it stands in, the partition
 * it is built against, the x of the wall with its way in, the centre lines of its low and high walls, and the
 * points a ship turns at on its way round. A ship flies straight from one turn to any other that is clear of
 * the box and the machines beside it. `ways` are { id, x, z, half, lineUp }, every gap a ship can fly through
 * and how far before it a ship lines up. `machines` are the fixed pieces.
 */
export function planFoundryRooms({ partitionX, boxes, ways, machines, depth }) {
  const map = { partitionX, depth, boxes: boxes.map((row) => {
    const box = { ...row, out: Math.sign(row.line - row.partition), hx: Math.abs(row.line - row.partition) + depth,
      cz: (row.z0 + row.z1) / 2, hz: (row.z1 - row.z0) / 2 + depth };
    const gap = ({ local, halfX, halfZ }) => Math.max(Math.abs(local.x - box.partition) - halfX - box.hx, Math.abs(local.z - box.cz) - halfZ - box.hz);
    const beside = machines.filter((m) => (m.local.x - box.partition) * box.out > 0 && gap(m) < BOX_NEAR);
    box.machines = beside.map(({ local, halfX, halfZ }) => ({ x: local.x, z: local.z, halfX, halfZ }));
    box.joined = box.machines.filter((_, i) => gap(beside[i]) < BOX_JOINED);
    // The length of the way between every two turns.
    box.lengths = box.turns.map((a) => box.turns.map((b) => (
      boxInWay(box, a.x, a.z, b.x, b.z) || machineInWay(box.machines, a.x, a.z, b.x, b.z, TURN_SKIRT) ? Infinity : Math.hypot(b.x - a.x, b.z - a.z))));
    for (const via of box.lengths.keys()) for (const row of box.lengths) for (const to of row.keys()) row[to] = Math.min(row[to], row[via] + box.lengths[via][to]);
    return box;
  }) };
  map.ways = ways.map((way) => ({ lineUp: ROUTE_STAGE, ...way, west: foundryRoomAt(map, way.x - 1, way.z), east: foundryRoomAt(map, way.x + 1, way.z) }));
  return deepFreeze(map);
}

/** True when steel this size stands between two points, with room to skim it unless one of them is already closer. */
function inWay(cx, cz, hx, hz, ax, az, bx, bz, room = BOX_SKIRT) {
  const x = ax - cx, z = az - cz, tx = bx - cx, tz = bz - cz;
  const skirt = Math.min(room, Math.max(Math.abs(x) - hx, Math.abs(z) - hz), Math.max(Math.abs(tx) - hx, Math.abs(tz) - hz));
  return skirt >= 0 && foundryBoxBlocks(x, z, tx, tz, hx + skirt, hz + skirt);
}
/** The box reaches to its partition, so it is measured mirrored across it: both its real corners are outside. */
const boxInWay = (box, ax, az, bx, bz) => inWay(box.partition, box.cz, box.hx, box.hz, ax, az, bx, bz);
const machineInWay = (rows, ax, az, bx, bz, room) => {
  for (const m of rows) if (inWay(m.x, m.z, m.halfX, m.halfZ, ax, az, bx, bz, room)) return true;
  return false;
};

/** True when the box is in the way, or a machine that stands so close to it that the two are one obstacle. */
const blocked = (box, ax, az, bx, bz, room = MACHINE_SKIRT) => boxInWay(box, ax, az, bx, bz) || machineInWay(box.joined, ax, az, bx, bz, room);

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
  if (off <= 0) return false;
  // From beside the opening, the run must still be clear of the wall where it passes the post. Measured there
  // and not at the ship, so that the answer stays the same all along the run.
  const past = Math.abs(az - way.z) - way.half;
  if (past >= 0 && off + ((bx - face) * side - off) * past / Math.abs(bz - az) < BOX_SKIRT) return false;
  // A point right by a post can be come at no wider than it stands.
  return Math.abs(bz + (az - bz) * (face - bx) / (ax - bx) - way.z) < Math.max(way.half - BOX_SKIRT, Math.abs(bz - way.z) + 1);
}

const turn = { on: false, x: 0, z: 0 };
/**
 * Length of the way from a to b inside one room, round the box if it is between them. Leaves the first point to
 * turn at in `turn`. With `joined` the machines that touch a box count as part of it: true on the way to a gap.
 * On the way to a pilot in the same room it is false, so that a machine alone never counts as a wall between them.
 */
function legLength(map, room, ax, az, bx, bz, joined = true) {
  // Between the posts of a gap: come clear of them before turning, or square up to them before going in.
  const leaving = postsAt(map, room, ax, az);
  const entering = postsAt(map, room, bx, bz);
  if (leaving && leaving !== entering) {
    const x = leaving.x + sideOf(leaving, room) * (map.depth + BOX_SKIRT);
    const length = Math.abs(x - ax) + legLength(map, room, x, az, bx, bz, joined);
    turn.on = true;
    turn.x = x;
    turn.z = az;
    return length;
  }
  if (entering && !leaving && !squareTo(entering, sideOf(entering, room), map.depth, ax, az, bx, bz)) {
    const x = entering.x + sideOf(entering, room) * (map.depth + BOX_SKIRT);
    const length = legLength(map, room, ax, az, x, bz, joined) + Math.abs(bx - x);
    if (!turn.on) { turn.on = true; turn.x = x; turn.z = bz; }
    return length;
  }
  return boxLeg(map, room, ax, az, bx, bz, joined);
}

const fromA = [], toB = [];
/** How far each of a box's turns is in a straight run. From the crack between the box and a machine, clear of the box alone. */
function seenFrom(box, x, z, out) {
  for (const inTheWay of [blocked, boxInWay]) {
    let any = false;
    for (let i = 0; i < box.turns.length; i++) {
      const at = box.turns[i];
      out[i] = inTheWay(box, x, z, at.x, at.z, SIGHT_SKIRT) ? Infinity : Math.hypot(at.x - x, at.z - z);
      any ||= out[i] < Infinity;
    }
    if (any) return;
  }
}

/** The same for two points clear of every gap's posts. */
function boxLeg(map, room, ax, az, bx, bz, joined = true) {
  turn.on = false;
  let box = null;
  for (const row of map.boxes) {
    if (row.room === room && (joined ? blocked : boxInWay)(row, ax, az, bx, bz)) { box = row; break; }
  }
  if (!box) return Math.hypot(bx - ax, bz - az);
  // The length leaves loose machines out, or it would jump as a ship moves and send it back and forth between two ways.
  const { turns, lengths } = box;
  seenFrom(box, ax, az, fromA);
  seenFrom(box, bx, bz, toB);
  let best = Infinity, least = Infinity, first = -1, firstRun = 0;
  for (let i = 0; i < turns.length; i++) {
    const { x, z } = turns[i];
    const run = fromA[i];
    if (run === Infinity) continue;
    const extra = machineInWay(box.machines, ax, az, x, z, MACHINE_SKIRT) ? MACHINE_COST : 0;
    for (let j = 0; j < turns.length; j++) {
      const length = run + lengths[i][j] + toB[j];
      if (length < best) best = length;
      // Of two turns in one line the further, or a ship that stands on the near one would stay there.
      const cost = length + extra;
      if (cost < least - 1e-6 || (cost < least + 1e-6 && run > firstRun)) { least = cost; first = i; firstRun = run; }
    }
  }
  if (first >= 0) { turn.on = true; turn.x = turns[first].x; turn.z = turns[first].z; }
  return best < Infinity ? best : Math.hypot(bx - ax, bz - az);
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
    const length = before + leg(map, room, ax, az, way.x - dir * way.lineUp, at[i]) + 2 * way.lineUp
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
    const x = ways[k].x + (ways[k].east === room ? 1 : -1) * ways[k].lineUp;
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
    x = way.x - dir * way.lineUp;
    z = at[i];
  }
  legLength(map, from, fx, fz, x, z, from !== to);
  if (from === to && !turn.on) return false;
  out.x = turn.on ? turn.x : x;
  out.z = turn.on ? turn.z : z;
  return true;
}

/** True when nothing on this map stands between two points: a ship can fly straight, machines aside. */
export function foundryRoomClear(map, walls, fx, fz, tx, tz) {
  const room = foundryRoomAt(map, fx, fz);
  if (room !== foundryRoomAt(map, tx, tz)) return threads(map, walls, fx, fz, tx, tz);
  legLength(map, room, fx, fz, tx, tz, false);
  return !turn.on;
}

/** True when a ship can fly from one point to the other without a wall being opened. */
export function foundryRoomsJoined(map, walls, fx, fz, tx, tz) {
  const from = foundryRoomAt(map, fx, fz);
  const to = foundryRoomAt(map, tx, tz);
  return from === to || (firstWay(map, walls, from, to, fx, fz, tx, tz) >= 0 && chain.length < SHUT_COST);
}
