// Adventure's short +1 Shot: the recovery shard of the first hostile you kill, and of every fifth
// one after it, carries a 90 second Shot rank. Swarm stacks the same rank for a whole run.
//
// The ranks live beside the state, never in it, so a save, a fitting and a run record cannot hold
// one. lootShards is the only caller that credits kills or resets; the attack readers only look.
import { lightKillWallet } from './rewardEligibility.js';
import { SWARM_RANK_SHOT_MAX } from '../data/swarmRanks.js';

export const ADVENTURE_SALVO_SECONDS = 90;
export const ADVENTURE_SALVO_KILL_STEP = 5;

// state -> { pilot, seenAt, kills, until }. `until` holds one expiry per rank, oldest first.
// `pilot` is state.player: its inner pilot record and the ship are both replaced in normal play.
const SALVOS = new WeakMap();
const NO_LOANS = Object.freeze([]);

const awardsAfter = (kills) => Math.ceil(kills / ADVENTURE_SALVO_KILL_STEP);

const outlived = (salvo, state, ship) => salvo.pilot !== state.player || !(state.simTime >= salvo.seenAt)
  || ship.alive === false || ship.flags?.defeated || lightKillWallet(state) !== 'campaign';

/** Expiry times still running, oldest first. A picture may ask: unlike the guns' read, this changes nothing. */
export function peekAdventureSalvo(state, ship) {
  const salvo = state && SALVOS.get(state);
  if (!salvo || !ship || ship.id !== state.playerId || outlived(salvo, state, ship)
      || !(salvo.until.at(-1) > state.simTime)) return NO_LOANS;
  return salvo.until.filter((until) => until > state.simTime);
}

/** The record for this pilot, life and clock. Anything it has outlived drops it for good. */
function liveSalvo(state, ship) {
  const salvo = SALVOS.get(state);
  if (!salvo) return null;
  if (outlived(salvo, state, ship)) {
    SALVOS.delete(state);
    return null;
  }
  salvo.seenAt = state.simTime;
  return salvo;
}

export function resetAdventureSalvo(state) {
  if (state) SALVOS.delete(state);
}

/** Temporary Shot ranks on the player's ship right now. */
export function adventureSalvoRank(state, ship) {
  if (!state || !ship || ship.id !== state.playerId) return 0;
  const salvo = liveSalvo(state, ship);
  if (!salvo) return 0;
  let rank = 0;
  for (const until of salvo.until) if (until > state.simTime) rank++;
  return rank;
}

/**
 * Count paid hostile kills. Returns null unless one of them earned a reward, else what the reward
 * really did: 'added', 'refreshed' (the oldest rank restarts) or 'capped' (gear fills every rank).
 */
export function creditAdventureSalvo(state, ship, fixedRank, kills = 1) {
  if (!ship || ship.id !== state.playerId || ship.alive === false || ship.flags?.defeated
      || !(kills > 0) || !Number.isFinite(state.simTime) || lightKillWallet(state) !== 'campaign') return null;
  let salvo = liveSalvo(state, ship);
  if (!salvo) SALVOS.set(state, salvo = { pilot: state.player, seenAt: state.simTime, kills: 0, until: [] });
  const due = awardsAfter(salvo.kills + kills) - awardsAfter(salvo.kills);
  salvo.kills += kills;
  if (!due) return null;

  salvo.until = salvo.until.filter((until) => until > state.simTime);
  const room = Math.max(0, SWARM_RANK_SHOT_MAX - fixedRank);
  let gained = 0;
  for (let i = 0; room && i < due; i++) {
    if (salvo.until.length < room) gained++;
    else salvo.until.shift();
    salvo.until.push(state.simTime + ADVENTURE_SALVO_SECONDS);
  }
  return {
    status: !room ? 'capped' : gained ? 'added' : 'refreshed',
    gained,
    rank: Math.min(SWARM_RANK_SHOT_MAX, fixedRank + salvo.until.length),
  };
}
