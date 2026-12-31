import { solveLeadAngle } from '../combat/leadAngle.js';
import { bindTurncoats, claimTurncoatShot, turncoatGunInRange } from './turncoat.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { beamPitch, beamTip, flightSocket, isAirborne, launchPitch, solveMountLead } from '../combat/aimAssist.js';
import { bodyOf, lightGrabOf, rowBody } from '../core/battle/lightGrab.js';
import { lockedBody } from '../combat/aimPoint.js';
import { tetheredGunTarget } from '../combat/autoTargetMode.js';
import { entityIndexFresh } from '../core/entityQuery.js';
import { ORDNANCE_TAG, SEEKER_FUEL_S, rackMayLock, rackMayFire, rackMuzzle, spendCell } from '../combat/picketSeeker.js';
import { selectionIsRecycled } from '../combat/targetIdentity.js';
import {
  entityIndexLane, entityIndexObject, entityIndexReady, entityIndexVersion,
} from '../core/entityIndexRead.js';
export { solveLeadAngle } from '../combat/leadAngle.js';
import { addEnvironmentHeat } from './environmentMaterials.js';
import { reflectShot, steerAfterBounce } from '../combat/surfaceReflection.js';
import {
  applyReflectedVelocity,
} from '../core/surfaceContact.js';
// Weapons system (ARCHITECTURE §2.3 step 4 — runs after ai/flight, before physics.integrate).
// Per tick: cool down + dissipate heat on every weapon instance, steer in-flight homing
// projectiles, build/decay missile locks, then fire — for the player (state.input.fire / group 1)
// and for each NPC ship whose ai-written intent.fire is set. Each firing weapon is gated on
// cooldown + capacitor + heat (+ lock for missiles, +arc for turrets), spends cap, adds heat,
// and spawns a projectile entity via helpers.spawnEntity. Continuous (beam) weapons drain cap/heat
// while firing and push a transient ray into state.combat.beams; their DAMAGE is combat's job,
// not ours. We emit ONLY combat:fire (+ combat:beamStop on release). Damage application and
// projectile:hit/combat:damage are owned by physics + combat.
import { WEAPONS, isDirectedUtility, npcWeaponDef, usesOrdnance } from '../data/weapons.js';
import { discEmitter } from '../data/saucer.js';
import { occupantGenerationOf } from '../core/entity.js';
import { isSwarmRun } from '../core/runState.js';
import { swarmChainFireRateScale, swarmHotStreakLive, swarmRunOwnsLegendary } from './swarmChain.js';
import { sweepVolley, announceVolleyKill, bindReturnFire } from './volleyPairs.js';
import {
  swarmModFireRateScale, swarmWeaponDamageScale,
  swarmWeaponImpulseScale, swarmWeaponPierceRank, swarmForgeRecord,
} from './playerModifiers.js';
import { swarmForgeTraits } from '../data/swarmMods.js';
import { mothlightAllowsFire } from '../data/mothlight.js';
import { swarmUpgradeAmount } from '../data/swarmUpgrades.js';
import {
  modelTruthBoltRadius,
  modelTruthFlashOrigin,
  modelTruthMineSensorRadius,
  modelTruthShotOrigin,
  modelTruthSocketWorld,
  modelTruthRow,
  modelTruthRowForEntity,
} from '../data/modelTruth.js';
import { mulberry32FromContinuation, wrapAngle } from '../core/rng.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { projectileAtContact } from '../core/projectileFlight.js';
import { passageShotSurface } from '../world/passageBank.js';
import {
  resolveWeaponImpulseForHit,
  recordImpulseProvenance,
  measureHitLeverArm,
  publishHitstunImpulse,
  signedHitSide,
} from '../combat/impulseKernel.js';
import { isHostileToPlayer } from './scanner.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { cloakHidesEntityFrom } from './cloak.js';
import { lureReaches, playerTowedLure } from '../ai/towedLure.js';
import { temperamentFor } from '../ai/temperament.js';
import { lockLineageSuppressed } from './countermeasures.js';
import { targetIdentityGeneration } from '../ai/perception.js';
import {
  aimTrueProjectileVelocity, effectiveBeamRange, effectiveProjectileSpeed, solveTetherLeadSolution,
  solutionToleranceRad, orbitalConstraintState, swarmOverclockActive,
} from '../combat/tetherFireControl.js';
export {
  effectiveBeamRange, effectiveProjectileSpeed, overclockProjectileSpeedMult,
  OVERCLOCK_BEAM_RANGE_MULT, OVERCLOCK_PROJECTILE_SPEED_MULT,
} from '../combat/tetherFireControl.js';
import { presentationAllowsPlayerFacingAction } from '../core/presentationAdmission.js';
import { queryStepStrikeCandidates } from '../core/spatialQuery.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { physicalBodyCollisionRadius } from '../world/asteroidField.js';
import {
  attackSpecHasLiveHit,
  attackSpecNeedsRuntime,
  compileAttackSpec,
  mergeWeaponView,
} from '../combat/attackSpec.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse, queueProjectileContinuation } from '../core/physicsAuthority.js';
import { publishBlastShove } from '../combat/blastShove.js';
import { barrelSpin, turnBarrels } from '../combat/barrelSpin.js';
import { queryPhysicalBodies, deliverPhysicalImpulseDetailed, deliverPhysicalImpulse, deliverPhysicalAcceleration, schedulePhysicalBlast } from '../combat/physicalEffects.js';
import { activePilotRecord, pilotHas } from '../data/pilotTree.js';
import { projectileContactVector, settlePhysicalPacket } from '../combat/projectileImpulse.js';
import {
  SWARM_RANK_RAPID_ID, SWARM_RANK_RAPID_PER_RANK, SWARM_RANK_MAX, pilotRankIn,
  SWARM_RANK_SHOT_ID, SWARM_RAPID_SPIN_RANK, swarmRunRank, swarmPairLive,
} from '../data/swarmRanks.js';
import { gunFamilyOf, rockKickSpeed } from '../data/gunFamilies.js';
import { resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isEnvironmentalBody } from '../core/physicalResponse.js';
import { clearEmergentRay, launchEmergent, setEmergentRay } from './emergentPrimitives.js';
import {
  fillInertialShuntImpulses,
  hullCarriesInertialShunt,
} from '../combat/inertialShunt.js';
import {
  GRAVITY_MARK_STATUS_ID,
  IONIZED_CONTROL_EFFECTS,
  IONIZED_STATUS_ID,
  INERTIAL_SHUNT_TUNING,
  INERTIAL_SHUNT_WEAPON_ID,
  MOMENTUM_SINK_BUNGEE,
  MOMENTUM_SINK_STATUS_ID,
  MOMENTUM_SINK_WEAPON_ID,
} from '../data/combatDefs.js';
import { causalKindsFromSpec, collectAttackModifiers } from '../combat/adventureAttackReaders.js';
import { compactLineageRecord, createLineage } from '../combat/attackLineage.js';
import { emitProjectileRoots, tryBounce } from '../combat/attackPropagation.js';
import { scalePacketChannels, spawnSplitBolt } from '../combat/attackSplits.js';
import { appendProjectileStatuses } from '../combat/attackPayload.js';
import { handlePayloadSectorTransition } from '../combat/industrialBeam.js';
import { getCombatKernel } from '../combat/kernel.js';
import {
  armAttackContinue,
  enemyHullContact,
  collectAttackCandidates,
  tryGunnerRicochet,
  requestAttackContinue,
  resolveLiveAttackHit,
  takeAttackContinuation,
} from '../combat/attackHit.js';
import {
  OPTIC_RAY_RADIUS,
  collectOpticSpentIds,
  opticBeamBolt,
  opticBookFor,
  opticChildSpec,
  opticFamilyIdOf,
  opticMaterialOf,
  opticRekindleDue,
  opticSpendLedger,
  settleOpticContact,
  tickOpticRekindle,
} from '../combat/opticField.js';
import { registerStuntImpulseObserver } from '../combat/stuntEvidence.js';
import { observeProjectileEmission, observeProjectileRedirect, prepareProjectileContact,
  observeProjectileDamage, observeProjectileDeath, sampleProjectileEvidence } from '../combat/stuntProjectileEvidence.js';
import {
  projectileDisplacement,
  stepReturnArc,
  projectileFlightPlan,
  turnProjectileToward,
  refreshFlightAfterBounce,
  reserveProjectileCapacity,
} from '../combat/projectileFlight.js';
import { finite } from '../core/math.js';

// OVH-07 Orbit-Fire (03_COMBAT §2.2/§2.3): latched to an ANCHOR — a fixed body or one at least
// three times the player's mass — a fixed mount swings inside ±110° instead of its narrow cone.
export const ORBIT_FIRE_GIMBAL_RAD = 110 * (Math.PI / 180);

export function isAnchoredOrbitShooter(state, entity) {
  if (!state || !entity || entity.id !== state.playerId) return false;
  const tether = state.player && state.player.tether;
  if (!tether || tether.active !== true || tether.targetId == null) return false;
  const target = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(tether.targetId) : null;
  if (!target) return false;
  if (target.physicsBody && target.physicsBody.dynamic === false) return true;
  const playerMass = Number.isFinite(entity.mass) ? entity.mass
    : (entity.physicsBody && Number.isFinite(entity.physicsBody.mass) ? entity.physicsBody.mass : 0);
  const targetMass = Number.isFinite(target.mass) ? target.mass
    : (target.physicsBody && Number.isFinite(target.physicsBody.mass) ? target.physicsBody.mass : 0);
  return playerMass > 0 && targetMass >= playerMass * 3;
}

const RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

/** A circular hull intersects a finite cone, including its two sides and curved end. */
export function weaponConeContainsBody(origin, dir, range, halfAngleDeg, body) {
  if (!origin || !body?.pos || !(range > 0) || !(halfAngleDeg > 0)) return false;
  const dx = body.pos.x - origin.x, dz = body.pos.z - origin.z;
  const c = Math.cos(dir), s = Math.sin(dir);
  const forward = dx * c + dz * s, side = Math.abs(-dx * s + dz * c);
  const half = halfAngleDeg * RAD;
  const distance = Math.hypot(forward, side);
  const radius = body.fieldResident === true ? physicalBodyCollisionRadius(body)
    : Math.max(0, Number(body.physicsBody?.radius ?? body.radius) || 0);
  const inAngle = Math.atan2(side, forward) <= half + 1e-12;
  if (inAngle && distance <= range + radius) return true;
  const edgeX = Math.cos(half), edgeZ = Math.sin(half);
  const alongEdge = Math.max(0, Math.min(range, forward * edgeX + side * edgeZ));
  return (forward - alongEdge * edgeX) ** 2 + (side - alongEdge * edgeZ) ** 2 <= radius ** 2 + 1e-12;
}

// CW-WPN (INV-21 item 4) — a real turret slew. A turret cradle carries its own world bearing,
// converges on the firing solution at no more than this rate, and releases a round only when the
// barrel is on that solution. A close, fast orbit out-turns a capital battery; a stationary hull
// is still punished. The design's ceiling is 1.5 rad/s (03_COMBAT.md:280).
export const TURRET_SLEW_RAD_S = 1.5;
// bruiser_stagger's kick floor — the same 140 as PILOT_KICK_MIN_IMPULSE in collisionConsequences.js
// (Pew's heaviest round carries 126 and a Hose stream 12; Needle starts at 168, Boom at 150).
export const STAGGER_MIN_KICK_IMPULSE = 140;
export const TURRET_ON_SOLUTION_RAD = 1.0 * RAD;

// SEED-SW-22 — bodies the Debris Orbit will claim. Loose room matter only; the list stays
// narrow so the ring can never reach out and pin a hull.
const DEBRIS_ORBIT_ROCK_TYPES = new Set(['asteroid', 'debris', 'wreck', 'rock', 'cargo_pod']);

// One family budget, independent crossings and ricochet allowance per bolt.
function siblingPath(lineage) {
  return { ...lineage, remaining: { ...lineage.remaining }, visitedTargets: new Map() };
}

/**
 * SEED-SW-19/20 — a def-declared root volley rides the compiled spec's emitter. The compiler
 * only raises rootCount through fitted traits; an armory gun whose card PROMISES a fan carries
 * that promise on its def, and the emit loop spends the same lineage proc budget either way.
 */
function armoryVolleySpecView(compiled, def) {
  const spec = compiled.spec, volley = def?.volley;
  if (!spec || !volley) return spec;
  const count = Number.isInteger(volley.count) ? volley.count : 0;
  if (count <= 1) return spec;
  const spread = Number.isFinite(volley.spreadDeg) ? volley.spreadDeg : spec.emitter?.spreadDeg;
  const current = compiled.armoryView?.emitter;
  if (current?.rootCount === count && Object.is(current.spreadDeg, spread)) return compiled.armoryView;
  const emitter = { ...spec.emitter, rootCount: count };
  if (Number.isFinite(volley.spreadDeg)) emitter.spreadDeg = spread;
  compiled.armoryView = Object.freeze({ ...spec, emitter: Object.freeze(emitter) });
  return compiled.armoryView;
}
const NPC_FIRE_PLAYER_RADAR_RANGE = 4000;

// Missile guidance: a missile burns fuel for a fixed
// window, then the motor dies and it coasts ballistically ("break-and-coast"). While the motor burns,
// its seeker only tracks a target that stays within its forward cone/range — juke behind the missile
// and it loses the solution (real counterplay). All geometric/kinematic; draws no RNG.
const MISSILE_FUEL_S = 6.0;              // motor burn window
const MISSILE_SEEKER_CONE = 100 * RAD;   // seeker half-cone off the missile's heading
const MISSILE_SEEKER_RANGE = 2000;       // wu — beyond this the seeker can't hold the solution
const MISSILE_COAST_DRAG = 16;           // wu/s^2 gentle speed bleed after burnout

// A cloaked target that goes dark cannot hold
// what it had. A held/held-building lock bleeds out over CLOAK_LOCK_DROP_S — a short hold that
// reads like the seeker head losing the emitter, not a snap — and an in-flight homing round loses
// turn authority over CLOAK_SEEKER_DROP_S before adopting the chaff vocabulary (diverted + a stale
// divertPos fix) for the rest of its run. Both share cloak.js's single perception gate, so the
// rules are identical for a cloaked player and a cloaked NPC.
const CLOAK_LOCK_DROP_S = 0.9;           // held lock on a dark target bleeds out over this window
const CLOAK_SEEKER_DROP_S = 1.1;         // homing turn authority bleeds over this window
const CLOAK_SEEKER_RESIDUAL = 0.25;      // fraction of authored turnRate left on the stale fix

// Forced heat vent — an enemy rule only. When any NPC mount pegs heatMax, every mount on that
// hull locks out for WEAPON_VENT_S seconds while heat is dumped (the vent-and-resume rhythm a
// pilot reads on an enemy gunner). Player guns carry no heat at all (owner ruling R5): they fire
// at the fitted rate for as long as the trigger is held.
// Enemy recharge pacing — heat recovers ~15% faster than the baseline authored rates.
const WEAPON_RECHARGE_MULT = 1.15;

/** Combat heatDissipation (overheat status is 0.35). A missing multiplier stays full rate. */
function weaponHeatDissipScale(state, entity) {
  const book = state && state.combat && state.combat.entities;
  if (!book || !entity || entity.id == null) return 1;
  const runtime = book[entity.id];
  const value = runtime && runtime.multipliers && runtime.multipliers.heatDissipation;
  return Number.isFinite(value) ? Math.max(0, value) : 1;
}
const WEAPON_VENT_S = 2 / WEAPON_RECHARGE_MULT;
const WEAPON_VENT_DUMP = 1.6 * WEAPON_RECHARGE_MULT;
// Retired player lockout length. Nothing in the game reads it; the offline gun-curve bench still
// imports it to model the old heat rhythm.
export const PLAYER_GUN_LOCK_S = 1.2;

function isMountLocked(w, now) {
  return !!w && now < (w._lockUntil || 0);
}

function anyMountLocked(ws, now) {
  if (!ws) return false;
  for (let i = 0; i < ws.length; i++) {
    if (isMountLocked(ws[i], now)) return true;
  }
  return false;
}

function lockAllMounts(ws, until) {
  if (!ws) return;
  for (let i = 0; i < ws.length; i++) {
    if (ws[i]) ws[i]._lockUntil = until;
  }
}


// SF-2b #6: a continuous beam pays the target's flat armor once per BEAM_ARMOR_PACKET_S, not once
// per tick. The damage router deducts armorFlat once per packet and a beam emits one packet per
// tick, so at 60 Hz a 60-dps beam lands 1-damage packets and flat 1 erased nearly all of them (Beam
// Laser M did 1.9 dps to a Bruiser and could not kill 7 of 16 enemy types in 60 s). 0.25 s = the
// beam reads to armor like a 4-rps gun: flat 3 still costs it 12 of its 60 dps.
export const BEAM_ARMOR_PACKET_S = 0.25;

// Enemy mount roles (authored in enemies.js as `occasional`/`defensiveOnly`, preserved by
// combat.resolveEnemyWeapon). `occasional` opens a deterministic sim-time window — a seeded
// phase per mount so twin racks don't volley in lockstep — and `defensiveOnly` answers only
// while a live target is inside this fraction of the mount's own envelope. Flag-less mounts
// and the player's battery never touch this gate.
const OCCASIONAL_PERIOD_S = 12;
const OCCASIONAL_WINDOW_S = 4;
const DEFENSIVE_ENVELOPE_FRAC = 0.8;

const DEG2 = WEAPONS; // keep import referenced even if tree-shaken oddly (no-op)
let ROCK_KICK_DEFS = null;
function rockKickDef(weaponId) {
  if (!ROCK_KICK_DEFS) ROCK_KICK_DEFS = new Map(WEAPONS.map((w) => [w.id, w]));
  return ROCK_KICK_DEFS.get(weaponId) || null;
}

function targetGenerationMatches(payload, target) {
  if (!target || payload?.targetGeneration == null) return true;
  const gen = occupantGenerationOf(target);
  return gen == null || gen === payload.targetGeneration;
}

function validAutoAimTarget(state, helpers, player) {
  const autoAim = state.input && state.input.autoAim;
  if (!autoAim || autoAim.targetId == null) return null;
  const autoTarget = helpers.getEntity(autoAim.targetId) || rowBody(state, autoAim.targetId);
  if (!autoTarget || autoTarget.alive === false || !autoTarget.pos) {
    state.input.autoAim = null;
    return null;
  }
  const hostile = isHostileForAI(state, autoTarget, player) || isHostileToPlayer(autoTarget, player.team, state);
  if (!targetGenerationMatches(autoAim, autoTarget) || selectionIsRecycled(state, autoTarget) || !hostile) {
    state.input.autoAim = null;
    return null;
  }
  return autoTarget;
}

const CAUSAL_META_BY_SPEC = new WeakMap();
const FAMILY_FIELD = 'field';
const FAMILY_REACTION = 'reaction';

function causalMetaForSpec(spec) {
  if (!spec || typeof spec !== 'object') return null;
  let meta = CAUSAL_META_BY_SPEC.get(spec);
  if (meta) return meta;
  const tags = Object.freeze(causalKindsFromSpec(spec));
  let hasField = false;
  for (let i = 0; i < tags.length; i++) {
    if (tags[i] === 'ORBIT') {
      hasField = true;
      break;
    }
  }
  const payload = spec.payload;
  if (!hasField && Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i++) {
      const entry = payload[i];
      if (entry && entry.kind === 'status' && entry.statusId === GRAVITY_MARK_STATUS_ID) {
        hasField = true;
        break;
      }
    }
  }
  meta = { causalTags: tags, hasField };
  CAUSAL_META_BY_SPEC.set(spec, meta);
  return meta;
}

function stampHitCausal(payload, live, result) {
  if (!payload || !live) return;
  const meta = live.causalMeta || causalMetaForSpec(live.spec);
  if (meta && meta.causalTags) payload.causalTags = meta.causalTags;
  const hops = result && Array.isArray(result.hops) ? result.hops.length : 0;
  const runtime = (result && result.runtime) || live.runtime;
  const generation = runtime && Number.isInteger(runtime.generation) ? runtime.generation : 0;
  const bounced = !!(runtime && runtime.hasBounced)
    || !!(result && result.bounce && result.bounce.ok);
  if (hops > 0) {
    payload.hops = hops;
    payload.chain = true;
  }
  if (generation > 0) payload.generation = generation;
  if (bounced) payload.hasBounced = true;
  if (hops > 0 || generation > 0 || bounced) return;
  if (meta && meta.hasField) payload.family = FAMILY_FIELD;
  else if (meta && meta.causalTags && meta.causalTags.indexOf('STATUS') >= 0) {
    payload.family = FAMILY_REACTION;
  }
}

// Full-azimuth precision belongs only to a live G-mode hostile lock. Ordinary player aim,
// friendly selections, NPCs, missile locks and the non-G Massline gun contract keep their arcs.
function arcadeGunTarget(e, target, state) {
  return !!(e && target && target.alive !== false && target.pos && e.id === state.playerId
    && state.input?.autoFire && state.input.autoAim?.targetId === target.id
    && isHostileToPlayer(target, e.team, state));
}

// Only a live pointer supplies a distance. A stick, a replay bearing or the
// default (0, 0) in an untouched input record must remain a direction.
function freeAimPoint(input) {
  const point = input?.aimWorld;
  return input?.aimIntentActive && !input.aimFromStick && !input.autoFire
    && Number.isFinite(point?.x) && Number.isFinite(point.z) ? point : null;
}

function bearingFrom(origin, point, fallback) {
  const dx = point.x - origin.x, dz = point.z - origin.z;
  return dx || dz ? Math.atan2(dz, dx) : fallback;
}



/** Membership / idle rescan while latched (0.5 s @ 60 Hz). */
const WEAPONS_NPC_QUIET_RESCAN_TICKS = 30;

// These three kinds are stamped at spawn. A room full of ordinary bolts
// needs no guidance or special-flight scan. Once a special exists, walk
// the original lane: a dead mortar still lands and callbacks may splice it.
const NO_ORDNANCE = [];
function ordnanceLane(state) {
  const index = state.entityIndex;
  if (index?.byTag?.get?.(ORDNANCE_TAG)?.size === 0 && entityIndexFresh(state)) return NO_ORDNANCE;
  return index?.projectiles || state.entityList;
}

function readyProjectilesBucket(state) {
  return !!entityIndexLane(state, 'projectiles');
}

function readyVectorMinesBucket(state) {
  return !!entityIndexLane(state, 'vectorMines');
}

function anyIndexedProjectile(state) {
  if (!readyProjectilesBucket(state)) return true; // refuse latch without typed lane
  const list = state.entityIndex.projectiles;
  // Quiet path: typed lane length is authoritative (dead rows are compacted on remove).
  return list.length > 0;
}

function anyIndexedVectorMine(state) {
  if (!readyVectorMinesBucket(state)) return true; // refuse latch without typed lane
  const list = state.entityIndex.vectorMines;
  return list.length > 0;
}

/** Live player projectile rows before a new shot folds into an existing one instead of spawning. */
export const PLAYER_PROJECTILE_FOLD_CAP = 400;

/**
 * Projectile fold (fh2-feel-swarm-curve-13). Past PLAYER_PROJECTILE_FOLD_CAP live player rows a
 * new player bullet stops spawning bodies: it folds into the YOUNGEST live row of the same
 * weapon — its damage joins the row's (packet channels rescaled to the new total, so the total
 * is conserved) and foldCount counts the shots sharing the row, which the renderer reads to draw
 * it fatter (+10% a fold, capped at +50%). One backward pass: lane order is oldest-first, so the
 * first same-weapon match from the end is the youngest — the oldest row is never the target,
 * because its damage dies when its clock runs out. Returns the folded row, or null under the cap
 * or with no same-weapon row alive to fold into (the reserveProjectileCapacity ceiling above
 * still bounds the lane).
 */
export function foldShotIntoYoungestPlayerRow(state, ownerId, weaponId, damage, damageType) {
  if (!state || !weaponId) return null;
  const target = overflowTarget(state, ownerId, weaponId);
  if (!target) return null;
  const d = target.data;
  const oldDamage = d.damage || 0;
  d.damage = oldDamage + damage;
  const packet = d.damagePacket;
  if (packet && packet.channels) {
    if (oldDamage > 0) {
      const scale = d.damage / oldDamage;
      for (const channel in packet.channels) packet.channels[channel] = packet.channels[channel] * scale;
    } else if (damage > 0) {
      // A zero-damage row takes the folded shot's channels whole (same weapon, same type).
      const fresh = scalarHitToDamagePacket({ damage, damageType: d.damageType || damageType || 'kinetic' });
      for (const channel in packet.channels) {
        packet.channels[channel] = (packet.channels[channel] || 0) + (fresh.channels[channel] || 0);
      }
    }
  }
  d.foldCount = (d.foldCount | 0) + 1;
  return target;
}

// Without a weapon id this is a cap check only. A shield response must
// never lend or borrow damage from the pilot's differently aimed shots.
function overflowTarget(state, ownerId, weaponId) {
  const index = entityIndexObject(state);
  const lane = index && Array.isArray(index.projectiles) ? index.projectiles : (state.entityList || []);
  if (lane.length < PLAYER_PROJECTILE_FOLD_CAP) return null;
  let live = 0, target = null;
  for (let i = lane.length - 1; i >= 0; i--) {
    const row = lane[i];
    if (!row || row.alive === false || row.type !== 'projectile' || row.ownerId !== ownerId) {
      // Even if every older shot is ours, the next one still fits.
      if (live + i < PLAYER_PROJECTILE_FOLD_CAP) return null;
      continue;
    }
    live += 1;
    if (!target && (!weaponId || (row.data?.kind === 'bullet' && row.data.weaponId === weaponId && !row.data.returnFire))) target = row;
    if (target && live >= PLAYER_PROJECTILE_FOLD_CAP) return target;
  }
  return null;
}

function numericBodyId(body) { return typeof body.id === 'number'; }
function numericBodyOrder(a, b) { return a.id - b.id; }
function seekerOrder(a, b) { return a.seekKey < b.seekKey ? -1 : a.seekKey > b.seekKey ? 1 : 0; }

function publishWeaponsQuiet(state, latched) {
  const rt = state.weaponRuntime || (state.weaponRuntime = {});
  rt.quietLatched = !!latched;
}

/**
 * True when every non-player weapon ship is sleeping with no cooldown/heat/vent/plant/fire.
 * Refuses (returns false) without a ready weaponShips/ships index so entityList fallback stays live.
 */
function npcWeaponsSubsystemQuiet(state) {
  const index = state && state.entityIndex;
  if (!entityIndexReady(state)) return false;
  const ships = Array.isArray(index.weaponShips) ? index.weaponShips
    : (Array.isArray(index.ships) ? index.ships : null);
  if (!ships) return false;
  const playerId = state.playerId;
  for (let i = 0; i < ships.length; i++) {
    const e = ships[i];
    if (!e || e.alive === false || e.type !== 'ship' || e.id === playerId) continue;
    if (e.physicsSleeping !== true) return false;
    if (npcWeaponsNeedTick(e, state)) return false;
    const intent = e.data && e.data.intent;
    if (intent && intent.fire) return false;
  }
  return true;
}

// Overdrive shortens the player gun's cooldown only (and, since Wave B, speeds its shots
// via _spawnProjectile). Player heat/capacitor charges no longer exist to charge in full.
// A01-05 Taps ride the same axis: overbore/hair_trigger bend the run's own rate, player guns only.
// Rapid Fire (curve-06) rides it too: +12% per rank held on the run's pilot record, the card
// that replaced the retired gun_cycler passive shelf. Faster Guns steps add to it. Player guns only, like every scale here.
export function swarmRapidFireScale(state) {
  if (!state) return 1;
  const rank = Math.min(SWARM_RANK_MAX, pilotRankIn(activePilotRecord(state), SWARM_RANK_RAPID_ID));
  return 1 + rank * SWARM_RANK_RAPID_PER_RANK + swarmUpgradeAmount(state.run, 'guns');
}

// Wave B single source for the Overclock speed dividend (fh2-refvid-02) lives in
// combat/tetherFireControl.js — imported and re-exported at the top of this file — so the
// aim consumers in combat/aimPoint.js and combat/aimAssist.js read the same effective speed
// without a combat -> systems import cycle (this module imports those files).

/**
 * Whether a player projectile weapon pays its authored capacitor cost (fh2-refvid-01 table).
 * Ordinary direct fire and directed-utility shots are free for the player; guided ordnance
 * (homing), launcher-class weapons, and the deployment/special-field projectiles that carry real
 * energy identity — the Singularity Mortar (`mortarShell`) and Debris Orbit (`debrisOrbit`), the
 * two defs brief 01 lists under "Deployments and special fields" — keep paying. Identification is
 * by weapon-definition property (resolved def, so a unique variant of a launcher stays a launcher),
 * never by damage, size or firing rate. Player heat is gone for every class; this is energy only.
 */
export function playerProjectilePaysEnergyCost(def, w, isMissile) {
  return !!isMissile || usesOrdnance(def, w);
}

// A mount may come due partway through this fixed step. Carry only that
// fraction into the next held shot. Idling cannot bank a second discharge.
function advancePlayerCooldown(w, dt, ship, def, state, bus) {
  turnBarrels(w, def, ship.data?._triggerHeld, dt, ship.pos, bus);
  if (w._cooldown > 0) {
    // Preserve the fraction earned when a rate upgrade or timed buff changes.
    // Only ordinary guns own this clock. Launchers keep their authored recovery.
    if (w._shotInterval > 0) {
      const interval = playerShotInterval(ship, w, def, state);
      if (interval !== w._shotInterval) {
        w._cooldown *= interval / w._shotInterval;
        w._shotInterval = interval;
      }
    }
    const left = w._cooldown - dt;
    w._cooldown = left > 1e-9 ? left : 0;
    if (left < -1e-9) w._shotCarry = -left;
  } else if (w._shotCarry) {
    w._shotCarry = 0;
  }
}

function armedCooldown(playerGun, rof, fallback, state = null) {
  const scale = playerGun ? swarmChainFireRateScale(state) * swarmModFireRateScale(state) * swarmRapidFireScale(state) * (swarmOverclockActive(state) ? 1.35 : 1) : 1;
  const effective = rof > 0 ? rof * scale : 0;
  return effective > 0 ? 1 / effective : fallback;
}

