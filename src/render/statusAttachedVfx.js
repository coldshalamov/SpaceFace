// PQ-205.01 — victim-attached burn / goo residue.
// Presentation only. Duration and stacks come from the combat status bag; this module never
// guesses a particle lifetime past expiresTick and never writes sim state.

import { PINNED_STATUS_ID, UNMOORED_STATUS_ID } from '../data/combatDefs.js';

export const STATUS_ATTACHED_BURN_ID = 'status_burning';
export const STATUS_ATTACHED_GOO_ID = 'status_goo';
export const STATUS_ATTACHED_GRAVITY_ID = 'status_gravity_marked';
export const STATUS_ATTACHED_PINNED_ID = PINNED_STATUS_ID;
export const STATUS_ATTACHED_UNMOORED_ID = UNMOORED_STATUS_ID;
export const STATUS_ATTACHED_IONIZED_ID = 'status_ionized';
export const STATUS_ATTACHED_CRYO_ID = 'status_cryo_lock';
export const STATUS_ATTACHED_CAP = 8;
export const STATUS_ATTACHED_TICK_HZ = 60;

// The damage router owns the hull-vent latch. It joins the ranked status
// seats below the same band edge even when the hull has no status bag.
export const STATUS_ATTACHED_VENT_ID = 'status_hull_vent';
export const HULL_VENT_ENTRY_FRACTION = 0.55;
export const HULL_VENT_CADENCE_S = 0.14;

// PIC-31 — the one status-id → matter-kind map, shared with
// src/render/vfx/statusMatterVfx.js so the loop's touch gate and this
// collector can never disagree on what draws. Unknown ids draw nothing.
export function matterKindForStatusId(statusId) {
  if (statusId === STATUS_ATTACHED_BURN_ID) return STATUS_ATTACHED_KIND.BURN;
  if (statusId === STATUS_ATTACHED_GOO_ID) return STATUS_ATTACHED_KIND.GOO;
  if (statusId === STATUS_ATTACHED_GRAVITY_ID) return STATUS_ATTACHED_KIND.GRAVITY;
  if (statusId === STATUS_ATTACHED_PINNED_ID) return STATUS_ATTACHED_KIND.PINNED;
  if (statusId === STATUS_ATTACHED_UNMOORED_ID) return STATUS_ATTACHED_KIND.UNMOORED;
  if (statusId === STATUS_ATTACHED_IONIZED_ID) return STATUS_ATTACHED_KIND.IONIZED;
  if (statusId === STATUS_ATTACHED_CRYO_ID) return STATUS_ATTACHED_KIND.CRYO;
  if (statusId === STATUS_ATTACHED_VENT_ID) return 'vent';
  return null;
}

export const STATUS_ATTACHED_KIND = Object.freeze({
  BURN: 'burn',
  GOO: 'goo',
  GRAVITY: 'gravity',
  PINNED: 'pinned',
  UNMOORED: 'unmoored',
  IONIZED: 'ionized',
  CRYO: 'cryo',
});

const NO_EMIT_SPRITES = Object.freeze([]);
// The no-emit answer runs every presented frame for every victim: never allocate for it. An
// unusable victim gets one frozen shared result; a victim that is merely between cadence pulses
// gets the retained scratch below, valid only until the next plan call (the caller reads
// nextCadenceAgeS synchronously, exactly like collectStatusAttachedVictims' pooled records).
const NO_EMIT_INVALID = Object.freeze({ emit: false, nextCadenceAgeS: 0, sprites: NO_EMIT_SPRITES });
const _noEmitScratch = { emit: false, nextCadenceAgeS: 0, sprites: NO_EMIT_SPRITES };

function noEmitAt(age) {
  _noEmitScratch.nextCadenceAgeS = age;
  return _noEmitScratch;
}

