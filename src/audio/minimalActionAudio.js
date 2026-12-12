// PQ-158.06 — the action sounds that teach response timing on the first playable.
// Audio is presentation: this module never writes sim state. Each row is one source event
// that must request a voice within 0.1 s (6 ticks) of the receipt. Bind only the gaps;
// shield, boost, vent, purchase, and Massline attach already speak on the default route.

import { ACTION_DEFS } from '../data/combatDefs.js';
import { captionRefusal, resolveRefusalRecipe } from './combatVerbCues.js';
import { masslineAttachVoice, readAttachTowMass } from './masslineInstrument.js';

export const MINIMAL_ACTION_AUDIO_MAX_DELAY_TICKS = 6;

export const COMBAT_ACTION_LIFECYCLE_EVENTS = Object.freeze([
  'combat:actionPhase',
  'combat:actionCompleted',
  'combat:actionCancelled',
  'combat:actionRejected',
]);

const ACTION_CUES_BY_ID = new Map(
  ACTION_DEFS.map((def) => [def.id, def.cues || null]),
);

// Lock, release, snap, denial, plus the dash-in and burst fire tells. Starts, ends, and
// reel.tick stay quiet so a six-verb combo cannot become thirty beats a second.
export const COMBAT_ACTION_SCORED_CUES = Object.freeze([
  'combat.action.dash.active',
  'combat.action.attach.lock',
  'combat.action.sling.release',
  'combat.action.cut.snap',
  'combat.action.burst.fire',
  'combat.action.cancel',
  'combat.action.reject',
]);

export const COMBAT_ACTION_QUIET_CUES = Object.freeze([
  'combat.action.dash.start', 'combat.action.dash.end',
  'combat.action.attach.start', 'combat.action.attach.end',
  'combat.action.reel.start', 'combat.action.reel.tick', 'combat.action.reel.end',
  'combat.action.sling.start', 'combat.action.sling.end',
  'combat.action.cut.start', 'combat.action.cut.end',
  'combat.action.burst.start', 'combat.action.burst.end',
]);

const SCORED_CUE_SET = new Set(COMBAT_ACTION_SCORED_CUES);
const QUIET_CUE_SET = new Set(COMBAT_ACTION_QUIET_CUES);

