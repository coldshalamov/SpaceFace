// Opening clock and physical leaf dimensions, shared by the hall and its moving scenery.
import {
  FOUNDRY_GATEHOUSE, FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S, FOUNDRY_GATE_PILOT_REACH, foundryPilotGateStroke,
} from './foundryHall.js';

export const LIFT_PANELS = 4, LIFT_THICKNESS = 0.94;
export const LIFT_TOP_Y = FOUNDRY_GATEHOUSE.top - 8;
export const DOOR_ARRIVAL_REACH = 260;
const HOLD = 2.6, CLEARANCE = 40;
export function liftDepth(panel) { return 5.4 - 1.5 * panel; }
export function liftWidth(panel, pitch) { return pitch + (panel === 0 ? -0.12 : 0.34); }
export function liftSlide(panel, w, aperture) {
  const pitch = w / LIFT_PANELS;
  return pitch / 2 + Math.min(w + 0.48, pitch * panel + aperture * (w + 0.48));
}

export function doorArrival(door, now) {
  if (door.target !== 1 && door.open < 0.001) door.lampsAt = now;
  door.target = 1;
  door.closeAt = now + FOUNDRY_GATE_LAMP_S + HOLD;
}

// A pilot approaching the face can raise the shutters sooner. Hold until the last hull clears.
export function holdLift(door, now, depth, across, radius, pilot) {
  const reach = pilot ? FOUNDRY_GATE_PILOT_REACH : radius + CLEARANCE;
  if (depth > reach || depth < -2 * FOUNDRY_GATEHOUSE.hx - radius
      || Math.abs(across) > FOUNDRY_GATEHOUSE.hz + radius) return false;
  if (door.target !== 1 && door.open < 0.001) door.lampsAt = now;
  if (pilot) {
    door.open = Math.max(door.open, foundryPilotGateStroke(depth, across, radius));
    door.lampsAt = Math.min(door.lampsAt, now - FOUNDRY_GATE_LAMP_S);
  }
  door.target = 1;
  door.closeAt = Math.max(door.closeAt, now + HOLD);
  return true;
}

export function foundryDoorStroke(open, opening) {
  const o = Math.max(0, Math.min(1, open));
  if (o === 0) return 0;
  if (o === 1) return 1;
  if (opening) {
    const k = Math.min(2, Math.floor(o * 3));
    const f = Math.min(1, (o * 3 - k) / 0.6);
    return o >= 1 ? 1 : (k + (1 - (1 - f) ** 3)) / 3;
  }
  const c = 1 - o;
  if (c < 2 / 3) {
    const k = Math.floor(c * 3);
    const f = Math.min(1, (c * 3 - k) / 0.6);
    return 1 - (k + (1 - (1 - f) ** 3)) / 3;
  }
  if (c < 0.8) return 1 / 3;
  const u = (c - 0.8) / 0.2;
  return (1 / 3) * (1 - u * u);
}

export function advanceDoor(state, dt, elapsed) {
  if (state.target === 1 && elapsed > state.closeAt) state.target = 0;
  const motionDt = state.target === 1
    ? Math.max(0, Math.min(dt, elapsed - state.lampsAt - FOUNDRY_GATE_LAMP_S))
    : dt;
  const openBefore = state.open;
  const step = motionDt / FOUNDRY_GATE_GRIND_S;
  if (state.open < state.target) state.open = Math.min(state.target, state.open + step);
  if (state.open > state.target) state.open = Math.max(state.target, state.open - step);
  // Step sums can leave float dust just short of the target; snap the last
  // epsilon so the door reaches its seat on this frame, not one frame late.
  if (Math.abs(state.open - state.target) < 1e-9) state.open = state.target;
  state.aperture = foundryDoorStroke(state.open, state.target === 1);
  return state.target === 0 && state.open === 0 && openBefore > 0;
}