function statusSeed(entityId, statusId, stacks) {
  let seed = typeof entityId === 'number' ? entityId | 0 : 2166136261;
  if (typeof entityId === 'string') {
    for (let i = 0; i < entityId.length; i++) seed = Math.imul(seed ^ entityId.charCodeAt(i), 16777619);
  }
  seed ^= statusId === STATUS_ATTACHED_BURN_ID ? 0x6d2b79f5 : 0x1b873593;
  seed = Math.imul(seed ^ (stacks | 0), 0x7feb352d);
  return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}

const STATUS_ROWS = Object.freeze({
  [STATUS_ATTACHED_BURN_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.BURN,
    cadenceS: 0.08,
    color: '#ff5a2a',
    altColor: '#ffb35c',
    authoredLife: 0.42,
  }),
  [STATUS_ATTACHED_GOO_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.GOO,
    cadenceS: 0.12,
    color: '#7ac043',
    altColor: '#6f8f3a',
    authoredLife: 0.7,
  }),
  [STATUS_ATTACHED_GRAVITY_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.GRAVITY,
    cadenceS: 0.12,
    color: '#7ee7ff',
    altColor: '#2450aa',
    authoredLife: 0.42,
  }),
  // A Well's clamp: heavy, compressed, slow, deep cool blue.
  [STATUS_ATTACHED_PINNED_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.PINNED,
    cadenceS: 0.16,
    color: '#3d63d6',
    altColor: '#17265e',
    authoredLife: 0.5,
  }),
  // A Repulsor's lift: light, loose, buoyant, warm pale.
  [STATUS_ATTACHED_UNMOORED_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.UNMOORED,
    cadenceS: 0.16,
    color: '#ffd9a0',
    altColor: '#fff3d6',
    authoredLife: 0.5,
  }),
  [STATUS_ATTACHED_IONIZED_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.IONIZED, cadenceS: 0.1,
    color: '#bfe6ff', altColor: '#bfe6ff', authoredLife: 0.1,
  }),
  [STATUS_ATTACHED_CRYO_ID]: Object.freeze({
    kind: STATUS_ATTACHED_KIND.CRYO, cadenceS: 0.1,
    color: '#d8f3ff', altColor: '#ffffff', authoredLife: 0.1,
  }),
});
// Tie order for multiple simultaneous effects on one body.
const STATUS_ROW_IDS = Object.freeze([
  STATUS_ATTACHED_BURN_ID, STATUS_ATTACHED_GOO_ID, STATUS_ATTACHED_GRAVITY_ID,
  STATUS_ATTACHED_PINNED_ID, STATUS_ATTACHED_UNMOORED_ID,
  STATUS_ATTACHED_IONIZED_ID, STATUS_ATTACHED_CRYO_ID,
]);

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

export function statusRemainingSeconds(active, tick, hz = STATUS_ATTACHED_TICK_HZ) {
  if (!active || !Number.isFinite(active.expiresTick)) return 0;
  const t = Number.isInteger(tick) ? tick : 0;
  return Math.max(0, (active.expiresTick - t) / hz);
}

// Retain just the eight nearest seats. Order ties by id, then keep the
// original status order with the vent last. Results live until the next pull.
const seats = Array.from({ length: STATUS_ATTACHED_CAP }, () => ({}));

function admitSeat(out, id, dist2, vent) {
  const numeric = typeof id === 'number' ? id : 0;
  let at = out.length;
  while (at) {
    const prior = out[at - 1];
    const order = dist2 - prior.dist2 || numeric - prior.entityNum
      || (id === prior.entityId ? 0 : String(id).localeCompare(String(prior.entityId)))
      || Number(vent) - Number(prior.statusId === STATUS_ATTACHED_VENT_ID);
    if (order >= 0) break;
    at--;
  }
  if (at === STATUS_ATTACHED_CAP) return null;
  const end = Math.min(out.length, STATUS_ATTACHED_CAP - 1);
  const seat = out.length === STATUS_ATTACHED_CAP ? out[end] : seats[end];
  for (let i = end; i > at; i--) out[i] = out[i - 1];
  out[at] = seat;
  seat.entityId = id;
  seat.entityNum = numeric;
  seat.dist2 = dist2;
  return seat;
}

