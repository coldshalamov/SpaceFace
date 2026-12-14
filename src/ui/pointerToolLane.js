// src/ui/pointerToolLane.js — which tool the mouse means right now: 'sling' (a held body the
// Rope key lets go; there is no aimed throw, owner ruling 2026-12-13), 'beam' (the mining/weld
// beam), or 'inspect'. Extracted leafward from
// src/systems/input.js: this is a presentation read of sim state with no input-tick coupling —
// the input system never consumed it, so the title thread must not evaluate the input system
// to answer it (boot-diet gate, scripts/build-bundle.mjs).
//
// The lane arbitration itself reads the two owning read models (masslineThrow's throw-arm
// predicate, miningBeamTargetingRead's beam eligibility) rather than restating them here, so
// the verb the chip names is the verb the sim will actually run.

import { isThrowArmPayload } from '../systems/masslineThrow.js';
import { isBeamTargetEligible } from '../systems/miningBeamTargetingRead.js';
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
  return isThrowArmPayload(state);
}

export function initialMouseToolLane(state, id) {
  // A held body: whatever the pointer is on, the Rope key lets it go.
  if (canAimAttachedThrow(state)) return 'sling';
  if (id != null) {
    const entity = resolveWorldPresentationEntity(state, id);
    if (entity && pointerBeamLane(state, entity)) return 'beam';
  }
  return 'inspect';
}
