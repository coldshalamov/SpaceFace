// Pointer-tool lane projection shared by flight HUD hit-testing and world-object gestures.
// Read-only presentation helper: it never imports the input system or mutates sim state.
import { massline2Flag } from '../data/featureFlags.js';
import { isThrowArmPayload } from './throwReadModel.js';
import { isBeamTargetEligible } from '../core/miningBeamTargetingRead.js';
import { interactionProfileForEntity } from '../data/entityInteractionProfiles.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';

function pointerBeamLane(state, entity) {
  if (isBeamTargetEligible(entity, state)) return true;
  if (!entity) return false;
  const profile = interactionProfileForEntity(entity);
  return !!(profile.beamExtractable === true
    && !(entity.data && entity.data.opticMaterial));
}

function canAimAttachedThrow(state) {
  return massline2Flag('throw') && isThrowArmPayload(state);
}

export function initialMouseToolLane(state, id) {
  // The active line offers an aimed release regardless of the object at the aim point.
  if (canAimAttachedThrow(state)) return 'sling';
  if (id != null) {
    const entity = resolveWorldPresentationEntity(state, id);
    if (entity && pointerBeamLane(state, entity)) return 'beam';
  }
  return 'inspect';
}
