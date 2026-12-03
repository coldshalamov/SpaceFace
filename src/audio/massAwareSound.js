// src/audio/massAwareSound.js — CX-066 mass-aware sound laws, Line creak/twang resolvers,
// five-power audio signatures, bomb blink-tick cadence, and deterministic offline PCM/FFT tools.
//
// Pure ES module: zero DOM, zero Three.js, zero simulation writes. Consumed by audioSystem.js
// at runtime and by headless audio verification tests in Node.js.

import {
  DISTORTION_CURVE_TANH,
  resolveDistortionCurve,
  sampleSoftclip,
  sampleTanhSaturation,
} from './synth.js';

const TWO_PI = Math.PI * 2;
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

// =============================================================================================
// 4. Deterministic offline recipe PCM renderer & radix-2 FFT spectral centroid analyzer
// =============================================================================================

function lookupRecipe(recipeById, id) {
  if (!recipeById || !id) return null;
  if (typeof recipeById.get === 'function') return recipeById.get(id) || null;
  if (Array.isArray(recipeById)) {
    for (let i = 0; i < recipeById.length; i++) {
      if (recipeById[i] && recipeById[i].id === id) return recipeById[i];
    }
    return null;
  }
  return recipeById[id] || null;
}

function waveForRecipe(recipe) {
  if (recipe.wave) return recipe.wave;
  switch (recipe.category) {
    case 'weapon': return 'sawtooth';
    case 'ui': return 'sine';
    default: return 'sine';
  }
}

function createLcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2147483648) - 1;
  };
}

function buildNoiseArray(length, color, seed) {
  const len = Math.max(1, length);
  const out = new Float32Array(len);
  const nextWhite = createLcg(seed);
  if (color === 'pink') {
    // Paul Kellet 7-pole pinking filter.
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = nextWhite();
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  } else {
    for (let i = 0; i < len; i++) out[i] = nextWhite();
  }
  return out;
}

function polyBlep(t, dt) {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function sampleOscillator(wave, phase, dt) {
  if (wave === 'sine') return Math.sin(TWO_PI * phase);
  if (wave === 'triangle') {
    if (phase < 0.25) return 4 * phase;
    if (phase < 0.75) return 2 - 4 * phase;
    return 4 * phase - 4;
  }
  if (wave === 'square') {
    const s = phase < 0.5 ? 1 : -1;
    const shifted = phase + 0.5 >= 1 ? phase - 0.5 : phase + 0.5;
    return s + polyBlep(phase, dt) - polyBlep(shifted, dt);
  }
  // sawtooth
  return (2 * phase - 1) - polyBlep(phase, dt);
}

/**
 * RBJ Audio EQ Cookbook biquad filter (Direct Form II Transposed).
 * Supports 'lowpass', 'highpass', and constant-0dB-peak 'bandpass'.
 */
function createBiquad(type, freqHz, q, sampleRate) {
  const bq = { type, b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, z1: 0, z2: 0 };
  updateBiquad(bq, freqHz, q, sampleRate);
  return bq;
}

function updateBiquad(bq, freqHz, q, sampleRate) {
  const fc = clamp(freqHz, 10, sampleRate * 0.49);
  const Q = Math.max(0.0001, Number.isFinite(q) && q > 0 ? q : 1);
  const w0 = (TWO_PI * fc) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Q);

  let b0 = 1, b1 = 0, b2 = 0;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  if (bq.type === 'lowpass') {
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = b0;
  } else if (bq.type === 'highpass') {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = b0;
  } else if (bq.type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }

  const invA0 = 1 / a0;
  bq.b0 = b0 * invA0;
  bq.b1 = b1 * invA0;
  bq.b2 = b2 * invA0;
  bq.a1 = a1 * invA0;
  bq.a2 = a2 * invA0;
}

function processBiquad(bq, x) {
  const y = bq.b0 * x + bq.z1;
  bq.z1 = bq.b1 * x - bq.a1 * y + bq.z2;
  bq.z2 = bq.b2 * x - bq.a2 * y;
  return y;
}