export const MINIMAL_ACTION_AUDIO = Object.freeze([
  Object.freeze({
    id: 'attachment',
    sourceEvent: 'tether:attached',
    recipeId: 'sfx.tetherLatch',
    importance: 0.78,
    cooldownTicks: 5,
    bind: false,
    via: 'presentation.tether.attach',
  }),
  Object.freeze({
    id: 'loadedLine',
    sourceEvent: 'tether:strain',
    recipeId: 'sfx_tether_strain_creak',
    importance: 0.72,
    cooldownTicks: 36,
    bind: true,
    when: loadedLineWhen,
  }),
  Object.freeze({
    id: 'release',
    sourceEvent: 'tether:releaseRated',
    recipeId: 'sfx_rope_release_snap',
    importance: 0.92,
    cooldownTicks: 8,
    bind: true,
    when: (payload, host) => {
      const klass = payload && payload.classification;
      const tick = host && host.state && host.state.tick;
      // The cut flag is set on the tether:broken tick, but reconcile-path cuts emit
      // releaseRated a tick or more later — a strict === would let the snap through.
      const cut = host && host.rt && host.rt._masslinePlayerCutTick;
      if (Number.isFinite(cut) && Number.isFinite(tick) && tick - cut >= 0 && tick - cut <= 4) {
        return false;
      }
      // The snap is the messy RELEASE's voice. Breaks and lost targets emit the same rating
      // with deliberate:false — the instrument's break snap already owns their ear, and a
      // quiet boundary (sector change, accepted handoff) wants silence, not a snap.
      return payload && payload.deliberate === true && (!klass || klass === 'messy');
    },
  }),
  Object.freeze({
    id: 'drillValid',
    sourceEvent: 'drill:spark',
    recipeId: 'sfx_mining_drill_contact',
    importance: 0.55,
    cooldownTicks: 8,
    bind: true,
    skipWhenMineOwnsEar: true,
    when: (payload) => !!(payload && payload.bite),
  }),
  Object.freeze({
    id: 'drillInvalid',
    sourceEvent: 'drill:warn',
    recipeId: 'sfx_mining_drill_abort',
    importance: 0.7,
    cooldownTicks: 20,
    bind: true,
    skipWhenMineOwnsEar: true,
  }),
  Object.freeze({
    id: 'shieldBreak',
    sourceEvent: 'shieldDown',
    recipeId: 'sfx.shieldBreak',
    importance: 0.94,
    cooldownTicks: 0,
    bind: false,
  }),
  Object.freeze({
    id: 'weaponVent',
    sourceEvent: 'weapons:vent',
    recipeId: 'sfx_wpn_overheat_vent',
    importance: 0.6,
    cooldownTicks: 12,
    bind: true,
    when: (payload, host) => payload?.phase === 'end' && payload.ownerId === host.state.playerId,
  }),
  Object.freeze({
    // G2: a denied latch has its own dull tick. It is not the menu error, the taut creak,
    // or the release snap, and the cooldown keeps a held button from repeating it.
    id: 'latchDenied',
    sourceEvent: 'tether:latchDenied',
    recipeId: 'sfx_massline_deny',
    importance: 0.72,
    cooldownTicks: 10,
    bind: true,
  }),
  Object.freeze({
    // The rope's OTHER refusal, and it used to be mute: you pressed cut, the line stayed exactly
    // where it was, and nothing told you the game had heard the key - so you pressed it again.
    // One deny language for the Massline means a refused cut answers in the same dull tick a
    // refused latch does. Its own id so telemetry can still tell the two verbs apart; the same
    // recipe, because the refusal is one voice and the success is what differs. The cooldown
    // matches the latch's so a held key cannot machine-gun the tick any more than the toast.
    id: 'cutDenied',
    sourceEvent: 'tether:cutDenied',
    recipeId: 'sfx_massline_deny',
    importance: 0.72,
    cooldownTicks: 10,
    bind: true,
  }),
  Object.freeze({
    id: 'engineMode',
    sourceEvent: 'ship:boostStart',
    recipeId: 'sfx_boost_whoosh',
    importance: 0.6,
    cooldownTicks: 18,
    bind: false,
  }),
  Object.freeze({
    id: 'purchase',
    sourceEvent: 'economy:tradeCompleted',
    recipeId: 'sfx_ui_confirm',
    importance: 0.65,
    cooldownTicks: 4,
    bind: false,
  }),
  Object.freeze({
    id: 'blockedProduction',
    sourceEvent: 'site:machineStatus',
    recipeId: 'sfx_ui_error',
    importance: 0.75,
    cooldownTicks: 45,
    bind: true,
    skipWhenMineOwnsEar: true,
    when: (payload) => {
      const state = payload && payload.state;
      return state === 'no-power' || state === 'no-geology'
        || state === 'no-network' || state === 'starved';
    },
  }),
]);

const BY_ID = new Map(MINIMAL_ACTION_AUDIO.map((row) => [row.id, row]));

function loadedLineWhen(payload, host) {
  const tether = host && host.state && host.state.player && host.state.player.tether;
  const phase = tether && tether.phase;
  if (phase === 'loaded' || phase === 'overload') return true;
  const load = tether && Number(tether.load);
  if (Number.isFinite(load) && load >= 0.55) return true;
  const payloadPhase = payload && payload.phase;
  if (payloadPhase === 'loaded' || payloadPhase === 'overload') return true;
  const payloadLoad = payload && Number(payload.load);
  return Number.isFinite(payloadLoad) && payloadLoad >= 0.55;
}

// Railgun spool-ear (fh2-mix-railgun-spool-ear): while a heavy mount's capacitor recharges —
// the only charge period the sim has, since combat:fire is its receipt — the railgun recipe
// itself sounds at a reduced rate under the capacitor pitch climb. The full-rate recipe
// releases on the mount's next combat:fire; a vent (phase 'start') or a dry press sags flat
// instead. Pure plan only: audioSystem owns the voices and releases them on exit.
export const RAILGUN_SPOOL = Object.freeze({
  recipeId: 'sfx_wpn_railgun',
  spoolRate: 0.45,
  spoolGain: 0.16,
  sagRecipeId: 'sfx_wpn_railgun_sag',
  sagGain: 0.3,
});

