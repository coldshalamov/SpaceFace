// src/audio/feelVerbCues.js — the telekinesis feel verbs' and the wreck split's one-shot voices.
//
// Presentation only: no simulation writes, no DOM, no Three.js, no new samples. The sim emits
// `telekinesis:cast` ({ thrown, tick, dir }), `telekinesis:refused` ({ reason }) and
// `telekinesis:end` ({ reason }); this subscriber gives each one ear owner:
//   cast    — a heavy twang + concussion whoosh, pitched down by the total caught mass, then one
//             latch ping per caught body (max 6, 30 ms apart)
//   refused — the shared refusal tick (a recharging cast is denied, not silent)
//   end     — a cancelled aim lets go with the undock release; every other end rides the
//             bullet-time out cue the sim already emits
//
// It also answers `wreck:split` ({ pos, massClass, pieces }) with one low tearing layer under
// the hull break the kill already plays — class-graded, never a second explosion.
//
// And `hero:beat` ({ cause, pos, impactNormal, massClass }): each cause has its own voice —
// a razor release stays silent here because the graded Massline instrument owns its voice
// (this beat drives only the visual stop), a heavy throw kill and a plough kill wallop with
// their mass-graded impact under it, and a boss break stays silent on the beat because the
// boss-kill moment below owns that fall.
//
// And `swarm:bossDown` ({ name, wave }): the boss-kill moment's one voice — sfx_boss_down
// (the wallop layered under a descending four-note horn) with the music ducked 4 dB for
// 600 ms. swarmJuice publishes this event exactly once per boss, so the horn speaks once;
// no second cue path plays it.
//
// The verb table marks these rows owned by 'feelVerbCues' so the generic dispatcher never adds a
// second copy of the same voice. This module is the cast's one receipt: the mass-weighted body and
// the catch pings; no second audioSystem subscriber answers the same emit.

import { REFUSAL_SHAPE, REFUSAL_VOICE } from './combatVerbCues.js';

/** One voice per source per 40 ms, the same admission window hitVoice uses for impact layers. */
export const FEEL_LAYER_GAP_MS = 40;
/** A huge haul must not turn the throw into a rumble: at most four semitones down. */
export const FEEL_CAST_MAX_SEMITONES = 4;

/** The one caption a telekinesis throw shows (the layers are captionOwned). */
export const FEEL_CAST_CAPTION = 'The throw leaves the hand.';

export const FEEL_CAST_LAYERS = Object.freeze([
  Object.freeze({ recipe: 'sfx_tether_twang', gain: 0.7 }),
  Object.freeze({ recipe: 'sfx_bomb_concussion_shove', gain: 0.5 }),
]);

export const FEEL_CATCH_PING = Object.freeze({
  recipe: 'sfx_tether_latch_lock',
  gain: 0.5, // -6 dB under the cast body
  gapS: 0.03, // one ping every 30 ms
  max: 6,
});

export const FEEL_REFUSAL_GAIN = 0.62;
export const FEEL_CANCEL_RECIPE = 'sfx_undock_release';
export const FEEL_CANCEL_GAIN = 0.35; // -9 dB

// The `wreck:split` voice: a medium or larger hull breaking along its seam plays the authored
// low tearing sub. It is never a second explosion — on the split path the fracture cue
// contributes only its noise layer (audioSystem routes it in `_onCue`), so this class-graded
// sub is the break's one low body at the split site. No new recipe and no new sample.
export const WRECK_SPLIT_RECIPE = 'sfx_mining_fracture_sub';
export const WRECK_SPLIT_GAIN = Object.freeze({ medium: 0.34, heavy: 0.46, capital: 0.60 });
export const WRECK_SPLIT_RATE = Object.freeze({ medium: 1, heavy: 0.94, capital: 0.86 });
export const WRECK_SPLIT_PIECES_STEP = 0.02; // per piece above the two-piece minimum
export const WRECK_SPLIT_PIECES_CAP = 0.06; // a many-piece break never outgrows the rupture
export const WRECK_SPLIT_MIN_PIECES = 2;

