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
import { pilotHas, activePilotRecord } from './pilotTree.js';
import { SWARM_RANK_MAX, SWARM_RANK_FLAME_ID, SWARM_RANK_WIDE_ID, SWARM_RANK_WIDE_MAX, pilotRankIn } from './swarmRanks.js';
import { SWARM_RULESET } from './swarmRuleset.js';
import { adventureFittedRank } from './pilotAdventure.js';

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
/** Strong Mind rank at which Cold Grip engages and thrown bodies leave frozen (fh2 tk-fire-freeze). */
export const TELEKINESIS_COLD_GRIP_STRONG_MIND_RANK = 3;
/** The burning status a Flame-held box lights: the same id a Flame gun hit schedules. */
export const TELEKINESIS_BURNING_STATUS_ID = 'status_burning';
/** Seconds a boxed body burns at Flame rank 1; each rank above adds two (3, 5, 7 s). */
export const TELEKINESIS_FLAME_BURN_BASE_S = 3;
export const TELEKINESIS_FLAME_BURN_PER_RANK_S = 2;
/** A drag shorter than this on either axis is a tap, not a box. */
export const TELEKINESIS_MIN_EDGE_WU = 12;
/** The budget never concentrates below this total area: the bullet ceiling. */
export const TELEKINESIS_MIN_AREA_WU2 = 48 * 48;
/** The box size at which a cast delivers exactly the level's base speed. */
export const TELEKINESIS_REFERENCE_AREA_WU2 = 160 * 160;
/** 1 = the owner's literal rule (budget / area). Lower only after a played tuning call. */
export const TELEKINESIS_DENSITY_EXPONENT = 1;

/**
 * Plate orbit (fh2-u-plate-orbit): kill plates boxed by a cast gather into a hold around the
 * ship instead of being thrown with that cast. Six at most, at one fixed radius, as real
 * bodies the hold spring (an impulse toward their slot velocity, every tick) keeps there.
 * Mass decides who moves: angular speed falls off with mass from the reference mass, the
 * same reference the impulse budgets use. Release throws every held plate with the ordinary
 * cast impulse (telekinesisImpulse below); a cast with no boxes of its own throws them at
 * the reference-box speed, so an orbit-only throw spends the same one budget a reference
 * box would.
 */
export const TELEKINESIS_ORBIT_MAX_PLATES = 6;
/** Fixed orbit radius in world units from the ship's centre (clears hull + plate radius). */
export const TELEKINESIS_ORBIT_RADIUS_WU = 64;
/**
 * Hull an orbiting seam plate carries while held (fh2-u-plate-orbit fix round, D2): a few
 * ordinary hits — not one (the loose seam's hull 1), not forever (the boss plate's 240).
 * Set at capture for any plate under it; boss plates keep their authored hull.
 */
export const TELEKINESIS_ORBIT_SEAM_PLATE_HULL = 40;
/**
 * Total held plate mass the orbit admits (D5): three times the heaviest plate the game
 * makes — the boss armor plate ceiling (110, bossArmorPlates spawn clamp). One boss plate
 * always fits; six of them never do. Capture past the cap refuses with a readable line.
 */
export const TELEKINESIS_ORBIT_MAX_MASS = 330;
/**
 * Deliberate orbit-throw hold (D4): an RMB release with no box throws the orbit only when
 * the button was held at least this many SIM seconds (the sim crawls at 0.03x while aiming,
 * so 0.06 sim s is roughly two wall seconds of deliberate hold — a peek tap never throws).
 * A left-drag throw gesture in a later cast always throws; a tap only peeks/leaves.
 */
export const TELEKINESIS_ORBIT_THROW_HOLD_S = 0.06;
/** Seconds a just-thrown plate ignores its own pilot's hull (D6 owner pass-through). */
export const TELEKINESIS_ORBIT_OWNER_PASS_S = 0.4;
/** Angular speed (rad/s) at or below the reference mass. */
export const TELEKINESIS_ORBIT_BASE_ANGULAR_SPEED = 1.15;
/** Reference mass the angular-speed falloff starts from (the physical-effects reference). */
export const TELEKINESIS_ORBIT_REFERENCE_MASS = 16;
/** The slowest an orbiting plate may crawl, as a fraction of the base angular speed. */
export const TELEKINESIS_ORBIT_MIN_ANGULAR_FRACTION = 0.18;
/** Slot correction gain (1/s): how fast a plate closes on its orbit slot. */
export const TELEKINESIS_ORBIT_RADIAL_GAIN_PER_S = 3;
/** Cap on the slot-correction speed (wu/s), so a gathered plate flies in, not teleports. */
export const TELEKINESIS_ORBIT_MAX_CORRECTION_WU_S = 140;
/** The reference box an orbit-only throw is charged at (one 160 x 160 box, the base speed). */
export const TELEKINESIS_ORBIT_THROW_BOXES = Object.freeze([
  Object.freeze({ x0: 0, z0: 0, x1: 160, z1: 160 }),
]);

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

/**
 * Telekinesis level: 1, plus one table row per Strong Mind rank (Swarm's hand deals it up to
 * rank 3, so level 4; Adventure takes it once), never past the table.
 */