export function railgunSpoolSags(payload, spoolOwnerId, spoolWeaponId) {
  if (!payload || spoolOwnerId == null || payload.ownerId !== spoolOwnerId) return false;
  if (spoolWeaponId != null && payload.weaponId !== spoolWeaponId) return false;
  return payload.phase === 'start' || payload.phase === 'dry';
}

export function minimalActionAudioSpec(id) {
  return BY_ID.get(id) || null;
}

export function requestMinimalActionAudio(host, id, payload, tick) {
  const spec = BY_ID.get(id);
  if (!spec) return null;
  if (typeof spec.when === 'function' && !spec.when(payload, host)) return null;
  if (spec.skipWhenMineOwnsEar && typeof host._mineOwnsEar === 'function' && host._mineOwnsEar()) {
    return null;
  }
  const nowTick = Number.isFinite(tick) ? tick : Number(host && host.state && host.state.tick);
  const last = host._minimalActionLastTick && host._minimalActionLastTick[spec.id];
  if (Number.isFinite(last) && Number.isFinite(nowTick) && (nowTick - last) < spec.cooldownTicks) {
    return null;
  }
  if (!host._minimalActionLastTick) host._minimalActionLastTick = Object.create(null);
  if (Number.isFinite(nowTick)) host._minimalActionLastTick[spec.id] = nowTick;
  if (typeof host._applyPriorityCue === 'function') {
    host._applyPriorityCue({
      id: `minimal.${spec.id}`,
      importance: spec.importance,
      playerRelevance: 1,
    });
  }
  const position = payload && payload.pos && Number.isFinite(payload.pos.x) && Number.isFinite(payload.pos.z)
    ? payload.pos
    : null;
  if (typeof host.play !== 'function') return { spec, tick: nowTick, played: false };
  // fh2-mix-heavy-tow-attach: the attachment row varies by towed mass at attach (bare line
  // when no mass is published — exactly spec.importance/rate 1). Every other row is untouched.
  let attachVoice = null;
  if (spec.id === 'attachment') {
    let towMass = readAttachTowMass({ payload });
    if (towMass == null && payload && payload.targetId != null) {
      const entities = host.state && host.state.entities;
      const body = entities && typeof entities.get === 'function' ? entities.get(payload.targetId) : null;
      if (body && Number.isFinite(body.mass) && body.mass > 0) towMass = body.mass;
    }
    if (towMass == null && typeof host._tetherTowMass === 'function') {
      const m = host._tetherTowMass(host.state && host.state.player && host.state.player.tether);
      if (Number.isFinite(m) && m > 0) towMass = m;
    }
    attachVoice = masslineAttachVoice(towMass);
  }
  const denial = spec.id === 'latchDenied' || spec.id === 'cutDenied';
  const recipeId = denial ? resolveRefusalRecipe(payload?.reason) : spec.recipeId;
  if (denial) captionRefusal(host, payload?.reason);
  host.play(recipeId, {
    gain: attachVoice ? attachVoice.gain : spec.importance,
    ...(denial ? { refusalSource: spec.id, captionOwned: true } : {}),
    critical: spec.importance >= 0.8,
    reducedMotionKept: true,
    position,
    ...(attachVoice ? { rate: attachVoice.rate, towMass: attachVoice.towMass ?? undefined, attachHeaviness: attachVoice.heaviness } : {}),
  });
  if (!host._minimalActionLog) host._minimalActionLog = [];
  host._minimalActionLog.push({
    id: spec.id, recipeId, tick: nowTick,
    ...(attachVoice ? { rate: attachVoice.rate, attachHeaviness: attachVoice.heaviness } : {}),
  });
  return { spec, tick: nowTick, played: true };
}

export function bindMinimalActionAudio(host, bus) {
  if (!host || !bus || typeof bus.on !== 'function') return;
  for (const spec of MINIMAL_ACTION_AUDIO) {
    if (spec.bind !== true) continue;
    // PQ-158.02 owns loaded-line strain on the instrument. Isolated 158.06 hosts without
    // that method still bind the first-hour creak.
    if (spec.id === 'loadedLine' && typeof host._onMasslineInstrument === 'function') continue;
    bus.on(spec.sourceEvent, (payload) => {
      const tick = host.state && host.state.tick;
      requestMinimalActionAudio(host, spec.id, payload, tick);
    });
  }
}

