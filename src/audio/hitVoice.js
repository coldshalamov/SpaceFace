// One physical hit, one voice. Pure. Audio presentation only — no sim writes.

import { classifyWeaponFamily } from '../data/vfxProfiles.js';

export const LAYER_GAP_MS = 40;
export const REMOTE_ENGINE_CAP = 6;
export const REMOTE_ENGINE_THROTTLE_MIN = 0.05;

const LAYER_RECIPE = Object.freeze({
  shield: 'sfx.shieldHit',
  armor: 'sfx.armorHit',
  hull: 'sfx.hullHit',
});

/** Shield collapse is owned by shieldDown. A tick is not a break. */
export function damageLayer(payload) {
  if (!payload || payload.brokeShield || payload.shieldBroke) return null;
  // fh2-mix-self-hit-layer-read: the receipt's dominant layer is the truth — a small
  // shield scratch riding on a hull breach must not read as a shield tick.
  if (payload.dominantLayer === 'shield' || payload.dominantLayer === 'armor' || payload.dominantLayer === 'hull') {
    return payload.dominantLayer;
  }
  if (payload.shieldAbsorbed || Number(payload.shieldDamage) > 0) {
    return 'shield';
  }
  if (Number(payload.armorDamage) > 0 || payload.kind === 'armor') {
    return 'armor';
  }
  return 'hull';
}

export function layerRecipeId(layer) {
  return LAYER_RECIPE[layer] || null;
}

/**
 * Admit one layer voice per target. A second hit on the same pair inside the gap is dropped,
 * not pitched into a chord. `book` is a caller-owned map of key -> last time in ms.
 */
export function admitLayerVoice(book, targetId, layer, nowMs) {
  if (!book || targetId == null || !layer) return false;
  const key = String(targetId) + ':' + layer;
  const last = book[key];
  const now = Number(nowMs);
  if (!Number.isFinite(now)) return false;
  if (last != null && now - last < LAYER_GAP_MS) return false;
  book[key] = now;
  return true;
}

/**
 * Self-hit gate (fh2-mix-self-hit-layer-read): one voice per target per gap across ALL layers.
 * Unlike `admitLayerVoice` (per target+layer, for other ships), a hit on your own hull admits
 * only its dominant layer — a repeat in any layer inside the gap stays silent so no tick can
 * stack over (or mask) the voice that earned the slot.
 */
export function admitSelfHitVoice(book, targetId, nowMs) {
  return admitLayerVoice(book, targetId, 'self', nowMs);
}

/** Unconditional stamp: a shield collapse claims the self-hit slot so no tick rides over it. */
export function noteSelfHitVoice(book, targetId, nowMs) {
  if (!book || targetId == null) return false;
  const now = Number(nowMs);
  if (!Number.isFinite(now)) return false;
  book[String(targetId) + ':self'] = now;
  return true;
}

/**
 * Pitch ratio from closing speed. Positive closing (the source is approaching) raises pitch.
 * Missing velocities stay at 1. The band is narrow so a bad vector cannot chipmunk a sample.
 */
export function dopplerFactor(listenerPos, listenerVel, sourcePos, sourceVel) {
  if (!listenerPos || !sourcePos || !sourceVel) return 1;
  const lx = Number(listenerPos.x);
  const lz = Number(listenerPos.z);
  const sx = Number(sourcePos.x);
  const sz = Number(sourcePos.z);
  if (!Number.isFinite(lx) || !Number.isFinite(lz) || !Number.isFinite(sx) || !Number.isFinite(sz)) return 1;
  const dx = lx - sx;
  const dz = lz - sz;
  const dist = Math.hypot(dx, dz);
  if (!(dist >= 1)) return 1;
  const svx = Number(sourceVel.x);
  const svz = Number(sourceVel.z);
  if (!Number.isFinite(svx) || !Number.isFinite(svz)) return 1;
  const lvx = Number(listenerVel && listenerVel.x) || 0;
  const lvz = Number(listenerVel && listenerVel.z) || 0;
  const closing = ((svx - lvx) * dx + (svz - lvz) * dz) / dist;
  if (!Number.isFinite(closing)) return 1;
  const factor = 1 + closing / 900;
  if (factor < 0.88) return 0.88;
  if (factor > 1.12) return 1.12;
  return factor;
}

function idUnit(entityId) {
  if (typeof entityId === 'number' && Number.isFinite(entityId)) {
    const n = Math.abs(Math.trunc(entityId));
    return ((n * 17) % 100) / 100;
  }
  const text = String(entityId || '');
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash + text.charCodeAt(i) * (i + 1)) % 100;
  return hash / 100;
}

