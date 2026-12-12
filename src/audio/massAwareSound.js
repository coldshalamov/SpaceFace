// Impact pitch, Line tension and material cues shared by gameplay and the mixer.
const LN_100 = Math.log(100);

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

// =============================================================================================
// 1. Impact material pairs & reduced-mass pitch
// =============================================================================================

export const IMPACT_MATERIAL_PAIRS = Object.freeze([
  'metal-metal',
  'metal-rock',
  'rock-rock',
  'ice',
]);

export const IMPACT_PAIR_FAMILIES = Object.freeze({
  'metal-metal': Object.freeze({
    family: 'metal-metal',
    recipeOverride: null,
    sampleFamily: 'hull',
    stationSampleFamily: 'station',
  }),
  'metal-rock': Object.freeze({
    family: 'metal-rock',
    recipeOverride: null,
    sampleFamily: 'rock',
  }),
  'rock-rock': Object.freeze({
    family: 'rock-rock',
    recipeOverride: 'sfx_impact_rock_rock',
    sampleFamily: 'rock-rock',
  }),
  ice: Object.freeze({
    family: 'ice',
    recipeOverride: 'sfx_impact_ice',
    sampleFamily: 'ice',
  }),
});

export const REDUCED_MASS_PITCH = Object.freeze({
  REF_MASS_T: 1,
  HEAVY_MASS_T: 100,
  SEMITONES_1_TO_100: -12,
  LOG_SLOPE: -1 / LN_100,
});

/**
 * Effective two-body reduced mass μ = (mA * mB) / (mA + mB).
 * Handles immovable bodies represented by Infinity and clamps invalid/non-positive inputs
 * safely to a finite positive fallback.
 */
export function collisionReducedMass(massA, massB, fallbackStationMass = 400) {
  const fallback = Number.isFinite(fallbackStationMass) && fallbackStationMass > 0
    ? fallbackStationMass
    : 400;
  const aInf = massA === Infinity;
  const bInf = massB === Infinity;
  const aNum = Number(massA);
  const bNum = Number(massB);
  const aValid = Number.isFinite(aNum) && aNum > 0;
  const bValid = Number.isFinite(bNum) && bNum > 0;

  if (aInf && bInf) return fallback;
  if (aInf && bValid) return bNum;
  if (bInf && aValid) return aNum;
  if (aValid && bValid) return (aNum * bNum) / (aNum + bNum);
  if (aValid) return aNum;
  if (bValid) return bNum;
  return fallback;
}

/**
 * Monotonic log-scale pitch law: -12 semitones (-1 octave, factor 0.5) from 1 t to 100 t.
 */
export function reducedMassPitchRate(reducedMass, baseRateAt1T = 1.6, minRate = 0.45, maxRate = 1.8) {
  const m = Math.max(0.1, Number.isFinite(reducedMass) && reducedMass > 0 ? reducedMass : 1);
  const octaves = -Math.log(m) / LN_100;
  const raw = baseRateAt1T * Math.pow(2, octaves);
  return clamp(raw, minRate, maxRate);
}

const ICE_SUBSTRINGS = Object.freeze(['comet', 'cryo', 'volatile', 'frost', 'glacier']);
const METAL_OVERRIDE_SUBSTRINGS = Object.freeze(['metallic_ore', 'metal', 'steel', 'hull', 'armor', 'armour']);
const ROCK_SUBSTRINGS = Object.freeze([
  'asteroid', 'rock', 'stone', 'terrain', 'world', 'silicate',
  'cooked_rock', 'bloom_husk', 'boulder', 'slag', 'crystal', 'calcite',
]);

function hasIceToken(str, words) {
  if (!str) return false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'ice' || w === 'icy' || w.startsWith('ice')) return true;
  }
  for (let i = 0; i < ICE_SUBSTRINGS.length; i++) {
    if (str.includes(ICE_SUBSTRINGS[i])) return true;
  }
  return false;
}

