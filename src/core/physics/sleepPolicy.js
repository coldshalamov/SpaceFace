// Per-step policy reads and updates the same native records and sparse rows as the body owner.
import { SIM_TIER } from '../../world/activityClassification.js';
import { bodyLinvel, wakeBody } from '../rapierBodyIO.js';
import { articulatedColliderRadius } from '../articulatedColliderBounds.js';
import { createRestoredSleepGrid, addRestoredSleepRow, buildRestoredSleepGrid, queryRestoredSleepGrid } from '../spatialQuery.js';
import { STEP_FLOOR, STEP_HELM_LOCKED, SNAPSHOT_SCALARS, resetBodyForces } from './bodyRecord.js';

// A loose body that is exactly resting sleeps in Rapier: asteroids, wrecks, payloads, debris and
// pickups below the abstract/dormant/aggregate tiers. The wake paths keep authored spin (a minted
// body with spin stays awake for its first solve) and the save carries the body's sleep state.
function isLooseRestingBody(type) {
  return type === 'asteroid'
    || type === 'wreck'
    || type === 'payload'
    || type === 'debris'
    || type === 'pickup';
}

export function mayRapierIslandSleep(entity, spec) {
  if (!entity || !spec || spec.dynamic !== true) return false;
  return permitsSleep(entity, spec, entity.type, entity.isPlayer, entity.data);
}

function permitsSleep(entity, spec, type, player, data, table, row) {
  if (spec.material === 'projectile' || type === 'projectile' || player === true) return false;
  if (!isLooseRestingBody(type)) {
    const tier = entity.activity?.simTier;
    if (tier !== SIM_TIER.S2_ABSTRACT && tier !== SIM_TIER.S3_DORMANT && tier !== SIM_TIER.S4_AGGREGATE) {
      if (type !== 'beacon' && type !== 'buoy' && type !== 'prop' && type !== 'pod') return false;
      // The descriptor needs a lifetime capability, even when launched moving.
      // Near the player preserve arbitrarily slow drift and spin. Only a fully
      // stationary prop can enter the ordinary island sleep countdown.
      if (table && (!table.kinKnown(row) || table.kinVx[row] !== 0
        || table.kinVz[row] !== 0 || table.kinWy[row] !== 0)) return false;
    }
  }
  // noInterp is a one-frame wake condition (including Continue). It must
  // never disable the native descriptor's ability to sleep for this life.
  if (data && (data.jobId || data.activityActorSlotId || data.ceresActivityCast)) return false;
  return true;
}

/** Sleeping islands keep last pose; skip WASM translation/linvel writeback. */
export function shouldSkipSleepingKinematics(entity, spec, opts = {}) {
  if (opts.sleeping !== true) return false;
  if (opts.held === true || opts.hadCommand === true) return false;
  return mayRapierIslandSleep(entity, spec);
}

export function wakeSleepingBody(owner, rec) {
  if (!rec || !rec.body) return;
  if (typeof rec.body.wakeUp === 'function') wakeBody(rec.body);
  if (typeof rec.body.setCanSleep === 'function') {
    rec.body.setCanSleep(false);
    rec._sleepAllowed = false;
  }
  stampIslandSleep(owner, rec, false);
}

// Non-command edits are already visible in the ordinary binding/pose pass.
// A changed tier, job or clamp must reach policy before the very next solve.
export function checkRestingInputs(table, row, entity) {
  const rec = table.records[row];
  if (entity.physicsSleeping !== true || entity.carry || entity.flags?.noInterp || entity.data?.orbitHeld
    || (rec.floorBody ? entity.data?.craneHeld : !mayRapierIslandSleep(entity, rec.spec))) {
    table.activate(row);
  }
}

