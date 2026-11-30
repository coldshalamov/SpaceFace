// FOUNDRY-HALL-1 — round one's gate: the pack comes through a door the pilot can see.
//
// Round one is lifted into the gatehouse bay beside the start pocket (swarmSafety seats it
// there). The set spins the door's lamps up and grinds it open; then the pack moves out and
// holds just inside the room, facing the pilot, until the pilot acts (the Swarm calm: no harm
// lands before the first act) or the opening's twenty-second ceiling passes. Pure rule on the
// sim clock and entity ids: no RNG, no wall time. The pack brain asks it each think; the hold
// fields on entity.data are written here and nowhere else.

import {
  FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S, foundryGatehouseBay, foundryHallContains, foundryHallFieldSpot,
  foundryHallOnFreightStrip, foundryHallOnPartition,
} from '../data/foundryHall.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { swarmPilotHasActed } from './swarmSafety.js';

/** Lamps spin up, then the leaves grind open; the pack moves once the door stands open. */
export { FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S };
export const FOUNDRY_GATE_OPEN_S = FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S + 0.3;
/** The opening's ceiling: past it the pack comes regardless (PRI-11a's twenty seconds). */
export const FOUNDRY_GATE_HOLD_MAX_S = 20;
/** How far inside the room the pack holds, fanned across the door mouth. */
export const FOUNDRY_GATE_HOLD_WU = 95;

const GOLDEN = 0.6180339887498949;

/**
 * Where a round-one gatehouse hull should be while the room waits for the pilot. Writes `out`
 * and returns true while it holds (in the bay until the door stands open, then just inside the
 * room); returns false once it is free, or if it never came through the gate.
 */
export function foundryGateHold(state, entity, out) {
  const data = entity && entity.data;
  if (!data || data.foundryGateDone === true || !entity.pos || !out) return false;
  const run = state && state.run;
  if (!run || run.wave !== 1 || run.phase !== 'active') {
    if (data.foundryGateFrom != null) data.foundryGateDone = true;
    return false;
  }
  const hall = activeFoundryHall(state);
  const door = hall && hall.gateDoor;
  if (!door) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  if (data.foundryGateFrom == null) {
    if (!foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0)) {
      data.foundryGateDone = true;
      return false;
    }
    data.foundryGateFrom = now;
    data.foundryGateSeatX = entity.pos.x;
    data.foundryGateSeatZ = entity.pos.z;
  }
  const held = now - data.foundryGateFrom;
  if (held >= FOUNDRY_GATE_HOLD_MAX_S || (held >= FOUNDRY_GATE_OPEN_S && swarmPilotHasActed(state))) {
    data.foundryGateDone = true;
    return false;
  }
  if (held < FOUNDRY_GATE_OPEN_S) {
    out.x = data.foundryGateSeatX;
    out.z = data.foundryGateSeatZ;
    return true;
  }
  const lane = ((((Number(entity.id) || 0) * GOLDEN) % 1) * 2 - 1) * (door.halfWidth + 40);
  out.x = door.pos.x + door.normal.x * FOUNDRY_GATE_HOLD_WU + door.along.x * lane;
  out.z = door.pos.z + door.normal.z * FOUNDRY_GATE_HOLD_WU + door.along.z * lane;
  return true;
}

// ---- the capital's leg: the boss comes to the pilot ----------------------------------------------
//
// Lead (2026-11-30): a round's capital boss holds its broadside where its score parks it; in an
// open arena it is seated ~250-300 WU off the pilot. In the level it arrives through the door
// nearest the pilot (the gatehouse, when the pilot is near the start pocket), then flies a short
// leg to a seat on open floor ~275 WU from the pilot and holds there; if the pilot drifts past
// ~600 WU for 8 s it re-seats toward the pilot along open floor (the partition gaps, never through
// a machine). The tactical AI's maneuver port flies the leg (src/ai/levelTransit.js); between legs
// the boss's own score owns it.
export const FOUNDRY_CAPITAL_SEAT_WU = 275;
export const FOUNDRY_CAPITAL_RESEAT_WU = 600;
export const FOUNDRY_CAPITAL_RESEAT_S = 8;
/** While no seat is reachable yet, the boss looks again this often (s). */
export const FOUNDRY_CAPITAL_RETRY_S = 1;
const CAPITAL_ARRIVE_WU = 30;
const CAPITAL_WAYPOINT_WU = 60;
const SEAT_RINGS = Object.freeze([FOUNDRY_CAPITAL_SEAT_WU, 340, 420]);
const SEAT_ANGLES = 16;
const CAPITAL_BOXES = new WeakMap();

