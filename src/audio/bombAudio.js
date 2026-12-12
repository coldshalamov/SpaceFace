// PQ-205.01 — drift-bomb audio catalog and status-owned loops.
// Presentation only: never writes sim state, never owns a wall-clock timer. Field loops follow
// the live bomb entity and die on bombs:fieldEnded / spent / missing owner. Burn and goo loops
// follow combat.entities[*].statuses and die when that bag says they expired.

import { bombDef } from '../data/bombs.js';
import { bombFieldEnvelope } from '../combat/bombDynamics.js';
import { TABLE_HEARING_FAR_WU } from '../render/tabletopPolicy.js';
import { BOMB_BLINK_CADENCE, resolveBombBlinkStep } from './massAwareSound.js';

export const BOMB_FIELD_LOOP_PREFIX = 'bombField_';
export const BOMB_STATUS_LOOP_PREFIX = 'bombStatus_';
export const BOMB_STATUS_LOOP_CAP = 8;
export const BOMB_AUDIO_TICK_HZ = 60;

// Sources past hearing attenuate to silence on every mix term — wanted loops only exist
// inside the table so reconcile releases drifted-out voices instead of holding them floored.
const HEARING_FAR2 = TABLE_HEARING_FAR_WU * TABLE_HEARING_FAR_WU;