export function refreshBodySleepPolicy(owner, rec, activeCarry, type, player, data, command) {
  const held = !!rec._lines?.size;
  const floor = rec.floorBody === true;
  if (floor) {
    // FLOOR-GRAVITY-1: a body on a line rides at the line's height (the Massline carries its
    // load); gravity takes it back the moment the line lets go.
    // A suspended billet is still the same tetherable floor body. A clamp
    // holds it against rope force until the room trips the latch. Keep the
    // ordinary rope carry spring off while the clamp owns the height. When a
    // line opens the jaws, the load drops off the clearance onto the line.
    const clamped = data?.craneHeld === true;
    if ((rec._craneHeld === true) !== clamped) {
      rec.body.lockTranslations(clamped, true);
      rec.body.lockRotations(clamped, true);
      if (!clamped && held && owner._floorLaw) owner.floorPhysics.dropOntoLine(rec);
      rec._craneHeld = clamped;
    }
    // The pocket spring asks every step it holds the load. Read that very
    // command so a disruption releases the lift without another state flag.
    const inPlow = command?.impulses?.some(impulse => impulse.provenance === 'plow_hold');
    const carried = (held || data?.orbitHeld === true || !!inPlow) && !clamped;
    if (carried) rec._floorThrow = null;
    if ((rec._floorCarried === true) !== carried) {
      rec._floorCarried = carried;
      if (typeof rec.body.setGravityScale === 'function') rec.body.setGravityScale(carried ? 0 : 1, true);
    }
  }
  // A dynamic row has already passed the dynamic-spec gate. Active craft
  // cannot sleep, so only check rest inputs and rim speed on eligible rows.
  const allow = (floor || permitsSleep(rec.entity, rec.spec, type, player, data, owner._bodyTable, rec._row))
    && !held && !activeCarry && !data?.orbitHeld && !rec._floorCarried && !rec._craneHeld && !rec._floorThrow
    && !rec.entity.flags?.noInterp
    && (floor || data?.physicalBreakup !== true || !owner._bodyTable.fragmentMoving(rec._row, rec.spec.radius));
  if (rec._sleepAllowed !== allow) {
    rec._sleepAllowed = allow;
    if (rec.body && typeof rec.body.setCanSleep === 'function') rec.body.setCanSleep(allow);
  }
  // Compat RigidBody exposes no setCanSleep, so WASM canSleep is fixed at creation by
  // desc.setCanSleep. A body created while sleep-eligible keeps canSleep=true for life:
  // while ineligible it is kept awake by waking it every tick — the same hammer the old
  // unconditional wakeUp() applied (a body that slept would surface physicsSleeping=true).
  // A body created with canSleep=false can never sleep; the hammer was always a no-op for it.
  if (!allow && rec._createdCanSleep === true
      && rec.body && typeof rec.body.wakeUp === 'function') {
    wakeBody(rec.body);
  }
  return held;
}

export function sleepingRecordSkipsCpu(owner, rec, afterStep) {
  // A body denied sleep was either created incapable of sleep or explicitly
  // woken during preparation. All other rows receive one native verdict.
  const sleeping = rec._sleepAllowed !== false && rec.body.isSleeping?.() === true;
  if (afterStep) rec._postStepAwakeConfirmed = !sleeping;
  if (!sleeping) return false;
  if (rec.floorBody) return afterStep || !rec._hadCommand;
  return shouldSkipSleepingKinematics(rec.entity, rec.spec, {
    sleeping: true,
    held: !!rec._lines?.size,
    hadCommand: afterStep ? false : rec._hadCommand === true,
  });
}

// Adopt the validated native verdict, after body remapping and line restore.
// Staging used scratch entities. Never register a watch on one of those.
// Fixed bodies and bodies created without sleep cannot be sleeping in Rapier.
// A later capability change on backends with setCanSleep still takes effect.
export function readBodySleep(rec) {
  return rec.spec.dynamic === true && (rec._createdCanSleep !== false || rec._sleepAllowed === true)
    && rec.body.isSleeping() === true;
}

export function restoreSleepingRows(owner, mirrors) {
  const table = owner._bodyTable;
  table.orderDynamicRows(owner.dynamicRecords);
  for (const rec of owner.records.values()) {
    const entity = rec.entity, sleeping = readBodySleep(rec);
    if (entity.physicsSleeping !== sleeping) mirrors.push({ entity, key: 'physicsSleeping', value: sleeping });
    if (!sleeping) continue;
    owner._captureRosterBinding(rec, entity, entity.physicsBody);
    if (entity.carry || entity.data?.orbitHeld || entity.data?.craneHeld
      || rec._lines?.size || rec._tumbleMaterial || (!rec.floorBody && !mayRapierIslandSleep(entity, rec.spec))) continue;
    // Restore already aligned the saved pose and previous pose. Consume only
    // that teleport with the transaction, so later teleports still wake.
    if (entity.flags?.noInterp) mirrors.push({ entity: entity.flags, key: 'noInterp', value: false });
    if (entity.physicsIslandId !== rec.body.handle) mirrors.push({ entity, key: 'physicsIslandId', value: rec.body.handle });
    rec._sleepAllowed = true;
    rec._skippedSleepKinematics = rec._postStepSleepSkip = true;
    if (rec.floorBody) table.stepFlags[rec._row] |= STEP_FLOOR;
    publishRest(owner, rec, rec._row, true);
  }
  // A rebuilt world has no broad phase or contact graph until its first step.
  if (table.hasRestingRows) owner._restoredSleep = createRestoredSleepGrid();
}

