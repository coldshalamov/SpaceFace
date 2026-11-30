// FOUNDRY-HALL-1 — round one's gate: the pack comes through a door the pilot can see.
//
// Round one is lifted into the gatehouse bay beside the start pocket (swarmSafety seats it
// there). The set spins the door's lamps up and grinds it open; then the pack moves out and
// holds just inside the room, facing the pilot, until the pilot acts (the Swarm calm: no harm
// lands before the first act) or the opening's twenty-second ceiling passes. Pure rule on the
// sim clock and entity ids: no RNG, no wall time. The pack brain asks it each think; the hold
// fields on entity.data are written here and nowhere else.

import { FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S, foundryGatehouseBay } from '../data/foundryHall.js';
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