/** Rapid Fire 3: every gun winds up under a held trigger, as Adventure's Spin-Up does for a hose. */
const everyGunSpins = (state) => swarmRunRank(state.run, SWARM_RANK_RAPID_ID) >= SWARM_RAPID_SPIN_RANK;

function playerSpin(ship, w, state) {
  return everyGunSpins(state) || (pilotHas(state, 'gunner_spin_up') && gunFamilyOf(w.defId) === 'hose')
    ? Math.min(1.8, 1 + 0.4 * Math.max(0, Number(ship.data?.gunnerSpinHeldS) || 0))
    : 1;
}

function playerShotInterval(ship, w, def, state) {
  return armedCooldown(true, w.rof ?? def?.rof, 0.1, state) / (playerSpin(ship, w, state) * barrelSpin(def, w));
}

// OVH-01c3 — the Gunner wave's weapon reads. Every gate reads the run's pilot
// record through pilotHas and the ship identity through state.playerId, so a
// run with no pilot record (or an NPC mount) keeps byte-identical behavior.

// gunner_steady_hands — "Your fire does not spread while you move": above 20 %
// of the governed cruise speed the player's authored spreadDeg collapses to 0.
// Below the threshold the authored value flows on; NPC mounts add their quiver (below).
//
// CW-WPN (INV-21 item 2) — a pilot quiver, not a perfect firing solution. Every NPC mount widens
// its authored spread by the pilot's temperament aim and by how fast the target crosses the line
// of fire: a low-aim pilot firing at a strafing target sprays, while the same pilot firing at a
// stationary target still hits. Pure arithmetic over data the sim already carries — no rng draws,
// no wall time — so it cannot disturb the weapon stream's draw order.
export const NPC_QUIVER_AIM_SCALE = 1.5;            // authored spread multiplier at aim = 0
export const NPC_QUIVER_FLOOR_DEG = 1.8;            // degrees a zero-aim pilot adds to any mount
export const NPC_QUIVER_LATERAL_DEG_PER_WU_S = 0.02; // crossing WU/s -> extra degrees
export const NPC_QUIVER_LATERAL_MAX_DEG = 3;        // bound on the crossing term

export function npcQuiverSpreadDeg(authoredDeg, aim, crossWuPerS) {
  const authored = Number.isFinite(authoredDeg) && authoredDeg > 0 ? authoredDeg : 0;
  const a = Number.isFinite(aim) ? Math.max(0, Math.min(1, aim)) : 0.55;
  const cross = Number.isFinite(crossWuPerS) && crossWuPerS > 0 ? crossWuPerS : 0;
  return authored * (1 + (1 - a) * NPC_QUIVER_AIM_SCALE)
    + NPC_QUIVER_FLOOR_DEG * (1 - a)
    + Math.min(NPC_QUIVER_LATERAL_MAX_DEG, cross * NPC_QUIVER_LATERAL_DEG_PER_WU_S);
}

// The same mass bands the sensor self carries (src/systems/aiPorts.js operationalMassBand), so a
// gun's quiver reads the pilot the planner gave the hull rather than a second weight table.
function quiverMassBand(e) {
  const mass = Number(e && e.mass);
  if (!Number.isFinite(mass) || mass <= 0) return null;
  return mass < 40 ? 'light' : mass < 140 ? 'medium' : mass < 700 ? 'heavy' : 'capital';
}

// Perpendicular closing speed of the target across this mount's line of fire. A target running
// straight at or away from the shooter is an easy prediction; a target crossing the line is the
// one a pilot can guess wrong. Relative velocity, so a fast shooter's own sweep counts.
function targetCrossSpeed(e, target) {
  if (!e || !target || !e.pos || !target.pos) return 0;
  const dx = (Number(target.pos.x) || 0) - (Number(e.pos.x) || 0);
  const dz = (Number(target.pos.z) || 0) - (Number(e.pos.z) || 0);
  const rvx = (Number(target.vel && target.vel.x) || 0) - (Number(e.vel && e.vel.x) || 0);
  const rvz = (Number(target.vel && target.vel.z) || 0) - (Number(e.vel && e.vel.z) || 0);
  const dy = (target.pos.y || 0) - (e.pos.y || 0);
  const rvy = (target.vel?.y || 0) - (e.vel?.y || 0);
  if (dy || rvy) {
    // Perpendicular speed is |sight x relative velocity| / distance. A climb
    // across the bore counts as a dodge, a climb directly along it does not.
    const range = Math.hypot(dx, dy, dz);
    return range > 1e-6 ? Math.hypot(dy * rvz - dz * rvy, dz * rvx - dx * rvz, dx * rvy - dy * rvx) / range : 0;
  }
  const dist = Math.hypot(dx, dz);
  if (!(dist > 1e-6)) return 0;
  const ux = dx / dist;
  const uz = dz / dist;
  return Math.abs(rvx * -uz + rvz * ux);
}

function gunnerSpreadDeg(e, def, isPlayer, state, target = null) {
  const spread = isPlayer ? def?.spreadDeg : def?.npcProfile?.spreadDeg ?? def?.spreadDeg;
  const authored = Number.isFinite(spread) ? spread : 0;
  if (!isPlayer) {
    const doctrineId = e && e.data && e.data.ai ? e.data.ai.combatDoctrineId || null : null;
    const seed = (state && state.meta && state.meta.seed) || 1;
    const t = temperamentFor(e && e.id, { seed, doctrineId, massBand: quiverMassBand(e) });
    return npcQuiverSpreadDeg(authored, t.aim, targetCrossSpeed(e, target));
  }
  if (!(authored > 0) || !pilotHas(state, 'gunner_steady_hands')) return authored;
  const cruise = resolveGovernedCombatSpeed(e, state, 0);
  if (!(cruise > 0)) return authored;
  const speed = Math.hypot(Number(e && e.vel && e.vel.x) || 0, Number(e && e.vel && e.vel.z) || 0);
  return speed > cruise * 0.2 ? 0 : authored;
}

// gunner_drum's old heat-bar stamp is deleted with player heat: the node now adds one extra
// central projectile every fifth shot (see _emitProjectileVolley). A mount restored from an older
// save may still carry a `_drumApplied` stamp with an inflated `heatMax`; the save:loaded
// handler (_clearPlayerHeatLockout) puts heatMax back to the definition and drops the stamp.

// ── combat:fire pooled receipts ───────────────────────────────────────────────
// Every combat:fire listener consumes the receipt synchronously inside the emit.
// The retention audit covered the whole subscriber set: audio _onFire/_startBeam
// and vfx _combatBeams.upsert/_weaponPresenter.handleFire copy scalars into their
// own records; presentationOrchestrator._emitCue shallow-clones the top level for
// its deferred lanes; telemetry/contractClauses/plants/law read fields in-line;
// eventTrace deep-sanitizes; the worker bridge flattens at emit time. Nothing
// stores the envelope itself, so one refilled record per site shape replaces the
// per-shot literal. Nested children (origin/from/to) stay FRESH literals per
// emit — the deferred-cue contract keeps them emit-unique, so they are never
// pooled. The deploy site (_spawnVectorMine) keeps its literal and captures a
// separate origin for the fire receipt.
//
// Re-entrancy: a combat:fire listener can synchronously produce another shot's
// receipt (impulseCharges' detonator commit nests one inside entity:killed
// delivery; a doctrine phase can re-service a gun). A single shared record would
// let the nested emit rewrite fields under listeners still waiting on the outer
// emit, so each shape pools one record per dispatch depth — the damage.js
// acquireDamageEmitPayload precedent. Depth 0 reuses a stable object; a nested
// emit takes the next slot until its own emit returns.
//
// Deferred presentation tails queue a pooled record past the emit — the snapshot
// freezes the top level (nested refs are already emit-unique per above). Re-armed
// on every emit for the same reason physics does: a bus.clear() wipes
// payloadSnapshots where this module cannot observe it, and the bus's own contract
// is that pool owners re-arm cheaply.
function snapshotFirePayload(p) { return { ...p }; }
function armFirePayloadSnapshot(bus) {
  if (bus && typeof bus.setPayloadSnapshot === 'function') {
    bus.setPayloadSnapshot('combat:fire', snapshotFirePayload);
  }
}
function createFireGunPayload() {
  return {
    ownerId: null, ownerGeneration: null, tick: null, weaponId: null,
    hardpointIdx: null, origin: null, dir: null, volleyLayers: 0, muzzleFraction: 1,
  };
}
function createFireBeamPayload() {
  return {
    ownerId: null, ownerGeneration: null, tick: null, weaponId: null, hardpointIdx: null, origin: null, from: null,
    to: null, dir: null, range: 0, damageType: null, beamKey: null,
    continuous: false, phase: null, beamBurst: null, muzzleFraction: 1, forgedStyle: null, beamWidthMult: 1,
  };
}
const _fireGunEmitPool = [createFireGunPayload()];
let _fireGunEmitDepth = 0;
function emitGunFire(bus, state, e, w, origin, dir, muzzleFraction = 1, layers = 0) {
  armFirePayloadSnapshot(bus);
  if (_fireGunEmitDepth >= _fireGunEmitPool.length) _fireGunEmitPool.push(createFireGunPayload());
  const fp = _fireGunEmitPool[_fireGunEmitDepth];
  _fireGunEmitDepth += 1;
  fp.ownerId = e.id;
  fp.ownerGeneration = occupantGenerationOf(e);
  fp.tick = state?.tick;
  fp.weaponId = w.defId;
  fp.hardpointIdx = w.slotIndex;
  fp.origin = origin;
  fp.dir = dir;
  fp.muzzleFraction = muzzleFraction;
  fp.volleyLayers = layers;
  try {
    bus.emit('combat:fire', fp);
  } finally {
    _fireGunEmitDepth -= 1;
  }
}
const _fireBeamEmitPool = [createFireBeamPayload()];
let _fireBeamEmitDepth = 0;
function acquireFireBeamEmitPayload() {
  if (_fireBeamEmitDepth >= _fireBeamEmitPool.length) _fireBeamEmitPool.push(createFireBeamPayload());
  const p = _fireBeamEmitPool[_fireBeamEmitDepth];
  _fireBeamEmitDepth += 1;
  return p;
}