export function telekinesisLevelFor(state) {
  return Math.min(TELEKINESIS_LEVELS.length, 1 + telekinesisStrongMindRank(state));
}

/** Strong Mind rank in the record in force now (Swarm run pilot, else the Adventure pilot), capped. */
export function telekinesisStrongMindRank(state) {
  return Math.min(SWARM_RANK_MAX, pilotRankIn(activePilotRecord(state), STRONG_MIND_NODE_ID));
}

/** Flame rank in the record in force now, capped: the same count the Flame gun spread reads. */
export function telekinesisFlameRank(state) {
  return Math.min(SWARM_RANK_MAX, pilotRankIn(activePilotRecord(state), SWARM_RANK_FLAME_ID));
}

/** Burn ticks a boxed body takes at one Flame rank: 3 s plus 2 s per rank above 1, 0 at rank 0. */
export function telekinesisFlameBurnTicksForRank(rank) {
  const r = Math.max(0, Math.min(SWARM_RANK_MAX, Math.trunc(finite(rank, 0))));
  return r >= 1 ? (TELEKINESIS_FLAME_BURN_BASE_S + TELEKINESIS_FLAME_BURN_PER_RANK_S * (r - 1)) * 60 : 0;
}

/** Burn ticks a Flame-held box lights on entry for this pilot (0 without Flame). */
export function telekinesisFlameBurnTicks(state) {
  return telekinesisFlameBurnTicksForRank(telekinesisFlameRank(state));
}

/**
 * Does this pilot hold boxed bodies still (Cold Grip)? The Adventure Cold Grip node, or Strong
 * Mind at rank 3 (telekinesis level 4): a maxed Mind build grabs cold without the node card.
 */
export function telekinesisHasColdGrip(state) {
  return pilotHas(state, COLD_GRIP_NODE_ID)
    || telekinesisStrongMindRank(state) >= TELEKINESIS_COLD_GRIP_STRONG_MIND_RANK;
}

/** Does this pilot leave thrown bodies frozen (cryo-locked through their flight)? Strong Mind 3. */
export function telekinesisReleasesFrozen(state) {
  return telekinesisStrongMindRank(state) >= TELEKINESIS_COLD_GRIP_STRONG_MIND_RANK;
}

/**
 * Boxes this pilot may draw in one cast. Swarm's ranked Wide Mind adds one box per rank from the
 * base, capped at the existing cast maximum (its card stops at rank 2, swarmRanks); Adventure's
 * fitted Wide Mind ranks count the same (curve-27 moved the node's +2 boxes onto fitted rank 2),
 * and a legacy conjurer_wide_mind node still draws six until the v30 migration lands it.
 */
export function telekinesisMaxBoxes(state) {
  const pilot = activePilotRecord(state);
  const ranked = Math.min(SWARM_RANK_WIDE_MAX,
    pilotRankIn(pilot, SWARM_RANK_WIDE_ID) + adventureFittedRank(pilot, SWARM_RANK_WIDE_ID));
  if (ranked > 0) return Math.min(TELEKINESIS_MAX_BOXES, TELEKINESIS_BASE_BOXES + ranked);
  return pilotHas(state, WIDE_MIND_NODE_ID) ? TELEKINESIS_MAX_BOXES : TELEKINESIS_BASE_BOXES;
}