// The deck itself never moves within a floor law. A higher sleeper, though,
// may have lost its support between the save and the reconstructed world.
function supported(owner, rec) {
  const floor = owner._floorStatic?.collider;
  if (floor && rec.collider.contactCollider(floor, 0.02)) return true;
  const table = owner._bodyTable, row = rec._row;
  const radius = articulatedColliderRadius(rec), groups = contactGroups(rec.collider);
  for (const other of owner.records.values()) {
    if (rec === other) continue;
    const reach = radius + articulatedColliderRadius(other);
    if (Math.abs(table.poseX[row] - table.poseX[other._row]) > reach
      || Math.abs(table.poseZ[row] - table.poseZ[other._row]) > reach) continue;
    for (const collider of other.colliders) {
      if (!canTouch(groups, contactGroups(collider))) continue;
      const contact = rec.collider.contactCollider(collider, 0.02);
      if (contact && contact.normal1.y < 0) return true;
    }
  }
  return false;
}

export function prepareRestoredSleep(owner) {
  const table = owner._bodyTable;
  if (owner._floorLaw) {
    owner.world.propagateModifiedBodyPositionsToColliders();
    owner._sweepPosesCurrent = true;
  }
  // Index the surviving rows once, after the first sync. Until Rapier builds
  // its tree, every moving hull would otherwise scan every restored sleeper.
  owner._restoredSleep = createRestoredSleepGrid();
  for (const row of table.restingRows()) {
    const rec = table.records[row];
    if (rec.floorBody && !supported(owner, rec)) {
      wakeSleepingBody(owner, rec);
      continue;
    }
    const radius = articulatedColliderRadius(rec);
    addRestoredSleepRow(owner._restoredSleep, row, table.poseX[row], table.poseZ[row],
      Number.isFinite(radius) ? radius : rec.spec.radius);
  }
  buildRestoredSleepGrid(owner._restoredSleep);
}

// Before a supporting collider disappears or is teleported, its old
// manifolds still identify the loads that need gravity in the next solve.
export function wakeLoads(owner, rec) {
  const table = owner._bodyTable;
  if (!owner._floorLaw || !table.hasRestingRows || owner._restoredSleep) return;
  // Colliders keep their last solved place until the next step, so the box allows for the small
  // corrections the pose mirror has already taken.
  const row = rec._row;
  if (table.owns(row, rec) && table.poseKnown(row)) {
    const reach = articulatedColliderRadius(rec) + 4;
    if (!table.restingNear(table.poseX[row], table.poseZ[row], reach, reach)) return;
  }
  for (const collider of rec.colliders) {
    owner.world.contactPairsWith(collider, other => {
      const load = owner._colliderOwners.get(other.handle)?.rec;
      if (!load?.floorBody || !table.resting(load._row)) return;
      const contact = other.contactCollider(collider, 0.02);
      if (contact && contact.normal1.y < 0) wakeSleepingBody(owner, load);
    });
  }
}

function contactGroups(collider) {
  return collider.isSensor() ? 0 : collider.collisionGroups();
}

function canTouch(a, b) {
  return (a >>> 16 & b) !== 0 && (b >>> 16 & a) !== 0;
}

const moverGroups = [], partnerGroups = [];

const restoredSleepRows = [];
const still = { x: 0, y: 0, z: 0 };
const delta = { ...still }, center = { ...still }, half = { ...still };
const path = { x: 0, z: 0, dx: 0, dz: 0, length2: 0, radius: 0, slack: 0, accepted: -1, single: false };
const linvelScratch = { x: 0, y: 0, z: 0 };