function playerPos(state) {
  const entities = state && state.entities;
  const player = entities && typeof entities.get === 'function' && state.playerId != null
    ? entities.get(state.playerId)
    : null;
  const pos = player && player.pos;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

export const BOMB_AUDIO_CUES = Object.freeze({
  bomb_frag: Object.freeze({ detonate: 'bombs.frag.burst', recipeId: 'sfx_bomb_frag_burst' }),
  bomb_concussion: Object.freeze({ detonate: 'bombs.concussion.shove', recipeId: 'sfx_bomb_concussion_shove' }),
  bomb_singularity: Object.freeze({
    detonate: 'bombs.slug.inhale',
    recipeId: 'sfx_bomb_slug_inhale',
    fieldLoop: 'bombs.slug.inhale',
    fieldLoopRecipeId: 'sfx_bomb_slug_inhale',
    collapse: 'bombs.slug.collapse',
    collapseRecipeId: 'sfx_bomb_slug_collapse',
  }),
  bomb_goo: Object.freeze({ detonate: 'bombs.goo.burst', recipeId: 'sfx_bomb_goo_burst' }),
  bomb_emp: Object.freeze({ detonate: 'bombs.emp.pulse', recipeId: 'sfx_bomb_emp_pulse' }),
  bomb_thermite: Object.freeze({ detonate: 'bombs.thermite.ignite', recipeId: 'sfx_bomb_thermite_ignite' }),
  bomb_scrambler: Object.freeze({ detonate: 'bombs.scrambler.spin', recipeId: 'sfx_bomb_scrambler_spin' }),
  bomb_anchor: Object.freeze({ detonate: 'bombs.anchor.settle', recipeId: 'sfx_bomb_anchor_settle' }),
});

export const BOMB_STATUS_AUDIO = Object.freeze({
  status_burning: Object.freeze({
    cueId: 'combat.status.burning',
    recipeId: 'sfx_bomb_thermite_burn',
    caption: 'Your hull is burning.',
    gain: 0.38,
  }),
  status_goo: Object.freeze({
    cueId: 'combat.status.goo',
    recipeId: 'sfx_bomb_goo_residue',
    caption: 'Goo on your hull.',
    gain: 0.28,
  }),
});

export const BOMB_CUE_TO_RECIPE = Object.freeze({
  'bombs.frag.burst': 'sfx_bomb_frag_burst',
  'bombs.concussion.shove': 'sfx_bomb_concussion_shove',
  'bombs.slug.inhale': 'sfx_bomb_slug_inhale',
  'bombs.slug.collapse': 'sfx_bomb_slug_collapse',
  'bombs.goo.burst': 'sfx_bomb_goo_burst',
  'bombs.emp.pulse': 'sfx_bomb_emp_pulse',
  'bombs.thermite.ignite': 'sfx_bomb_thermite_ignite',
  'bombs.scrambler.spin': 'sfx_bomb_scrambler_spin',
  'bombs.anchor.settle': 'sfx_bomb_anchor_settle',
  'combat.status.burning': 'sfx_bomb_thermite_burn',
  'combat.status.goo': 'sfx_bomb_goo_residue',
  'bombs:cycle': 'sfx_bomb_rack_cycle',
  'bombs:rackChanged': 'sfx_bomb_rack_change',
});

export const BOMB_RACK_CUES = Object.freeze({
  cycle: 'sfx_bomb_rack_cycle',
  rackChanged: 'sfx_bomb_rack_change',
});

const FIELD_LOOP_CUES = new Set(
  Object.values(BOMB_AUDIO_CUES).map((row) => row.fieldLoop).filter(Boolean),
);
const FIELD_LOOP_RECIPES = new Set(
  Object.values(BOMB_AUDIO_CUES).map((row) => row.fieldLoopRecipeId).filter(Boolean),
);

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

export function bombAudioCatalog(payloadId) {
  return BOMB_AUDIO_CUES[payloadId] || BOMB_AUDIO_CUES.bomb_frag;
}

export function resolveBombDetonationCue(payloadId, trigger) {
  const row = bombAudioCatalog(payloadId);
  if (trigger === 'collapse' && row.collapse) return row.collapse;
  return row.detonate;
}

// SF-229 — shared bay handling stays on the rack click; each payload's mechanism
// is the detonate recipe, heard early (arm) and fully (detonate) at different rates.
const BOMB_FAMILY_RATE = Object.freeze({
  bomb_frag: 1.28,
  bomb_concussion: 0.72,
  bomb_singularity: 0.55,
  bomb_goo: 0.84,
  bomb_emp: 1.55,
  bomb_thermite: 0.64,
  bomb_scrambler: 1.42,
  bomb_anchor: 0.48,
});

const BOMB_PHASE_CAPTION = Object.freeze({
  release: 'Payload released.',
  arm: 'Payload arming.',
  detonate: 'Payload detonated.',
  destroyed: null,
});

export function resolveBombPhaseVoice(payloadId, phase) {
  const id = payloadId && BOMB_AUDIO_CUES[payloadId] ? payloadId : 'bomb_frag';
  const row = bombAudioCatalog(id);
  const step = String(phase || '');
  if (step === 'destroyed' || step === 'spent') {
    return Object.freeze({
      play: false, phase: 'destroyed', recipeId: null, rate: 1, gain: 0, caption: null, payloadId: id,
    });
  }
  const family = BOMB_FAMILY_RATE[id] || 1;
  if (step === 'release' || step === 'dropped') {
    return Object.freeze({
      play: true,
      phase: 'release',
      recipeId: BOMB_RACK_CUES.cycle,
      rate: family,
      gain: 0.42,
      caption: BOMB_PHASE_CAPTION.release,
      payloadId: id,
      mechanism: row.recipeId,
    });
  }
  if (step === 'arm' || step === 'primed' || step === 'armed') {
    return Object.freeze({
      play: true,
      phase: 'arm',
      recipeId: row.recipeId,
      rate: Math.round(family * 0.72 * 1000) / 1000,
      gain: 0.34,
      caption: BOMB_PHASE_CAPTION.arm,
      payloadId: id,
    });
  }
  return Object.freeze({
    play: true,
    phase: 'detonate',
    recipeId: row.recipeId,
    rate: 1,
    gain: 0.92,
    caption: BOMB_PHASE_CAPTION.detonate,
    payloadId: id,
  });
}

export function isBombFieldLoopCue(cueId) {
  return typeof cueId === 'string' && FIELD_LOOP_CUES.has(cueId);
}

export function isBombFieldLoopRecipe(recipeId) {
  return typeof recipeId === 'string' && FIELD_LOOP_RECIPES.has(recipeId);
}

export function bombFieldLoopKey(bombId) {
  if (bombId == null) return null;
  return BOMB_FIELD_LOOP_PREFIX + String(bombId);
}

export function bombStatusLoopKey(targetId, statusId) {
  if (targetId == null || !statusId) return null;
  return BOMB_STATUS_LOOP_PREFIX + String(statusId) + '_' + String(targetId);
}

export function bombFieldLoopRecipeId(payloadId) {
  const row = bombAudioCatalog(payloadId);
  return row.fieldLoopRecipeId || null;
}

const STATUS_LOOP_CUES = new Set(
  Object.values(BOMB_STATUS_AUDIO).map((row) => row.cueId),
);

/** True for the continuous status cue ids — these ride tracked loops, never a one-shot voice. */
export function isBombStatusLoopCue(cueId) {
  return typeof cueId === 'string' && STATUS_LOOP_CUES.has(cueId);
}

export function authoredBombPeak(recipe) {
  if (!recipe) return 0;
  const peak = Number(recipe.gainEnvelope && recipe.gainEnvelope.peak);
  if (Number.isFinite(peak) && peak > 0) return peak;
  return recipe.category === 'explosion' ? 0.85 : 0.4;
}

/** Live field strength 1→endStrength, then 0. Audio reads the sim envelope; it does not clock itself. */
export function bombFieldLoopEnvelope(state, bomb) {
  const data = bomb && bomb.data;
  const def = bombDef(data && data.bombId);
  const field = def && def.field;
  if (!field || data.phase !== 'field') return 0;
  const now = Number.isFinite(state && state.simTime)
    ? state.simTime
    : (Number(state && state.tick) || 0) / BOMB_AUDIO_TICK_HZ;
  return bombFieldEnvelope(now, data.fieldStartedAt, field.durationS, field.endStrength ?? 1);
}

export function gooResidueGain(stacks, baseGain = BOMB_STATUS_AUDIO.status_goo.gain) {
  return clamp(baseGain * (0.55 + 0.45 * clamp(Number(stacks) || 1, 1, 3) / 3), 0.08, 0.7);
}

/** PB-ORD-A (SF-036): the burn loop reads as committed only at the actual stack count —
 *  one stack is a thin splash, a maxed sustained burn is loud. Same curve as goo. */
export function burnResidueGain(stacks, baseGain = BOMB_STATUS_AUDIO.status_burning.gain) {
  return clamp(baseGain * (0.55 + 0.45 * clamp(Number(stacks) || 1, 1, 3) / 3), 0.08, 0.7);
}

function simNow(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : (Number(state && state.tick) || 0) / BOMB_AUDIO_TICK_HZ;
}

function liveBombList(state) {
  const index = state && state.entityIndex;
  if (index && index.__spacefaceEntityIndexV1 && index.ready === true && Array.isArray(index.bombs)) {
    return index.bombs;
  }
  if (state && Array.isArray(state.entityList)) return state.entityList;
  if (state && state.entities && typeof state.entities.values === 'function') {
    return state.entities.values();
  }
  return [];
}

function liveChargeList(state) {
  const index = state && state.entityIndex;
  if (index && index.__spacefaceEntityIndexV1 && index.ready === true && Array.isArray(index.charges)) {
    return index.charges;
  }
  if (state && Array.isArray(state.entityList)) return state.entityList;
  if (state && state.entities && typeof state.entities.values === 'function') {
    return state.entities.values();
  }
  return [];
}

/**
 * Pure selector for live bombs and armed impulse charges that should emit accelerating
 * countdown blink ticks within tabletop hearing range.
 */
export function collectBombBlinkTargets(state, out = []) {
  out.length = 0;
  if (!state) return out;
  const now = simNow(state);
  const player = playerPos(state);
  const px = player ? player.x : 0;
  const pz = player ? player.z : 0;

  for (const bomb of liveBombList(state)) {
    if (!bomb || bomb.alive === false || bomb.type !== 'bomb') continue;
    const d = bomb.data;
    if (!d) continue;
    const isWarning = d.phase === 'warning';
    const isArmedDrift = d.phase === 'drift' && !!d.armed;
    if (!isWarning && !isArmedDrift) continue;
    const targetTime = isWarning
      ? (Number.isFinite(d.resolveAt) ? d.resolveAt : d.detonateAt)
      : d.detonateAt;
    if (!Number.isFinite(targetTime)) continue;
    const remainingS = Math.max(0, targetTime - now);
    if (!isWarning && remainingS > BOMB_BLINK_CADENCE.WINDOW_S) continue;
    const pos = bomb.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const dx = pos.x - px, dz = pos.z - pz;
      if (dx * dx + dz * dz > HEARING_FAR2) continue;
    }
    const warningSpan = Number.isFinite(d.resolveAt) && Number.isFinite(d.warningAt)
      ? d.resolveAt - d.warningAt
      : NaN;
    const windowS = isWarning
      ? Math.max(0.25, (Number.isFinite(warningSpan) && warningSpan > 0 ? warningSpan : BOMB_BLINK_CADENCE.WINDOW_S))
      : BOMB_BLINK_CADENCE.WINDOW_S;
    out.push({
      id: bomb.id,
      pos: pos || null,
      familyRate: d.ownerId != null && d.ownerId !== state.playerId ? BOMB_FAMILY_RATE[d.bombId] || 1 : 1,
      remainingS,
      windowS,
    });
  }

  for (const charge of liveChargeList(state)) {
    if (!charge || charge.alive === false || charge.type !== 'charge') continue;
    const d = charge.data;
    if (!d || !d.armed) continue;
    const pos = charge.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const dx = pos.x - px, dz = pos.z - pz;
      if (dx * dx + dz * dz > HEARING_FAR2) continue;
    }
    const fuseEnd = Number.isFinite(d.detonateAt)
      ? d.detonateAt
      : (Number.isFinite(d.fuseEndsAt) ? d.fuseEndsAt : null);
    const windowS = BOMB_BLINK_CADENCE.WINDOW_S;
    const remainingS = fuseEnd != null ? Math.max(0, fuseEnd - now) : windowS * 0.65;
    out.push({
      id: charge.id,
      pos: pos || null,
      remainingS,
      windowS,
    });
  }

  return out;
}

