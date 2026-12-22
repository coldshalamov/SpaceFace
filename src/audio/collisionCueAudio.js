// Collision weight -> cue resolution, moved whole out of audioSystem.js
// (FND-STRUCT-SPLIT-AUDIO): the acoustic-mass pitch/loudness law and its tier table.
// audioSystem keeps a one-line resolveCollisionCue wrapper so its public import does
// not move.
import { COLLISION_CUE } from '../data/collisionCue.js';
import {
  IMPACT_PAIR_FAMILIES,
  collisionReducedMass,
  reducedMassPitchRate,
  resolveImpactMaterialPair,
} from './massAwareSound.js';

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }


const COLLISION_TIER_RECIPES = Object.freeze({
  kiss: 'sfx_dock_clunk',
  knock: 'sfx_mining_impact',
  slam: 'sfx_explosion_small',
  broadside: 'sfx_explosion_large',
});

// Optic lattice contacts (build_map §24 "the picture and the sound"): one voice per response
// kind so the player can hear which answer the field gave — stone and darkened prisms eat the
// bolt (thud), metal throws it back (ping), a live diamond cracks into its splinter ring.
// `absorb` covers every refusal (`reason` stone/spent/generation/family): the bolt died on the
// surface either way, so all of them land as the same dull thud.
export const OPTIC_CONTACT_RECIPES = Object.freeze({
  absorb: 'sfx_optic_absorb',
  reflect: 'sfx_optic_reflect',
  prism: 'sfx_optic_split',
});
// A healed prism gets a soft shimmer under the contact family — a recovery whisper, not a hit.
export const OPTIC_REKINDLE_RECIPE = 'sfx_optic_rekindle';

// Contact-cue admission (see _admitCollisionCue): ~100 ms between the same pair's voices —
// the VFX contact-spark cadence — with an escalation escape so a real slam inside the window
// still plays over the grind it interrupted.
export const COLLISION_CUE_COOLDOWN_TICKS = 6;
export const COLLISION_CUE_UPGRADE_RATIO = 1.5;
export const COLLISION_CUE_PAIR_CAP = 128;

function collisionAcousticMass(mass, type) {
  if (mass === Infinity) return Infinity;
  if (type === 'station') return COLLISION_CUE.ACOUSTIC_MASS_STATION;
  if (type === 'asteroid') return COLLISION_CUE.ACOUSTIC_MASS_ASTEROID;
  return Number.isFinite(mass) && mass > 0 ? mass : COLLISION_CUE.ACOUSTIC_MASS_UNKNOWN;
}

// Contact-admission scratches — _onCollision fills these per admitted contact and every
// callee (resolveCollisionCue, play, _applyWeightDuck) only reads fields synchronously, so
// the literals never escape.
export const _collisionCueArg = {
  dp: 0,
  impulse: 0,
  massA: null,
  massB: null,
  typeA: undefined,
  typeB: undefined,
  materialA: undefined,
  materialB: undefined,
  substanceA: undefined,
  substanceB: undefined,
  closingSpeed: undefined,
  hullDamage: undefined,
};
export const _collisionPlayOpts = {
  position: null,
  gain: 1,
  rate: 1,
  ladderId: undefined,
  forcePitchSpread: true,
};
export const _collisionDuckArg = {
  mass: 0,
  dp: 0,
  importance: 0,
};

