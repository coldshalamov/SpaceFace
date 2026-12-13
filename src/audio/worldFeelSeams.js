import { CERES_WORKFLEET_CONTRACT as CERES_FLEET } from '../data/ceresWorkfleet.js';
import { ceresWorkfleetRoleForEntity } from '../data/ceresWorkfleetIdentity.js';

import {
  WORLD_FEEL_SEAM_IDS, admitKeyed, admitWorldFeelSeam, copySweptHullFeel, createWorldFeelBook,
  syncBookTick, worldFeelCue, worldFeelRelevant, worldFeelTick,
} from '../presentation/worldFeel.js';
export {
  WORLD_FEEL_SEAM_IDS, admitWorldFeelSeam, copySweptHullFeel, createWorldFeelBook,
  worldFeelCue, worldFeelHaptic, worldFeelRelevant, worldFeelTick, worldFeelVoice,
} from '../presentation/worldFeel.js';

// Cargo losses have their own audio channel. The controller, alerts and VFX already cover them.
export const CARGO_LOSS_SEAM_IDS = Object.freeze([
  'cargo:fragileLost',
  'cargo:volatileVent',
  'cargo:volatileRupture',
  'cargo:caughtByNet',
]);

// Sim ticks between admissions of one key. A vent or rupture happens once per pod; the gap only
// absorbs a re-emit. A crack receipt can follow another within a second of hard flying.
const CARGO_LOSS_ADMIT_TICKS = Object.freeze({
  'cargo:fragileLost': 20,
  'cargo:volatileVent': 30,
  'cargo:volatileRupture': 30,
  'cargo:caughtByNet': 30,
});

// What each loss sounds like.
//  - fragileLost: the bright crack-with-glassy-tail the swarm chain break uses (a loss never
//    sounds like a reward). It had only a toast.
//  - volatileVent: the existing gas-hazard hiss, layered under the 'venting' stage pop that
//    fires the same tick (the hiss is the boil-off, the pop is the pressure).
//  - volatileRupture: SILENT here on purpose. volatileExposure already plays sfx_explosion_small
//    through audio:cue at the rupture, after the 'venting' stage pop; a third explosion would
//    stutter. The event only gains the caption the audio:cue path never carried.
//  - caughtByNet: a low 'collected' tick. The outlaw net stopping a thrown pod is the smuggler's
//    hand-off landing, not a loss.
const CARGO_LOSS_CUES = Object.freeze({
  'cargo:fragileLost': Object.freeze({
    recipeId: 'sfx_swarm_chain_shatter',
    caption: 'Fragile cargo cracked.',
    gain: 0.55,
    assertive: true,
  }),
  'cargo:volatileVent': Object.freeze({
    recipeId: 'sfx_mining_gas_hazard',
    caption: 'Cargo gas boiling off.',
    gain: 0.5,
    assertive: false,
  }),
  'cargo:volatileRupture': Object.freeze({
    recipeId: null,
    caption: 'Volatile cargo ruptured.',
    gain: 0,
    assertive: true,
  }),
  'cargo:caughtByNet': Object.freeze({
    recipeId: 'sfx_loot_collect',
    caption: 'Cargo pod netted.',
    gain: 0.3,
    assertive: false,
  }),
});

function entityPos(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const ent = state.entities.get(id);
  const pos = ent && ent.alive !== false && ent.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  return { x: pos.x, z: pos.z };
}

export function worldFeelPosition(state, eventName, payload) {
  if (!payload) return null;
  if (eventName === 'mining:beamLocked') return entityPos(state, payload.asteroidId);
  if (eventName === 'flight:sweptHull') {
    return entityPos(state, payload.shipId);
  }
  if (eventName === 'cargo:volatileExposed') return entityPos(state, payload.podId);
  return null;
}

export function playWorldFeelSeam(host, book, eventName, payload) {
  if (!worldFeelRelevant(host?.state, eventName, payload)) return null;
  const tick = worldFeelTick(host && host.state);
  if (!admitWorldFeelSeam(book, eventName, payload, tick)) return null;
  const cue = worldFeelCue(eventName, payload);
  if (!cue || typeof host.play !== 'function') return null;
  const position = worldFeelPosition(host.state, eventName, payload);
  const played = host.play(cue.recipeId, { id: cue.recipeId, position, gain: cue.gain });
  if (played && cue.caption && typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(cue.caption, {
      assertive: cue.assertive === true,
      channel: 'cue',
    });
  }
  return played;
}