// The `hero:beat` voices, by cause. `razorRelease` is SILENT here with its reason: the
// graded Massline instrument already owns the razor release voice (its pitched
// `sfx_massline_release` plus the razor overtone), so the hero beat drives only the
// visual stop for a razor — a second rope snap would double the cut. The two collision
// kills play the wallop with the thrown body's impact graded by the hull class the beat
// already names. `bossBreak` is SILENT here with its reason: the boss-kill moment owns
// that fall (`sfx_boss_down` through its moment gate), and a second voice on the same
// beat would speak over it.
export const HERO_RAZOR_RELEASE_SILENT_REASON =
  'Owned by masslineInstrument release (graded sfx_massline_release); the hero beat drives only the visual stop for a razor release.';
export const HERO_WALLOP_RECIPE = 'sfx_hero_wallop';
export const HERO_WALLOP_GAIN = 0.9;
export const HERO_IMPACT_GAIN = 0.55; // the same body gain the verb table gives an impact
export const HERO_THROW_IMPACT_BY_CLASS = Object.freeze({
  light: 'sfx_throw_impact_light',
  medium: 'sfx_throw_impact_medium',
  heavy: 'sfx_throw_impact_heavy',
});
export const HERO_BOSS_BREAK_SILENT_REASON =
  'Owned by boss-kill-moment in this module (swarm:bossDown -> sfx_boss_down); the hero beat stays silent so the boss fall speaks once.';
// The boss-kill moment's voice (fh2-feel-verbs-boss-kill-moment): on swarm:bossDown the
// descending-horn wallop plays once and the music ducks 4 dB for 600 ms through the same
// _duckMusic contribution the hero wallop uses — no second duck path.
export const BOSS_DOWN_RECIPE = 'sfx_boss_down';
export const BOSS_DOWN_GAIN = 0.9;
export const BOSS_DOWN_DUCK_S = 0.6;
export const BOSS_DOWN_DUCK_GAIN = 0.631; // -4 dB
export const BOSS_DOWN_DUCK_SOURCE = 'bossDown';
// The wallop ducks the music 4 dB for 250 ms through the existing duck contribution
// (`_duckMusic`, source 'heroWallop') — no new duck path.
export const HERO_WALLOP_DUCK_S = 0.25;
export const HERO_WALLOP_DUCK_GAIN = 0.631; // -4 dB
// Priority class for the wallop, the snap and the death sting: played critical so the
// kill-confirm layer's squelch window never swallows a hero beat.
export const HERO_PRIORITY_CLASS = 'hero';

/**
 * Pitch ratio for the throw: one caught body is the unit, a heavier total pitches down.
 * n = min(4, log2(total / first)) semitones; rate = 2^(-n/12). Missing mass stays at 1.
 */
export function telekinesisCastRate(totalMass, firstMass) {
  const total = Number(totalMass);
  const first = Number(firstMass);
  if (!(Number.isFinite(total) && total > 0 && Number.isFinite(first) && first > 0)) return 1;
  const ratio = total / first;
  if (!(ratio > 1)) return 1;
  const semitones = Math.min(FEEL_CAST_MAX_SEMITONES, Math.log2(ratio));
  return Math.pow(2, -semitones / 12);
}

/** One voice per key inside the layer gap. No clock (headless host) never drops a real cast. */
export function admitFeelLayer(book, key, nowMs, gapMs = FEEL_LAYER_GAP_MS) {
  if (!book || key == null) return false;
  const now = Number(nowMs);
  if (!Number.isFinite(now)) return true;
  const last = book[key];
  if (last != null && now - last < gapMs) return false;
  book[key] = now;
  return true;
}

/**
 * Resolve one `wreck:split` ({ pos, massClass, pieces }) to its voice. The emitter already
 * gates light hulls, missing pieces and the one-breakup guard; this stays defensive so a
 * malformed payload never reaches play(). Gain steps up the hull classes, pitch steps down,
 * and each piece above the two-piece minimum adds a little body, capped well under the
 * rupture layer's own gains.
 */
