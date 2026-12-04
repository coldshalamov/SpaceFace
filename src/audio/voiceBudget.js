// src/audio/voiceBudget.js — per-sound voice caps and the repeated-SFX pitch spread.
//
// AUDIO-AUDIT-1. The mixer already owns a global ceiling (MAX_AUDIO_VOICES in audioSystem.js),
// but a busy Swarm second is not a global-count problem: it is thirty of the SAME gun firing at
// once, or a rock field taking twenty identical chips. A global cap lets one sound fill the whole
// budget and pushes every other voice out. These caps are per recipe, so a fight stays legible:
// fire and hits stack a few deep, kills stay singular, and the rest of the world keeps its room.
//
// Pure except for the pitch draw, which takes an injectable random so tests are deterministic.
// Audio is presentation; Math.random is legal here (see src/audio/AGENTS.md).

/** CX-066 simultaneous voice ceiling across one-shot and continuous voices. */
export const CX066_MAX_SIMULTANEOUS_VOICES = 24;

/** One-shot concurrency caps by voice class. Loops are owned by the global cap instead. */
export const VOICE_CAPS = Object.freeze({
  fire: 6,       // a gun's report, however many guns are firing
  hit: 5,        // a projectile chip / impact layer on one surface
  kill: 3,       // a hull coming apart
  explosion: 3,  // a blast body (kills often layer a confirm on top)
  tick: 4,       // bomb countdown blink ticks
});

/** ±4% in frequency is ±68 cents; a repeated shot must not be the same waveform twice. */
export const PITCH_SPREAD_PERCENT = 4;
export const PITCH_SPREAD_CENTS = 1200 * Math.log2(1 + PITCH_SPREAD_PERCENT / 100);

const KILL_TOKENS = ['kill', 'death'];
const HIT_TOKENS = ['hit', 'impact', 'scrape', 'armor', 'hull', 'breach', 'slam'];

function hasToken(id, tokens) {
  const text = String(id || '').toLowerCase();
  return tokens.some((token) => text.includes(token));
}

/**
 * Which cap class a one-shot recipe belongs to, or null when only the global ceiling applies.
 * A kill or a blast is named by its own word first; a hit is named by what it lands on, whatever
 * bus/category the recipe was filed under; everything else falls back to the recipe category.
 */
export function voiceClassFor(recipeId, recipe) {
  const id = String(recipeId || '');
  const category = recipe && recipe.category;
  if (id.toLowerCase().includes('blink_tick')) return 'tick';
  if (hasToken(id, KILL_TOKENS)) return 'kill';
  if (category === 'explosion' || id.includes('explosion') || id.includes('detonate')) return 'explosion';
  // A hit is named by what it lands on, whatever bus/category the recipe was filed under:
  // sfx.hullHit and sfx.shieldHit are category 'weapon' in the recipe book but they are impacts.
  if (hasToken(id, HIT_TOKENS)) return 'hit';
  if (category === 'weapon' || id.startsWith('sfx_wpn') || id.startsWith('sfx.wpn')) return 'fire';
  if (category === 'impact') return 'hit';
  return null;
}

/** The concurrent cap for a one-shot recipe, or 0 when uncapped. */
export function voiceCapFor(recipeId, recipe, isLoop = false) {
  if (isLoop) return 0;
  const klass = voiceClassFor(recipeId, recipe);
  return klass ? VOICE_CAPS[klass] : 0;
}

/** Live one-shot voices already playing this exact recipe. */
export function countConcurrentVoices(voices, recipeId) {
  if (!Array.isArray(voices) || !recipeId) return 0;
  let count = 0;
  for (const voice of voices) {
    if (!voice || voice.loop) continue;
    if (voice.recipeId === recipeId) count++;
  }
  return count;
}

/**
 * Index of the oldest same-recipe one-shot that may be displaced, or -1. The player's own voice
 * and critical cues are never stolen: a pack firing over you must not silence your gun.
 */
export function oldestDisplaceableVoice(voices, recipeId) {
  if (!Array.isArray(voices)) return -1;
  let oldest = -1;
  let started = Infinity;
  for (let i = 0; i < voices.length; i++) {
    const voice = voices[i];
    if (!voice || voice.loop || voice.recipeId !== recipeId) continue;
    if (voice.primary || voice.critical) continue;
    const at = Number.isFinite(voice.startedAt) ? voice.startedAt : 0;
    if (at < started) { started = at; oldest = i; }
  }
  return oldest;
}

/** Pure admission verdict for a new one-shot. */
export function admitOneShot(voices, recipeId, recipe, opts = {}) {
  const cap = voiceCapFor(recipeId, recipe, false);
  if (!cap) return { admit: true, stealIndex: -1, cap: 0 };
  const live = countConcurrentVoices(voices, recipeId);
  if (live < cap) return { admit: true, stealIndex: -1, cap };
  const protectedCue = !!(opts.primary || opts.critical);
  if (!protectedCue) return { admit: false, stealIndex: -1, cap };
  const stealIndex = oldestDisplaceableVoice(voices, recipeId);
  return stealIndex >= 0
    ? { admit: true, stealIndex, cap }
    : { admit: false, stealIndex: -1, cap };
}

/**
 * Detune in cents for one repeated one-shot. UI, comms/voice and loops keep their authored body;
 * a recipe that already declares `pitchRange` already varies its own pitch, so the spread is not
 * stacked on top of it. `random` is injectable for tests.
 */
export function pitchSpreadCents(random = Math.random) {
  const draw = typeof random === 'function' ? random() : 0.5;
  return (draw * 2 - 1) * PITCH_SPREAD_CENTS;
}

/** Should this play take the repeated-SFX spread? */
export function takesPitchSpread(recipeId, recipe, opts = {}, isLoop = false) {
  if (isLoop || opts.lockRate === true || opts.detune != null) return false;
  if (opts.forcePitchSpread === true) return true;
  if (recipe && recipe.pitchRange) return false;
  const bus = opts.busName || null;
  if (bus === 'ui' || bus === 'comms') return false;
  const id = String(recipeId || '');
  if (id.startsWith('sfx_ui') || id.startsWith('sfx.ui') || id.includes('bark') || id.includes('squelch')) return false;
  return true;
}
