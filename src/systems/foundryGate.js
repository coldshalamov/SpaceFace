// FOUNDRY-HALL-1 — round one's gate: the pack comes through a door the pilot can see.
//
// Round one is lifted into the gatehouse bay beside the start pocket (swarmSafety seats it
// there). The set spins the door's lamps up and grinds it open; then the pack moves out and
// waits round the spilled crate, facing the pilot, until the pilot picks the fight, flies off or lets
// FOUNDRY_GATE_HOLD_MAX_S go by. Pure rule on the sim clock and entity ids: no RNG, no wall time. The
// pack brain asks it each think; the hold fields on entity.data are written here and nowhere else.

import {
  FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S, foundryGatehouseBay, foundryHallContains, foundryHallFieldSpot,
  foundryHallOnFreightStrip, foundryHallOnPartition, foundryPilotGateStroke, FOUNDRY_START_PRESS_ID,
} from '../data/foundryHall.js';
import { capitalBossOrder } from '../ai/capitalBossOrders.js';
import { queryVersion } from '../core/entityQuery.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { swarmPilotHasEngaged } from './swarmSafety.js';

/** Lamps spin up, then the leaves grind open; the pack moves once the door stands open. */
export { FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S };
export const FOUNDRY_GATE_OPEN_S = FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S + 0.3;
/** The three wait round the crate this long after their door's clock starts, then dive whatever the pilot does (s). */
export const FOUNDRY_GATE_HOLD_MAX_S = 6.5;
/** A pilot this far from the start court has left them behind: they follow. */
const FOUNDRY_GATE_LEFT_WU = 200;
/** How far inside the room a hull with no opening lane holds. */
const FOUNDRY_GATE_HOLD_WU = 95;

/**
 * CX-181 §6 — the door's own phase receipts, at the timing the hold already uses. `lamp` when
 * the warning starts, `grind` when the leaves move, `open` when they seat. One emit per phase
 * per pack (see emitFoundryGateCues), never a per-tick stream.
 */
export const FOUNDRY_GATE_CUE_PHASES = Object.freeze([
  Object.freeze({ phase: 'lamp', at: 0 }),
  Object.freeze({ phase: 'grind', at: FOUNDRY_GATE_LAMP_S }),
  Object.freeze({ phase: 'open', at: FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S }),
]);
// Keyed on the state: state.run is a new object after every spawn and every kill.
// Again keeps that object and restarts its clock, so a clock behind `at` is a new run's door.
const GATE_CUES = new WeakMap(); // state -> { wave, from, next, at }: the door clock last heard
/** A pack this close behind the last one comes through a door that is still open, and is not rung in (s). */
const GATE_REST_S = 8;

/**
 * Fire each crossed door phase once for a pack, on its door clock (`from`). A hitch that skips a
 * threshold still fires every phase in order, so the ear never loses the middle of the reveal.
 */
function emitFoundryGateCues(state, door, from, held, bus) {
  if (!bus || typeof bus.emit !== 'function') return;
  const { wave } = state.run;
  let heard = GATE_CUES.get(state);
  if (heard?.wave !== wave || state.simTime < heard.at || from < heard.from || from - heard.from >= GATE_REST_S) {
    GATE_CUES.set(state, heard = { wave, from, next: 0, at: 0 });
  }
  heard.at = state.simTime;
  if (from !== heard.from) return;
  while (heard.next < FOUNDRY_GATE_CUE_PHASES.length && held >= FOUNDRY_GATE_CUE_PHASES[heard.next].at) {
    const { phase } = FOUNDRY_GATE_CUE_PHASES[heard.next++];
    bus.emit('foundry:gate', { phase, x: door.pos.x, z: door.pos.z });
  }
}

// ---- LOOK-6: the start press is heard ------------------------------------------------------------
//
// The presses are the room's weapons; the ear learns it from the machine itself. Each crusher toy
// that stands for a press (`pressId`: the start press, and the round crusher when present) speaks
// on its own phase edges — a hydraulic hiss as the warning starts, a clang and thump on the drop,
// nothing on the calm. The room owner computes the phase from the same pure clock its crusher
// bites on (crusherPhase, including the R13-6 trap origin and short tell) and hands it here each
// tick. The `audio:` prefix keeps the cue out of the behaviour-lock event hash, and the latch is
// a module WeakMap keyed by the toy record, never hashed or saved state. No RNG, no wall time.

export const FOUNDRY_PRESS_CUE_EVENT = 'audio:foundryPress';
const PRESS_CUE_ORDER = Object.freeze(['warning', 'surge', 'calm']);
const PRESS_CUE_LATCH = new WeakMap(); // crusher toy -> the last phase it announced

