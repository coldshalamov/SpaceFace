// Surface scars never infer a failed port. The read-only vfx.js centre fallback
// still runs on bodyDamageTier > 0 even when there are no supported wounds.
import { sleepingHull } from './bodyHitRead.js';
import { projectDamagePoint, woundSeat } from './damagedPortVfx.js';

const hosts = new WeakMap();
function hostFor(slot) {
  const host = hosts.get(slot);
  return host && host.serial === slot.serial ? host : null;
}

export const WOUND_VENT_S = 1.4;

// Only the port planner sustains leaks after the surface metal cools.
export const WOUND_AGE_HALF_S = 9;

// Wounds planned per hull per query — the emitter walks them round-robin.
export const WOUND_SMOKE_MAX = 3;

function num(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Smoke gain of one wound: severity weighted by youth, 0..1. No allocation. */
export function woundHeat(slot, now) {
  if (!slot) return 0;
  const host = hostFor(slot);
  // Surface metal can stay hot at full hull. Only woundSeat can authorize a vent.
  if (host && (sleepingHull(host.hull, true) || host.life !== host.hull.occupantGeneration)) return 0;
  const age = Math.max(0, num(now) - num(slot.born));
  if (age >= WOUND_METAL_HEAT_S) return 0;
  const youth = 1 / (1 + age / WOUND_AGE_HALF_S);
  return clamp01(num(slot.severity)) * (0.45 + 0.55 * youth);
}

/**
 * The hottest wounds for one hull, hottest first, capped at WOUND_SMOKE_MAX.
 * Fills and returns `out` (a plain array is fine). Returns the shared empty array shape
 * for absent books or hulls with no recorded wounds, so the caller's fallback stays branch-free.
 */
export function collectHullWounds(book, hullId, now, out = []) {
  out.length = 0;
  if (!book || !Array.isArray(book.slots) || hullId == null) return out;
  const slots = book.slots;
  // Small n (scar book is capped at its own capacity), so a direct top-k insert is cheapest
  // and allocation-free beyond the caller's array.
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot || slot.hullId !== hullId) continue;
    const heat = woundHeat(slot, now);
    if (heat <= 0.02) continue;
    if (out.length < WOUND_SMOKE_MAX) {
      out.push({ slot, heat });
      if (out.length === WOUND_SMOKE_MAX) out.sort(byHeatDesc);
      continue;
    }
    if (heat <= out[out.length - 1].heat) continue;
    out[out.length - 1] = { slot, heat };
    out.sort(byHeatDesc);
  }
  return out;
}

function byHeatDesc(a, b) {
  return b.heat - a.heat;
}

export function woundWorldPoint(slot, hull, out, runtime = null, row = null) {
  if (!slot || sleepingHull(hull, true) || !hull.pos || (slot.hullId != null && slot.hullId !== hull.id)
    || (slot.hullGeneration ?? null) !== (hull.occupantGeneration ?? null)
    || !Number.isFinite(hull.pos.x) || !Number.isFinite(hull.pos.z)) {
    if (slot && !hull) hosts.delete(slot);
    return null;
  }
  let host = hostFor(slot);
  if (!host || host.hull !== hull || host.life !== hull.occupantGeneration) {
    host = { serial: slot.serial, hull, life: hull.occupantGeneration };
    hosts.set(slot, host);
  }
  host.runtime = runtime;
  out.subsystemId = woundSeat(slot, hull, runtime);
  return projectDamagePoint(out, hull, num(slot.lx), num(slot.lz), row);
}

export function resolveWoundBeat(slot, now, out = {}) {
  const heat = woundHeat(slot, now);
  out.heat = heat;
  out.vent01 = 0;
  out.subsystemId = null;
  out.r = 0.24;
  out.g = 0.24;
  out.b = 0.26;
  if (!slot || heat <= 0) return out;
  const age = Math.max(0, num(now) - num(slot.born));
  const host = hostFor(slot);
  if (!host) return out;
  out.subsystemId = woundSeat(slot, host.hull, host.runtime);
  if (!out.subsystemId || slot.wr == null || age < 0.1 || age >= WOUND_VENT_S) return out;
  out.vent01 = clamp01(1 - age / WOUND_VENT_S);
  // Vapor luminance band: bright enough to carry a hue at the chase camera, well under the
  // particle pool's spark band so tinted smoke never reads as a spark.
  const VAPOR_FLOOR = 0.30;
  const VAPOR_SPAN = 0.34;
  out.r = VAPOR_FLOOR + VAPOR_SPAN * clamp01(num(slot.wr));
  out.g = VAPOR_FLOOR + VAPOR_SPAN * clamp01(num(slot.wg));
  out.b = VAPOR_FLOOR + VAPOR_SPAN * clamp01(num(slot.wb));
  return out;
}

// Metal torn from a fresh named wound starts at the wound's own heat and cools on the authored
// dark track. Past this window the tear is burnt metal — the debris forgets again, exactly like
// the scar's own glow cools into shared burn amber.
export const WOUND_METAL_HEAT_S = 4.0;

/**
 * The breach-heat plan for solids torn out of one wound. Fields (all written):
 *   gain01    0..1 — how much of the wound's heat the torn edge still carries (0 when the wound
 *             is unnamed, burnt out, or the caller should keep the authored cold grey)
 *   colorHex  the heated-metal start color: incandescent steel carrying the striking weapon's
 *             tint, as 0xRRGGBB the burst writer can hand straight to the pool's color track
 *
 * Pure, allocation-free beyond `out`. No sim reads.
 */
export function resolveWoundMetalHeat(slot, now, out = {}) {
  out.gain01 = 0;
  out.colorHex = 0x94897b;
  if (!slot || slot.wr == null || (hostFor(slot) && !woundHeat(slot, now))) return out;
  const age = Math.max(0, num(now) - num(slot.born));
  if (age >= WOUND_METAL_HEAT_S) return out;
  out.gain01 = clamp01(1 - age / WOUND_METAL_HEAT_S);
  // Incandescent base mixed toward the striking weapon's own color — the fragment is metal at
  // the breach's temperature, not painted glass, so the tint never owns more than half the mix.
  const r = 1.0 + (clamp01(num(slot.wr)) - 1.0) * 0.45;
  const g = 0.84 + (clamp01(num(slot.wg)) - 0.84) * 0.45;
  const b = 0.58 + (clamp01(num(slot.wb)) - 0.58) * 0.45;
  const ri = Math.round(Math.min(1, Math.max(0, r)) * 255);
  const gi = Math.round(Math.min(1, Math.max(0, g)) * 255);
  const bi = Math.round(Math.min(1, Math.max(0, b)) * 255);
  out.colorHex = (ri << 16) | (gi << 8) | bi;
  return out;
}