export const weapons = {
  name: 'weapons',

  init(ctx) {
    this.destroy();
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._weaponsUnsubs=[];
    const on=(event,fn)=>{const off=ctx.bus.on(event,fn);this._weaponsUnsubs.push(typeof off==='function'?off:()=>ctx.bus.off?.(event,fn));};
    this._weaponsUnsubs.push(registerStuntImpulseObserver(ctx.state,event=>observeProjectileRedirect(this.state,event), 'projectile'));
    on('combat:damage',payload=>observeProjectileDamage(this.state,payload,this.bus));
    on('entity:killed',payload=>observeProjectileDeath(this.state,payload,this.bus));
    on('entity:destroyed', ({ entity } = {}) => {
      if (entity?.alive === false) this._attackLive.delete(entity);
      const book = this._opticProjectileOwners?.get(entity);
      if (!book) return;
      this._opticProjectileOwners.delete(entity);
      book.liveProjectiles--;
      releaseIdleOpticBook(this, book);
    });

    // Catalog lookup by weapon def id (instance fields win, def fills the gaps).
    this._byId = new Map(WEAPONS.map((w) => [w.id, w]));

    // Own deterministic stream so firing never disturbs the core sim PRNG (§0.5).
    // H9: track seed0 + draw count on state so lab checkpoints cover this stream.
    this._bindWeaponsRng(null);

    // Track individual beam mounts so presentation can update one persistent beam per hardpoint.
    this._beamFiring = new Set();
    this._beamFiringPrev = new Set();
    this._beamActiveMeta = new Map();
    this._beamBurstSequence = 0;
    this._opticBeamSeq = 0;
    this._diag = {
      autoFireSpatialQueries: 0,
      autoFireCandidates: 0,
    };
    this._attackSpecCache = new Map();
    this._attackMetrics = emptyAttackMetrics();
    this._attackLive = new WeakMap();
    this._attackQueryScratch = [];
    this._coneQueryScratch = [];
    this._weaponsQuiet = null;  // NPC-idle quiet latch
    this._turncoat = bindTurncoats(this, on);
    this._returnFire = bindReturnFire(this, on);
    this._momentumSinkImpulse = { x: 0, y: 0, z: 0 };
    this._shuntImpulseA = { x: 0, y: 0, z: 0 };
    this._shuntImpulseB = { x: 0, y: 0, z: 0 };
    this._shuntTorque = { x: 0, y: 0, z: 0 };
    this._shuntCooldown = new Map();
    this._entityGetter = (id) => {
      if (id == null) return null;
      if (this.helpers && typeof this.helpers.getEntity === 'function') return this.helpers.getEntity(id);
      const state = this.state;
      return state && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(id)
        : null;
    };

    on('debug:refillPlayer', () => refillLabPlayerHeat(this.state));
    // §24: combat's beam sweep found an optic surface as the first body on a weapon ray —
    // the optic owner settles the contact here and marks req.handled so the beam stops.
    on('optic:beamContact', (req) => handleOpticBeamContact(this, req));
    // Standalone emitters can supply an unswept shot. Settle it before dispatch
    // without observing other traffic or resolving a physics contact twice.
    this._resolvedHits = new WeakSet();
    const directHit = payload => {
      if (payload && !this._resolvedHits.has(payload)) this.resolveProjectileHit(payload);
    };
    if (ctx.bus.observe) {
      this._weaponsUnsubs.push(ctx.bus.observe(({ kind, payload }) => {
        if (kind === 'emit') directHit(payload);
      }, { onlyType: 'projectile:hit' }));
    } else on('projectile:hit', directHit);
    // Linked shield pylons (packet 06): physics stopped a hostile round at a wall. An explosive round
    // detonates at the accepted intercept point, on the attacker's side; the blast is then occluded
    // by the same wall for anything behind it.
    on('shieldPylon:intercepted', (payload) => detonateInterceptedSplash(this, payload));
    on('physics:impact', (payload) => {
      // Exact early-out (crowd-cost F1): when the receipt measured a relative closing under the
      // live floor, applyInertialShuntFromImpact returns null at its own relativeClosing check —
      // everything it skips before that line is pure reads plus expired-cooldown housekeeping
      // that re-runs identically on the pair's next qualifying contact. A missing channel still
      // takes the full velocity-fallback path, so the reject set is unchanged.
      if (Number.isFinite(payload && payload.preSolveClosingSpeed)
        && Math.max(0, payload.preSolveClosingSpeed) < INERTIAL_SHUNT_LIVE_TUNING.minClosingSpeed) return;
      const applied = applyInertialShuntFromImpact(
        this.state,
        payload,
        this._entityGetter,
        this._shuntImpulseA,
        this._shuntImpulseB,
        this._shuntTorque,
        this._shuntCooldown,
        this.bus,
      );
      if (applied && this.bus) {
        this.bus.emit('weapons:inertialShunt', applied);
      }
    });
    on('sector:enter', (p) => this._onSectorEnter(p));
    this._playerIncomingLock = false;
    this._opticSpent = new Set();
    on('game:new', () => { this._playerIncomingLock = false; this._opticSpent = collectOpticSpentIds(this.state); this._weaponsQuiet = null; });
    // The new run seed is installed before this event. The app's boot seed
    // must not carry weapon spread into a seeded run.
    on('game:newGame', () => this._bindWeaponsRng(null));
    on('game:started', () => { this._playerIncomingLock = false; this._opticSpent = collectOpticSpentIds(this.state); this._weaponsQuiet = null; });
    on('save:loaded', () => { this._playerIncomingLock = false; this._opticSpent = collectOpticSpentIds(this.state); this._weaponsQuiet = null; this._clearPlayerHeatLockout(); });
  },

  _isCurrentSectorEnter(payload) {
    return Number.isSafeInteger(payload?.enterEpoch) && payload.enterEpoch > 0
      && payload.enterEpoch === this.state.world?.enterSerial;
  },

  _onSectorEnter(payload) {
    if (!this._isCurrentSectorEnter(payload)) return;
    handlePayloadSectorTransition(this.state, this.helpers, payload);
    if (!this._isCurrentSectorEnter(payload)) return;
    clearAllMomentumSinkPlants(this.state);
    if (this._shuntCooldown) this._shuntCooldown.clear();
    if (this._opticFamilies) this._opticFamilies.clear();
    this._opticProjectileOwners = null;
    // sector:enter fires after materialization, so cells the durable ledger restored dark
    // are live entities here — pick their ids up for the rekindle watch.
    this._opticSpent = collectOpticSpentIds(this.state);
    // Review fix: a boundary transition can land a fresh version lineage under a
    // latched membership — drop the quiet latch so the first tick re-evaluates.
    this._weaponsQuiet = null;
  },

  update(dt, state) {
    if (state.mode !== 'flight') return;
    this._returnFire?.();

    // A live shot, beam or mine wakes NPC service immediately. Only
    // sleeping, cold NPCs can retain the latch across a stable membership.
    const previous = this._weaponsQuiet;
    this._turned = this._turncoat?.update();
    if (!this._turned && !this._beamFiring.size && !this._beamFiringPrev.size
        && state.tacticalAiRuntime?.quietLatched !== false
        && !anyIndexedProjectile(state) && !anyIndexedVectorMine(state)) {
      const membership = entityIndexVersion(state);
      const tick = state.tick | 0;
      if (membership != null) {
        if (previous?.membership === membership && tick - previous.armedTick < WEAPONS_NPC_QUIET_RESCAN_TICKS) {
          return this._runWeaponsNpcQuietIdle(dt, state);
        }
        if (npcWeaponsSubsystemQuiet(state)) {
          this._weaponsQuiet = { membership, armedTick: tick };
          return this._runWeaponsNpcQuietIdle(dt, state);
        }
      }
    }
    this._weaponsQuiet = null;
    this._runWeaponStep(dt, state, false);
  },

  _runWeaponsNpcQuietIdle(dt, state) {
    this._runWeaponStep(dt, state, true);
  },

  _runWeaponStep(dt, state, quiet) {
    sampleProjectileEvidence(state, this.bus);
    ensureWeaponRuntime(this);
    resetWeaponDiagnostics(this._diag);
    if (state.combat) {
      if (!Array.isArray(state.combat.beams)) state.combat.beams = [];
      else state.combat.beams.length = 0;
    }
    const previous = this._beamFiringPrev;
    this._beamFiringPrev = this._beamFiring;
    this._beamFiring = previous;
    previous.clear();

    if (quiet) {
      this._tickPlayerWeaponsOnly(dt, state);
      serviceOpticRekindle(this, state);
    } else {
      this._tickWeapons(dt, state);
      // Ordinary rounds need one scan, not three. A guidance or optic callback
      // can change the lane before mortars, as can an orbit claim before arcs.
      const specials = this._steerHoming(dt, state) || this._mortarShots?.size || this._opticSpent?.size;
      serviceOpticRekindle(this, state);
      if (specials) this._tickMortarShots(dt, state);
      const orbit = this._tickDebrisOrbit(dt, state);
      if (specials || orbit) this._tickReturnArc(dt, state);
    }

    const player = this.helpers.getEntity(state.playerId);
    if (player && !state.input?.fire) this._releasePlayerOrdnanceNotices(player);
    if (player?.alive && !player.flags.docked) {
      const phase = state.player?.cruise?.phase;
      // Rope has its own input. A latch can change the firing solution,
      // but must not eat a due round, drop a beam or reset a held spin-up.
      const firing = phase !== 'charging' && phase !== 'cruising' && !!state.input.fire;
      // A tether owns the solution ahead of auto-aim. Pass the actual target
      // to every mount so mixed batteries use their own speed and socket.
      const gate = this._tetherFireSolution(player, state);
      const target = gate?.target || validAutoAimTarget(state, this.helpers, player);
      if (state.player) state.player.gunTargetId = target?.id ?? lockedBody(state)?.id ?? null;
      if (!quiet || firing || player.data?._triggerHeld || target || gate) {
        const aim = gate ? gate.angle : Number.isFinite(state.input.aimAngle) ? state.input.aimAngle : player.rot;
        this._serviceShip(player, firing, true, dt, state, aim, target, gate);
      }
    } else if (state.player?.gunTargetId != null) state.player.gunTargetId = null;

    if (!quiet) this._fireNpcWeapons(dt, state);
    this._emitStoppedBeams(state);
    if (!quiet) this._tickVectorMines(dt, state);
    const runtime = state.weaponRuntime ||= {};
    runtime.diagnostics = this._diag;
    runtime.attack = this._attackMetrics;
    publishWeaponsQuiet(state, quiet);
  },

  _fireNpcWeapons(dt, state) {
    const ships = (state.entityIndex && (state.entityIndex.weaponShips || state.entityIndex.ships))
      || state.entityList;
    for (const e of ships) {
      if (e.type !== 'ship' || !e.alive || e.id === state.playerId) continue;
      if (this._turned?.has(e)) { this._turncoat.fire(e, dt); continue; }
      const intent = e.data && e.data.intent;
      // OVH-01c1 bruiser_stagger — a kicked hull is gun-deaf until its stamp's sim-time
      // window closes. The field only ever exists after a player kick stamped it.
      const staggered = !!(e.data && Number.isFinite(e.data.kickStaggerUntil)
        && e.data.kickStaggerUntil > (Number.isFinite(state.simTime) ? state.simTime : 0));
      let firing = !!(intent && intent.fire)
        && !staggered
        && presentationAllowsPlayerFacingAction(e, state)
        && mothlightAllowsFire(state, e);
      const atSwarm = firing || staggered || !presentationAllowsPlayerFacingAction(e, state) || !mothlightAllowsFire(state, e) ? null : this.helpers.pack?.defendAim?.(e); // allies shoot a raid's rows
      firing ||= atSwarm != null;
      if (e.physicsSleeping === true && !firing) continue;
      // NPC aim = its intent aimAngle (already a lead/intercept angle from ai.js). fall back to nose.
      const aim = atSwarm ?? intent?.aimAngle ?? (firing ? e.rot : null);
      this._serviceShip(e, firing, false, dt, state, aim, null);
    }
  },

  _tickPlayerWeaponsOnly(dt, state) {
    const player = this.helpers.getEntity(state.playerId);
    if (player?.alive && player.type === 'ship') this._tickShipMounts(player, dt, state, true);
    this._publishIncomingLock(state);
  },

  // Cool and lock in roster order. Identify the first incoming lock here
  // instead of rereading every combat record immediately after this loop.
  _tickWeapons(dt, state) {
    const ships = state.entityIndex?.weaponShips || state.entityIndex?.ships || state.entityList;
    const playerId = state.playerId;
    let incoming = null;
    for (let i = 0; i < ships.length; i++) {
      const e = ships[i];
      if (!e?.alive || e.type !== 'ship') continue;
      if (e.physicsSleeping === true && !npcWeaponsNeedTick(e, state)) continue;
      const isPlayer = e.id === playerId;
      this._tickShipMounts(e, dt, state, isPlayer);
      if (!isPlayer && !incoming && playerId != null && holdsLock(e, playerId)) incoming = e;
    }
    this._publishIncomingLock(state, incoming);
  },

  _tickShipMounts(e, dt, state, isPlayer) {
    const ws = e.data?.weapons;
    if (ws) {
      const intent = e.data.intent;
      const idleTurret = !isPlayer && !intent?.fire;
      const idleAim = intent?.aimAngle;
      const now = state.simTime || 0;
      let firstSeeker = ws.length;
      let dissipMult, needsVent = isPlayer;
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        const def = this._byId.get(w.defId);
        const tracking = w.tracking || def?.tracking;
        if (tracking === 'homing' && firstSeeker === ws.length) firstSeeker = i;
        if (isPlayer) {
          advancePlayerCooldown(w, dt, e, def, state, this.bus);
          continue;
        }
        if (w._cooldown > 0) w._cooldown = Math.max(0, w._cooldown - dt);
        if (w._heat > 0) {
          dissipMult ??= WEAPON_RECHARGE_MULT * weaponHeatDissipScale(state, e);
          const dissip = (w.heatDissip ?? (def?.heatDissip || 0)) * dissipMult;
          if (dissip > 0) w._heat = Math.max(0, w._heat - dissip * dt);
          const max = w.heatMax ?? def?.heatMax;
          if (Number.isFinite(max) && max > 0 && w._heat >= max) needsVent = true;
        }
        if (isMountLocked(w, now)) needsVent = true;
        // Firing cradles traverse in projectile service, exactly once per tick.
        if (idleTurret && tracking !== 'homing' && this._isTurretMount(w, def)) {
          this._stepTurretBearing(e, w, def, idleAim, dt);
        }
      }
      if (needsVent) this._tickVent(e, dt, state);
      else if (ws.length) e.data._weaponVenting = false;
      this._tickLock(e, dt, state, firstSeeker);
    }
    tickMomentumSinkPlant(state, e, this._momentumSinkImpulse, this._entityGetter);
  },

  // Save-load clear (fh2-refvid-01 §7): an old save can carry a player mount's heat and
  // vent lockout (`_heat`/`_lockUntil`/`_feathering`, plus the ship-wide vent flag).
  // Player guns have no heat any more, so none of it may silence the guns after Continue.
  _clearPlayerHeatLockout() {
    const player = this.helpers && this.helpers.getEntity ? this.helpers.getEntity(this.state.playerId) : null;
    if (!player) return;
    const ws = player.data && player.data.weapons;
    if (Array.isArray(ws)) {
      for (const w of ws) {
        if (!w) continue;
        w._heat = 0; w._lockUntil = 0; w._feathering = false;
        if (w._drumApplied) {
          w.heatMax = this._byId.get(w.defId)?.heatMax ?? w.heatMax;
          delete w._drumApplied;
        }
      }
    }
    if (player.data) player.data._weaponVenting = false;
  },

  /**
   * H9: rebind weapons RNG from state.weaponsEntropy after save/load restore.
   * Call after loadEnvelope has written weaponsEntropy onto state.
   */
  restoreEntropyFromState() {
    const ent = this.state && this.state.weaponsEntropy;
    if (!ent || !Number.isFinite(ent.seed0)) return;
    this._bindWeaponsRng({ seed0: ent.seed0 >>> 0, draws: ent.draws >>> 0 });
  },

  _bindWeaponsRng(continuation) {
    const seed = (this.state && this.state.meta && this.state.meta.seed) || 1;
    const seed0 = continuation && Number.isFinite(continuation.seed0)
      ? (continuation.seed0 >>> 0)
      : (this.helpers.hash32(seed, 'weapons') >>> 0);
    let draws = continuation?.draws >>> 0;
    const base = mulberry32FromContinuation({ seed0, draws });
    this._rngSeed0 = seed0;
    this._rng = () => {
      draws = (draws + 1) >>> 0;
      const v = base();
      if (this.state) {
        this.state.weaponsEntropy = { seed0, draws, stream: 'weapons' };
      }
      return v;
    };
    if (this.state) {
      this.state.weaponsEntropy = { seed0, draws, stream: 'weapons' };
    }
  },

  // Forced heat vent: the instant any weapon pegs heatMax, lock every weapon out for
  // WEAPON_VENT_S seconds and dump heat fast so the guns visibly cool, then come back online. This
  // is the "2-second vent" rhythm beat. Live NPCs obey the same per-gun `_lockUntil` clock the HUD
  // reads; player-only receipts drive HUD. The retired ship-wide `weaponVentUntil` is not a law.
  _tickVent(e, dt, state) {
    const ws = e.data && e.data.weapons;
    if (!ws || !ws.length) return;
    const data = e.data;
    const now = state.simTime || 0;
    // Wave B (fh2-refvid-01): player guns have no heat — no accumulation, no vent lockout,
    // no feathering. Any stale heat/lock carried in from an old save is cleared here on the
    // first tick (the save:loaded handler clears it immediately; this is the belt to that
    // brace). NPC mounts below keep the full heat/vent law, unchanged.
    if (e.id === this.state.playerId) {
      for (const w of ws) {
        if (w) { w._heat = 0; w._lockUntil = 0; w._feathering = false; }
      }
      data._weaponVenting = false;
      return;
    }
    let venting = anyMountLocked(ws, now);
    if (!venting) {
      for (const w of ws) {
        const heat = w._heat || 0;
        if (!(heat > 0)) continue;
        const def = this._byId.get(w.defId) || {};
        const heatMax = w.heatMax != null ? w.heatMax : def.heatMax;
        if (Number.isFinite(heatMax) && heatMax > 0 && heat >= heatMax) {
          this._beginVent(e, state, w);
          venting = anyMountLocked(ws, now);
          break;
        }
      }
    }
    if (venting) {
      for (const w of ws) {
        const def = this._byId.get(w.defId) || {};
        const heatMax = w.heatMax != null ? w.heatMax : def.heatMax;
        if ((w._heat || 0) > 0 && Number.isFinite(heatMax) && heatMax > 0) {
          w._heat = Math.max(0, w._heat - (heatMax / WEAPON_VENT_S) * WEAPON_VENT_DUMP * dt);
        }
      }
    }
    data._weaponVenting = venting;
  },

  _beginVent(e, state, weapon = null) {
    if (!e) return false;
    // Player guns never vent (Wave B / fh2-refvid-01): no lockout, no receipt. The NPC bank
    // below keeps the ship-wide vent exactly as before.
    if (e.id === this.state.playerId) return false;
    const now = state.simTime || 0;
    // NPC bank (and a player call with no specific mount): the same `_lockUntil` slot the HUD
    // reads. Lock every mount so the ship-wide dump still has one law, not a hidden clock.
    if (anyMountLocked(e.data && e.data.weapons, now)) return false;
    const until = now + WEAPON_VENT_S;
    lockAllMounts(e.data && e.data.weapons, until);
    e.data._weaponVenting = true;
    this.bus?.emit('weapons:vent', { phase: 'start', ownerId: e.id, weaponId: weapon?.defId ?? null, until });
    return true;
  },

  _tickLock(e, dt, state, firstSeeker = 0) {
    // A caller that forgets `state` must not produce a permanently-frozen occasional window —
    // fall back to the system's bound state rather than evaluating simTime as 0.
    state = state || this.state;
    const ws = e.data && e.data.weapons;
    const combat = e.data && e.data.combat;
    if (!ws || !combat) return;
    const tgt = firstSeeker < ws.length ? this._resolveTarget(e) : null;
    // Does this ship carry any lock-requiring weapon that is open this tick? An `occasional`
    // rack is ignored while its window is closed so the incoming-lock warning re-arms per
    // actual launch window instead of crying wolf between volleys.
    let needsLock = false, lockTimeS = Infinity;
    for (let i = firstSeeker; i < ws.length; i++) {
      const w = ws[i];
      const def = this._byId.get(w.defId) || {};
      const tracking = w.tracking || def.tracking;
      if (tracking === 'homing' && this._mountRoleOpen(e, w, def, state)) {
        // A lock is a launch solution. An unreachable rack must neither warn/interdict the
        // player nor lend its shorter observation window to a longer-range torpedo mount.
        const range = w.range != null ? w.range : def.range;
        if (tgt && Number.isFinite(range)) {
          const dx = tgt.pos.x - e.pos.x, dz = tgt.pos.z - e.pos.z;
          const dy = (tgt.pos.y || 0) - (e.pos.y || 0);
          if (range < 0 || dx * dx + dz * dz + dy * dy > range * range) continue;
        }
        needsLock = true;
        const lt = w.lockTimeS != null ? w.lockTimeS : def.lockTimeS;
        if (lt != null) lockTimeS = Math.min(lockTimeS, lt);
      }
    }
    // Fastest open mount governs the warn/launch cadence; the 1.2 s floor is only the default
    // for racks that author no time — starting there silently ignored slower authored locks.
    if (!Number.isFinite(lockTimeS)) lockTimeS = 1.2;
    if (!needsLock) { combat.lockProgress = 0; combat.lockTarget = null; combat.lockTargetGeneration = null; return; }
    // A cloaked target dark to THIS shooter cannot grow a lock and
    // bleeds a held one over CLOAK_LOCK_DROP_S — a bounded hold, not a snap. Inside the ring (or
    // under a scanner burn) the lock behaves exactly as before. One gate, player and NPC alike.
    const darkened = !!tgt && cloakHidesEntityFrom(state, e, tgt);
    if (tgt && lockLineageSuppressed(combat, tgt.id, state.simTime)) {
      combat.lockProgress = 0;
      combat.lockTarget = null;
      return;
    }
    if (tgt && !darkened && this._inLockCone(e, tgt)) {
      const ident = targetIdentityGeneration(tgt);
      if (combat.lockTarget !== tgt.id || (combat.lockTargetGeneration != null && combat.lockTargetGeneration !== ident)) {
        if (combat.lockTarget != null) combat.lockGeneration = (combat.lockGeneration | 0) + 1;
        combat.lockProgress = 0;
      }
      combat.lockTarget = tgt.id;
      combat.lockTargetGeneration = ident;
      combat.lockProgress = Math.min(1, (combat.lockProgress || 0) + dt / Math.max(0.05, lockTimeS));
    } else {
      // lock decays when target leaves the cone / is gone / went dark — a darkened target bleeds
      // on the cloak window so a completed lock holds for a beat and then drops.
      const decayS = darkened ? CLOAK_LOCK_DROP_S : Math.max(0.05, lockTimeS);
      combat.lockProgress = Math.max(0, (combat.lockProgress || 0) - dt / decayS);
      if (combat.lockProgress <= 0) { combat.lockTarget = null; combat.lockTargetGeneration = null; }
    }
  },

  /**
   * Incoming missile lock on the player. World jump interdiction and the MISSILE LOCK alert
   * both listen to `combat:lockChanged`; nothing used to emit it, so both stayed dead.
   */
  _publishIncomingLock(state, source) {
    const playerId = state?.playerId;
    // Quiet ticks and direct callers have not walked the NPC banks.
    if (source === undefined && playerId != null) {
      const ships = state.entityIndex?.weaponShips || state.entityIndex?.ships || state.entityList;
      for (const e of ships) {
        if (e?.alive && e.type === 'ship' && e.id !== playerId && holdsLock(e, playerId)) {
          source = e;
          break;
        }
      }
    }
    const locked = !!source;
    const shooterId = locked ? source.id : null;
    const shooterLife = locked ? targetIdentityGeneration(source) : null;
    const handoff = locked === this._playerIncomingLock;
    if (handoff && (!locked || (shooterId === this._lockShooterId && shooterLife === this._lockShooterLife))) return;
    this._playerIncomingLock = locked;
    this._lockShooterId = shooterId;
    this._lockShooterLife = shooterLife;
    if (this.bus) {
      // A different seeker holding the same lock only renames the lamp. It must
      // never trip the drive interlock or replay onboarding a second time.
      this.bus.emit(handoff ? 'combat:lockSourceChanged' : 'combat:lockChanged', {
        locked,
        targetId: playerId,
        shooterId,
      });
    }
  },

  _inLockCone(shooter, tgt) {
    const dx = tgt.pos.x - shooter.pos.x, dz = tgt.pos.z - shooter.pos.z;
    const ang = Math.atan2(dz, dx);
    return Math.abs(wrapAngle(ang - shooter.rot)) <= 25 * RAD; // lockConeDeg default 25°
  },

  // --- homing projectile steering (physics.integrate only does pos += vel*dt) ---
  _steerHoming(dt, state) {
    let specials = false;
    const projectiles = ordnanceLane(state);
    for (const p of projectiles) {
      if (p.type !== 'projectile') continue;
      const d = p.data;
      if (d?.mortar || d?.returnArc) specials = true; // dead shells still land
      if (!p.alive || d?.kind !== 'missile') continue;
      if (!d.armed) { d.armed = true; }
      // Cloak and ECM shape one authored seeker. Start from its unjammed rate each tick
      // so neither a reveal nor a fading cloak can overwrite the other's authority.
      let jammer = null;
      const cloakDiverted = d.diverted && d._cloakTurnRate != null
        && d._cloakSeekerLoss >= CLOAK_SEEKER_DROP_S;
      // A completed cloak break keeps its stale-fix authority after ECM has released
      // and removed its marker. The seeker owner reapplies that persistent consequence.
      if (cloakDiverted) d.turnRate = d._cloakTurnRate * CLOAK_SEEKER_RESIDUAL;
      if (d._jammedTurnRate != null) {
        d.turnRate = cloakDiverted
          ? d._cloakTurnRate * CLOAK_SEEKER_RESIDUAL : d._jammedTurnRate;
        const source = this.helpers.getEntity(d._jammedBy);
        const cm = source && source.alive !== false && source.data && source.data.cm;
        if (cm && cm.effectT > 0 && cm.effect?.cfg?.kind === 'ecm') jammer = cm.effect.cfg;
        else { delete d._jammedTurnRate; delete d._jammedBy; }
      }
      const decoy = missileDecoyAim(d);
      // RW-02 towed lure: a hot payload on the player's Massline re-acquires seekers that
      // are homing on the cold hull. Refresh the lure claim BEFORE the decoy read so the
      // aim below follows the live lure while the claim holds, and the hull once released.
      refreshTowedLureDivert(state, d, p.pos);
      const lureDecoy = missileDecoyAim(d);
      let tgt = (decoy || lureDecoy)
        ? null
        : (d.targetId != null ? this.helpers.getEntity(d.targetId) || rowBody(state, d.targetId) : null);
      // A recycled entity id is not yesterday's target. The round stays a physical body.
      if (tgt && !guidanceAcceptsTarget(d, tgt)) tgt = null;
      // A cloaked target dark to THIS seeker bleeds its tracking
      // quality — turn authority scales down over CLOAK_SEEKER_DROP_S (ECM-style bleed on
      // data.turnRate), then the round adopts the chaff vocabulary: diverted onto a divertPos
      // snapshot of the last fix, residual turn authority only. No snap-off, no instant re-lock —
      // coming back into the emitter's ring restores the authored turnRate mid-bleed. A missile
      // that already ate a decoy keeps flying that decoy line.
      if (!lureDecoy && !decoy && tgt && cloakHidesEntityFrom(state, p, tgt)) {
        if (d._cloakTurnRate == null) d._cloakTurnRate = d.turnRate || 0;
        d._cloakSeekerLoss = (d._cloakSeekerLoss || 0) + dt;
        const fade = Math.min(1, d._cloakSeekerLoss / CLOAK_SEEKER_DROP_S);
        d.turnRate = Math.max(0, (d._cloakTurnRate || 0) * (1 - fade));
        if (fade >= 1) {
          d.diverted = true;
          d.divertPos = { x: tgt.pos.x, z: tgt.pos.z };
          if (tgt.pos.y) d.divertPos.y = tgt.pos.y;
          d.turnRate = (d._cloakTurnRate || 0) * CLOAK_SEEKER_RESIDUAL;
        }
      } else if (!lureDecoy && !decoy && d._cloakSeekerLoss > 0) {
        // The emitter came back (entered the ring, cloak dropped, or a scan burn opened it).
        if (d._cloakTurnRate != null) d.turnRate = d._cloakTurnRate;
        d._cloakSeekerLoss = 0;
        d._cloakTurnRate = null;
      }
      if (jammer) d.turnRate *= Math.max(0, Math.min(1, jammer.turnRateMult ?? 0));
      const aim = lureDecoy || decoy || (tgt && tgt.pos);
      const turnRate = d.turnRate || 0;
      const spatial = d.spawnPos?.y != null || p.vel.y || aim?.y || tgt?._chaseFlight;
      const speed = Math.hypot(p.vel.x, p.vel.z, p.vel.y || 0);
      const speedMax = d.projSpeed || speed || 1;
      let cur = Math.atan2(p.vel.z, p.vel.x);
      let direction = null;

      // Base guidance: a live target, or a chaff decoy point written by countermeasures. The decoy
      // is not a real entity — looking it up used to drop guidance and fly the round straight into
      // the ship it was already tracking.
      let guiding = !!(aim && turnRate > 0 && (lureDecoy || decoy || (tgt && tgt.alive)));
      // Fuel: burn for MISSILE_FUEL_S, then the motor dies and the missile coasts (no guidance).
      d.fuelS = (d.fuelS || 0) + dt;
      const motorOn = d.fuelS < (d.seeker ? SEEKER_FUEL_S : MISSILE_FUEL_S);
      if (!motorOn) {
        guiding = false;
        if (d.seeker) { d.turnRate = 0; d.targetId = null; d.guidanceBroken = true; }
      }
      if (guiding && spatial) {
        direction = turnProjectileToward(p.vel, p.pos, aim, MISSILE_SEEKER_CONE,
          turnRate * dt, MISSILE_SEEKER_RANGE);
        guiding = !!direction;
      } else if (guiding) {
        // Seeker line-of-sight: hold the solution only while the target stays in the forward cone
        // and within seeker range. Break line of sight (juke behind it) and it flies straight.
        const dx = aim.x - p.pos.x, dz = aim.z - p.pos.z;
        const diff = wrapAngle(Math.atan2(dz, dx) - cur);
        const inRange = (dx * dx + dz * dz) <= MISSILE_SEEKER_RANGE * MISSILE_SEEKER_RANGE;
        if (Math.abs(diff) > MISSILE_SEEKER_CONE || !inRange) guiding = false;
        else cur = wrapAngle(cur + Math.max(-turnRate * dt, Math.min(turnRate * dt, diff)));
      }
      // A dumb round names its cause: once per player-owned round, the first tick
      // guidance is gone, say why (burnout / cone / range / cloak / decoy) so the
      // juke-and-cloak counterplay the solver authors wrote is readable to the shooter.
      if (!d._guidanceLostEmitted && d.ownerId != null && state && d.ownerId === state.playerId) {
        let lostReason = null;
        if (lureDecoy || decoy) lostReason = (d._cloakSeekerLoss > 0) ? 'cloak' : 'decoy';
        else if (d.diverted) lostReason = 'cloak';
        else if (!motorOn) lostReason = 'burnout';
        else if (!guiding && aim) lostReason = 'cone';
        else if (!guiding && !aim) lostReason = 'range';
        if (lostReason && !guiding && this.bus) {
          specials = true;
          d._guidanceLostEmitted = true;
          this.bus.emit('missile:guidanceLost', {
            missileId: p.id,
            ownerId: d.ownerId,
            targetId: d.targetId != null ? d.targetId : null,
            reason: lostReason,
            tick: Number.isInteger(state.tick) ? state.tick : 0,
          });
        }
      }
      // ramp speed up to the weapon's max projectile speed while the motor burns; after burnout
      // bleed speed gently so the coast reads as a spent, ballistic round.
      let sp = speed;
      if (!motorOn) {
        sp = Math.max(0, sp - MISSILE_COAST_DRAG * dt);
      } else {
        const accel = d.projAccel || 0;
        if (accel > 0) sp = Math.min(speedMax, sp + accel * dt);
        else sp = speedMax;
      }
      if (direction) {
        p.vel.x = direction.x * sp;
        p.vel.y = direction.y * sp;
        p.vel.z = direction.z * sp;
        cur = Math.atan2(direction.z, direction.x);
      } else if (spatial && speed > 0) {
        const coast = sp / speed;
        p.vel.x *= coast;
        p.vel.y = (p.vel.y || 0) * coast;
        p.vel.z *= coast;
      } else {
        p.vel.x = Math.cos(cur) * sp;
        p.vel.z = Math.sin(cur) * sp;
      }
      p.rot = cur;
    }
    return specials;
  },

  // Massline fire control solution for the local player. Returns
  // { target, targetId, angle, tolRad, constrained } when the player's tether is on a live
  // hostile ship/drone, else null. Pure read — never writes state.player.targetId, so Tab
  // selection stays free for throw aiming while the guns own the tethered hostile.
  //
  // GATE: geometry, not rope tension. This used to require phase ∈ {capture, loaded, overload} and
  // bail otherwise — but a TIGHT ORBIT sits inside rest length, so it reports `slack`, so the
  // circular solver written for exactly that case was switched off precisely when the player was
  // performing the signature Massline move. A linear lead against a body on an arc misses
  // systematically, always to the outside. orbitalConstraintState() asks the real question (is it
  // going AROUND me, fast enough for the arc to bend inside a bullet's flight?), and a negative
  // answer now yields a LINEAR solution rather than null — so a straight tow still keeps the guns
  // on the hostile you are holding instead of handing them back to whatever ship is nearest.
  _tetherFireSolution(player, state, projSpeed = null) {
    const target = tetheredGunTarget(state);
    if (!target) return null;
    const tetherPhase = (state.player && state.player.tether && state.player.tether.phase) || 'slack';
    const orbit = orbitalConstraintState(player, target);
    const speed = Number.isFinite(projSpeed) && projSpeed > 0
      ? projSpeed : this._playerProjectileSpeed(player);
    const sol = solveTetherLeadSolution(player, target, speed, { taut: orbit.constrained, stabilized: true });
    const dist = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    return {
      target,
      targetId: target.id,
      angle: sol.angle,
      tolRad: solutionToleranceRad(target.radius, dist),
      constrained: sol.constrained,
      omega: orbit.omega,
      // Reported for receipts only — nothing branches on the rope's tension phase any more.
      taut: tetherPhase === 'capture' || tetherPhase === 'loaded' || tetherPhase === 'overload',
    };
  },

  // Mount-role permission for the authored enemy flags. An `occasional` mount only fires while
  // its deterministic window is open — a hash-seeded phase per mount so a count:2 rack doesn't
  // volley in lockstep — and a `defensiveOnly` mount only answers while a live target is inside
  // its own close envelope (a fraction of the mount's range, so a ship kited at beam range stops
  // cycling flak it could never land). Flag-less mounts and the player's battery return early and
  // keep legacy behavior; cooldown/heat still tick while closed so the first open tick is ready.
  _mountRoleOpen(e, w, def, state, forceTarget = null, fireGate = null) {
    if (w.picketRack) return rackMayLock(state, e, w);
    if (w.occasional !== true && w.defensiveOnly !== true) return true;
    if (w.occasional === true) {
      if (!Number.isFinite(w._occPhase)) {
        const h = this.helpers.hash32(0, String(e.id), String(w.defId || w.id || ''), String(w.slotIndex | 0));
        w._occPhase = (h % (OCCASIONAL_PERIOD_S * 1000)) / 1000;
      }
      const t = ((state && state.simTime) || 0) + w._occPhase;
      if (((t % OCCASIONAL_PERIOD_S) + OCCASIONAL_PERIOD_S) % OCCASIONAL_PERIOD_S >= OCCASIONAL_WINDOW_S) return false;
    }
    if (w.defensiveOnly === true) {
      const tgt = (fireGate && fireGate.target) || forceTarget || this._resolveTarget(e);
      if (!tgt || !tgt.pos || tgt.alive === false) return false;
      const range = (w.range != null ? w.range : def.range) || 0;
      if (!(range > 0)) return false;
      const envelope = range * DEFENSIVE_ENVELOPE_FRAC;
      const dx = tgt.pos.x - e.pos.x, dz = tgt.pos.z - e.pos.z;
      if (dx * dx + dz * dz > envelope * envelope) return false;
    }
    return true;
  },

  // --- fire all weapons on a ship if it is firing this tick ---
  // aimAngle: the world angle to gimbal/turret toward (player mouse aim or NPC lead).
  // forceTarget: an explicit target entity (Massline tether / missile-lock); null = selected target.
  // fireGate: massline tether-lock solution (player only) — fixed mounts withhold
  // off-solution rounds; turrets aim the constrained solution instead of the linear lead.
  _serviceShip(e, firing, isPlayer, dt, state, aimAngle, forceTarget, fireGate = null) {
    const ws = e.data && e.data.weapons;
    if (!ws || !ws.length) return;
    const turned = !isPlayer && this._turned?.has(e);
    if (firing && !isPlayer && (this.helpers?.canStartCombatAction?.(e) === false
        || (!turned && !npcFireTargetVisibleOnPlayerRadar(e, state)))) firing = false;
    // The held-trigger clock: Spin-Up (Hose mounts) and Rapid Fire 3 (every mount) read it.
    // Ship-level because the trigger is ship-level; plain sim data on the ship's
    // own data bag (kickStamp precedent) so save/load and the quiet path agree.
    // Counted before the forced-vent gate below: a vent locks the guns, not the
    // hand — the stream comes back at the ramp the trigger already earned.
    if (isPlayer && (everyGunSpins(state) || pilotHas(state, 'gunner_spin_up'))) {
      const bag = e.data;
      bag.gunnerSpinHeldS = firing ? (bag.gunnerSpinHeldS || 0) + dt : 0;
    }
    if (isPlayer) e.data._triggerHeld = !!firing;
    // Most banks on an idle hull need no service after cooldown. Read
    // combat status, aim and charge only when a mount actually needs them.
    let capLeft, combatRuntime, misfireChance;
    let disabledMounts = 0;
    let liveMounts = 0;
    for (const w of ws) {
      const def = w && this._byId.get(w.defId);
      if (!def) continue;
      if (turned && (!forceTarget || !turncoatGunInRange(e, w, def, forceTarget))) continue;
      // Trigger-up work is limited to ending persistent rays and seeding the
      // occasional rack's saved phase. Beam releases are owned by the sets.
      if (!firing && !def.emergentPrimitive && !(w.occasional === true && !Number.isFinite(w._occPhase))) continue;
      if (capLeft === undefined) {
        capLeft = typeof e.cap === 'number' ? e.cap : e.data.derived?.cap || 0;
        aimAngle ??= e.rot;
        combatRuntime = combatRuntimeOf(state, e);
        // Ionization still affects NPC firing. Player guns never swallow shots.
        misfireChance = firing && !isPlayer ? weaponMisfireChance(combatRuntime, state.tick) : 0;
      }
      if (weaponBankDisabled(w.subsystemId || 'subsystem_weapon', combatRuntime)) {
        disabledMounts += 1;
        if (def.emergentPrimitive) clearEmergentRay(state, e.id);
        continue;
      }
      liveMounts += 1;
      const liveForceTarget = forceTarget && forceTarget.alive !== false && forceTarget.pos ? forceTarget : null;
      const liveFireGate = fireGate && fireGate.target && fireGate.target.alive !== false && fireGate.target.pos
        ? fireGate : null;
      if (!this._mountRoleOpen(e, w, def, state, liveForceTarget, liveFireGate)) {
        // A sustained emergent ray opened by this mount would leak into world.ray forever if the
        // role gate simply skips its service — _serviceEmergent's !firing branch is the only
        // clearer. No authored flagged mount is emergent today; this is insurance against one.
        if (def.emergentPrimitive) clearEmergentRay(state, e.id);
        continue;
      }
      if (def.emergentPrimitive) {
        capLeft = this._serviceEmergent(e, w, def, firing, capLeft, state, aimAngle, misfireChance);
        continue;
      }
      // One law for NPCs: a mount whose `_lockUntil` is in the future does not fire (the vent
      // stamps every mount). Player guns carry no vent lockout any more (Wave B) — a stale
      // `_lockUntil` from an old save must never silence them.
      if (!isPlayer && (state.simTime || 0) < (w._lockUntil || 0)) continue;
      const continuous = w.continuous != null ? w.continuous : def.continuous;
      // DEPLOY verb (SF-10 vector mine): a third fire path alongside projectile + beam. It lobs a
      // deployable that later detonates into a radial impulse; the weapon spends cap/heat here.
      const deploy = (w.tracking || def.tracking) === 'deploy';
      if (continuous) {
        capLeft = this._serviceBeam(e, w, def, firing, capLeft, dt, state, aimAngle, liveForceTarget, liveFireGate, misfireChance);
      } else if (deploy) {
        if (firing) capLeft = this._serviceDeployWeapon(e, w, def, isPlayer, capLeft, state, aimAngle, misfireChance);
      } else if (firing) {
        capLeft = this._serviceProjectileWeapon(e, w, def, isPlayer, capLeft, dt, state, aimAngle, liveForceTarget, liveFireGate, misfireChance);
      }
    }
    // write the drained capacitor back (cap pool is ours to spend; regen is combat's, §0.6 note)
    if (capLeft !== undefined && typeof e.cap === 'number') e.cap = capLeft;
    if (isPlayer && firing && disabledMounts > 0 && liveMounts === 0) this._noteGunsOut();
  },

  // Emergent primitives spend no capacitor and no heat, so they cannot vent-lock or starve
  // the ship's baseline guns. Cycle rate is the only spacing, and it lives on this mount.
  _serviceEmergent(e, w, def, firing, capLeft, state, aimAngle, misfireChance = 0) {
    const aim = Number.isFinite(aimAngle) ? aimAngle : e.rot;
    const sustained = !!(def.continuous || def.emergentPrimitive === 'thermal');
    if (!firing) {
      if (sustained) clearEmergentRay(state, e.id);
      return capLeft;
    }
    if (sustained) {
      if (weaponShotMisfires(state, misfireChance)) {
        clearEmergentRay(state, e.id);
        return capLeft;
      }
      setEmergentRay(state, e, def, aim);
      return capLeft;
    }
    if ((w._cooldown || 0) > 0) return capLeft;
    const rof = w.rof != null ? w.rof : def.rof || 0;
    w._cooldown = armedCooldown(!!state && e.id === state.playerId, rof, 0.2, state);
    if (weaponShotMisfires(state, misfireChance)) return capLeft;
    launchEmergent(state, e, def, aim);
    const origin = this._muzzle ? this._muzzle(e, w, aim) : { x: e.pos.x, z: e.pos.z };
    emitGunFire(this.bus, state, e, w, origin, aim);
    return capLeft;
  },

  // Continuous beam: drain cap/heat while firing, push a transient ray, emit combat:fire/beamStop.
  // Damage application is combat's responsibility (we only mark the ray + spend resources).
  _serviceBeam(e, w, def, firing, capLeft, dt, state, aimAngle, forceTarget = null, fireGate = null, misfireChance = 0) {
    if (!firing) return capLeft;
    const isPlayerBeam = e.id === state.playerId;
    const energyCost = w.energyCost != null ? w.energyCost : def.energyCost || 0; // cap/s
    const heatPerSec = w.heatPerSec != null ? w.heatPerSec : def.heatPerSec || 0;
    const heatMax = w.heatMax != null ? w.heatMax : def.heatMax || Infinity;
    // Wave B: a player beam has no heat and no capacitor requirement — it cuts for as long
    // as the trigger is held. Overclock extends its reach while it runs, read through the one
    // effective-range source. NPC beams keep cap drain + heat + vent, unchanged.
    const range = effectiveBeamRange(state, e, w, def);
    const overheated = !isPlayerBeam && (w._heat || 0) >= heatMax;
    let beamAim = aimAngle;
    const arcadeTarget = fireGate?.target || forceTarget;
    const arcadeAim = arcadeGunTarget(e, arcadeTarget, state);
    const pilotAim = e.id === state.playerId && state.settings?.gameplay?.controlScheme !== 'classic';  // R17: mouse-aimed fire in Standard and Pilot
    let solutionBlocked = false;
    // Hitscan meets the current position, even in a mixed battery.
    const point = arcadeTarget?.pos || (e.id === state.playerId && freeAimPoint(state.input));
    const origin = this._muzzle(e, w, w.intrinsic && point ? bearingFrom(e.pos, point, aimAngle) : aimAngle);
    const twinThermal = def.id === 'wpn_incinerator_m';
    const physics = isPlayerBeam ? this.ctx?.registry?.get('physics') : null;
    // A socket can protrude through cover. Aim from the reachable muzzle,
    // clipping the incinerator's two offset apertures independently below.
    const muzzleFraction = twinThermal ? 1 : (physics?.clipWeaponMuzzle?.(state, e, origin, OPTIC_RAY_RADIUS) ?? 1);
    // The disc's pair runs parallel, one ray each side of the pointer.
    if (point) beamAim = bearingFrom(w.intrinsic ? e.pos : origin, point, aimAngle);
    if (fireGate?.target?.pos && !(isPlayerBeam && state.input?.fire && !state.input?.autoFire)) {
      const bareDir = this._hardpointDir(e, w, beamAim, 0);
      solutionBlocked = !arcadeAim && !pilotAim && def.id !== 'wpn_incinerator_m' && Math.abs(wrapAngle(bareDir - beamAim)) > fireGate.tolRad;
    }
    const canFire = !solutionBlocked && !overheated
      && (isPlayerBeam || capLeft >= energyCost * dt);
    // No empty-capacitor toast here any more: the player beam below cannot starve, and an
    // NPC beam starving is not the player's capacitor to warn about.
    if (!canFire) {
      // Heat already dissipates once in `_tickWeapons`. A second idle pass made beams cool twice
      // as fast as projectile mounts.
      return capLeft;
    }
    if (!isPlayerBeam) {
      capLeft -= energyCost * dt;
      w._heat = (w._heat || 0) + heatPerSec * dt;
      if (w._heat >= heatMax) {
        w._heat = heatMax;
        // SF-2b #6: trip the forced vent here, like the projectile paths do. The vent check in
        // _tickWeapons runs after the next tick's dissipation, which always pulled a clamped beam
        // back under heatMax first, so a beam never vented and held full damage forever.
        this._beginVent(e, state, w);
      }
    }

    // Each paid beam tick is one emission attempt, even for a twin aperture battery.
    if (weaponShotMisfires(state, misfireChance)) return capLeft;

    // A continuous beam still originates from its hardpoint facing and gimbal-assists toward aim.
    const dir = twinThermal ? (Number.isFinite(e.rot) ? e.rot : 0) : (arcadeAim || pilotAim ? beamAim : this._hardpointDir(e, w, beamAim != null ? beamAim : e.rot, 0));
    const opponent = arcadeTarget || (!twinThermal && !isPlayerBeam && this._resolveTarget(e));
    const pitch = twinThermal ? (isAirborne(e) ? e.pitch || 0 : null) : beamPitch(e, origin, opponent, point);
    // RW-01: a siege-class beam pushes its firing hull backward for as long as it holds the beam.
    // Continuous player_maneuver provenance — full strength, braceable through a taut winch line.
    const beamRecoilPerSec = Number(def.recoilImpulsePerSec) || 0;
    if (beamRecoilPerSec > 0) {
      deliverPhysicalImpulseDetailed(state, e,
        { x: -Math.cos(dir) * beamRecoilPerSec * dt, z: -Math.sin(dir) * beamRecoilPerSec * dt },
        { tag: 'weapon_recoil', motionIntent: 'player_maneuver', weaponId: w.defId,
          tick: state.tick, continuous: true, dt },
        { scaleEnvironment: false });
    }
    // Gunner's Drum on a maintained beam: no fifth round to add, so the node pays
    // +20% direct damage while firing (fh2-refvid-02). Same exclusions as the
    // projectile drum: player direct guns only — never utility or retired defs.
    const drumBeamMult = isPlayerBeam && pilotHas(state, 'gunner_drum')
      && !def.retiredInto && !def.emergentPrimitive && !isDirectedUtility(def) ? 1.2 : 1;
    const damage = (w.dmg != null ? w.dmg : def.dmg || 0) * dt
      * swarmWeaponDamageScale(state, e, w.defId) * drumBeamMult
      // A beam has no rate to raise, so Rapid Fire and its wind-up make it burn that much hotter.
      * (isPlayerBeam ? swarmRapidFireScale(state) * playerSpin(e, w, state) : 1);
    // W1: a forged beam hero form (Sunlance) burns wider and hotter through shields.
    const beamForgeTraits = e.id === state.playerId && swarmForgeRecord(state, w.defId)
      ? swarmForgeTraits(w.defId) : null;
    const knockScale = swarmWeaponImpulseScale(state, e, w.defId)
      * (beamForgeTraits ? beamForgeTraits.impulseMult : 1);
    const wForPacket = knockScale !== 1
      ? { ...w, impulsePerHit: (w.impulsePerHit != null ? w.impulsePerHit : def.impulsePerHit || 0) * knockScale }
      : w;
    const damageType = w.damageType || def.damageType || 'energy';
    const beamKey = `${String(e.id)}:${Number.isFinite(w.slotIndex) ? w.slotIndex : 0}`;
    const ownerGeneration = occupantGenerationOf(e);
    if (twinThermal) {
      // A battery spends heat/cap once. Two parallel rays each own half of the advertised DPS
      // and their own independent first-skin contact and release key. Never aim at the mouse.
      // Use the measured forward socket rather than the arbitrary ordinal of the fitted slot.
      // All fitted batteries (including a temporarily disabled one) occupy a stable lane.
      let count = 0, ordinal = 0;
      for (const mount of e.data?.weapons || [w]) {
        if (mount.defId !== 'wpn_incinerator_m') continue;
        if (mount === w) ordinal = count;
        count++;
      }
      const nose = modelTruthSocketWorld(e, 'SOCKET_Weapon_Front') || origin;
      const origins = incineratorBeamOrigins(e, nose, ordinal, count || 1);
      for (let side = 0; side < origins.length; side++) {
        const key = beamKey + ':incinerator:' + String(ownerGeneration ?? 'fixture') + ':' + side;
        const phase = this._beamFiringPrev.has(key) ? 'update' : 'begin';
        this._beamFiring.add(key);
        let twinMeta = this._beamActiveMeta.get(key);
        if (!twinMeta) {
          twinMeta = {
            beamKey: key, ownerId: e.id, ownerGeneration, weaponId: w.defId, hardpointIdx: w.slotIndex,
          };
          this._beamActiveMeta.set(key, twinMeta);
        }
        if (phase === 'begin') {
          twinMeta.beamBurst = this._beamBurstSequence = (this._beamBurstSequence || 0) + 1;
        }
        const from = flightSocket(e, origins[side]);
        const rayRadius = 0.45;
        physics?.clipWeaponMuzzle?.(state, e, from, rayRadius);
        const endpoint = beamTip(from, dir, range, pitch);
        if (state.combat && Array.isArray(state.combat.beams)) state.combat.beams.push({
          ownerId: e.id, sourceLife: ownerGeneration, sourceTeam: e.team, factionId: e.factionId,
          weaponId: w.defId, from, to: endpoint, dmgType: damageType, dpsThisTick: damage / 2,
          damagePacket: beamDamagePacket(wForPacket, def, damage / 2, damageType, dt),
          beamKey: key, beamBurst: twinMeta.beamBurst, twinThermal: true, hardpointIdx: w.slotIndex, dir, range, phase,
          rayRadius,
          ...(pitch == null ? null : { sourceLocalY: from.y - (e.pos.y || 0) }),
          sourceLocalForward: (from.x - e.pos.x) * Math.cos(dir) + (from.z - e.pos.z) * Math.sin(dir),
          sourceLocalSide: -(from.x - e.pos.x) * Math.sin(dir) + (from.z - e.pos.z) * Math.cos(dir),
        });
      }
      // Combat publishes each final ray on the existing fire channel after resolving cover.
      return capLeft;
    }
    const to = beamTip(origin, dir, range, pitch);
    this._beamFiring.add(beamKey);
    let beamMeta = this._beamActiveMeta.get(beamKey);
    const replacedLife = beamMeta && beamMeta.ownerGeneration !== ownerGeneration;
    if (replacedLife) {
      this.bus.emit('combat:beamStop', {
        ...beamMeta, tick: state.tick, continuous: true, phase: 'end', ownerStillFiring: false,
      });
      beamMeta.ownerGeneration = ownerGeneration;
      beamMeta.weaponId = w.defId;
    }
    const phase = !replacedLife && this._beamFiringPrev.has(beamKey) ? 'update' : 'begin';
    if (!beamMeta) {
      beamMeta = {
        beamKey,
        ownerId: e.id,
        ownerGeneration,
        weaponId: w.defId,
        hardpointIdx: w.slotIndex,
        // §24: one mount-hold is ONE optic "shot" — a diamond throws its ring on the first
        // contact tick and every later tick of the same burst meets the spent/dark cell
        // (and the family book's visited mark). A fresh burst draws a fresh family.
        opticFamilyId: `optic:beam:${beamKey}:${(this._opticBeamSeq = (this._opticBeamSeq || 0) + 1)}`,
      };
      this._beamActiveMeta.set(beamKey, beamMeta);
    }
    if (phase === 'begin') {
      // A replaceable packet can skip the empty interval between two holds.
      // This presentation token is independent of the optic damage family.
      beamMeta.beamBurst = this._beamBurstSequence = (this._beamBurstSequence || 0) + 1;
    }
    if (state.combat && Array.isArray(state.combat.beams)) {
      const beamPacket = beamDamagePacket(wForPacket, def, damage, damageType, dt);
      if (beamForgeTraits && beamForgeTraits.shieldBurnBonus > 0) {
        beamPacket.shieldMult = 1 + beamForgeTraits.shieldBurnBonus;
      }
      state.combat.beams.push({
        ownerId: e.id, sourceLife: occupantGenerationOf(e), sourceTeam: e.team, factionId: e.factionId, weaponId: w.defId,
        from: pitch == null ? { x: origin.x, z: origin.z } : { x: origin.x, y: origin.y || 0, z: origin.z }, to,
        dmgType: damageType,
        dpsThisTick: damage,
        damagePacket: beamPacket,
        beamKey, beamBurst: beamMeta.beamBurst, hardpointIdx: w.slotIndex, muzzleFraction,
        opticFamilyId: beamMeta.opticFamilyId,
        ...(beamForgeTraits && beamForgeTraits.forgedStyle ? {
          forgedStyle: beamForgeTraits.forgedStyle,
          beamWidthMult: beamForgeTraits.beamWidthMult,
        } : null),
      });
    }
    armFirePayloadSnapshot(this.bus);
    const bp = acquireFireBeamEmitPayload();
    bp.ownerId = e.id;
    bp.ownerGeneration = ownerGeneration;
    bp.tick = state.tick;
    bp.weaponId = w.defId;
    bp.hardpointIdx = w.slotIndex;
    bp.origin = origin;
    // from/origin alias the same fresh literal exactly like the retired object
    // literal did — consumers that compare the two refs still see identity.
    bp.from = origin;
    bp.to = to;
    bp.dir = dir;
    bp.range = range;
    bp.damageType = damageType;
    bp.beamKey = beamKey;
    bp.beamBurst = beamMeta.beamBurst;
    bp.continuous = true;
    bp.muzzleFraction = muzzleFraction;
    bp.forgedStyle = beamForgeTraits?.forgedStyle ?? null;
    bp.beamWidthMult = beamForgeTraits?.beamWidthMult ?? 1;
    bp.phase = phase;
    try {
      this.bus.emit('combat:fire', bp);
    } finally {
      _fireBeamEmitDepth -= 1;
    }
    return capLeft;
  },

  _emitStoppedBeams(state = this.state) {
    for (const beamKey of this._beamFiringPrev) {
      if (this._beamFiring.has(beamKey)) continue;
      const meta = this._beamActiveMeta.get(beamKey);
      if (meta) {
        let ownerStillFiring = false;
        for (const activeKey of this._beamFiring) {
          const active = this._beamActiveMeta.get(activeKey);
          if (active && active.ownerId === meta.ownerId && active.ownerGeneration === meta.ownerGeneration) {
            ownerStillFiring = true;
            break;
          }
        }
        this.bus.emit('combat:beamStop', { ...meta, tick: state?.tick, continuous: true, phase: 'end', ownerStillFiring });
        this._beamActiveMeta.delete(beamKey);
        const book = this._opticFamilies?.get(meta.opticFamilyId);
        if (book) {
          book.beamHeld = false;
          releaseIdleOpticBook(this, book);
        }
      }
    }
  },

  /**
   * One capacitor line for the whole ship, per trigger hold. A passed energy check must not
   * re-arm it — the next mount, or the next round of the same hold, would speak again.
   * Cruise forces `firing` false while the button is still down. Only a real release
   * (`state.input.fire` clear) drops the latch, including on the quiet idle skip.
   */
  _noteCapacitorEmpty() {
    if (this._playerCapEmptyTold) return;
    this._playerCapEmptyTold = true;
    if (this.bus) this.bus.emit('toast', { text: 'Ordnance recharging — keep firing', channel: 'combat', kind: 'warn', ttl: 1.4 });
  },

  _noteGunsOut() {
    if (this._playerGunsOutTold) return;
    this._playerGunsOutTold = true;
    if (this.bus) this.bus.emit('toast', { text: 'Guns out — the battery is dark', kind: 'warn', ttl: 1.6 });
  },

  _releasePlayerOrdnanceNotices(player) {
    this._playerCapEmptyTold = false;
    this._playerGunsOutTold = false;
    const ws = player && player.data && player.data.weapons;
    if (!ws) return;
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (w) w._mineBankTold = false;
    }
  },

  // Projectile weapon: gate on cooldown/cap/heat (+lock/+arc), spawn a projectile, emit combat:fire.
  _serviceProjectileWeapon(e, w, def, isPlayer, capLeft, dt, state, aimAngle, forceTarget, fireGate = null, misfireChance = 0) {
    const pilotAim = isPlayer && state.settings?.gameplay?.controlScheme !== 'classic';  // R17: mouse-aimed fire in Standard and Pilot
    const tracking = w.tracking || def.tracking || 'fixed';
    const isMissile = tracking === 'homing';
    const isTurret = (w.facing === 'turret') || (tracking === 'auto_turret');
    // CW-WPN item 4: step the cradle before the cooldown gate. A battery must traverse on every
    // firing tick, not one step per released round, or its real slew would read as a slow crab.
    let turretSolution = null, tgt = null;
    const npcTurret = isTurret && !isMissile && !isPlayer;
    if (npcTurret) {
      tgt = forceTarget || this._resolveTarget(e);
      turretSolution = tgt?.pos ? this._arcadeMountAngle(e, w, tgt,
        effectiveProjectileSpeed(state, e, w, def, { fallback: 1 })) : e.rot;
      this._stepTurretBearing(e, w, def, turretSolution, dt);
    }
    // At 60 Hz an NPC gun gets ten steps between shots, a Picket pair fifteen.
    // Ignore subtraction residue without borrowing a real tick.
    const tolerance = def.coneHalfAngleDeg > 0 || w.picketRack || (!isPlayer && !isMissile) ? 1e-9 : 0;
    if ((w._cooldown || 0) > tolerance) return capLeft;
    if (this._releaseMomentumSinkIfReady(e, w, def, state, misfireChance)) return capLeft;

    const energyCost = w.energyCost != null ? w.energyCost : def.energyCost || 0;
    // Prefer instance heat when authored (ships.makeWeaponRuntime copies heatPerShot → heat).
    // Treat heatMax as inactive when there is no positive heat cost so default heatMax:100 on
    // non-heat weapons cannot invent a false lockout path. Heat speaks before an empty capacitor:
    // a cooked gun cannot fire even after the cap recovers.
    const heatPerShot = Number.isFinite(w.heat) && w.heat > 0 ? w.heat
      : Number.isFinite(def.heatPerShot) ? def.heatPerShot : 0;
    const heatMaxRaw = w.heatMax != null ? w.heatMax : (def.heatMax != null ? def.heatMax : Infinity);
    const heatMax = heatPerShot > 0 && Number.isFinite(heatMaxRaw) && heatMaxRaw > 0 ? heatMaxRaw : Infinity;
    // Wave B: player guns have no heat gate, and ordinary direct-fire player guns (plus the
    // directed-utility shots fh2-refvid-01 gives the same resource rule) have no capacitor
    // gate — the trigger fires at the mount's cadence, period. Guided ordnance, launchers and
    // the mortar/debris-orbit specials keep their lock + capacitor identity (below); NPC guns
    // keep both gates, unchanged.
    const paysEnergyCost = !isPlayer || playerProjectilePaysEnergyCost(def, w, isMissile);
    if (!isPlayer && (w._heat || 0) >= heatMax) {
      return capLeft;            // overheated (NPC only)
    }
    // An unaddressed rack is idle. Only report recharge when a player
    // missile actually has a valid, in-range lock and could otherwise fly.
    const shortOfCharge = paysEnergyCost && capLeft < energyCost;
    if (shortOfCharge && !(isPlayer && isMissile)) {
      if (isPlayer && energyCost > 0) this._noteCapacitorEmpty();
      return capLeft;
    }

    // Solve from the socket once. The ship-level gate already classified the
    // orbit; a second hull-centre prediction was discarded before firing.
    const mountGate = !isMissile && fireGate?.target ? fireGate : null;
    const pointer = isPlayer && !isMissile && !forceTarget && !mountGate && freeAimPoint(state.input);
    // Fitted guns have a fixed socket independent of aim. Resolve its clearance
    // once, before convergence, and share that origin with every root and the flash.
    const fitted = w.picketRack ? rackMuzzle(e, w, state.tick)
      : isPlayer && !isMissile && !w.intrinsic && !(def.coneHalfAngleDeg > 0)
      ? this._muzzle(e, w, aimAngle) : null;
    const muzzleFraction = fitted
      ? this.ctx?.registry?.get('physics')?.clipWeaponMuzzle?.(state, e, fitted, modelTruthBoltRadius(e)) ?? 1
      : 1;
    const needsLead = mountGate || (!isMissile && !pointer && !npcTurret && (isTurret || forceTarget));
    const mountProjSpeed = needsLead ? effectiveProjectileSpeed(state, e, w, def, { fallback: 1 }) : 0;
    const muzzleAngle = mountGate && solveTetherLeadSolution(
      { pos: fitted || this._muzzle(e, w, 0), vel: e.vel }, mountGate.target, mountProjSpeed,
      { taut: !!mountGate.constrained, stabilized: true },
    ).angle;
    if (!npcTurret && (isMissile || isTurret) && !pointer) tgt = forceTarget || this._resolveTarget(e);
    // Player turret with no selected target: synthesize a point-target along the aim direction at
    // weapon range so manual LMB still fires the turret toward the cursor (a fixed gun would gimbal
    // there; a turret should too). Missiles still require a real lockable target.
    if (!tgt && !pointer && isTurret && isPlayer && !isMissile) {
      const r = (w.range != null ? w.range : def.range || 600);
      tgt = { pos: { x: e.pos.x + Math.cos(aimAngle) * r, z: e.pos.z + Math.sin(aimAngle) * r }, vel: { x: 0, z: 0 } };
    }

    const arcadeTarget = fireGate?.target || forceTarget;
    const arcadeAim = isPlayer && !isMissile && arcadeGunTarget(e, arcadeTarget, state);
    let dir;
    if (isMissile) {
      // Missiles require a lock before launch.
      const combat = e.data && e.data.combat;
      const locked = combat && tgt && combat.lockTarget === tgt.id && (combat.lockProgress || 0) >= 1
        && (combat.lockTargetGeneration == null || combat.lockTargetGeneration === targetIdentityGeneration(tgt));
      if (!tgt || !locked || (w.picketRack && !rackMayFire(state, w))) return capLeft;
      const range = w.range != null ? w.range : def.range;
      if (Number.isFinite(range)) {
        const dx = tgt.pos.x - e.pos.x, dz = tgt.pos.z - e.pos.z;
        const dy = (tgt.pos.y || 0) - (e.pos.y || 0);
        if (range < 0 || dx * dx + dz * dz + dy * dy > range * range) return capLeft;
      }
      if (shortOfCharge) {
        this._noteCapacitorEmpty();
        return capLeft;
      }
      dir = Math.atan2(tgt.pos.z - e.pos.z, tgt.pos.x - e.pos.x);
    } else if (isTurret) {
      if (!tgt && !pointer) return capLeft;
      // Tether-lock (massline2.fireControl): the constrained solution replaces the linear lead
      // when the turret is engaging the tethered hostile — one solver everywhere it matters.
      const aim = (mountGate && tgt && tgt.id != null && String(tgt.id) === String(mountGate.targetId))
        ? muzzleAngle
        : pointer ? bearingFrom(w.intrinsic ? e.pos : fitted || this._muzzle(e, w, aimAngle), pointer, aimAngle)
          : turretSolution ?? this._arcadeMountAngle(e, w, tgt, mountProjSpeed, fitted);
      const arc = w.gimbalArc != null ? w.gimbalArc : (def.turretArcDeg ? def.turretArcDeg * RAD : Math.PI);
      // turret arc is measured about the hull centre; outside it the mount can't bear.
      const outsideArc = !arcadeAim && Math.abs(wrapAngle(aim - e.rot)) > arc / 2;
      const manual = isPlayer && state.input?.fire && !state.input?.autoFire;
      if (outsideArc && !manual) return capLeft;
      // CW-WPN item 4: an NPC battery fires only once its cradle is on the solution. A knife-range
      // orbit the traverse cannot follow keeps the barrel off the aim and the gun silent — the
      // "mosquito" answer. Spread is read once and widened into the tolerance so the gate and the
      // round agree; the released round leaves along the barrel, not along a snapped ideal line.
      const spreadDeg = gunnerSpreadDeg(e, def, isPlayer, state, tgt);
      if (!isPlayer && turretSolution != null) {
        const tol = Math.max(TURRET_ON_SOLUTION_RAD, spreadDeg * RAD);
        if (Math.abs(wrapAngle(w._turretAngle - turretSolution)) > tol) return capLeft;
        dir = w._turretAngle + (spreadDeg ? this._spread(spreadDeg) : 0);
      } else {
        dir = outsideArc ? e.rot + Math.sign(wrapAngle(aim - e.rot)) * arc / 2 : aim;
      }
    } else {
      // Tether-lock solution gate (massline2.fireControl, player only): withhold the round unless
      // the barrel — after gimbal clamp, before spread — can actually lie on the solution this
      // frame. Cooldown/cap are NOT spent on withheld frames, so held fire "tracks" and every
      // released round is a hit candidate. Tolerance is the target-size-honest solution window
      // widened to at least the mount's own spread (a gate tighter than the spread would starve
      // fire without improving hits).
      // OVH-01c3 gunner_steady_hands — the player's barrel spread collapses while the
      // ship is actually moving (> 20 % of governed cruise). One read feeds the withhold
      // gate, the gimbal cone and the pilot scheme so gate and round can never disagree.
      const opponent = isPlayer ? null : (arcadeTarget || this._resolveTarget(e));
      const spreadDeg = gunnerSpreadDeg(e, def, isPlayer, state, opponent);
      if (opponent && (isAirborne(opponent) || isAirborne(e))) tgt = opponent;
      if (mountGate && !arcadeAim && !pilotAim && !(isPlayer && state.input?.fire && !state.input?.autoFire)) {
        const spreadRad = spreadDeg * RAD;
        const gateTol = Math.max(mountGate.tolRad, spreadRad + 0.5 * RAD);
        const bareDir = this._hardpointDir(e, w, muzzleAngle, 0);
        if (Math.abs(wrapAngle(bareDir - muzzleAngle)) > gateTol) return capLeft;
      }
      // FIXED mount: base direction = nose + hardpoint facing offset, then gimbal-assist toward the
      // aim direction within the mount's gimbal arc. Spread is layered on last. This is the
      // Freelancer feel — front guns track the cursor up to a cone, then fire straight.
      let fixedAim = mountGate ? muzzleAngle : (aimAngle != null ? aimAngle : e.rot);
      if (!mountGate && forceTarget && forceTarget.pos) {
        // A target-bound round leaves the real muzzle, not the hull centre. Use the same bounded
        // muzzle + launch-model solve for NPC shots so hardpoint offsets do not move the physical
        // line off an intercept. Player-directed fixed fire still follows its manual aim below.
        fixedAim = this._arcadeMountAngle(e, w, forceTarget, mountProjSpeed, fitted);
      } else if (tgt) {
        fixedAim = this._arcadeMountAngle(e, w, tgt,
          effectiveProjectileSpeed(state, e, w, def, { fallback: 1 }), fitted);
      } else if (pointer) {
        // The ship-centre bearing is parallel to the cursor ray only for a
        // centred mount. Converge each socket on the actual combat-plane point.
        fixedAim = bearingFrom(fitted || this._muzzle(e, w, fixedAim), pointer, fixedAim);
      }
      // G trades manual barrel alignment for independent dodging. Use the same physical shot
      // model, but no cone clamp or random aim error on this explicit hostile solution.
      dir = arcadeAim
        ? fixedAim
        // Pilot means keyboard flight plus independent mouse fire. Keep the physical muzzle,
        // projectile travel and spread; only the obsolete nose-cone restriction is removed.
        : pilotAim || this._turned?.has(e) ? fixedAim + (spreadDeg ? this._spread(spreadDeg) : 0)
          : this._hardpointDir(e, w, fixedAim, spreadDeg);
    }

    const spec = this._attackSpecFor(w, def, state, e);
    const heatScale = spec && spec.costs && Number.isFinite(spec.costs.heatScale) ? spec.costs.heatScale : 1;
    const heatCost = heatPerShot * heatScale * (isPlayer ? 0 : 1);

    // --- commit: spend cap + heat (NPC / cost-paying player specials), set cooldown ---
    // Free player guns spend neither (Wave B): no capacitor drain to starve powers, no heat
    // to accumulate. Guided/deployment/special-field player weapons still pay their cost.
    if (paysEnergyCost) capLeft -= energyCost;
    if (heatCost) {
      // The final accepted shot visibly pegs the gauge and explicitly starts the vent. The old
      // pre-fire `nextHeat > max` rejection silently ate trigger pulls just below the threshold,
      // while pre-service cooling could keep the separate vent detector from ever seeing 100%.
      w._heat = Math.min(heatMax, (w._heat || 0) + heatCost);
      if (w._heat >= heatMax) this._beginVent(e, state, w);
    }
    const rof = w.rof != null ? w.rof : def.rof || 0;
    const directGun = isPlayer && !paysEnergyCost;
    const interval = directGun ? playerShotInterval(e, w, def, state) : armedCooldown(isPlayer, rof, 0.1, state);
    if (directGun) w._shotInterval = interval;
    w._cooldown = w.picketRack ? spendCell(w, state.tick, interval) : interval;
    if (isPlayer && w._shotCarry) {
      if (!paysEnergyCost) w._cooldown = Math.max(0, interval - Math.min(dt, w._shotCarry));
      w._shotCarry = 0;
    }

    // Both cells in a Picket volley may use the same continuous lock.
    if (isMissile && e.data.combat && !(w.secondCellAt > state.tick)) e.data.combat.lockProgress = 0;

    // A misfire spends the attempted shot's normal resources and cadence. It cannot retry
    // on the next tick merely because no projectile left the barrel.
    if (weaponShotMisfires(state, misfireChance)) return capLeft;

    if (def.coneHalfAngleDeg > 0) this._emitWeaponCone(e, w, def, dir, state);
    else this._emitProjectileVolley(e, w, def, dir, arcadeTarget || (tgt?.id != null ? tgt : null), isMissile, state, spec, fitted);

    // RW-01: heavy single shots answer on the shooter. Full strength (player_maneuver provenance
    // bypasses the external-impulse nudge scale); a taut winch brace against a massive anchor
    // routes the along-line component into line load instead of hull velocity.
    const recoilImpulse = Number((isPlayer ? def : npcWeaponDef(def)).recoilImpulse) || 0;
    if (recoilImpulse > 0) {
      deliverPhysicalImpulseDetailed(state, e,
        { x: -Math.cos(dir) * recoilImpulse, z: -Math.sin(dir) * recoilImpulse },
        { tag: 'weapon_recoil', motionIntent: 'player_maneuver', weaponId: w.defId, tick: state.tick },
        { scaleEnvironment: false });
    }

    const origin = fitted || this._muzzle(e, w, dir);
    const extraBolts = spec?.emitter?.laneWu > 0 && !(def.coneHalfAngleDeg > 0) ? spec.emitter.rootCount - 1 : 0;
    const layers = isPlayer && extraBolts > 0 && state.run?.ruleset === 'swarm'
      ? Math.min(extraBolts, swarmRunRank(state.run, SWARM_RANK_SHOT_ID)) : 0;
    emitGunFire(this.bus, state, e, w, origin, dir, muzzleFraction, layers);
    return capLeft;
  },

  _emitWeaponCone(e, w, def, dir, state) {
    const origin = this._muzzle(e, w, dir);
    const range = w.range != null ? w.range : def.range;
    const bodies = queryPhysicalBodies(state, origin, range, this.helpers,
      this._coneQueryScratch || (this._coneQueryScratch = []), {
        excludeId: e.id,
        collisionRadii: true,
        // Resting field rocks can receive heat without first waking their physics body.
        alsoEligible: (body) => body?.alive !== false && body?.type === 'asteroid' && body.physicsBody !== false,
        contains: (body) => body.type !== 'projectile'
          && weaponConeContainsBody(origin, dir, range, def.coneHalfAngleDeg, body),
      });
    if (bodies.length > 1) {
      if (bodies.every(numericBodyId)) bodies.sort(numericBodyOrder);
      else {
        // Authored Adventure bodies can mix named and numeric IDs.
        const keys = this._coneIds || (this._coneIds = new Map());
        for (const body of bodies) keys.set(body.id, String(body.id));
        bodies.sort((a, b) => {
          if (numericBodyId(a) && numericBodyId(b)) return numericBodyOrder(a, b);
          const left = keys.get(a.id), right = keys.get(b.id);
          return left < right ? -1 : left > right ? 1 : 0;
        });
        keys.clear();
      }
    }
    const kernel = getCombatKernel(this.ctx);
    // Gunner's Drum on a continuous flame cone: +20% direct damage while firing,
    // same player-direct exclusions as the beam (fh2-refvid-02). Status stacks
    // per discharge are untouched — only the damage number grows.
    const drumConeMult = e.id === state.playerId && pilotHas(state, 'gunner_drum')
      && !def.retiredInto && !def.emergentPrimitive && !isDirectedUtility(def) ? 1.2 : 1;
    const damage = (w.dmg != null ? w.dmg : def.dmg)
      * swarmWeaponDamageScale(state, e, w.defId) * drumConeMult;
    this.helpers?.pack?.strike({ pos: origin, radius: range, dir: { x: Math.cos(dir), z: Math.sin(dir) },
      halfAngleDeg: def.coneHalfAngleDeg, damage, ownerId: e.id });
    const knockScale = swarmWeaponImpulseScale(state, e, w.defId);
    const packetView = knockScale !== 1
      ? { ...w, impulsePerHit: (w.impulsePerHit ?? def.impulsePerHit) * knockScale } : w;
    for (const body of bodies) {
      const dx = body.pos.x - origin.x, dz = body.pos.z - origin.z;
      const distance = Math.hypot(dx, dz) || 1;
      const radius = Math.max(0, Number(body.physicsBody?.radius ?? body.radius) || 0);
      const point = { x: body.pos.x - dx / distance * radius, z: body.pos.z - dz / distance * radius };
      const packet = buildWeaponDamagePacket(packetView, def, damage, w.damageType || def.damageType, point);
      packet.hit.approach = { x: dx / distance, z: dz / distance };
      // Loose bodies can carry fire too. This narrowly opts this cone into the existing
      // environment route; invulnerability and friendly-fire admission remain authoritative.
      if (isEnvironmentalBody(body)) packet.flags = { ...packet.flags, allowAnyTarget: true };
      kernel.routeDamage({ attackerId: e.id, targetId: body.id,
        targetGeneration: occupantGenerationOf(body), packet,
        origin: { kind: 'weapon', weaponId: w.defId, sourceEntityId: e.id } });
    }
  },

  _releaseMomentumSinkIfReady(e, w, def, state, misfireChance = 0) {
    if (!isMomentumSinkWeapon(w, def)) return false;
    const plant = e && e.data && e.data.momentumSinkPlant;
    if (!plant || !plant.active) return false;
    if (!(plant.storedReceding > MOMENTUM_SINK_BUNGEE.deadbandSpeed)) return false;
    if (weaponShotMisfires(state, misfireChance)) {
      const rof = w.rof != null ? w.rof : def.rof || 0;
      w._cooldown = armedCooldown(!!state && e.id === state.playerId, rof, 0.1, state);
      return true;
    }
    const stored = plant.storedReceding;
    if (!queueMomentumSinkRelease(e, plant, this._momentumSinkImpulse, state)) return false;
    const rof = w.rof != null ? w.rof : def.rof || 0;
    w._cooldown = armedCooldown(!!state && e.id === state.playerId, rof, 0.1, state);
    if (this.bus) {
      this.bus.emit('weapons:momentumSinkReleased', {
        ownerId: e.id,
        weaponId: MOMENTUM_SINK_WEAPON_ID,
        storedReceding: stored,
      });
    }
    return true;
  },

  _attackSpecFor(w, def, state, entity) {
    if (!this._attackSpecCache) this._attackSpecCache = new Map();
    if (!this._attackMetrics) this._attackMetrics = emptyAttackMetrics();
    const stacks = collectAttackModifiers(state, entity, def || w);
    // A fixed-count fan never gains a bolt from Shot. Drop the whole trait
    // before compilation so it grants neither parallel lanes nor extra procs.
    if (def?.volley?.count > 1 && stacks.length) {
      const shot = stacks.findIndex(([id]) => id === 'mod_twin_mount');
      if (shot >= 0) stacks.splice(shot, 1);
    }
    // The player's forge and the live Rope can both grant pierce.
    const forgeDefId = w && w.defId || (def && def.id);
    const isPlayerGun = !!(entity && entity.id === (state && state.playerId));
    const livePierce = isPlayerGun ? swarmWeaponPierceRank(state, entity, forgeDefId) : 0;
    // W1: a forged hero form carries its bespoke traits into the compile — extra bounces
    // ride the ordinary bank-shot trait stack; speed and impulse scale the weapon view.
    const forgeTraits = isPlayerGun && swarmForgeRecord(state, forgeDefId)
      ? swarmForgeTraits(forgeDefId) : null;
    if (livePierce > 0) stacks.push(['mod_piercing_core', livePierce]);
    if (forgeTraits?.extraBounces > 0) stacks.push(['mod_bank_shot', forgeTraits.extraBounces]);
    let key = (def?.id || w.defId) + (forgeTraits ? '|forged|' : '|plain|');
    for (let i = 0; i < stacks.length; i++) {
      const row = stacks[i];
      key += (i ? ',' : '') + row[0] + ':' + row[1];
    }
    let compiled = this._attackSpecCache.get(key);
    if (compiled) {
      this._attackMetrics.cacheHits += 1;
      return armoryVolleySpecView(compiled, def);
    }
    const mergedView = mergeWeaponView(w, def);
    if (forgeTraits && mergedView) {
      if (forgeTraits.speedMult !== 1 && Number.isFinite(mergedView.projSpeed)) {
        mergedView.projSpeed *= forgeTraits.speedMult;
      }
      if (forgeTraits.impulseMult !== 1 && Number.isFinite(mergedView.impulsePerHit)) {
        mergedView.impulsePerHit *= forgeTraits.impulseMult;
      }
    }
    // The full live rank is already in the cache key above. Orbital Saw's
    // eight passes would otherwise be normalized down to Pierce III.
    compiled = compileAttackSpec({ weapon: mergedView, modifiers: stacks, pierceFloor: livePierce });
    this._attackSpecCache.set(key, compiled);
    this._attackMetrics.specsCompiled += 1;
    return armoryVolleySpecView(compiled, def);
  },

  _emitProjectileVolley(e, w, def, dir, tgt, isMissile, state, spec, fitted = null) {
    // Gunner's Drum (pilot node `gunner_drum`, id unchanged for saves; the old double-heat-bar
    // died with player heat): every fifth successful discharge from this mount emits ONE
    // additional projectile duplicating the central root — never the whole volley again.
    // Player projectile guns only: missiles keep their own verb, cones never reach this path,
    // and emergent primitives launch outside it.
    const drumOwned = !!e && !!state && e.id === state.playerId && pilotHas(state, 'gunner_drum')
      && !playerProjectilePaysEnergyCost(def, w, isMissile)
      && !def.retiredInto && !def.emergentPrimitive && !isDirectedUtility(def);
    const playerBolt = e.id === state.playerId && !isMissile;
    const drumfire = playerBolt && swarmRunOwnsLegendary(state, 'echo');
    const hotStreak = playerBolt && swarmHotStreakLive(state);
    if (!spec || (!drumfire && !hotStreak && !attackSpecNeedsRuntime(spec))) {
      const spawnOpts = spec && attackSpecHasLiveHit(spec) ? { spec, muzzle: fitted } : fitted ? { muzzle: fitted } : undefined;
      this._spawnProjectile(e, w, def, dir, tgt, isMissile, state, spawnOpts);
      if (drumOwned) {
        w._drumShots = (w._drumShots || 0) + 1;
        if (w._drumShots % 5 === 0) this._spawnProjectile(e, w, def, dir, tgt, isMissile, state, spawnOpts);
      }
      return;
    }
    if (!this._attackMetrics) this._attackMetrics = emptyAttackMetrics();
    const tick = state && Number.isInteger(state.tick) ? state.tick : 0;
    const lineage = createLineage({
      state, spec,
      sourceEntityId: e.id,
      sourceWeaponSlot: Number.isInteger(w.slotIndex) ? w.slotIndex : 0,
      createdTick: tick,
    });
    const roots = emitProjectileRoots(spec, lineage);
    const suppressed = lineage.budget.suppressed;
    const parallel = spec.emitter?.laneWu > 0 && roots.length > 1;
    const hailstorm = parallel && playerBolt && sweepVolley(state, e, roots);
    const muzzle = fitted || (parallel || drumfire ? this._muzzle(e, w, dir) : null);
    if (parallel) {
      const count = roots.length;
      this.ctx?.registry?.get('physics')?.clipParallelVolley?.(
        state, e, muzzle, dir, modelTruthBoltRadius(e), roots);
      this._attackMetrics.rootsSuppressed += count - roots.length;
    }
    const payloadScale = spec.costs && Number.isFinite(spec.costs.payloadScale) ? spec.costs.payloadScale : 1;
    const record = compactLineageRecord(lineage);
    this._attackMetrics.volleys += 1;
    this._attackMetrics.rootsEmitted += roots.length;
    this._attackMetrics.rootsSuppressed += suppressed;
    // SEED-SW-19 (swarmSeekers): a missile volley deals its roots across the hostile field —
    // the locked target first, then the remaining candidates in id order, so each small
    // missile leaves tracking a distinct hull when the room offers enough of them.
    let seekTargets = null;
    if (def && def.swarmSeekers === true && isMissile && roots.length > 0) {
      const scratch = this._attackQueryScratch || (this._attackQueryScratch = []);
      const range = w.range != null ? w.range : def.range || 600;
      const candidates = collectAttackCandidates(state, e.pos, range, scratch, e.id, e.team);
      // Candidate records belong to this volley. Preserve the old lexical
      // order (10 before 2), including the primary lock in the first seat.
      const seen = this._seekerIds || (this._seekerIds = new Set());
      seen.clear();
      if (tgt?.id != null) seen.add(tgt.id);
      for (const c of candidates) c.seekKey = String(c.id);
      candidates.sort(seekerOrder);
      for (const c of candidates) seen.add(c.id);
      if (e.id === state.playerId) for (const r of lightGrabOf(state)?.hostiles(e.pos.x, e.pos.z, range, roots.length) || []) seen.add(r.id);
      if (seen.size) seekTargets = Array.from(seen);
    }
    // Count the accepted discharge once, after clipping. Drumfire pays for
    // twelve extra roots. They share this volley's limits on further effects.
    let ring = 0;
    if (drumfire && roots.length) {
      w._echoShots = (w._echoShots || 0) + 1;
      if (w._echoShots % 5 === 0) {
        ring = Math.min(12, Math.max(0, lineage.budget.constraints.activeFamilyCap - lineage.budget.familySize));
        lineage.budget.familySize += ring;
        this._attackMetrics.rootsEmitted += ring;
      }
    }
    // Drum reserves its single bonus seat up front on the discharge that earns it (peeked from
    // the per-mount counter; the counter itself advances once, after the volley below).
    const drumExtra = drumOwned && roots.length > 0 && ((w._drumShots || 0) + 1) % 5 === 0 ? 1 : 0;
    if (roots.length + ring + drumExtra > 0) {
      reserveProjectileCapacity(state, roots.length + ring + drumExtra, e);
    }
    // A second bolt hitting the same hull is a new strike, even in a tight
    // fan. Keep each flight's history and allowances under the one budget.
    let first = true;
    let drumRoot = null;
    let drumSpawnOpts = null;
    let drumOffAbs = Infinity;
    let drumLatAbs = Infinity;
    for (const root of roots) {
      const spawnOpts = {
        muzzle, hotStreak, hailstorm, laneDir: dir,
        payloadScale,
        attackRuntime: record,
        spec,
        liveRuntime: first ? lineage : siblingPath(lineage),
      };
      first = false;
      if (seekTargets) {
        spawnOpts.seekTargetId = seekTargets[root.index % seekTargets.length];
      }
      spawnOpts.lateralWu = root.lateralWu || 0;
      this._spawnProjectile(e, w, def, dir + root.offsetRad, tgt, isMissile, state, spawnOpts);
      if (!drumExtra) continue;
      // Only an earned bonus needs the central root. Break ties by lane, then index.
      const offAbs = Math.abs(root.offsetRad || 0);
      const latAbs = Math.abs(root.lateralWu || 0);
      const rootIndex = Number.isInteger(root.index) ? root.index : 0;
      const drumIndex = drumRoot && Number.isInteger(drumRoot.index) ? drumRoot.index : 0;
      if (!drumRoot || offAbs < drumOffAbs - 1e-12
        || (Math.abs(offAbs - drumOffAbs) <= 1e-12 && (latAbs < drumLatAbs - 1e-12
          || (Math.abs(latAbs - drumLatAbs) <= 1e-12 && rootIndex < drumIndex)))) {
        drumRoot = root;
        drumSpawnOpts = spawnOpts;
        drumOffAbs = offAbs;
        drumLatAbs = latAbs;
      }
    }
    for (let i = 0; i < ring; i++) {
      this._spawnProjectile(e, w, def, dir + i * Math.PI / 6, tgt, false, state,
        { muzzle, payloadScale, spec, attackRuntime: record, liveRuntime: siblingPath(lineage), hotStreak });
    }
    if (drumOwned && roots.length) {
      w._drumShots = (w._drumShots || 0) + 1;
      if (drumRoot) {
        this._spawnProjectile(e, w, def, dir + drumRoot.offsetRad, tgt, isMissile, state,
          { ...drumSpawnOpts, liveRuntime: siblingPath(lineage) });
      }
    }
  },

  // One round from the first working cannon. Its regular trigger, spread,
  // cooldown and fifth-volley counter keep their own cadence.
  _answerFire(e, tgt) {
    if (overflowTarget(this.state, e.id)) return;
    const state = this.state, runtime = combatRuntimeOf(state, e);
    for (const w of e.data.weapons || []) {
      const def = w && this._byId.get(w.defId);
      if (!def || def.retiredInto || def.emergentPrimitive || isDirectedUtility(def)
        || usesOrdnance(def, w) || (w.continuous ?? def.continuous) || def.coneHalfAngleDeg > 0
        || weaponBankDisabled(w.subsystemId || 'subsystem_weapon', runtime)) continue;
      const muzzle = this._muzzle(e, w, Math.atan2(tgt.pos.z - e.pos.z, tgt.pos.x - e.pos.x));
      const fraction = this.ctx?.registry?.get('physics')?.clipWeaponMuzzle?.(state, e, muzzle, modelTruthBoltRadius(e)) ?? 1;
      const dir = Math.atan2(tgt.pos.z - muzzle.z, tgt.pos.x - muzzle.x);
      const spec = this._attackSpecFor(w, def, state, e);
      if (!spec) continue;
      const liveRuntime = createLineage({ state, spec, sourceEntityId: e.id,
        sourceWeaponSlot: w.slotIndex ?? 0, createdTick: state.tick });
      const bolt = this._spawnProjectile(e, w, def, dir, tgt, false, state, {
        muzzle, spec, liveRuntime, attackRuntime: compactLineageRecord(liveRuntime), returnFire: true,
        payloadScale: spec.costs?.payloadScale, hotStreak: swarmHotStreakLive(state),
      });
      if (bolt) emitGunFire(this.bus, state, e, w, muzzle, dir, fraction);
      return;
    }
  },

  _spawnProjectile(e, w, def, dir, tgt, isMissile, state, opts) {
    // A capped shot contributes its full scaled damage to the youngest
    // matching row. There is no new launch, flight budget or hit packet.
    const playerShot = state && e.id === state.playerId;
    const payloadScale = Number.isFinite(opts?.payloadScale) ? opts.payloadScale : 1;
    const forgeScale = swarmWeaponDamageScale(state, e, w.defId);
    const damage = ((w.dmg ?? def.dmg) || 0) * payloadScale * forgeScale;
    const damageType = w.damageType || def.damageType || 'kinetic';
    if (!isMissile && playerShot && !opts?.returnFire && foldShotIntoYoungestPlayerRow(state, e.id, w.defId, damage, damageType)) return;

    // The one effective speed: mount projSpeed (Accelerator already folded in by ships.js for
    // player fits) times the Overclock dividend while it runs — the same value every lead
    // solver above was handed. Missiles keep their authored acceleration model (no dividend).
    const projSpeed = effectiveProjectileSpeed(state, e, w, def, { isMissile, fallback: 300 });
    const projSpeedMin = w.projSpeedMin != null ? w.projSpeedMin : def.projSpeedMin;
    const range = w.range != null ? w.range : def.range || 600;
    const lateralWu = Number.isFinite(opts?.lateralWu) ? opts.lateralWu : 0;
    const laneDir = opts?.hailstorm ? opts.laneDir : dir;
    const cf = isMissile || lateralWu ? Math.cos(laneDir) : 0;
    const sf = isMissile || lateralWu ? Math.sin(laneDir) : 0;

    // launch speed: missiles start slow and accelerate to projSpeed; bullets launch at projSpeed
    const launchSpeed = isMissile && projSpeedMin != null ? projSpeedMin : projSpeed;
    const muzzle = opts?.muzzle ? { ...opts.muzzle } : this._muzzle(e, w, dir);
    // Side-by-side bolts (+1 Shot): slide the muzzle across the line of fire, never along it.
    if (lateralWu !== 0) {
      muzzle.x -= sf * lateralWu;
      muzzle.z += cf * lateralWu;
    }
    // Bullets compensate lateral shooter velocity so the aimed line remains the collision line.
    // Missiles keep full inertial launch; their guidance owns the post-launch correction.
    const seekTarget = isMissile && opts?.seekTargetId != null
      ? bodyOf(state, opts.seekTargetId) : null;
    const pointer = playerShot && freeAimPoint(state.input);
    const pitch = launchPitch(e, muzzle, seekTarget || tgt, pointer, launchSpeed, isMissile);
    let vel;
    if (isMissile) {
      const horizontal = pitch == null ? launchSpeed : launchSpeed * Math.cos(pitch);
      vel = { x: cf * horizontal + e.vel.x, z: sf * horizontal + e.vel.z };
      if (pitch != null) vel.y = Math.sin(pitch) * launchSpeed + (e.vel.y || 0);
    } else vel = launchVelocity(dir, launchSpeed, e.vel, pitch);

    // Engagement range stays on maxDistance for AI, locks, and the targeting computer.
    // The body itself keeps a long flight budget so a shot can leave the frame, hit,
    // or bounce, and come back. The clock and the live cap are what retire it.
    const worldSpeed = Math.hypot(vel.x, vel.z, vel.y || 0);
    const flight = projectileFlightPlan(range, worldSpeed);
    const ttl = flight.ttl;

    const knockScale = swarmWeaponImpulseScale(state, e, w.defId);
    const data = {
      damage,
      damageType,
      damagePacket: buildWeaponDamagePacket(w, def, damage, damageType, null, knockScale),
      ownerId: e.id,
      weaponId: w.defId,
      kind: isMissile ? 'missile' : 'bullet',
      spawnPos: pitch == null ? { x: muzzle.x, z: muzzle.z } : { x: muzzle.x, y: muzzle.y || 0, z: muzzle.z },
      maxDistance: range,
      flightDistance: flight.flightDistance,
    };
    // A raised socket can clear an unshielded Wasp entirely. Join the
    // overhead plane by the sight point, within one hull length so nearer
    // ships still intercept a long shot. Yaw, lead and range stay planar.
    const sight = tgt?.pos || pointer;
    if (playerShot && pitch == null && !isMissile && opts?.muzzle && muzzle.y && e.radius > 0) {
      // A stick or replay bearing carries no range. Leave its direction alone.
      const run = sight ? Math.hypot(sight.x - muzzle.x, sight.z - muzzle.z) : 2 * e.radius;
      // A cursor on the barrel itself must never give a bolt an unbounded dive.
      vel.y = -muzzle.y * worldSpeed / Math.max(Math.abs(muzzle.y), Math.min(run, 2 * e.radius));
      data.levelAtPlane = true;
    }
    // In-flight rounds retain their launch property through a chain break.
    if (opts?.hotStreak) data.hotStreak = true;
    if (opts?.hailstorm) data.hailstorm = true;
    if (opts?.returnFire) data.returnFire = true;
    if (playerShot && !isMissile && opts?.spec?.trajectory?.bounces > 0
      && isSwarmRun(state.run) && swarmPairLive(state.run, 'ricochet_wall')) data.ricochetWall = true;
    if (opts && opts.attackRuntime) data.attackRuntime = opts.attackRuntime;
    // SEED-SW-18/21/23 — authored armory behaviors stamped on the round so the hit and
    // tick seams can find them: hull ricochet (disc), timed pull-then-pop shell (mortar),
    // and the single return arc (glaive).
    if (def && def.hullRicochet === true) data.hullRicochet = true;
    if (def && def.mortarShell && typeof def.mortarShell === 'object') {
      data.mortar = { ...def.mortarShell };
    }
    // W1: forged hero forms stamp their presentation key on the round and scale the
    // mortar's pull radius (Event Horizon) at the one spawn seam.
    if (e && state && e.id === state.playerId && def && swarmForgeRecord(state, def.id)) {
      const traits = swarmForgeTraits(def.id);
      if (traits && traits.forgedStyle) data.forgedStyle = traits.forgedStyle;
      if (traits && traits.fieldRadiusMult !== 1 && data.mortar && Number.isFinite(data.mortar.pullRadius)) {
        data.mortar.pullRadius *= traits.fieldRadiusMult;
      }
    }
    if (def && def.returnArc && typeof def.returnArc === 'object') {
      data.returnArc = { ...def.returnArc, phase: 'out' };
    }
    if (opts?.spec) appendProjectileStatuses(opts.spec, data.damagePacket.statuses);
    if (isMissile) {
      data.targetId = seekTarget ? seekTarget.id : (tgt ? tgt.id : null);
      data.targetGeneration = seekTarget
        ? targetIdentityGeneration(seekTarget)
        : (tgt ? targetIdentityGeneration(tgt) : null);
      data.lockGeneration = e.data && e.data.combat ? (e.data.combat.lockGeneration | 0) : 0;
      data.lockShooterId = e.id;
      data.turnRate = w.turnRate != null ? w.turnRate : def.turnRate || 0;
      data.projSpeed = projSpeed;
      // accelerate from launch speed to projSpeed over the projectile's flight
      data.projAccel = projSpeedMin != null ? Math.max(40, (projSpeed - projSpeedMin)) : 0;
      data.armed = true;
      if (w.picketRack) {
        data.seeker = true;
        data.rackLife = e.occupantGeneration;
      }
      // AL-HF-07 — a capital torpedo is a catchable body: the Massline may latch it and throw
      // it, and the catch never defuses it (the warhead packet and the fuse below keep running).
      // The authored exception covers the L torpedo alone; every other projectile class,
      // homing or not, stays untetherable through the same transient-type gate as before.
      if ((def && def.id) === 'wpn_torpedo_l' || w.defId === 'wpn_torpedo_l') data.masslineTetherable = true;
    }
    const burst = playerShot ? def : npcWeaponDef(def);
    if (!data.seeker && burst?.splashRadius > 0) {
      data.splashRadius = burst.splashRadius;
      const splashDmg = Number.isFinite(w.splashDmg) ? w.splashDmg : burst.splashDmg;
      if (splashDmg != null) data.splashDmg = splashDmg;
    }

    reserveProjectileCapacity(state, 1, e);
    const shot = {
      type: 'projectile',
      pos: muzzle,
      vel,
      rot: dir,
      radius: data.seeker ? 2.5 : modelTruthBoltRadius(e),
      mass: 0.1,
      team: e.team,
      ownerId: e.id,
      factionId: e.factionId,
      ttl,
      collides: true,
      data,
    };
    if (this._turned?.has(e)) claimTurncoatShot(shot, e, state.entities.get(state.playerId));
    const spawned = !isMissile && !data.mortar && !data.returnArc && this.helpers.spawnGunBolt
      ? this.helpers.spawnGunBolt(shot)
      : this.helpers.spawnEntity(shot);
    if(spawned)observeProjectileEmission(state,spawned,e);
    if (spawned && opts?.spec && (opts.liveRuntime || attackSpecHasLiveHit(opts.spec))) {
      const { spec, liveRuntime } = opts;
      trackLiveAttack(this, spawned, spec, liveRuntime || null);
      if (liveRuntime && (data.hotStreak || spec.trajectory?.bounces > 0 || spec.propagation?.pierce > 0)) {
        armAttackContinue(spawned);
      }
    }
    return spawned;
  },

  // Resolve the hit while the swept body still owns its slot. Only the
  // continuation goes back to physics. Listeners receive the settled packet.
  resolveProjectileHit(payload) {
    this._resolvedHits.add(payload);
    const projectile = projectileAtContact(this.state, payload);
    if (payload.bolt && !projectile) return { keepAlive: false, pierce: false };
    if (projectile?.data?.seeker && projectile.data.returned && payload.ownerId === this.state.playerId) {
      payload.origin = { kind: 'weapon', id: payload.weaponId, tag: 'returned_missile' };
    }
    if (payload.brood && projectile) {
      // The pack already settled damage. Its surviving ships take the same
      // direct point impulse as a full hull, independently of any splash.
      if (!payload.physicalDelivered) {
        const vector = projectileContactVector(this.state, projectile, payload);
        const kicked = this.helpers?.pack?.kickShot?.(projectile, payload.brood, vector, payload.pos);
        settlePhysicalPacket(payload, kicked ? vector : null);
      }
      splashFrom(this, projectile, { center: payload.pos, ownerId: payload.ownerId, baseImpulse: splashImpulseOf(projectile) });
    } else if (projectile && !payload.physicalDelivered) deliverProjectileContact(this, payload, projectile);
    const intercepted = handleOpticProjectileHit(this, payload);
    prepareProjectileContact(this.state, payload);
    let attack;
    if (!intercepted) {
      if (tryPlantMomentumSinkFromHit(this.state, payload, this._entityGetter)) {
        this.bus.emit('weapons:momentumSinkPlanted', {
          ownerId: payload.ownerId, targetId: payload.targetId, weaponId: MOMENTUM_SINK_WEAPON_ID,
        });
      }
      attack = this._onAttackHit(payload);
      tryGunnerRicochet(this.state, payload);
    }
    if (intercepted || attack?.pierce?.applyPayload === false) {
      payload.damage = payload.heat = 0;
      payload.damagePacket = scalarHitToDamagePacket({ pos: payload.pos });
      payload.packet = null;
      payload.statuses = [];
    } else {
      const scale = attack?.payload?.scale;
      if (Number.isFinite(scale) && scale > 0 && scale !== 1) {
        payload.damage = (Number(payload.damage) || 0) * scale;
        if (payload.damagePacket) payload.damagePacket = scalePacketChannels(payload.damagePacket, scale);
        if (payload.packet) payload.packet = scalePacketChannels(payload.packet, scale);
      }
    }
    const keepAlive = takeAttackContinuation(projectile);
    if (keepAlive) payload.attackContinued = true;
    if (attack?.bounce?.ok) return { keepAlive, pierce: false, bank: true, wall: attack.bounce.wall, twin: attack.twin };
    return { keepAlive, pierce: attack?.pierce?.reason === 'pierce' };
  },

  // Retain speed, remaining range, packet, owner and hit history. A kill
  // never refreshes the bolt's other powers, nor spends a second volley.
  continueLethalBolt(hit) {
    const state = this.state;
    if (hit.ownerId !== state.playerId) return false;
    const bolt = projectileAtContact(state, hit);
    if (bolt?.data?.seeker && bolt.data.returned
      && (hit.brood ? !hit.brood.mine : hit.impactTarget?.type === 'ship' || hit.impactTarget?.type === 'drone')) {
      this.bus.emit('swarm:returnToSender', { victimId: hit.targetId, missileId: bolt.id, ownerId: hit.ownerId });
    }
    if (!bolt?.alive || bolt.data?.kind !== 'bullet' || bolt.data.mortar) return false;
    announceVolleyKill(this.bus, bolt, hit);
    if (hit.bounced || !pilotHas(state, 'gunner_gold_thread')) return false;
    bolt.data.goldThread = true;
    return true;
  },

  _onAttackHit(payload) {
    // Some scripted damage shares this event without firing a projectile. A proc belongs
    // only to the exact body that hit, even among several rounds from the same shooter.
    if (payload?.projectileId == null) return;
    const state = this.state;
    const projectile = projectileAtContact(state, payload);
    const live = liveAttackForProjectile(this, projectile);
    if (!live || (payload.ownerId != null && projectile.ownerId !== payload.ownerId)) return;
    if (!live.runtime) {
      stampHitCausal(payload, live, null);
      this._attackLive.delete(projectile);
      return;
    }
    const target = payload.brood || (payload.targetId != null && this.helpers?.getEntity
      ? this.helpers.getEntity(payload.targetId) : state.entities?.get?.(payload.targetId))
      || passageShotSurface(state, payload);
    if (target && !targetGenerationMatches(payload, target)) return;
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    const chain = live.spec?.propagation?.chain;
    const steer = live.spec?.trajectory?.afterBounceSteer;
    const steerRange = Number.isFinite(projectile.data?.maxDistance) ? projectile.data.maxDistance : 600;
    // A chain passes its hop range. A bank requests the same list at full reach
    // only when it actually reflects, never on an ordinary pierce or spent shot.
    const near = chain || steer ? (origin, reach = steerRange) => {
      const scratch = this._attackQueryScratch || (this._attackQueryScratch = []);
      const list = collectAttackCandidates(state, origin, reach, scratch, projectile.ownerId,
        projectile.data?.attackSource?.team ?? projectile.team, projectile.data?.attackSource?.life ?? null);
      return projectile.ownerId === state.playerId && this.helpers?.pack
        ? this.helpers.pack.targetsNear(origin, reach, list) : list;
    } : null;
    const mine = projectile.ownerId === state.playerId;
    const pinball = mine && swarmPairLive(state.run, 'pinball');
    const result = resolveLiveAttackHit({
      state,
      spec: live.spec,
      runtime: live.runtime,
      projectile,
      target,
      payload,
      tick,
      tetherAnchorId: tetherAnchorIdOf(state),
      hostiles: steer ? near : null,
      candidates: near,
      applyHopDamage: chain ? (hop) => applyAttackHopDamage(this, projectile, live.spec, hop) : null,
    });
    if (result.children && result.children.length) {
      spawnSplitChildren(this, projectile, live.spec, result.children, payload);
    }
    // Continuation is a trajectory decision. Only physics can report an exit point.
    if (result.pierce && result.pierce.reason === 'pierce' && payload) {
      payload.pierceThrough = true;
      const pv = payload.projectileVelocity || (projectile && projectile.vel) || null;
      const dir = pv ? Math.hypot(Number(pv.x) || 0, Number(pv.z) || 0) || 1 : 1;
      if (pv && (Number.isFinite(pv.x) || Number.isFinite(pv.z))) {
        payload.pierceDir = { x: (Number(pv.x) || 0) / dir, z: (Number(pv.z) || 0) / dir };
      }
      // Combo and rank owners count confirmed pass-throughs.
      const at = payload.pos || projectile.pos;
      this.bus?.emit('projectile:pierced', {
        ownerId: projectile.ownerId, targetId: payload.targetId, x: at.x, z: at.z,
        targetGeneration: payload.targetGeneration, projectileId: projectile.id, projectileGeneration: projectile.occupantGeneration,
        rootAttackId: live.runtime.rootAttackId, damage: payload.damage, damageType: payload.damageType,
        dirX: payload.pierceDir?.x, dirZ: payload.pierceDir?.z,
      });
    }
    // SEED-SW-18 hull ricochet: a surface target's bounce is resolved inside
    // resolveLiveAttackHit; a ship/drone contact consumes the shot instead. A disc spends the
    // same authored bounce budget to reflect off the hull it just hit — the contact still
    // lands its full packet, and the blade flies on through ONE steering event per bounce
    // (the compiled afterBounceSteer cone, not homing). PINBALL (Bounce + Pierce) lets every gun
    // do it once the round has punched through all it can.
    // A stopped surface or sealed bulkhead has already answered. Only the
    // ordinary hull hit after the last pierce can start a return.
    const spent = result.consume && result.pierce?.reason === 'consumed';
    const hull = spent && (pinball || projectile.data?.ricochetWall) && enemyHullContact(state, projectile, target);
    const wall = hull && projectile.data?.ricochetWall;
    if (spent && target && projectile.data && (hull || projectile.data.hullRicochet === true)
      && live.runtime && live.runtime.remaining && live.runtime.remaining.bounces > 0) {
      const back = hull && pinball;
      const normal = payload.normal || payload.receipt?.normal;
      const incoming = payload.projectileVelocity || projectile.vel;
      const bounced = (back || normal) && incoming ? tryBounce(live.runtime) : null;
      if (bounced && bounced.ok) {
        const point = payload.pos || projectile.pos;
        // The bolt is a Rapier-owned dynamic body: a bare vel mirror dies in the post-step
        // readback. Queue the outgoing leg through the same continuation membrane a surface
        // ricochet uses — the entity mirror updates now, the real body turns next step.
        const outgoing = back ? { x: -incoming.x, z: -incoming.z }
          : steerAfterBounce(reflectShot(incoming, normal), point, live.spec,
            steer ? near(point) : null, live.runtime.visitedTargets);
        if (back && incoming.y) outgoing.y = -incoming.y;
        queueProjectileContinuation(projectile, {
          velocity: outgoing,
          yaw: Math.atan2(outgoing.z, outgoing.x),
          tick: Number.isInteger(state.tick) ? state.tick : 0,
        });
        requestAttackContinue(projectile);
        const owner = state.entities && projectile.ownerId != null
          ? state.entities.get(projectile.ownerId) : null;
        refreshFlightAfterBounce(projectile, owner && owner.pos);
        result.consume = false;
        result.bounce = { ok: true, velocity: { x: projectile.vel.x, z: projectile.vel.z }, hull: true, pinball: back, wall: wall && !back };
      }
    }
    if (mine && result.bounce?.ok) {
      const at = payload.pos || projectile.pos;
      if (result.bounce.pinball) {
        // PINBALL: a round that turns comes back through everything it already went through.
        live.runtime.remaining.pierces = live.spec.propagation.pierce;
        live.runtime.visitedTargets.clear();
        if (live.runtime.insideTargets) live.runtime.insideTargets.clear();
        if (payload.targetId != null) live.runtime.visitedTargets.set(payload.targetId, tick);
        this.bus?.emit('swarm:pair', { id: 'pinball', x: at.x, z: at.z });
      }
      if (result.bounce.wall) {
        this.bus?.emit('swarm:pair', { id: 'ricochet_wall', x: at.x, z: at.z });
      } else if (projectile.data && !projectile.data.splitOnce && swarmPairLive(state.run, 'ricochet')
        && (entityIndexLane(state, 'projectiles')?.length ?? 0) < RICOCHET_FULL_ROOM) {
        // RICOCHET: two leave the wall. Once per round, or a corridor would fill itself.
        projectile.data.splitOnce = true;
        const twin = { runtime: { ...live.runtime, remaining: { ...live.runtime.remaining },
          visitedTargets: new Map(live.runtime.visitedTargets),
          insideTargets: live.runtime.insideTargets ? new Map(live.runtime.insideTargets) : live.runtime.insideTargets }, payloadScale: 1 };
        result.twin = spawnSplitChildren(this, projectile, live.spec, [twin], payload, RICOCHET_TWIN_RAD);
        this.bus?.emit('swarm:pair', { id: 'ricochet', x: at.x, z: at.z });
      }
    }
    if (mine && result.consume && result.pierce?.reason === 'consumed') {
      const at = payload.pos || projectile.pos;
      this.bus?.emit('projectile:spent', { ownerId: projectile.ownerId, targetId: payload.targetId, x: at.x, z: at.z });
    }
    // One bounce rule, announced once: render (flash) and audio (ping) read this. The normal is
    // the surface's, so rope and telekinesis throws can reuse the same announcement later.
    if (result.bounce && result.bounce.ok && this.bus) {
      const receipt = payload.receipt || null;
      const n = (receipt && receipt.normal) || payload.normal || null;
      const at = payload.pos || projectile.pos;
      payload.bounced = true;
      // The committed hit was captured before steering. Pair it with the
      // actual departing leg, including hull returns and assisted banks.
      const leg = result.bounce.velocity;
      this.bus.emit('projectile:bounced', {
        outX: leg.x, outY: leg.y ?? projectile.vel?.y ?? 0, outZ: leg.z,
        tick: payload.tick, bolt: payload.bolt,
        x: at ? at.x : 0, z: at ? at.z : 0,
        nx: n ? Number(n.x) || 0 : 0, ny: n ? Number(n.z) || 0 : 0,
        weaponId: projectile.data?.weaponId ?? payload.weaponId ?? null,
        rank: Math.max(1, (Number(live.spec?.trajectory?.bounces) || 0) - (Number(live.runtime?.remaining?.bounces) || 0)),
        projectileId: projectile.id,
        ...(result.bounce.pinball ? { reason: 'pinball' } : null),
        ownerId: projectile.ownerId ?? null,
        targetId: payload.targetId,
      });
    }
    if (result.consume && this._attackLive.get(projectile) === live) this._attackLive.delete(projectile);
    // OVH-01c3: a spec-kept continuation marks the emit so the pilot's ricochet
    // does not stack a second bounce onto the authored one.
    payload.attackContinued = result.consume === false;
    stampHitCausal(payload, live, result);
    return result;
  },

  destroy() {
    for(const off of this._weaponsUnsubs||[])off();
    this._weaponsUnsubs=[];
    this._turncoat = this._turned = this._returnFire = null;
    if (this._opticFamilies) this._opticFamilies.clear();
    this._opticProjectileOwners = null;
    this._playerIncomingLock = false;
    this._weaponsQuiet = null;
    if (this.state) publishWeaponsQuiet(this.state, false);
  },

  // --- SF-10 DEPLOY verb: vector mine ------------------------------------------------------------
  // Fire a vector mine: gate on cooldown/cap/heat + the per-owner active-mine cap, spend cap/heat,
  // and lob a deployable that later detonates into a radial impulse.
  _serviceDeployWeapon(e, w, def, isPlayer, capLeft, state, aimAngle, misfireChance = 0) {
    void aimAngle;
    if ((w._cooldown || 0) > 0) return capLeft;
    const energyCost = w.energyCost != null ? w.energyCost : def.energyCost || 0;
    const heatPerShot = (w.heat != null && Number.isFinite(w.heat) && w.heat > 0) ? w.heat
      : (Number.isFinite(def.heatPerShot) ? def.heatPerShot : 0);
    const heatMaxRaw = w.heatMax != null ? w.heatMax : (def.heatMax != null ? def.heatMax : Infinity);
    const heatMax = heatPerShot > 0 && Number.isFinite(heatMaxRaw) && heatMaxRaw > 0 ? heatMaxRaw : Infinity;
    // Wave B: no heat gate for player deployables either; the capacitor cost and the
    // active-mine cap below stay (mine/limits identity, fh2-refvid-01 §3). NPCs unchanged.
    if (!isPlayer && (w._heat || 0) >= heatMax) {
      return capLeft;            // overheated (NPC only)
    }
    if (capLeft < energyCost) {
      if (isPlayer && energyCost > 0) this._noteCapacitorEmpty();
      return capLeft;
    }
    // Active-mine cap: refuse to deploy past mineMaxActive (the oldest is NOT auto-culled — the pilot
    // must let mines resolve, so placement stays deliberate rather than a spammed field).
    const maxActive = Math.max(1, def.mineMaxActive || 3);
    if (this._countOwnerVectorMines(state, e.id, def.deployKind || 'vector_mine') >= maxActive) {
      if (isPlayer && !w._mineBankTold && this.bus) {
        w._mineBankTold = true;
        this.bus.emit('toast', { text: 'Mine bank full', kind: 'warn', ttl: 1.5 });
      }
      return capLeft;
    }
    w._mineBankTold = false;

    capLeft -= energyCost;
    if (heatPerShot && !isPlayer) {
      w._heat = Math.min(heatMax, (w._heat || 0) + heatPerShot);
      if (w._heat >= heatMax) this._beginVent(e, state, w);
    }
    const rof = w.rof != null ? w.rof : def.rof || 0;
    w._cooldown = armedCooldown(isPlayer, rof, 2, state);
    if (weaponShotMisfires(state, misfireChance)) return capLeft;
    this._spawnVectorMine(e, w, def, state);
    return capLeft;
  },

  // Drop a stationary deployable BEHIND the ship's heading (STEP 9 "deploy behind"). It sits where
  // dropped — the arm delay lets the deployer clear it — then arms and waits. collides:false, so
  // like an impulse charge it is a logical trigger volume, not a physics body; its position is
  // authored at spawn and never re-integrated (no motion writes at all).
  //
  // Two payloads share this spawn path: the vector mine (one radial shove on proximity) and the
  // gravity wellhead (a sustained inward pull for its whole life, `_tickGravityWell`). The def's
  // deployKind picks the data block; the tick loop branches on data.kind.
  _spawnVectorMine(e, w, def, state) {
    const dir = (e.rot || 0) + Math.PI;
    const standoff = (e.radius || 6) + 6;
    const pos = { x: e.pos.x + Math.cos(dir) * standoff, z: e.pos.z + Math.sin(dir) * standoff };
    if (e.pos.y) pos.y = e.pos.y;
    const now = state.simTime || 0;
    const isWell = def.deployKind === 'gravity_well';
    const mine = this.helpers.spawnEntity({
      type: 'vectormine',
      pos, vel: { x: 0, z: 0 }, rot: dir,
      // This stationary proximity sensor must not enter Rapier as a solid ball. collides:false
      // alone only disables the legacy collision path; an overlapping hull would be ejected.
      radius: modelTruthMineSensorRadius(e), mass: 0.6, collides: false, physicsBody: false,
      team: e.team, ownerId: e.id, factionId: e.factionId,
      data: isWell ? {
        kind: 'gravity_well', weaponId: w.defId, ownerId: e.id,
        armAt: now + (def.mineArmS != null ? def.mineArmS : 1.2),
        dieAt: now + (def.mineLifeS != null ? def.mineLifeS : 6),
        blastRadius: def.mineBlastRadius != null ? def.mineBlastRadius : 300,
        pull: def.mineWellPull != null ? def.mineWellPull : 60,
        provenance: def.impulseProvenance || 'gravity_well_pull',
        armed: false, spawnedAt: now,
      } : {
        kind: 'vector_mine', weaponId: w.defId, ownerId: e.id,
        armAt: now + (def.mineArmS != null ? def.mineArmS : 1.4),
        dieAt: now + (def.mineLifeS != null ? def.mineLifeS : 30),
        triggerRadius: def.mineTriggerRadius != null ? def.mineTriggerRadius : 60,
        blastRadius: def.mineBlastRadius != null ? def.mineBlastRadius : 150,
        impulse: (w.impulsePerHit != null ? w.impulsePerHit : (def.impulsePerHit || 600))
          * swarmWeaponImpulseScale(state, e, w.defId),
        provenance: def.impulseProvenance || 'vector_mine_pulse',
        armed: false, spawnedAt: now,
      },
    });
    if (this.bus) {
      this.bus.emit('combat:fire', {
        ownerId: e.id, ownerGeneration: occupantGenerationOf(e), tick: state.tick,
        weaponId: w.defId, hardpointIdx: w.slotIndex, origin: { ...pos }, dir, deploy: true,
        deployId: mine?.id ?? null, deployGeneration: occupantGenerationOf(mine),
      });
      this.bus.emit('weapons:mineDeployed', { ownerId: e.id, mineId: mine && mine.id, weaponId: w.defId, pos });
      if (isWell) {
        this.bus.emit('presentation:vfxCue', {
          id: 'combat.gravityWell.deploy', lane: 'field', particles: 18, lights: 1,
          magnitude: 1.2, position: pos, material: 'impulse',
          sourceId: e.id, targetId: null, flashReduced: false,
        });
      }
    }
    return mine;
  },

  _countOwnerVectorMines(state, ownerId, kind = 'vector_mine') {
    let n = 0;
    const list = liveVectorMineList(state);
    for (const ent of list) {
      if (ent.type === 'vectormine' && ent.alive && ent.data && ent.data.ownerId === ownerId
        && (ent.data.kind || 'vector_mine') === kind) n++;
    }
    return n;
  },

  // Per-tick vector-mine lifecycle: expire → arm → proximity trigger.
  // Proximity is a linear scan of the ship index, NOT a broadphase/spatial-hash
  // query (perf-budget constraint), and touches only mine.data — no entity motion is written here.
  _tickVectorMines(dt, state) {
    const list = liveVectorMineList(state);
    if (!list.length) return;
    const now = state.simTime || 0;
    const candidates = [];
    for (const mine of list) {
      if (mine.type !== 'vectormine' || !mine.alive) continue;
      const d = mine.data;
      if (!d) { mine.alive = false; continue; }
      if (now >= d.dieAt) {
        mine.alive = false;
        if (this.bus) this.bus.emit('weapons:mineExpired', { mineId: mine.id, ownerId: d.ownerId, pos: { x: mine.pos.x, z: mine.pos.z } });
        continue;
      }
      if (!d.armed) {
        if (now >= d.armAt) {
          d.armed = true;
          if (this.bus) this.bus.emit('weapons:mineArmed', { mineId: mine.id, ownerId: d.ownerId, pos: { x: mine.pos.x, z: mine.pos.z } });
        }
        continue;
      }
      // A gravity well does not detonate: once armed it drags until it dies. The pull is a
      // mass-scaled impulse toward the well each tick (uniform acceleration with linear falloff —
      // gravity does not check team tags, the owner included), routed through physics authority
      // with provenance so a well-thrown hull meeting terrain is attributed to the owner.
      if (d.kind === 'gravity_well') {
        this._tickGravityWell(mine, d, state, dt);
        continue;
      }
      const trigR = d.triggerRadius;
      let triggered = false;
      queryStepStrikeCandidates(state, mine.pos, trigR, candidates);
      for (const ship of candidates) {
        if (!ship.alive || (ship.type !== 'ship' && ship.type !== 'drone')) continue;
        const dx = ship.pos.x - mine.pos.x, dz = ship.pos.z - mine.pos.z;
        const rr = trigR + (ship.radius || 0);
        if (dx * dx + dz * dz <= rr * rr) { triggered = true; break; }
      }
      triggered ||= d.ownerId === state.playerId && this.helpers?.pack?.targetsNear(mine.pos, trigR).length > 0;
      if (triggered) this._detonateVectorMine(mine, d, state);
    }
  },

  // Sustained pull for one armed gravity well. Uniform acceleration (pull × linear falloff) so
  // the well bends light hulls and heavies alike — a well is terrain you place, not a damage
  // source; the fight is repositioned and finished with whatever else the fit carries.
  _tickGravityWell(mine, d, state, dt) {
    const pull = Math.max(0, Number(d.pull) || 0);
    const radius = Math.max(1, Number(d.blastRadius) || 1);
    if (!(pull > 0) || !(dt > 0)) return;
    const pos = { x: mine.pos.x, z: mine.pos.z };
    const bodies = queryPhysicalBodies(state, pos, radius, this.helpers, this._wellBodies || (this._wellBodies = []));
    const step = Math.min(dt, 1 / 30);
    this.helpers?.pack?.strike({ pos, radius, dv: -pull * step, edge: 0, ownerId: d.ownerId });
    for (const body of bodies) {
      if (body === mine) continue;
      const dx = pos.x - body.pos.x, dz = pos.z - body.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) continue;
      const accel = pull * Math.max(0, 1 - Math.max(0, dist - (body.radius || 0)) / radius);
      deliverPhysicalAcceleration(state, body, { x: dx / dist * accel, z: dz / dist * accel }, step,
        { actorId: d.ownerId ?? null, weaponId: d.weaponId, tag: d.provenance, appliedTick: state.tick });
    }
  },

  // Detonation: a mass-scaled radial impulse to every ship/drone in the blast — INCLUDING the owner
  // (blast-yourself mobility). Zero hull damage (design Q9): no routeDamage, only the physics-authority
  // impulse request. Provenance is recorded so a mine-thrown ship that meets terrain is attributed to
  // the mine owner through the existing collision-consequence path. Rejected requests are skipped.
  _detonateVectorMine(mine, d, state) {
    const pos = { x: mine.pos.x, z: mine.pos.z };
    const blastR = d.blastRadius;
    const hits = [];
    schedulePhysicalBlast(state, {
      center: pos, radius: blastR, helpers: this.helpers, excludeId: mine.id,
      payload: { kind: 'vector_mine', sourceId: d.ownerId, sourceLife: d.attackSource?.life ?? null, sourceTeam: d.attackSource?.team ?? mine.team, weaponId: d.weaponId, baseImpulse: d.impulse },
      onBody: body => {
        const dx = body.pos.x - pos.x, dz = body.pos.z - pos.z;
        const dist = Math.hypot(dx, dz);
        const falloff = Math.max(0, 1 - Math.max(0, dist - (body.radius || 0)) / blastR);
        const mag = d.impulse * falloff;
        const nx = dist > 1e-4 ? dx / dist : 0, nz = dist > 1e-4 ? dz / dist : 1;
        if (deliverPhysicalImpulse(state, body, { x: nx * mag, z: nz * mag },
          { actorId: d.ownerId ?? null, weaponId: d.weaponId, tag: d.provenance, appliedTick: state.tick },
          { referenceImpulse: isEnvironmentalBody(body) ? Math.max(mag, 16 * 75 * falloff) : undefined })) {
          hits.push(body.id);
          publishBlastShove(this.bus, state, body, { nx, nz, magnitude: mag, ownerId: d.ownerId ?? null, weaponId: d.weaponId, tag: d.provenance });
        }
      },
    });
    mine.alive = false;
    if (this.bus) {
      this.bus.emit('weapons:mineDetonated', {
        schemaVersion: 1, tick: state.tick, mineId: mine.id, ownerId: d.ownerId, weaponId: d.weaponId,
        pos, blastRadius: blastR, hits,
      });
      // Directional impulse ring + scatter — NOT a generic explosion ball (graphics-checkpoint reject
      // list). flashReduced:false lets vfxAccessibility resolve the reduced-flash variant downstream.
      this.bus.emit('presentation:vfxCue', {
        id: 'combat.vectorMine.detonate', lane: 'combat', particles: 30, lights: 1,
        magnitude: Math.max(0.6, blastR / 150), position: pos, material: 'impulse',
        sourceId: d.ownerId, targetId: null, flashReduced: false,
      });
      this.bus.emit('audio:cue', { id: 'sfx_vector_mine', position: pos, gain: 0.6 });
    }
  },

  // ── SEED-SW-21 Singularity Mortar ─────────────────────────────────────────────────
  // A mortar round is an ordinary projectile until it lands: reaching its authored range or
  // dying early both plant the shell where it is. The landing runs a brief timed pull — the
  // same uniform-acceleration seam the gravity wellhead uses, never a placed wellhead — then
  // detonates once: one radial shove plus one real damage packet per body, both through the
  // existing physics/combat seams. The pull never touches the hull that threw it.
  _tickMortarShots(dt, state) {
    if (!this._mortarShots) this._mortarShots = new Map();
    const shots = this._mortarShots;
    const projectiles = ordnanceLane(state);
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p || p.type !== 'projectile' || !p.data || !p.data.mortar) continue;
      let rec = shots.get(p.id);
      // A recycled entity id must not inherit a dead shell's record: the live
      // projectile carries its own config, anything else is a stale slot.
      if (rec && rec.cfg !== p.data.mortar) { shots.delete(p.id); rec = null; }
      if (!rec) {
        rec = {
          phase: 'fly', pos: { x: p.pos.x, z: p.pos.z }, pullUntil: 0,
          ownerId: p.ownerId, sourceLife: p.data.attackSource?.life ?? null, sourceTeam: p.data.attackSource?.team ?? p.team, weaponId: p.data.weaponId, cfg: p.data.mortar,
        };
        shots.set(p.id, rec);
      }
      if (rec.phase === 'fly' && p.alive !== false) {
        rec.pos.x = p.pos.x;
        rec.pos.z = p.pos.z;
      }
    }
    if (shots.size === 0) return;
    const now = state.simTime || 0;
    for (const [id, rec] of shots) {
      const p = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
      if (rec.phase === 'fly') {
        // The landing point is the round's authored range: it plants where it is when the
        // shot has flown its maxDistance, or at its last live position if a body ate it.
        const dead = !p || p.alive === false;
        const spawnPos = p && p.data && p.data.spawnPos ? p.data.spawnPos : null;
        const maxDist = p && p.data && Number.isFinite(p.data.maxDistance) ? p.data.maxDistance : Infinity;
        const flown = p && spawnPos ? projectileDisplacement(p.pos, spawnPos) : 0;
        if (dead || flown >= maxDist) {
          this._mortarLand(rec, state, now);
          // Range is the mortar's authored landing seam. Stop the shell here so physics cannot
          // carry it through the well and leave a second live damaging projectile downstream.
          if (!dead && p) p.alive = false; // core lifetime owns removal; this is not a hit receipt
        }
      } else if (rec.phase === 'pull') {
        this._mortarPullTick(rec, state, dt);
        if (now >= rec.pullUntil) this._mortarDetonate(rec, state);
      } else {
        shots.delete(id);
      }
    }
  },

  _mortarLand(rec, state, now) {
    rec.phase = 'pull';
    rec.pullUntil = now + Math.max(0.1, Number(rec.cfg.pullS) || 1);
    if (this.bus) {
      this.bus.emit('weapons:mortarLanded', {
        ownerId: rec.ownerId, weaponId: rec.weaponId,
        pos: { x: rec.pos.x, z: rec.pos.z },
        pullS: rec.pullUntil - now, pullRadius: rec.cfg.pullRadius,
      });
    }
  },

  _mortarPullTick(rec, state, dt) {
    const pull = Math.max(0, Number(rec.cfg.pull) || 0);
    const radius = Math.max(1, Number(rec.cfg.pullRadius) || 1);
    if (!(pull > 0) || !(dt > 0)) return;
    const bodies = queryPhysicalBodies(state, rec.pos, radius, this.helpers, this._wellBodies || (this._wellBodies = []));
    const step = Math.min(dt, 1 / 30);
    this.helpers?.pack?.strike({ pos: rec.pos, radius, dv: -pull * step, edge: 0, ownerId: rec.ownerId });
    for (const body of bodies) {
      if (body.id === rec.ownerId || body.id === state.playerId) continue;
      const dx = rec.pos.x - body.pos.x, dz = rec.pos.z - body.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) continue;
      const accel = pull * Math.max(0, 1 - Math.max(0, dist - (body.radius || 0)) / radius);
      deliverPhysicalAcceleration(state, body, { x: dx / dist * accel, z: dz / dist * accel }, step,
        { actorId: rec.ownerId ?? null, weaponId: rec.weaponId, tag: 'mortar_pull', appliedTick: state.tick });
    }
  },

  _mortarDetonate(rec, state) {
    rec.phase = 'done';
    const pos = { x: rec.pos.x, z: rec.pos.z };
    const blastR = Math.max(1, Number(rec.cfg.blastRadius) || 1);
    const dmg = Number(rec.cfg.blastDmg) || 0;
    const baseImpulse = Number(rec.cfg.impulse) || 0;
    const hits = [];
    schedulePhysicalBlast(state, {
      center: pos, radius: blastR, helpers: this.helpers,
      excludeId: rec.ownerId,
      payload: {
        kind: 'mortar_shell', sourceId: rec.ownerId, sourceLife: rec.sourceLife, sourceTeam: rec.sourceTeam, weaponId: rec.weaponId,
        baseImpulse, damage: dmg, damageType: 'explosive',
      },
      onBody: (body) => {
        const dx = body.pos.x - pos.x, dz = body.pos.z - pos.z;
        const dist = Math.hypot(dx, dz);
        const fall = Math.max(0, 1 - Math.max(0, dist - (body.radius || 0)) / blastR);
        const nx = dist > 1e-4 ? dx / dist : 0;
        const nz = dist > 1e-4 ? dz / dist : 1;
        if (deliverPhysicalImpulse(state, body, { x: nx * baseImpulse * fall, z: nz * baseImpulse * fall },
          { actorId: rec.ownerId ?? null, weaponId: rec.weaponId, tag: 'mortar_blast', appliedTick: state.tick })) {
          publishBlastShove(this.bus, state, body, { nx, nz, magnitude: baseImpulse * fall,
            ownerId: rec.ownerId ?? null, weaponId: rec.weaponId, tag: 'mortar_blast' });
        }
        if (dmg > 0 && this.helpers && typeof this.helpers.routeCombatDamage === 'function') {
          this.helpers.routeCombatDamage({
            attackerId: rec.ownerId ?? null,
            targetId: body.id,
            targetGeneration: occupantGenerationOf(body),
            packet: { ...scalarHitToDamagePacket({
              damage: dmg * fall, damageType: 'explosive', pos,
              source: { kind: 'weapon_splash', weaponId: rec.weaponId },
            }), flags: { splash: true } },
            origin: { kind: 'weapon', id: rec.weaponId },
          });
        }
        hits.push(body.id);
      },
    });
    if (this.bus) {
      this.bus.emit('weapons:mortarDetonated', {
        schemaVersion: 1, tick: state.tick, ownerId: rec.ownerId, weaponId: rec.weaponId,
        pos, blastRadius: blastR, hits,
      });
      this.bus.emit('presentation:vfxCue', {
        id: 'combat.vectorMine.detonate', lane: 'combat', particles: 30, lights: 1,
        magnitude: Math.max(0.6, blastR / 150), position: pos, material: 'impulse',
        sourceId: rec.ownerId, targetId: null, flashReduced: false,
      });
      this.bus.emit('audio:cue', { id: 'sfx_vector_mine', position: pos, gain: 0.6 });
    }
  },

  // ── SEED-SW-22 Debris Orbit ───────────────────────────────────────────────────────
  // While the gun is fitted, loose rocks near the ship are latched into a readable ring: the
  // salvage clamp (the latch constraint the massline owns — source 'tether', target 'tether',
  // max four per owner) claims real debris bodies, and a tangential nudge sends the constraint
  // swinging them around the hull. Each ring rock is a body: it absorbs a hostile hit like
  // any debris and can be thrown like any latched body. A spent slot refills only from the
  // room's own loose rocks — nothing is conjured, nothing becomes a shield bar.
  _tickDebrisOrbit(dt, state) {
    if (!this._orbitRings) this._orbitRings = new Map();
    const ships = (state.entityIndex && state.entityIndex.ships) || state.entityList;
    let attachments = null;
    let attachmentsLoaded = false;
    // Lazily populate engaged ids only when a ship actually fits wpn_debris_orbit_s and needs claims.
    let engaged = null;
    for (let si = 0; si < ships.length; si++) {
      const ship = ships[si];
      if (!ship || ship.type !== 'ship' || ship.alive === false) continue;
      const def = this._fittedDef(ship, 'wpn_debris_orbit_s');
      if (!def) {
        if (this._orbitRings.size > 0 && this._orbitRings.has(ship.id)) this._orbitRings.delete(ship.id);
        continue;
      }
      if (!attachmentsLoaded) {
        attachments = this._attachmentsService();
        attachmentsLoaded = true;
      }
      const prev = this._orbitRings.get(ship.id);
      if (!attachments || typeof attachments.create !== 'function') {
        if (prev) this._orbitRings.delete(ship.id);
        continue;
      }
      const cfg = def.debrisOrbit || {};
      const maxRocks = Math.max(1, Number(cfg.maxRocks) || 4);
      const captureR = Math.max(1, Number(cfg.captureRadius) || 150);
      const ring = prev || new Map();
      this._orbitRings.set(ship.id, ring);
      // A spent slot reads honestly empty: dead rocks and broken latches free their slot,
      // and only the room's own loose debris can refill it.
      for (const [rockId, attachmentId] of ring) {
        const rock = this._entityGetter(rockId);
        const live = attachments.get
          ? attachments.get(attachmentId)
          : (state.combat && state.combat.attachments && state.combat.attachments.byId
            ? state.combat.attachments.byId[attachmentId] : null);
        if (!rock || rock.alive === false || !live || live.state !== 'active') ring.delete(rockId);
      }
      if (ring.size >= maxRocks) continue;
      if (!engaged) engaged = this._debrisOrbitEngagedIds(state);
      const speed = Number(cfg.rockSpeed) || 0;
      const list = state.entityList || ships;
      const claims = [];
      for (const rock of list) {
        if (ring.size >= maxRocks) break;
        if (!rock || rock.alive === false || rock.id === ship.id) continue;
        if (!DEBRIS_ORBIT_ROCK_TYPES.has(rock.type)) continue;
        if (ring.has(rock.id)) continue;
        // A body mid-hand is not loose debris: NPC job lines ride on the data flags, the
        // client's latch/lock and every live kernel clamp ride on the engaged-id set.
        const rd = rock.data || {};
        const rf = rock.flags || {};
        if (rf.tethered === true || rd.tethered === true || rd.npcMasslineLatch === true) continue;
        if (rd.npcTowedByJobId != null) continue;
        if (engaged.has(rock.id)) continue;
        const dx = rock.pos.x - ship.pos.x, dz = rock.pos.z - ship.pos.z;
        const dist = Math.hypot(dx, dz);
        if (!(dist > 0) || dist > captureR) continue;
        const created = attachments.create({
          defId: 'attachment_salvage_clamp',
          ownerId: ship.id,
          targetId: rock.id,
          actionInstanceId: 'debris_orbit',
        });
        if (!created || created.ok !== true) continue;
        ring.set(rock.id, created.attachment.id);
        engaged.add(rock.id);
        // One tangential nudge: the clamp then does the orbiting — velocity is handed to the
        // latched body through the same impulse authority every other weapon uses, once.
        if (speed > 0) {
          const tx = -dz / dist, tz = dx / dist;
          deliverPhysicalImpulse(state, rock,
            { x: tx * speed * (rock.mass || 1), z: tz * speed * (rock.mass || 1) },
            { actorId: ship.id, weaponId: 'wpn_debris_orbit_s', tag: 'debris_orbit_claim', appliedTick: state.tick });
        }
        claims.push(rock.id);
      }
      if (claims.length && this.bus) {
        this.bus.emit('weapons:debrisOrbitClaimed', { ownerId: ship.id, rocks: claims, ringSize: ring.size });
      }
    }
    return attachmentsLoaded;
  },

  _attachmentsService() {
    const kernel = getCombatKernel(this.ctx);
    return kernel && kernel.attachments ? kernel.attachments : null;
  },

  // Ids the ring must never claim: the client's own live latch and salvage-beam lock (mirrored
  // on state.player, never stamped on the body) plus every active kernel attachment's target —
  // a rock already on a line belongs to that line however the line was made.
  _debrisOrbitEngagedIds(state) {
    const ids = new Set();
    const player = state && state.player;
    if (player) {
      const tether = player.tether;
      if (tether && tether.active && tether.targetId != null) ids.add(tether.targetId);
      if (player.miningTargetId != null) ids.add(player.miningTargetId);
    }
    const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (byId) {
      for (const attachment of Object.values(byId)) {
        if (attachment && attachment.state === 'active' && attachment.targetId != null) {
          ids.add(attachment.targetId);
        }
      }
    }
    return ids;
  },

  _fittedDef(ship, defId) {
    const data = ship && ship.data;
    if (!data) return null;
    const fittings = Array.isArray(data.fittings) ? data.fittings : null;
    if (fittings) {
      for (let i = 0; i < fittings.length; i++) {
        if (fittings[i] === defId) return this._byId.get(defId) || null;
      }
    }
    const weapons = Array.isArray(data.weapons) ? data.weapons : null;
    if (weapons) {
      for (let i = 0; i < weapons.length; i++) {
        const w = weapons[i];
        if (w && w.defId === defId) return this._byId.get(defId) || null;
      }
    }
    return null;
  },

  // ── SEED-SW-23 Glaive ─────────────────────────────────────────────────────────────
  // One redirect per bolt: the outward leg ends at its authored range and the bolt points
  // back through the thrower's position once. After it crosses that point the arc is spent —
  // no homing, no second turn — and the bolt expires there: nothing outlives its return.
  // Pierce on the spec is what lets each pass land on a different body.
  _tickReturnArc(dt, state) {
    void dt;
    const projectiles = ordnanceLane(state);
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p || p.type !== 'projectile' || !p.data || !p.data.returnArc) continue;
      const arc = p.data.returnArc;
      if (arc.phase === 'done') continue;
      if (p.alive === false) { arc.phase = 'done'; continue; }
      const owner = this._entityGetter(p.ownerId != null ? p.ownerId : p.data.ownerId);
      if (!owner || owner.alive === false || !owner.pos) { arc.phase = 'done'; continue; }
      stepReturnArc(p, arc, owner, state.tick);
    }
  },

  // --- helpers ---

  // Current target for a ship: explicit combat.targetId, else the player's gun target.
  //
  // For the player the gun target is NOT simply state.player.targetId — a line on a hostile claims
  // the guns (masslineOwnsGuns). Resolving it here is what keeps the missile LOCK (_tickLock) on the
  // same ship the missile will actually launch at: the launch path uses `forceTarget` — the tethered
  // hostile — while the lock used to build on the selection, so the player locked one ship and fired
  // at another. state.player.targetId itself is left alone; it is the player's selection and it also
  // aims Massline throws.
  _resolveTarget(e) {
    const combat = e.data && e.data.combat;
    let id = combat && combat.targetId != null ? combat.targetId : null;
    if (id == null && e.id === this.state.playerId) {
      const tethered = tetheredGunTarget(this.state);
      if (tethered) return tethered.alive ? tethered : null;
      return lockedBody(this.state);
    }
    if (id == null) return null;
    const t = this.helpers.getEntity(id) || rowBody(this.state, id);
    return t && t.alive ? t : null;
  },

  // Iterative lead/intercept (2 passes); falls back to aim-direct if the shot can't catch up.
  // Uses the shared simulation lead solver for consistent interception.
  _leadAngle(shooter, tgt, projSpeed) {
    return solveLeadAngle(shooter, tgt, projSpeed);
  },

  // The socket moves with the hull, independent of gun bearing.
  _arcadeMountAngle(e, w, target, speed, fitted = null) {
    const origin = fitted || this._muzzle(e, w, e.rot);
    return speed > 0 ? solveMountLead(origin, e.vel, target, speed, false, isAirborne(e) || isAirborne(target))
      : bearingFrom(origin, target.pos, e.rot);
  },

  // Approx gaussian spread (sum of two uniforms) in radians, from our own deterministic stream.
  _spread(spreadDeg) {
    if (!spreadDeg) return 0;
    // A mount serviced without init() (a direct focused fixture) has no weapons stream to draw
    // from; the production system always binds one in init(). Never crash the shot for it.
    if (typeof this._rng !== 'function') return 0;
    const g = (this._rng() + this._rng() - 1); // ~[-1,1], triangular
    return g * spreadDeg * RAD;
  },

  // CW-WPN item 4: a turret is a traversing cradle, not a hull-locked gun. `w._turretAngle` is
  // the barrel's current world bearing; it steps toward the requested aim at the slew limit and is
  // dragged inside its stops when the hull turns under it. Player turrets keep their authored
  // instant aim (the ring is the player's own hand); enemy capital/heavy mounts get the real cradle.
  _isTurretMount(w, def) {
    const tracking = (w && w.tracking) || (def && def.tracking) || 'fixed';
    return !!(w && (w.facing === 'turret' || tracking === 'auto_turret'));
  },

  _stepTurretBearing(e, w, def, aimAngle, dt) {
    const arc = w.gimbalArc != null ? w.gimbalArc
      : (def && def.turretArcDeg ? def.turretArcDeg * RAD : Math.PI);
    const half = Math.max(0, arc) / 2;
    const bearingRaw = e?.rot;
    const hull = Number.isFinite(bearingRaw) ? bearingRaw : 0;
    const solve = Number.isFinite(aimAngle) ? aimAngle : hull;
    let bearing = Number.isFinite(w._turretAngle) ? w._turretAngle : hull;
    const maxStep = TURRET_SLEW_RAD_S * (Number.isFinite(dt) && dt > 0 ? dt : 1 / 60);
    if (arc >= TWO_PI - 1e-6) {
      // A full ring takes the short way round.
      const delta = wrapAngle(solve - bearing);
      if (delta > maxStep) bearing += maxStep;
      else if (delta < -maxStep) bearing -= maxStep;
      else bearing = solve;
      w._turretAngle = bearing;
      return bearing;
    }
    // A bounded cradle traverses in hull-relative angle INSIDE its stops (agy2 delta review): the
    // world-space short way can point through the dead zone, and clamping that step back to the
    // stop pinned a 180-degree battery at +90 forever while its target crossed to -90.
    const rel = Math.max(-half, Math.min(half, wrapAngle(bearing - hull)));
    const solveRel = Math.max(-half, Math.min(half, wrapAngle(solve - hull)));
    const d = solveRel - rel;
    const relNext = Math.abs(d) <= maxStep ? solveRel : rel + Math.sign(d) * maxStep;
    bearing = hull + relNext;
    w._turretAngle = bearing;
    return bearing;
  },

  // ---- Phase 2: hardpoint facing + gimbal + muzzle offsets --------------------------------

  // World-space fire direction for a FIXED hardpoint: base = nose + the mount's facing offset,
  // then blend toward the requested aim angle, clamped to the mount's gimbal arc. A touch of
  // deterministic spread is layered on last. Result is the actual projectile heading.
  _hardpointDir(e, w, aimAngle, spreadDeg) {
    const facingAngle = w.facingAngle || 0;
    const base = e.rot + facingAngle;            // where the gun physically points
    // OVH-07 Orbit-Fire: an anchored-orbit shooter swings fixed mounts inside ±110°.
    // Latched to an ordinary TOW/TUG mass or unlatched, the authored cone is unchanged.
    const authoredArc = (w.gimbalArc != null ? w.gimbalArc : 0);
    const arc = isAnchoredOrbitShooter(this.state, e)
      ? Math.max(authoredArc, ORBIT_FIRE_GIMBAL_RAD) : authoredArc;
    let dir = base;
    if (arc > 0) {
      const diff = wrapAngle(aimAngle - base);   // signed shortest delta toward the aim
      const clamp = Math.max(-arc, Math.min(arc, diff));
      dir = base + clamp;                        // gimbal-assist toward aim, locked to the cone
    }
    if (spreadDeg) dir += this._spread(spreadDeg);
    return dir;
  },

  // The round leaves the weapon socket. Aim, spread, and lead change the heading only.
  _muzzle(e, w, dir) {
    const socket = w?.intrinsic
      ? discEmitter(e.pos, e.radius, Number.isFinite(dir) ? dir : e.rot || 0, w.slotIndex)
      : modelTruthShotOrigin(e, w);
    return flightSocket(e, socket);
  },

  flashOrigin(e, w) {
    const socket = modelTruthFlashOrigin(e, w);
    return socket ? flightSocket(e, socket) : this._muzzle(e, w, e.rot || 0);
  },

  // Representative projectile speed of the player's primary weapon. Massline tether fire control
  // uses this when a caller does not provide an explicit speed for its constrained lead solution.
  _playerProjectileSpeed(player) {
    const ws = player.data && player.data.weapons;
    if (ws) {
      for (const w of ws) {
        const def = this._byId.get(w.defId);
        const sp = effectiveProjectileSpeed(this.state, player, w, def, { fallback: 0 });
        if (sp && sp > 0) return sp;
      }
    }
    return 360;
  },

};