export function collectBombFieldLoopSpecs(state, out = []) {
  out.length = 0;
  if (!state) return out;
  const player = playerPos(state);
  const px = player ? player.x : 0;
  const pz = player ? player.z : 0;
  for (const bomb of liveBombList(state)) {
    if (!bomb || bomb.alive === false || bomb.type !== 'bomb') continue;
    const data = bomb.data;
    if (!data || data.phase !== 'field') continue;
    const recipeId = bombFieldLoopRecipeId(data.bombId);
    if (!recipeId) continue;
    const pos = bomb.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const dx = pos.x - px, dz = pos.z - pz;
      if (dx * dx + dz * dz > HEARING_FAR2) continue;
    }
    const envelope = bombFieldLoopEnvelope(state, bomb);
    if (!(envelope > 0)) continue;
    out.push({
      key: bombFieldLoopKey(bomb.id),
      bombId: bomb.id,
      payloadId: data.bombId,
      recipeId,
      trackId: bomb.id,
      envelope,
      position: bomb.pos || null,
    });
  }
  return out;
}

const BOMB_STATUS_IDS = Object.keys(BOMB_STATUS_AUDIO);
const _rankedScratch = [];

export function collectBombStatusLoopSpecs(state, out = []) {
  out.length = 0;
  const table = state && state.combat && state.combat.entities;
  const entities = state && state.entities;
  if (!table || typeof table !== 'object' || !entities || typeof entities.get !== 'function') return out;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const player = state.playerId != null ? entities.get(state.playerId) : null;
  const ppos = player && player.pos;
  const px = ppos && Number.isFinite(ppos.x) ? ppos.x : 0;
  const pz = ppos && Number.isFinite(ppos.z) ? ppos.z : 0;
  const ranked = _rankedScratch;
  ranked.length = 0;
  for (const key in table) {
    const runtime = table[key];
    const statuses = runtime && runtime.statuses;
    if (!statuses) continue;
    let any = false;
    for (const k in statuses) { any = true; break; }
    if (!any) continue;
    const entity = entities.get(key) || entities.get(Number(key));
    if (!entity || entity.alive === false || !entity.pos) continue;
    for (let si = 0; si < BOMB_STATUS_IDS.length; si++) {
      const statusId = BOMB_STATUS_IDS[si];
      const active = statuses[statusId];
      if (!active || !Number.isFinite(active.expiresTick) || !(active.expiresTick > tick)) continue;
      const spec = BOMB_STATUS_AUDIO[statusId];
      const stacks = Math.max(1, Number(active.stacks) || 1);
      const dx = entity.pos.x - px;
      const dz = entity.pos.z - pz;
      if (dx * dx + dz * dz > HEARING_FAR2) continue;
      ranked.push({
        key: bombStatusLoopKey(entity.id, statusId),
        targetId: entity.id,
        statusId,
        recipeId: spec.recipeId,
        trackId: entity.id,
        stacks,
        remainingTicks: active.expiresTick - tick,
        gain: statusId === 'status_goo' ? gooResidueGain(stacks, spec.gain)
          : statusId === 'status_burning' ? burnResidueGain(stacks, spec.gain)
            : spec.gain,
        dist2: dx * dx + dz * dz,
        position: entity.pos,
      });
    }
  }
  if (ranked.length === 0) return out;
  ranked.sort((a, b) => a.dist2 - b.dist2 || String(a.key).localeCompare(String(b.key)));
  const cap = Math.min(BOMB_STATUS_LOOP_CAP, ranked.length);
  for (let i = 0; i < cap; i++) out.push(ranked[i]);
  ranked.length = 0;
  return out;
}