/**
 * Announce one press phase edge. `phase` is the crusher's current phase ('warning'|'surge'|
 * 'calm'). The first sight of a press in calm says nothing (a quiet machine is not news); after
 * that every change of phase emits exactly once, and a hitch that skipped a phase still fires the
 * skipped one first, in cycle order, so the drop is never heard without its warning.
 */
export function emitFoundryPressCues(toy, phase, bus) {
  if (!toy || toy.pressId == null || !bus || typeof bus.emit !== 'function') return;
  const to = PRESS_CUE_ORDER.indexOf(phase);
  if (to < 0) return;
  const last = PRESS_CUE_LATCH.get(toy);
  if (last === phase) return;
  PRESS_CUE_LATCH.set(toy, phase);
  if (last === undefined && phase === 'calm') return;
  const at = toy.anvil && Number.isFinite(toy.anvil.x) && Number.isFinite(toy.anvil.z) ? toy.anvil : toy.pos;
  const x = at && Number.isFinite(at.x) ? at.x : 0;
  const z = at && Number.isFinite(at.z) ? at.z : 0;
  const id = String(toy.pressId);
  if (last !== undefined) {
    const from = PRESS_CUE_ORDER.indexOf(last);
    for (let k = (from + 1) % PRESS_CUE_ORDER.length; k !== to; k = (k + 1) % PRESS_CUE_ORDER.length) {
      bus.emit(FOUNDRY_PRESS_CUE_EVENT, { id, phase: PRESS_CUE_ORDER[k], x, z, shop: toy.shop === true });
    }
  }
  bus.emit(FOUNDRY_PRESS_CUE_EVENT, { id, phase, x, z, shop: toy.shop === true });
}

/**
 * Where round one's three Wasps wait, off the pilot's start: fixed places round the spilled crate,
 * inside its first swing and clear of the opening rocks. The far side of the start stays open.
 */
export const FOUNDRY_OPENING_LANES = Object.freeze([
  Object.freeze({ x: -84, z: 33 }), Object.freeze({ x: -60, z: -24 }), Object.freeze({ x: -87, z: -59 }),
]);

// Once all three lanes are taken, only a change of ships can leave one free.
const fullOpeningLanes = new WeakMap();

/** The free opening lane nearest this hull's seat in the bay; -1 when all are taken. */
function freeOpeningLane(state, hall, entity) {
  const ships = queryVersion(state, 'type:ship');
  if (ships >= 0 && fullOpeningLanes.get(state.entityIndex) === ships) return -1;
  let best = -1;
  let bestOff = Infinity;
  for (let i = 0; i < FOUNDRY_OPENING_LANES.length; i++) {
    if (state.entityList.some((e) => e.alive !== false && e.type === 'ship' && e.data?.foundryGateLane === i)) continue;
    const off = Math.abs(hall.start.z + FOUNDRY_OPENING_LANES[i].z - entity.data.foundryGateSeatZ);
    if (off < bestOff) { best = i; bestOff = off; }
  }
  if (best < 0 && ships >= 0) fullOpeningLanes.set(state.entityIndex, ships);
  return best;
}

/**
 * When the shut door's clock started for a hull just lifted into the bay: now, or with the mates
 * already waiting there, so a pack fed in over two groups still bursts out as one. Null while
 * round three's lone Dart lives: it opens the door itself and its file follows it straight in.
 */
function gateClockFor(state, now, arrival) {
  let from = now;
  for (const e of state.entityList || []) {
    const data = e && e.alive !== false ? e.data : null;
    if (!data) continue;
    if (state.run.wave === 3 && data.dartLessonUntilTick > state.tick) return null;
    if (data.foundryGateDone !== true && Number.isFinite(data.foundryGateFrom)
        && data.foundryGateFrom <= from && now - data.foundryGateFrom < FOUNDRY_GATE_OPEN_S) {
      from = data.foundryGateFrom;
      if (data.foundryGateAdvanceS) arrival.foundryGateAdvanceS = data.foundryGateAdvanceS;
    }
  }
  return from;
}

/**
 * Where a gatehouse hull should be while its door is shut. Writes `out` and returns true while it
 * holds; returns false once it is free, or if it never came through the gate. In every round the
 * pack stands at its seats until the door is open, then bursts out together. Round one also waits
 * just inside the room for the pilot.
 *
 * `bus` is optional and only presentation hears it: the door's phase receipts (CX-181 §6)
 * are emitted here at the same clock the hold already runs, once per phase per pack.
 */
