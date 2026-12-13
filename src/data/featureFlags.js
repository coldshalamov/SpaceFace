// Mutable compatibility maps for callers without an instance config.
// Production defaults live in one place. Runtime overrides remain scoped.
import { PRODUCTION_FEATURES, cloneFeatureConfig } from '../runtime/runtimeProfiles.js';
import { FIELD_FLAGS } from './fields.js';
import { PLANET_FLAGS } from './planets.js';

export const COMBAT_FLAGS = { ...PRODUCTION_FEATURES.combat };

export function combatFlag(name, features) {
  if (features && features.combat) return !!features.combat[name];
  return !!COMBAT_FLAGS[name];
}

// Massline Physics Identity (Wave M2). Master `enabled` ANDed into every read.
export const MASSLINE2_FLAGS = { ...PRODUCTION_FEATURES.massline2 };

export function massline2Flag(name, features) {
  if (features && features.massline2) {
    return !!(features.massline2.enabled && features.massline2[name]);
  }
  return !!(MASSLINE2_FLAGS.enabled && MASSLINE2_FLAGS[name]);
}

// Travel Burn (Universe Atlas Wave 1). Load-bearing on both golden flight paths when enabled.
export const TRAVEL_FLAGS = { ...PRODUCTION_FEATURES.travel };

export function travelFlag(name, features) {
  if (features && features.travel) return !!features.travel[name];
  return !!TRAVEL_FLAGS[name];
}

/** Snapshot mutable MAP values for restore (tests / multi-runtime dispose). */
export function snapshotFeatureMaps() {
  return {
    combat: { ...COMBAT_FLAGS },
    massline2: { ...MASSLINE2_FLAGS },
    travel: { ...TRAVEL_FLAGS },
    fields: { ...FIELD_FLAGS },
    planets: { ...PLANET_FLAGS },
  };
}

/** Restore MAP values from a snapshotFeatureMaps() result. */
export function restoreFeatureMaps(snapshot) {
  if (!snapshot) return;
  Object.assign(COMBAT_FLAGS, snapshot.combat);
  Object.assign(MASSLINE2_FLAGS, snapshot.massline2);
  Object.assign(TRAVEL_FLAGS, snapshot.travel);
  if (snapshot.fields) Object.assign(FIELD_FLAGS, snapshot.fields);
  if (snapshot.planets) Object.assign(PLANET_FLAGS, snapshot.planets);
}

/**
 * Seed process-global flag MAPS from a profile feature config.
 * Does not replace the MAP objects (tests keep Object.assign identity).
 */
export function applyFeatureConfigToMaps(features) {
  restoreFeatureMaps(cloneFeatureConfig(features));
  return snapshotFeatureMaps();
}

/** Read current MAPS as a feature config object. */
export const featureConfigFromMaps = snapshotFeatureMaps;

export { PRODUCTION_FEATURES };
