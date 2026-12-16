// src/ui/pointerToolLane.js — which tool the mouse means right now: 'sling' (a held body the
// Rope key lets go; there is no aimed throw, owner ruling 2026-12-13), 'beam' (the mining/weld
// beam), or 'inspect'. Extracted leafward from
// src/systems/input.js: this is a presentation read of sim state with no input-tick coupling —
// the input system never consumed it, so the title thread must not evaluate the input system
// to answer it (boot-diet gate, scripts/build-bundle.mjs).
//
import { displayedPlayerLine } from '../core/inputCapture.js';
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

export function isHeldPointerTarget(state, entity) {
  const line = displayedPlayerLine(state);
  return !!entity && line?.targetId === entity.id
    && (line.targetGeneration == null || line.targetGeneration === entity.occupantGeneration);
}

// The work tool the mouse would run on this body, ignoring the rope. A held body
// still answers this: the beam can mine the rock you are anchored to.
export function pointerWorkLane(state, entity) {
  return entity && pointerBeamLane(state, entity) ? 'beam' : 'inspect';
}

export function initialMouseToolLane(state, id) {
  const entity = resolveWorldPresentationEntity(state, id);
  // F releases even a fixed anchor. The picture owns which life is held.
  if (isHeldPointerTarget(state, entity)) return 'sling';
  return pointerWorkLane(state, entity);
}
