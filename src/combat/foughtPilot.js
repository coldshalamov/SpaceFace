// Who has joined the fight against the pilot. Firing on the pilot, a wingman or the job the pilot is
// on counts, and running away does not take it back. Only this sets ai.foughtPilot, a settled crew
// clears it (ai/breakOff.js settleFight), and isFairGame reads it.
import { currentPlayerRewardIdentity, readPlayerFirstHitTruth } from './rewardEligibility.js';

export function noteFoughtPilot(state, attacker, target) {
  const ai = attacker.data?.ai;
  if (!ai || ai.lawful || attacker.id === state.playerId) return;
  const player = state.entities?.get?.(state.playerId);
  if (!player || attacker.team === player.team) return;
  if (state.run?.kind === 'survival' && state.run.phase !== 'inactive') return;
  const encounterId = ai.encounterId ?? null;
  if (ai.foughtPilot && ai.foughtPilot.encounterId === encounterId) return;
  if (target.team !== player.team && !isPilotsJob(state, attacker, target)) return;
  // A ship the pilot shot first while it was minding its business is still that pilot's victim.
  if (readPlayerFirstHitTruth(attacker, currentPlayerRewardIdentity(state, player),
    state.simTime)?.targetHostileToPlayer === false) return;
  ai.foughtPilot = { encounterId };
}

/** The hauler in the pilot's live encounter, or the ship an active contract is about. */
function isPilotsJob(state, attacker, target) {
  const encounterId = attacker.data.ai.encounterId;
  const live = encounterId == null ? null : state.encounterDirector?.live?.[encounterId];
  if (live && live.phase !== 'done' && live.roles?.[target.id] === 'hauler') return true;
  const missionId = target.data?.missionId;
  if (missionId == null || target.team === attacker.team) return false;
  return !!state.missions?.active?.some((row) => row.id === missionId && row.status === 'active');
}