function hasMetalOverrideToken(str) {
  if (!str) return false;
  for (let i = 0; i < METAL_OVERRIDE_SUBSTRINGS.length; i++) {
    if (str.includes(METAL_OVERRIDE_SUBSTRINGS[i])) return true;
  }
  return false;
}

function hasRockToken(str, words) {
  if (!str) return false;
  for (let i = 0; i < words.length; i++) {
    if (words[i] === 'ore') return true;
  }
  for (let i = 0; i < ROCK_SUBSTRINGS.length; i++) {
    if (str.includes(ROCK_SUBSTRINGS[i])) return true;
  }
  return false;
}

function classifyField(raw) {
  if (raw == null || raw === '') return null;
  const str = String(raw).toLowerCase().trim();
  if (!str) return null;
  const words = str.split(/[^a-z0-9]+/).filter(Boolean);
  if (hasIceToken(str, words)) return 'ice';
  if (hasMetalOverrideToken(str)) return 'metal';
  if (hasRockToken(str, words)) return 'rock';
  return null;
}

/**
 * Classify one colliding body's acoustic surface into 'ice' | 'rock' | 'metal'.
 * Substance outranks material, which outranks generic entity type, so an icy or
 * metallic-ore asteroid reads by its actual material rather than its generic type.
 */
export function classifyCollisionSurface(type, material, substance) {
  const fromSubstance = classifyField(substance);
  if (fromSubstance) return fromSubstance;
  const fromMaterial = classifyField(material);
  if (fromMaterial) return fromMaterial;
  const fromType = classifyField(type);
  if (fromType) return fromType;
  return 'metal';
}

/**
 * Resolve two colliding bodies into one of the four CX-066 impact material pairs:
 * 'metal-metal' | 'metal-rock' | 'rock-rock' | 'ice'.
 */
export function resolveImpactMaterialPair(a = {}, b = {}) {
  const lhs = a || {};
  const rhs = b || {};
  const surfA = classifyCollisionSurface(lhs.type, lhs.material, lhs.substance);
  const surfB = classifyCollisionSurface(rhs.type, rhs.material, rhs.substance);
  if (surfA === 'ice' || surfB === 'ice') return 'ice';
  if (surfA === 'rock' && surfB === 'rock') return 'rock-rock';
  if (surfA === 'rock' || surfB === 'rock') return 'metal-rock';
  return 'metal-metal';
}

// =============================================================================================
// 2. The Line audio laws (tension creak loop + release-speed twang)
// =============================================================================================

const TAUT_PHASES = Object.freeze(['capture', 'loaded', 'overload']);

export const LINE_CREAK_LOOP = Object.freeze({
  SILENCE: 0.0001,
  BASE_FILTER_HZ: 220,
  SPAN_FILTER_HZ: 600,
  FILTER_Q: 7.5,
  BASE_LFO_HZ: 1.8,
  SPAN_LFO_HZ: 7.7,
  GAIN_BASE: 0.004,
  GAIN_SPAN: 0.091,
  MOTION_REDUCE: 0.55,
  ATTACK_S: 0.05,
  RELEASE_S: 1 / 60,
});

/**
 * Pure resolver for the continuous Line tension creak strand.
 * Filter pitch, stick-slip LFO cadence, and gain all climb monotonically with Line tension.
 */