export function wreckSplitVoice(payload) {
  if (!payload) return null;
  const klass = payload.massClass;
  if (klass == null || !Object.prototype.hasOwnProperty.call(WRECK_SPLIT_GAIN, klass)) return null;
  const baseGain = WRECK_SPLIT_GAIN[klass];
  const baseRate = WRECK_SPLIT_RATE[klass];
  const pieces = Number(payload.pieces);
  if (!(Number.isFinite(pieces) && pieces >= WRECK_SPLIT_MIN_PIECES)) return null;
  const pos = payload.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  const extraPieces = pieces - WRECK_SPLIT_MIN_PIECES;
  const pieceGain = Math.min(WRECK_SPLIT_PIECES_CAP, extraPieces * WRECK_SPLIT_PIECES_STEP);
  return {
    recipe: WRECK_SPLIT_RECIPE,
    gain: baseGain + pieceGain,
    rate: baseRate,
    position: { x: pos.x, z: pos.z },
  };
}

/**
 * Resolve one `hero:beat` ({ cause, pos, impactNormal, massClass }) to its layers. The beat's
 * own 0.8 s rearm already admits one beat at a time, so no admission book here. Returns null
 * for a missing or unknown cause; `bossBreak` returns its named silence instead of a voice.
 */
export function heroBeatVoice(payload) {
  if (!payload || typeof payload.cause !== 'string') return null;
  if (payload.cause === 'bossBreak') {
    return { layers: [], silentReason: HERO_BOSS_BREAK_SILENT_REASON };
  }
  if (payload.cause === 'razorRelease') {
    return { layers: [], silentReason: HERO_RAZOR_RELEASE_SILENT_REASON };
  }
  if (payload.cause === 'throwKillHeavy') {
    const impact = HERO_THROW_IMPACT_BY_CLASS[payload.massClass] || HERO_THROW_IMPACT_BY_CLASS.medium;
    return {
      layers: [
        { recipe: HERO_WALLOP_RECIPE, gain: HERO_WALLOP_GAIN },
        { recipe: impact, gain: HERO_IMPACT_GAIN },
      ],
    };
  }
  if (payload.cause === 'ploughKill') {
    return {
      layers: [
        { recipe: HERO_WALLOP_RECIPE, gain: HERO_WALLOP_GAIN },
        { recipe: HERO_THROW_IMPACT_BY_CLASS.heavy, gain: HERO_IMPACT_GAIN },
      ],
    };
  }
  return null;
}

/**
 * Resolve one `swarm:bossDown` ({ name, wave }) to the boss-kill moment's voice: the
 * sfx_boss_down horn with its 600 ms / 4 dB music duck. The emitter already fires once
 * per boss, so no admission book here; a missing payload resolves to no voice.
 */
export function bossDownVoice(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return {
    layers: [{ recipe: BOSS_DOWN_RECIPE, gain: BOSS_DOWN_GAIN }],
    duckS: BOSS_DOWN_DUCK_S,
    duckGain: BOSS_DOWN_DUCK_GAIN,
    duckSource: BOSS_DOWN_DUCK_SOURCE,
  };
}

function entityMass(entity) {
  if (!entity) return NaN;
  const direct = Number(entity.mass);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const physics = entity.physicsBody && Number(entity.physicsBody.mass);
  if (Number.isFinite(physics) && physics > 0) return physics;
  return NaN;
}

function entityPosition(entity) {
  const pos = entity && entity.pos;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
    ? { x: pos.x, z: pos.z }
    : null;
}

function entityFor(entities, id) {
  return entities && typeof entities.get === 'function' ? entities.get(id) : null;
}

/**
 * The caught ids the sim recorded for the cast, in throw order. The emit itself carries only
 * `{ thrown, tick, dir }`, so the subscriber reads the same lastCast record the render box uses.
 * `payload.ids` is accepted for tests and future emitters; production does not send it.
 */
export function caughtCastIds(host, payload) {
  if (payload && Array.isArray(payload.ids) && payload.ids.length > 0) return payload.ids;
  const state = host && host.state;
  const last = state && state.player && state.player.telekinesis && state.player.telekinesis.lastCast;
  return last && Array.isArray(last.ids) ? last.ids : [];
}

