// Select combat receipts from committed damage, weapon and sensor events.
import { resolveAudioCueRecipeId } from './recipeIndex.js';
import { clamp } from '../core/math.js';
import { weaponIdentity } from '../data/vfxProfiles.js';
import { classifyImpactAudioEvent, impactMaterialForTarget, resolveImpactAudioCue } from '../presentation/causalVfxGrammar.js';
import { DOCTRINE_AUDIO_SIGNATURES } from '../data/doctrineAudioSignatures.js';
import { resolveCollisionCue as resolveCollisionCueVoice } from './collisionCueAudio.js';
import { damageLayer, layerRecipeId } from './hitVoice.js';

export const SUSTAINED_BEAM_RECIPE_IDS = Object.freeze(new Set([
  'sfx_wpn_beam_laser',
  'sfx_wpn_heavy_beam',
  'sfx_wpn_saucer_ray',
]));

function doctrineIdForOwner(state, payload) {
  if (payload && DOCTRINE_AUDIO_SIGNATURES[payload.doctrineId]) return payload.doctrineId;
  const owner = state && state.entities && payload && payload.ownerId != null
    ? state.entities.get(payload.ownerId)
    : null;
  const ai = owner && owner.data && owner.data.ai;
  return ai && DOCTRINE_AUDIO_SIGNATURES[ai.combatDoctrineId] ? ai.combatDoctrineId : null;
}

export function resolveWeaponAudioSignature(payload, state) {
  const recipeId = recipeForWeapon(payload && payload.weaponId);
  const doctrineId = doctrineIdForOwner(state, payload);
  const doctrine = doctrineId && DOCTRINE_AUDIO_SIGNATURES[doctrineId];
  return {
    recipeId,
    doctrineId,
    rate: doctrine ? doctrine.fireRate : 1,
    gain: 0.85 * (doctrine ? doctrine.fireGain : 1),
    detune: doctrine ? doctrine.fireDetune : 0,
  };
}

/**
 * Resolve a player-hit receipt in ship-local coordinates. World-X panning made direction change as
 * the ship turned; this keeps left/right stable relative to the player's nose. Front/rear also get
 * a restrained pitch distinction, while urgency scales only the one-shot receipt (never an alarm).
 */
export function resolvePlayerDamageAudioSignature(payload, state) {
  const player = state && state.entities && state.entities.get(state.playerId);
  const attacker = state && state.entities && payload && payload.attackerId != null
    ? state.entities.get(payload.attackerId)
    : null;
  const origin = (attacker && attacker.pos) || (payload && (payload.hitPoint || payload.pos)) || null;
  let pan = 0, forward = 0;
  if (player && player.pos) {
    let dx = origin ? origin.x - player.pos.x : 0;
    let dz = origin ? origin.z - player.pos.z : 0;
    if (Math.hypot(dx, dz) < 1e-6 && payload) {
      if (payload.normal && Number.isFinite(payload.normal.x) && Number.isFinite(payload.normal.z)
        && Math.hypot(payload.normal.x, payload.normal.z) > 1e-6) {
        dx = payload.normal.x;
        dz = payload.normal.z;
      } else if (payload.approach && Number.isFinite(payload.approach.x) && Number.isFinite(payload.approach.z)
        && Math.hypot(payload.approach.x, payload.approach.z) > 1e-6) {
        dx = -payload.approach.x;
        dz = -payload.approach.z;
      }
    }
    const len = Math.hypot(dx, dz);
    if (len > 1e-6) {
      const rot = Number(player.rot) || 0;
      forward = (dx * Math.cos(rot) + dz * Math.sin(rot)) / len;
      pan = clamp((dx * -Math.sin(rot) + dz * Math.cos(rot)) / len, -0.85, 0.85);
    }
  }
  const after = payload && payload.after || {};
  const hullMax = Math.max(1, Number(player && player.hullMax) || Number(after.hullMax) || 1);
  const hullPct = clamp(Number(after.hull != null ? after.hull : player && player.hull) / hullMax, 0, 1);
  const layer = (payload && payload.dominantLayer)
    || (Number(payload && payload.shieldDamage) > 0 ? 'shield'
      : Number(payload && payload.armorDamage) > 0 ? 'armor' : 'hull');
  const urgency = hullPct < 0.2 ? 1 : hullPct < 0.45 ? 0.62 : 0.3;
  return {
    layer,
    pan,
    bearing: forward < -0.45 ? 'rear' : forward > 0.45 ? 'front' : pan < -0.2 ? 'left' : pan > 0.2 ? 'right' : 'center',
    rate: forward < -0.45 ? 0.88 : forward > 0.45 ? 1.08 : 0.98,
    detune: Math.round(pan * 9),
    gain: 0.56 + urgency * 0.24,
    position: player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)
      ? { x: player.pos.x, z: player.pos.z }
      : null,
    urgency,
  };
}

