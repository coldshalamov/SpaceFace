// What the flight HUD may say about Adventure's 90 second +1 Shot and +1 Pierce. It reads the loans the
// guns read and never changes them. Times are simulation times, so the picture holds still while the world does.
import { SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID, swarmRankCapFor } from '../data/swarmRanks.js';
import { adventureFixedRank, mountUsesRank } from './adventureAttackReaders.js';
import { peekAdventureSalvo } from './adventureSalvo.js';

export function hasSalvoGun(ship, id = SWARM_RANK_SHOT_ID) {
  return !!ship?.data?.weapons?.some((mount) => mountUsesRank(mount, id));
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
