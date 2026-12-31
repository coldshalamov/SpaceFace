// What the flight HUD may say about Adventure's 90 second +1 Shot. It reads the loan the guns read
// and never changes it. Times are simulation times, so the picture holds still while the world does.
import { SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_MAX, SWARM_RANK_TRAITS } from '../data/swarmRanks.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { adventureFixedShotRank } from './adventureAttackReaders.js';
import { peekAdventureSalvo } from './adventureSalvo.js';
import { compileAttackSpec } from './attackSpec.js';

const ONE_SHOT = [[SWARM_RANK_TRAITS[SWARM_RANK_SHOT_ID], 1]];
const gainsById = new Map();

// Beams, cones, mines, emergent hardware and guns with an authored fan never fire the extra bolt.
function mountGainsBolt(mount) {
  const def = mount && WEAPON_BY_ID.get(mount.defId);
  if (!def || def.emergentPrimitive || (mount.continuous ?? def.continuous)
      || (mount.tracking || def.tracking) === 'deploy' || def.coneHalfAngleDeg > 0 || def.volley?.count > 1) return false;
  let gains = gainsById.get(def.id);
  if (gains === undefined) {
    gains = compileAttackSpec({ weapon: def, modifiers: ONE_SHOT }).spec?.emitter.rootCount > 1;
    gainsById.set(def.id, gains);
  }
  return gains;
}

export function hasSalvoGun(ship) {
  return !!ship?.data?.weapons?.some(mountGainsBolt);
}

/**
 * One expiry per extra bolt the pilot's guns really fire now, soonest first, or null for none.
 * Gear fitted after the kill can fill the cap: the oldest loans are then the ones that add nothing.
 */
export function adventureSalvoEnds(state) {
  const ship = state?.entities?.get?.(state.playerId);
  const until = peekAdventureSalvo(state, ship);
  if (!until.length || !hasSalvoGun(ship)) return null;
  const real = Math.min(until.length, SWARM_RANK_SHOT_MAX - adventureFixedShotRank(state, ship));
  if (real <= 0) return null;
  return real === until.length ? until : until.slice(-real);
}

/** The same list on either thread: the page has no loan of its own and reads the mirrored one. */
export function shownSalvoEnds(state) {
  return adventureSalvoEnds(state) ?? state?.fields?.salvoEnds ?? null;
}
