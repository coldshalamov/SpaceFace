// What the flight HUD may say about Adventure's 90 second +1 Shot and +1 Pierce. It reads the loans the
// guns read and never changes them. Times are simulation times, so the picture holds still while the world does.
import { SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_TRAITS, swarmRankCapFor } from '../data/swarmRanks.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { adventureFixedRank } from './adventureAttackReaders.js';
import { peekAdventureSalvo } from './adventureSalvo.js';
import { compileAttackSpec } from './attackSpec.js';

const gainsById = { [SWARM_RANK_SHOT_ID]: new Map(), [SWARM_RANK_PIERCE_ID]: new Map() };

// Beams, cones, mines and emergent hardware fire no compiled bolt. An authored fan never adds one, but
// each Pierce rank carries one of its bolts on per pull. swarmGunPick deals the Swarm cards by the same rule.
function mountGains(mount, id) {
  const shot = id === SWARM_RANK_SHOT_ID;
  const def = mount && WEAPON_BY_ID.get(mount.defId);
  if (!def || def.emergentPrimitive || (mount.continuous ?? def.continuous)
      || (mount.tracking || def.tracking) === 'deploy' || def.coneHalfAngleDeg > 0
      || (shot && def.volley?.count > 1)) return false;
  let gains = gainsById[id].get(def.id);
  if (gains === undefined) {
    const { spec } = compileAttackSpec({ weapon: def, modifiers: [[SWARM_RANK_TRAITS[id], 1]] });
    gains = shot ? spec?.emitter.rootCount > 1 : spec?.propagation.pierce > 0;
    gainsById[id].set(def.id, gains);
  }
  return gains;
}

export function hasSalvoGun(ship, id = SWARM_RANK_SHOT_ID) {
  return !!ship?.data?.weapons?.some((mount) => mountGains(mount, id));
}

/**
 * One expiry per extra rank the pilot's guns really use now, soonest first, or null for none.
 * Gear fitted after the kill can fill the cap: the oldest loans are then the ones that add nothing.
 */
function loanEnds(state, id) {
  const ship = state?.entities?.get?.(state.playerId);
  const until = peekAdventureSalvo(state, ship, id);
  if (!until.length || !hasSalvoGun(ship, id)) return null;
  const real = Math.min(until.length, swarmRankCapFor(id) - adventureFixedRank(state, ship, id));
  if (real <= 0) return null;
  return real === until.length ? until : until.slice(-real);
}

export const adventureSalvoEnds = (state) => loanEnds(state, SWARM_RANK_SHOT_ID);
export const adventurePierceEnds = (state) => loanEnds(state, SWARM_RANK_PIERCE_ID);

// A worker only publishes changes. A bolt can expire between two packets, so
// both the gun wake and the HUD read the live end of the same sorted list.
function mirroredLoan(state, ends) {
  if (!ends?.length || ends.at(-1) <= state.simTime) return null;
  return ends[0] <= state.simTime ? ends.filter(end => end > state.simTime) : ends;
}
export function shownSalvoEnds(state) {
  return adventureSalvoEnds(state) ?? mirroredLoan(state, state?.fields?.salvoEnds);
}
export function shownPierceEnds(state) {
  return adventurePierceEnds(state) ?? mirroredLoan(state, state?.fields?.pierceEnds);
}