void DEG2;
void TWO_PI;

function isLiveLabSession(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'lab' && run.phase !== 'inactive');
}

function refillLabPlayerHeat(state) {
  if (!isLiveLabSession(state)) return;
  if (!state || state.playerId == null || !state.entities || typeof state.entities.get !== 'function') {
    return;
  }
  const player = state.entities.get(state.playerId);
  if (!player) return;
  const mounts = player.data && player.data.weapons;
  if (!Array.isArray(mounts)) return;
  for (let i = 0; i < mounts.length; i++) {
    const mount = mounts[i];
    if (mount) mount._heat = 0;
  }
}

function liveVectorMineList(state) {
  const index = entityIndexObject(state);
  if (index && Array.isArray(index.vectorMines)) return index.vectorMines;
  return (state && state.entityList) || [];
}

/** A gun's launch reserve is spent at the muzzle. No target enters a bullet's flight. */
export function launchVelocity(angle, projSpeed, shooterVel, pitch = null) {
  return aimTrueProjectileVelocity(angle, projSpeed, shooterVel, pitch, true);
}

/** A missile may finish its old solution. It may not adopt a body that reused the target id. */
export function guidanceAcceptsTarget(data, target) {
  if (!data || !target) return false;
  if (data.targetGeneration == null) return true;
  return targetIdentityGeneration(target) === data.targetGeneration;
}