function stopLoop(host, key) {
  const rt = host && host.rt;
  if (!rt || !rt.loops) return false;
  const voice = rt.loops[key];
  if (!voice) return false;
  if (typeof host._endLoopVoice === 'function') host._endLoopVoice(voice);
  delete rt.loops[key];
  return true;
}

function startTrackedLoop(host, spec, gain) {
  const rt = host && host.rt;
  if (!rt || !rt.loops || spec == null || spec.key == null) return null;
  if (rt.loops[spec.key]) return rt.loops[spec.key];
  if (typeof host._startLoopVoice !== 'function') return null;
  const entity = spec.trackId != null && host.state && host.state.entities && typeof host.state.entities.get === 'function'
    ? host.state.entities.get(spec.trackId)
    : null;
  const voice = host._startLoopVoice(spec.recipeId, spec.position || (entity && entity.pos) || null, gain, {
    entity,
    follow: true,
    trackId: spec.trackId,
  });
  if (!voice) return null;
  voice.trackId = spec.trackId;
  voice.loop = true;
  voice.busName = 'combat';
  voice.role = 'combat';
  voice._bombKey = spec.key;
  if (Number.isFinite(spec.envelope)) voice._fieldEnvelope = spec.envelope;
  else voice._fieldEnvelope = 1;
  if (Number.isFinite(spec.gain)) voice._baseGain = spec.gain;
  voice._statusScale = 1;
  rt.loops[spec.key] = voice;
  if (typeof host._markLoopPositionDirty === 'function') host._markLoopPositionDirty();
  return voice;
}