export function resolveLineCreakLoop(input = {}) {
  const src = input || {};
  const tether = src.tether && typeof src.tether === 'object' ? src.tether : null;
  let playing = false;
  let effTension = 0;

  if (tether) {
    const phase = String(tether.phase || '');
    const taut = TAUT_PHASES.includes(phase);
    const tetherPlaying = tether.active === true || taut;
    playing = src.playing === true || (tetherPlaying && src.playing !== false);
    if (playing) {
      const raw = Number.isFinite(tether.load)
        ? tether.load
        : Number.isFinite(tether.strain)
          ? tether.strain
          : Number.isFinite(src.tension)
            ? src.tension
            : 0;
      const tow = Number.isFinite(src.towMass)
        ? src.towMass
        : Number(tether.towMass != null ? tether.towMass : tether.towedMass);
      const towLift = taut && Number.isFinite(tow) && tow > 0 ? clamp(tow / 200, 0.2, 1) : 0;
      effTension = Math.max(clamp(raw, 0, 1.25), towLift);
    }
  } else {
    const hasTension = Number.isFinite(src.tension) && src.tension >= 0;
    playing = src.playing === true || (hasTension && src.playing !== false);
    effTension = playing && Number.isFinite(src.tension) ? clamp(src.tension, 0, 1.25) : 0;
  }

  const motionScale = src.motionReduce ? LINE_CREAK_LOOP.MOTION_REDUCE : 1;
  const duckScale = Number.isFinite(src.duck) ? clamp(src.duck, 0, 1) : 1;
  const pitchHz = 90 + effTension * 220;
  const creakFilterHz = LINE_CREAK_LOOP.BASE_FILTER_HZ + effTension * LINE_CREAK_LOOP.SPAN_FILTER_HZ;
  const creakLfoHz = LINE_CREAK_LOOP.BASE_LFO_HZ + Math.min(effTension, 1.25) * LINE_CREAK_LOOP.SPAN_LFO_HZ;
  const creakGain = playing
    ? (LINE_CREAK_LOOP.GAIN_BASE + Math.pow(Math.min(effTension, 1), 1.2) * LINE_CREAK_LOOP.GAIN_SPAN)
      * motionScale * duckScale
    : LINE_CREAK_LOOP.SILENCE;
  const rampS = playing ? LINE_CREAK_LOOP.ATTACK_S : LINE_CREAK_LOOP.RELEASE_S;

  return Object.freeze({
    schema: 'spaceface.lineCreakLoop.v1',
    playing,
    tension: effTension,
    pitchHz,
    creakFilterHz,
    creakLfoHz,
    creakGain,
    gain: creakGain,
    rampS,
  });
}

export const LINE_RELEASE_TWANG = Object.freeze({
  RECIPE_ID: 'sfx_tether_twang',
  MIN_GAIN: 0.24,
  MAX_GAIN: 0.95,
  NEUTRAL_GAIN: 0.55,
  REF_SPEED: 220,
  MIN_RATE: 0.86,
  MAX_RATE: 1.38,
  NEUTRAL_RATE: 1.0,
});

/**
 * Extract release speed from a tether cut/release event payload in canonical priority order.
 * Returns null when no speed telemetry is present so callers fall back to neutral twang.
 */
export function readLineReleaseSpeed(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (Number.isFinite(payload.releaseSpeed)) return Math.max(0, payload.releaseSpeed);
  if (Number.isFinite(payload.speed)) return Math.max(0, payload.speed);
  const hasTan = Number.isFinite(payload.tangentialSpeed);
  const hasRad = Number.isFinite(payload.radialSpeed);
  if (hasTan || hasRad) {
    return Math.max(0, Math.hypot(hasTan ? payload.tangentialSpeed : 0, hasRad ? payload.radialSpeed : 0));
  }
  if (Number.isFinite(payload.playerSpeed)) return Math.max(0, payload.playerSpeed);
  const vel = payload.velocity;
  if (vel && typeof vel === 'object' && Number.isFinite(vel.x) && Number.isFinite(vel.z)) {
    return Math.max(0, Math.hypot(vel.x, vel.z));
  }
  return null;
}

/**
 * Map a Line cut/release payload's release speed onto twang loudness and pitch rate.
 */