export function resolveCollisionCue(input) {
  const src = input || {};
  const massA = collisionAcousticMass(src.massA, src.typeA);
  const massB = collisionAcousticMass(src.massB, src.typeB);
  const finiteMassA = Number.isFinite(massA) ? massA : COLLISION_CUE.ACOUSTIC_MASS_STATION;
  const finiteMassB = Number.isFinite(massB) ? massB : COLLISION_CUE.ACOUSTIC_MASS_STATION;
  const acousticMass = Math.max(finiteMassA, finiteMassB);
  const reducedMass = collisionReducedMass(massA, massB, COLLISION_CUE.ACOUSTIC_MASS_STATION);
  const dp = Number.isFinite(src.dp) ? src.dp : Number.isFinite(src.impulse) ? src.impulse : 0;
  // Force axis for the pitch bend. Pre-solve closing speed is the receipt's true "how hard" —
  // dp is capped by the per-tick solver clamp, so a 150 WU/s ram can otherwise read as a 40 WU/s
  // nudge. Receipts without a speed field fall back to the dp
  // tier axis. sqrt shaping matches the feel ramp so a scrape is a tick and a slam is a beat.
  const forceU = Number.isFinite(src.closingSpeed) && src.closingSpeed > 0
    ? Math.sqrt(clamp(
      (src.closingSpeed - COLLISION_CUE.SPEED_TOUCH)
        / (COLLISION_CUE.SPEED_SLAM - COLLISION_CUE.SPEED_TOUCH),
      0,
      1,
    ))
    : dp > COLLISION_CUE.TIER_KISS_DP
      ? Math.sqrt(clamp(
        Math.log(dp / COLLISION_CUE.TIER_KISS_DP)
          / Math.log(COLLISION_CUE.TIER_SLAM_DP / COLLISION_CUE.TIER_KISS_DP),
        0,
        1,
      ))
      : 0;
  // CX-066: pitch scales monotonically from reduced mass on a log scale (~-12 semitones from
  // 1 to 100 tonnes), then darkens further with closing-speed/impulse force.
  const massRate = reducedMassPitchRate(
    reducedMass,
    COLLISION_CUE.RATE_LIGHT,
    COLLISION_CUE.RATE_MIN,
    COLLISION_CUE.RATE_MAX,
  );
  const rate = clamp(
    massRate * Math.pow(COLLISION_CUE.RATE_FORCE_MIN, forceU),
    COLLISION_CUE.RATE_MIN,
    COLLISION_CUE.RATE_MAX,
  );
  // Loudness rides exchanged momentum; §22 B5 adds the same pre-solve energy axis the pitch bend
  // reads — the solver caps dp near mass·40, so a 150 WU/s slam and a 40 WU/s nudge carried the
  // same loudNorm before. Only receipts that actually carry a closing speed earn the blend:
  // a legacy dp-only receipt keeps the untouched loudness law.
  // forceU is sqrt-shaped like the pitch bend; loudness squares it back to the linear speed
  // axis so the slam sits a real gain step above the nudge, not a rounding error.
  const energyNorm = Number.isFinite(src.closingSpeed) && src.closingSpeed > 0 ? forceU * forceU : 0;
  const loudNorm = Math.max(Math.sqrt(clamp(dp / COLLISION_CUE.DP_FULL, 0, 1)), energyNorm);
  const gain = clamp(
    COLLISION_CUE.GAIN_MIN + (COLLISION_CUE.GAIN_MAX - COLLISION_CUE.GAIN_MIN) * loudNorm,
    COLLISION_CUE.GAIN_MIN,
    COLLISION_CUE.GAIN_MAX,
  );
  const heavy = acousticMass >= COLLISION_CUE.TIER_HEAVY_MASS;
  const slammed = dp >= COLLISION_CUE.TIER_SLAM_DP;
  // The kiss test comes FIRST and outranks mass. Touching a station is a clunk, not a whisper-quiet
  // explosion: how HARD it was picks the recipe, how HEAVY it was picks the pitch. Letting `heavy`
  // reach 'slam' at dp 40 gave a docking nudge an explosion sample played at gain 0.087.
  const tier = dp <= COLLISION_CUE.TIER_KISS_DP
    ? 'kiss'
    : slammed && heavy
      ? 'broadside'
      : slammed || heavy
        ? 'slam'
        : 'knock';
  // CX-066 material-pair family selection: metal-metal, metal-rock, rock-rock, ice.
  const materialPair = resolveImpactMaterialPair(
    { type: src.typeA, material: src.materialA, substance: src.substanceA },
    { type: src.typeB, material: src.materialB, substance: src.substanceB },
  );
  const pairFamily = IMPACT_PAIR_FAMILIES[materialPair] || IMPACT_PAIR_FAMILIES['metal-metal'];
  // PQ-158.01 impact ladder (additive — the tier/recipe/rate/gain law above is untouched): the
  // MATERIAL says which designed sample family plays, the FORCE band says which rung. Force rides
  // the same dp boundaries the tier law already established; material is the heavier participant's
  // surface class, stations outranking rocks outranking bare hulls.
  const material = src.typeA === 'station' || src.typeB === 'station'
    ? 'station'
    : src.typeA === 'asteroid' || src.typeB === 'asteroid'
      ? 'rock'
      : 'hull';
  const weight = dp <= COLLISION_CUE.TIER_KISS_DP
    ? 'light'
    : dp <= COLLISION_CUE.TIER_SLAM_DP
      ? 'medium'
      : 'heavy';
  const ladderId = pairFamily.recipeOverride ? null : `ladder_${material}_${weight}`;
  const terrainGlance = (material === 'rock' || material === 'station')
    && !(Number(src.hullDamage) > 0)
    && Number.isFinite(src.closingSpeed)
    && src.closingSpeed >= 0
    && src.closingSpeed <= COLLISION_CUE.SCRAPE_SPEED;
  const resolvedTier = terrainGlance ? 'scrape' : tier;
  const recipeId = terrainGlance
    ? 'sfx_hull_scrape'
    : (pairFamily.recipeOverride || COLLISION_TIER_RECIPES[tier]);
  return Object.freeze({
    recipeId,
    rate,
    gain,
    acousticMass,
    reducedMass,
    materialPair,
    sampleFamily: pairFamily.family,
    tier: resolvedTier,
    material,
    weight,
    ladderId: terrainGlance ? null : ladderId,
    forceU,
  });
}