export function foundryGateHold(state, entity, out, bus = null) {
  const data = entity && entity.data;
  if (!data || data.foundryGateDone === true || !entity.pos || !out) return false;
  const run = state && state.run;
  if (!run || run.kind !== 'survival' || run.phase !== 'active') {
    if (data.foundryGateFrom != null) data.foundryGateDone = true;
    return false;
  }
  const hall = activeFoundryHall(state);
  const door = hall && hall.gateDoor;
  if (!door) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  if (data.foundryGateFrom == null) {
    const from = foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0) ? gateClockFor(state, now, data) : null;
    if (from == null) {
      data.foundryGateDone = true;
      return false;
    }
    data.foundryGateFrom = from;
    data.foundryGateSeatX = entity.pos.x;
    data.foundryGateSeatZ = entity.pos.z;
  }
  const age = now - data.foundryGateFrom;
  let held = age + (data.foundryGateAdvanceS || 0);
  const opening = run.wave === 1;
  const ship = (opening || held < FOUNDRY_GATE_OPEN_S) && state.entities?.get?.(state.playerId);
  if (held < FOUNDRY_GATE_OPEN_S && ship?.pos && ship.alive !== false) {
    const x = ship.pos.x - door.pos.x, z = ship.pos.z - door.pos.z;
    const stroke = foundryPilotGateStroke(x * door.normal.x + z * door.normal.z,
      x * door.along.x + z * door.along.z, ship.radius);
    if (stroke > 0) {
      // Once the interlock starts the motor, backing off cannot rewind it.
      // Keep the original pack time as the identity for its three sound cues.
      const minimum = stroke === 1 ? FOUNDRY_GATE_OPEN_S : FOUNDRY_GATE_LAMP_S + stroke * FOUNDRY_GATE_GRIND_S;
      if (minimum > held) {
        data.foundryGateAdvanceS = minimum - age;
        held = minimum;
      }
    }
  }
  emitFoundryGateCues(state, door, data.foundryGateFrom, held, bus);
  if (held < FOUNDRY_GATE_OPEN_S) {
    out.x = data.foundryGateSeatX;
    out.z = data.foundryGateSeatZ;
    return true;
  }
  const pilot = opening ? ship?.pos : null;
  if (!opening || data.ai?.swarmHunt === true || held >= FOUNDRY_GATE_HOLD_MAX_S || swarmPilotHasEngaged(state)
    || (pilot && Math.hypot(pilot.x - hall.start.x, pilot.z - hall.start.z) > FOUNDRY_GATE_LEFT_WU)) {
    data.foundryGateDone = true;
    return false;
  }
  // A waiting Wasp can take a fallen ship's place without starting a fresh hold.
  if (data.foundryGateLane == null || data.foundryGateLane < 0) data.foundryGateLane = freeOpeningLane(state, hall, entity);
  const lane = FOUNDRY_OPENING_LANES[data.foundryGateLane];
  out.x = lane ? hall.start.x + lane.x : door.pos.x + door.normal.x * FOUNDRY_GATE_HOLD_WU;
  out.z = lane ? hall.start.z + lane.z : door.pos.z + door.normal.z * FOUNDRY_GATE_HOLD_WU;
  return true;
}