/** Mass class sets the center. The id hash spreads identical hulls by ±3% so they do not phase. */
export function remoteEnginePlaybackRate(entityId, mass) {
  const m = Number(mass);
  let rate = 1;
  if (Number.isFinite(m) && m >= 110) rate = 0.78;
  else if (Number.isFinite(m) && m <= 32) rate = 1.18;
  const detune = 1 + (idUnit(entityId) - 0.5) * 0.06;
  const out = rate * detune;
  if (out < 0.75) return 0.75;
  if (out > 1.25) return 1.25;
  return out;
}

/**
 * Nearest thrusting glass-tier ships, capped. `rows` are { id, dist, throttle, exact }.
 * Returns the chosen rows in near-to-far order. Does not allocate when `out` is supplied.
 */
export function pickRemoteEngines(rows, cap = REMOTE_ENGINE_CAP, out = null, pool = null) {
  const chosen = out || [];
  chosen.length = 0;
  if (!Array.isArray(rows) || rows.length === 0) return chosen;
  const limit = cap > 0 ? cap : 0;
  const scratch = pool || [];
  scratch.length = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.exact !== true) continue;
    if (!(Number(row.throttle) >= REMOTE_ENGINE_THROTTLE_MIN)) continue;
    if (!(Number(row.dist) >= 0)) continue;
    scratch.push(row);
  }
  scratch.sort((a, b) => a.dist - b.dist);
  const n = Math.min(limit, scratch.length);
  for (let i = 0; i < n; i++) chosen.push(scratch[i]);
  return chosen;
}

// HIT-FEEL-1 — the voice carries the weapon's mass as well as the surface's material. These
// multipliers mirror the render contact force: a pulse laser is a small bright tick, an
// autocannon sits at unity, and concussion/torpedo-class hits drop in pitch and gain weight.
const VARIANT_VOICE_FORCE = Object.freeze({
  'pulse-bolt': 0.48,
  'continuous-beam': 0.42,
  'incinerator-beam': 0.62,
  autocannon: 1.0,
  flak: 0.82,
  railgun: 1.12,
  'siege-lance': 1.48,
  'thermal-bolt': 0.92,
  missile: 1.32,
  torpedo: 1.55,
  'concussion-slug': 1.42,
  'vector-mine': 1.35,
  disruptor: 0.68,
  'ricochet-disc': 0.86,
  'return-glaive': 0.94,
  'singularity-mortar': 1.38,
  'debris-orbit': 1.08,
  'flame-fan': 0.56,
  'bank-stream': 0.62,
  'tumbler-bolt': 1.22,
});
const FAMILY_VOICE_FORCE = Object.freeze({
  beam: 0.48,
  kinetic: 1.0,
  rail: 1.12,
  plasma: 0.9,
  missile: 1.32,
  emp: 0.66,
  concussion: 1.42,
  mine: 1.28,
  disc: 0.86,
  glaive: 0.94,
  mortar: 1.38,
  orbit: 1.08,
  flame: 0.56,
  stream: 0.62,
  tumbler: 1.22,
});

function clampNumber(value, lo, hi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

/**
 * Fill `out` with the gain/rate multipliers for one accepted impact voice. Pure and
 * allocation-free when the caller reuses `out`. `impact` is the resolved material voice (its
 * severity is layer-relative); `payload` carries the weapon identity and absolute hit amount.
 */
export function impactVoicePerformance(payload, impact, out = {}) {
  const presentation = classifyWeaponFamily(payload && payload.weaponId, payload);
  const variantForce = VARIANT_VOICE_FORCE[presentation && presentation.variant];
  const familyForce = FAMILY_VOICE_FORCE[presentation && presentation.family];
  const weaponForce = variantForce != null ? variantForce : (familyForce != null ? familyForce : 1);
  const amount = Number.isFinite(payload && payload.amount)
    ? payload.amount
    : (Number.isFinite(payload && payload.damage) ? payload.damage : 18);
  const amount01 = clampNumber(amount / 80, 0, 1);
  const severity = clampNumber(impact && impact.severity, 0, 1);
  const force = clampNumber(weaponForce * (0.62 + amount01 * 0.76 + severity * 0.12), 0.24, 1.65);
  out.force = force;
  out.gainScale = clampNumber(0.68 + force * 0.34, 0.72, 1.28);
  out.rateScale = clampNumber(1.16 - force * 0.22, 0.78, 1.12);
  return out;
}
