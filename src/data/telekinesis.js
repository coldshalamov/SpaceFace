// Telekinesis on the right mouse button: the one rulebook.
//
// The player presses RMB and the world eases into slow time. RMB drags lay up to four lit boxes
// in the world; LMB drags a direction; releasing LMB throws everything inside the boxes along it.
// One fixed budget per cast is spread over the total box area: a tiny box hits like a bullet, a
// big box is a gentle shove. Heavier bodies move less, by the same mass law Pull and Shove use
// (fieldKernel.couplingScale), so rocks fly like ammunition and a capital ship barely shrugs.
//
// Pure data and pure functions only: no state writes, no Three.js, no DOM, no wall time. The sim
// (src/systems/telekinesis.js) applies these at fire time; the renderer and HUD call the SAME
// functions, so what lights up is exactly what gets thrown.

import { couplingScale } from '../core/fields/fieldKernel.js';
import { pilotHas } from './pilotTree.js';
import { SWARM_RULESET } from './swarmRuleset.js';

/** The Powers-branch pilot node that grants telekinesis in Adventure (Swarm owns it from round 1). */
export const TELEKINESIS_NODE_ID = 'conjurer_telekinesis';

/**
 * Slow time reuses bullet time's source on core/timeEffects, so the audio low-pass, pitch and
 * camera push already hooked to `bulletTime:start` / `bulletTime:end` come for free.
 */
export const TELEKINESIS_TIME_SOURCE = 'player:bullet-time';
/**
 * Owner 12-07: telekinesis is almost a freeze — a moment to look at the fight and plan. The world
 * eases down fast (not a snap) to nearly stopped, and snaps back quickly when the cast fires or ends.
 */
export const TELEKINESIS_SCALE = 0.03;
/** Wall-clock milliseconds; the clock host eases pacing (ease-out curve), the sim never reads wall time. */
export const TELEKINESIS_EASE_IN_MS = 250;
export const TELEKINESIS_EASE_OUT_MS = 90;

/** Sim seconds the aim may stay open (0.24 s at 0.03x is about 8 wall seconds), then it cancels. */
export const TELEKINESIS_AIM_WINDOW_S = 0.24;
/** Sim seconds to recharge the one cast charge, by level (Swarm cards and Adventure nodes raise level). */
export const TELEKINESIS_RECHARGE_S = Object.freeze([8, 7, 6, 5, 4]);

/** Boxes in one cast with no node, and the most any pilot can hold (Wide Mind adds two). */
export const TELEKINESIS_BASE_BOXES = 4;
export const TELEKINESIS_MAX_BOXES = 6;
export const STRONG_MIND_NODE_ID = 'conjurer_strong_mind';
export const WIDE_MIND_NODE_ID = 'conjurer_wide_mind';
export const COLD_GRIP_NODE_ID = 'conjurer_cold_grip';
/** Cold Grip: seconds a boxed body is held (stopped, no control) before the throw. */
export const TELEKINESIS_COLD_GRIP_S = 2;
export const GRAVITY_STORM_NODE_ID = 'conjurer_gravity_storm';
/** A drag shorter than this on either axis is a tap, not a box. */
export const TELEKINESIS_MIN_EDGE_WU = 12;
/** The budget never concentrates below this total area: the bullet ceiling. */
export const TELEKINESIS_MIN_AREA_WU2 = 48 * 48;
/** The box size at which a cast delivers exactly the level's base speed. */
export const TELEKINESIS_REFERENCE_AREA_WU2 = 160 * 160;
/** 1 = the owner's literal rule (budget / area). Lower only after a played tuning call. */
export const TELEKINESIS_DENSITY_EXPONENT = 1;

/**
 * Per level: `deltaV` is the launch speed (wu/s) of a fully coupled body in the reference box;
 * `cap` is the bullet speed a tiny box saturates at. Both are before mass coupling.
 * Level 1 endpoints (coupling from fieldKernel): tiny box flings a 16-mass drone at 390 wu/s and
 * a 12 wu rock at 650; the reference box gives 195 and 325; a 600 x 400 box shoves the drone at
 * about 21 (over the 18 wu/s tumble line) and the rock at 35; a 420-mass heavy gets 26 at best.
 */
export const TELEKINESIS_LEVELS = Object.freeze([
  Object.freeze({ level: 1, deltaV: 260, cap: 520 }),
  Object.freeze({ level: 2, deltaV: 340, cap: 620 }),
  Object.freeze({ level: 3, deltaV: 430, cap: 720 }),
  Object.freeze({ level: 4, deltaV: 540, cap: 820 }),
  Object.freeze({ level: 5, deltaV: 680, cap: 920 }),
]);

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function telekinesisLevelRow(level) {
  const index = Math.max(1, Math.min(TELEKINESIS_LEVELS.length, Math.trunc(finite(level, 1)))) - 1;
  return TELEKINESIS_LEVELS[index];
}

export function telekinesisRechargeS(level) {
  const index = Math.max(1, Math.min(TELEKINESIS_RECHARGE_S.length, Math.trunc(finite(level, 1)))) - 1;
  return TELEKINESIS_RECHARGE_S[index];
}

/** Telekinesis level: 1, +1 Strong Mind, +2 Gravity Storm, never past the table. */
export function telekinesisLevelFor(state) {
  let level = 1;
  if (pilotHas(state, STRONG_MIND_NODE_ID)) level += 1;
  if (pilotHas(state, GRAVITY_STORM_NODE_ID)) level += 2;
  return Math.min(TELEKINESIS_LEVELS.length, level);
}

/** Does this pilot hold boxed bodies still (Cold Grip)? */
export function telekinesisHasColdGrip(state) {
  return pilotHas(state, COLD_GRIP_NODE_ID);
}