function evalEnvelope(t, peak, env, holdS) {
  const a = Math.max(0.001, env.attack || 0.005);
  const d = Math.max(0.005, env.decay || 0.04);
  const s = env.sustain == null ? 0 : env.sustain;
  const r = Math.max(0.01, env.release || 0.05);
  const decayTo = Math.max(0.0001, peak * (s > 0 ? s : 0.0001));
  if (t < 0) return 0;
  if (t < a) return 0.0001 + (peak - 0.0001) * (t / a);
  const dEnd = a + d;
  if (t < dEnd) return peak + (decayTo - peak) * ((t - a) / d);
  const relStart = dEnd + (holdS > 0 ? holdS : 0);
  if (t < relStart) return decayTo;
  const relEnd = relStart + r;
  if (t < relEnd) {
    const u = (t - relStart) / r;
    return decayTo * Math.pow(0.0001 / decayTo, u);
  }
  return 0;
}

function leafVoiceDurationS(recipe, holdS) {
  const env = recipe.gainEnvelope || { attack: 0.005, sustain: 0, release: 0.08 };
  const a = Math.max(0.001, env.attack || 0.005);
  const d = Math.max(0.005, env.decay || 0.04);
  const r = Math.max(0.01, env.release || 0.05);
  const isLoop = recipe.type === 'continuous_oscillator' || recipe.type === 'continuous_noise';
  const h = isLoop ? Math.max(0.05, holdS) : 0;
  return a + d + h + r + 0.02;
}

function collectLeafVoices(recipe, recipeById, startTime, gainMult, freqMult, out, depth) {
  if (!recipe || depth > 8) return;
  const repeatCount = Math.max(0, Number(recipe.repeatCount) || 0);
  const repeatIntervalS = Math.max(0, Number(recipe.repeatIntervalS) || 0);
  for (let n = 0; n <= repeatCount; n++) {
    const repStart = startTime + n * repeatIntervalS;
    if (recipe.type === 'layered') {
      const nextGain = gainMult * (recipe.gainMult || 1);
      const nextFreq = freqMult * (recipe.filterFreqMult || 1);
      for (const layerId of recipe.layers || []) {
        const child = lookupRecipe(recipeById, layerId);
        if (!child) continue;
        const merged = {
          ...child,
          gainEnvelope: recipe.gainEnvelope || child.gainEnvelope,
          filterType: recipe.filterType || child.filterType,
          filterFreq: recipe.filterFreq != null ? recipe.filterFreq : child.filterFreq,
          filterQ: recipe.filterQ != null ? recipe.filterQ : child.filterQ,
          distortionAmount: recipe.distortionAmount != null ? recipe.distortionAmount : child.distortionAmount,
          distortionCurve: recipe.distortionCurve || child.distortionCurve,
          subBass: recipe.subBass || child.subBass,
          transientClick: recipe.transientClick || child.transientClick,
          delayS: child.delayS,
        };
        const childDelay = Math.max(0, Number(child.delayS) || 0);
        collectLeafVoices(merged, recipeById, repStart + childDelay, nextGain, nextFreq, out, depth + 1);
      }
    } else {
      const leafGain = gainMult * (recipe.gainMult || 1);
      const leafFreq = freqMult * (recipe.filterFreqMult || 1);
      out.push({ recipe, startTime: repStart, gainMult: leafGain, freqMult: leafFreq });
    }
  }
}