/** The ship is still behind the shut door: nothing outside can take hold of it. */
export function behindShutGate(state, entity) {
  const data = entity?.data;
  return data?.foundryGateFrom != null && data.foundryGateDone !== true
    // The pack's extra launch delay is no shield once the shutters are clear.
    && state.simTime - data.foundryGateFrom + (data.foundryGateAdvanceS || 0)
      < FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S;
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
/** A capital that stays in contact this long without closing on its seat is wedged (s). */
const CAPITAL_STUCK_S = 2;
/** Contact is counted from this far outside the hull radius (the solver's rest gap). */
const CAPITAL_CONTACT_PAD = 4;
/** Back-off distance from the contacted surface, in hull radii, and the time allowed for it (s). */
const CAPITAL_BACKOFF_R = 1.5;
const CAPITAL_BACKOFF_S = 8;
const CAPITAL_BACKOFF_SPEED = 40;
/** A re-pick after a wedge refuses the seat it just failed, through the back-off and a beat after. */
const CAPITAL_SKIP_SEAT_S = 3;
const SEAT_RINGS = Object.freeze([FOUNDRY_CAPITAL_SEAT_WU, 340, 420]);
const SEAT_ANGLES = 16;
const CAPITAL_BOXES = new WeakMap();
const PRESS_APPROACHES = new WeakMap();
const horns = new WeakMap();

// The horn takes the pack's attention just long enough to turn them
// toward the opening. Their own steering and collision rules still apply.
export function hearWorksHorn(state, lead) {
  const hall = activeFoundryHall(state);
  if (hall && state.run?.wave === 4) horns.set(hall, { ...lead.pos, until: state.simTime + 1.25 });
}
const PRESS_APPROACH_SECONDS = 24;
/** Loose enough that a pack arrives together and nobody queues for one spot. */
const PRESS_APPROACH_ARRIVAL_WU = 40;
/** The way past the press is for a pilot who is there. One who has gone elsewhere is hunted. */
const PRESS_APPROACH_PILOT_WU = 420;
const PRESS_APPROACH_TURN_WU = 60;
const contactNormalScratch = { x: 0, z: 0 };
const backoffScratch = { x: 0, z: 0 };

// The hall is fixed except for breakCover, which removes one solid per breach, and the staged level's
// walls, which can swap one piece for another and count their changes in `version`.
// Rebuild both views together on the first query after either.
function hallBoxes(hall) {
  const cached = CAPITAL_BOXES.get(hall);
  if (cached && cached.version === hall.version && cached.solids.length === hall.solids.length) return cached;
  const boxes = { version: hall.version, solids: [], machines: [] };
  for (const piece of hall.solids) {
    let hx = Number(piece.halfX);
    let hz = Number(piece.halfZ);
    if (!Number.isFinite(hx) || !Number.isFinite(hz)) {
      const w = Number(piece.halfWidth) || Number(piece.radius) || 0;
      const d = Number(piece.halfDepth) || w;
      const alongX = !piece.normal || Math.abs(piece.normal.z) > 0.5;
      hx = alongX ? w : d;
      hz = alongX ? d : w;
    }
    const { x, z } = piece.pos;
    const box = { x, z, hx, hz, left: x - hx, right: x + hx, top: z - hz, bottom: z + hz };
    boxes.solids.push(box);
    if (piece.hallPiece === 'obstacle' || piece.hallPiece === 'gatehouse') boxes.machines.push(box);
  }
  CAPITAL_BOXES.set(hall, boxes);
  return boxes;
}

function onMachine(boxes, x, z, pad) {
  for (const b of boxes) {
    if (Math.abs(x - b.x) <= b.hx + pad && Math.abs(z - b.z) <= b.hz + pad) return true;
  }
  return false;
}

// ---- no free parking ---------------------------------------------------------------------------
//
// A pilot who stops between two machines sits where a ship circling outside has no line to him. A
// small ship with its gun ready then flies round to a place in the opening, and dives from there.
const PARKED_SPEED_WU_S = 60;
const PARK_CELL_WU = 16;
const PARK_HULL_WU = 14;
const PARK_LOOK_WU = 380;
const PARK_STANDS = 24;
/** A pilot with fewer open places round him than this is parked in a pocket. */
const PARK_OPEN_MIN = 17;
const POCKETS = new WeakMap();

/**
 * The openings round one square of floor: places to dive from, and the machine corners on the way to
 * them with the length still to fly. Null on open floor. A pure function of the hall and the square.
 */
function parkingPocket(hall, px, pz) {
  const boxes = hallBoxes(hall).solids;
  let cache = POCKETS.get(boxes);
  if (!cache) POCKETS.set(boxes, cache = { x: NaN, z: NaN, pocket: null });
  const x = Math.round(px / PARK_CELL_WU) * PARK_CELL_WU;
  const z = Math.round(pz / PARK_CELL_WU) * PARK_CELL_WU;
  if (cache.x === x && cache.z === z) return cache.pocket;
  cache.x = x; cache.z = z; cache.pocket = null;
  const near = boxes.filter((b) => Math.abs(b.x - x) - b.hx < PARK_LOOK_WU && Math.abs(b.z - z) - b.hz < PARK_LOOK_WU);
  const free = (ax, az, pad) => foundryHallContains(hall, ax, az, PARK_HULL_WU, 0) && !onMachine(near, ax, az, pad);
  const stands = [];
  for (let i = 0; i < PARK_STANDS; i++) {
    const a = (i / PARK_STANDS) * Math.PI * 2;
    // The shape of the picture: wide to the side, short above and below.
    const at = { x: x + Math.cos(a) * 110, z: z + Math.sin(a) * 64, left: 0 };
    if (free(at.x, at.z, PARK_HULL_WU) && segmentClearOfSolids(at.x, at.z, x, z, PARK_HULL_WU, near)) stands.push(at);
  }
  if (stands.length === 0 || stands.length >= PARK_OPEN_MIN) return null;
  const corners = [];
  for (const b of near) {
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const at = { x: b.x + sx * (b.hx + PARK_HULL_WU + 12), z: b.z + sz * (b.hz + PARK_HULL_WU + 12), left: Infinity };
      if (free(at.x, at.z, PARK_HULL_WU + 2)) corners.push(at);
    }
  }
  const stops = [...stands];
  // Two rounds of corners are enough to come round a machine and its neighbour.
  for (let round = 0; round < 2; round++) {
    const reached = [];
    for (const c of corners) {
      if (c.left < Infinity) continue;
      for (const s of stops) {
        const left = s.left + Math.hypot(s.x - c.x, s.z - c.z);
        if (left < c.left && segmentClearOfSolids(c.x, c.z, s.x, s.z, PARK_HULL_WU, near)) c.left = left;
      }
      if (c.left < Infinity) reached.push(c);
    }
    stops.push(...reached);
  }
  cache.pocket = { near, stops, lastStop: new WeakMap() };
  return cache.pocket;
}