// A settled ball, capsule or deck box contains a sphere at its centre.
// If that sphere's AABB overlaps the sweep on every axis, the native
// broad phase will include this one possible resting partner. Keep
// the native query for compounds, shifted frames and uncertain extents.
function singleSweepPartner(owner, sweep) {
  if (!sweep?.single || owner._reprojectTick === owner.tick) return null;
  const table = owner._bodyTable, row = sweep.accepted, target = table.records[row];
  if (target.colliders.length !== 1 || target.depthBox != null || target.elevatedLane || (!target.floorBody && target.proxyId)) return null;
  const spine = target.coincidentSpines?.[0];
  if (!spine || spine.ox !== 0 || spine.oz !== 0) return null;
  const shape = target.collider.shape;
  const h = shape.halfExtents;
  const inner = h ? Math.min(h.x, h.y, h.z) : shape.radius;
  if (!Number.isFinite(inner)) return null;
  const margin = inner - 0.25 - sweep.slack;
  const y = target.floorBody ? target.entity.pos?.y : 0;
  return Math.abs(table.poseX[row] - center.x) < half.x + margin
    && Math.abs(table.poseZ[row] - center.z) < half.z + margin
    && Math.abs(y - center.y) < half.y + margin && target.collider.isEnabled()
    ? target : null;
}

// Hold only the world-local index and scratch. Both follow the native
// world when a staged owner transfers its bodies to a restored owner.
function makeSweepCollector(owners, table, candidates) {
  return handle => {
    const target = owners.get(handle)?.rec;
    // The exact cast below already tests the entire compound.
    if (target && table.resting(target._row)
      && (target.colliders.length === 1 || !candidates.includes(target))) candidates.push(target);
    return true;
  };
}

// Use the motion after impulses, springs and drive overrides. Only Rapier's
// actual shapes can wake a sleeper. A bounding-box near miss must stay at rest.
export function wakeSweptContacts(owner, rec, dx, dz, floorVy) {
  const table = owner._bodyTable;
  if (!table.hasRestingRows) return;
  const dt = owner.fixedDt;
  const dy = rec.floorBody
    ? ((floorVy ?? bodyLinvel(rec.body, linvelScratch).y) - (rec._floorCarried || rec._floorThrow ? 0 : (owner._floorLaw?.gravity || 0) * dt)) * dt : 0;
  if (!dx && !dz && !dy) return;
  const radius = articulatedColliderRadius(rec);
  const row = rec._row;
  center.x = table.poseX[row] + dx * 0.5;
  center.z = table.poseZ[row] + dz * 0.5;
  center.y = (rec.floorBody || rec.depthBox != null || rec.elevatedLane ? rec.entity.pos.y || 0 : 0) + dy * 0.5;
  half.x = radius + Math.abs(dx) * 0.5;
  half.y = radius + Math.abs(dy) * 0.5;
  half.z = radius + Math.abs(dz) * 0.5;
  // Apply the same conservative segment test before entering the native
  // broad phase. A recoil or fast diagonal can overlap many boxes at their
  // corners without ever reaching a sleeping body. Keep native visit order.
  const length2 = dx * dx + dz * dz;
  const sweep = length2 > 0 && table.poseKnown(row) ? path : null;
  if (sweep) {
    sweep.x = table.poseX[row]; sweep.z = table.poseZ[row];
    sweep.dx = dx; sweep.dz = dz; sweep.length2 = length2; sweep.radius = radius;
    sweep.slack = (Math.abs(sweep.x) + Math.abs(sweep.z) + Math.abs(dx) + Math.abs(dz)) * 1e-6;
    sweep.accepted = -1;
    sweep.single = false;
  }
  if (!owner._restoredSleep && !table.restingNear(center.x, center.z, half.x + 0.25, half.z + 0.25, owner.tick, sweep)) return;
  delta.x = dx; delta.y = dy; delta.z = dz;
  const candidates = owner._sweepCandidates ??= [];
  candidates.length = 0;
  const sole = singleSweepPartner(owner, sweep);
  if (sole) candidates.push(sole);
  else if (owner._restoredSleep) {
    const near = queryRestoredSleepGrid(owner._restoredSleep, center.x, center.z, Math.max(half.x, half.z), restoredSleepRows);
    for (const row of near) {
      if (table.resting(row)) candidates.push(table.records[row]);
    }
  } else {
    // Rapier's World wrapper resolves each handle to a collider solely
    // so we can look its handle up again. Keep the native visitation order.
    const world = owner.world;
    const collect = owner._collectSweepHandle ??= makeSweepCollector(owner._colliderOwners, table, candidates);
    if (world.broadPhase?.collidersWithAabbIntersectingAabb) {
      world.broadPhase.collidersWithAabbIntersectingAabb(
        world.narrowPhase, world.bodies, world.colliders, center, half, collect);
    } else world.collidersWithAabbIntersectingAabb(center, half, collider => collect(collider.handle));
  }
  if (!candidates.length) return;
  // The cast doesn't edit masks. Read each native collider's filters once
  // per sweep, even when a compound tests all pairs against another hull.
  const sweepHits = owner._batchIO?.sweepHits;
  moverGroups.length = 0;
  for (const target of candidates) {
    const other = target._row;
    if (!table.resting(other)) continue;
    if (sweep && other !== sweep.accepted && table.poseKnown(other)
      && !table.reachableBySweep(other, sweep, articulatedColliderRadius(target))) continue;
    // Velocities and wakes do not change collider positions. Flush just once
    // until the next explicit pose write, preserving sweep and wake order.
    if (!owner._sweepPosesCurrent) {
      owner.world.propagateModifiedBodyPositionsToColliders();
      owner._sweepPosesCurrent = true;
    }
    partnerGroups.length = 0;
    outer: for (let i = 0; i < rec.colliders.length; i++) {
      const a = rec.colliders[i], mask = moverGroups[i] ??= contactGroups(a);
      if (!mask) continue;
      for (let j = 0; j < target.colliders.length; j++) {
        const b = target.colliders[j];
        if (!canTouch(mask, partnerGroups[j] ??= contactGroups(b))) continue;
        if (sweepHits ? sweepHits(a, delta, b, still) : a.castCollider(delta, b, still, 0, 1, false)) {
          wakeSleepingBody(owner, target);
          break outer;
        }
      }
    }
  }
  candidates.length = 0;
}