export function startBombFieldLoop(host, payload) {
  if (!payload) return null;
  const bombId = payload.bombId != null ? payload.bombId : payload.trackId;
  const payloadId = payload.payloadId || (payload.bomb && payload.bomb.data && payload.bomb.data.bombId);
  const recipeId = bombFieldLoopRecipeId(payloadId);
  if (bombId == null || !recipeId) return null;
  if (payload.trigger === 'collapse') return null;
  return startTrackedLoop(host, {
    key: bombFieldLoopKey(bombId),
    recipeId,
    trackId: bombId,
    position: payload.pos || payload.position || null,
    envelope: 1,
  }, 0.55);
}

export function stopBombFieldLoop(host, bombId) {
  return stopLoop(host, bombFieldLoopKey(bombId));
}

export function stopAllBombAudioLoops(host, pause = false) {
  const rt = host && host.rt;
  if (!rt) return 0;
  if (!pause) {
    rt._dartFuses?.clear();
    rt._bombPhaseAdmit = null;
  }
  if (rt._bombBlinkNext && typeof rt._bombBlinkNext.clear === 'function') {
    rt._bombBlinkNext.clear();
  }
  if (!rt.loops) return 0;
  let n = 0;
  for (const key of Object.keys(rt.loops)) {
    if (key.startsWith(BOMB_FIELD_LOOP_PREFIX) || key.startsWith(BOMB_STATUS_LOOP_PREFIX)) {
      if (stopLoop(host, key)) n++;
    }
  }
  return n;
}

