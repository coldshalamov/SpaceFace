// src/audio/feelVerbCues.js — the telekinesis feel verbs' one-shot voices.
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

/** Subscribe the telekinesis feel verbs. One subscriber list, beside the verb table. */
export function registerFeelVerbCues(bus, host) {
  if (!bus || typeof bus.on !== 'function') return [];
  bus.on('telekinesis:cast', (payload) => playCast(host, payload));
  bus.on('telekinesis:refused', (payload) => playRefusal(host, payload));
  bus.on('telekinesis:end', (payload) => playEnd(host, payload));
  return ['telekinesis:cast', 'telekinesis:refused', 'telekinesis:end'];
}