/** Total caught mass over the first body's mass, as a playback rate. */
export function caughtMassRate(entities, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 1;
  let total = 0;
  let first = NaN;
  let seen = 0;
  for (let i = 0; i < ids.length; i++) {
    const mass = entityMass(entityFor(entities, ids[i]));
    if (!Number.isFinite(mass)) continue;
    if (seen === 0) first = mass;
    seen++;
    total += mass;
  }
  return seen > 1 ? telekinesisCastRate(total, first) : 1;
}

function wallMs(host) {
  if (host && typeof host._wallClockMs === 'function') {
    const now = Number(host._wallClockMs());
    if (Number.isFinite(now)) return now;
  }
  const ctx = host && host.rt && host.rt.ctx;
  const audioNow = Number(ctx && ctx.currentTime);
  return Number.isFinite(audioNow) ? audioNow * 1000 : NaN;
}

function audioNow(host) {
  const ctx = host && host.rt && host.rt.ctx;
  const now = Number(ctx && ctx.currentTime);
  return Number.isFinite(now) ? now : null;
}

function admitBook(host) {
  const rt = host.rt || (host.rt = {});
  return rt._feelVerbAdmit || (rt._feelVerbAdmit = Object.create(null));
}

function playCast(host, payload) {
  if (!host || typeof host.play !== 'function') return;
  if (!(Number(payload && payload.thrown) > 0)) return; // a whiff spends no charge and stays silent
  const book = admitBook(host);
  if (!admitFeelLayer(book, 'cast', wallMs(host))) return;

  const ids = caughtCastIds(host, payload);
  const entities = host.state && host.state.entities;
  const rate = caughtMassRate(entities, ids);
  for (let i = 0; i < FEEL_CAST_LAYERS.length; i++) {
    const layer = FEEL_CAST_LAYERS[i];
    host.play(layer.recipe, { gain: layer.gain, rate, captionOwned: true });
  }

  const caught = ids.length > 0 ? ids.length : Number(payload.thrown) || 0;
  const count = Math.min(FEEL_CATCH_PING.max, caught);
  const now = audioNow(host);
  for (let i = 0; i < count; i++) {
    const opts = { gain: FEEL_CATCH_PING.gain, rate: 1, captionOwned: true };
    if (now != null) opts.startTime = now + i * FEEL_CATCH_PING.gapS;
    const pos = entityPosition(ids.length > i ? entityFor(entities, ids[i]) : null);
    if (pos) opts.position = pos;
    host.play(FEEL_CATCH_PING.recipe, opts);
  }
  // One line for the whole throw: the layers' own captions describe a cut rope. The player's
  // captions setting is applied downstream where presentation:caption is consumed.
  if (typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(FEEL_CAST_CAPTION, { channel: 'cue' });
  }
}

function playRefusal(host, payload) {
  if (!host || typeof host.play !== 'function') return;
  const book = admitBook(host);
  if (!admitFeelLayer(book, 'refused', wallMs(host))) return;
  host.play(REFUSAL_VOICE, {
    gain: FEEL_REFUSAL_GAIN,
    reason: payload && payload.reason,
    refusalSource: 'telekinesis:refused',
    shape: REFUSAL_SHAPE,
  });
}

function playEnd(host, payload) {
  if (!host || typeof host.play !== 'function') return;
  if (!payload || payload.reason !== 'cancel') return;
  const book = admitBook(host);
  if (!admitFeelLayer(book, 'end:cancel', wallMs(host))) return;
  host.play(FEEL_CANCEL_RECIPE, { gain: FEEL_CANCEL_GAIN, rate: 1 });
}

// One cue per real split event: the emitter already fires once per victim, so no admission
// book here. The layer is positional and caption-owned (it never speaks its own line).
function playWreckSplit(host, payload) {
  if (!host || typeof host.play !== 'function') return;
  const voice = wreckSplitVoice(payload);
  if (!voice) return;
  host.play(voice.recipe, {
    gain: voice.gain,
    rate: voice.rate,
    position: voice.position,
    captionOwned: true,
  });
}