function weaponBankDisabled(subsystemId, runtime) {
  const sub = runtime?.subsystems?.[subsystemId];
  return runtime?.capabilities?.weapon === false || sub?.effectiveDisabled === true || sub?.destroyed === true;
}

function weaponMisfireChance(runtime, tick) {
  const ionized = runtime?.statuses?.[IONIZED_STATUS_ID];
  return ionized && !ionized.pending && !(Number.isInteger(tick)
    && Number.isInteger(ionized.expiresTick) && ionized.expiresTick <= tick)
    ? IONIZED_CONTROL_EFFECTS.weaponMisfireChance : undefined;
}

export function weaponBankReadiness(mount, runtime, tick = null) {
  const subsystemId = mount?.subsystemId || 'subsystem_weapon';
  const disabled = weaponBankDisabled(subsystemId, runtime);
  const ready = !disabled && !(mount?._cooldown > 0)
    && !(Number.isFinite(mount?.heatMax) && mount.heatMax > 0 && (mount._heat || 0) >= mount.heatMax);
  const misfireChance = weaponMisfireChance(runtime, tick);
  return {
    subsystemId, disabled, ready,
    advertised: disabled ? 'disabled' : (ready ? 'ready' : 'not_ready'),
    ...(misfireChance === undefined ? null : { misfireChance }),
  };
}