function hullFraction(entity) {
  const max = Number(entity.hullMax) || 0;
  return max > 0 ? Math.max(0, Number(entity.hull) || 0) / max : 1;
}

// Per-victim cadence key for the caller's cooldown map: numeric when the id is numeric (the
// common case — no string alloc per frame), string-composite fallback for exotic ids.
function _victimKey(entityId, statusId) {
  if (typeof entityId === 'number') {
    return entityId * 8 + (statusId === STATUS_ATTACHED_GOO_ID ? 1 : statusId === STATUS_ATTACHED_GRAVITY_ID ? 2
      : statusId === STATUS_ATTACHED_PINNED_ID ? 3 : statusId === STATUS_ATTACHED_UNMOORED_ID ? 4
      : statusId === STATUS_ATTACHED_IONIZED_ID ? 5 : statusId === STATUS_ATTACHED_CRYO_ID ? 6
      : statusId === STATUS_ATTACHED_VENT_ID ? 7 : 0);
  }
  return String(entityId) + ':' + statusId;
}

export function collectStatusAttachedVictims(state, out = []) {
  out.length = 0;
  const table = state && state.combat && state.combat.entities;
  const entities = state && state.entities;
  if (!table || typeof table !== 'object' || !entities || typeof entities.get !== 'function') {
    return out;
  }
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const player = state.playerId != null ? entities.get(state.playerId) : null;
  const px = player && player.pos ? Number(player.pos.x) || 0 : 0;
  const pz = player && player.pos ? Number(player.pos.z) || 0 : 0;
  for (const key in table) {
    const runtime = table[key];
    const statuses = runtime?.statuses, vent = runtime?.hullVent;
    if (!statuses && !vent) continue;
    let entity, x, z, dist2;
    // A damaged hull can vent without having any status bag. Resolve its
    // body only when the first live effect is found and share its distance.
    for (let i = statuses ? 0 : STATUS_ROW_IDS.length; i <= STATUS_ROW_IDS.length; i++) {
      const isVent = i === STATUS_ROW_IDS.length;
      const statusId = isVent ? STATUS_ATTACHED_VENT_ID : STATUS_ROW_IDS[i];
      const active = isVent ? vent : statuses[statusId];
      if (!active || (isVent && typeof active !== 'object')) continue;
      const remaining = isVent ? Infinity : statusRemainingSeconds(active, tick);
      if (!(remaining > 0)) continue;
      if (!entity) {
        entity = entities.get(key) || entities.get(Number(key));
        if (!entity || entity.alive === false || !entity.pos) break;
        x = Number(entity.pos.x) || 0;
        z = Number(entity.pos.z) || 0;
        const dx = x - px, dz = z - pz;
        dist2 = dx * dx + dz * dz;
      }
      const fraction = isVent ? hullFraction(entity) : 0;
      if (isVent && !(fraction < HULL_VENT_ENTRY_FRACTION)) continue;
      const rec = admitSeat(out, entity.id, dist2, isVent);
      if (!rec) break;
      rec.statusId = statusId;
      rec.kind = isVent ? 'vent' : STATUS_ROWS[statusId].kind;
      rec.key = _victimKey(entity.id, statusId);
      rec.stacks = isVent ? 1 : Math.max(1, Math.min(3, Number(active.stacks) || 1));
      rec.remainingS = remaining;
      rec.expiresTick = isVent ? Infinity : active.expiresTick;
      rec.tick = tick;
      rec.radius = Math.max(2, Number(entity.radius) || 6);
      rec.x = x; rec.z = z;
      rec.vx = Number.isFinite(entity.vel?.x) ? entity.vel.x : 0;
      rec.vz = Number.isFinite(entity.vel?.z) ? entity.vel.z : 0;
      rec.side = isVent ? (vent.side === -1 ? -1 : 1) : 0;
      rec.dx = isVent ? (Number(vent.x) || 0) - x : 0;
      rec.dz = isVent ? (Number(vent.z) || 0) - z : 0;
      rec.hullFraction = fraction;
    }
  }
  return out;
}

