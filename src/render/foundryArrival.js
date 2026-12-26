// Look through the pilot toward the press, then descend on the same
// bearing as normal overhead flight. Never delay play or change saved zoom.
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';

const HOLD_S = .28;
const DESCENT_S = 1.48;
const DONE = HOLD_S + DESCENT_S;

export function createFoundryArrival() {
  let identity, age = 0, flying = false;
  return function seat(pose, state, frame, pilot, input, blocked) {
    if (identity !== state.meta) {
      identity = state.meta;
      age = 0;
      flying = false;
    }
    if (age >= DONE || state.run?.arenaId !== FOUNDRY_ARENA_ID
        || state.run.ruleset !== 'swarm' || state.run.wave !== 1 || !pilot) return;
    // A camera created during an existing run mustn't replay the entrance.
    // Use the camera clock once started so a late simulation frame can't cut it.
    if (blocked || (age === 0 && frame.gameT > .6)) {
      age = DONE;
      return;
    }
    if (state.mode === 'flight') {
      flying ||= !!input;
      age += Math.min(frame.steerDt || 0, .06) * (flying ? 2.35 : 1);
    }
    if (age >= DONE) return;
    const t = Math.max(0, (age - HOLD_S) / DESCENT_S);
    const wide = 1 - t * t * (3 - 2 * t);
    const dz = pose.lookZ - pose.eyeZ;
    const follow = Math.max(1, Math.hypot(dz, pose.eyeY));
    const tilt = Math.atan2(pose.eyeY, dz);
    const angle = tilt + (.705 - tilt) * wide;
    // Constant apparent scale change through the middle of the move.
    const distance = follow * Math.pow(640 / follow, wide);
    pose.lookX += (pilot.x - 72 - pose.lookX) * wide;
    pose.lookZ += (pilot.z - 144 - pose.lookZ) * wide;
    pose.eyeX = pose.lookX;
    pose.eyeZ = pose.lookZ - distance * Math.cos(angle);
    pose.eyeY = distance * Math.sin(angle);
  };
}