function publishRest(owner, rec, row, staging = false) {
  // Sleep is a transition even for a chip whose telemetry turn is later.
  // A solver wake has no prediction of its own. Contacts must see a
  // stationary partner, never the velocity or give flags of its last flight.
  const table = owner._bodyTable;
  table.kinVx[row] = table.kinVz[row] = table.kinWy[row] = 0;
  table.setPrediction(row, table.kinX[row], table.kinZ[row], 0, 0, table.kinYaw[row], 0);
  table.stepFlags[row] &= STEP_FLOOR | STEP_HELM_LOCKED;
  const snapshot = rec.snapshot[SNAPSHOT_SCALARS];
  snapshot.vx = snapshot.vz = snapshot.wy = 0;
  // A neutral control can leave a force accumulator on a sleeping island.
  // Clear it once with wake=false, before a contact can wake the island.
  if (rec._forcesDirty) resetBodyForces(rec);
  if (rec._tumbling || rec._pendingPierceScale != null
    || owner._bodyPlugins.keepsAwake(rec)) return;
  table.rest(row, staging ? null : owner._commandWakes);
}

export function stampIslandSleep(owner, rec, sleeping) {
  if (!rec || !rec.entity || !rec.body) return;
  const entity = rec.entity;
  const wantSleep = sleeping === true;
  if (entity.physicsSleeping !== wantSleep) entity.physicsSleeping = wantSleep;
  if (wantSleep) {
    // Rapier clears a sleeping body's velocities. The entity mirror must agree: a save that
    // carried the pre-sleep residual would wake on reload with motion the uninterrupted body
    // never had (measured as a reload hash divergence in check:sim). The pose is frozen, so a
    // zero mirror is the truthful one.
    if (entity.vel) {
      entity.vel.x = 0;
      entity.vel.z = 0;
      if (rec.floorBody || rec.depthBox != null) entity.vel.y = 0;
    }
    entity.angVel = 0;
    publishRest(owner, rec, rec._row);
  } else {
    // A contact or an explicit impulse can invalidate the cached skip between passes.
    rec._postStepSleepSkip = false;
    if (owner._bodyTable.resting(rec._row)) owner._bodyTable.activate(rec._row);
  }
  const handle = rec.body.handle;
  const islandId = typeof handle === 'number' ? handle
    : (typeof rec.body.islandId === 'function' ? rec.body.islandId() | 0 : 0);
  if (entity.physicsIslandId !== islandId) entity.physicsIslandId = islandId;
}
