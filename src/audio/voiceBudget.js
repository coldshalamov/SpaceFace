// src/audio/voiceBudget.js — the mixer's voice pools and the repeated-SFX pitch spread.
//
// AUDIO-AUDIT-1 / FH1-AUD-VOICE-POOLS. A busy Swarm second is not one flat count: it is thirty of
// the SAME gun firing at once, or a rock field taking twenty identical chips, or a dozen sustained
// loops pinning slots a one-shot needed. So the mixer has two pools, sized once from the picture
// preset the player booted with:
//
//   one-shot pool  — every transient cue; class shares (shots/hits/blasts) bound one family so it
//                    cannot eat the pool, and a reserve keeps voice/UI slots clear of world noise.
//   loop pool      — every sustained voice; ranked by a live audibility score refreshed in the
//                    20 Hz loop-position pass, so the quietest loop yields first.
//
// Pure except for the pitch draw, which takes an injectable random so tests are deterministic.
// Audio is presentation; Math.random is legal here (see src/audio/AGENTS.md).

/** Fixed per-preset pools. No runtime adaptivity: the boot preset decides, and it stays. */
export const VOICE_POOLS = Object.freeze({
  high: Object.freeze({ oneShot: 32, loop: 16 }),
  medium: Object.freeze({ oneShot: 22, loop: 10 }),
  low: Object.freeze({ oneShot: 16, loop: 8 }),
  phone: Object.freeze({ oneShot: 16, loop: 8 }),
  // Hardware bundles map to the authored picture tiers they resemble.
  igpu60: Object.freeze({ oneShot: 22, loop: 10 }),
  integrated: Object.freeze({ oneShot: 16, loop: 8 }),
});

/** The Balanced preset is the fresh-install picture and the fallback for an unknown id. */
export const DEFAULT_VOICE_POOLS = VOICE_POOLS.medium;

/** The one-shot half of the default pool. MAX_AUDIO_VOICES in audioSystem.js aliases this. */
export const MAX_ONE_SHOT_VOICES = DEFAULT_VOICE_POOLS.oneShot;

/** Slots every classed world cue leaves clear for voice/UI/warnings inside the one-shot pool. */
export const ONE_SHOT_RESERVE_VOICES = 4;

// Logical limits shared by transients and sustained voices. Presets still own the
// hardware ceilings. A hero can reclaim its seats from lower-priority sounds.
export const MIX_VOICE_CAPS = Object.freeze({ hero: 8, player: 10, hits: 16, ambience: 8, other: 6 });

export function mixVoiceFamily(recipeId, recipe, bus, opts, klass) {
  if (opts.priorityClass === 'hero' || opts.warning || opts.refusalSource) return 'hero';
  if (opts.primary || opts.playerOwned || recipeId.startsWith('sfx_tether')
    || recipeId.startsWith('sfx_massline') || recipeId.startsWith('sfx_telekinesis')) return 'player';
  if (recipe?.loopPriority === 'beam') return 'hits';
  if (bus === 'ambient' || bus === 'engine' || recipe?.category === 'ambient') return 'ambience';
  if (klass || bus === 'combat') return 'hits';
  return 'other';
}

export function mixVoiceRank(family, opts) {
  if (opts.warning || opts.refusalSource) return 7;
  if (family === 'hero') return 6;
  if (opts.primary || opts.playerOwned) return 5;
  if (opts.critical) return 4;
  if (family === 'player') return 3;
  if (family === 'other') return 2;
  return family === 'hits' ? 1 : 0;
}

/** A stolen voice ramps out over this long, then disposes at its stopAt. Long enough to avoid a click. */
export const STEAL_FADE_S = 0.01;

