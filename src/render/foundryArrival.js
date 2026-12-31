// Look through the pilot toward the press, then descend on the same
// bearing as normal overhead flight. Never delay play or change saved zoom.
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';

// Cold starts can present the first clear frame several ticks into the
// entrance. Give the eye half a second on the court unless already flying.
const HOLD_S = .53;
const DESCENT_S = 1.04;
const DONE = HOLD_S + DESCENT_S;

// Let a standing pilot shoot and tap F on the same patch of steel. Only
// the fly-in slows. Sustained fire still reaches the ordinary flight view.
const AFTER_SHOT_S = .35;
const STEADY_BUDGET_S = .9;

export function createFoundryArrival() {
  let identity, age = 0, flying = false;
  let afterShot = 0, steadyTime = 0, rate = 1;
  return function seat(pose, state, frame, pilot, moving, blocked) {
    if (identity !== state.meta) {
      identity = state.meta;
      age = 0;
      flying = false;
      afterShot = steadyTime = 0;
      rate = 1;
    }
    if (age >= DONE || state.run?.arenaId !== FOUNDRY_ARENA_ID
        || state.run.ruleset !== 'swarm' || state.run.wave !== 1 || !pilot) return;
    // A camera created during an existing run mustn't replay the entrance.
    // Use the camera clock once started so a late simulation frame can't cut it.
    if (blocked || (age === 0 && steadyTime === 0 && frame.gameT > .6)) {
      age = DONE;
      return;
    }
    if (state.mode === 'flight') {
      const dt = Math.min(frame.steerDt || 0, .06);
      if (moving && !flying) {
        flying = true;
        // Travel always takes over, even in the middle of a burst.
        age = Math.max(age, HOLD_S);
      }
      if (!flying) {
        afterShot = state.input?.fire ? AFTER_SHOT_S : Math.max(0, afterShot - dt);
        if (afterShot > 0 && steadyTime < STEADY_BUDGET_S) {
          steadyTime += dt;
          rate = Math.max(0, rate - dt / .05);
        } else {
          rate = Math.min(1, rate + dt / .16);
        }
      }
      age += dt * (flying ? 2.35 : rate);
    }
    if (age >= DONE) return;
    const t = Math.max(0, (age - HOLD_S) / DESCENT_S);
    const wide = 1 - t * t * (3 - 2 * t);
    const dz = pose.lookZ - pose.eyeZ;
    // Fly down the bay with the pilot at its vanishing point. Interpolate
    // height and run separately so the steeper pitch never lifts the eye.
    pose.lookX += (pilot.x - 36 - pose.lookX) * wide;
    // The hearth is on the deck 24 units below the rocks. Keep its far lip
    // above the instruments while the gatehouse and press share the shot.
    pose.lookZ += (pilot.z - 166 - pose.lookZ) * wide;
    pose.eyeX = pose.lookX;
    pose.eyeZ = pose.lookZ - dz - (300 - dz) * wide;
    pose.eyeY += (192 - pose.eyeY) * wide;
  };
}