function machineBoxes(hall) {
  let boxes = CAPITAL_BOXES.get(hall);
  if (!boxes) {
    boxes = hall.solids
      .filter((piece) => piece.hallPiece === 'obstacle' || piece.hallPiece === 'gatehouse')
      .map((piece) => ({ x: piece.pos.x, z: piece.pos.z, hx: piece.halfX, hz: piece.halfZ }));
    CAPITAL_BOXES.set(hall, boxes);
  }
  return boxes;
}

function onMachine(boxes, x, z, pad) {
  for (const b of boxes) {
    if (Math.abs(x - b.x) <= b.hx + pad && Math.abs(z - b.z) <= b.hz + pad) return true;
  }
  return false;
}

// Open-floor navigation for the capital's legs: one Dijkstra flood over a coarse grid of the level
// (80-WU cells; a cell is open when a hull of the capital's radius fits there clear of every wall,
// partition, machine and the freight strip), from the boss, never through the pilot's own disc.
// The seat is the reachable ring spot with the shortest path; the path is pulled taut into a few
// waypoints. Deterministic (index order breaks ties), runs only when a leg is chosen.
const NAV_CELL = 80;

function navGrid(hall, boxes, r, pilot, avoidPad) {
  const nx = Math.floor((2 * hall.halfX) / NAV_CELL);
  const nz = Math.floor((2 * hall.halfZ) / NAV_CELL);
  const open = new Uint8Array(nx * nz);
  const avoid = r + avoidPad; // the leg never sweeps across the pilot
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = hall.at.x - hall.halfX + (i + 0.5) * NAV_CELL;
      const z = hall.at.z - hall.halfZ + (j + 0.5) * NAV_CELL;
      if (!foundryHallContains(hall, x, z, r, 8)) continue;
      if (foundryHallOnPartition(hall, x, z, r + 6) || foundryHallOnFreightStrip(hall, z, r)) continue;
      if (onMachine(boxes, x, z, r + 6)) continue;
      if (Math.hypot(x - pilot.pos.x, z - pilot.pos.z) < avoid) continue;
      open[j * nx + i] = 1;
    }
  }
  return { nx, nz, open };
}

function cellOf(hall, grid, x, z) {
  const i = Math.max(0, Math.min(grid.nx - 1, Math.floor((x - (hall.at.x - hall.halfX)) / NAV_CELL)));
  const j = Math.max(0, Math.min(grid.nz - 1, Math.floor((z - (hall.at.z - hall.halfZ)) / NAV_CELL)));
  return j * grid.nx + i;
}

function cellCentre(hall, grid, c, out) {
  out.x = hall.at.x - hall.halfX + ((c % grid.nx) + 0.5) * NAV_CELL;
  out.z = hall.at.z - hall.halfZ + (Math.floor(c / grid.nx) + 0.5) * NAV_CELL;
  return out;
}

/** Dijkstra flood from cell `src` (binary heap); returns { dist, prev }. */
function navFlood(grid, src) {
  const n = grid.nx * grid.nz;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = [];
  const push = (c, d) => {
    heap.push([d, c]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] < heap[k][0] || (heap[p][0] === heap[k][0] && heap[p][1] <= heap[k][1])) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && (heap[l][0] < heap[m][0] || (heap[l][0] === heap[m][0] && heap[l][1] < heap[m][1]))) m = l;
        if (r < heap.length && (heap[r][0] < heap[m][0] || (heap[r][0] === heap[m][0] && heap[r][1] < heap[m][1]))) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  dist[src] = 0;
  push(src, 0);
  const { nx, nz, open } = grid;
  while (heap.length > 0) {
    const [d, c] = pop();
    if (d > dist[c]) continue;
    const ci = c % nx;
    const cj = Math.floor(c / nx);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const nc = j * nx + i;
        if (!open[nc]) continue;
        // No corner cutting past a blocked cell.
        if (di && dj && (!open[cj * nx + i] || !open[j * nx + ci])) continue;
        const nd = d + (di && dj ? 1.4142135623730951 : 1);
        if (nd < dist[nc]) { dist[nc] = nd; prev[nc] = c; push(nc, nd); }
      }
    }
  }
  return { dist, prev };
}

