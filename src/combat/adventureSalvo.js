// Adventure's short +1 Shot and +1 Pierce: the recovery shards of kills 1, 6, 11... carry a 90 second
// Shot rank, and those of kills 3, 8, 13... a Pierce rank, so the two soon overlap. Swarm stacks the
// same ranks for a whole run.
//
// The ranks live beside the state, never in it, so a save, a fitting and a run record cannot hold
// one. lootShards is the only caller that credits kills or resets; the attack readers only look.
import { lightKillWallet } from './rewardEligibility.js';
import { SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID, swarmRankCapFor } from '../data/swarmRanks.js';

export const ADVENTURE_SALVO_SECONDS = 90;
export const ADVENTURE_SALVO_KILL_STEP = 5;
/** The paid kill that first lends each rank. Every fifth one after it lends another. */
const FIRST_KILL = { [SWARM_RANK_SHOT_ID]: 1, [SWARM_RANK_PIERCE_ID]: 3 };

// state -> { pilot, seenAt, kills, until }. `until` holds one expiry per rank, oldest first, for each loan.
// `pilot` is state.player: its inner pilot record and the ship are both replaced in normal play.
const SALVOS = new WeakMap();
const NO_LOANS = Object.freeze([]);

const awardsAfter = (kills, first) => Math.floor((kills - first) / ADVENTURE_SALVO_KILL_STEP) + 1;

const outlived = (salvo, state, ship) => salvo.pilot !== state.player || !(state.simTime >= salvo.seenAt)
  || ship.alive === false || ship.flags?.defeated || lightKillWallet(state) !== 'campaign';

/** Expiry times still running, oldest first. A picture may ask: unlike the guns' read, this changes nothing. */
export function peekAdventureSalvo(state, ship, id = SWARM_RANK_SHOT_ID) {
  const salvo = state && SALVOS.get(state);
  if (!salvo || !ship || ship.id !== state.playerId || outlived(salvo, state, ship)
      || !(salvo.until[id].at(-1) > state.simTime)) return NO_LOANS;
  return salvo.until[id].filter((until) => until > state.simTime);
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

/** Temporary ranks of one loan on the player's ship right now. */
export function adventureSalvoRank(state, ship, id = SWARM_RANK_SHOT_ID) {
  if (!state || !ship || ship.id !== state.playerId) return 0;
  const salvo = liveSalvo(state, ship);
  if (!salvo) return 0;
  let rank = 0;
  for (const until of salvo.until[id]) if (until > state.simTime) rank++;
  return rank;
}

/**
 * Count paid hostile kills. Returns one receipt per loan they earned, Shot first, saying what it
 * really did: 'added', 'refreshed' (the oldest rank restarts) or 'capped' (gear fills every rank).
 */
export function creditAdventureSalvo(state, ship, fixedShot, kills = 1, fixedPierce = 0) {
  if (!ship || ship.id !== state.playerId || ship.alive === false || ship.flags?.defeated
      || !(kills > 0) || !Number.isFinite(state.simTime) || lightKillWallet(state) !== 'campaign') return [];
  let salvo = liveSalvo(state, ship);
  if (!salvo) {
    SALVOS.set(state, salvo = { pilot: state.player, seenAt: state.simTime, kills: 0,
      until: { [SWARM_RANK_SHOT_ID]: [], [SWARM_RANK_PIERCE_ID]: [] } });
  }
  const before = salvo.kills;
  salvo.kills += kills;
  const receipts = [];
  for (const [id, fixedRank] of [[SWARM_RANK_SHOT_ID, fixedShot], [SWARM_RANK_PIERCE_ID, fixedPierce]]) {
    const due = awardsAfter(salvo.kills, FIRST_KILL[id]) - awardsAfter(before, FIRST_KILL[id]);
    if (!due) continue;
    const loans = salvo.until[id] = salvo.until[id].filter((until) => until > state.simTime);
    const cap = swarmRankCapFor(id), room = Math.max(0, cap - fixedRank);
    let gained = 0;
    for (let i = 0; room && i < due; i++) {
      if (loans.length < room) gained++;
      else loans.shift();
      loans.push(state.simTime + ADVENTURE_SALVO_SECONDS);
    }
    receipts.push({
      id,
      status: !room ? 'capped' : gained ? 'added' : 'refreshed',
      gained,
      rank: Math.min(cap, fixedRank + loans.length),
    });
  }
  return receipts;
}