// The live matter renderer needs only admission and a clock. Sprite plans
// share the clock but build their parcels solely for callers that use them.
const due = { emit: true, nextCadenceAgeS: 0 };
function pulse(period, cadenceAgeS, dt, eligible = true) {
  const age = Math.max(0, Number(cadenceAgeS) || 0) + Math.max(0, Number(dt) || 0);
  if (age < period) return noEmitAt(age);
  const remainder = age % period;
  if (!eligible) return noEmitAt(remainder);
  due.nextCadenceAgeS = remainder;
  return due;
}

export function statusAttachedCadence(victim, cadenceAgeS, dt = 0) {
  if (victim?.statusId === STATUS_ATTACHED_VENT_ID) return pulse(HULL_VENT_CADENCE_S, cadenceAgeS, dt);
  const row = victim && STATUS_ROWS[victim.statusId];
  if (!row || !(victim.remainingS > 0)) return NO_EMIT_INVALID;
  return pulse(row.cadenceS, cadenceAgeS, dt, Math.min(row.authoredLife, victim.remainingS) > 0.04);
}

/**
 * One cadence decision for a live victim. Sprite life is clipped to the status remaining time
 * so thermite from a bomb and thermite from another weapon share the same truthful duration.
 * Goo and burn residue scale with actual stacks. Reduced motion drops travelling accents; reduced
 * flash keeps the hull mark and dims it.
 */
