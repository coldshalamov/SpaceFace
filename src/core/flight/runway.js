// A boost that builds. The longer Shift is held the higher the hull's ceiling climbs, and a hull made for it
// steers less and less while it does: `runway` on its card (hullFeel.js). The pilot's Run-Up is the same climb
// on any other hull, with the helm left alone.
//
// And how a run ends in something it cannot shift: thrown back off it along the blow, engines out, tank empty.
// None of this is saved.
import { finite } from '../math.js';
import { queuePhysicsImpulse } from '../physicsAuthority.js';

const LAPSE_S = 1.2;       // a whole climb runs back this fast with Shift up, so a slip of the finger is not the end of it
const RUN_UP_S = 5;        // Run-Up on a hull with no runway of its own: this long to twice its boost
const RUN_UP_SOONER_S = 1; // on one that has it: this much sooner, and to twice its boost if that is more
export const CRASH = Object.freeze({
  from: 0.3,         // a climb shorter than this is an ordinary bump
  minClosing: 160,   // and so is scraping along something
  back: 0.4,         // share of the closing speed it is thrown back with
  holdS: 0.25,       // the throw is made good for this long, or the last touches of the contact would eat it
  engineOutS: 1,
});

const runs = new WeakMap();

export function clearRunway(ship) {
  if (ship) runs.delete(ship);
}

/** How far up its climb the ship is, 0 to 1. */
export function runwayShare(ship) {
  return runs.get(ship)?.share || 0;
}

/** Once a flight step. `way` is the card's runway or null. Returns boost's ceiling over cruise, `top` being the ordinary one. */
export function stepRunway(ship, way, top, runUp, boosting, dt) {
  let run = runs.get(ship);
  if (!way && !runUp) {
    if (run) run.share = 0;
    return top;
  }
  if (!run) runs.set(ship, run = { share: 0, outS: 0, holdS: 0, back: 0, x: 0, z: 0, fresh: false });
  const rampS = way ? way.rampS - (runUp ? RUN_UP_SOONER_S : 0) : RUN_UP_S;
  run.share = Math.max(0, Math.min(1, run.share + (boosting ? dt / rampS : -dt / LAPSE_S)));
  if (!way) return top * (1 + run.share);
  return way.start + (Math.max(way.top, runUp ? 2 * top : 0) - way.start) * run.share;
}

/** The run has met something it cannot shift. (x, z) points away from it. */
export function crashRunway(ship, closing, x, z) {
  const run = runs.get(ship), length = Math.hypot(x, z);
  if (!run || !(run.share >= CRASH.from) || !(closing >= CRASH.minClosing) || !(length > 0)) return false;
  run.share = 0;
  run.outS = CRASH.engineOutS;
  run.holdS = CRASH.holdS;
  run.back = closing * CRASH.back;
  run.x = x / length;
  run.z = z / length;
  run.fresh = true;
  return true;
}

/** Seconds until the engines catch again. The throw is topped up from what the solver left of it, never added twice. */
export function stepCrash(ship, mass, dt) {
  const run = runs.get(ship);
  if (!run || !(run.outS > 0)) return 0;
  run.outS = Math.max(0, run.outS - dt);
  run.holdS -= dt;
  if (run.fresh) run.fresh = false; // the collision's own answer lands first
  else if (run.holdS > 0) {
    const vx = finite(ship.vel.x), vz = finite(ship.vel.z), away = vx * run.x + vz * run.z, short = run.back - away;
    // Wedged against a corner it leaves some other way, and pushing on along the blow would only wind it up.
    if (short > 1 && !(away > 0 && Math.hypot(vx, vz) >= run.back)) queuePhysicsImpulse(ship, { x: run.x * short * mass, y: 0, z: run.z * short * mass });
  }
  return run.outS;
}