// One duck request per wallop beat, through the host's existing music-duck contribution
// (a re-fire from the same source extends it; there is no second duck path).
function playHeroBeat(host, payload) {
  if (!host || typeof host.play !== 'function') return;
  const voice = heroBeatVoice(payload);
  if (!voice || voice.layers.length === 0) return;
  const pos = payload.pos;
  const hasPos = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z);
  if (voice.layers.some((layer) => layer.recipe === HERO_WALLOP_RECIPE)
    && typeof host._duckMusic === 'function') {
    host._duckMusic(HERO_WALLOP_DUCK_S, { source: 'heroWallop', gain: HERO_WALLOP_DUCK_GAIN });
  }
  for (const layer of voice.layers) {
    const opts = {
      gain: layer.gain,
      rate: 1,
      critical: true,
      priorityCue: true,
      priorityClass: HERO_PRIORITY_CLASS,
      captionOwned: true,
    };
    if (hasPos) opts.position = { x: pos.x, z: pos.z };
    host.play(layer.recipe, opts);
  }
}

// One duck request per boss fall, through the host's existing music-duck contribution
// (a re-fire from the same source extends it; there is no second duck path).
function playBossDown(host, payload) {
  if (!host || host.rt?._pitLost || typeof host.play !== 'function') return;
  const voice = bossDownVoice(payload);
  if (!voice) return;
  if (typeof host._duckMusic === 'function') {
    host._duckMusic(voice.duckS, { source: voice.duckSource, gain: voice.duckGain });
  }
  for (const layer of voice.layers) {
    host.play(layer.recipe, {
      gain: layer.gain,
      rate: 1,
      critical: true,
      priorityCue: true,
      priorityClass: HERO_PRIORITY_CLASS,
      captionOwned: true,
    });
  }
}

/**
 * Resolve one `blade:struck` ({ stopped, count, pos }). A throw is a plate clang, deeper than a cannon
 * round's, that climbs a semitone with each ship of the same charge. A stop has no ring in it at all.
 */
export function bladeVoice(payload) {
  if (!payload) return null;
  if (payload.stopped) {
    return { caption: 'Too heavy. The blade stops dead.', layers: [
      { recipe: 'sfx_throw_impact_heavy', gain: 1, rate: 0.8 },
      { recipe: 'sfx_dock_clunk', gain: 0.6, rate: 0.6 },
    ] };
  }
  const step = Math.min(6, Math.max(0, Number(payload.count) - 1 || 0));
  return { caption: step === 0 ? 'The blade throws a ship.' : null, layers: [
    { recipe: HERO_WALLOP_RECIPE, gain: 0.85, rate: 0.72 * Math.pow(2, step / 12) },
    { recipe: 'sfx_throw_impact_heavy', gain: 0.5, rate: 1 },
  ] };
}

function playBlade(host, payload) {
  const voice = host && typeof host.play === 'function' ? bladeVoice(payload) : null;
  if (!voice) return;
  // Two ships met in one step are one clang. A stop is never swallowed.
  if (!payload.stopped && !admitFeelLayer(admitBook(host), 'blade', wallMs(host))) return;
  const { pos } = payload;
  const position = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? { x: pos.x, z: pos.z } : null;
  for (const { recipe, gain, rate } of voice.layers) {
    host.play(recipe, { gain, rate, critical: true, priorityCue: true, priorityClass: HERO_PRIORITY_CLASS,
      captionOwned: true, ...(position ? { position } : null) });
  }
  if (voice.caption && typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(voice.caption, { channel: 'cue' });
  }
}

/** Subscribe the telekinesis feel verbs, the wreck-split layer, the hero beats and the boss fall. One subscriber list, beside the verb table. */
export function registerFeelVerbCues(bus, host) {
  if (!bus || typeof bus.on !== 'function') return [];
  bus.on('telekinesis:cast', (payload) => playCast(host, payload));
  bus.on('telekinesis:refused', (payload) => playRefusal(host, payload));
  bus.on('telekinesis:end', (payload) => playEnd(host, payload));
  bus.on('wreck:split', (payload) => playWreckSplit(host, payload));
  bus.on('hero:beat', (payload) => playHeroBeat(host, payload));
  bus.on('blade:struck', (payload) => playBlade(host, payload));
  bus.on('swarm:bossDown', (payload) => playBossDown(host, payload));
  return ['telekinesis:cast', 'telekinesis:refused', 'telekinesis:end', 'wreck:split', 'hero:beat', 'blade:struck', 'swarm:bossDown'];
}