function renderLeafIntoBuffer(pcm, sampleRate, leaf, rate, basePeak, voiceSeed, loopHoldS) {
  const { recipe, startTime, gainMult, freqMult } = leaf;
  const isLoop = recipe.type === 'continuous_oscillator' || recipe.type === 'continuous_noise';
  const holdS = isLoop ? Math.max(0.05, loopHoldS) : 0;
  const env = recipe.gainEnvelope || { attack: 0.005, sustain: 0, release: 0.08 };
  const durS = leafVoiceDurationS(recipe, holdS);
  const startIdx = Math.max(0, Math.floor(startTime * sampleRate));
  const numSamples = Math.min(pcm.length - startIdx, Math.ceil(durS * sampleRate));
  if (numSamples <= 0) return;

  const peak = Math.max(0.0001, basePeak * gainMult);
  const type = recipe.type;
  const isOsc = type === 'oscillator' || type === 'continuous_oscillator';
  const isNoise = type === 'noise_burst' || type === 'noise_filtered' || type === 'continuous_noise';
  const wave = isOsc ? waveForRecipe(recipe) : 'sine';

  // Filter setup
  const hasFilter = recipe.filterType === 'lowpass'
    || recipe.filterType === 'highpass'
    || recipe.filterType === 'bandpass';
  const baseFilterFreq = Math.max(20, (recipe.filterFreq || 1000) * (freqMult || 1));
  const filterQ = recipe.filterQ != null ? recipe.filterQ : 1;
  const filter = hasFilter ? createBiquad(recipe.filterType, baseFilterFreq, filterQ, sampleRate) : null;
  const hasFilterLfo = !!(isNoise && filter && recipe.lfoRate && recipe.lfoDepth);
  const filterLfoAmp = hasFilterLfo ? (recipe.filterFreq || 800) * recipe.lfoDepth : 0;

  // Distortion setup
  const hasDist = !!recipe.distortionAmount;
  const distAmount = recipe.distortionAmount || 0;
  const distTanh = hasDist && resolveDistortionCurve(recipe.distortionCurve) === DISTORTION_CURVE_TANH;

  // Oscillator sweep & LFO parameters
  const baseFreq = (recipe.baseFreq || 440) * rate;
  const hasSweep = !!(isOsc && recipe.freqSweep && recipe.sweepTimeS);
  const sweepFrom = hasSweep ? Math.max(1, recipe.freqSweep[0] * rate) : Math.max(1, baseFreq);
  const sweepTo = hasSweep ? Math.max(1, recipe.freqSweep[1] * rate) : Math.max(1, baseFreq);
  const sweepTimeS = hasSweep ? Math.max(1e-6, recipe.sweepTimeS) : 1;
  const sweepRatio = sweepTo / sweepFrom;
  const oscLfoRate = isOsc
    ? (recipe.lfoRate && recipe.lfoDepth ? recipe.lfoRate : recipe.freqMod ? 5.5 : 0)
    : 0;
  const oscLfoAmp = isOsc
    ? (recipe.lfoRate && recipe.lfoDepth ? recipe.lfoDepth * baseFreq : recipe.freqMod ? recipe.freqMod * baseFreq : 0)
    : 0;

  // Noise buffer (resampled at playbackRate = rate, matching AudioBufferSourceNode)
  let noiseBuf = null;
  if (isNoise) {
    const noiseLen = Math.max(64, Math.ceil(numSamples * Math.max(1, rate)) + 4);
    noiseBuf = buildNoiseArray(noiseLen, recipe.noiseColor || 'white', voiceSeed);
  }

  // Sub-bass setup
  const hasSub = !!recipe.subBass;
  const sub = hasSub && typeof recipe.subBass === 'object' ? recipe.subBass : {};
  const subStartF = hasSub ? Math.max(1, (sub.startFreq || 140) * rate) : 1;
  const subEndF = hasSub ? Math.max(1, (sub.endFreq || 30) * rate) : 1;
  const subDur = hasSub
    ? Math.max(0.06, sub.dur || (env.attack || 0.005) + (env.decay || 0.04) + (env.release || 0.3))
    : 0;
  const subWave = sub.wave || 'sine';
  const subPeak = hasSub ? peak * (sub.gain || 0.85) : 0;
  const subAttack = hasSub ? Math.min(0.02, subDur * 0.08) : 0.001;
  const subRatio = subEndF / subStartF;

  // Transient click setup (highpass noise burst at 1600 Hz)
  const hasClick = !!recipe.transientClick;
  const clickPeak = hasClick
    ? peak * (typeof recipe.transientClick === 'object' ? recipe.transientClick.gain || 0.5 : 0.5)
    : 0;
  const clickFilter = hasClick ? createBiquad('highpass', 1600, 1, sampleRate) : null;
  const nextClickNoise = hasClick ? createLcg((voiceSeed ^ 0x9e3779b9) >>> 0) : null;

  let oscPhase = 0;
  let subPhase = 0;
  let noisePos = 0;
  const invSr = 1 / sampleRate;

  for (let i = 0; i < numSamples; i++) {
    const t = i * invSr;
    const envVal = evalEnvelope(t, peak, env, holdS);
    if (envVal <= 0) continue;

    let mainSample = 0;
    if (isOsc) {
      let instFreq = hasSweep
        ? (t < sweepTimeS ? sweepFrom * Math.pow(sweepRatio, t / sweepTimeS) : sweepTo)
        : Math.max(1, baseFreq);
      if (oscLfoRate > 0) {
        instFreq += Math.sin(TWO_PI * oscLfoRate * t) * oscLfoAmp;
      }
      instFreq = clamp(instFreq, 1, sampleRate * 0.48);
      const dt = instFreq * invSr;
      mainSample = sampleOscillator(wave, oscPhase, dt);
      oscPhase += dt;
      if (oscPhase >= 1) oscPhase -= Math.floor(oscPhase);
    } else if (isNoise && noiseBuf) {
      const idx0 = Math.floor(noisePos) % noiseBuf.length;
      const idx1 = (idx0 + 1) % noiseBuf.length;
      const frac = noisePos - Math.floor(noisePos);
      mainSample = noiseBuf[idx0] + (noiseBuf[idx1] - noiseBuf[idx0]) * frac;
      noisePos += rate;
    }

    if (hasDist) {
      const x = clamp(mainSample, -1, 1);
      mainSample = distTanh ? sampleTanhSaturation(x, distAmount) : sampleSoftclip(x, distAmount);
    }

    if (filter) {
      if (hasFilterLfo && (i & 3) === 0) {
        const modFreq = clamp(
          baseFilterFreq + Math.sin(TWO_PI * recipe.lfoRate * t) * filterLfoAmp,
          20,
          sampleRate * 0.48,
        );
        updateBiquad(filter, modFreq, filterQ, sampleRate);
      }
      mainSample = processBiquad(filter, mainSample);
    }

    let voiceSum = mainSample;

    if (hasSub && t <= subDur) {
      const subFreq = clamp(subStartF * Math.pow(subRatio, t / subDur), 1, sampleRate * 0.48);
      const subDt = subFreq * invSr;
      const subRaw = sampleOscillator(subWave, subPhase, subDt);
      subPhase += subDt;
      if (subPhase >= 1) subPhase -= Math.floor(subPhase);
      let subEnv = 0;
      if (t < subAttack) {
        subEnv = 0.0001 + (subPeak - 0.0001) * (t / subAttack);
      } else {
        const u = Math.min(1, (t - subAttack) / Math.max(1e-6, subDur - subAttack));
        subEnv = subPeak * Math.pow(0.0001 / Math.max(0.0001, subPeak), u);
      }
      voiceSum += subRaw * subEnv;
    }

    if (hasClick && t <= 0.015) {
      const clickRaw = processBiquad(clickFilter, nextClickNoise());
      let clickEnv = 0;
      if (t < 0.002) {
        clickEnv = 0.0001 + (clickPeak - 0.0001) * (t / 0.002);
      } else {
        const u = Math.min(1, (t - 0.002) / 0.013);
        clickEnv = clickPeak * Math.pow(0.0001 / Math.max(0.0001, clickPeak), u);
      }
      voiceSum += clickRaw * clickEnv;
    }

    pcm[startIdx + i] += voiceSum * envVal;
  }
}