function weaponShotMisfires(state, chance) {
  return chance > 0 && state.rng() < chance;
}

function combatRuntimeOf(state, entity) {
  const bag = state && state.combat && state.combat.entities;
  // Numeric keys coerce inside the dictionary lookup — String(id) would allocate
  // a boxed key per weapon-tick per ship for the same answer.
  if (bag && entity && entity.id != null && bag[entity.id]) return bag[entity.id];
  return (entity && entity.data && entity.data.combatRuntime) || null;
}

function missileDecoyAim(d) {
  if (!d || d.diverted !== true || !d.divertPos) return null;
  const x = d.divertPos.x;
  const z = d.divertPos.z;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return d.divertPos;
}

// RW-02 towed lure (choir-bell decoy). A hot payload riding the player's Massline steals
// seekers that are homing on the cold hull — through the SAME diverted/divertPos
// vocabulary countermeasures owns, never a parallel steering path. The lure's heat/noise
// signature lives on the towed body's own data (the Eighth Bell's runtime stamps it when
// she tolls); the threshold is the authored contract on the towed_lure signature row.
// The claim is revocable: a severed line, a consumed payload, or a cooled lure clears
// ONLY a lure-owned divert (chaff and cloak breaks keep their authority), so acquisition
// returns to the hull. No active player tether and no flare drum alight, or no signature at all, means this
// function returns before touching the round — the no-lure seeker path is byte-identical.
function refreshTowedLureDivert(state, d, at) {
  if (!d || d.kind !== 'missile') return;
  // Another owner already holds this round (chaff, decoy buoy, cloak break): the lure
  // never fights it. Our own claim is the one exception — it needs its per-tick refresh.
  if (d.diverted === true && d.lureDiverted !== true) return;
  const pair = playerTowedLure(state, state?.player?.tether, state?.player?.strange?.lit);
  const towed = pair && pair.towed;
  const lure = pair && pair.lure;
  // Release: the line is gone, the payload is consumed, it cooled below the authored
  // threshold, or the round is no longer answering the hull it stole. Clear only the
  // lure's own divert so a chaff steal or a finished cloak break survives the release.
  if (d.lureDiverted === true) {
    const hullId = d.lureHullId;
    const holds = lure && lure.hot === true && d.targetId === hullId
      && towed && towed.alive !== false && towed.id === d.lureTowedId;
    if (!holds) {
      const owned = d.diverted === true && d.targetId === hullId && d._cloakTurnRate == null;
      d.lureDiverted = false;
      d.lureHullId = null;
      d.lureTowedId = null;
      if (owned) {
        d.diverted = false;
        d.divertPos = null;
      }
      return;
    }
    // Still held: ride the live lure — a towed payload keeps moving under the tow.
    if (towed.pos) d.divertPos = { x: towed.pos.x, z: towed.pos.z };
    return;
  }
  // Acquire: only a round still homing on the towing hull answers a newly hot lure.
  if (!lure || lure.hot !== true) return;
  if (d.targetId !== (state && state.playerId)) return;
  if (!towed.pos || !lureReaches(pair, at)) return;
  d.lureDiverted = true;
  d.lureHullId = d.targetId;
  d.lureTowedId = towed.id;
  d.diverted = true;
  d.divertPos = { x: towed.pos.x, z: towed.pos.z };
}