function reconcileLoops(host, wanted, kind) {
  const rt = host && host.rt;
  if (!rt || !rt.loops) return;
  const prefix = kind === 'field' ? BOMB_FIELD_LOOP_PREFIX : BOMB_STATUS_LOOP_PREFIX;
  const keep = new Set(wanted.map((row) => row.key));
  for (const key of Object.keys(rt.loops)) {
    if (!key.startsWith(prefix)) continue;
    if (!keep.has(key)) stopLoop(host, key);
  }
  for (const spec of wanted) {
    const existing = rt.loops[spec.key];
    if (existing) {
      if (Number.isFinite(spec.envelope)) existing._fieldEnvelope = spec.envelope;
      if (kind === 'status' && Number.isFinite(spec.gain)) existing._baseGain = spec.gain;
      existing._statusScale = 1;
      continue;
    }
    startTrackedLoop(host, spec, spec.gain == null ? 0.55 : spec.gain);
  }
}

const _fieldWanted = [];
const _statusWanted = [];
const _blinkTargets = [];
const _activeBlinkIds = new Set();

/**
 * Schedule accelerating countdown blink ticks for active warning/armed bombs and charges.
 */
export function syncBombBlinkTicks(host) {
  if (!host || !host.state || !host.rt || host.rt._paused || typeof host.play !== 'function') return 0;
  const targets = collectBombBlinkTargets(host.state, _blinkTargets);
  const fuses = host.rt._dartFuses;
  if (fuses?.size) {
    const state = host.state, tick = state.tick;
    for (const [id, fuse] of fuses) {
      const body = state.entities.get(id);
      if (!body?.alive || body.occupantGeneration !== fuse.life || tick > fuse.until) {
        fuses.delete(id);
        continue;
      }
      // The same short mechanism follows the body. Held Darts click slowly, then
      // ratchet up during the actual grace interval and settle into an armed beat.
      const remaining = fuse.line && fuse.arm == null ? 1 : Math.max(0, (fuse.arm - tick) / fuse.span);
      targets.push({ id, pos: body.pos, remainingS: remaining, windowS: 1,
        familyRate: 1.16, armed: fuse.line && fuse.arm != null && tick >= fuse.arm });
    }
  }
  const existingBook = host.rt._bombBlinkNext instanceof Map ? host.rt._bombBlinkNext : null;
  if (targets.length === 0) {
    if (existingBook && existingBook.size > 0) existingBook.clear();
    return 0;
  }
  const book = existingBook || (host.rt._bombBlinkNext = new Map());
  _activeBlinkIds.clear();
  for (let i = 0; i < targets.length; i++) _activeBlinkIds.add(targets[i].id);
  for (const id of book.keys()) {
    if (!_activeBlinkIds.has(id)) book.delete(id);
  }
  const now = simNow(host.state);
  let fired = 0;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const step = resolveBombBlinkStep(target.remainingS, target.windowS);
    const nextTickAt = book.get(target.id);
    if (nextTickAt == null || now >= nextTickAt || nextTickAt - now > BOMB_BLINK_CADENCE.MAX_INTERVAL_S * 2) {
      host.play(BOMB_BLINK_CADENCE.TICK_RECIPE_ID, {
        gain: step.gain,
        rate: step.rate * (target.familyRate || 1),
        position: target.pos,
        lockRate: true,
      });
      book.set(target.id, now + (target.armed ? 0.24 : step.intervalS));
      fired++;
    }
  }
  return fired;
}