function cargoLossHasPod(payload) {
  return !!payload && payload.podId != null;
}

/** A fragile receipt is the player's own hold cracking; it must actually name lost cargo. */
function fragileReceiptReal(payload) {
  if (!payload) return false;
  if (Array.isArray(payload.items) && payload.items.length > 0) return true;
  return Number(payload.totalQty) > 0;
}

/** Where the loss happened: the payload's own point (the pod may already be gone), else the pod. */
function cargoLossPoint(state, payload) {
  const p = payload && payload.pos;
  if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) return { x: p.x, z: p.z };
  return entityPos(state, payload && payload.podId);
}

/** Same pilot-surroundings rule as volatile exposure: a pod rupturing across the sector is not
 * the pilot's ear. The fragile receipt is always the pilot's own hold. */
export function cargoLossRelevant(state, eventName, payload) {
  if (eventName === 'cargo:fragileLost') return fragileReceiptReal(payload);
  if (!cargoLossHasPod(payload)) return false;
  const pilot = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const point = cargoLossPoint(state, payload);
  if (!pilot || !pilot.pos || !point) return false;
  if (state.player && state.player.tether && state.player.tether.active
    && state.player.tether.targetId === payload.podId) return true;
  return Math.hypot(point.x - pilot.pos.x, point.z - pilot.pos.z) <= 240;
}

export function admitCargoLossSeam(book, eventName, payload, tick) {
  if (!CARGO_LOSS_SEAM_IDS.includes(eventName)) return false;
  if (!Number.isFinite(tick)) return false;
  syncBookTick(book, tick);
  if (eventName === 'cargo:fragileLost') {
    if (!fragileReceiptReal(payload)) return false;
    return admitKeyed(book, 'fragile:hold', CARGO_LOSS_ADMIT_TICKS[eventName], tick);
  }
  if (!cargoLossHasPod(payload)) return false;
  const tag = eventName === 'cargo:volatileVent' ? 'vent'
    : eventName === 'cargo:volatileRupture' ? 'rupture' : 'net';
  return admitKeyed(book, `${tag}:${payload.podId}`, CARGO_LOSS_ADMIT_TICKS[eventName], tick);
}

/** The cue row for a cargo loss, or null. `recipeId: null` is a caption-only row. */
export function cargoLossCue(eventName) {
  return CARGO_LOSS_CUES[eventName] || null;
}

/** Plays one cargo loss. Returns the played voice, a caption-only marker for a row another
 * system already voices, or null when the loss was not the pilot's to hear. */
export function playCargoLossSeam(host, book, eventName, payload) {
  const state = host && host.state;
  if (!cargoLossRelevant(state, eventName, payload)) return null;
  if (!admitCargoLossSeam(book, eventName, payload, worldFeelTick(state))) return null;
  const cue = cargoLossCue(eventName);
  if (!cue) return null;
  let played = null;
  if (cue.recipeId && typeof host.play === 'function') {
    const position = eventName === 'cargo:fragileLost' ? null : cargoLossPoint(state, payload);
    played = host.play(cue.recipeId, { id: cue.recipeId, position, gain: cue.gain });
    if (!played) return null;
  }
  if (cue.caption && typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(cue.caption, {
      assertive: cue.assertive === true,
      channel: 'cue',
    });
  }
  return played || { captionOnly: true };
}

// The site owner emits one receipt per successful fixed-tick advance, not while the cutter is
// blocked. A finite drill contact is far less intrusive than a 60 Hz click or an untended loop.
// Its sample layer ends in about 0.6s; nothing is scheduled after the last real receipt.
const CERES_CUTTER_STREAM = 'ceres-second-measure-cutter';
const CERES_CUTTER_GAP_TICKS = 60;
const CERES_CUTTER_MIN_GAP_TICKS = 36;