/**
 * Where a small ship with its gun ready flies when the pilot has parked in a pocket: the next stop on
 * its shortest way to a place it can dive from. False on open floor, for a pilot on the move, and once
 * the ship has a clear run (`ready`: it is close enough to dive).
 */
export function foundryParkingLine(state, entity, pilot, ready, out) {
  if (Math.hypot(pilot.vel?.x || 0, pilot.vel?.z || 0) > PARKED_SPEED_WU_S) return false;
  const hall = activeFoundryHall(state);
  const pocket = hall && parkingPocket(hall, pilot.pos.x, pilot.pos.z);
  if (!pocket) return false;
  const { x, z } = entity.pos;
  if (ready && segmentClearOfSolids(x, z, pilot.pos.x, pilot.pos.z, PARK_HULL_WU - 4, pocket.near)) return false;
  // Try the last winning stop first to bound the search. Never reuse the
  // path itself. A moving ship can lose its sight line, and an earlier stop
  // in the original construction order must still win an exact tie.
  const { stops, lastStop, near } = pocket;
  const hint = lastStop.get(entity);
  let best = Infinity, winner = -1;
  for (let k = hint == null ? 0 : -1; k < stops.length; k++) {
    if (k === hint) continue;
    const i = k < 0 ? hint : k;
    const s = stops[i], dx = s.x - x, dz = s.z - z;
    // Axis and diagonal projections are lower bounds on Euclidean length.
    const ax = Math.abs(dx), az = Math.abs(dz);
    const bound = Math.max(ax, az, (ax + az) * 0.707) + s.left;
    if (bound > best || (bound === best && i > winner)) continue;
    const gap = Math.hypot(dx, dz);
    if (gap < 24 && s.left > 0) continue;
    const length = gap + s.left;
    if ((length < best || (length === best && i < winner))
        && segmentClearOfSolids(x, z, s.x, s.z, PARK_HULL_WU - 2, near)) {
      best = length;
      winner = i;
    }
  }
  if (winner < 0) return false;
  if (winner !== hint) lastStop.set(entity, winner);
  out.x = stops[winner].x;
  out.z = stops[winner].z;
  return true;
}

/** A hull pressed this far into a face is still only touching it. */
const SOLID_SKIN_WU = 4;

// Clip a run against the two slabs of each nearby machine. Solve the
// direction once per run, preserving the parallel and end-touch tolerances.
function segmentClearOfSolids(ax, az, bx, bz, radius, boxes) {
  const dx = bx - ax, dz = bz - az;
  const invX = Math.abs(dx) < 1e-9 ? 0 : 1 / dx;
  const invZ = Math.abs(dz) < 1e-9 ? 0 : 1 / dz;
  const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
  const minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
  const pad = Math.max(radius, SOLID_SKIN_WU);
  const touch = radius + CAPITAL_CONTACT_PAD;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (maxX < b.left - pad || minX > b.right + pad
        || maxZ < b.top - pad || minZ > b.bottom + pad) continue;
    // A hull touching a face may leave or skim it, but may not cross it.
    const gapX = ax - Math.max(b.left, Math.min(b.right, ax));
    const gapZ = az - Math.max(b.top, Math.min(b.bottom, az));
    const grow = Math.abs(gapX) <= touch && Math.abs(gapZ) <= touch
      && Math.hypot(gapX, gapZ) <= touch ? -SOLID_SKIN_WU : radius;
    let enter = 0, exit = 1;
    const left = b.left - grow, right = b.right + grow;
    if (!invX) {
      if (ax < left || ax > right) continue;
    } else {
      const t0 = (left - ax) * invX, t1 = (right - ax) * invX;
      enter = Math.max(enter, Math.min(t0, t1));
      exit = Math.min(exit, Math.max(t0, t1));
      if (enter > exit) continue;
    }
    const top = b.top - grow, bottom = b.bottom + grow;
    if (!invZ) {
      if (az < top || az > bottom) continue;
    } else {
      const t0 = (top - az) * invZ, t1 = (bottom - az) * invZ;
      enter = Math.max(enter, Math.min(t0, t1));
      exit = Math.min(exit, Math.max(t0, t1));
    }
    if (exit > enter + 1e-6) return false;
  }
  return true;
}

