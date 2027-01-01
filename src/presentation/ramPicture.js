// How hard a ram looks, for everything that shows one: the hold (timeBeats.js) and the flash at the bow
// (shipTrickVfx.js). It grows with what was hit and how fast. Whatever stops the ship dead is the biggest there is.
import { finite } from '../core/math.js';

const FULL_MOMENTUM = 45000; // a loaded freighter met at full boost
const HARD_CLOSING = 150;    // a hull met slower than this was bumped, not rammed
const SAME_HIT_TICKS = 30;   // one hull grinding along the bow is one hit
const ROW_TICKS = 90;        // hits this close together are one run through a row

export function ramWeight(mass, speed, stopped = false) {
  return stopped ? 1 : Math.min(1, Math.sqrt(Math.max(0, finite(mass) * finite(speed) / FULL_MOMENTUM)));
}

/** Reads both receipts a ram can arrive as, a blade's and a bare bow's, and answers each hit once: a shared row, or null. */
export function createRamReader() {
  const hit = { targetId: null, weight: 0, later: false, stopped: false, side: 0, pos: null, dx: 1, dz: 0 };
  let target = null, at = -Infinity, wasStop = false;
  const take = (p, tick, stopped) => {
    const near = tick >= at && tick - at;
    if (near !== false && near < SAME_HIT_TICKS && target === p.targetId && !(stopped && !wasStop)) return false;
    hit.later = p.count > 1 || (near !== false && near < ROW_TICKS);
    hit.targetId = target = p.targetId; at = tick; wasStop = stopped;
    return true;
  };
  return {
    blade(p) {
      if (!p || !take(p, Number(p.tick), p.stopped === true)) return null;
      hit.stopped = p.stopped === true;
      hit.weight = ramWeight(p.mass, p.speed, hit.stopped);
      hit.side = finite(p.side); hit.pos = p.pos;
      hit.dx = -finite(p.impactNormal?.x, -1); hit.dz = -finite(p.impactNormal?.z);
      return hit;
    },
    /** A bow with no blade on it: the hull the pilot ran into, from the collision's own receipt. */
    bow(p, playerId) {
      if (!p || playerId == null || p.otherId !== playerId || p.surface !== 'craft' || p.provenance?.actorId !== playerId
        || !(p.feelDeltaV >= HARD_CLOSING) || !take(p, Number(p.tick), false)) return null;
      const way = p.throwDir || p.normal;
      hit.stopped = false;
      hit.weight = ramWeight(p.targetMass, p.feelDeltaV);
      hit.side = 0; hit.pos = p.pos;
      hit.dx = finite(way?.x, 1); hit.dz = finite(way?.z);
      return hit;
    },
  };
}
