// Listener-relative audio residency. Distant world mix stays abstract;
// combat and UI voices stay exact.

import { PRESENTATION_TIER } from '../world/activityClassification.js';

const NO_OPTIONS = Object.freeze({});

export function entityNeedsExactAudio(entity, options = NO_OPTIONS) {
  if (!entity || entity.alive === false) return false;
  if (options.forceExact === true) return true;
  if (entity.isPlayer === true || entity.id === options.playerId) return true;
  // Activity classification pins entities whose sound is immediately relevant to the player
  // (target, aggro, recent damage, tether, escort, or security response), even beyond the
  // presentation residency set. Preserve those exact voices before consulting that set.
  if (entity.activity && entity.activity.pinnedExact === true) return true;
  if (options.combatId != null && entity.id === options.combatId) return true;
  if (options.uiVoiceId != null && entity.id === options.uiVoiceId) return true;
  if (options.activeSet && typeof options.activeSet.has === 'function') {
    if (options.activeSet.has(entity.id)) return true;
  }
  const tier = entity.activity && entity.activity.presentationTier;
  return tier === PRESENTATION_TIER.R0_GLASS || tier === PRESENTATION_TIER.R1_RUNWAY;
}

export function entityNeedsAudioUpdate(entity, options = NO_OPTIONS) {
  return entityNeedsExactAudio(entity, options);
}
