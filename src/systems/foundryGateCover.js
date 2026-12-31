// The lift between the gatehouse and the Foundry. The hall owns one clock.
// Observe arrivals synchronously so a shot on the spawn tick still meets steel.
import {
  DOOR_ARRIVAL_REACH, LIFT_PANELS, LIFT_THICKNESS, advanceDoor, doorArrival,
  holdLift, liftDepth, liftSlide, liftWidth,
} from '../data/foundryDoor.js';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE } from '../data/foundryHall.js';
import { activeFoundryHall } from './foundryHallRuntime.js';

const lifts = new WeakMap();
export function foundryLift(state) {
  if (state?.run?.phase !== 'active') return null;
  const hall = activeFoundryHall(state);
  if (!hall?.gateDoor) return null;
  let lift = lifts.get(hall);
  if (!lift) {
    lift = { door: hall.gateDoor, open: 0, target: 0, aperture: 0, closeAt: 0, lampsAt: 0, arrivals: new Map() };
    lifts.set(hall, lift);
  }
  return lift;
}

export function noteLiftArrival(state, ship) {
  if (ship?.type !== 'ship' || ship.data?.runCohort !== 'survival' || !ship.pos) return;
  const lift = foundryLift(state);
  if (!lift) return;
  const { x, z } = lift.door.pos;
  const d = Math.hypot(ship.pos.x - x, ship.pos.z - z);
  if (d >= DOOR_ARRIVAL_REACH) return;
  // The actual seat decides. Even the rear group can come through this door.
  if (activeFoundryHall(state).doors.some(other => other !== lift.door
    && Math.hypot(ship.pos.x - other.pos.x, ship.pos.z - other.pos.z) < d)) return;
  doorArrival(lift, state.simTime);
  lift.arrivals.set(ship, ship.occupantGeneration);
}

function atLift(lift, ship, time, pilot) {
  const { pos, normal, along } = lift.door;
  const x = ship.pos.x - pos.x, z = ship.pos.z - pos.z;
  return holdLift(lift, time, x * normal.x + z * normal.z, x * along.x + z * along.z, ship.radius || 0, pilot);
}

export function stepFoundryLift(state, dt) {
  const lift = foundryLift(state);
  if (!lift) return;
  const t = state.simTime - dt;
  for (const [body, life] of lift.arrivals) {
    if (!body.alive || body.occupantGeneration !== life || state.entities.get(body.id) !== body
      || !atLift(lift, body, t, false)) lift.arrivals.delete(body);
  }
  const pilot = state.entities.get(state.playerId);
  if (pilot?.alive && pilot.pos) atLift(lift, pilot, t, true);
  advanceDoor(lift, dt, state.simTime);
}

// Each side has four nesting leaves. Sweep their visible slabs, including
// partial openings. Once past the steel a shot stays free to finish its flight.
export function liftContact(lift, a, b, radius = 0) {
  if (!lift || lift.aperture === 1) return null;
  const { pos, halfWidth: w } = lift.door;
  const x = a.x - pos.x, z = a.z - pos.z, endX = b.x - pos.x, endZ = b.z - pos.z;
  const hx = radius + LIFT_THICKNESS / 2;
  if (Math.min(x, endX) > liftDepth(0) + hx || Math.max(x, endX) < liftDepth(LIFT_PANELS - 1) - hx
      || Math.min(z, endZ) > w + radius || Math.max(z, endZ) < -w - radius) return null;
  const dx = endX - x, dz = endZ - z;
  let first = Infinity;
  for (let panel = 0; panel < LIFT_PANELS; panel++) {
    const cx = liftDepth(panel);
    const cz = liftSlide(panel, w, lift.aperture);
    // The hairline seam between shut leading leaves is not a blast channel.
    const pitch = w / LIFT_PANELS;
    const hz = (panel === 0 && lift.aperture === 0 ? pitch : liftWidth(panel, pitch)) / 2 + radius;
    if (dx === 0 && Math.abs(x - cx) > hx) continue;
    const tx = dx === 0 ? 0 : (cx - Math.sign(dx) * hx - x) / dx;
    const ux = dx === 0 ? 1 : (cx + Math.sign(dx) * hx - x) / dx;
    if (tx > 1 || ux < 0) continue;
    for (let side = -1; side <= 1; side += 2) {
      const offset = side * cz - z;
      if (dz === 0 && Math.abs(offset) > hz) continue;
      const tz = dz === 0 ? 0 : (offset - Math.sign(dz) * hz) / dz;
      const uz = dz === 0 ? 1 : (offset + Math.sign(dz) * hz) / dz;
      const t = Math.max(0, tx, tz);
      if (t >= first || t > Math.min(1, ux, uz)) continue;
      const y = (a.y || 0) * (1 - t) + (b.y || 0) * t;
      if (y >= FOUNDRY_FLOOR_TOP_Y - radius && y <= FOUNDRY_GATEHOUSE.top - 8 + radius) first = t;
    }
  }
  return first < Infinity ? { t: first, x: a.x + dx * first, z: a.z + dz * first, nx: dx > 0 ? -1 : 1 } : null;
}
