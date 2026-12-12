// A bounded flight servo for a closed level's scripted legs (FOUNDRY-HALL-1): a capital that
// holds its broadside where its score parks it is flown to a seat the level chose for it, then
// handed back to its score. Pure shaping of a maneuver request (no state writes), the same servo
// shape the capital score uses for its own velocity orders: yaw torque from the heading error,
// local forward/right force from the velocity error, braking into the seat.

import { LEVEL_TRANSIT } from '../data/aiBehaviours.js';
import { resolveFlightProfile } from '../core/flightDynamics.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Cruise ceiling for a transit leg (WU/s): a capital moves with weight, not like a fighter. */
export const LEVEL_TRANSIT_CRUISE_WU_S = LEVEL_TRANSIT.cruiseWuS;

/** Shape `request` so `actor` flies to world `point` and settles there (`point.speed` caps the leg). */
export function shapeLevelTransitRequest(request, state, actor, point) {
  if (!request || !actor || !actor.pos || !point) return request;
  const flight = resolveFlightProfile(actor, state);
  const dx = point.x - actor.pos.x;
  const dz = point.z - actor.pos.z;
  const dist = Math.hypot(dx, dz);
  const rot = Number(actor.rot) || 0;
  const heading = dist > 1e-6 ? Math.atan2(dz, dx) : rot;
  const error = wrap(heading - rot);
  const yaw = Number(actor.angVel) || 0;
  const angularAccel = Math.max(0.01, flight.angularAccel);
  const desiredYaw = Math.sign(error) * Math.min(flight.maxYawRate,
    Math.sqrt(2 * Math.max(0.01, flight.angularBrake) * Math.abs(error)), Math.abs(error) * 3);
  const torqueYaw = clamp((desiredYaw - yaw) / (0.22 * angularAccel), -1, 1);
  const cap = Number.isFinite(point.speed) ? Math.max(0, point.speed) : LEVEL_TRANSIT_CRUISE_WU_S;
  const cruise = Math.min(Math.max(20, Number(flight.maxSpeed) || LEVEL_TRANSIT_CRUISE_WU_S), LEVEL_TRANSIT_CRUISE_WU_S, cap);
  const decel = Math.max(1, (Number(flight.reverseAccel) || Number(flight.mainAccel) || 20) * LEVEL_TRANSIT.reverseFraction);
  const speed = Math.min(cruise, Math.sqrt(2 * decel * Math.max(0, dist - LEVEL_TRANSIT.stopWu)));
  const vx = dist > 1e-6 ? (dx / dist) * speed : 0;
  const vz = dist > 1e-6 ? (dz / dist) * speed : 0;
  const actualX = Number(actor.vel?.x) || 0;
  const actualZ = Number(actor.vel?.z) || 0;
  const ex = vx - actualX;
  const ez = vz - actualZ;
  // A broadside or wall hit can launch a capital across several bays. Once
  // the pilot regains control, bleed excess momentum with the flight brake
  // before steering. Opposing thrust alone can take the entire leg to recover.
  const overspeed = actualX * actualX + actualZ * actualZ > (LEVEL_TRANSIT_CRUISE_WU_S * LEVEL_TRANSIT.brakeRatio) ** 2;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const forward = (ex * c + ez * s) * 2.5;
  const right = (-ex * s + ez * c) * 2.5;
  const result = {
    ...request,
    brake: overspeed,
    boost: false,
    targetHeading: heading,
    torqueYaw,
    forceLocal: {
      ...(request.forceLocal || {}),
      forward: clamp(forward / Math.max(0.01, forward >= 0 ? flight.mainAccel : flight.reverseAccel), -1, 1),
      right: clamp(right / Math.max(0.01, flight.strafeAccel * 0.75), -1, 1),
    },
  };
  // Preserve non-enumerable normalization markers used by the thrust owner.
  for (const name of Object.getOwnPropertyNames(request)) {
    if (!Object.prototype.propertyIsEnumerable.call(request, name)) {
      Object.defineProperty(result, name, Object.getOwnPropertyDescriptor(request, name));
    }
  }
  return result;
}
