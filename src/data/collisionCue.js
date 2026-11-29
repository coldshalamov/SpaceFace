// Shared acoustic-mass tuning for collision audio and the kill camera.
export const COLLISION_CUE = Object.freeze({
  ACOUSTIC_MASS_STATION: 400,
  ACOUSTIC_MASS_ASTEROID: 120,
  ACOUSTIC_MASS_UNKNOWN: 48,
  MASS_LIGHT: 16,
  MASS_HEAVY: 400,
  RATE_LIGHT: 1.6,
  RATE_HEAVY: 0.5,
  RATE_CURVE: 2.2,
  RATE_MIN: 0.45,
  RATE_MAX: 1.8,
  GAIN_MIN: 0.05,
  GAIN_MAX: 0.95,
  DP_FULL: 24000,
  TIER_KISS_DP: 400,
  TIER_SLAM_DP: 4000,
  TIER_HEAVY_MASS: 200,
  // Build-map §22 B5: how HARD it was also bends the pitch. The solver caps the receipt's dp near
  // mass·40 WU/s, so the force axis reads the pre-solve closing speed the receipt carries — the
  // same 8→150 WU/s ramp the feel hit-stop reads (`resolveCollisionFeel`) — and falls back to the
  // dp tier axis when a receipt does not carry one. The bend only ever darkens: a kiss keeps the
  // mass-law rate exactly, a slam lands more than an octave under it.
  SPEED_TOUCH: 8,        // WU/s — at or below a touch the mass-law rate stands untouched
  SPEED_SLAM: 150,       // WU/s — the reference slam; the bend saturates here
  RATE_FORCE_MIN: 0.45,  // ×rate at full force — ~1.15 octaves under the same bodies' kiss
  // Matches TERRAIN_CRUMPLE_LAW.threshold: at or under this closing speed a rock or station
  // contact has not started to crumple the hull, so it is a scrape rather than an impact.
  SCRAPE_SPEED: 30,
});
