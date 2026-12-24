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

// Sleep stamp for a published (awake-path) body, after its writes landed. Contact wakes already
// invalidated the first verdict, and corrections and replay writes can wake this body too. An
// awake post-step body cannot fall back asleep mid-step, so Rapier is only asked when sleep
// was not ruled out. Returns 1 when the body is published asleep.
export function stampPublishedSleep(owner, rec) {
  if (rec.entity && rec.body && typeof rec.body.isSleeping === 'function') {
    const sleeping = rec._sleepAllowed !== false && rec._postStepAwakeConfirmed !== true
      && rec.body.isSleeping() === true;
    stampIslandSleep(owner, rec, sleeping);
    return sleeping ? 1 : 0;
  }
  return rec.entity?.physicsSleeping === true ? 1 : 0;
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

export function refreshBodySleepPolicy(owner, rec, activeCarry, type, player, data) {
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
    const carried = (held || data?.orbitHeld === true) && !clamped;
    if (carried) rec._floorThrow = null;
    if ((rec._floorCarried === true) !== carried) {
      rec._floorCarried = carried;
      if (typeof rec.body.setGravityScale === 'function') rec.body.setGravityScale(carried ? 0 : 1, true);
    }
  }
  // A dynamic row has already passed the dynamic-spec gate. Active craft
  // cannot sleep, so only check rest inputs and rim speed on eligible rows.
  const allow = (floor || permitsSleep(rec.entity, rec.spec, type, player, data, owner._bodyTable, rec._row))
    && !held && !activeCarry && !data?.orbitHeld && !rec._craneHeld && !rec._floorThrow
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
  if (!rec || !rec.body || typeof rec.body.isSleeping !== 'function') return false;
  // Ineligible bodies are provably awake at this point: either created canSleep=false
  // (cannot sleep) or woken by the keep-awake hammer in refreshBodySleepPolicy this tick.
  if (rec._sleepAllowed === false) {
    if (afterStep) rec._postStepAwakeConfirmed = true;
    return false;
  }
  const sleeping = rec.body.isSleeping();
  if (sleeping !== true) {
    if (afterStep) rec._postStepAwakeConfirmed = true;
    return false;
  }
  if (rec.floorBody) return afterStep || !rec._hadCommand;
  return shouldSkipSleepingKinematics(rec.entity, rec.spec, {
    sleeping: true,
    held: rec._legacyReels > 0,
    hadCommand: afterStep ? false : rec._hadCommand === true,
  });
}

// Adopt the validated native verdict, after body remapping and line restore.
// Staging used scratch entities. Never register a watch on one of those.
export function restoreSleepingRows(owner, mirrors) {
  const table = owner._bodyTable;
  table.orderDynamicRows(owner.dynamicRecords);
  for (const rec of owner.dynamicRecords) {
    const entity = rec.entity;
    if (!rec.body.isSleeping()) continue;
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
  const radius = articulatedColliderRadius(rec);
  for (const other of owner.records.values()) {
    if (rec === other) continue;
    const reach = radius + articulatedColliderRadius(other);
    if (Math.abs(table.poseX[row] - table.poseX[other._row]) > reach
      || Math.abs(table.poseZ[row] - table.poseZ[other._row]) > reach) continue;
    for (const collider of other.colliders) {
      if (!canTouch(rec.collider, collider)) continue;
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

function canTouch(a, b) {
  const ga = a.collisionGroups(), gb = b.collisionGroups();
  return (ga >>> 16 & gb) !== 0 && (gb >>> 16 & ga) !== 0 && !a.isSensor() && !b.isSensor();
}

const restoredSleepRows = [];
const still = { x: 0, y: 0, z: 0 };
const delta = { ...still }, center = { ...still }, half = { ...still };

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
    ? ((floorVy ?? bodyLinvel(rec.body).y) - (rec._floorCarried || rec._floorThrow ? 0 : (owner._floorLaw?.gravity || 0) * dt)) * dt : 0;
  if (!dx && !dz && !dy) return;
  const radius = articulatedColliderRadius(rec);
  const row = rec._row;
  center.x = table.poseX[row] + dx * 0.5;
  center.z = table.poseZ[row] + dz * 0.5;
  center.y = (rec.floorBody ? rec.entity.pos.y || 0 : 0) + dy * 0.5;
  half.x = radius + Math.abs(dx) * 0.5;
  half.y = radius + Math.abs(dy) * 0.5;
  half.z = radius + Math.abs(dz) * 0.5;
  if (!owner._restoredSleep && !table.restingNear(center.x, center.z, half.x + 0.25, half.z + 0.25, owner.tick)) return;
  delta.x = dx; delta.y = dy; delta.z = dz;
  const candidates = owner._sweepCandidates ??= [];
  candidates.length = 0;
  if (owner._restoredSleep) {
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
  const sweepHits = owner._batchIO?.sweepHits;
  const x = table.poseX[row], z = table.poseZ[row];
  const length2 = dx * dx + dz * dz;
  for (const target of candidates) {
    const other = target._row;
    if (!table.resting(other)) continue;
    // The broad phase includes fat boxes and corners the sweep never reaches.
    // Reject only outside both full compound bounds plus f32 travel slack.
    if (length2 > 0 && table.poseKnown(row) && table.poseKnown(other)) {
      const rx = table.poseX[other] - x, rz = table.poseZ[other] - z;
      const t = Math.min(1, Math.max(0, (rx * dx + rz * dz) / length2));
      const sx = rx - dx * t, sz = rz - dz * t;
      const reach = radius + articulatedColliderRadius(target) + 0.25
        + (Math.abs(x) + Math.abs(z) + Math.abs(dx) + Math.abs(dz)) * 1e-6;
      if (sx * sx + sz * sz > reach * reach) continue;
    }
    // Velocities and wakes do not change collider positions. Flush just once
    // until the next explicit pose write, preserving sweep and wake order.
    if (!owner._sweepPosesCurrent) {
      owner.world.propagateModifiedBodyPositionsToColliders();
      owner._sweepPosesCurrent = true;
    }
    outer: for (const a of rec.colliders) for (const b of target.colliders) {
      if (!canTouch(a, b)) continue;
      if (sweepHits ? sweepHits(a, delta, b, still) : a.castCollider(delta, b, still, 0, 1, false)) {
        wakeSleepingBody(owner, target);
        break outer;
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
  if (rec._forcesDirty) {
    resetBodyForces(rec.body);
    rec._forcesDirty = false;
  }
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
