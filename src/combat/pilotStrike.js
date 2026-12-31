// A paid boost and a pilot's loaded launch can both drive the bow through a pack.
// Keep the brief release with this particular hull life. The ship's actual path
// determines the strike, never the cursor or a search for a target.
import { BOW_SPEED } from '../core/battle/battleLayout.js';
import { runLifetime } from '../core/runLifetime.js';
export { BOW_SPEED };

const launches = new WeakMap();
const CARRY_S = 0.65;

// A kill replaces the run record during a charge. Follow the run it belongs to.
const runOf = state => runLifetime(state.run) ?? state.run;

export function notePilotLaunch(state, ship, dv, steps = 0) {
  if (!state || !ship || ship.id !== state.playerId || !(dv >= 8)) return;
  const x = ship.vel?.x || 0, z = ship.vel?.z || 0;
  const speed = Math.hypot(x, z);
  if (!(speed > 0 && speed + dv >= BOW_SPEED) || !Number.isFinite(state.simTime)) return;
  launches.set(ship, { state, run: runOf(state), life: ship.occupantGeneration, at: state.simTime,
    x: x / speed, z: z / speed, armed: speed >= BOW_SPEED, armBy: state.tick + steps + 1 });
}

export function spendPilotLaunch(ship) {
  launches.delete(ship);
}

function current(release, state, ship) {
  if (release.state !== state || release.run !== runOf(state) || ship.id !== state.playerId
    || ship.occupantGeneration !== release.life || ship.alive === false || ship.flags?.docked) return false;
  const age = state.simTime - release.at;
  return age >= 0 && age < CARRY_S;
}

export function pilotLaunching(state, ship) {
  const release = launches.get(ship);
  return release?.armed === true && current(release, state, ship);
}

// Called before contact. The cut queues a push over several steps. Give the
// last impulse one solve to arrive. Only measured speed can light the bow.
export function pilotBowReady(state, ship) {
  const x = ship.vel?.x || 0, z = ship.vel?.z || 0;
  const speedSq = x * x + z * z;
  const fast = speedSq >= BOW_SPEED * BOW_SPEED;
  const release = launches.get(ship);
  if (release) {
    const along = x * release.x + z * release.z;
    const straight = along > 0 && along * along >= 0.64 * speedSq;
    if (straight && current(release, state, ship) && (release.armed ? fast : state.tick <= release.armBy)) {
      if (fast) {
        release.armed = true;
        return true;
      }
    } else spendPilotLaunch(ship);
  }
  return fast && ship.flags?.boosting === true;
}
