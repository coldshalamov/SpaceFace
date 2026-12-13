// Every host uses the same gameplay defaults. Tests may select an explicit
// set of systems without changing the rules of those systems.

/** @typedef {{ combat: Record<string, boolean>, massline2: Record<string, boolean>, travel: Record<string, boolean>, fields: Record<string, boolean>, planets: Record<string, boolean> }} FeatureConfig */

/** Production browser defaults, written explicitly (no env derivation). */
export const PRODUCTION_FEATURES = Object.freeze({
  combat: Object.freeze({
    missileV2: true,
    weakPoints: true,
    whipDamage: true,
    weaponImpulseConsequences: true,
    // Authoritative heat vent lockout — profile-driven, not typeof window (N1).
    weaponHeatVent: true,
    // Hull-burst overhaul slice A: the rules that make a knocked-loose hull a projectile (credit held
    // for the whole flight, free spin, bounce, hull-on-hull knock; more land behind this switch). Profile-driven like the rest.
    tumbleFling: true,
    // Hull-burst overhaul slice A: kill loot homes after a beat from any distance; refused ore pays credits.
    arcadeLoot: true,
    // Hull-burst overhaul slice D: kill loot goes to a separate salvage bay, cashed in at the dock.
    salvageBay: true,
  }),
  massline2: Object.freeze({
    enabled: true,
    fireControl: true,
    throw: true,
    contextAttach: true,
    tumble: true,
    impactDamage: true,
    cloak: true,
    lootShards: true,
    terrainAnchors: true,
    jettisonImpulse: true,
    bombPropulsion: true,
    hitchhiking: true,
    // PQ-029 / SF-27: fitted Tractor heads use a bounded overdamped rope profile.
    masslineHeadTractor: true,
    // PQ-029 / SF-27: fitted Elastic Whip heads use a lively spring-energy profile.
    masslineHeadElasticWhip: true,
    // PQ-029 / SF-27: fitted Frame Couplers exchange bounded momentum on a taut line.
    masslineHeadFrameCoupler: true,
    // PQ-030 / SF-28: fitted Monofilament Sweep heads turn a taut rope crossing into a cut.
    masslineHeadMonofilamentSweep: true,
    // PQ-030 / SF-28: fitted Transverse Snare heads deploy one visible crossing line.
    masslineHeadTransverseSnare: true,
    // PQ-031 / SF-29: fitted Twin Bridle heads bind two selected world bodies with one rope.
    masslineHeadTwinBridle: true,
  }),
  travel: Object.freeze({
    travelBurn: true,
    boostNeverBrakes: true,
    dashMomentum: true,
    laneBoost: true,
  }),
  // Continuous field powers (PQ-012 family) — shipped ON, profile-driven, never typeof window (D87).
  fields: Object.freeze({
    enabled: true,
  }),
  // Authored planetary site (PQ-013, the Anvil) — shipped ON under the same profile law.
  planets: Object.freeze({
    enabled: true,
  }),
});

export const RUNTIME_PROFILES = Object.freeze({
  production: Object.freeze({
    id: 'production',
    label: 'Production',
    features: PRODUCTION_FEATURES,
    systemSet: 'production',
    description: 'Shipped player gameplay: full authoritative system set + browser feature defaults.',
  }),
});

export const DEFAULT_RUNTIME_PROFILE_ID = 'production';

export function getRuntimeProfile(profileId = DEFAULT_RUNTIME_PROFILE_ID) {
  const id = typeof profileId === 'string' && profileId ? profileId : DEFAULT_RUNTIME_PROFILE_ID;
  // Accept stale launch settings without ever starting a different simulation.
  const profile = id === 'legacy47a' || id === DEFAULT_RUNTIME_PROFILE_ID ? RUNTIME_PROFILES.production : null;
  if (!profile) {
    throw new Error(`Unknown runtime profile: ${id}`);
  }
  return profile;
}

/** Deep-freeze-safe clone of a profile's feature config (plain mutable maps for seeding). */
export function cloneFeatureConfig(features) {
  const src = features || PRODUCTION_FEATURES;
  return {
    combat: { ...src.combat },
    massline2: { ...src.massline2 },
    travel: { ...src.travel },
    // A partial config that predates the fields family must read OFF, not inherit a stale map.
    fields: { enabled: false, ...(src.fields || {}) },
    planets: { enabled: false, ...(src.planets || {}) },
  };
}

/** Immutable snapshot suitable for binding onto a runtime instance. */
export function freezeFeatureConfig(features) {
  const c = cloneFeatureConfig(features);
  return Object.freeze({
    combat: Object.freeze({ ...c.combat }),
    massline2: Object.freeze({ ...c.massline2 }),
    travel: Object.freeze({ ...c.travel }),
    fields: Object.freeze({ ...c.fields }),
    planets: Object.freeze({ ...c.planets }),
  });
}
