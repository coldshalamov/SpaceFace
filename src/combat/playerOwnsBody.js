// Whose deed is a body's collision? One rule for the Brood and the light swarm.
import { readPlayerAssistChain } from './impulseKernel.js';

const OBSERVE_ONLY_OPTS = Object.freeze({ observeOnly: true });

export function playerOwnsBody(state, entity) {
  const playerId = state?.playerId;
  if (playerId == null || !entity) return false;
  if (entity.id === playerId) {
    // SWARM-TRUTH-1: non-boost Brood plowing pays nothing. Only an active boost ram
    // (or Ram Plate / Tow Flail) credits direct player-hull Brood plows.
    const derived = entity.data && entity.data.derived;
    return !!(
      (entity.flags && entity.flags.boosting)
      || (derived && (derived.towFlail || (Number(derived.ramDamageDealtMult) || 0) > 0))
    );
  }
  return readPlayerAssistChain(entity, state, OBSERVE_ONLY_OPTS) != null;
}