function pilotLeftPress(state, press) {
  const pilot = state.entities?.get(state.playerId);
  return !!pilot?.pos && Math.hypot(pilot.pos.x - press.pos.x, pilot.pos.z - press.pos.z) > PRESS_APPROACH_PILOT_WU;
}

/** The Round 4 routes use hall-local legs and finish beside the installed press. */
export function prepareFoundryPressApproach(state, route, hullRadius) {
  const hall = activeFoundryHall(state);
  const press = hall?.presses.find((row) => row.id === FOUNDRY_START_PRESS_ID);
  if (!press || pilotLeftPress(state, press)) return null;
  const points = route.via.map((p) => ({ x: hall.at.x + p.x, z: hall.at.z + p.z }));
  points.push({ x: press.pos.x + route.offset.x, z: press.pos.z + route.offset.z });
  const radius = hullRadius + 8;
  const boxes = hallBoxes(hall).solids;
  // The approach may still be in flight when a panel comes down.
  const clear = (from, to) => segmentClearOfSolids(from.x, from.z, to.x, to.z, radius, hallBoxes(hall).solids);
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (onMachine(boxes, point.x, point.z, radius) || (i > 0 && !clear(points[i - 1], point))) return null;
  }
  return { hall, press, points, clear };
}

export function startFoundryPressApproach(state, entity, approach) {
  if (!entity) return;
  PRESS_APPROACHES.set(entity, {
    ...approach, step: 0, until: state.simTime + PRESS_APPROACH_SECONDS,
  });
}

/** Gives the existing pack route a destination until the ingress leg reaches the press. */
export function foundryPressApproachPoint(state, entity, out) {
  const horn = horns.get(activeFoundryHall(state));
  if (horn && state.simTime < horn.until && entity.data?.runCohort === 'survival') {
    out.x = horn.x;
    out.z = horn.z;
    return true;
  }
  const approach = PRESS_APPROACHES.get(entity);
  if (!approach) return false;
  if (state.run?.phase !== 'active' || state.simTime >= approach.until || activeFoundryHall(state) !== approach.hall
    || pilotLeftPress(state, approach.press)) {
    PRESS_APPROACHES.delete(entity);
    return false;
  }
  while (approach.step < approach.points.length) {
    const point = approach.points[approach.step];
    const onward = approach.points[approach.step + 1];
    const distance = Math.hypot(point.x - entity.pos.x, point.z - entity.pos.z);
    const reached = onward
      ? distance <= PRESS_APPROACH_TURN_WU && approach.clear(entity.pos, onward)
      : distance <= PRESS_APPROACH_ARRIVAL_WU;
    if (!reached) {
      out.x = point.x;
      out.z = point.z;
      return true;
    }
    approach.step += 1;
  }
  PRESS_APPROACHES.delete(entity);
  return false;
}

/** Outward contact normal of the nearest hall solid the hull touches, or null in free space. */
function capitalContactNormal(hall, entity, radius, out) {
  let bestDist = Infinity;
  let bestX = 0;
  let bestZ = 0;
  for (const b of hallBoxes(hall).solids) {
    const nx = Math.max(b.x - b.hx, Math.min(b.x + b.hx, entity.pos.x));
    const nz = Math.max(b.z - b.hz, Math.min(b.z + b.hz, entity.pos.z));
    const d = Math.hypot(entity.pos.x - nx, entity.pos.z - nz);
    if (d < bestDist) { bestDist = d; bestX = nx; bestZ = nz; }
  }
  if (!(bestDist <= radius + CAPITAL_CONTACT_PAD)) return null;
  const dx = entity.pos.x - bestX;
  const dz = entity.pos.z - bestZ;
  const len = Math.hypot(dx, dz);
  if (!(len > 1e-6)) return null;
  out.x = dx / len;
  out.z = dz / len;
  return out;
}

/**
 * CX-113 — the room solid a capital boss's hull touches, or null. The foundry hall's own
 * contact normal answers walls, the press and pillars; the furnace hearth is a machine, not a
 * wall, so it is tested against its own footprint. Used by the Iron Maw's Keelbreaker: a lunge
 * that ends against any of these stuns it, jaw open.
 */