/** Recharge seconds for this pilot: the level's row. */
export function telekinesisRechargeFor(state, level) {
  return telekinesisRechargeS(level);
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
  if (!body || body.id === playerId || body.alive === false || body.dead === true || body.removed === true) return false;
  if (body.type === 'planet' || body.type === 'station' || body.type === 'gate' || body.type === 'fx'
    || body.type === 'structure' || body.physicsBody === false) return false;
  const data = body.data || {};
  if (body.physicsBody?.dynamic === false) return false;
  if (body.type === 'mine' && (!data.armed || data.triggered || !(body.hull > 0))) return false;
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

// Project onto the same two axes for every box, even when the pilot drags
// across several overlapping catches in reverse order.
export function salvoMember(pilot, body, direction, orbit = false) {
  const x = body.pos.x - pilot.pos.x, z = body.pos.z - pilot.pos.z;
  return { body, generation: body.occupantGeneration, orbit,
    depth: x * direction.x + z * direction.z,
    lateral: z * direction.x - x * direction.z };
}

export function compareSalvoMembers(a, b) {
  if (a.depth !== b.depth) return b.depth - a.depth;
  const x = a.body.id, y = b.body.id;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
}

// Spend part of the ordinary impulse on cancelling drift across the lane.
// This keeps a moving ring in formation without granting it a second impulse.
export function salvoImpulse(level, boxes, body, direction, out) {
  const budget = telekinesisDeltaV(level, boxes, body);
  const cross = finite(body.vel?.z) * direction.x - finite(body.vel?.x) * direction.z;
  const correction = Math.max(-budget, Math.min(budget, cross));
  const forward = Math.sqrt(Math.max(0, budget * budget - correction * correction));
  out.x = (forward * direction.x + correction * direction.z) * body.mass;
  out.z = (forward * direction.z - correction * direction.x) * body.mass;
  return out;
}

/**
 * Is this body a kill plate the orbit can hold? Only plating that came off a hull: a torn
 * boss armor plate (detachedBossPlate), the seam offcut a ruptured hull splits along
 * (fracturePiece 'seam' — the remainder is the rest of the ship, not a plate), or plating a
 * hard contact tore off (collisionTearOff). Rocks, whole wrecks and shatter shards are not
 * plates. A plate must be a telekinesis-eligible, colliding body: it blocks shots only by
 * being exactly that, through the ordinary projectile-body collision path.
 */
export function telekinesisPlateBody(body, playerId) {
  if (!telekinesisEligible(body, playerId)) return false;
  if (body.collides === false) return false;
  if (body.type !== 'wreck' && body.type !== 'debris') return false;
  const data = body.data || {};
  return data.detachedBossPlate === true
    || data.fracturePiece === 'seam'
    || data.collisionTearOff === true;
}

/**
 * Orbit angular speed (rad/s) for this plate: the base speed at or below the reference
 * mass, falling off inversely with mass past it, floored so the heaviest plate still
 * circles. Heavier plates orbit slower — mass decides who moves, in the hold too.
 */
export function telekinesisOrbitAngularSpeed(body) {
  const mass = Math.max(finite(body?.mass), TELEKINESIS_ORBIT_REFERENCE_MASS);
  const fraction = Math.max(
    TELEKINESIS_ORBIT_MIN_ANGULAR_FRACTION,
    TELEKINESIS_ORBIT_REFERENCE_MASS / mass,
  );
  return TELEKINESIS_ORBIT_BASE_ANGULAR_SPEED * fraction;
}

/** Mean mass of a held set (0 for none): the ring shares ONE angular speed from it (D10). */
export function telekinesisOrbitMeanMass(bodies) {
  let total = 0; let n = 0;
  for (const body of bodies || []) {
    const m = finite(body?.mass);
    if (m > 0) { total += m; n++; }
  }
  return n > 0 ? total / n : 0;
}

/** The ring's one angular speed (rad/s), derived from the mean held mass (D10). */
export function telekinesisOrbitRingAngularSpeed(bodies) {
  return telekinesisOrbitAngularSpeed({ mass: telekinesisOrbitMeanMass(bodies) });
}

/**
 * This plate's orbit radius (D10): the base radius, stretched a little for heavier-than-mean
 * plates and pulled in a little for lighter ones, so mass still reads in the ring while all
 * plates share the one angular speed. A lone plate (mass == mean) sits on the base radius.
 */
export function telekinesisOrbitRadiusFor(body, meanMass) {
  const mean = Math.max(finite(meanMass), 0.001);
  const ratio = Math.max(-0.6, Math.min(1.2, finite(body?.mass) / mean - 1));
  return TELEKINESIS_ORBIT_RADIUS_WU * (1 + 0.12 * ratio);
}

/**
 * Is this body a plate HELD IN ORBIT right now (D1/D2)? The orbit system stamps
 * `data.orbitHeld` at capture and clears it on throw/release/death; only a stamped plate is
 * a projectile-blocking, damageable shield body. Loose plates stay ordinary wreckage.
 */
export function telekinesisOrbitHeldPlate(body) {
  if (!body || body.alive === false) return false;
  if (body.type !== 'wreck' && body.type !== 'debris') return false;
  return !!(body.data && body.data.orbitHeld === true);
}

/**
 * The velocity an orbiting plate should hold this tick: the ship's own velocity, the
 * tangential orbit speed at its slot angle, plus a capped correction closing on the slot
 * (ship centre + orbit radius at that angle). The sim turns the gap between this and the
 * plate's real velocity into an ordinary physical impulse — the hold spring.
 */
export function telekinesisOrbitDesiredVelocity({
  playerPos, playerVel, platePos, angle, omega,
  radius = TELEKINESIS_ORBIT_RADIUS_WU,
}, out = { x: 0, z: 0 }) {
  const a = finite(angle);
  const w = Math.max(0, finite(omega));
  const r = Math.max(0, finite(radius, TELEKINESIS_ORBIT_RADIUS_WU));
  const slotX = finite(playerPos?.x) + Math.cos(a) * r;
  const slotZ = finite(playerPos?.z) + Math.sin(a) * r;
  let cx = (slotX - finite(platePos?.x)) * TELEKINESIS_ORBIT_RADIAL_GAIN_PER_S;
  let cz = (slotZ - finite(platePos?.z)) * TELEKINESIS_ORBIT_RADIAL_GAIN_PER_S;
  const correction = Math.hypot(cx, cz);
  if (correction > TELEKINESIS_ORBIT_MAX_CORRECTION_WU_S && correction > 0) {
    const scale = TELEKINESIS_ORBIT_MAX_CORRECTION_WU_S / correction;
    cx *= scale; cz *= scale;
  }
  const tangential = w * r;
  out.x = finite(playerVel?.x) - Math.sin(a) * tangential + cx;
  out.z = finite(playerVel?.z) + Math.cos(a) * tangential + cz;
  return out;
}