export function planStatusAttachedEmit(victim, cadenceAgeS, accessibility = {}, dt = 0) {
  if (victim?.statusId === STATUS_ATTACHED_VENT_ID) {
    return planHullVentEmit(victim.kind === 'vent' ? victim : { ...victim, kind: 'vent' }, cadenceAgeS, accessibility, dt);
  }
  const decision = statusAttachedCadence(victim, cadenceAgeS, dt);
  if (!decision.emit) return decision;
  const row = STATUS_ROWS[victim.statusId];
  const age = decision.nextCadenceAgeS;
  const motionReduce = !!accessibility.motionReduce;
  const flashReduce = !!accessibility.flashReduce;
  const period = row.cadenceS;
  const stacks = clamp(victim.stacks, 1, 3);
  const life = Math.min(row.authoredLife, victim.remainingS);
  // Gravity, pinned and unmoored marks are retained hull-seated geometry, never an emitted cloud.
  // Preserve the same cadence admission while StatusMatterVfx owns their distinct moving forms.
  if (row.kind === STATUS_ATTACHED_KIND.GRAVITY || row.kind === STATUS_ATTACHED_KIND.PINNED
    || row.kind === STATUS_ATTACHED_KIND.UNMOORED || row.kind === STATUS_ATTACHED_KIND.IONIZED
    || row.kind === STATUS_ATTACHED_KIND.CRYO) {
    return { emit: true, nextCadenceAgeS: age, sprites: NO_EMIT_SPRITES, remainingS: victim.remainingS, stacks };
  }
  const flashScale = flashReduce ? 0.32 : 1;
  const sizeScale = flashReduce ? 0.72 : 1;
  const travelling = !motionReduce;
  // An emission is a parcel leaving a particular damaged hull, not an identical clip. Its
  // cadence changes the fold/peel direction, while inherited velocity keeps it with the ship.
  // Reduced motion holds a stable body mark; lifecycle time and stacks still belong to combat.
  const seed = statusSeed(victim.entityId, victim.statusId, stacks);
  const cadence = travelling ? Math.floor((Number(victim.tick) || 0) / (period * STATUS_ATTACHED_TICK_HZ)) : 0;
  const phase = seed * Math.PI * 2 + cadence * 2.399963229728653;
  const carryX = travelling ? (Number(victim.vx) || 0) * 0.72 : 0;
  const carryZ = travelling ? (Number(victim.vz) || 0) * 0.72 : 0;
  const radius = Math.max(2, Number(victim.radius) || 6);
  const sprites = [];
  if (row.kind === STATUS_ATTACHED_KIND.BURN) {
    // PB-ORD-A (SF-036): the burn reads as committed only when the picture carries the actual
    // stacks — the same law goo already follows. One stack stays a thin splash; sustained
    // contact (max 3) burns wider, brighter, with more fronts. Sprite life stays clipped to
    // the status's true remaining time above; the stacks never invent extra time.
    const burnStacks = stacks;
    const burnScale = 0.70 + 0.30 * (burnStacks / 3);
    const burnOpacity = 0.78 + 0.22 * (burnStacks / 3);
    const count = motionReduce ? 1 : (flashReduce ? 1 : Math.min(3, burnStacks));
    for (let i = 0; i < count; i++) {
      const angle = phase + i * 2.7;
      const fold = 0.9 + 0.1 * Math.sin(angle * 1.31);
      const jet = Math.min(8, radius * 0.65) * (0.8 + seed * 0.4);
      sprites.push({
        kind: 'combustion',
        life,
        size0: 0.7 * sizeScale * burnScale * radius * 0.12 * fold,
        size1: 1.8 * sizeScale * burnScale * radius * 0.18 * fold,
        opacity0: 0.62 * flashScale * burnOpacity,
        opacity1: 0,
        color: i % 2 ? row.altColor : row.color,
        vx: travelling ? carryX + Math.cos(angle) * jet : 0,
        vz: travelling ? carryZ + Math.sin(angle) * jet : 0,
        y: 0.16,
        offset: Math.cos(angle) * 0.32 * radius,
      });
    }
  } else {
    const count = motionReduce ? 1 : Math.min(3, stacks);
    const stackScale = 0.65 + 0.35 * (stacks / 3);
    for (let i = 0; i < count; i++) {
      const angle = phase + i * 2.0943951023931953;
      const lobe = 0.92 + 0.08 * Math.cos(angle * 1.43);
      const peel = Math.min(5, radius * 0.32);
      sprites.push({
        kind: 'puff',
        life: Math.min(row.authoredLife * stackScale, victim.remainingS),
        size0: 0.9 * sizeScale * stackScale * radius * 0.14 * lobe,
        size1: 2.4 * sizeScale * stackScale * radius * 0.22 * lobe,
        opacity0: 0.48 * flashScale * stackScale,
        opacity1: 0.08 * flashScale,
        color: i % 2 ? row.altColor : row.color,
        vx: travelling ? carryX + Math.cos(angle) * peel : 0,
        vz: travelling ? carryZ + Math.sin(angle) * peel : 0,
        y: 0.08,
        offset: Math.cos(angle) * 0.34 * radius,
      });
    }
  }
  return { emit: true, nextCadenceAgeS: age, sprites, remainingS: victim.remainingS, stacks };
}

// PIC-31 — damaged-hull vent records. Presentation only: the damage router owns the
// runtime.hullVent latch; this collector only admits it while the hull actually sits
// below the damaged-band entry edge and alive. Repair above the band and death stop
// here (death also clears the latch in damage.js), so a vent never outlives trouble.
// At most one record per hull: the latch is a single slot, overwritten on re-entry.
export function collectHullVentRecords(state, out = []) {
  out.length = 0;
  const table = state && state.combat && state.combat.entities;
  const entities = state && state.entities;
  if (!table || typeof table !== 'object' || !entities || typeof entities.get !== 'function') {
    return out;
  }
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  for (const key in table) {
    const runtime = table[key];
    const vent = runtime && runtime.hullVent;
    if (!vent || typeof vent !== 'object') continue;
    const entity = entities.get(key) || entities.get(Number(key));
    if (!entity || entity.alive === false || !entity.pos) continue;
    const fraction = hullFraction(entity);
    if (!(fraction < HULL_VENT_ENTRY_FRACTION)) continue;
    if (out.length >= STATUS_ATTACHED_CAP) break;
    out.push({
      entityId: entity.id,
      statusId: STATUS_ATTACHED_VENT_ID,
      kind: 'vent',
      side: vent.side === -1 ? -1 : 1,
      x: Number(entity.pos.x) || 0,
      z: Number(entity.pos.z) || 0,
      dx: (Number(vent.x) || 0) - (Number(entity.pos.x) || 0),
      dz: (Number(vent.z) || 0) - (Number(entity.pos.z) || 0),
      radius: Math.max(2, Number(entity.radius) || 6),
      hullFraction: fraction,
      startedTick: Number.isInteger(vent.startedTick) ? vent.startedTick : 0,
      tick,
      vx: Number.isFinite(entity.vel?.x) ? entity.vel.x : 0,
      vz: Number.isFinite(entity.vel?.z) ? entity.vel.z : 0,
    });
  }
  return out;
}