export function playCeresCutterContact(host, book, payload) {
  const state = host?.state;
  const receipt = payload?.receipt;
  const tick = receipt?.tick;
  // The worker replays genuine owner receipts after applying the reply's domains. Its facade
  // clock may describe the preceding reply or the end of a batch, not this individual advance.
  // Transport owns reply currency; the receipt tick owns this cue's order and work cadence.
  if (!book || !Number.isSafeInteger(tick) || tick < 0 || state?.mode !== 'flight'
    || state.world?.currentSectorId !== CERES_FLEET.sectorId || host.rt?._paused
    || payload?.siteId !== CERES_FLEET.siteId
    || !CERES_FLEET.persistence.operationIds.includes(payload.operationId)
    || receipt?.requestStreamId !== CERES_CUTTER_STREAM
    || receipt.requestSequence !== tick
    || !(Number.isFinite(receipt.amountApplied) && receipt.amountApplied > 0)) return null;

  const previous = book.ceresCutterReceiptTick;
  if (Number.isSafeInteger(previous) && tick <= previous) return null;
  const resumed = !Number.isSafeInteger(previous) || tick > previous + 1;
  book.ceresCutterReceiptTick = tick;
  if (resumed) book.ceresCutterResumed = true;
  const lastSpoke = book.ceresCutterSpokeTick;
  const gap = book.ceresCutterResumed ? CERES_CUTTER_MIN_GAP_TICKS : CERES_CUTTER_GAP_TICKS;
  if (Number.isSafeInteger(lastSpoke) && tick >= lastSpoke && tick - lastSpoke < gap) return null;
  // A batch can replay many simulation ticks at one audio instant. Keep its contacts from
  // piling up, using the existing output clock only to limit presentation, never gameplay.
  const audioTime = host.rt?.ctx?.currentTime;
  const lastAudioTime = book.ceresCutterAudioTime;
  if (Number.isFinite(audioTime) && Number.isFinite(lastAudioTime)
    && audioTime >= lastAudioTime && audioTime - lastAudioTime < CERES_CUTTER_MIN_GAP_TICKS / 60) return null;

  const entities = state.entities;
  if (!entities || typeof entities.values !== 'function') return null;
  let head = null;
  for (const entity of entities.values()) {
    if (ceresWorkfleetRoleForEntity(entity) !== 'cutterHead' || entity.alive === false
      || !(entity.hull > 0) || entity.id === state.playerId || entity.playerOwned === true
      || entity.data?.playerOwned === true || entity.data?.controlLease || entity.data?.disabled === true
      || !Number.isFinite(entity.pos?.x) || !Number.isFinite(entity.pos?.z)) continue;
    if (head) return null; // ambiguous world-record identity must not produce a false location
    head = entity;
  }
  if (!head || typeof host.play !== 'function') return null;
  book.ceresCutterSpokeTick = tick;
  book.ceresCutterResumed = false;
  if (Number.isFinite(audioTime)) book.ceresCutterAudioTime = audioTime;
  return host.play('sfx_mining_drill_contact', {
    position: { x: head.pos.x, z: head.pos.z }, gain: 0.35, captionOwned: true,
  });
}

export function installWorldFeelSeams(host, bus) {
  if (!bus || typeof bus.on !== 'function') return WORLD_FEEL_SEAM_IDS;
  const book = createWorldFeelBook(bus);
  for (const eventName of WORLD_FEEL_SEAM_IDS) {
    bus.on(eventName, (payload) => {
      const snap = eventName === 'flight:sweptHull' ? copySweptHullFeel(payload) : payload;
      playWorldFeelSeam(host, book, eventName, snap);
    });
  }
  for (const eventName of CARGO_LOSS_SEAM_IDS) {
    bus.on(eventName, (payload) => playCargoLossSeam(host, book, eventName, payload));
  }
  bus.on('worldSite:operationReceipt', (payload) => playCeresCutterContact(host, book, payload));
  bus.on('sim:pause', () => {
    delete book.ceresCutterSpokeTick;
    delete book.ceresCutterResumed;
    delete book.ceresCutterAudioTime;
  });
  return WORLD_FEEL_SEAM_IDS;
}
