// WS5: moment-to-moment combat juice — pure edge detectors and classifiers for the audio/HUD
// cues. Everything here is pure and sim-free: the audio system samples state in its frame loop
// and these helpers decide when a cue genuinely edges, so the logic is testable without a mix.

// Live weapon definitions, lazily indexed by defId — the heat cap lives on the definition
// (heatMax), never on the mount. Pure lookup, zero sim writes.
import { WEAPONS } from '../data/weapons.js';
let DEF_HEAT_MAX = null;
function defHeatMax(defId) {
  if (!defId) return 0;
  if (!DEF_HEAT_MAX) {
    DEF_HEAT_MAX = new Map();
    for (const def of (Array.isArray(WEAPONS) ? WEAPONS : Object.values(WEAPONS || {}))) {
      if (def && def.id && Number.isFinite(Number(def.heatMax))) DEF_HEAT_MAX.set(def.id, Number(def.heatMax));
    }
  }
  return Number(DEF_HEAT_MAX.get(defId)) || 0;
}

/**
 * Highest weapon-heat ratio across the player's guns (0..1). Live shape (src/systems/weapons.js):
 * mounts carry `_heat` (underscore) on `player.data.weapons` / the entity, and the cap comes
 * from the weapon definition's heatMax — `.heat`/`.heatMax` test mounts are honored too.
 * 0 when nothing is hot or nothing is armed.
 */
export function maxPlayerWeaponHeatRatio(state) {
  if (!state) return 0;
  const entity = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const candidates = [];
  const collect = (list) => {
    if (!Array.isArray(list)) return;
    for (const w of list) {
      if (!w || typeof w !== 'object') continue;
      const heat = Number.isFinite(Number(w._heat)) ? Number(w._heat) : Number(w.heat);
      if (!Number.isFinite(heat)) continue;
      const max = Number(w.heatMax) || Number(w.maxHeat) || defHeatMax(w.defId) || 100;
      if (max > 0) candidates.push(heat / max);
    }
  };
  if (entity) {
    collect(entity.weapons);
    collect(entity.mounts);
    if (entity.data) collect(entity.data.weapons);
  }
  if (state.player) {
    collect(state.player.weapons);
    if (state.player.data) collect(state.player.data.weapons);
  }
  if (!candidates.length) return 0;
  return Math.max(...candidates);
}

/**
 * Approaching-overheat warning edge. Hysteresis: arms only once the ratio drops below 0.72,
 * fires once per arming when the ratio crosses 0.80 on the way up. `tracker` is a mutable
 * `{}` the caller owns; `nowS` is seconds (wall or audio clock — caller picks one clock).
 * Returns true only on the frame the cue should play. `cooldownS` caps re-fire rate.
 */
export function stepWeaponHeatWarnCue(tracker, ratio, nowS, cooldownS = 1.2) {
  if (!tracker || typeof tracker !== 'object') return false;
  if (!Number.isFinite(ratio) || !Number.isFinite(nowS)) return false;
  if (tracker.heatWarnArmed == null) tracker.heatWarnArmed = true;
  if (ratio < 0.72) tracker.heatWarnArmed = true;
  if (ratio >= 0.80 && tracker.heatWarnArmed) {
    const last = Number(tracker.heatWarnLastS);
    if (!Number.isFinite(last) || nowS - last >= cooldownS) {
      tracker.heatWarnArmed = false;
      tracker.heatWarnLastS = nowS;
      return true;
    }
  }
  return false;
}

/**
 * Genuine cooling -> ready transitions on power slots. `prevStates`/`nextStates` are plain
 * `{ slotKey: stateName }` maps. Returns the keys that JUST became ready — never initial mount
 * (no prior state), never slots that were empty/locked/unaffordable, never slots still cooling.
 */