// Same two status identities as the tracked loops. An applied stack extends the existing
// visit. The receipt also works before a muted player has ever unlocked an audio context.
function captionPlayerStatus(host, targetId, statusId, expiresTick) {
  const state = host.state;
  if (targetId == null || targetId !== state?.playerId || !host.rt || !Object.hasOwn(BOMB_STATUS_AUDIO, statusId)) return;
  const tick = state.tick || 0;
  if (!(expiresTick > tick)) return;
  const live = host.rt._playerResidue ||= Object.create(null);
  const fresh = !(live[statusId] > tick);
  live[statusId] = expiresTick;
  if (!fresh || state.settings?.accessibility?.captions === false) return;
  const spec = BOMB_STATUS_AUDIO[statusId];
  host._emitPresentationCaption?.(spec.caption, { assertive: true, recipeId: spec.recipeId, authored: true });
}

export function syncBombAudioLoops(host) {
  if (!host || !host.state || !host.rt) return;
  reconcileLoops(host, collectBombFieldLoopSpecs(host.state, _fieldWanted), 'field');
  collectBombStatusLoopSpecs(host.state, _statusWanted);
  for (const spec of _statusWanted) {
    if (spec.targetId === host.state.playerId) {
      captionPlayerStatus(host, spec.targetId, spec.statusId, (host.state.tick || 0) + spec.remainingTicks);
    }
  }
  reconcileLoops(host, _statusWanted, 'status');
  syncBombBlinkTicks(host);
}

function playBombPhase(host, phase, payload) {
  if (!host || !payload) return null;
  const voice = resolveBombPhaseVoice(payload.payloadId, phase);
  if (!voice.play || typeof host.play !== 'function') return voice.play ? voice : null;
  const rt = host.rt || (host.rt = {});
  const book = rt._bombPhaseAdmit || (rt._bombPhaseAdmit = Object.create(null));
  const key = `${voice.phase}:${payload.bombId != null ? payload.bombId : payload.payloadId}`;
  if (book[key]) return null;
  book[key] = true;
  const played = host.play(voice.recipeId, {
    gain: voice.gain,
    rate: voice.rate,
    position: payload.pos || null,
    warning: voice.phase === 'arm',
  });
  if (played && voice.caption && typeof host._emitPresentationCaption === 'function') {
    host._emitPresentationCaption(voice.caption, { assertive: voice.phase === 'arm', channel: 'cue' });
  }
  return played;
}

