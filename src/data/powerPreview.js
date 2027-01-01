// The held-key preview. While an aimed power's key is held, every body that
// letting go will move is outlined in the power's colour, with its predicted path; the shapes the
// power makes (a well ring, a blast ring, a throw line) are drawn with it. This module resolves
// that truth; src/render/powerPreview.js draws it.
//
// Faithful by construction (05_ASSET_ROSTER §7.2): every placement comes from the owner's own
// exported rule (the press and this preview call the same function), every force from the owner's
// own law — the field kernel's sampler behind production's velocity gate and wind-up, the charge's
// linear blast falloff, the bomb's surface falloff and drift integrator. Only what the release
// itself moves is outlined: Pin and the sticky charge set something up and get shapes, not outlines.
//
// Read-only: nothing here writes state. Body queries run with promote:false, the fields it moves
// are private copies, and the held power is read through powerVerbs.heldPower (a WeakMap, never
// state), so holding a key cannot change the simulation.
import { FIELD_DEFS, FIELD_COUPLING } from './fields.js';
import { entityIndexLane, entityIndexMarked } from '../core/entityIndexRead.js';
import { BOMB_DRIFT, bombDef, resolvedBombDef } from './bombs.js';
import { faunaSpeciesById } from './alienFauna.js';
import { faunaSelfTravelBound } from './faunaMotionRead.js';
import { IMPULSE_CHARGES } from './impulseCharges.js';
import { GRAVITY_MARK_FIELD_COUPLING } from './combatDefs.js';
import {
  couplingScale, fieldAffectsBody, fieldContainsBody, fieldContainsPoint, normalizeField, sampleFieldAcceleration,
} from '../core/fields/fieldKernel.js';
import { lockedBody } from '../combat/aimPoint.js';
import { hasBlockingPanels, interceptSegment, PYLON_CONTACT } from '../combat/pylonShieldQuery.js';
import { plowBodyFree, plowPlan, plowLaunchVelocity } from '../systems/plowPlan.js';
import { queryPhysicalBodies, resolvePhysicalImpulse } from '../combat/physicalEffects.js';
import { grabbableRowsNear } from '../core/battle/lightGrab.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { bombRadialDirection, bombSurfaceFalloff, integrateBombDrift } from '../combat/bombDynamics.js';
import { oneFeelPhaseTable, oneFeelPhaseAt } from './swarmFeelProfile.js';
import {
  activeFieldSnapshot, collectorFitted, fieldBodyProfile, fieldEntityIsPrimed, fieldLifecyclePhase, fieldVelocityTermApplies,
  isForceableFieldBody, pilotFieldDurationMult, playerFieldSpec, pullMarkTargetEligible,
} from '../core/fields/fieldReadModel.js';
import { massSeedLaunchPlan, massSeedPick } from '../systems/massSeed.js';
import { swarmFieldRadiusScale } from '../systems/runModifierReads.js';
import { chargeTargetHeight, chargeThrowPlan } from './impulseChargeReadModel.js';
import { blastShoveEligible, bombDropPlan, ordnanceClassVerdict, proximityTriggerEligible } from '../systems/bombRules.js';
import { FURNACE_MITE_KEYS, localFurnaceWorksite } from '../missions/furnaceWorksite.js';
import {
  chargeCombo, chargeLoad, chargeHostEligible, chargeHostGap, pilotPowerReachScale, previewPowerDepthScale, visiblePowerTargets,
  POWER_ABILITIES, POWER_VERBS, POWER_TINTS, bombUsesCharge, heldPower,
  powerUsesReleasePreview, resolveRigTarget,
} from '../systems/powerVerbs.js';
import { MASS_SEED_DEF } from './massSeed.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { readRailModel } from '../ui/powerRail.js';
import { resolveEntitySelection } from '../ui/sim/stableSelection.js';
import { forecastThrow, planGyreThrow, planCollectorRelease } from './throwForecast.js';
import { primitiveEntry } from '../core/collisionProxySweep.js';
import { fixedSlabInto } from './foundryPlate.js';
import { proxyWorldPrimitives, resolveCollisionProxyManifest } from './collisionProxyManifests.js';
import { steerToward } from '../combat/hullTricks.js';
import { launchShare, lineLaunchDv } from '../combat/masslineReleaseGeometry.js';
import { swingOf } from '../core/flight/swingCommand.js';
import { floorBodyHalfExtents } from '../core/physics/bodyShape.js';
import { FLOOR_LAW_LOOSE_TYPES, arenaFloorLawFor } from './arenaFloorLaw.js';
import { TRAJECTORY_BUDGET } from '../matter/aggregateTrajectory.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { HAUL, haulBreaks, haulLeavesGlass } from './haul.js';
import { LAGRANGE_ARENA_ID, LAGRANGE_RIDE_SPEED } from '../systems/lagrangeCrucible.js';
import { hasRelic } from './relics.js';
import {
  TELEKINESIS_MIN_EDGE_WU, salvoImpulse, telekinesisBoxCatches, telekinesisBoxQuery,
  telekinesisEligible, telekinesisImpulse, telekinesisBoxBudget,
} from './telekinesis.js';
import { numberOr } from '../core/math.js';

/** Per-power preview tint (05 §7.2 — the same colour the rail and Cluster use). */
export const POWER_PREVIEW_TINT = Object.freeze({ ...POWER_TINTS, gyre: 'white' });

/**
 * How far from the ship each power's shape can reach, from the owners' own definitions. Kept for
 * readers that want a scale; the plan itself never uses a range — it asks each shape.
 */
export const POWER_PREVIEW_RANGE = Object.freeze({
  pull: FIELD_DEFS.well.deployRange + FIELD_DEFS.well.radius,
  shove: FIELD_DEFS.repulsor.radius,
  pin: MASS_SEED_DEF.travelSpeed * MASS_SEED_DEF.travelTimeS + FIELD_DEFS.seed.radius,
  bomb: IMPULSE_CHARGES.charge_standard.throwSpeed * 3 + IMPULSE_CHARGES.charge_standard.radius,
  rig: FIELD_DEFS.cone.originGap + FIELD_DEFS.cone.radius,
});

const STEP_S = 1 / 60;            // the sim's fixed step: a path is the sim's own semi-implicit Euler
const FIELD_HORIZON_S = 1.5;      // a field path shows where each body is 1.5 s after the release
const PATH_EVERY = 6;             // one path point per 0.1 s
const KICK_ARROW_S = 0.6;         // a blast arrow carries the kick's change of speed for 0.6 s
const KICK_ARROW_MAX_WU = 240;
const THROW_HORIZON_S = 3;        // a sticky charge still flying after 3 s draws its line to there
const BLAST_LOOKAHEAD_WU = 160;   // bodies this far outside a later blast may drift into it
const CHARGE_RADIUS = 1.2;

const simNow = (state) => (Number.isFinite(state && state.simTime) ? state.simTime : ((state && state.tick) || 0) / 60);
/**
 * The aimed power being previewed right now, or null. input.js publishes the newest live grip through
 * powerVerbs.heldPower; a merged `state.input.actions[p].held` flag is read when no grip is
 * published (an input or presentation layer that supplies one). The private grip is available
 * only in the realm that owns input. The shared interaction policy excludes immediate
 * pulses/toggles and the use-on-press setting: a held Rig key must never draw a pending cone.
 */
export function powerHeld(state) {
  const grip = heldPower(state);
  if (grip && powerUsesReleasePreview(state, grip)) return grip;
  const acts = state && state.input && state.input.actions;
  if (!acts) return null;
  for (const ability of POWER_ABILITIES) {
    if (!powerUsesReleasePreview(state, ability.id)) continue;
    const a = acts[ability.id];
    if (a && (a.held === true || a === true)) return ability.id;
  }
  // Gyre Snare's armed release (packet 05): the lash is holding a clump and the key is down, so the
  // throw it would make is drawn. Not one of the five powers; it shares the preview presenter.
  const lash = state && state.gyreSnare;
  if (lash && lash.phase === 'holding' && acts.gyreSnare === true) return 'gyre';
  return null;
}

function massOf(e) {
  const m = Number(e && e.physicsBody && e.physicsBody.mass != null ? e.physicsBody.mass : e && e.mass);
  return Number.isFinite(m) && m > 0 ? m : 1;
}