export function detectPowerSlotReadyTransitions(prevStates, nextStates) {
  const out = [];
  if (!nextStates || typeof nextStates !== 'object') return Object.freeze(out);
  const prev = prevStates && typeof prevStates === 'object' ? prevStates : {};
  for (const key of Object.keys(nextStates)) {
    if (nextStates[key] !== 'ready') continue;
    if (prev[key] === 'cooling') out.push(key);
  }
  return Object.freeze(out);
}

/**
 * Live power-slot state map derived from the canonical cooldown writers — the same reads the
 * power rail documents: fields cooldowns (well/repulsor), the mass seed, and the bomb bay.
 * A slot is 'cooling' while its cooldown deadline is in the future, else 'ready'; slots the
 * player does not have are simply absent (never false-fire as ready).
 */
export function powerSlotCueStates(state) {
  const out = {};
  if (!state) return out;
  const now = Number(state.simTime) || 0;
  const cds = state.fields && state.fields.cooldowns;
  if (cds && typeof cds === 'object') {
    for (const key of Object.keys(cds)) {
      const until = Number(cds[key]);
      if (Number.isFinite(until) && until > 0) out['fields.' + key] = until > now ? 'cooling' : 'ready';
    }
  }
  const seed = state.player && state.player.massSeed;
  if (seed && Number.isFinite(Number(seed.cooldownUntil)) && Number(seed.cooldownUntil) > 0) {
    out.massSeed = Number(seed.cooldownUntil) > now ? 'cooling' : 'ready';
  }
  // The bomb bay cools through its own writer — same shape as the fields cooldowns.
  const bombCds = state.bombs && state.bombs.cooldowns;
  if (bombCds && typeof bombCds === 'object') {
    for (const key of Object.keys(bombCds)) {
      const until = Number(bombCds[key]);
      if (Number.isFinite(until) && until > 0) out['bombs.' + key] = until > now ? 'cooling' : 'ready';
    }
  }
  return out;
}

/**
 * Shield-recharge-start cue state machine. Arms ONLY once shields are fully broken in flight
 * with a shielded ship; fires once when shield climbs back above zero while armed; disarms
 * immediately. Death, leaving flight, losing the shield system, or a respawn clear the arm so
 * dock/launch never false-fires. `tracker` is a mutable `{}` the caller owns.
 */
export function stepShieldRegenCueState(tracker, sample) {
  if (!tracker || typeof tracker !== 'object') return false;
  const s = sample || {};
  const inFlight = s.mode === 'flight';
  const alive = s.alive !== false;
  const shieldMax = Number(s.shieldMax) || 0;
  const shield = Number(s.shield) || 0;
  if (!inFlight || !alive || !(shieldMax > 0)) {
    tracker.shieldRegenArmed = false;
    return false;
  }
  if (!tracker.shieldRegenArmed) {
    if (shield <= 0) tracker.shieldRegenArmed = true;
    return false;
  }
  if (shield > 0) {
    tracker.shieldRegenArmed = false;
    return true;
  }
  return false;
}

const ENVIRONMENTAL_KILL_CAUSES = Object.freeze([
  'terrain', 'collision', 'thrown', 'field', 'hazard',
  'furnace', 'crusher', 'sinkhole', 'corona', 'reentry',
]);

/**
 * True when a kill payload is the room answering — a thrown rock, a wall, a hazard — AND the
 * player caused it (directly killer-attributed or player-caused). Plain bullet/beam kills and
 * other pilots' environmental kills never match.
 */
export function isEnvironmentalKillPayload(payload, playerId) {
  if (!payload || typeof payload !== 'object') return false;
  const cause = typeof payload.cause === 'string' ? payload.cause
    : (typeof payload.killCause === 'string' ? payload.killCause : '');
  if (!ENVIRONMENTAL_KILL_CAUSES.includes(cause)) return false;
  if (playerId == null) return false;
  if (payload.killerId === playerId) return true;
  if (payload.causedByPlayerId === playerId) return true;
  if (payload.playerCaused === true && payload.killerId == null) return true;
  return false;
}