export const KILL_ADMIT_MS = 40;

// The projectile chip (`_onHit`, inline) and the material layer voice (`_onDamage`, presentation-
// deferred) can be separated by a catch-up frame or two. Keep the cross-owner claim long enough to
// cover that drain, and let position disambiguate a recycled target id.
export const IMPACT_VOICE_WINDOW_MS = 150;

/** FB-078 — mass picks the kill body. Capital hushes; a light hull does not. */
export function resolveKillMassVoice(input = {}) {
  const victimClass = input.victimClass;
  const type = input.type;
  const capital = victimClass === 'capital' || victimClass === 'large' || type === 'station';
  const killedByPlayer = input.killedByPlayer === true;
  if (capital) {
    return Object.freeze({
      play: true,
      hush: 'capital',
      recipeId: 'sfx.killCapital',
      confirmRecipeId: killedByPlayer ? 'sfx_kill_confirm' : null,
      rate: 1,
      gain: 1,
      band: 'capital',
      admitMs: KILL_ADMIT_MS,
    });
  }
  const mass = Number.isFinite(input.mass) ? input.mass : 48;
  const collision = resolveCollisionCue({
    massA: mass, typeA: 'ship', massB: 16, typeB: 'ship', dp: 800,
  });
  let recipeId = 'sfx.killMedium';
  let band = 'medium';
  if (mass <= 24) { recipeId = 'sfx.killLight'; band = 'light'; }
  else if (mass >= 160) { recipeId = 'sfx.killHeavy'; band = 'heavy'; }
  return Object.freeze({
    play: true,
    hush: null,
    recipeId,
    confirmRecipeId: killedByPlayer ? 'sfx_kill_confirm' : null,
    rate: collision.rate,
    gain: killedByPlayer ? 0.9 : 0.72,
    band,
    admitMs: KILL_ADMIT_MS,
  });
}

export function killVoiceAdmitted(book, targetId, nowMs, generation = null) {
  if (!book || targetId == null) return true;
  const key = String(targetId);
  const now = Number(nowMs) || 0;
  // Two occupants can die in one slot within a single fireball handoff.
  // Retain only the last 40 ms of voices, even across a long run of unique ids.
  const recent = book.recent ||= [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const entry = recent[i];
    if (now < entry.at || now - entry.at >= KILL_ADMIT_MS) {
      recent[i] = recent[recent.length - 1];
      recent.pop();
    } else if (entry.key === key && (generation == null || entry.generation == null || entry.generation === generation)) {
      return false;
    }
  }
  recent.push({ key, at: now, generation });
  return true;
}

export const DEATH_CAPTION = 'Ship lost.';

export const RESPAWN_CAPTION = 'Back in the fight.';

export function anchorSnareCaption(payload) {
  return payload && payload.kind === 'anchorSnare' ? 'Anchor snare.' : null;
}

// Stunt chain ladder (CV-EAR) — each player trick in the active combo plucks one step higher.
// The step reads stuntCombo's own acts.length (the real link count, already bumped before the
// event lands), so a combo reset drops the pitch back to the bottom for free.

export function resolveCollisionCue(input) {
  return resolveCollisionCueVoice(input);
}

/**
 * The one voice an accepted damage receipt speaks. The damage layer stays the admission key
 * (shield / armor / hull, 40 ms per target in `admitLayerVoice`); the struck body's material
 * picks WHICH authored impact id answers, and a decisive event class outranks the material.
 * Pure. A missing entity and an unknown surface both fall back through `impactMaterialForTarget`
 * and `resolveImpactAudioCue`, so the caller always gets a resolvable recipe.
 */