/** One-shot concurrency caps by voice class, shared across every recipe in the class. */
export const VOICE_CAPS = Object.freeze({
  fire: 10,      // every gun's report, however many guns are firing
  hit: 8,        // a projectile chip / impact layer on one surface
  kill: 3,       // a hull coming apart
  explosion: 4,  // a blast body (kills often layer a confirm on top)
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

/** The fixed pools for a picture preset; an unknown id falls back to Balanced. */
export function voicePoolsForPreset(presetId) {
  const key = String(presetId || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(VOICE_POOLS, key)
    ? VOICE_POOLS[key]
    : DEFAULT_VOICE_POOLS;
}

/** Classed world cues may occupy this many one-shot slots; the rest stay clear for voice/UI. */
export function oneShotWorldLimit(pool = DEFAULT_VOICE_POOLS) {
  const cap = Math.max(1, Number(pool && pool.oneShot) || MAX_ONE_SHOT_VOICES);
  return Math.max(1, cap - Math.min(ONE_SHOT_RESERVE_VOICES, Math.floor(cap / 4)));
}

/**
 * Which cap class a one-shot recipe belongs to, or null when only the pool ceiling applies.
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

/** The concurrent cap for a one-shot class, or 0 when the class is uncapped. */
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

/** Live one-shot voices of one class, across every recipe in it. */
export function countClassVoices(voices, klass) {
  if (!Array.isArray(voices) || !klass) return 0;
  let count = 0;
  for (const voice of voices) {
    if (!voice || voice.loop) continue;
    if (voiceClassFor(voice.recipeId, voice.recipe) === klass) count++;
  }
  return count;
}

/**
 * Index of the oldest displaceable voice of a class, or -1. The player's own voice and critical
 * cues are never displaced; includePrimary is only for the player's own new cue, which must land.
 */
export function oldestDisplaceableVoice(voices, recipeId, opts = {}) {
  if (!Array.isArray(voices)) return -1;
  const includePrimary = opts.includePrimary === true;
  let oldest = -1;
  let started = Infinity;
  for (let i = 0; i < voices.length; i++) {
    const voice = voices[i];
    if (!voice || voice.loop || voice.recipeId !== recipeId) continue;
    if (voice.critical) continue;
    if (voice.primary && !includePrimary) continue;
    const at = Number.isFinite(voice.startedAt) ? voice.startedAt : 0;
    if (at < started) { started = at; oldest = i; }
  }
  return oldest;
}

/** Index of the oldest displaceable voice of a class, or -1. */
export function oldestDisplaceableClassVoice(voices, klass, opts = {}) {
  if (!Array.isArray(voices) || !klass) return -1;
  const includePrimary = opts.includePrimary === true;
  let oldest = -1;
  let started = Infinity;
  for (let i = 0; i < voices.length; i++) {
    const voice = voices[i];
    if (!voice || voice.loop) continue;
    if (voiceClassFor(voice.recipeId, voice.recipe) !== klass) continue;
    if (voice.critical || voice.warning || voice.refusalSource) continue;
    if (voice.primary && !includePrimary) continue;
    const at = Number.isFinite(voice.startedAt) ? voice.startedAt : 0;
    if (at < started) { started = at; oldest = i; }
  }
  return oldest;
}

/**
 * Pure admission verdict for a new one-shot. The cap is per CLASS: ten guns of five kinds share
 * the same ten slots, so one family cannot own the pool. A protected new cue may displace the
 * oldest voice of its class; the player's own shot may even displace an older shot of its own.
 */
export function admitOneShot(voices, recipeId, recipe, opts = {}) {
  const klass = voiceClassFor(recipeId, recipe);
  const cap = klass ? VOICE_CAPS[klass] : 0;
  if (!cap) return { admit: true, stealIndex: -1, cap: 0, klass: null };
  const live = countClassVoices(voices, klass);
  if (live < cap) return { admit: true, stealIndex: -1, cap, klass };
  if (opts.nearFlak && recipeId === 'sfx_wpn_flak') {
    // Trade one distant thump for the close crack without touching the danger reserve.
    let farthest = 180, victim = -1;
    for (let i = 0; i < voices.length; ++i) {
      const v = voices[i];
      if (v?.recipeId !== 'sfx_wpn_autocannon' || v.primary || v.warning || v.critical || v.loop || v._stopped) continue;
      if (v.dist > farthest) { farthest = v.dist; victim = i; }
    }
    if (victim >= 0) return { admit: true, stealIndex: victim, cap, klass };
  }
  const protectedCue = !!(opts.primary || opts.critical || opts.warning || opts.refusalSource);
  if (!protectedCue) return { admit: false, stealIndex: -1, cap, klass };
  let stealIndex = oldestDisplaceableClassVoice(voices, klass);
  // The player's own shot is never dropped: if every slot in the class is held by protected
  // voices (for example the player's earlier shots), the oldest of them makes room.
  if (stealIndex < 0 && opts.primary) {
    stealIndex = oldestDisplaceableClassVoice(voices, klass, { includePrimary: true });
  }
  return stealIndex >= 0
    ? { admit: true, stealIndex, cap, klass }
    : { admit: false, stealIndex: -1, cap, klass };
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

/**
 * Sustained beam loops rank above ambient and field loops in the loop pool, so a held cut is
 * not stolen by louder background machinery in a busy fight. The boost only applies to an
 * AUDIBLE beam: a score of 0 (past hearing, residency-muted, or scaled to silence by the
 * field/status envelopes) earns nothing and yields first, exactly as before. Burst weapons
 * never inherit it — only a voice stamped from a recipe declaring `loopPriority: 'beam'`
 * (see src/data/audioRecipes.js) and still looping counts.
 */
export const BEAM_LOOP_RANK_BOOST = 2;

/** Does this live voice carry sustained-beam loop priority? One-shots never do. */
export function isBeamLoopVoice(voice) {
  if (!voice || voice.loop === false) return false;
  if (voice._beamLoopPriority === true) return true;
  return voice.recipe != null && voice.recipe.loopPriority === 'beam';
}

/** Steal-pool rank for a loop's live audibility; inaudible loops stay at 0 whatever they are. */
export function loopRankScore(audibility, beamLoop = false) {
  const score = Number.isFinite(audibility) ? Math.max(0, audibility) : 0;
  if (score <= 0 || !beamLoop) return score;
  return score + BEAM_LOOP_RANK_BOOST;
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