// The mass the solver will move this body at (bombs.js effectiveMass: Pinned/Unmoored scale it).
function solverMass(state, e) {
  const scale = Number(state.combat && state.combat.entities && state.combat.entities[String(e.id)]
    && state.combat.entities[String(e.id)].physicsResponse
    && state.combat.entities[String(e.id)].physicsResponse.massScale) || 1;
  return massOf(e) * Math.max(0.25, Math.min(8, scale));
}

// A blast impulse as the change of speed it gives this body (environment/anchor scaling included).
function kickOf(state, e, jx, jz, referenceImpulse) {
  const j = resolvePhysicalImpulse(e, { x: jx, z: jz }, { referenceImpulse });
  const m = solverMass(state, e);
  return { dvx: j.x / m, dvz: j.z / m };
}

// Bodies the owners' own query finds, as read-only views. Resolving a body spec fills in
// `physicsBody` on the object it reads, so every predicate below reads a shallow copy — never the
// live body, never a dormant field rock (queryPhysicalBodies' readOnly mode does the same inside).
// A dormant rock is placed where it has drifted since its last exact catch-up (asteroidField's
// masslineObstacleXZ rule). ORIGINAL maps a view back for identity-keyed reads (primed lights).
const ORIGINAL = new WeakMap();
const _query = [];
function bodiesNear(state, center, radius, contains = null) {
  queryPhysicalBodies(state, center, radius, null, _query, contains ? { readOnly: true, contains } : { readOnly: true });
  const now = simNow(state);
  const out = new Array(_query.length);
  for (let i = 0; i < _query.length; i++) {
    const e = _query[i];
    const view = { ...e, occupantGeneration: e.occupantGeneration };
    const dormant = !(state.entities && typeof state.entities.get === 'function' && state.entities.get(e.id) === e);
    if (dormant && e.fieldResident === true && Number.isFinite(e.lastExactT) && now > e.lastExactT) {
      const dt = now - e.lastExactT;
      view.pos = { x: e.pos.x + numberOr(e.vel && e.vel.x) * dt, z: e.pos.z + numberOr(e.vel && e.vel.z) * dt };
    }
    ORIGINAL.set(view, e);
    out[i] = view;
  }
  _query.length = 0;
  return out;
}

function liveFields(state) {
  const snap = activeFieldSnapshot(state);
  const out = [];
  for (let i = 0; i < snap.length; i++) if (snap[i] && !snap[i].thermal) out.push(snap[i]);
  return out;
}

const _profile = {};
function profileFor(state, view, registry) {
  const p = fieldBodyProfile(view, state, _profile);
  p.primed = fieldEntityIsPrimed(registry, state, ORIGINAL.get(view) || view);
  return p;
}

const _P = { x: 0, z: 0 };
const _V = { x: 0, z: 0 };
const _A = { ax: 0, az: 0 };
const _inside = [];

/**
 * One body under the release's new field plus every live field, from its current velocity, with
 * production's velocity gate (fieldVelocityTermApplies) and the new field's wind-up. `own` is a
 * private normalized copy this module may ramp and move; `drift` carries a ship-attached rig's
 * centre with the ship.
 */
function fieldPath(e, profile, own, live, { now, baseStrength, expireS, drift = null, phases = null }) {
  const gated = fieldVelocityTermApplies(e, profile);
  let px = e.pos.x, pz = e.pos.z;
  let vx = numberOr(e.vel && e.vel.x), vz = numberOr(e.vel && e.vel.z);
  const cx0 = own.center.x, cz0 = own.center.z;
  const path = [px, pz];
  const steps = Math.round(FIELD_HORIZON_S / STEP_S);
  const baseDamping = numberOr(own.damping);
  const baseFalloff = numberOr(own.falloff, 1.5);
  const couple = couplingScale(profile);
  let frontLanded = false;
  for (let i = 0; i < steps; i++) {
    const t = i * STEP_S;
    let at = null;
    if (phases) {
      // EC-G18 one feel: the deployed receipt's phase table owns strength and damping (fields.js
      // _applySwarmDeployedPhases), so the preview runs the same yank/punch law the press will.
      // POWERS-PHYSICS-1: the same row also owns the yank's falloff and the punch's pressure.
      at = t < expireS ? oneFeelPhaseAt(phases, t) : null;
      own.strength = at ? baseStrength * at.strengthMult : 0;
      own.damping = at ? baseDamping * at.dampingMult : baseDamping;
      own.falloff = at && Number.isFinite(at.falloff) ? at.falloff : baseFalloff;
    } else {
      own.strength = baseStrength * fieldLifecyclePhase(0, expireS, t).mult;
      own.falloff = baseFalloff;
    }
    if (drift) { own.center.x = cx0 + drift.x * t; own.center.z = cz0 + drift.z * t; }
    _inside.length = 0;
    if (fieldContainsPoint(own, px, pz)) _inside.push(own);
    for (let j = 0; j < live.length; j++) if (fieldContainsPoint(live[j], px, pz)) _inside.push(live[j]);
    _P.x = px; _P.z = pz; _V.x = vx; _V.z = vz;
    sampleFieldAcceleration(_P, gated ? _V : null, _inside, now + t, profile, _A);
    vx += _A.ax * STEP_S; vz += _A.az * STEP_S;
    // POWERS-PHYSICS-1 — a v2 shove punch's pressure front lands once, when it reaches the body.
    if (at && at.pressure > 0 && !frontLanded) {
      const rx = px - own.center.x, rz = pz - own.center.z;
      const rr = Math.hypot(rx, rz);
      if (rr > 1e-4 && rr < own.radius) {
        const arriveS = (rr / own.radius) * phases.punchS;
        if (t + STEP_S >= arriveS) {
          const gate = Math.pow(Math.min(1, rr / own.radius), phases.pressurePower || 1);
          const dv = at.pressure * phases.punchS * gate * couple;
          vx += (rx / rr) * dv; vz += (rz / rr) * dv;
          frontLanded = true;
        }
      }
    }
    px += vx * STEP_S; pz += vz * STEP_S;
    if ((i + 1) % PATH_EVERY === 0) path.push(px, pz);
  }
  own.center.x = cx0; own.center.z = cz0; own.strength = baseStrength; own.damping = baseDamping;
  own.falloff = baseFalloff;
  _inside.length = 0;
  return path;
}

function kickArrow(x, z, dvx, dvz) {
  let ex = dvx * KICK_ARROW_S, ez = dvz * KICK_ARROW_S;
  const len = Math.hypot(ex, ez);
  if (len > KICK_ARROW_MAX_WU) { const k = KICK_ARROW_MAX_WU / len; ex *= k; ez *= k; }
  return [x + ex, z + ez];
}

function moveRow(e, path, extra = null) {
  const n = path.length;
  const row = {
    id: e.id, targetGeneration: e.occupantGeneration ?? null, x: e.pos.x, z: e.pos.z, radius: numberOr(e.radius, 10) || 10,
    path, toX: path[n - 2], toZ: path[n - 1], shrug: false, marked: false,
  };
  return extra ? Object.assign(row, extra) : row;
}

function ring(role, x, z, r) { return { kind: 'ring', role, x, z, r }; }
function flightRing(role, pos, r) {
  const area = ring(role, pos.x, pos.z, r);
  if (pos.y) area.y = pos.y;
  return area;
}
function pinRoute(from, to) {
  const route = { kind: 'route', role: 'route', points: [from.x, from.z, to.x, to.z] };
  if (from.y || to.y) route.heights = [from.y || 0, to.y || 0];
  return route;
}

function fieldArea(role, spec) {
  if (spec.kind === 'cone') {
    return { kind: 'wedge', role, x: spec.center.x, z: spec.center.z, dirX: spec.dir.x, dirZ: spec.dir.z, r: spec.radius, half: spec.halfAngleRad };
  }
  if (spec.kind === 'sheet') {
    return { kind: 'sheet', role, x: spec.center.x, z: spec.center.z, dirX: spec.dir.x, dirZ: spec.dir.z, length: spec.radius, halfWidth: spec.halfWidth };
  }
  return ring(role, spec.center.x, spec.center.z, spec.radius);
}

/**
 * Every body the new field will move, each with its path. `targetId` is the locked target a Pull
 * marks for a stronger grip.
 */