function segmentOpen(hall, grid, ax, az, bx, bz) {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / (NAV_CELL * 0.5)));
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    if (!grid.open[cellOf(hall, grid, ax + (bx - ax) * t, az + (bz - az) * t)]) return false;
  }
  return true;
}

// The pilot's disc the leg keeps clear of: wide first; if the pilot sits so close to the boss (or
// its door) that the wide disc walls it in, a tight one so the leg still finds open floor.
const PILOT_AVOID_PADS = [100, 30];

function chooseCapitalSeat(hall, entity, pilot, leg) {
  for (const pad of PILOT_AVOID_PADS) {
    if (chooseCapitalSeatWith(hall, entity, pilot, leg, pad)) return true;
  }
  return false;
}

/**
 * The leg out of the gatehouse when no seat can be found yet: straight through the door into the
 * room's mouth, so the boss is never left in the bay behind a closing door. Returns false when the
 * boss is not in the bay.
 */
function gateExitLeg(hall, entity, leg) {
  const door = hall.gateDoor;
  if (!door || !foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0)) return false;
  const r = Math.max(10, Number(entity.radius) || 40);
  const mouth = { x: door.pos.x + door.normal.x * (r + 40), z: door.pos.z + door.normal.z * (r + 40) };
  const out = { x: door.pos.x + door.normal.x * (r + 140), z: door.pos.z + door.normal.z * (r + 140) };
  leg.x = out.x;
  leg.z = out.z;
  leg.path = [mouth, out];
  leg.step = 0;
  return true;
}

function chooseCapitalSeatWith(hall, entity, pilot, leg, avoidPad) {
  const r = Math.max(10, Number(entity.radius) || 40);
  const boxes = machineBoxes(hall);
  const grid = navGrid(hall, boxes, r, pilot, avoidPad);
  // A boss lifted into the gatehouse bay starts its path at the door's mouth (the bay's own cells
  // are walled in); anywhere else it starts where it is.
  const door = hall.gateDoor;
  const inBay = door && foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0);
  const startX = inBay ? door.pos.x + door.normal.x * (r + 40) : entity.pos.x;
  const startZ = inBay ? door.pos.z + door.normal.z * (r + 40) : entity.pos.z;
  const src = cellOf(hall, grid, startX, startZ);
  grid.open[src] = 1;
  const { dist, prev } = navFlood(grid, src);
  let best = -1;
  let bestSeat = null;
  for (const ring of SEAT_RINGS) {
    let bestD = Infinity;
    for (let k = 0; k < SEAT_ANGLES; k++) {
      const a = (k / SEAT_ANGLES) * Math.PI * 2;
      const x = pilot.pos.x + Math.cos(a) * ring;
      const z = pilot.pos.z + Math.sin(a) * ring;
      if (!foundryHallFieldSpot(hall, x, z, r) || onMachine(boxes, x, z, r + 20)) continue;
      const c = cellOf(hall, grid, x, z);
      if (!grid.open[c] || !(dist[c] < bestD)) continue;
      bestD = dist[c];
      best = c;
      bestSeat = { x, z };
    }
    if (best >= 0) break;
  }
  if (best < 0) return false;
  // The cell path back to the boss, then pulled taut into a few waypoints.
  const cells = [];
  for (let c = best; c >= 0 && c !== src; c = prev[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map((c) => cellCentre(hall, grid, c, { x: 0, z: 0 }));
  pts.push(bestSeat);
  const path = inBay ? [{ x: startX, z: startZ }] : [];
  let fromX = startX;
  let fromZ = startZ;
  let i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !segmentOpen(hall, grid, fromX, fromZ, pts[j].x, pts[j].z)) j--;
    path.push(pts[j]);
    fromX = pts[j].x;
    fromZ = pts[j].z;
    i = j + 1;
  }
  leg.x = bestSeat.x;
  leg.z = bestSeat.z;
  leg.path = path;
  leg.step = 0;
  return true;
}

