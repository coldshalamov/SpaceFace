// The dock's view of the shared work-attention read model (src/missions/missionAttention.js).
// The board recommender is screen code, so it is bound here; simulation-side readers call the
// shared model directly and never import this file.
import { MISSION_ATTENTION_KIND, missionDockAttention as sharedMissionAttention } from '../../missions/missionAttention.js';
import { boardOpeningOfferId, heldOpeningJob } from './stationMissionModel.js';
import { playerFacingContractTitle } from '../../data/contractTitle.js';

const offerId = (m) => (m && (m.id != null ? m.id : m.missionId));

/** The row the board opens on (its lead job, one owner) in the { mission, missionId } shape the
 *  shared model reads, so the dock's attention, the badge, the sort and the selection agree. */
export function boardOpeningRecommendation(offers, state) {
  const list = (Array.isArray(offers) ? offers : []).filter(Boolean);
  const id = boardOpeningOfferId(list, state);
  if (id == null) return null;
  const mission = list.find((offer) => String(offerId(offer)) === id);
  return mission ? { mission, missionId: id } : null;
}

export function missionDockAttention(state, stationId, options = {}) {
  const held = heldOpeningJob(state, stationId);
  if (held) {
    return {
      focusMissionId: String(offerId(held)),
      kind: MISSION_ATTENTION_KIND.ACTIVE,
      reason: 'Your job is still out there',
      autoOpen: true,
      badge: '!',
      title: playerFacingContractTitle(held),
      surface: 'active',
    };
  }
  return sharedMissionAttention(state, stationId, { recommend: boardOpeningRecommendation, ...options });
}

export default missionDockAttention;