/**
 * PIC-31 — one cadence decision for a venting hull. Gas parcels peel off the recorded
 * hit point and drift outward along it, with inherited velocity keeping them with the
 * ship. Reduced motion holds a stable body mark; reduced flash keeps it dimmer.
 * Deterministic: the parcel variation hashes from (entityId, side), never Math.random.
 */
export function planHullVentEmit(vent, cadenceAgeS, accessibility = {}, dt = 0) {
  if (!vent || vent.kind !== 'vent') {
    return NO_EMIT_INVALID;
  }
  const motionReduce = !!accessibility.motionReduce;
  const flashReduce = !!accessibility.flashReduce;
  const decision = pulse(HULL_VENT_CADENCE_S, cadenceAgeS, dt);
  if (!decision.emit) return decision;
  const age = decision.nextCadenceAgeS;
  const radius = Math.max(2, Number(vent.radius) || 6);
  const side = vent.side === -1 ? -1 : 1;
  const travelling = !motionReduce;
  const seed = statusSeed(vent.entityId, STATUS_ATTACHED_VENT_ID, side < 0 ? 1 : 2);
  const hx = Number(vent.dx) || 0;
  const hz = Number(vent.dz) || 0;
  const hLen = Math.hypot(hx, hz) || 1;
  const carryX = travelling ? (Number(vent.vx) || 0) * 0.72 : 0;
  const carryZ = travelling ? (Number(vent.vz) || 0) * 0.72 : 0;
  const flashScale = flashReduce ? 0.32 : 1;
  const sizeScale = flashReduce ? 0.72 : 1;
  const peel = Math.min(5, radius * 0.32);
  const count = motionReduce ? 1 : (flashReduce ? 1 : 2);
  const sprites = [];
  for (let i = 0; i < count; i++) {
    const push = travelling ? peel * (0.6 + 0.4 * seed + i * 0.35) : 0;
    sprites.push({
      kind: 'puff',
      life: 0.7,
      size0: 0.9 * sizeScale * radius * 0.14,
      size1: 2.4 * sizeScale * radius * 0.22,
      opacity0: 0.48 * flashScale,
      opacity1: 0.08 * flashScale,
      color: i % 2 ? '#e8f1f8' : '#9fb3c8',
      vx: travelling ? carryX + (hx / hLen) * push : 0,
      vz: travelling ? carryZ + (hz / hLen) * push : 0,
      y: 0.08,
      offset: side * 0.5 * radius,
    });
  }
  return { emit: true, nextCadenceAgeS: age, sprites, hullFraction: vent.hullFraction, side };
}

const _ACC_NONE = Object.freeze({ motionReduce: false, flashReduce: false });
const _ACC_MOTION = Object.freeze({ motionReduce: true, flashReduce: false });
const _ACC_FLASH = Object.freeze({ motionReduce: false, flashReduce: true });
const _ACC_BOTH = Object.freeze({ motionReduce: true, flashReduce: true });

export function statusAttachedAccessibility(settings) {
  const video = (settings && settings.video) || {};
  const accessibility = (settings && settings.accessibility) || {};
  const motionReduce = !!video.motionReduce;
  const flashReduce = !!(video.flashReduce || accessibility.flashReduce || accessibility.reducedFlash);
  return motionReduce ? (flashReduce ? _ACC_BOTH : _ACC_MOTION) : (flashReduce ? _ACC_FLASH : _ACC_NONE);
}