function fieldMoves(state, player, spec, opts) {
  const { registry, live, drift = null, markTargetId = null } = opts;
  const own = normalizeField({ ...spec, id: `preview:${spec.kind}` });
  const now = simNow(state);
  const phases = own.kind === 'well' && collectorFitted(state) ? null : oneFeelPhaseTable(own.kind, pilotFieldDurationMult(own.kind, player, state));
  const durationS = phases ? phases.punchS + phases.fadeS : numberOr(spec.durationS, Infinity);
  const envelope = own.kind === 'sheet' ? Math.hypot(own.radius, numberOr(own.halfWidth)) : own.radius;
  const bodies = bodiesNear(state, own.center, envelope, (e) => fieldContainsBody(own, e));
  const moves = [];
  const held = state.fields?.plow?.held;
  for (const e of bodies) {
    if (!e || e.id === player.id || e.physicsBody === false || !isForceableFieldBody(e)) continue;
    const profile = profileFor(state, e, registry);
    if (e.flags?.docked || !fieldAffectsBody(own, profile) || !couplingScale(profile)
      || held?.some(r => r.id === e.id && r.generation === e.occupantGeneration)) continue;
    let marked = false;
    if (markTargetId != null && e.id === markTargetId
      && pullMarkTargetEligible(state, player, e, own.center.x, own.center.z, own.radius)) {
      // The gravity mark lands with the well: fieldCoupling ×3 on the hull's authored response.
      const authored = e.physicsBody && Number.isFinite(e.physicsBody.fieldResponseMult)
        ? Math.max(0, e.physicsBody.fieldResponseMult) : 1;
      profile.fieldResponseMult = Math.max(profile.fieldResponseMult, GRAVITY_MARK_FIELD_COUPLING * authored);
      marked = true;
    }
    const couple = couplingScale(profile);
    const shrug = profile.anchored === true || couple <= FIELD_COUPLING.minShipCouple + 1e-9;
    const path = fieldPath(e, profile, own, live, {
      now, baseStrength: own.strength, expireS: durationS,
      drift, phases,
    });
    moves.push(moveRow(e, path, { shrug, marked }));
  }
  // A locked, resistant hull stays the subject of the cast. Only the bystanders
  // that can actually move get trajectories.
  const lock = opts.selected;
  const target = lock && fieldContainsBody(own, lock) ? lock : null;
  return { moves, durationS, target };
}

/**
 * A blast's victims as kicks: [{e, t, dvx, dvz, x, z}] at the body's position when it lands. The
 * player's own hull is one of them (blasts are friendly-fire: a plate or bomb next to you shoves
 * you too); field tugs leave the player out, since the pilot's thrust owns that path.
 */
function blastKicks(state, player, { x, y, z, radius, impulse, falloff, t = 0, excludeId = null, tangentRatio = 0, charge = null }) {
  const out = [];
  const reach = t > 0 ? radius + BLAST_LOOKAHEAD_WU : radius + (charge?.aftDrop ? player.radius || 0 : 0);
  const panels = hasBlockingPanels(state);
  const bodies = bodiesNear(state, { x, z }, reach);
  for (const e of bodies) {
    if (!e || e.id === excludeId || e.type === 'bomb') continue;
    if (!blastShoveEligible(e)) continue;
    const bx = e.pos.x + numberOr(e.vel && e.vel.x) * t;
    const bz = e.pos.z + numberOr(e.vel && e.vel.z) * t;
    const dx = bx - x, dz = bz - z;
    if (panels && interceptSegment(state, PYLON_CONTACT.BLAST, player.id, x, z, bx, bz, 0,
      { exemptId: e.id, ignoreStartInside: true })) continue;
    let dirX, dirZ, scale, referenceImpulse;
    if (falloff === 'surface') {
      const radial = bombRadialDirection(dx, dz, { x: 0, z: 0, dist: 0 });
      scale = bombSurfaceFalloff(radial.dist > 0 ? radial.dist : Math.hypot(dx, dz), e.radius, radius);
      dirX = radial.x; dirZ = radial.z;
      if (tangentRatio && (dirX !== 0 || dirZ !== 0)) {
        // Havoc bends its radial into a cross-current, same total impulse (bombs._blastVictims).
        const norm = Math.hypot(1, tangentRatio), ox = dirX;
        dirX = (dirX - dirZ * tangentRatio) / norm; dirZ = (dirZ + ox * tangentRatio) / norm;
      }
    } else {
      const load = chargeLoad(e, { x, y, z }, player, charge);
      if (!load || !(impulse > 0)) continue;
      dirX = load.dirX; dirZ = load.dirZ;
      scale = load.magnitude / impulse;
      referenceImpulse = 1280 * load.magnitude / impulse;
    }
    if (!(scale > 0) || (dirX === 0 && dirZ === 0)) continue;
    const kick = kickOf(state, e, dirX * impulse * scale, dirZ * impulse * scale, referenceImpulse);
    out.push({ e, t, dvx: kick.dvx, dvz: kick.dvz, x: bx, z: bz });
  }
  return out;
}

// ── the five powers ─────────────────────────────────────────────────────────────────────────

function planPull(state, player, rail, opts) {
  // A fitted Collector Maw with a knot: Pull is that knot's focus, so the line is its throw.
  const knotThrow = planCollectorRelease(state, player);
  if (knotThrow) return knotThrow;
  const spec = playerFieldSpec('well', player, state);
  if (!collectorFitted(state)) spec.strength *= previewPowerDepthScale(state, 'pull');
  const areas = [fieldArea('field', spec)];
  const slot = rail[1];
  if (slot && slot.state === 'cooling') return { center: spec.center, radius: spec.radius, areas, moves: [], blocked: slot.why };
  const selected = lockedBody(state);
  const { moves, durationS, target } = fieldMoves(state, player, spec, { ...opts, selected, live: liveFields(state), markTargetId: selected?.id });
  return {
    target, center: spec.center, radius: spec.radius, areas, moves: visiblePowerTargets(moves, spec.center, selected), blocked: null,
    durationS: collectorFitted(state) ? null : durationS,
  };
}

function planShove(state, player, rail, opts) {
  // R17: Shove is the ship-centered repulsor pulse only; armed ordnance detonates on Bomb (4).
  const now = simNow(state);
  const repCooling = numberOr(state.fields && state.fields.cooldowns && state.fields.cooldowns.repulsor) > now;
  const center = { x: player.pos.x, z: player.pos.z };
  const spec = playerFieldSpec('repulsor', player, state);
  if (repCooling) {
    const slot = rail[2];
    return {
      center, radius: spec.radius, areas: [fieldArea('field', spec)], moves: [],
      blocked: (slot && slot.why) || `Recharging — ${Math.ceil(state.fields.cooldowns.repulsor - now)}s`,
    };
  }
  const selected = lockedBody(state);
  const { moves, target } = fieldMoves(state, player, spec, { ...opts, selected, live: liveFields(state) });
  return {
    center, radius: spec.radius, areas: [fieldArea('field', spec)],
    target, moves: visiblePowerTargets(moves, center, selected), blocked: null,
  };
}