export function resolveImpactDamageVoice(payload, target) {
  const layer = damageLayer(payload);
  if (!layer) return null;
  const materialId = impactMaterialForTarget(target, layer);
  // Severity is the damage that actually reached THIS layer, not the packet total: a shot that
  // strips armor and then dents hull must not read as a heavier hull contact than it was.
  const layerDamage = layer === 'shield'
    ? payload && payload.shieldDamage
    : layer === 'armor'
      ? payload && payload.armorDamage
      : payload && payload.hullDamage;
  const amount = Number.isFinite(layerDamage)
    ? layerDamage
    : (Number.isFinite(payload && payload.amount)
      ? payload.amount
      : (Number.isFinite(payload && payload.applied) ? payload.applied : 0));
  const maxLayer = layer === 'shield'
    ? (Number(target && target.shieldMax) || Number(target && target.shield))
    : layer === 'armor'
      ? (Number(target && target.armorMax) || Number(target && target.armorHp))
      : (Number(target && target.hullMax) || Number(target && target.hull));
  const severity = clamp(amount / Math.max(1, maxLayer || 100), 0, 1);
  const eventClass = classifyImpactAudioEvent({
    eventClass: payload && (payload.eventClass || payload.impactClass || payload.impactEventClass),
    materialId,
    severity,
    axisSigned: !(payload && payload.axisSigned === false),
  });
  const cue = resolveImpactAudioCue({ eventClass, materialId });
  const recipeId = resolveAudioCueRecipeId(cue.cueId) || layerRecipeId(layer);
  return Object.freeze({ ...cue, layer, recipeId, severity });
}

// =========================================================================
// Psychoacoustic drama layer — pure resolvers (no nodes, no sim writes)
// =========================================================================

/** Near-miss whip-crack shaping. `distance` is the projectile's closest approach to the player. */
export const NEAR_MISS_CRACK = Object.freeze({
  // Physics emits the receipt inside hitRadius + ~22 wu; treat ~36 wu as the far edge of "inches".
  maxDistanceWu: 36,
  // Receipts already emit once per projectile; this gap only collapses back-to-back events
  // (a crossing volley) so two frames of fire read as two cracks, not a machine-gun rattle.
  minGapMs: 110,
  minGain: 0.4,
  maxGain: 0.95,
  minRate: 0.9,
  maxRate: 1.35,
  // Relative-speed reference: a heavy slug at ~220 WU/s. Pace only bends the proximity read —
  // a slow lob at the same distance thumps, a railgun cracks — and unknown speed is exactly
  // neutral so legacy receipts keep their authored levels.
  refSpeedWu: 220,
});

export function resolveNearMissCrack(input = {}) {
  const distance = Number(input.distance);
  const closeness = Number.isFinite(distance)
    ? clamp(1 - distance / NEAR_MISS_CRACK.maxDistanceWu, 0, 1)
    : 1;
  const speed = Number(input.speed);
  const pace = Number.isFinite(speed) ? clamp(speed / NEAR_MISS_CRACK.refSpeedWu, 0, 1) : 0.5;
  return {
    closeness,
    pace,
    gain: Math.min(
      NEAR_MISS_CRACK.maxGain,
      (NEAR_MISS_CRACK.minGain + (NEAR_MISS_CRACK.maxGain - NEAR_MISS_CRACK.minGain) * closeness)
        * (0.9 + 0.2 * pace),
    ),
    rate: Math.min(
      NEAR_MISS_CRACK.maxRate,
      (NEAR_MISS_CRACK.minRate + (NEAR_MISS_CRACK.maxRate - NEAR_MISS_CRACK.minRate) * closeness)
        * (0.95 + 0.1 * pace),
    ),
  };
}

/**
 * Capacitor anticipation for heavy mounts. combat:fire is a post-shot receipt, so the whine is
 * scheduled to crest as the mount's capacitor finishes recharging — the spool is heard BEFORE the
 * trigger can go live again, then a tiny "topped off" tick marks ready. Same anticipation the
 * player would get from a pre-fire charge event the sim does not emit.
 */
export const CHARGE_WHINE = Object.freeze({
  minCooldownS: 0.55,   // mounts cycling faster never whine — pulse/autocannon stay snappy
  maxCooldownS: 3.0,    // a 4 s torpedo tube is not a capacitor
  whineDurS: 0.62,
  whineLeadS: 0.54,     // whine starts this far before ready so its crest lands on-ready
  whineGain: 0.32,
  readyGain: 0.2,
});

