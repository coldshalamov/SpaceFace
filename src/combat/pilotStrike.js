// A paid boost and a pilot's loaded launch can both drive the bow through a pack.
// Keep the brief release with this particular hull life. The ship's actual path
// determines the strike, never the cursor or a search for a target.
import { BOW_SPEED } from '../core/battle/battleLayout.js';
export { BOW_SPEED };

const launches = new WeakMap();
const CARRY_S = 0.65;

export function notePilotLaunch(state, ship, dv) {
  if (!state || !ship || ship.id !== state.playerId || !(dv >= 8)) return;
  const x = ship.vel?.x || 0, z = ship.vel?.z || 0;
  const speed = Math.hypot(x, z);
  if (speed < BOW_SPEED || !Number.isFinite(state.simTime)) return;
  launches.set(ship, { state, run: state.run, life: ship.occupantGeneration, at: state.simTime,
    x: x / speed, z: z / speed });
}

export function spendPilotLaunch(ship) {
  launches.delete(ship);
}

export function pilotLaunching(state, ship) {
  const release = launches.get(ship);
  if (!release || release.state !== state || release.run !== state.run
    || ship.occupantGeneration !== release.life || ship.alive === false || ship.flags?.docked) return false;
  const age = state.simTime - release.at;
  return age >= 0 && age < CARRY_S;
}

// Called before contact, once for the piloted body. A brake, a hard turn or a
// rebound spends a release even if speed is regained before the window closes.
export function pilotBowReady(state, ship) {
  const x = ship.vel?.x || 0, z = ship.vel?.z || 0;
  const fast = x * x + z * z >= BOW_SPEED * BOW_SPEED;
  const release = launches.get(ship);
  let launched = false;
  if (release) {
    const along = x * release.x + z * release.z;
    launched = fast && pilotLaunching(state, ship) && along > 0
      && along * along >= 0.64 * (x * x + z * z);
    if (!launched) spendPilotLaunch(ship);
  }
  return fast && (ship.flags?.boosting === true || launched);
}