export function actionCuesFor(actionId) {
  return ACTION_CUES_BY_ID.get(actionId) || null;
}

export function resolveCombatActionLifecycleCue(sourceEvent, payload = {}) {
  if (sourceEvent === 'combat:actionPhase') {
    return typeof payload.cueId === 'string' && payload.cueId ? payload.cueId : null;
  }
  const cues = ACTION_CUES_BY_ID.get(payload.actionId);
  if (sourceEvent === 'combat:actionCompleted') return (cues && cues.end) || null;
  if (sourceEvent === 'combat:actionCancelled') {
    return (cues && cues.cancel) || 'combat.action.cancel';
  }
  if (sourceEvent === 'combat:actionRejected') {
    return (cues && cues.reject) || 'combat.action.reject';
  }
  return null;
}

export function shouldPlayCombatActionCue(cueId) {
  return typeof cueId === 'string' && SCORED_CUE_SET.has(cueId);
}

export function isQuietCombatActionCue(cueId) {
  return typeof cueId === 'string' && QUIET_CUE_SET.has(cueId);
}

export function combatActionLifecyclePlayerRelevant(state, payload = {}) {
  const playerId = state && state.playerId;
  if (playerId == null) return true;
  if (payload.actorId === playerId) return true;
  const target = payload.target;
  const targetId = target && target.kind === 'entity'
    ? target.entityId
    : (payload.targetId != null ? payload.targetId : (target && target.entityId));
  return targetId === playerId;
}

export function requestCombatActionAudio(host, sourceEvent, payload, tick) {
  const cueId = resolveCombatActionLifecycleCue(sourceEvent, payload);
  const nowTick = Number.isFinite(tick) ? tick : Number(host && host.state && host.state.tick);
  const relevant = combatActionLifecyclePlayerRelevant(host && host.state, payload);
  const scored = shouldPlayCombatActionCue(cueId);
  const record = {
    sourceEvent,
    cueId,
    tick: nowTick,
    played: false,
    quiet: !scored,
    relevant,
    reason: payload && payload.reason || null,
    actionId: payload && payload.actionId || null,
  };
  if (!host._combatActionLog) host._combatActionLog = [];
  host._combatActionLog.push(record);
  if (host._combatActionLog.length > 64) host._combatActionLog.shift();
  if (!cueId || !relevant || !scored) return record;
  const last = host._combatActionLastTick && host._combatActionLastTick[cueId];
  if (Number.isFinite(last) && Number.isFinite(nowTick) && (nowTick - last) < 4) {
    return record;
  }
  if (!host._combatActionLastTick) host._combatActionLastTick = Object.create(null);
  if (Number.isFinite(nowTick)) host._combatActionLastTick[cueId] = nowTick;
  const importance = cueId === 'combat.action.reject' || cueId === 'combat.action.cut.snap' ? 0.9 : 0.78;
  if (typeof host._applyPriorityCue === 'function') {
    host._applyPriorityCue({
      id: cueId,
      importance,
      playerRelevance: 1,
    });
  }
  const actor = host.state && host.state.entities && host.state.entities.get && payload && payload.actorId != null
    ? host.state.entities.get(payload.actorId)
    : null;
  const position = payload && payload.pos && Number.isFinite(payload.pos.x) && Number.isFinite(payload.pos.z)
    ? payload.pos
    : (actor && actor.pos) || null;
  if (typeof host.play !== 'function') return record;
  host.play(cueId, {
    gain: importance,
    critical: importance >= 0.8,
    reducedMotionKept: true,
    position,
    cueId,
  });
  record.played = true;
  return record;
}

export function bindCombatActionLifecycleAudio(host, bus) {
  if (!host || !bus || typeof bus.on !== 'function') return;
  for (const sourceEvent of COMBAT_ACTION_LIFECYCLE_EVENTS) {
    bus.on(sourceEvent, (payload) => {
      const tick = host.state && host.state.tick;
      requestCombatActionAudio(host, sourceEvent, payload || {}, tick);
    });
  }
}