/** Heavy-mount check: a spinal mount class, or an explicit rail/lance/siege defId. */
export function isChargeWeapon(weaponId, mountClass) {
  if (mountClass === 'spinal') return true;
  const id = String(weaponId || '').toLowerCase();
  return id.includes('rail') || id.includes('siege') || id.includes('lance');
}

/**
 * @returns {null|{whineAtS:number, readyAtS:number, cooldownS:number}} ctx.currentTime-domain times.
 */
export function resolveChargeWhine(input = {}) {
  if (!isChargeWeapon(input.weaponId, input.mountClass)) return null;
  const cooldownS = Number(input.cooldownS);
  if (!Number.isFinite(cooldownS) || cooldownS < CHARGE_WHINE.minCooldownS || cooldownS > CHARGE_WHINE.maxCooldownS) return null;
  const nowS = Number.isFinite(input.nowS) ? input.nowS : 0;
  const readyAtS = nowS + cooldownS;
  return Object.freeze({
    whineAtS: Math.max(nowS + 0.03, readyAtS - CHARGE_WHINE.whineLeadS),
    readyAtS,
    cooldownS,
  });
}

/** One bowling throw, one room boom: qualifying room-kill fireballs inside this window
 *  collapse to a single `sfx_room_kill_punch` instead of stacking per victim. */
export const ROOM_KILL_PUNCH_COLLAPSE_MS = 350;

export function recipeForWeapon(weaponId) {
  const identity = weaponIdentity(weaponId);
  if (identity) return identity.voice;
  const id = (weaponId || '').toLowerCase();
  // Unknown id — substring families, then the authored generic combat discharge.
  // INST-33/34: flak and the capital heavy beam keep their own substrings, so an uncatalogued
  // mount named for what it is still lands on its family voice instead of a near neighbour.
  if (id.includes('flak') || id.includes('pointdefen') || id.includes('point_defen')) return 'sfx_wpn_flak';
  if (id.includes('beam')) {
    if (id.includes('heavy')) return 'sfx_wpn_heavy_beam';
    return 'sfx_wpn_beam_laser';
  }
  if (id.includes('disc')) return 'sfx_wpn_disc';
  if (id.includes('glaive')) return 'sfx_wpn_glaive';
  if (id.includes('mortar')) return 'sfx_wpn_mortar';
  if (id.includes('debris_orbit')) return 'sfx_wpn_debris_orbit';
  if (id.includes('flamethrower')) return 'sfx_wpn_flamethrower';
  if (id.includes('bank_stream')) return 'sfx_wpn_bank_stream';
  if (id.includes('tumbler')) return 'sfx_wpn_tumbler';
  if (id.includes('rail') || id.includes('lance') || id.includes('driver')) return 'sfx_wpn_railgun';
  if (id.includes('concussion') || id.includes('seismic')) return 'sfx_wpn_concussion';
  if (id.includes('plasma')) return 'sfx_wpn_plasma';
  if (id.includes('gravity') || id.includes('grav') || id.includes('inertial')
    || id.includes('momentum') || id.includes('polarity') || id.includes('viscosity')
    || id.includes('quantum') || id.includes('anchor')) return 'sfx_wpn_gravitic';
  if (id.includes('disruptor') || id.includes('emp') || id.includes('hijack')
    || id.includes('primer') || id.includes('snarl')) return 'sfx_wpn_disruptor';
  if (id.includes('mine') || id.includes('detonator') || id.includes('sticky')
    || id.includes('charge')) return 'sfx_wpn_charge';
  if (id.includes('missile') || id.includes('rocket') || id.includes('torp')) return 'sfx_wpn_missile';
  if (id.includes('cannon') || id.includes('gatling') || id.includes('auto') || id.includes('stream')) return 'sfx_wpn_autocannon';
  if (id.includes('pulse') || id.includes('laser') || id.includes('blaster')) return 'sfx_wpn_pulse_laser';
  // No recognized family — a named generic combat voice, never the starter pulse.
  return 'sfx_wpn_unclassified';
}

export function fieldDeployRecipe(kind) {
  return resolveAudioCueRecipeId(`fields:deployed:${kind}`) || resolveAudioCueRecipeId(kind);
}