// The signature read itself is shared in src/ai/towedLure.js — the same pure function serves
// this divert and the ship-side pursuit claim there (one read owner, one authored threshold).

function holdsLock(e, playerId) {
  const combat = e.data?.combat;
  return combat?.lockTarget === playerId && combat.lockProgress >= 1;
}

function npcWeaponsNeedTick(e, state) {
  const data = e && e.data;
  const plant = data && data.momentumSinkPlant;
  if (plant && plant.active) return true;
  // A live missile lock is mid-bleed business: a darkened target's lock decays on the cloak
  // window inside _tickLock, so the ship cannot sleep through it — and _publishIncomingLock
  // must see the drop or the player's MISSILE LOCK warning stays lit for good.
  const combat = data && data.combat;
  if (combat && combat.lockTarget != null && (combat.lockProgress || 0) > 0) return true;
  const ws = data && data.weapons;
  if (!ws) return false;
  const now = state?.simTime || 0;
  for (const w of ws) {
    if (w._cooldown > 0 || w._heat > 0 || isMountLocked(w, now)) return true;
  }
  return false;
}

function npcFireTargetVisibleOnPlayerRadar(e, state) {
  const combat = e && e.data && e.data.combat;
  if (!state || !combat || combat.targetId !== state.playerId) return true;
  const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos || !e.pos) return true;
  // Player sensor fittings extend observation, not the early-flight hostile engagement ring.
  const range = NPC_FIRE_PLAYER_RADAR_RANGE;
  const pad = (player.radius || 0) + (e.radius || 0);
  const dx = e.pos.x - player.pos.x;
  const dz = e.pos.z - player.pos.z;
  return dx * dx + dz * dz <= (range + pad) * (range + pad);
}

function liveAttackForProjectile(host, projectile) {
  if (projectile?.type !== 'projectile' || projectile.alive === false) return null;
  const live = host._attackLive?.get(projectile);
  return live && live.projectileId === projectile.id && live.projectileGeneration === occupantGenerationOf(projectile)
    ? live : null;
}

function trackLiveAttack(host, projectile, spec, runtime) {
  // A shot owns its runtime until consumed or retired. The lineage owns
  // the remaining procs, including any shared by siblings.
  const live = host._attackLive ??= new WeakMap();
  live.set(projectile, {
    projectileId: projectile.id,
    projectileGeneration: occupantGenerationOf(projectile),
    spec,
    runtime,
    causalMeta: causalMetaForSpec(spec),
  });
}

const PHYSICAL_CONTACTS = new WeakMap();

export function applyProjectilePhysicalContact(host, payload) {
  const state = host && host.state;
  if (!state || !payload || payload.physicalDelivered) return;
  const projectile = projectileAtContact(state, payload);
  if (projectile) deliverProjectileContact(host, payload, projectile);
}

function deliverProjectileContact(host, payload, projectile) {
  const state = host.state;
  const target = state.entities?.get(payload.targetId);
  if (!target || target.alive === false || !targetGenerationMatches(payload, target)) return;
  const stamp = `${state.tick}:${target.id}`;
  if (PHYSICAL_CONTACTS.get(projectile) === stamp) return settlePhysicalPacket(payload, null);
  PHYSICAL_CONTACTS.set(projectile, stamp);
  let appliedImpulse = null;
  const data = projectile.data || {};
  const packet = payload.damagePacket || payload.packet || data.damagePacket;
  const impulse = packet?.impulse || payload.impulse;
  const impulseVector = projectileContactVector(state, projectile, payload);
  const { x: ix, z: iz } = impulseVector;
  const source = packet?.source || {};
  const actorId = payload.ownerId ?? projectile.ownerId;
  const swarmAllyPlink = actorId !== state.playerId
    && target.team != null && projectile.team != null && target.team === projectile.team
    && target.data && target.data.runCohort === 'survival';
  if (!swarmAllyPlink && (ix || iz)) {
    const provenance = { actorId, weaponId: data.weaponId, tag: source.impulseProvenance || 'weapon_hit', appliedTick: state.tick };
    // Ruling 2026-11-20: a kick gun pushes a loose rock by its size class (gunFamilies.rockKickSpeed):
    // the reference momentum is that speed × the rock's own mass, so a mid rock leaves at a lethal
    // speed and a huge one does not move. Guns without rockKickDv keep the authored momentum.
    const envBody = isEnvironmentalBody(target);
    // Rocks only (asteroids): payloads, wrecks and debris keep the authored momentum.
    const rockSpeed = envBody && target.type === 'asteroid'
      ? rockKickSpeed(rockKickDef(data.weaponId), Number(target.radius) || Number(target.physicsBody?.radius) || 0) : null;
    const rockMass = rockSpeed != null ? Number(resolvePhysicsBodySpec(target)?.mass) || 0 : 0;
    const referenceImpulse = !envBody ? undefined
      : (rockSpeed != null ? rockSpeed * rockMass : source.environmentImpulse);
    const hitGeo = packet?.hit || (payload.pos ? { pos: payload.pos } : null);
    const leverArm = measureHitLeverArm(target, impulseVector, hitGeo);
    // The raw cross product saturates a concussion round's yaw limit a
    // fraction of a unit off centre. Grade the limit by the actual strike
    // line, leaving the full forward launch and the solver's sign intact.
    let maxTorque = packet?.tumbleTorque;
    if (actorId === state.playerId && leverArm != null && maxTorque > 0
      && (provenance.tag === 'concussion_slug' || provenance.tag === 'concussion_slug_s')) {
      maxTorque *= Math.abs(leverArm);
    }
    const delivery = deliverPhysicalImpulseDetailed(state, target, impulseVector,
      { ...provenance, provenance, point: payload.pos, maxTorque },
      // Scenery contacts obey the same authored momentum as the damage route.
      { port: host.helpers?.combatPhysics, scaleEnvironment: false, referenceImpulse });
    if (envBody && rockSpeed > 0 && delivery.accepted && target.data && provenance.actorId === state.playerId) {
      // A rock sent by the player's shot is energised: what it hits is the player's doing.
      target.data.energisedUntil = (Number(state.simTime) || 0) + 3;
      target.data.energisedHop = 0;
    }
    if (delivery.accepted) {
      appliedImpulse = { x: delivery.impulse.x, z: delivery.impulse.z };
      // OVH-01c1 kick stamp — "a body you kicked" is the player-authored slice of this same
      // provenance record: { by, at, impulse } written once, here, the player-projectile impulse
      // site. Fresh for KICK_STAMP_WINDOW_S of sim time (readKickStamp).
      const playerKick = provenance.actorId === state.playerId && target.id !== state.playerId;
      const kickMagnitude = Math.hypot(delivery.impulse.x, delivery.impulse.z);
      recordImpulseProvenance(target, {
        ...provenance,
        magnitude: kickMagnitude,
        ...(playerKick ? {
          by: provenance.actorId,
          at: Number.isFinite(state.simTime) ? state.simTime : 0,
          impulse: { x: delivery.impulse.x, z: delivery.impulse.z },
          kickHops: 0,
        } : {}),
      });
      // OVH-01c1 bruiser_stagger — a body the player kicked cannot fire for 1 s of sim time.
      // weapons owns the NPC fire gate (the `firing` read below); the stamp is plain data on
      // the victim's own data bag so save/load and entity lifecycle behave like arenaSlamAt.
      // PT-FIX-B: only a real kick staggers (the Bruiser chain's floor, so a Pew/Hose stream can
      // never gun-lock a hull), and a boss is never stun-locked.
      const bossData = target.data;
      const bossTarget = !!(bossData && bossData.boss != null); // a boss is never stun-locked
      if (playerKick && pilotHas(state, 'bruiser_stagger')
        && kickMagnitude >= STAGGER_MIN_KICK_IMPULSE && !bossTarget
        && (target.type === 'ship' || target.type === 'drone')) {
        const bag = target.data || (target.data = {});
        bag.kickStaggerUntil = (Number.isFinite(state.simTime) ? state.simTime : 0) + 1;
      }
      if (target.id !== state.playerId) {
        const owner = state.entities.get(provenance.actorId);
        publishHitstunImpulse(host.bus, { source: 'gun', victimId: target.id, attackerId: provenance.actorId,
          attackerMass: Number(owner?.physicsBody?.mass ?? owner?.mass) || 1,
          victimMass: Number(target.physicsBody?.mass ?? target.mass) || 1, deltaV: delivery.deltaV,
          dirX: ix, dirZ: iz, hitSide: signedHitSide(target, impulseVector, hitGeo, target.id),
          leverArm, provenance, tick: state.tick });
      }
    }
  }
  settlePhysicalPacket(payload, appliedImpulse);
  // Reflected and split contacts still transfer heat/status once through their independent owner.
  if (opticMaterialOf(target) && packet && host.helpers?.routeCombatDamage) {
    host.helpers.routeCombatDamage({ attackerId: payload.ownerId ?? projectile.ownerId, targetId: target.id,
      targetGeneration: occupantGenerationOf(target),
      packet: { ...packet, channels: {}, impulse: null }, origin: { kind: 'weapon', id: data.weaponId } });
  }
  if (projectile.data?.splashRadius > 0) splashFrom(host, projectile, {
    center: { x: payload.pos?.x ?? target.pos.x, z: payload.pos?.z ?? target.pos.z },
    baseImpulse: Number(impulse?.magnitude) || Math.hypot(ix || 0, iz || 0),
    ownerId: payload.ownerId, excludeId: target.id,
  });
}

/**
 * The one splash: a radial shove and a falling-off packet for every body in reach, and the same blast
 * for the pack (schedulePhysicalBlast carries it there). Three ways in: a round struck a hull, struck
 * a mite, or was stopped by a shield pylon wall. Plain slugs have no splash and do nothing here.
 */
function splashFrom(host, projectile, { center, baseImpulse, ownerId = null, excludeId }) {
  const { state, helpers } = host;
  const data = projectile.data || {};
  const radius = Number(data.splashRadius) || 0;
  if (!(radius > 0)) return;
  const actorId = ownerId ?? projectile.ownerId;
  const damage = Number(data.splashDmg) || (Number(data.damage) || 0) * 0.5;
  const damageType = data.damageType || 'explosive';
  schedulePhysicalBlast(state, { center, radius, helpers, excludeId,
    payload: { kind: 'weapon_splash', sourceId: actorId, sourceLife: data.attackSource?.life ?? null, sourceTeam: data.attackSource?.team ?? projectile.team, weaponId: data.weaponId, baseImpulse, damage, damageType },
    onBody: body => {
      const dx = body.pos.x - center.x, dz = body.pos.z - center.z;
      const dist = Math.hypot(dx, dz);
      const fall = Math.max(0, 1 - Math.max(0, dist - (body.radius || 0)) / radius);
      const nx = dist > 1e-4 ? dx / dist : 0, nz = dist > 1e-4 ? dz / dist : 1;
      if (deliverPhysicalImpulse(state, body, { x: nx * baseImpulse * fall, z: nz * baseImpulse * fall },
        { actorId, weaponId: data.weaponId, tag: 'weapon_splash', appliedTick: state.tick },
        { scaleEnvironment: false })) {
        publishBlastShove(host.bus, state, body, { nx, nz, magnitude: baseImpulse * fall,
          ownerId: actorId, weaponId: data.weaponId, tag: 'weapon_splash' });
      }
      helpers?.routeCombatDamage?.({ attackerId: actorId, targetId: body.id,
        targetGeneration: occupantGenerationOf(body),
        packet: scalarHitToDamagePacket({ damage: damage * fall, damageType, pos: center, source: { kind: 'weapon_splash', weaponId: data.weaponId } }),
        origin: { kind: 'weapon', id: data.weaponId } });
    },
  });
}

function splashImpulseOf(projectile) {
  const packet = projectile?.data?.damagePacket || projectile?.data?.packet;
  return Number(packet?.impulse?.magnitude) || 0;
}

/** A splash round stopped by a shield pylon wall bursts just off it, on the attacker's side. */
function detonateInterceptedSplash(host, payload) {
  const projectile = host?.state?.entities?.get(payload?.projectileId);
  if (!projectile) return;
  splashFrom(host, projectile, { ownerId: payload.ownerId, baseImpulse: splashImpulseOf(projectile),
    center: { x: payload.x + (payload.nx || 0) * 0.75, z: payload.z + (payload.nz || 0) * 0.75 } });
}

function releaseIdleOpticBook(host, book) {
  if (book.liveProjectiles === 0 && !book.beamHeld && host._opticFamilies?.get(book.familyId) === book) {
    host._opticFamilies.delete(book.familyId);
  }
}

function trackOpticProjectile(host, book, projectile) {
  if (!projectile || typeof projectile !== 'object' || projectile.alive === false
      || host._opticFamilies?.get(book.familyId) !== book) return;
  const owners = host._opticProjectileOwners || (host._opticProjectileOwners = new WeakMap());
  if (owners.has(projectile)) return;
  owners.set(projectile, book);
  book.liveProjectiles++;
}

function spawnOpticChildren(host, book, parent, rays) {
  if (!rays || typeof host.helpers?.spawnEntity !== 'function') return;
  // One reservation for the whole fan — reserving N up front retires the same
  // oldest-beyond-cap set the per-ray reserve(1)s would have, without rescanning
  // the projectile lane per child. The per-child reserve stays as the safety net
  // (a spawn listener could mint another projectile mid-fan).
  if (rays.length) reserveProjectileCapacity(host.state, rays.length, parent);
  for (const ray of rays) {
    reserveProjectileCapacity(host.state, 1, parent);
    const child = host.helpers.spawnEntity(opticChildSpec(parent, ray));
    trackOpticProjectile(host, book, child);
  }
}

function handleOpticProjectileHit(host, payload) {
  const state = host && host.state;
  if (!state || !payload || payload.projectileId == null || payload.targetId == null) return false;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return false;
  const target = entities.get(payload.targetId);
  if (!targetGenerationMatches(payload, target) || !opticMaterialOf(target)) return false;
  // Impulse listeners can retire the bolt. Resolve again at this boundary for optics only.
  const projectile = projectileAtContact(state, payload);
  if (!projectile || projectile.alive === false || projectile.type !== 'projectile') return false;
  if (!host._opticFamilies) host._opticFamilies = new Map();
  const book = opticBookFor(host._opticFamilies, opticFamilyIdOf(projectile));
  trackOpticProjectile(host, book, projectile);
  const bus = host.bus;
  const plan = settleOpticContact(projectile, target, payload, book, {
    simTime: Number.isFinite(state.simTime) ? state.simTime : 0,
    ledger: opticSpendLedger(state),
    emit: bus ? (name, event) => bus.emit(name, event) : null,
  });
  if (!plan) return false;
  const live = liveAttackForProjectile(host, projectile);
  if (plan.reason === 'material_budget' && live?.runtime?.remaining?.bounces > 0) return false;
  // A discharged prism joins the rekindle watch — the quiet clock is what it needs, not ticks.
  if (plan.spentAt != null) {
    if (!host._opticSpent) host._opticSpent = new Set();
    host._opticSpent.add(target.id);
  }
  if (plan.kind === 'reflect') {
    if (live?.spec?.trajectory?.afterBounceSteer) {
      const nearby = collectAttackCandidates(state, projectile.pos, projectile.data?.maxDistance || 600, host._attackQueryScratch || [], projectile.ownerId, projectile.data?.attackSource?.team ?? projectile.team, projectile.data?.attackSource?.life ?? null);
      applyReflectedVelocity(projectile, steerAfterBounce(plan.velocity, payload.pos || projectile.pos, live.spec, nearby, live.runtime?.visited));
    }
  }
  addEnvironmentHeat(state, target, Number(payload.damagePacket?.channels?.thermal) || Number(payload.packet?.channels?.thermal) || 0, { actorId: projectile.ownerId });
  // Prism/absorb consume the bolt: drop traited live state so splinters never inherit a parent
  // AttackSpec resolve. Reflect keeps the same body — leave _attackLive for a later non-optic hit.
  if (plan.kind !== 'reflect' && live && host._attackLive.get(projectile) === live) host._attackLive.delete(projectile);
  if (plan.kind === 'prism') spawnOpticChildren(host, book, projectile, plan.rays);
  emitOpticContact(host.bus, plan, projectile, target, payload.pos);
  return true;
}

// Beams share the same contact semantics as rounds, including a deck-height hit on an elevated body.
function emitOpticContact(bus, plan, projectile, target, point, beam = false) {
  if (!bus) return;
  const pos = Number.isFinite(point?.x) ? combatEventPosition(point, target.pos?.y)
    : (target.pos ? combatEventPosition(target.pos) : null);
  bus.emit('optic:contact', {
    kind: plan.kind, reason: plan.reason, materialId: plan.materialId,
    projectileId: projectile.id, targetId: target.id, ownerId: projectile.ownerId ?? null,
    pos, rays: plan.rays?.length ?? 0, spent: plan.spentAt != null,
    ...(beam ? { via: 'beam' } : null),
  });
}

/**
 * §24 "Beams and missiles": a continuous beam has no projectile body, so combat's beam sweep
 * (which owns "the first body on the ray") hands the contact here as an 'optic:beamContact'
 * request. The beam arrives as a bolt-shaped shim (opticBeamBolt) carrying the mount's burst
 * family — the same settle rules apply: live diamond throws the ring once and spends, stone,
 * spent and metal eat the ray (a beam never reflects — there is no body to send back). Sets
 * req.handled so combat knows the surface consumed the beam.
 */
function handleOpticBeamContact(host, req) {
  const state = host && host.state;
  const beam = req && req.beam;
  if (!state || !beam || req.targetId == null) return;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return;
  const target = entities.get(req.targetId);
  if (!target || target.alive === false || !targetGenerationMatches(req, target) || !opticMaterialOf(target)) return;
  const owner = beam.ownerId != null ? entities.get(beam.ownerId) : null;
  const pseudo = opticBeamBolt(beam, { pos: req.pos }, owner);
  pseudo.data.attackSource = { id: beam.ownerId,
    life: beam.sourceLife === undefined ? occupantGenerationOf(owner) : beam.sourceLife,
    team: beam.sourceTeam ?? owner?.team ?? null };
  if (!host._opticFamilies) host._opticFamilies = new Map();
  const book = opticBookFor(host._opticFamilies, opticFamilyIdOf(pseudo));
  if (host._beamActiveMeta.get(beam.beamKey)?.opticFamilyId === book.familyId) book.beamHeld = true;
  const bus = host.bus;
  const impulse = req.beam?.damagePacket?.impulse;
  if (impulse && host.helpers?.routeCombatDamage) host.helpers.routeCombatDamage({ attackerId: req.beam.ownerId, targetId: target.id, targetGeneration: occupantGenerationOf(target), packet: { ...req.beam.damagePacket, channels: {}, hit: { pos: req.pos, approach: { x: req.beam.to.x - req.beam.from.x, z: req.beam.to.z - req.beam.from.z } } }, origin: { kind: 'weapon', id: req.beam.weaponId } });
  const plan = settleOpticContact(pseudo, target, {
    pos: req.pos,
    normal: req.normal,
  }, book, {
    simTime: Number.isFinite(state.simTime) ? state.simTime : 0,
    ledger: opticSpendLedger(state),
    emit: bus ? (name, event) => bus.emit(name, event) : null,
  });
  if (!plan) {
    releaseIdleOpticBook(host, book);
    return;
  }
  addEnvironmentHeat(state, target, Number(beam.damagePacket?.channels?.thermal) || 0, { actorId: beam.ownerId });
  req.handled = true;
  // A discharged prism joins the rekindle watch — same as the bolt path.
  if (plan.spentAt != null) {
    if (!host._opticSpent) host._opticSpent = new Set();
    host._opticSpent.add(target.id);
  }
  if (plan.kind === 'prism') spawnOpticChildren(host, book, pseudo, plan.rays);
  releaseIdleOpticBook(host, book);
  emitOpticContact(host.bus, plan, pseudo, target, req.pos, true);
}