export function bindBombAudio(host, bus) {
  if (!host || !bus || typeof bus.on !== 'function') return;
  function light(p, line) {
    const rt = host.rt;
    if (!rt || p?.entityId == null) return;
    const body = host.state?.entities?.get(p.entityId);
    const life = p.sourceGeneration ?? body?.occupantGeneration;
    if (life == null || (body && life !== body.occupantGeneration)) return;
    const fuses = rt._dartFuses ||= new Map();
    const prior = fuses.get(p.entityId);
    const start = p.tick ?? host.state.tick;
    if (prior?.life === life && (prior.start > start || (prior.line && !line))) return;
    const arm = line ? p.armAtTick : start + p.durationTicks;
    fuses.set(p.entityId, { life, line, start, arm, span: Math.max(1, arm - start), until: line ? Infinity : arm });
    rt._bombBlinkNext?.delete(p.entityId);
  }
  function extinguish(p, spent) {
    const fuses = host.rt?._dartFuses;
    const fuse = fuses?.get(p?.entityId);
    if (!fuse || (!spent && fuse.line) || p.tick < fuse.start) return;
    const life = p.occupantGeneration ?? p.sourceGeneration ?? host.state?.entities?.get(p.entityId)?.occupantGeneration;
    if (life === fuse.life) fuses.delete(p.entityId);
  }
  bus.on('ai:telegraph', p => {
    if (p?.kind === 'detonator_fuse' && p.durationTicks > 0) light(p, false);
  }, { committedPresentation: true });
  bus.on('ai:doctrinePhase', p => {
    if (p?.doctrineId === 'detonator_run' && p.phase === 'breakaway') extinguish(p, false);
  }, { committedPresentation: true });
  bus.on('detonator:lineFuse', p => light(p, true));
  bus.on('detonator:detonated', p => extinguish(p, true));
  bus.on('bombs:dropped', p => {
    if (p?.ownerId == null || p.ownerId === host.state?.playerId) playBombPhase(host, 'release', p);
    else host.play?.('sfx_massline_bomb_drop', { position: p.pos, gain: 0.32, rate: BOMB_FAMILY_RATE[p.payloadId] || 1 });
  });
  bus.on('bombs:primed', (payload) => playBombPhase(host, 'arm', payload));
  bus.on('bombs:armed', (payload) => playBombPhase(host, 'arm', payload));
  function endCountdown(id) {
    if (id == null) return;
    host.rt?._bombBlinkNext?.delete(id);
    const book = host.rt?._bombPhaseAdmit;
    if (book) {
      delete book['release:' + id];
      delete book['arm:' + id];
    }
  }
  bus.on('bombs:destroyed', payload => {
    endCountdown(payload?.bombId);
    if (payload?.bombId != null) stopBombFieldLoop(host, payload.bombId);
  });
  bus.on('bombs:detonated', (payload) => {
    if (!payload) return;
    endCountdown(payload.bombId);
    if (payload.trigger === 'collapse') {
      stopBombFieldLoop(host, payload.bombId);
      return;
    }
    startBombFieldLoop(host, payload);
  });
  bus.on('bombs:fieldEnded', (payload) => {
    stopBombFieldLoop(host, payload && payload.bombId);
  });
  bus.on('bombs:released', () => stopAllBombAudioLoops(host));
  bus.on('sector:exit', () => stopAllBombAudioLoops(host));
  bus.on('sector:enter', () => stopAllBombAudioLoops(host));
  bus.on('game:new', () => stopAllBombAudioLoops(host));
  bus.on('game:newGame', () => stopAllBombAudioLoops(host));
  bus.on('save:loaded', () => stopAllBombAudioLoops(host));
  // Pause must be quiet: kill field/status loops now; on resume the paused-state
  // sim still wants them and the next syncBombAudioLoops pass restarts them.
  bus.on('sim:pause', () => stopAllBombAudioLoops(host, true));
  bus.on('combat:statusApplied', (p) => {
    if (p) captionPlayerStatus(host, p.targetId, p.statusId, p.expiresTick);
  });
  bus.on('combat:statusExpired', (payload) => {
    if (!payload) return;
    if (payload.targetId === host.state?.playerId && host.rt?._playerResidue) {
      delete host.rt._playerResidue[payload.statusId];
    }
    stopLoop(host, bombStatusLoopKey(payload.targetId, payload.statusId));
  });
  // VERB-23: Cycling the bomb rack clicks and a changed rack is heard
  bus.on('bombs:cycle', () => {
    if (typeof host.play === 'function') {
      host.play(BOMB_RACK_CUES.cycle, { gain: 0.45 });
    }
  });
  bus.on('bombs:rackChanged', () => {
    if (typeof host.play === 'function') {
      host.play(BOMB_RACK_CUES.rackChanged, { gain: 0.55 });
    }
  });
  host._syncBombAudio = () => syncBombAudioLoops(host);
}