function planBombDetonate(state, player) {
  const now = simNow(state);
  const areas = [];
  const kicks = [];
  let firstCenter = null;
  let firstRadius = 0;
  // R17: pressing Bomb while your own ordnance is armed detonates all armed charges and drift bombs.
  for (const c of indexedTypeScan(state, 'charges')) {
    if (!c || !c.alive || c.type !== 'charge' || !c.data || !c.data.armed || c.data.ownerId !== player.id || !c.pos) continue;
    const def = IMPULSE_CHARGES[c.data.chargeId] || IMPULSE_CHARGES.charge_standard;
    const radius = def.radius * (c.data.radiusScale > 0 ? c.data.radiusScale : 1);
    const center = { x: c.pos.x, z: c.pos.z };
    if (c.pos.y || player._chaseFlight) center.y = c.pos.y || 0;
    if (!firstCenter) { firstCenter = center; firstRadius = radius; }
    areas.push(flightRing('blast', center, radius));
    const combo = chargeCombo(c.data, player.id, state);
    const charge = { ...c.data, combo, radius, impulse: def.impulse,
      impulseMult: (combo?.combo === 'slingBomb' ? combo.def.impulseMult : 1)
        * (c.data.strengthScale > 0 ? c.data.strengthScale : 1) };
    kicks.push(...blastKicks(state, player, {
      x: c.pos.x, y: c.pos.y, z: c.pos.z, radius, impulse: def.impulse, falloff: 'linear', excludeId: c.id, charge,
    }));
  }
  const bombList = entityIndexLane(state, 'bombs') || (state.entityList || []);
  const drift = { x: 0, z: 0, vx: 0, vz: 0 };
  for (const b of bombList) {
    const d = b && b.data;
    if (!b || !b.alive || b.type !== 'bomb' || !d || d.ownerId !== player.id || d.phase !== 'drift' || d.retired) continue;
    if (!(now >= d.armedAt)) continue;
    // A capsule at/past its fuze detonates on its own this tick whether or not the key is pressed
    // — the live tick retires it before a press could ever see it, so it is never detonate-preview
    // ordnance. Counting it let a long-expired shell hijack the plan radius (swarm-forge-taps r6).
    if (!(now < numberOr(d.detonateAt, Infinity))) continue;
    const def = resolvedBombDef(d);
    const t = Math.max(0, Math.min(numberOr(d.detonateAt, now + BOMB_DRIFT.warningS), now + BOMB_DRIFT.warningS) - now);
    integrateBombDrift(drift, b.pos.x, b.pos.z, numberOr(b.vel && b.vel.x), numberOr(b.vel && b.vel.z), t, BOMB_DRIFT.dragPerS);
    if (!firstCenter) { firstCenter = { x: drift.x, z: drift.z }; firstRadius = def.radius; }
    if (def.field && def.field.kind === 'singularity') { areas.push(ring('field', drift.x, drift.z, def.radius)); continue; }
    areas.push(ring('blast', drift.x, drift.z, def.radius));
    kicks.push(...blastKicks(state, player, {
      x: drift.x, z: drift.z, radius: def.radius, impulse: def.impulse * (d.strengthScale > 0 ? d.strengthScale : 1), falloff: 'surface', t,
      excludeId: b.id, tangentRatio: def.tangentRatio || 0,
    }));
  }
  if (!areas.length) return null;
  const kicksById = new Map();
  for (const k of kicks) {
    const list = kicksById.get(k.e.id);
    if (list) list.push(k); else kicksById.set(k.e.id, [k]);
  }
  const moves = [];
  for (const list of kicksById.values()) {
    list.sort((a, b) => a.t - b.t);
    const first = list[0];
    let dvx = 0, dvz = 0;
    for (const k of list) { dvx += k.dvx; dvz += k.dvz; }
    const path = first.t > 0 ? [first.e.pos.x, first.e.pos.z, first.x, first.z] : [first.x, first.z];
    path.push(...kickArrow(first.x, first.z, dvx, dvz));
    moves.push(moveRow(first.e, path));
  }
  return {
    center: firstCenter, radius: firstRadius, areas,
    moves: visiblePowerTargets(moves, firstCenter, lockedBody(state)), blocked: null,
    note: 'Press Bomb to detonate armed ordnance',
  };
}

function planPin(state, player, rail) {
  const slot = rail[3];
  // R17: cast on a body, Pin stakes it where it is; in empty space it plants a post at the cursor.
  const pick = massSeedPick(player, state);
  const stake = pick?.target || pick?.rejected;
  if (stake) {
    const center = { x: stake.pos.x, z: stake.pos.z };
    if (Number.isFinite(stake.pos.y) || player._chaseFlight) center.y = numberOr(stake.pos.y);
    return {
      center, radius: stake.radius || FIELD_DEFS.seed.radius,
      areas: [
        pinRoute(player.pos, center),
        flightRing('lock', center, (stake.radius || 0) + 6),
      ],
      moves: [],
      target: stake,
      blocked: slot && slot.state === 'cooling' ? slot.why
        : pick.rejected ? 'Immune' : null,
      note: pick.rejected ? null : 'Stakes it here — it strains, it cannot leave',
    };
  }
  const { spawnPos, lockPos } = massSeedLaunchPlan(player, state);
  const areas = [
    pinRoute(spawnPos, lockPos),
    flightRing('lock', lockPos, FIELD_DEFS.seed.radius),
  ];
  // Pin in empty space moves nothing: the bolt locks into a fixed post the Line latches to.
  return {
    center: lockPos, radius: FIELD_DEFS.seed.radius, areas, moves: [],
    blocked: slot && slot.state === 'cooling' ? slot.why : null,
    note: 'Post here — swing on it with the Line',
  };
}