/**
 * Rekindle watch — a discharged prism heals after OPTIC_SPEND_QUIET sim-seconds untouched.
 * The watch is a Set of entity ids (bounded by cells actually burned), so the common frame
 * costs one size check, not an entity scan. Stale ids (despawned, healed by a contact) drop
 * out as they are met.
 */
function serviceOpticRekindle(host, state) {
  const watch = host._opticSpent;
  if (!watch || !watch.size) return;
  const now = Number.isFinite(state && state.simTime) ? state.simTime : 0;
  const entities = state && state.entities;
  const due = [];
  for (const id of watch) {
    const entity = entities && typeof entities.get === 'function' ? entities.get(id) : null;
    if (!entity || entity.alive === false || !entity.data || entity.data.opticMaterial !== 'spent') {
      watch.delete(id);
      continue;
    }
    if (opticRekindleDue(entity, now)) due.push(entity);
  }
  if (!due.length) return;
  const emit = host.bus ? (name, payload) => host.bus.emit(name, payload) : null;
  const rekindled = tickOpticRekindle(due, now, state.world && state.world.opticSpent, emit);
  for (const record of rekindled) if (record.targetId != null) watch.delete(record.targetId);
}

/** How far apart the two rounds of a RICOCHET leave the wall. */
const RICOCHET_TWIN_RAD = 0.35;
/** With this many shots in the air another one adds cost, not sight: the bounce keeps its one round. */
const RICOCHET_FULL_ROOM = 200;

function spawnSplitChildren(host, parent, spec, children, payload, turn = 0) {
  const helpers = host && host.helpers;
  if (!helpers || typeof helpers.spawnEntity !== 'function' || !Array.isArray(children)) return;
  const count = children.length;
  if (count) reserveProjectileCapacity(host.state, count, parent);
  for (let i = 0; i < count; i++) {
    const child = children[i];
    reserveProjectileCapacity(host.state, 1, parent);
    const spawned = spawnSplitBolt(helpers, parent, payload, child, i, count, turn);
    if (!spawned) continue;
    trackLiveAttack(host, spawned, spec, child.runtime);
    const remaining = child.runtime && child.runtime.remaining;
    if (remaining && (spawned.data?.hotStreak || remaining.bounces > 0 || remaining.pierces > 0)) {
      armAttackContinue(spawned);
    }
    if (count === 1) return spawned;
  }
}

function tetherAnchorIdOf(state) {
  const tether = state && state.player && state.player.tether;
  return tether && tether.targetId != null ? tether.targetId : null;
}

function applyAttackHopDamage(host, projectile, spec, hop) {
  const helpers = host && host.helpers;
  if (!helpers || typeof helpers.routeCombatDamage !== 'function') return;
  const scale = hop && hop.resolved && Number.isFinite(hop.resolved.scale) ? hop.resolved.scale : 1;
  const base = projectile && projectile.data && projectile.data.damagePacket;
  const packet = base
    ? { ...base, channels: base.channels ? { ...base.channels } : {} }
    : { statuses: [], channels: {} };
  if (scale !== 1 && packet.channels) {
    const keys = Object.keys(packet.channels);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      packet.channels[key] = (Number(packet.channels[key]) || 0) * scale;
    }
  }
  const statuses = hop && hop.resolved && Array.isArray(hop.resolved.statuses)
    ? hop.resolved.statuses.map((status) => ({ id: status.id, stacks: status.stacks }))
    : [];
  packet.statuses = statuses;
  if (hop.target.type === 'brood') {
    const damage = Object.values(packet.channels).reduce((sum, value) => sum + (Number(value) || 0), 0);
    helpers.pack.strikeTarget(hop.target.id, { damage, ownerId: projectile.ownerId });
    return;
  }
  helpers.routeCombatDamage({
    attackerId: projectile.ownerId,
    targetId: hop.target.id,
    targetGeneration: occupantGenerationOf(hop.target),
    packet,
    origin: { kind: 'weapon', id: projectile.data && projectile.data.weaponId },
  });
  void spec;
}

function emptyAttackMetrics() {
  return {
    specsCompiled: 0,
    cacheHits: 0,
    volleys: 0,
    rootsEmitted: 0,
    rootsSuppressed: 0,
  };
}

function ensureWeaponRuntime(host) {
  if (!host._diag) {
    host._diag = {
      autoFireSpatialQueries: 0,
      autoFireCandidates: 0,
    };
  }
  if (!host._attackSpecCache) host._attackSpecCache = new Map();
  if (!host._attackMetrics) host._attackMetrics = emptyAttackMetrics();
  if (!host._attackQueryScratch) host._attackQueryScratch = [];
}

function resetWeaponDiagnostics(diag) {
  if (!diag) return;
  diag.autoFireSpatialQueries = 0;
  diag.autoFireCandidates = 0;
}

// The measured silhouette is normalized once per hull and battery count. Synthetic bodies
// without a model row retain the radius-based fixture fallback. No scene queries in simulation.
const incineratorLaneCache = new WeakMap();
function measuredIncineratorLanes(row, count) {
  if (!row) return null;
  let byCount = incineratorLaneCache.get(row);
  if (!byCount) { byCount = new Map(); incineratorLaneCache.set(row, byCount); }
  if (byCount.has(count)) return byCount.get(count);
  const outline = row.collider?.outline, reference = Number(row.gameplay?.entityRadius);
  if (!Array.isArray(outline) || outline.length < 3 || !(reference > 0)) {
    byCount.set(count, null); return null;
  }
  const points = outline.map((radius, i) => {
    const angle = -Math.PI + ((i + 0.5) / outline.length) * Math.PI * 2;
    const n = Math.max(0, Number(radius) || 0) / reference;
    return { x: Math.cos(angle) * n, z: Math.sin(angle) * n };
  });
  const halfWidth = Math.min(Math.max(...points.map(p => p.z)), -Math.min(...points.map(p => p.z)));
  if (!(halfWidth > 0.05)) { byCount.set(count, null); return null; }
  const halfSpan = halfWidth * (count === 1 ? 0.50 : 0.73);
  const step = 2 * halfSpan / (2 * count - 1);
  const forwardAt = z => {
    let forward = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const dz = b.z - a.z;
      if (Math.abs(dz) < 1e-9) {
        if (Math.abs(z - a.z) < 1e-9) forward = Math.max(forward, a.x, b.x);
        continue;
      }
      const t = (z - a.z) / dz;
      if (t >= 0 && t <= 1) forward = Math.max(forward, a.x + (b.x - a.x) * t);
    }
    return forward;
  };
  const lanes = Array.from({ length: count * 2 }, (_, i) => {
    const z = -halfSpan + i * step;
    // Use the front skin at the actual lateral seat, not the central nose's x coordinate.
    // A small inset hides the aperture in the silhouette and prevents floating beams.
    return { z, x: Math.min(forwardAt(z), forwardAt(-z)) - 0.045 };
  });
  const result = lanes.every(p => Number.isFinite(p.x) && p.x > 0) ? lanes : null;
  byCount.set(count, result);
  return result;
}

/** Symmetric front apertures before roll and pitch. flightSocket applies them to both seats. */
export function incineratorBeamOrigins(ship, muzzle, ordinal = 0, batteryCount = 1) {
  const dir = Number.isFinite(ship.rot) ? ship.rot : 0;
  const c = Math.cos(dir), s = Math.sin(dir);
  const r = Math.max(2, Number(ship.radius) || 6);
  const count = Math.max(1, Math.trunc(batteryCount));
  const lane = Math.max(0, Math.min(count - 1, Math.trunc(ordinal)));
  const row = modelTruthRowForEntity(ship) || modelTruthRow(ship.data?.shipId);
  const measured = measuredIncineratorLanes(row, count);
  if (measured) return measured.slice(lane * 2, lane * 2 + 2).map(p => ({
    x: ship.pos.x + r * (c * p.x - s * p.z),
    z: ship.pos.z + r * (s * p.x + c * p.z),
    y: 0.35,
  }));
  const forward = Math.max(r * 0.52, (muzzle.x - ship.pos.x) * c + (muzzle.z - ship.pos.z) * s);
  const halfSpan = Math.max(1.2, r * (count === 1 ? 0.32 : 0.48));
  const step = 2 * halfSpan / (2 * count - 1);
  const port = -halfSpan + lane * 2 * step, starboard = port + step;
  const x = ship.pos.x + c * forward, z = ship.pos.z + s * forward;
  return [{ x: x - s * port, z: z + c * port, y: 0.35 },
    { x: x - s * starboard, z: z + c * starboard, y: 0.35 }];
}

/** One tick of a continuous beam: the authored packet plus its share of the armor window. */
export function beamDamagePacket(w, def, damage, damageType, dt) {
  const packet = buildWeaponDamagePacket(w, def, damage, damageType);
  if (dt > 0) packet.armorFlatScale = Math.min(1, dt / BEAM_ARMOR_PACKET_S);
  return packet;
}

export function buildWeaponDamagePacket(w, def, damage, damageType, pos = null, knockScale = 1) {
  const authoredStatuses = Array.isArray(w && w.statuses)
    ? w.statuses
    : (Array.isArray(def && def.statuses) ? def.statuses : null);
  const effective = {
    dmg: w.dmg != null ? w.dmg : def.dmg,
    impulsePerHit: w.impulsePerHit != null ? w.impulsePerHit : def.impulsePerHit,
    tumbleTorque: w.tumbleTorque != null ? w.tumbleTorque : def.tumbleTorque,
    impulseProvenance: w.impulseProvenance || def.impulseProvenance,
    pureImpulse: (w.pureImpulse ?? def.pureImpulse) === true,   // 03 §10 the Tumbler: no damage, full kick
  };
  if (knockScale !== 1) effective.impulsePerHit = (effective.impulsePerHit || 0) * knockScale;
  const impulseIdentity = resolveWeaponImpulseForHit(effective, damage);
  const packet = scalarHitToDamagePacket({
    damage,
    damageType,
    pos,
    penetration: w.armorPierce != null ? w.armorPierce : def.armorPierce,
    // Subsystem-targeting / shield-bypass verbs (EMP disable, spec §9). Authored on the weapon def;
    // 0/null for normal hull weapons.
    subsystemShare: w.subsystemShare != null ? w.subsystemShare : def.subsystemShare,
    shieldBypass: w.shieldBypass != null ? w.shieldBypass : def.shieldBypass,
    // Status applications are authored on the fitted weapon definition and cloned into every
    // projectile/beam packet. The damage router remains the sole status scheduler.
    statuses: authoredStatuses?.length ? authoredStatuses.map((status) => ({ ...status })) : [],
    impulse: impulseIdentity ? { magnitude: impulseIdentity.magnitude } : null,
    tumbleTorque: impulseIdentity ? impulseIdentity.tumbleTorque : 0,
  });
  // This source is born on the packet. Passing it through the general
  // caller-owned source option would immediately clone it a second time.
  const source = packet.source = {
    kind: 'weapon',
    weaponId: w.defId || def.id || null,
    impulseProvenance: impulseIdentity?.provenance || null,
  };
  const env = w.environmentImpulsePerHit ?? def.environmentImpulsePerHit;
  if (Number.isFinite(env)) source.environmentImpulse = env * (effective.dmg > 0 ? damage / effective.dmg : 1);
  return packet;
}

export const MOMENTUM_SINK_PLANT_PHASE = Object.freeze({
  idle: 0,
  planted: 1,
  tension: 2,
  released: 3,
});

export function createMomentumSinkPlantScratch() {
  return {
    active: false,
    phase: MOMENTUM_SINK_PLANT_PHASE.idle,
    anchorId: null,
    plantedTick: 0,
    expiresTick: 0,
    anchorX: 0,
    anchorZ: 0,
    frameVx: 0,
    frameVz: 0,
    awayX: 1,
    awayZ: 0,
    storedReceding: 0,
    cruiseSpeed: 0,
  };
}

export function isMomentumSinkAnchor(entity, planter) {
  if (!entity || entity.alive === false) return false;
  const type = entity.type;
  if (type === 'asteroid' || type === 'planet' || type === 'station') return true;
  if (entity.flags && (entity.flags.static === true || entity.flags.anchor === true)) return true;
  if (entity.physicsBody && entity.physicsBody.dynamic === false) return true;
  const mass = authoredMass(entity);
  if (type === 'ship' || type === 'drone') {
    const planterMass = planter ? authoredMass(planter) : 1;
    return mass >= Math.max(MOMENTUM_SINK_BUNGEE.minAnchorMass, planterMass * MOMENTUM_SINK_BUNGEE.capitalAnchorMassMult);
  }
  return mass >= MOMENTUM_SINK_BUNGEE.minAnchorMass;
}

export function ensureMomentumSinkPlant(planter) {
  if (!planter || !planter.data) return null;
  let plant = planter.data.momentumSinkPlant;
  if (!plant) {
    plant = createMomentumSinkPlantScratch();
    planter.data.momentumSinkPlant = plant;
  }
  return plant;
}

export function plantMomentumSinkBungee(plant, planter, anchor, tick) {
  if (!plant || !planter || !anchor) return false;
  if (!isMomentumSinkAnchor(anchor, planter)) return false;
  const pos = planter.pos;
  const apos = anchor.pos;
  if (!pos || !apos) return false;

  let awayX = pos.x - apos.x;
  let awayZ = pos.z - apos.z;
  let length = Math.hypot(awayX, awayZ);
  if (!(length > 1e-6)) {
    const vel = planter.vel;
    awayX = vel && Number.isFinite(vel.x) ? vel.x : 1;
    awayZ = vel && Number.isFinite(vel.z) ? vel.z : 0;
    length = Math.hypot(awayX, awayZ);
    if (!(length > 1e-6)) {
      awayX = 1;
      awayZ = 0;
      length = 1;
    }
  }
  awayX /= length;
  awayZ /= length;

  const frame = anchor.vel;
  plant.active = true;
  plant.phase = MOMENTUM_SINK_PLANT_PHASE.planted;
  plant.anchorId = anchor.id;
  plant.plantedTick = tick | 0;
  plant.expiresTick = (tick | 0) + MOMENTUM_SINK_BUNGEE.durationTicks;
  plant.anchorX = apos.x;
  plant.anchorZ = apos.z;
  plant.frameVx = frame && Number.isFinite(frame.x) ? frame.x : 0;
  plant.frameVz = frame && Number.isFinite(frame.z) ? frame.z : 0;
  plant.awayX = awayX;
  plant.awayZ = awayZ;
  plant.storedReceding = 0;
  plant.cruiseSpeed = cruiseSpeedFor(planter);
  return true;
}

export function tensionMomentumSinkBungee(plant, planter, anchor) {
  if (!plant || !plant.active || !planter || !planter.pos) return false;

  const aposX = anchor && anchor.pos ? anchor.pos.x : plant.anchorX;
  const aposZ = anchor && anchor.pos ? anchor.pos.z : plant.anchorZ;
  let awayX = planter.pos.x - aposX;
  let awayZ = planter.pos.z - aposZ;
  const length = Math.hypot(awayX, awayZ);
  if (length > 1e-6) {
    awayX /= length;
    awayZ /= length;
    plant.awayX = awayX;
    plant.awayZ = awayZ;
  } else {
    awayX = plant.awayX;
    awayZ = plant.awayZ;
  }

  if (anchor && anchor.pos) {
    plant.anchorX = anchor.pos.x;
    plant.anchorZ = anchor.pos.z;
  }
  if (anchor && anchor.vel) {
    if (Number.isFinite(anchor.vel.x)) plant.frameVx = anchor.vel.x;
    if (Number.isFinite(anchor.vel.z)) plant.frameVz = anchor.vel.z;
  }

  const vel = planter.vel;
  const relVx = (vel && Number.isFinite(vel.x) ? vel.x : 0) - plant.frameVx;
  const relVz = (vel && Number.isFinite(vel.z) ? vel.z : 0) - plant.frameVz;
  const receding = relVx * awayX + relVz * awayZ;
  if (receding > MOMENTUM_SINK_BUNGEE.deadbandSpeed) {
    plant.phase = MOMENTUM_SINK_PLANT_PHASE.tension;
    if (receding > plant.storedReceding) plant.storedReceding = receding;
    return true;
  }
  return plant.phase === MOMENTUM_SINK_PLANT_PHASE.tension;
}

export function fillMomentumSinkReleaseImpulse(out, plant, planter) {
  if (!out) return false;
  out.x = 0;
  out.y = 0;
  out.z = 0;
  if (!plant || !plant.active || !planter) return false;

  const peak = plant.storedReceding;
  if (!(peak > MOMENTUM_SINK_BUNGEE.deadbandSpeed)) return false;
  const awayLen = Math.hypot(plant.awayX, plant.awayZ);
  if (!(awayLen > 1e-8)) return false;
  const awayX = plant.awayX / awayLen;
  const awayZ = plant.awayZ / awayLen;

  const vel = planter.vel;
  const relVx = (vel && Number.isFinite(vel.x) ? vel.x : 0) - plant.frameVx;
  const relVz = (vel && Number.isFinite(vel.z) ? vel.z : 0) - plant.frameVz;
  const receding = relVx * awayX + relVz * awayZ;
  const earned = Math.max(peak, receding > 0 ? receding : 0);
  if (!(earned > MOMENTUM_SINK_BUNGEE.deadbandSpeed)) return false;

  const desiredToward = MOMENTUM_SINK_BUNGEE.releaseSpeedMult
    * MOMENTUM_SINK_BUNGEE.releaseSpeedMargin
    * earned;
  const deltaVAway = (-desiredToward) - receding;
  const mass = authoredMass(planter);
  out.x = awayX * mass * deltaVAway;
  out.z = awayZ * mass * deltaVAway;
  return Number.isFinite(out.x) && Number.isFinite(out.z);
}

export function releaseMomentumSinkBungee(out, plant, planter) {
  if (!fillMomentumSinkReleaseImpulse(out, plant, planter)) return false;
  plant.phase = MOMENTUM_SINK_PLANT_PHASE.released;
  plant.active = false;
  return true;
}

export function tryPlantMomentumSinkFromHit(state, payload, getEntity) {
  if (!state || !payload || !hitIsMomentumSink(payload)) return false;
  const getter = resolveEntityGetter(state, getEntity);
  const planter = getter(payload.ownerId);
  const anchor = getter(payload.targetId);
  if (!planter || planter.alive === false) return false;
  const plant = ensureMomentumSinkPlant(planter);
  if (!plant) return false;
  return plantMomentumSinkBungee(plant, planter, anchor, state.tick || 0);
}

export function tickMomentumSinkPlant(state, planter, scratchImpulse, getEntity) {
  const plant = planter && planter.data && planter.data.momentumSinkPlant;
  if (!plant || !plant.active) return false;
  const tick = state && Number.isInteger(state.tick) ? state.tick : 0;
  const getter = resolveEntityGetter(state, getEntity);
  const anchor = plant.anchorId != null ? getter(plant.anchorId) : null;
  if (!anchor || anchor.alive === false) {
    if (queueMomentumSinkRelease(planter, plant, scratchImpulse, state)) return true;
    clearMomentumSinkPlant(plant);
    return false;
  }
  tensionMomentumSinkBungee(plant, planter, anchor);
  if (tick >= plant.expiresTick) {
    if (queueMomentumSinkRelease(planter, plant, scratchImpulse, state)) return true;
    clearMomentumSinkPlant(plant);
  }
  return false;
}

export function clearMomentumSinkPlant(plant) {
  if (!plant) return;
  plant.active = false;
  plant.phase = MOMENTUM_SINK_PLANT_PHASE.idle;
  plant.anchorId = null;
  plant.storedReceding = 0;
}

export function clearAllMomentumSinkPlants(state) {
  for (const entity of indexedShipLikeScan(state)) {
    const plant = entity && entity.data && entity.data.momentumSinkPlant;
    if (plant) clearMomentumSinkPlant(plant);
  }
}

function queueMomentumSinkRelease(planter, plant, scratchImpulse, state) {
  if (!fillMomentumSinkReleaseImpulse(scratchImpulse, plant, planter)) return false;
  queuePhysicsImpulse(planter, scratchImpulse);
  recordImpulseProvenance(planter, {
    actorId: planter.id,
    weaponId: MOMENTUM_SINK_WEAPON_ID,
    tag: 'momentum_sink_release',
    appliedTick: state && state.tick || 0,
    magnitude: Math.hypot(scratchImpulse.x, scratchImpulse.z),
  });
  plant.phase = MOMENTUM_SINK_PLANT_PHASE.released;
  plant.active = false;
  return true;
}

function isMomentumSinkWeapon(w, def) {
  const id = (w && w.defId) || (def && def.id);
  return id === MOMENTUM_SINK_WEAPON_ID;
}

function hitIsMomentumSink(payload) {
  if (!payload) return false;
  if (payload.weaponId === MOMENTUM_SINK_WEAPON_ID) return true;
  const packet = payload.damagePacket || payload.packet;
  const statuses = packet && packet.statuses;
  if (!Array.isArray(statuses)) return false;
  for (let i = 0; i < statuses.length; i++) {
    if (statuses[i] && statuses[i].id === MOMENTUM_SINK_STATUS_ID) return true;
  }
  return false;
}

function resolveEntityGetter(state, getEntity) {
  if (typeof getEntity === 'function') return getEntity;
  return (id) => (state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id)
    : null);
}

function cruiseSpeedFor(entity) {
  const derived = entity && entity.data && entity.data.derived;
  return positiveNumber(
    derived && derived.combatSpeed,
    positiveNumber(entity && entity.combatSpeed, positiveNumber(entity && entity.maxSpeed, 105)),
  );
}

function authoredMass(entity) {
  return positiveNumber(
    entity && entity.physicsBody && entity.physicsBody.mass,
    positiveNumber(entity && entity.mass, 1),
  );
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

const SHUNT_BODY_TYPES = new Set(['ship', 'drone', 'asteroid', 'wreck', 'cargo_pod', 'pickup', 'mine', 'payload', 'station', 'gate', 'structure']);
const INERTIAL_SHUNT_LIVE_TUNING = Object.freeze({
  minClosingSpeed: INERTIAL_SHUNT_TUNING.minClosingSpeed,
  dumpVsLight: INERTIAL_SHUNT_TUNING.liveDumpVsLight,
  refMass: INERTIAL_SHUNT_TUNING.refMass,
  cooldownTicks: INERTIAL_SHUNT_TUNING.cooldownTicks,
});

function shuntPairKey(aId, bId) {
  return String(aId) < String(bId) ? `${aId}|${bId}` : `${bId}|${aId}`;
}

function orientShuntNormal(payload, shunter, target, shunterIsA) {
  const rawNx = finite(payload && payload.normal && payload.normal.x);
  const rawNz = finite(payload && payload.normal && payload.normal.z);
  let length = Math.hypot(rawNx, rawNz);
  if (length > 1e-6) {
    const orientation = shunterIsA === false ? -1 : 1;
    return { x: orientation * rawNx / length, z: orientation * rawNz / length };
  }
  const dx = finite(target && target.pos && target.pos.x) - finite(shunter && shunter.pos && shunter.pos.x);
  const dz = finite(target && target.pos && target.pos.z) - finite(shunter && shunter.pos && shunter.pos.z);
  length = Math.hypot(dx, dz);
  if (!(length > 1e-6)) return null;
  return { x: dx / length, z: dz / length };
}

/**
 * Live ram-plate path. Relative closing is the ram floor. The dump is the shunter's own
 * speed along the contact normal, fully redirected, equal-and-opposite. That is a momentum
 * swap with the light, not a thruster and not a reverse-throw into an oncoming hull.
 * The target response policy can reduce/refuse delivery; receipts distinguish that from the plan.
 */
export function applyInertialShuntFromImpact(
  state,
  payload,
  getEntity,
  shunterOut,
  targetOut,
  torqueOut,
  cooldown,
  bus,
) {
  if (!payload || !getEntity || !shunterOut || !targetOut) return null;
  const getter = resolveEntityGetter(state, getEntity);
  const a = getter(payload.aId);
  const b = getter(payload.bId);
  if (!a || !b || a === b || a.alive === false || b.alive === false) return null;
  if (!SHUNT_BODY_TYPES.has(a.type) || !SHUNT_BODY_TYPES.has(b.type)) return null;

  let shunter = null;
  let target = null;
  if (hullCarriesInertialShunt(a) && !hullCarriesInertialShunt(b)) {
    shunter = a;
    target = b;
  } else if (hullCarriesInertialShunt(b) && !hullCarriesInertialShunt(a)) {
    shunter = b;
    target = a;
  } else if (hullCarriesInertialShunt(a) && hullCarriesInertialShunt(b)) {
    const playerId = state && state.playerId;
    shunter = a.id === playerId ? a : b;
    target = shunter === a ? b : a;
  } else {
    return null;
  }

  const tick = Number.isInteger(payload.tick)
    ? payload.tick
    : (state && Number.isInteger(state.tick) ? state.tick : 0);
  const key = shuntPairKey(a.id, b.id);
  if (cooldown && typeof cooldown.get === 'function') {
    const until = cooldown.get(key);
    if (Number.isInteger(until) && tick < until) return null;
    if (Number.isInteger(until)) cooldown.delete(key);
  }

  const axis = orientShuntNormal(payload, shunter, target, shunter === a);
  if (!axis) return null;
  const relativeClosing = Number.isFinite(payload.preSolveClosingSpeed)
    ? Math.max(0, payload.preSolveClosingSpeed)
    : Math.max(
      0,
      (finite(shunter.vel && shunter.vel.x) - finite(target.vel && target.vel.x)) * axis.x
      + (finite(shunter.vel && shunter.vel.z) - finite(target.vel && target.vel.z)) * axis.z,
    );
  if (!(relativeClosing >= INERTIAL_SHUNT_LIVE_TUNING.minClosingSpeed)) return null;

  const shunterAlong = Math.max(
    0,
    finite(shunter.vel && shunter.vel.x) * axis.x
    + finite(shunter.vel && shunter.vel.z) * axis.z,
  );
  const contact = {
    normal: axis,
    closingSpeed: shunterAlong,
    shunterIsA: true,
  };
  if (!fillInertialShuntImpulses(shunterOut, targetOut, shunter, target, INERTIAL_SHUNT_LIVE_TUNING, contact)) {
    return null;
  }

  // The planner is conservative; delivery may be reduced or refused by the target's
  // physical-response policy. Keep recoil policy unchanged, but receipt only queued work.
  const shunterAccepted = queuePhysicsImpulse(shunter, shunterOut);
  const delivery = deliverPhysicalImpulseDetailed(state, target, targetOut, {
    actorId: shunter.id, weaponId: INERTIAL_SHUNT_WEAPON_ID, tag: 'inertial_shunt', appliedTick: tick,
  });
  const mT = authoredMass(target);
  const mS = authoredMass(shunter);
  const plannedTransferred = Math.hypot(targetOut.x, targetOut.z);
  const deliveredX = delivery.accepted ? delivery.impulse.x : 0;
  const deliveredZ = delivery.accepted ? delivery.impulse.z : 0;
  const transferred = Math.hypot(deliveredX, deliveredZ);
  const recoilX = shunterAccepted ? shunterOut.x : 0;
  const recoilZ = shunterAccepted ? shunterOut.z : 0;
  const residual = Math.hypot(recoilX + deliveredX, recoilZ + deliveredZ);
  const targetDeltaV = transferred / mT;
  const shunterDeltaV = Math.hypot(recoilX, recoilZ) / mS;
  const couple = Math.max(0.08, Math.min(1, INERTIAL_SHUNT_LIVE_TUNING.refMass / Math.max(mT, INERTIAL_SHUNT_LIVE_TUNING.refMass)));
  let tumbled = false;
  if (torqueOut) {
    torqueOut.x = 0;
    torqueOut.y = 0;
    torqueOut.z = 0;
    if (transferred > 0 && target.id !== state.playerId) {
      torqueOut.y = finite(INERTIAL_SHUNT_TUNING.tumbleTorque) * couple;
      tumbled = torqueOut.y !== 0 && queuePhysicsTorqueImpulse(target, torqueOut);
    }
  }
  const provenance = {
    actorId: shunter.id,
    weaponId: INERTIAL_SHUNT_WEAPON_ID,
    tag: 'inertial_shunt',
    appliedTick: tick,
    magnitude: transferred,
  };
  if (shunterAccepted) recordImpulseProvenance(shunter, {
    ...provenance, magnitude: Math.hypot(recoilX, recoilZ),
  });
  if (transferred > 0) recordImpulseProvenance(target, provenance);
  if (bus && typeof bus.emit === 'function' && transferred > 0) {
    if (target.id !== state.playerId) publishHitstunImpulse(bus, {
      source: 'weapon',
      victimId: target.id,
      attackerId: shunter.id,
      attackerMass: mS,
      victimMass: mT,
      deltaV: targetDeltaV,
      dirX: axis.x,
      dirZ: axis.z,
      hitSide: signedHitSide(target, delivery.impulse, payload.pos ? { pos: payload.pos } : null, target.id),
      leverArm: measureHitLeverArm(target, delivery.impulse, payload.pos ? { pos: payload.pos } : null),
      provenance,
      tick,
    });
    const pos = payload.pos || target.pos || shunter.pos;
    bus.emit('presentation:vfxCue', {
      id: 'combat.inertialShunt.contact',
      lane: 'combat',
      particles: 14,
      lights: 1,
      magnitude: Math.min(1.6, targetDeltaV / INERTIAL_SHUNT_TUNING.screenDepthWu),
      position: pos,
      direction: { x: axis.x, z: axis.z },
      material: 'impulse',
      sourceId: shunter.id,
      targetId: target.id,
      flashReduced: false,
    });
  }
  if (cooldown && typeof cooldown.set === 'function') {
    const hold = Number.isInteger(INERTIAL_SHUNT_LIVE_TUNING.cooldownTicks)
      ? INERTIAL_SHUNT_LIVE_TUNING.cooldownTicks
      : 45;
    cooldown.set(key, tick + hold);
  }
  return {
    shunterId: shunter.id,
    targetId: target.id,
    targetDeltaV,
    shunterDeltaV,
    momentumTransferred: transferred,
    momentumResidual: residual,
    plannedTargetDeltaV: plannedTransferred / mT,
    plannedMomentumTransferred: plannedTransferred,
    targetImpulseAccepted: delivery.accepted,
    // Difference from the plan, not a cause: protection, environmental scaling, or refusal.
    targetMomentumAdjustment: Math.hypot(targetOut.x - deliveredX, targetOut.z - deliveredZ),
    axisX: axis.x,
    axisZ: axis.z,
    tumbled,
  };
}