/**
 * Where a capital boss in the level should fly now. Writes `out` and returns true while it is on
 * a leg (or waiting in the gatehouse bay for its door); false while it holds its seat and its
 * score owns it. The leg state lives on entity.data.foundryCapitalLeg (written only here).
 */
export function foundryCapitalSeat(state, entity, out) {
  const data = entity && entity.data;
  if (!data || data.missionTag !== 'capital_boss' || !entity.pos || !out) return false;
  const hall = activeFoundryHall(state);
  if (!hall) return false;
  const pilot = state.entities && state.entities.get(state.playerId);
  if (!pilot || pilot.alive === false || !pilot.pos) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  let leg = data.foundryCapitalLeg;
  if (!leg) {
    const inBay = foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0);
    leg = data.foundryCapitalLeg = {
      phase: 'seek', x: entity.pos.x, z: entity.pos.z, path: null, step: 0,
      waitUntil: inBay ? now + FOUNDRY_GATE_OPEN_S : now, farSince: null, seated: true, retryAt: 0,
    };
    if (!chooseCapitalSeat(hall, entity, pilot, leg)) {
      // No seat reachable yet (the pilot is crowding the door, say): come out of the bay anyway
      // and keep looking each second until a seat opens.
      leg.seated = false;
      leg.retryAt = now + FOUNDRY_CAPITAL_RETRY_S;
      if (!gateExitLeg(hall, entity, leg)) leg.phase = 'held';
    }
  }
  if (now < leg.waitUntil) {
    out.x = entity.pos.x;
    out.z = entity.pos.z;
    out.speed = 0;
    return true;
  }
  if (!leg.seated && now >= leg.retryAt) {
    leg.retryAt = now + FOUNDRY_CAPITAL_RETRY_S;
    if (chooseCapitalSeat(hall, entity, pilot, leg)) {
      leg.seated = true;
      leg.phase = 'seek';
      leg.farSince = null;
    } else if (leg.phase === 'held' && gateExitLeg(hall, entity, leg)) {
      leg.phase = 'seek';
    }
  }
  if (leg.phase === 'held') {
    const pd = Math.hypot(entity.pos.x - pilot.pos.x, entity.pos.z - pilot.pos.z);
    if (pd > FOUNDRY_CAPITAL_RESEAT_WU) {
      if (leg.farSince == null) leg.farSince = now;
      if (now - leg.farSince >= FOUNDRY_CAPITAL_RESEAT_S && chooseCapitalSeat(hall, entity, pilot, leg)) {
        leg.phase = 'seek';
        leg.seated = true;
        leg.farSince = null;
      }
    } else {
      leg.farSince = null;
    }
    if (leg.phase === 'held') return false;
  }
  if (Math.hypot(leg.x - entity.pos.x, leg.z - entity.pos.z) <= CAPITAL_ARRIVE_WU) {
    leg.phase = 'held';
    leg.farSince = null;
    return false;
  }
  const path = leg.path || [];
  while (leg.step < path.length - 1
    && Math.hypot(path[leg.step].x - entity.pos.x, path[leg.step].z - entity.pos.z) <= CAPITAL_WAYPOINT_WU) leg.step++;
  const next = path[leg.step] || leg;
  out.x = next.x;
  out.z = next.z;
  // Heavy and deliberate: the leg slows right down while it passes the pilot.
  const pd = Math.hypot(entity.pos.x - pilot.pos.x, entity.pos.z - pilot.pos.z);
  const r = Math.max(10, Number(entity.radius) || 40);
  out.speed = Math.max(18, Math.min(110, (pd - r - 90) * 0.45));
  return true;
}