/**
 * Deterministic offline PCM renderer for any SpaceFace synth recipe (including layered
 * recipes with delayS, repeatCount/repeatIntervalS, sweeps, LFOs, pink/white noise,
 * distortion curves, RBJ biquad filters, subBass drops, and transientClick bursts).
 */
export function renderRecipePcmOffline(recipeIdOrObj, recipeById, opts = {}) {
  const sampleRate = Math.max(8000, Number(opts.sampleRate) || 24000);
  const rate = Math.max(0.05, Number(opts.rate) || 1);
  const seed = (opts.seed == null ? 6601 : Number(opts.seed)) >>> 0;
  const peakGain = opts.peakGain == null ? 1 : Math.max(0.0001, Math.min(1, Number(opts.peakGain)));
  const loopHoldS = Number.isFinite(opts.holdS) ? opts.holdS : 0.4;

  const recipe = typeof recipeIdOrObj === 'string'
    ? lookupRecipe(recipeById, recipeIdOrObj)
    : recipeIdOrObj;
  if (!recipe || typeof recipe !== 'object') {
    return { pcm: new Float32Array(0), sampleRate, durationS: 0 };
  }

  const leaves = [];
  collectLeafVoices(recipe, recipeById, 0, 1, 1, leaves, 0);
  if (!leaves.length) {
    return { pcm: new Float32Array(0), sampleRate, durationS: 0 };
  }

  let totalDurationS = 0;
  for (let i = 0; i < leaves.length; i++) {
    const endS = leaves[i].startTime + leafVoiceDurationS(leaves[i].recipe, loopHoldS);
    if (endS > totalDurationS) totalDurationS = endS;
  }

  const totalSamples = Math.max(1, Math.ceil(totalDurationS * sampleRate));
  const pcm = new Float32Array(totalSamples);
  for (let i = 0; i < leaves.length; i++) {
    const voiceSeed = (seed + Math.imul(i + 1, 2654435761)) >>> 0;
    renderLeafIntoBuffer(pcm, sampleRate, leaves[i], rate, peakGain, voiceSeed, loopHoldS);
  }

  return { pcm, sampleRate, durationS: totalSamples / sampleRate };
}