function planChargeThrow(state, player) {
  const hull = player;
  const throwCd = Math.max(0, numberOr(hull.data && hull.data.impulseCharges && hull.data.impulseCharges.throwCdT));
  const blocked = throwCd > 0 ? 'Recharging' : null;
  const plan = chargeThrowPlan(state, player);
  // A01-05 Wide Bore: the thrown plate stamps this scale at the throw; draw the resolved reach.
  const def = { ...plan.def, radius: plan.def.radius * swarmFieldRadiusScale(state) * pilotPowerReachScale(state) };
  if (plan.trap) {
    const areas = [flightRing('trap', plan.pos, numberOr(def.triggerRadius, def.radius)), flightRing('armed', plan.pos, def.radius)];
    return { center: plan.pos, radius: def.radius, areas, moves: [], blocked, note: 'Repulsion trap — it fires when a hull comes close' };
  }
  // Show the live cable and its first obstruction. Only a free plate
  // follows its launch velocity after the line swings away.
  const cable = plan.cable;
  const vx = cable ? plan.cf * plan.throwSpeed : plan.vel.x;
  const vy = cable ? (plan.rise || 0) * plan.throwSpeed : plan.vel.y || 0;
  const vz = cable ? plan.sf * plan.throwSpeed : plan.vel.z;
  const horizon = cable ? Math.min(THROW_HORIZON_S, Math.max(0, cable.span - plan.spawnDistance) / plan.throwSpeed)
    : THROW_HORIZON_S;
  const reach = Math.hypot(vx, vz) * horizon;
  const mid = { x: plan.pos.x + vx * horizon / 2, z: plan.pos.z + vz * horizon / 2 };
  // The owner's stick query (impulseCharges.stickCandidatesNear): the spatial hash, else the
  // collidables list. It reads positions only, so no view is needed.
  const index = state.entityIndex;
  const fallback = entityIndexMarked(index) && Array.isArray(index.collidables)
    ? index.collidables : state.entityList;
  const near = queryNearbyEntities(state, mid, reach / 2 + 80, [], fallback) || [];
  const hosts = [];
  for (const h of near) {
    if (chargeHostEligible(state, h, player.id, THROW_HORIZON_S)) hosts.push(h);
  }
  // Keep only rows whose path crosses the plate's path in relative space.
  // The fixed-step pass below still decides the first actual contact.
  const rows = grabbableRowsNear(state, mid, reach / 2 + 80, [], {
    limit: Infinity, drawn: true, accept(h) {
      if (!chargeHostEligible(state, h, player.id, THROW_HORIZON_S)) return false;
      const dx = cable ? vx : vx - h.vel.x, dz = cable ? vz : vz - h.vel.z;
      const x = h.pos.x - plan.pos.x, z = h.pos.z - plan.pos.z;
      const t = Math.min(horizon, Math.max(0, (x * dx + z * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - dx * t, z - dz * t) <= h.radius + CHARGE_RADIUS + def.stickRadius;
    },
  });
  for (const row of rows) hosts.push(row);
  const route = { kind: 'route', role: cable ? 'cable' : 'route', points: [plan.pos.x, plan.pos.z] };
  if (plan.pos.y || vy) route.heights = [plan.pos.y || 0];
  let stuck = null, sx = plan.pos.x, sy = plan.pos.y || 0, sz = plan.pos.z;
  const steps = Math.ceil(horizon / STEP_S);
  for (let i = 1; i <= steps && !stuck; i++) {
    const t = Math.min(horizon, i * STEP_S);
    sx = plan.pos.x + vx * t; sy = (plan.pos.y || 0) + vy * t; sz = plan.pos.z + vz * t;
    let bestD = Infinity;
    for (const h of hosts) {
      if (!chargeHostEligible(state, h, player.id, t)) continue;
      const lead = cable ? 0 : t;
      const hx = h.pos.x + numberOr(h.vel && h.vel.x) * lead, hz = h.pos.z + numberOr(h.vel && h.vel.z) * lead;
      const dy = plan.floorTarget && h.id === plan.floorTarget.id
        ? chargeTargetHeight(plan.floorTarget, t) - numberOr(h.pos.y) : numberOr(h.vel?.y) * lead;
      const gap = chargeHostGap(h, sx - hx + h.pos.x, sz - hz + h.pos.z, sy - dy);
      if (gap <= CHARGE_RADIUS + def.stickRadius && gap < bestD) { bestD = gap; stuck = h; }
    }
    if (i % PATH_EVERY === 0 || stuck || i === steps) {
      route.points.push(sx, sz);
      route.heights?.push(sy);
    }
  }
  const center = { x: sx, z: sz };
  if (plan.pos.y != null) center.y = sy;
  const areas = [route, flightRing('armed', center, def.radius)];
  const host = stuck ? { id: stuck.id, targetGeneration: stuck.occupantGeneration ?? null, x: stuck.pos.x, z: stuck.pos.z, radius: numberOr(stuck.radius, 10) || 10 } : null;
  if (stuck?.pos.y) host.y = stuck.pos.y;
  const note = cable ? 'Down the Rope — wait for it to stick, then press Bomb again' : 'Sticks — press Bomb again to detonate';
  return { center, radius: def.radius, areas, moves: [], host, blocked, note };
}

function planDriftBomb(state, player, rail) {
  const slot = rail[4];
  const rt = state.bombs || {};
  const id = rt.selectedId;
  const cells = rt.rack && Array.isArray(rt.rack.cells) ? rt.rack.cells : null;
  const loaded = !cells || cells.some((c) => c && c.id === id && c.count > 0);
  let blocked = slot && (slot.state === 'cooling' || slot.state === 'locked' || slot.state === 'empty') ? slot.why : null;
  if (!blocked && (!id || !loaded)) blocked = 'That bomb is not loaded';
  // A01-05 Wide Bore: the drop will stamp this scale on the bomb, so the ring is the resolved radius.
  const def = resolvedBombDef({ bombId: id, radiusScale: swarmFieldRadiusScale(state) * pilotPowerReachScale(state) });
  const drop = bombDropPlan(player);
  // Drift until the fuze or the first craft the proximity fuze takes after arming, then the
  // warning beat (bombs._tickBombs / _findTriggerVictim).
  const craft = [];
  const fuze = numberOr(def.fuzeS, 6);
  for (const e of indexedShipLikeScan(state)) {
    if (!e || !e.pos || !proximityTriggerEligible(e, { team: player.team }, player.id)) continue;
    craft.push(e);
  }
  const m = { x: drop.pos.x, z: drop.pos.z, vx: drop.vx, vz: drop.vz };
  const route = [m.x, m.z];
  let triggerAt = null, trigger = null;
  const steps = Math.round(fuze / STEP_S);
  for (let i = 1; i <= steps; i++) {
    integrateBombDrift(m, m.x, m.z, m.vx, m.vz, STEP_S, BOMB_DRIFT.dragPerS);
    const t = i * STEP_S;
    if (i % PATH_EVERY === 0) route.push(m.x, m.z);
    if (triggerAt == null && t >= BOMB_DRIFT.armS) {
      for (const e of craft) {
        const ex = e.pos.x + numberOr(e.vel && e.vel.x) * t, ez = e.pos.z + numberOr(e.vel && e.vel.z) * t;
        if (Math.hypot(ex - m.x, ez - m.z) <= def.triggerRadius + Math.max(0, numberOr(e.radius))) { triggerAt = t; trigger = e; break; }
      }
    }
    const detAt = triggerAt != null ? triggerAt + BOMB_DRIFT.warningS : fuze;
    if (t + 1e-9 >= detAt) break;
  }
  const tDet = triggerAt != null ? Math.min(fuze, triggerAt + BOMB_DRIFT.warningS) : fuze;
  route.push(m.x, m.z);
  const areas = [{ kind: 'route', role: 'route', points: route }];
  const center = { x: m.x, z: m.z };
  if (def.field && def.field.kind === 'singularity') {
    areas.push(ring('field', m.x, m.z, def.radius));
    return { center, radius: def.radius, areas, moves: [], blocked };
  }
  areas.push(ring('blast', m.x, m.z, def.radius));
  if (blocked) return { center, radius: def.radius, areas, moves: [], blocked };
  if (id === 'bomb_frag' && def.damage > 0) {
    const clearance = state.missions?.active?.find(job => job?.id === state.ui?.trackedMissionId
      && localFurnaceWorksite(job, state) && job.objectiveProgress < job.objectiveTarget);
    if (clearance) {
      for (const body of indexedTypeScan(state, 'fauna')) {
        const ecology = body?.data?.ecology;
        if (!body?.alive || !body.pos || ecology?.siteId !== 'closed_refinery' || ecology.speciesId !== 'casket_worm'
            || !ordnanceClassVerdict(body).damage) continue;
        const x = body.pos.x + numberOr(body.vel?.x) * tDet;
        const z = body.pos.z + numberOr(body.vel?.z) * tDet;
        if (bombSurfaceFalloff(Math.hypot(x - m.x, z - m.z), body.radius, def.radius) > 0) {
          areas.push(ring('casket-risk', x, z, Math.max(4, numberOr(body.radius)) + 2));
        }
      }
      const waypoint = state.nav?.waypoint;
      const mite = waypoint?.kind === 'mission' && waypoint.missionId === clearance.id
        ? resolveEntitySelection(state, waypoint.stable) : null;
      const ecology = mite?.data?.ecology;
      if (mite?.id === waypoint?.targetEntityId && mite?.type === 'fauna' && mite.pos
          && ecology?.siteId === 'closed_refinery' && ecology.speciesId === 'suture_mite'
          && FURNACE_MITE_KEYS.includes(ecology.faunaKey)) {
        // The ecology owner walks its kinematic bodies directly. Their zero `vel` is
        // not a stationary prediction, and future pilot proximity can change the drive.
        const reach = faunaSelfTravelBound(faunaSpeciesById(ecology.speciesId), tDet);
        const distance = Math.hypot(mite.pos.x - m.x, mite.pos.z - m.z);
        const edge = def.radius + Math.max(0, numberOr(mite.radius));
        if (distance < edge && distance + reach >= edge) {
          areas.push({ ...ring('mite-motion', mite.pos.x, mite.pos.z, mite.radius + 7), reach });
        }
      }
    }
  }
  const moves = [];
  for (const k of blastKicks(state, player, {
    x: m.x, z: m.z, radius: def.radius, impulse: def.impulse * previewPowerDepthScale(state, 'bomb'), falloff: 'surface', t: tDet,
    tangentRatio: def.tangentRatio || 0,
  })) {
    const path = [k.e.pos.x, k.e.pos.z, k.x, k.z, ...kickArrow(k.x, k.z, k.dvx, k.dvz)];
    moves.push(moveRow(k.e, path, { trigger: trigger != null && k.e.id === trigger.id }));
  }
  return { center, radius: def.radius, areas, moves: visiblePowerTargets(moves, m, lockedBody(state)), blocked, etaS: tDet };
}

function planRig(state, player, rail, opts) {
  const spec = playerFieldSpec(resolveRigTarget(state), player, state);
  const slot = rail[5];
  const selected = lockedBody(state);
  const moves = [];
  const plan = (role, note = null) => ({
    center: spec.center, radius: spec.radius, areas: [fieldArea(role, spec)],
    moves: visiblePowerTargets(moves, spec.center, selected), blocked: null, note,
  });
  if (slot?.state === 'armed' || state.fields?.coneActive) {
    const v = plowLaunchVelocity(state, player);
    for (const rec of state.fields?.plow?.held || []) {
      const e = state.entities.get(rec.id);
      if (!e?.pos || e.alive === false || e.occupantGeneration !== rec.generation || !plowBodyFree(state, e)) continue;
      moves.push(moveRow(e, [e.pos.x, e.pos.z, ...kickArrow(e.pos.x, e.pos.z, v.x, v.z)], { effect: 'launch' }));
    }
    return plan('fold', slot?.why);
  }
  const { x: fx, z: fz } = spec.dir;
  const captures = new Set();
  for (const row of plowPlan(state, player, spec.radius)) {
    const e = row.body;
    const path = [e.pos.x, e.pos.z];
    if (row.push) {
      const dv = FIELD_DEFS.cone.plow.pushAccel * STEP_S * FIELD_DEFS.cone.plow.scanEveryTicks;
      path.push(...kickArrow(e.pos.x, e.pos.z, row.dx * dv, row.dz * dv));
    } else {
      captures.add(e.id);
      path.push(player.pos.x + fx * row.f - fz * row.l, player.pos.z + fz * row.f + fx * row.l);
    }
    moves.push(moveRow(e, path, { effect: row.push ? 'impulse' : 'capture' }));
  }
  spec.filters.types = ['ship'];
  const drift = { x: numberOr(player.vel?.x), z: numberOr(player.vel?.z) };
  const ships = fieldMoves(state, player, spec, { ...opts, selected, live: liveFields(state), drift });
  for (const move of ships.moves) if (!captures.has(move.id)) moves.push(move);
  return { ...plan('field'), target: ships.target };
}

/**
 * The preview plan for the held power (or `power`), or null:
 *   { power, tint, center, radius, areas, moves, blocked, note, host, etaS, durationS }
 * `durationS` is the full lifetime of a projected Pull well, independent of the path horizon.
 * `areas` are the shapes the release makes — {kind:'ring'|'wedge'|'sheet'|'route', role, …}; role
 * 'field' is the power's own field, 'blast' a blast the release sets off, 'armed' one a later
 * Bomb press sets off, 'lock' the Pin anchor, 'trap', 'fold' a rig the release turns off.
 * `moves` are the bodies the release moves: {id, x, z, radius, path:[x0,z0,x1,z1,…], toX, toZ,
 * shrug, marked} — `shrug` a heavy the field barely moves, `marked` the locked target a Pull grips
 * ×3. `blocked` is the rail's reason when releasing would do nothing (recharging, empty, locked).
 * `host` is the body a thrown plate will stick to; `etaS` how long a dropped bomb drifts before it
 * goes off (0 when the release acts at once).
 * Fixed steps. Show the selected life first, then neighbours by distance and id.
 * `opts.registry` lets the primed-light check ask impulseCharges directly (tests, probes).
 */
export function powerPreviewPlan(state, power, opts = {}) {
  const p = power === undefined || power === null ? powerHeld(state) : power;
  if (!p || !(POWER_VERBS.includes(p) || p === 'gyre')) return null;
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos || player.alive === false) return null;
  const rail = readRailModel(state, simNow(state));
  const o = { registry: opts.registry || null };
  let plan;
  if (p === 'gyre') plan = planGyreThrow(state, player);
  else if (p === 'pull') plan = planPull(state, player, rail, o);
  else if (p === 'shove') plan = planShove(state, player, rail, o);
  else if (p === 'pin') plan = planPin(state, player, rail);
  else if (p === 'bomb') plan = planBombDetonate(state, player) || (bombUsesCharge(state) ? planChargeThrow(state, player) : planDriftBomb(state, player, rail));
  else plan = planRig(state, player, rail, o);
  if (!plan) return null;
  return Object.freeze({
    power: p,
    targetId: plan.target?.id ?? plan.host?.id ?? plan.moves[0]?.id ?? null,
    targetGeneration: plan.target?.occupantGeneration ?? plan.host?.targetGeneration ?? plan.moves[0]?.targetGeneration ?? null,
    tint: POWER_PREVIEW_TINT[p],
    center: plan.center,
    radius: plan.radius,
    areas: Object.freeze(plan.areas),
    moves: Object.freeze(plan.moves),
    blocked: plan.blocked || null,
    note: plan.note || null,
    host: plan.host || null,
    etaS: Number.isFinite(plan.etaS) ? plan.etaS : 0,
    durationS: plan.durationS ?? null,
  });
}

// ---- the throw in hand ---------------------------------------------------------------------------
// Where the thing you hold flies if you let go now: the body on the Rope, or the heaviest one a
// Telekinesis aim has boxed. Reads only what the page really has: the haul and its strength are the
// worker's and arrive as `lineProgression.presentationHold`, and a page row has no `physicsBody`.

const SAMPLE_S = TRAJECTORY_BUDGET.sampleEvery * TRAJECTORY_BUDGET.stepS;
const SPEED_FADE_WU = 15; // from HAUL.breakSpeed the line comes up over this many WU/s, so it never pops
const FLIES_ON_S = 5;     // what nothing stops is watched for the pilot's own hull this long
const TOUCHING_WU = 1;    // a wall the haul already lies on is met by its middle, not by its edge
const NO_MOVES = Object.freeze([]);
const _skipIds = new Set();
const _walls = [], _skins = [], _slabs = [];
const _boxed = [], _boxQuery = { center: { x: 0, z: 0 }, radius: 0 };
const _from = { x: 0, z: 0 }, _exit = { x: 0, z: 0 }, _aim = { x: 0, z: 0 }, _heading = { x: 0, z: 0 };
const _hull = { kind: 'circle', x: 0, z: 0, r: 0 }, _away = { x: 0, z: 0 }, _size = { radius: 0 };

/** The body on the Rope, or null. Let go of on a slack line it flies on just the same. */
function ropeBall(state) {
  const line = state.player?.tether;
  if (!line || !line.active || line.targetId == null) return null;
  const body = state.entities.get(line.targetId);
  return body && body.alive !== false && body.pos && body.vel ? body : null;
}

/**
 * How hard the body on the Rope could hit: the slower of its speed over the ground and the speed the pilot
 * sees it move at. What he merely tows, or the winch brings in behind him, has only the first.
 */
function swungSpeed(body, pilot) {
  return Math.min(Math.hypot(body.vel.x, body.vel.z),
    Math.hypot(body.vel.x - numberOr(pilot.vel?.x), body.vel.z - numberOr(pilot.vel?.z)));
}

/** The pilot's own speed once he has let go: a loaded Rope throws him on his way. */
function speedAfterLetGo(state, pilot, ball, out) {
  out.x = numberOr(pilot.vel?.x); out.z = numberOr(pilot.vel?.z);
  const phase = state.player.tether?.phase;
  if (phase !== 'loaded' && phase !== 'overload') return;
  const speed = Math.hypot(out.x, out.z), mult = pilot.data?.derived?.signature?.launchMult;
  const hold = state.lineProgression?.presentationHold;
  const share = hold?.targetId === ball.id && Number.isFinite(hold.launchShare) ? hold.launchShare : launchShare(swingOf(pilot).swept, pilot, ball);
  const towSeconds = hold?.targetId === ball.id ? hold.towSeconds : swingOf(pilot).towSeconds;
  const dv = lineLaunchDv(pilot.pos.x - ball.pos.x, pilot.pos.z - ball.pos.z, out.x, out.z, ball.vel.x, ball.vel.z, (mult > 0 ? mult : 1) * share, towSeconds);
  if (dv > 0) { out.x += out.x / speed * dv; out.z += out.z / speed * dv; }
}

/**
 * The share of a step, 0..1, after which a throw `radius` wide meets the pilot's own hull; else Infinity.
 * The step takes the throw `dx`, `dz` from `_from`, and the hull, at `x`, `z` as it starts, `hx`, `hz`.
 */
function pilotShare(pilot, x, z, hx, hz, radius, dx, dz) {
  if ((x - _from.x) * (hx - dx) + (z - _from.z) * (hz - dz) >= 0) return Infinity; // they are coming apart
  _hull.x = x; _hull.z = z; _hull.r = numberOr(pilot.radius, 8);
  return primitiveEntry(_hull, _from, radius, dx - hx, dz - hz);
}

/** Would `ball`, flying straight on for `seconds`, run into the pilot going `_away`? */
function runsIntoPilot(pilot, ball, vx, vz, radius, seconds) {
  _from.x = ball.pos.x; _from.z = ball.pos.z;
  return pilotShare(pilot, pilot.pos.x, pilot.pos.z, _away.x * seconds, _away.z * seconds, radius, vx * seconds, vz * seconds) <= 1;
}

/** Is there anything in hand whose flight could be drawn? Three property reads: asked every frame. */
export function throwInHand(state) {
  const player = state && state.player;
  if (!player) return false;
  const tk = player.telekinesis;
  return !!(player.tether && player.tether.active) || !!(tk && tk.phase === 'aim' && tk.boxes && tk.boxes.length);
}

/** Where a Telekinesis throw let go now is aimed, as a unit vector. The live pointer beats the slowed one. */
function mindHeading(state, tk, out) {
  const live = state.render?.pointerWorld;
  const aim = live && live.ok ? live : state.input?.aimWorld;
  const player = state.entities.get(state.playerId);
  if (!aim || !player || !player.pos) return false;
  if (!Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return false;
  // The drag so far; before one, the throw a tap here makes: away from the ship.
  let x = 0, z = 0;
  if (tk.vectorFrom) { x = aim.x - numberOr(tk.vectorFrom.x); z = aim.z - numberOr(tk.vectorFrom.z); }
  let length = Math.hypot(x, z);
  if (length < TELEKINESIS_MIN_EDGE_WU) { x = aim.x - player.pos.x; z = aim.z - player.pos.z; length = Math.hypot(x, z); }
  if (!(length > 0)) return false;
  out.x = x / length; out.z = z / length;
  return true;
}

/**
 * The room's fixed pieces near the flight, as the slabs they are. The forecast knows only discs, and the
 * disc round a long wall fills the bay beside it. Each one taken here is left out of the forecast.
 */
function gatherWalls(state, start, reach, radius) {
  _walls.length = _skins.length = 0;
  let slabs = 0;
  const solids = indexedTypeScan(state, 'stations');
  for (let i = 0; i < solids.length; i++) {
    const e = solids[i];
    if (!e || e.type !== 'station' || e.alive === false || e.collides === false || !e.pos) continue;
    const near = reach + numberOr(e.radius, 8);
    if (Math.abs(e.pos.x - start.x) > near || Math.abs(e.pos.z - start.z) > near) continue;
    const slab = fixedSlabInto(_slabs[slabs] ??= { kind: 'obb', x: 0, z: 0, rot: 0, hx: 0, hz: 0 }, e);
    if (slab) {
      slabs++;
      _walls.push(slab);
    } else {
      const manifest = resolveCollisionProxyManifest(e);
      const shape = manifest && manifest.primitives?.length ? proxyWorldPrimitives(e, manifest) : null;
      if (!shape || !shape.length) continue; // a plain disc: the forecast has it right
      for (let k = 0; k < shape.length; k++) _walls.push(shape[k]);
    }
    _skipIds.add(e.id);
  }
  for (let i = 0; i < _walls.length; i++) {
    _skins.push(primitiveEntry(_walls[i], start, radius, 0, 0) === 0 ? TOUCHING_WU : radius);
  }
}

/**
 * A throw flies level over a hall's floor, so what lies there lower than it flies is not in its way. Boxes,
 * as the physics has them. `half` is how far the throw itself reaches below the ships' plane.
 */
function skipWhatLiesLow(state, half) {
  const law = arenaFloorLawFor(state.run?.arenaId);
  if (!law) return;
  const bodies = state.entityList || [];
  for (let i = 0; i < bodies.length; i++) {
    const e = bodies[i];
    if (!e || !e.pos || !FLOOR_LAW_LOOSE_TYPES.has(e.type)) continue;
    const clear = Math.abs(numberOr(e.pos.y) - law.hoverY) - half;
    if (!(clear > 0)) continue;
    _size.radius = e.radius;
    // No box is taller than its radius, so only the few in between are measured.
    if (clear >= e.radius || clear >= floorBodyHalfExtents(e, _size).hy) _skipIds.add(e.id);
  }
}

/** How far a body in flight reaches below the ships' plane: a ship's hull is about half as tall as it is wide. */
function halfHeight(ball, aboard) {
  _size.radius = ball.radius;
  if (aboard > 0) return HAUL.coreCollider * ball.radius;
  return FLOOR_LAW_LOOSE_TYPES.has(ball.type) ? floorBodyHalfExtents(ball, _size).hy : ball.radius / 2;
}

/**
 * The share of this step, 0..1, after which the throw is off the picture; else Infinity. `vx`, `vz` is how
 * fast the picture moves off with the pilot.
 */
function edgeShare(pilot, vx, vz, ax, az, bx, bz, t0, t1) {
  const x = ax - pilot.pos.x - vx * t0, z = az - pilot.pos.z - vz * t0;
  const dx = bx - pilot.pos.x - vx * t1 - x, dz = bz - pilot.pos.z - vz * t1 - z;
  if (!haulLeavesGlass(x + dx, z + dz, dx, dz)) return Infinity;
  const X = x / HAUL.burstSide, Z = z / HAUL.burstAbove, DX = dx / HAUL.burstSide, DZ = dz / HAUL.burstAbove;
  const a = DX * DX + DZ * DZ, b = X * DX + Z * DZ, c = X * X + Z * Z - 1;
  const root = b * b - a * c;
  return Math.max(0, Math.min(1, (-b + Math.sqrt(Math.max(0, root))) / a));
}

/**
 * End the path at a wall, at the edge of the picture or at the pilot himself. Returns which, or null when
 * it runs to the forecast's own end. A haul with ships `aboard` bursts at the edge, which
 * flies on with the pilot; anything else flies on past it, so its path ends where the edge is now.
 */
function endPath(forecast, pilot, radius, aboard) {
  const p = forecast.points, last = p.length / 2 - 1;
  const ex = aboard > 0 ? _away.x : 0, ez = aboard > 0 ? _away.z : 0;
  for (let i = 1; i <= last; i++) {
    _from.x = p[i * 2 - 2]; _from.z = p[i * 2 - 1];
    const x = p[i * 2], z = p[i * 2 + 1], dx = x - _from.x, dz = z - _from.z;
    // On its way round Lagrange's core a throw does not burst at the edge of the glass.
    const t0 = (i - 1) * SAMPLE_S, t1 = i === last ? forecast.endT : i * SAMPLE_S;
    let cut = i * SAMPLE_S > forecast.rideFrom && t0 <= forecast.rideTo ? Infinity
      : edgeShare(pilot, ex, ez, _from.x, _from.z, x, z, t0, t1);
    let wall = -1, ends = 'edge';
    for (let k = 0; k < _walls.length; k++) {
      const at = primitiveEntry(_walls[k], _from, _skins[k], dx, dz);
      if (at < cut) { cut = at; wall = k; ends = 'wall'; }
    }
    const own = pilotShare(pilot, pilot.pos.x + _away.x * t0, pilot.pos.z + _away.z * t0,
      _away.x * (t1 - t0), _away.z * (t1 - t0), radius, dx, dz);
    if (own < cut) { cut = own; wall = -1; ends = 'pilot'; }
    if (!(cut <= 1)) continue;
    p.length = i * 2;
    _from.x += dx * cut; _from.z += dz * cut;
    if (wall >= 0) { // on to the face the edge of the throw is touching
      const length = Math.hypot(dx, dz) || 1, ux = dx / length * radius, uz = dz / length * radius;
      const face = primitiveEntry(_walls[wall], _from, TOUCHING_WU, ux, uz);
      if (face <= 1) { _from.x += ux * face; _from.z += uz * face; }
    }
    p.push(_from.x, _from.z);
    return ends;
  }
  return null;
}

/** From a hull that marks (the Ranger) the throw turns for its mark on the way: the same turn, step for step. */
function markSteer(state, player, speed) {
  const rule = player.data?.derived?.signature?.mark, mark = rule && state.player.hullMark;
  const goal = mark ? state.entities.get(mark.targetId) : null;
  if (!goal || goal.alive === false || (goal.occupantGeneration ?? null) !== mark.targetGeneration || speed < rule.minSpeed) return null;
  const { x: gx, z: gz } = goal.pos, gvx = numberOr(goal.vel?.x), gvz = numberOr(goal.vel?.z), dt = TRAJECTORY_BUDGET.stepS;
  return { goalId: goal.id, steer(x, z, vx, vz, t, out) {
    if (t >= rule.steerS) return out;
    steerToward(rule, x, z, vx, vz, gx + gvx * t, gz + gvz * t, gvx, gvz, dt, _aim);
    out.ax += (_aim.x - vx) / dt; out.az += (_aim.z - vz) / dt;
    return out;
  } };
}

/**
 * Fly `ball` off at `_exit`, with the pilot going `_away`. `strength` null means it is no haul: a boxed body
 * hurts any ship it meets.
 */
function throwPlan(state, player, ball, radius, dir, strength, aboard, rope) {
  const speed = Math.hypot(_exit.x, _exit.z);
  if (!(speed > 1)) return null;
  // Round Lagrange's core even a slow throw covers ground.
  const pace = state.run?.arenaId === LAGRANGE_ARENA_ID ? Math.max(speed, LAGRANGE_RIDE_SPEED) : speed;
  gatherWalls(state, ball.pos, pace * TRAJECTORY_BUDGET.horizonS + radius, radius);
  skipWhatLiesLow(state, halfHeight(ball, aboard));
  const lump = Object.create(ball, {
    radius: { value: radius },
    physicsBody: { value: { mass: ball.mass, ...(ball.physicsBody || null), radius } },
  });
  const forecast = forecastThrow(state, lump, ball.pos, _exit, { skipIds: _skipIds, aboard, ...(rope && markSteer(state, player, speed)) });
  if (!forecast) return null;
  const { points, hit, hitBody } = forecast;
  let lightId = null, lightGeneration = null;
  const ends = endPath(forecast, player, radius, aboard);
  const straight = !forecast.fieldAware; // no field and no mark turns it
  const fliesOn = aboard === 0 && (ends === 'edge' || (!ends && !hit));
  // Let go now, what is on the Rope would only hit the pilot: that is no throw to show him.
  if (rope && (ends === 'pilot' || (straight && fliesOn && runsIntoPilot(player, ball, _exit.x, _exit.z, radius, FLIES_ON_S)))) return null;
  if (!ends && hit && hitBody) {
    // From the ball's middle at the contact on to the near side of what it meets.
    const x = hitBody.x + hitBody.vx * hit.t - hit.x, z = hitBody.z + hitBody.vz * hit.t - hit.z;
    const apart = Math.hypot(x, z) || 1, ux = _exit.x / speed, uz = _exit.z / speed;
    const on = radius * Math.max(0, (x * ux + z * uz) / apart);
    points[points.length - 2] += ux * on;
    points[points.length - 1] += uz * on;
    const body = state.entities.get(hit.id);
    const ship = body && body.alive !== false && (body.type === 'ship' || body.type === 'drone')
      && isHostileToPlayer(body, numberOr(player.team), state);
    if (ship && (!rope || (strength != null && body.data?.boss == null && haulBreaks({
      closing: ((_exit.x - hitBody.vx) * x + (_exit.z - hitBody.vz) * z) / apart,
      coreSpeed: speed, targetMass: body.mass, strength,
    })))) {
      lightId = body.id;
      lightGeneration = body.occupantGeneration ?? null;
    }
  }
  let length = 0;
  for (let i = 2; i < points.length; i += 2) length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return Object.freeze({
    power: 'throw', dotted: true, rope,
    targetId: ball.id, targetGeneration: ball.occupantGeneration ?? null,
    tint: 'white', center: Object.freeze({ x: ball.pos.x, z: ball.pos.z }), radius,
    dirX: dir.x, dirZ: dir.z, length,
    // How long the pilot has to be out of its way, for the frames between plans.
    straightS: straight ? (fliesOn ? FLIES_ON_S : length / speed) : 0,
    areas: Object.freeze([Object.freeze({ kind: 'route', role: 'route', points })]),
    moves: NO_MOVES, blocked: null, note: null, host: null, etaS: 0, durationS: null,
    lightId, lightGeneration,
  });
}

/**
 * The path the thing in hand takes if you let go now, in the shape powerPreviewPlan returns, or null
 * with nothing in hand. `dotted` asks for dashes. `lightId` is the ship at the end of it that this throw
 * breaks: a wall, a rock or a ship too heavy for it ends the path and leaves `lightId` null.
 */
export function planHeldThrow(state) {
  const player = state?.entities?.get?.(state.playerId);
  if (!player || !player.pos || player.alive === false || !state.player) return null;
  _skipIds.clear();
  const tk = state.player.telekinesis;
  if (tk && tk.phase === 'aim' && tk.boxes && tk.boxes.length) {
    if (!mindHeading(state, tk, _aim)) return null;
    const caught = _skipIds; // they all fly off together, so none of them is in another's way
    let ball = null;
    for (const box of tk.boxes) {
      telekinesisBoxQuery(box, _boxQuery);
      queryPhysicalBodies(state, _boxQuery.center, _boxQuery.radius, null, _boxed, {
        readOnly: true, collisionRadii: true, contains: (body) => telekinesisBoxCatches(box, body),
      });
      for (const body of _boxed) {
        if (caught.has(body.id) || body.fixedBody === true || !telekinesisEligible(body, state.playerId)) continue;
        if (tk.orbit?.some?.((held) => held.id === body.id)) continue;
        caught.add(body.id);
        if (!ball || body.mass > ball.mass || (body.mass === ball.mass && String(body.id) < String(ball.id))) ball = body;
      }
    }
    _boxed.length = 0;
    if (!ball) return null;
    const push = caught.size > 1 || ball.type === 'mine' ? salvoImpulse : telekinesisImpulse;
    push(tk.level, tk.boxes, ball, _aim, _exit, hasRelic(state, 'relic_counterweight'), telekinesisBoxBudget(state));
    _exit.x = numberOr(ball.vel?.x) + _exit.x / ball.mass;
    _exit.z = numberOr(ball.vel?.z) + _exit.z / ball.mass;
    _away.x = numberOr(player.vel?.x); _away.z = numberOr(player.vel?.z);
    return throwPlan(state, player, ball, Math.max(1, numberOr(ball.radius, 8)), _aim, null, 0, false);
  }
  const ball = ropeBall(state);
  if (!ball || !(swungSpeed(ball, player) > HAUL.breakSpeed)) return null;
  speedAfterLetGo(state, player, ball, _away);
  _exit.x = numberOr(ball.vel.x); _exit.z = numberOr(ball.vel.z);
  const speed = Math.hypot(_exit.x, _exit.z);
  const hold = state.lineProgression?.presentationHold;
  const mine = hold && hold.targetId === ball.id
    && (hold.occupantGeneration == null || ball.occupantGeneration == null || hold.occupantGeneration === ball.occupantGeneration);
  const strength = mine && Number.isFinite(hold.strength) ? hold.strength : null;
  const radius = Math.max(1, mine && hold.lumpRadius > 0 ? hold.lumpRadius : numberOr(ball.radius, 8));
  // A haul goes through loose wreckage of its own making; any other throw is stopped by it.
  if (strength != null) {
    const wrecks = indexedTypeScan(state, 'wrecks');
    for (let i = 0; i < wrecks.length; i++) if (wrecks[i]?.type === 'wreck') _skipIds.add(wrecks[i].id);
  }
  _heading.x = _exit.x / speed; _heading.z = _exit.z / speed;
  return throwPlan(state, player, ball, radius, _heading, strength, mine ? numberOr(hold.aboard) : 0, true);
}

/**
 * Between plans the path turns with the throw instead of jumping. Writes into `out` how far the heading
 * has turned since `plan` (`cos`, `sin`) and how strongly to draw it (`level`, 0..1). False when that
 * body is no longer in hand. Allocates nothing.
 */
export function readHeldThrow(state, plan, out) {
  if (!plan || !state?.player) return false;
  const body = state.entities?.get?.(plan.targetId);
  if (!body || body.alive === false || (body.occupantGeneration ?? null) !== plan.targetGeneration) return false;
  if (plan.rope) {
    const pilot = state.entities.get(state.playerId);
    if (!pilot || !pilot.pos || ropeBall(state) !== body) return false;
    const swung = swungSpeed(body, pilot), { x, z } = body.vel, speed = Math.hypot(x, z);
    if (!(swung > HAUL.breakSpeed)) return false;
    if (plan.straightS > 0) {
      speedAfterLetGo(state, pilot, body, _away);
      if (runsIntoPilot(pilot, body, x, z, plan.radius, plan.straightS)) return false;
    }
    _aim.x = x / speed; _aim.z = z / speed;
    out.level = Math.min(1, (swung - HAUL.breakSpeed) / SPEED_FADE_WU);
  } else {
    const tk = state.player.telekinesis;
    if (!tk || tk.phase !== 'aim' || !mindHeading(state, tk, _aim)) return false;
    out.level = 1;
  }
  out.cos = plan.dirX * _aim.x + plan.dirZ * _aim.z;
  out.sin = plan.dirX * _aim.z - plan.dirZ * _aim.x;
  return true;
}