/** Boxes this pilot may draw in one cast. */
export function telekinesisMaxBoxes(state) {
  return pilotHas(state, WIDE_MIND_NODE_ID) ? TELEKINESIS_MAX_BOXES : TELEKINESIS_BASE_BOXES;
}

/** Recharge seconds for this pilot: the level's row, halved by Gravity Storm. */
export function telekinesisRechargeFor(state, level) {
  const base = telekinesisRechargeS(level);
  return pilotHas(state, GRAVITY_STORM_NODE_ID) ? base * 0.5 : base;
}

/** Does this pilot have telekinesis? Swarm: always. Adventure: once the Powers node is taken. */
export function telekinesisOwned(state) {
  if (!state) return false;
  if (state.run && state.run.ruleset === SWARM_RULESET) return true;
  return pilotHas(state, TELEKINESIS_NODE_ID);
}

/**
 * Two world corners (any order) to a box `{ x0, z0, x1, z1 }` with x0 < x1 and z0 < z1, or null
 * when either edge is shorter than TELEKINESIS_MIN_EDGE_WU (that gesture was a tap).
 */
export function telekinesisBox(a, b) {
  if (!a || !b) return null;
  const ax = finite(a.x, NaN); const az = finite(a.z, NaN);
  const bx = finite(b.x, NaN); const bz = finite(b.z, NaN);
  if (![ax, az, bx, bz].every(Number.isFinite)) return null;
  const x0 = Math.min(ax, bx); const x1 = Math.max(ax, bx);
  const z0 = Math.min(az, bz); const z1 = Math.max(az, bz);
  if (x1 - x0 < TELEKINESIS_MIN_EDGE_WU || z1 - z0 < TELEKINESIS_MIN_EDGE_WU) return null;
  return { x0, z0, x1, z1 };
}

export function telekinesisBoxArea(box) {
  return box ? Math.max(0, box.x1 - box.x0) * Math.max(0, box.z1 - box.z0) : 0;
}

export function telekinesisTotalArea(boxes) {
  let total = 0;
  for (const box of boxes || []) total += telekinesisBoxArea(box);
  return total;
}

/** Centre and half-diagonal, for physicalEffects.queryPhysicalBodies (it queries by radius). */
export function telekinesisBoxQuery(box, out = { center: { x: 0, z: 0 }, radius: 0 }) {
  out.center.x = (box.x0 + box.x1) / 2;
  out.center.z = (box.z0 + box.z1) / 2;
  out.radius = Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2;
  return out;
}

/** The one contains-test: a body is caught when its collision circle overlaps the box. */
export function telekinesisBoxCatches(box, body) {
  if (!box || !body || !body.pos) return false;
  const x = finite(body.pos.x, NaN); const z = finite(body.pos.z, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const r = Math.max(0, finite(body.radius, 0));
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dz = Math.max(box.z0 - z, 0, z - box.z1);
  return dx * dx + dz * dz <= r * r;
}

export function telekinesisCatches(boxes, body) {
  for (const box of boxes || []) if (telekinesisBoxCatches(box, body)) return true;
  return false;
}

/**
 * Which bodies a cast may move. Never the player, never anchored or immovable things (stations,
 * gates, planets, landmarks), never fx. The sim and the highlight both call this.
 */
export function telekinesisEligible(body, playerId) {
  if (!body || body.id === playerId || body.dead === true || body.removed === true) return false;
  if (body.type === 'planet' || body.type === 'station' || body.type === 'gate' || body.type === 'fx'
    || body.type === 'structure' || body.physicsBody === false) return false;
  const data = body.data || {};
  if (data.isGate || data.isLandmark || data.isLandmarkRock || data.landmark || data.archetype === 'landmark') return false;
  return Number(body.mass) > 0;
}

/** Budget concentration: 1 at the reference box, up to the bullet ceiling for a tiny one. */
export function telekinesisDensity(boxes) {
  const area = Math.max(telekinesisTotalArea(boxes), TELEKINESIS_MIN_AREA_WU2);
  return (TELEKINESIS_REFERENCE_AREA_WU2 / area) ** TELEKINESIS_DENSITY_EXPONENT;
}

/** Launch speed (wu/s) this cast gives this body: level speed x density, capped, x mass coupling. */
export function telekinesisDeltaV(level, boxes, body) {
  const row = telekinesisLevelRow(level);
  const speed = Math.min(row.cap, row.deltaV * telekinesisDensity(boxes));
  return speed * couplingScale(body);
}

/**
 * Unit throw direction from an LMB drag (world points). A drag shorter than the tap edge falls
 * back to `fallback` (the sim passes ship-to-cursor), or null when nothing usable is given.
 */
export function telekinesisDirection(from, to, fallback = null) {
  const dx = finite(to?.x) - finite(from?.x);
  const dz = finite(to?.z) - finite(from?.z);
  const len = Math.hypot(dx, dz);
  if (len >= TELEKINESIS_MIN_EDGE_WU) return { x: dx / len, z: dz / len };
  if (!fallback) return null;
  const fl = Math.hypot(finite(fallback.x), finite(fallback.z));
  return fl > 0 ? { x: finite(fallback.x) / fl, z: finite(fallback.z) / fl } : null;
}

/** The impulse to hand physicalEffects.deliverPhysicalImpulse (deltaV x mass, along `direction`). */
export function telekinesisImpulse(level, boxes, body, direction, out = { x: 0, z: 0 }) {
  const dv = telekinesisDeltaV(level, boxes, body);
  const mass = Math.max(0, finite(body?.mass));
  out.x = finite(direction?.x) * dv * mass;
  out.z = finite(direction?.z) * dv * mass;
  return out;
}