function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place radix-2 Cooley-Tukey FFT on power-of-two real/imaginary buffers. */
function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i];
      re[i] = re[j];
      re[j] = tmp;
      tmp = im[i];
      im[i] = im[j];
      im[j] = tmp;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TWO_PI / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

function frameSpectralCentroid(re, im, sampleRate) {
  fftRadix2(re, im);
  const n = re.length;
  const half = n >> 1;
  const binHz = sampleRate / n;
  let num = 0;
  let den = 0;
  // Ignore DC bin k = 0; weight frequency bins by spectral power |X[k]|^2.
  for (let k = 1; k <= half; k++) {
    const power = re[k] * re[k] + im[k] * im[k];
    num += (k * binHz) * power;
    den += power;
  }
  return den > 1e-18 ? num / den : 0;
}

/**
 * True Hann-windowed power-spectrum DFT spectral centroid (Hz) over the active signal.
 * Averages overlapping 2048-sample frames weighted by frame RMS energy (or runs a single
 * zero-padded power-of-two FFT when shorter than one frame), ignoring DC bin k = 0.
 */
export function spectralCentroidHz(pcm, sampleRate, opts = {}) {
  if (!pcm || !pcm.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  const reqFrame = Math.max(64, Number(opts.frameSize) || 2048);
  const frameSize = nextPow2(reqFrame);
  const hopSize = Math.max(1, Number(opts.hopSize) || (frameSize >> 1));

  if (pcm.length <= frameSize) {
    const fftSize = nextPow2(Math.max(64, pcm.length));
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    const winDen = pcm.length > 1 ? pcm.length - 1 : 1;
    let sumSq = 0;
    for (let i = 0; i < pcm.length; i++) {
      const s = pcm[i];
      sumSq += s * s;
      const w = pcm.length > 1 ? 0.5 * (1 - Math.cos((TWO_PI * i) / winDen)) : 1;
      re[i] = s * w;
    }
    if (sumSq <= 1e-18) return 0;
    return frameSpectralCentroid(re, im, sampleRate);
  }

  const hann = new Float64Array(frameSize);
  const winDen = frameSize - 1;
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((TWO_PI * i) / winDen));
  }

  const re = new Float64Array(frameSize);
  const im = new Float64Array(frameSize);
  let weightedSum = 0;
  let weightTotal = 0;

  for (let start = 0; start < pcm.length; start += hopSize) {
    const avail = Math.min(frameSize, pcm.length - start);
    let sumSq = 0;
    for (let i = 0; i < avail; i++) {
      const s = pcm[start + i];
      sumSq += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    for (let i = avail; i < frameSize; i++) {
      re[i] = 0;
      im[i] = 0;
    }
    const energy = sumSq / frameSize;
    if (energy <= 1e-12) {
      if (start + frameSize >= pcm.length) break;
      continue;
    }
    const c = frameSpectralCentroid(re, im, sampleRate);
    if (c > 0) {
      weightedSum += c * energy;
      weightTotal += energy;
    }
    if (start + frameSize >= pcm.length) break;
  }

  return weightTotal > 0 ? weightedSum / weightTotal : 0;
}