export function resolveLineReleaseTwang(payload = {}) {
  const speed = readLineReleaseSpeed(payload);
  if (speed == null) {
    return Object.freeze({
      schema: 'spaceface.lineReleaseTwang.v1',
      recipeId: LINE_RELEASE_TWANG.RECIPE_ID,
      speed: null,
      speedNorm: null,
      gain: LINE_RELEASE_TWANG.NEUTRAL_GAIN,
      rate: LINE_RELEASE_TWANG.NEUTRAL_RATE,
    });
  }
  const speedNorm = clamp(speed / LINE_RELEASE_TWANG.REF_SPEED, 0, 1);
  const u = Math.pow(speedNorm, 0.85);
  const gain = round3(LINE_RELEASE_TWANG.MIN_GAIN + (LINE_RELEASE_TWANG.MAX_GAIN - LINE_RELEASE_TWANG.MIN_GAIN) * u);
  const rate = round3(LINE_RELEASE_TWANG.MIN_RATE + (LINE_RELEASE_TWANG.MAX_RATE - LINE_RELEASE_TWANG.MIN_RATE) * u);
  return Object.freeze({
    schema: 'spaceface.lineReleaseTwang.v1',
    recipeId: LINE_RELEASE_TWANG.RECIPE_ID,
    speed,
    speedNorm: round3(speedNorm),
    gain,
    rate,
  });
}

// =============================================================================================
// 3. Five power audio signatures & Bomb blink-tick cadence
// =============================================================================================

export const POWER_AUDIO_SIGNATURES = Object.freeze({
  pull: Object.freeze({
    id: 'pull',
    recipeId: 'sfx_field_deploy_well',
    loopRecipeId: 'sfx_field_loop_well',
    character: 'inward suck rising in pitch',
  }),
  shove: Object.freeze({
    id: 'shove',
    recipeId: 'sfx_field_deploy_repulsor',
    loopRecipeId: 'sfx_field_loop_repulsor',
    character: 'three pressure-front thumps',
  }),
  pin: Object.freeze({
    id: 'pin',
    recipeId: 'sfx_massseed_deploy',
    loopRecipeId: null,
    character: 'bolt whine + stake clank',
  }),
  bomb: Object.freeze({
    id: 'bomb',
    recipeId: 'sfx_power_bomb_signature',
    blastRecipeId: 'sfx_bomb_frag_burst',
    tickRecipeId: 'sfx_bomb_blink_tick',
    character: 'accelerating blink tick -> blast',
  }),
  plow: Object.freeze({
    id: 'plow',
    recipeId: 'sfx_field_deploy_cone',
    loopRecipeId: 'sfx_field_loop_cone',
    character: 'electric grind under arcs',
  }),
});

export const BOMB_BLINK_CADENCE = Object.freeze({
  WINDOW_S: 1.8,
  MAX_INTERVAL_S: 0.36,
  MIN_INTERVAL_S: 0.065,
  BASE_RATE: 1.0,
  MAX_RATE: 1.48,
  GAIN_MIN: 0.34,
  GAIN_MAX: 0.68,
  TICK_RECIPE_ID: 'sfx_bomb_blink_tick',
});

/**
 * Accelerating countdown blink-tick step for an armed bomb approaching detonation.
 * Interval shrinks quadratically while pitch rate and gain climb linearly to urgency = 1.
 */
export function resolveBombBlinkStep(remainingS, windowS = BOMB_BLINK_CADENCE.WINDOW_S) {
  const win = Math.max(0.05, Number.isFinite(windowS) ? windowS : BOMB_BLINK_CADENCE.WINDOW_S);
  const u = clamp(remainingS / win, 0, 1);
  const urgency = 1 - u;
  const intervalS = BOMB_BLINK_CADENCE.MIN_INTERVAL_S
    + (BOMB_BLINK_CADENCE.MAX_INTERVAL_S - BOMB_BLINK_CADENCE.MIN_INTERVAL_S) * u * u;
  const rate = BOMB_BLINK_CADENCE.BASE_RATE
    + (BOMB_BLINK_CADENCE.MAX_RATE - BOMB_BLINK_CADENCE.BASE_RATE) * urgency;
  const gain = BOMB_BLINK_CADENCE.GAIN_MIN
    + (BOMB_BLINK_CADENCE.GAIN_MAX - BOMB_BLINK_CADENCE.GAIN_MIN) * urgency;
  return Object.freeze({ intervalS, rate, gain, urgency });
}
