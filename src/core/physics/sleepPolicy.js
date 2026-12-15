// Per-step policy reads and updates the same native records and sparse rows as the body owner.
import { SIM_TIER } from '../../world/activityClassification.js';
import { wakeBody } from '../rapierBodyIO.js';
import { watchSleepingCommands } from '../physicsAuthority.js';
import { ROSTER_FLOOR } from '../physicsBodyTable.js';
import { STEP_FLOOR, STEP_HELM_LOCKED, SNAPSHOT_SCALARS, finite, mayBeLatchBody, resetBodyForces } from './bodyRecord.js';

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
  if (spec.material === 'projectile' || entity.type === 'projectile' || entity.isPlayer === true) return false;
  if (!isLooseRestingBody(entity.type)) {
    const tier = entity.activity?.simTier;
    if (tier !== SIM_TIER.S2_ABSTRACT && tier !== SIM_TIER.S3_DORMANT && tier !== SIM_TIER.S4_AGGREGATE) return false;
  }
  const data = entity.data;
  // A fresh fracture can be born on a no-interpolation frame. That is a temporary
  // wake condition, not a reason to mint a native body which can never sleep.
  if (entity.flags && entity.flags.noInterp && !data?.physicalBreakup) return false;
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
export function stampPublishedSleep(rec) {
  if (rec.entity && rec.body && typeof rec.body.isSleeping === 'function') {
    const sleeping = rec._sleepAllowed !== false && rec._postStepAwakeConfirmed !== true
      && rec.body.isSleeping() === true;
    stampIslandSleep(rec, sleeping);
    return sleeping ? 1 : 0;
  }
  return rec.entity?.physicsSleeping === true ? 1 : 0;
}

export function wakeSleepingBody(owner, rec) {
  if (!rec || !rec.body) return;
  owner._bodyTable.activate(rec._row);
  // Explicit wakes between the post-step passes invalidate the cached skip verdict.
  rec._postStepSleepSkip = false;
  if (typeof rec.body.wakeUp === 'function') wakeBody(rec.body);
  if (typeof rec.body.setCanSleep === 'function') {
    rec.body.setCanSleep(false);
    rec._sleepAllowed = false;
  }
  if (rec.entity) rec.entity.physicsSleeping = false;
}

export function refreshSleepPolicy(owner) {
  const held = owner._sleepHeld;
  // This set owns legacy replay canonicalization; a modern reel revision alone cannot enable it.
  const reeled = owner._sleepReeled;
  held.clear();
  reeled.clear();
  for (const attachment of owner.attachments.values()) {
    if (attachment.owner) held.add(attachment.owner);
    if (attachment.target) held.add(attachment.target);
    const isReeled = Math.max(0, Math.trunc(finite(attachment.reelRevision))) > 0;
    if (isReeled && attachment.spring?.canonicalizeReplay === true) {
      if (attachment.owner) reeled.add(attachment.owner);
      if (attachment.target) reeled.add(attachment.target);
    }
  }
}

// Non-command edits are already visible in the ordinary binding/pose pass.
// A changed tier, job or clamp must reach policy before the very next solve.
export function checkRestingInputs(table, row, entity) {
  const floor = (table.rosterFlags[row] & ROSTER_FLOOR) !== 0;
  if (entity.physicsSleeping !== true || entity.carry || entity.flags?.noInterp
    || (floor ? entity.data?.craneHeld : !mayRapierIslandSleep(entity, table.rosterSpec[row]))) {
    table.activate(row);
  }
}

export function refreshBodySleepPolicy(owner, rec, activeCarry) {
  const held = owner._sleepHeld.size !== 0 && owner._sleepHeld.has(rec);
  // Rapier is allowed to sleep a gently spinning free body long before it looks
  // stationary. Use the last native row (chip publication can be sliced), including
  // the speed at the rim. Keep native dwell, hold, contact and command wake rules.
  const movingFragment = !rec.floorBody && rec.entity.data?.physicalBreakup === true
    && owner._bodyTable.fragmentMoving(rec._row, rec.spec.radius);
  if (rec.floorBody === true) {
    // FLOOR-GRAVITY-1: a body on a line rides at the line's height (the Massline carries its
    // load); gravity takes it back the moment the line lets go.
    // A suspended billet is still the same tetherable floor body. A clamp
    // holds it against rope force until the room trips the latch. Keep the
    // ordinary rope carry spring off while the clamp owns the height. When a
    // line opens the jaws, the load drops off the clearance onto the line.
    const clamped = rec.entity.data?.craneHeld === true;
    if ((rec._craneHeld === true) !== clamped) {
      rec.body.lockTranslations(clamped, true);
      rec.body.lockRotations(clamped, true);
      if (!clamped && held && owner._floorLaw) owner.floorPhysics.dropOntoLine(rec);
      rec._craneHeld = clamped;
    }
    const carried = (held || rec.entity.data?.orbitHeld === true) && !clamped;
    if (carried) rec._floorThrow = null;
    if ((rec._floorCarried === true) !== carried) {
      rec._floorCarried = carried;
      if (typeof rec.body.setGravityScale === 'function') rec.body.setGravityScale(carried ? 0 : 1, true);
    }
  }
  const allow = (rec.floorBody === true || mayRapierIslandSleep(rec.entity, rec.spec))
    && !held && !activeCarry && !rec._craneHeld && !rec._floorThrow && !movingFragment
    && !(rec.entity && rec.entity.flags && rec.entity.flags.noInterp);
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
    held: owner._sleepReeled.has(rec),
    hadCommand: afterStep ? false : rec._hadCommand === true,
  });
}

export function publishRest(owner, rec, row) {
  // Sleep is a transition even for a chip whose telemetry turn is later.
  // A solver wake has no prediction of its own. Contacts must see a
  // stationary partner, never the velocity or give flags of its last flight.
  const table = owner._bodyTable;
  stampIslandSleep(rec, true);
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
    || mayBeLatchBody(rec.entity) || rec.ceresWorkfleetEntity) return;
  table.rest(row);
  watchSleepingCommands(rec.entity, owner._commandWakes);
}

export function stampIslandSleep(rec, sleeping) {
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
      if (rec.floorBody) entity.vel.y = 0;
    }
    entity.angVel = 0;
  }
  const handle = rec.body.handle;
  const islandId = typeof handle === 'number' ? handle
    : (typeof rec.body.islandId === 'function' ? rec.body.islandId() | 0 : 0);
  if (entity.physicsIslandId !== islandId) entity.physicsIslandId = islandId;
}
