// Whose deed is a body's collision? One rule for the Brood and the light swarm.
import { pilotLaunching } from './pilotStrike.js';
import { readPlayerAssistChain } from './impulseKernel.js';

const OBSERVE_ONLY_OPTS = Object.freeze({ observeOnly: true });

export function playerOwnsBody(state, entity) {
  const playerId = state?.playerId;
  if (playerId == null || !entity) return false;
  if (entity.id === playerId) {
    // A paid boost or a deliberate launch can drive the same strike.
    const derived = entity.data && entity.data.derived;
    return !!(
      (entity.flags && entity.flags.boosting) || pilotLaunching(state, entity)
      || (derived && (derived.towFlail || (Number(derived.ramDamageDealtMult) || 0) > 0))
    );
  }
  return readPlayerAssistChain(entity, state, OBSERVE_ONLY_OPTS) != null;
}
