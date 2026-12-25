import { wreckMissionById } from '../data/wreckMissions.js';

export const MISSION_ID = 'wm_survivor_pod';
export const OXYGEN_DECAY_WINDOW_S = 240;
export const MIN_REWARD_MULTIPLIER = 0.45;

export function secondsLeft(state, rec) {
  return Math.max(0, Math.ceil((rec.oxygenDueAt || 0) - (state.simTime || 0)));
}

export function rewardMultiplier(state, rec) {
  const overdue = Math.max(0, (state.simTime || 0) - (rec.oxygenDueAt || 0));
  if (overdue <= 0) return 1;
  const span = Math.max(1, rec.oxygenDecayWindow_s || OXYGEN_DECAY_WINDOW_S);
  const min = Math.max(0, Math.min(1, rec.minRewardMultiplier || MIN_REWARD_MULTIPLIER));
  return Math.max(min, 1 - (overdue / span) * (1 - min));
}

/**
 * The live rescue price for one promoted pod — the ONE formula behind both the board stamp
 * (_stampOffer) and the commit-time re-read (_chooseRescue's survivorPod:rescueSelected
 * payload). `reward_cr` is max(round(base × floor), round(base × multiplier at state.simTime)).
 * Pure read: null when there is no live promoted record (missing, stripped, no template).
 * `decaying` = air spent and not yet at the floor; `atFloor` = multiplier already at the floor.
 */
export function survivorRescueQuote(state, salvagePointId) {
  const own = state && state.survivorPod;
  const rec = own && own.promotedByPoint && own.promotedByPoint[salvagePointId];
  if (!rec || rec.stripped) return null;
  const template = wreckMissionById(MISSION_ID);
  if (!template) return null;
  const base = template.reward_cr || 0;
  const min = Math.max(0, Math.min(1, rec.minRewardMultiplier || MIN_REWARD_MULTIPLIER));
  const multiplier = rewardMultiplier(state, rec);
  const atFloor = multiplier <= min;
  return {
    reward_cr: Math.max(Math.round(base * min), Math.round(base * multiplier)),
    base_cr: base,
    decaying: secondsLeft(state, rec) <= 0 && !atFloor,
    atFloor,
  };
}