export function foundryCapitalSolidContact(state, entity) {
  const hall = activeFoundryHall(state);
  if (!hall || !entity || !entity.pos) return null;
  const radius = Math.max(10, Number(entity.radius) || 40);
  const normal = capitalContactNormal(hall, entity, radius, contactNormalScratch);
  if (normal) return { x: normal.x, z: normal.z, kind: 'solid' };
  const hearth = Array.isArray(hall.machines)
    ? hall.machines.find((machine) => machine && machine.id === 'foundry_hearth')
    : null;
  if (hearth) {
    const hx = Math.max(0, Number(hearth.halfX) || 0);
    const hz = Math.max(0, Number(hearth.halfZ) || 0);
    const x = hall.at.x + (Number(hearth.x) || 0);
    const z = hall.at.z + (Number(hearth.z) || 0);
    const nx = Math.max(x - hx, Math.min(x + hx, entity.pos.x));
    const nz = Math.max(z - hz, Math.min(z + hz, entity.pos.z));
    if (Math.hypot(entity.pos.x - nx, entity.pos.z - nz) <= radius + CAPITAL_CONTACT_PAD) {
      return { x: 0, z: 0, kind: 'furnace' };
    }
  }
  return null;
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

function chooseCapitalSeat(hall, entity, pilot, leg, opts = {}) {
  for (const pad of PILOT_AVOID_PADS) {
    if (chooseCapitalSeatWith(hall, entity, pilot, leg, pad, opts)) return true;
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

function chooseCapitalSeatWith(hall, entity, pilot, leg, avoidPad, opts = {}) {
  const r = Math.max(10, Number(entity.radius) || 40);
  const { machines: boxes, solids } = hallBoxes(hall);
  const grid = navGrid(hall, boxes, r, pilot, avoidPad);
  // A boss lifted into the gatehouse bay starts its path at the door's mouth (the bay's own cells
  // are walled in); anywhere else it starts where it is.
  const door = hall.gateDoor;
  const inBay = door && foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0);
  const startX = inBay ? door.pos.x + door.normal.x * (r + 40) : entity.pos.x;
  const startZ = inBay ? door.pos.z + door.normal.z * (r + 40) : entity.pos.z;
  const skip = opts.skip || null;
  const src = cellOf(hall, grid, startX, startZ);
  grid.open[src] = 1;
  const { dist, prev } = navFlood(grid, src);
  let best = -1;
  let bestSeat = null;
  let fallback = null;
  for (const ring of SEAT_RINGS) {
    let bestClearD = Infinity;
    let bestAnyD = Infinity;
    let clear = -1;
    let any = -1;
    let clearSeat = null;
    let anySeat = null;
    for (let k = 0; k < SEAT_ANGLES; k++) {
      const a = (k / SEAT_ANGLES) * Math.PI * 2;
      const x = pilot.pos.x + Math.cos(a) * ring;
      const z = pilot.pos.z + Math.sin(a) * ring;
      const skipX = Number.isFinite(skip?.dx) ? pilot.pos.x + skip.dx : skip?.x;
      const skipZ = Number.isFinite(skip?.dz) ? pilot.pos.z + skip.dz : skip?.z;
      if (skip && Math.hypot(x - skipX, z - skipZ) < 1) continue;
      if (!foundryHallFieldSpot(hall, x, z, r) || onMachine(boxes, x, z, r + 20)) continue;
      const c = cellOf(hall, grid, x, z);
      if (!grid.open[c] || !Number.isFinite(dist[c])) continue;
      // The seat's own ground is open; the run the leg flies into it must be open too. A seat
      // whose straight approach is through a pillar is the wedge this level kept paying for.
      const clearRun = segmentClearOfSolids(startX, startZ, x, z, r, solids);
      if (dist[c] < bestAnyD) {
        bestAnyD = dist[c];
        any = c;
        anySeat = { x, z };
      }
      if (clearRun && dist[c] < bestClearD) {
        bestClearD = dist[c];
        clear = c;
        clearSeat = { x, z };
      }
    }
    // A blocked seat is rejected and the next candidate taken, even on a farther ring. The
    // nav-reachable seat is the last resort: a pilot across a partition must still be followable
    // through its gaps, and the transit leg's own back-off catches a wedge there.
    if (clear >= 0) {
      best = clear;
      bestSeat = clearSeat;
      break;
    }
    if (!fallback && any >= 0) fallback = { cell: any, seat: anySeat };
  }
  if (best < 0 && fallback) {
    best = fallback.cell;
    bestSeat = fallback.seat;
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

/** Where a wedged capital backs off to: 1.5 hull radii out along the contact normal. */
function capitalBackoffPoint(hall, entity, contact, radius, out) {
  let nx;
  let nz;
  if (contact) {
    nx = contact.x;
    nz = contact.z;
  } else {
    const vx = Number(entity.vel && entity.vel.x) || 0;
    const vz = Number(entity.vel && entity.vel.z) || 0;
    const speed = Math.hypot(vx, vz);
    if (speed > 5) {
      nx = -vx / speed;
      nz = -vz / speed;
    } else {
      const rot = Number(entity.rot) || 0;
      nx = -Math.cos(rot);
      nz = -Math.sin(rot);
    }
  }
  const boxes = hallBoxes(hall).machines;
  for (const scale of [CAPITAL_BACKOFF_R, 1, 0.5]) {
    const x = entity.pos.x + nx * radius * scale;
    const z = entity.pos.z + nz * radius * scale;
    if (!foundryHallFieldSpot(hall, x, z, radius) || onMachine(boxes, x, z, radius)) continue;
    out.x = x;
    out.z = z;
    return out;
  }
  return null;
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
  const r = Math.max(10, Number(entity.radius) || 40);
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
  const skipSeat = () => (leg.skipSeat && leg.skipSeat.until > now ? leg.skipSeat : null);
  if (!leg.seated && leg.phase !== 'backoff' && now >= leg.retryAt) {
    leg.retryAt = now + FOUNDRY_CAPITAL_RETRY_S;
    if (chooseCapitalSeat(hall, entity, pilot, leg, { skip: skipSeat() })) {
      leg.seated = true;
      leg.phase = 'seek';
      leg.farSince = null;
    } else if (leg.phase === 'held' && gateExitLeg(hall, entity, leg)) {
      leg.phase = 'seek';
    }
  }
  // The recovery leg runs after a wedge: back straight out of the contacted surface, then pick a
  // different seat. Sim time only; the arrival or the timeout ends it.
  if (leg.phase === 'backoff') {
    const target = leg.backoff;
    const arrive = Math.max(8, r * 0.25);
    const reached = !target
      || Math.hypot(entity.pos.x - target.x, entity.pos.z - target.z) <= arrive;
    if (target && !reached && now < target.until) {
      out.x = target.x;
      out.z = target.z;
      out.speed = target.speed;
      return true;
    }
    leg.backoff = null;
    leg.phase = 'seek';
    leg.stuckAt = null;
    if (chooseCapitalSeat(hall, entity, pilot, leg, { skip: skipSeat() })) {
      leg.seated = true;
      leg.farSince = null;
    } else {
      leg.seated = false;
      leg.retryAt = now + FOUNDRY_CAPITAL_RETRY_S;
      leg.phase = 'held';
    }
  }
  // A capital under way that keeps touching steel and does not close on its seat is wedged. The
  // score keeps ordering its noses forward; waiting for the next reseat can take minutes, so the
  // level takes the body back for one short back-off leg.
  const inBay = foundryGatehouseBay(hall, entity.pos.x, entity.pos.z, 0);
  if (leg.phase !== 'backoff' && !inBay) {
    const contact = capitalContactNormal(hall, entity, r, contactNormalScratch);
    const order = capitalBossOrder(state, entity.id);
    const orderedToMove = leg.phase !== 'held' || order?.brake === false;
    if (!contact) {
      leg.stuckAt = null;
    } else if (orderedToMove) {
      const distSeat = Math.hypot(leg.x - entity.pos.x, leg.z - entity.pos.z);
      if (leg.stuckAt == null) {
        leg.stuckAt = now;
        leg.stuckDist = distSeat;
      } else if (now - leg.stuckAt >= CAPITAL_STUCK_S) {
        if (distSeat > leg.stuckDist - r) {
          leg.skipSeat = { x: leg.x, z: leg.z, dx: leg.x - pilot.pos.x, dz: leg.z - pilot.pos.z,
            until: now + CAPITAL_BACKOFF_S + CAPITAL_SKIP_SEAT_S };
          leg.stuckAt = null;
          leg.farSince = null;
          const back = capitalBackoffPoint(hall, entity, contact, r, backoffScratch);
          if (back) {
            leg.phase = 'backoff';
            leg.backoff = { x: back.x, z: back.z, until: now + CAPITAL_BACKOFF_S, speed: CAPITAL_BACKOFF_SPEED };
            out.x = back.x;
            out.z = back.z;
            out.speed = CAPITAL_BACKOFF_SPEED;
            return true;
          }
          leg.phase = 'seek';
          if (chooseCapitalSeat(hall, entity, pilot, leg, { skip: skipSeat() })) {
            leg.seated = true;
          } else {
            leg.seated = false;
            leg.retryAt = now + FOUNDRY_CAPITAL_RETRY_S;
          }
        } else {
          leg.stuckAt = now;
          leg.stuckDist = distSeat;
        }
      }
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
    leg.stuckAt = null;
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
  out.speed = Math.max(18, Math.min(110, (pd - r - 90) * 0.45));
  return true;
}
