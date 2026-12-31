// Physics, AI and flight read the published tier. An explicit wake is queued for the next classifier pass.
import { RUNTIMES, PRESENTATION_MIRRORS, newActivityOwner, journalOwnerLife } from './activityJournal.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { SIM_TIER } from './activityClassification.js';
import { hasNearWorkSlot, shouldOwnerThink } from '../core/activityScheduler.js';

function isExactTier(tier) {
  return tier === SIM_TIER.S0_EXACT || tier === SIM_TIER.S1_NEAR;
}

// Wake an offscreen actor on the next pass, including an immediate physics handoff when requested.
export function requestActivityReclassify(state, entity, options = null) {
  const runtime = state && RUNTIMES.get(state);
  if (!runtime || !entity || entity.id == null) {
    // Fail closed: a cause that cannot be keyed by body+id is uncovered, so the
    // next pass runs full discovery instead of trusting the journal. Both
    // cache-current predicates consult this flag, so a same-tick ensure can
    // never return without discharging it.
    if (runtime && !(state.entities && PRESENTATION_MIRRORS.has(state.entities))) {
      (runtime.owner || (runtime.owner = newActivityOwner())).journalUncoveredPending = true;
    } else if (runtime?.owner) runtime.owner.journalUncoveredPending = true;
    return;
  }
  // Body-derived ID candidates forward only for the current occupant. A
  // stale body (vacant id, or a successor now holds the id) must fail the
  // drain's strict occupancy validation without leaving an independent ID
  // candidate behind: the id sets resolve by id alone at the next pass and
  // would resurrect the rejected id against the successor's record. The
  // body+life journal below still queues for the sim owner, so the drain
  // rejects the ownership mutation while touched-id resolution flags an
  // unaccounted successor uncovered. Presentation mirrors keep their lean
  // dirty-id path, and owners without an entity index cannot contradict
  // occupancy, so both keep the unconditional insert.
  const presentationMirror = !!(state.entities && PRESENTATION_MIRRORS.has(state.entities));
  const indexed = !!(state.entities && typeof state.entities.get === 'function');
  const currentOccupant = presentationMirror || !indexed || state.entities.get(entity.id) === entity;
  if (currentOccupant) runtime.requestedReclassifyIds.add(entity.id);
  // Journal the actual body+life beside the id sets so a same-tick refresh can
  // tell a covered cause from an uncovered one (and retire a replaced life
  // before admitting its successor). Presentation mirrors never journal: the
  // lean pass keeps its own dirty-id path.
  if (runtime.owner && !presentationMirror) {
    journalOwnerLife(runtime.owner, entity, 'reclassify');
  }
  // Same-life physical publication/withdrawal is an immediate authority boundary,
  // including loading and minimal owners without an entity index. The incremental
  // owner now discharges it by reclassifying (and re-partitioning) this one body at
  // the next ensure instead of forcing a whole-world pass; before the owner seeds,
  // the seed pass visits every body anyway. Ordinary owner wake requests keep their
  // existing next-classify cadence through requestedReclassifyIds above.
  if (currentOccupant && options?.physicsPublication === true) {
    (runtime.forcePartitionIds || (runtime.forcePartitionIds = new Set())).add(entity.id);
    runtime._staticMembershipDirty = true;
  }
}

/** Resting out of the pilot's reach: coasting.js moves it, so the solver and the flight step do not. */
export function isCoasting(entity) {
  return entity._coasting !== undefined && entity._coasting === (entity.occupantGeneration ?? 0);
}

export function entityNeedsPhysics(entity) {
  if (!entity || entity.alive === false) return false;
  if (isCoasting(entity)) return false;
  if (entity.type === 'projectile') return true;
  if (entity.type === 'station') return true;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  return isExactTier(activity.simTier);
}

/**
 * Cached classify physics partition: 0 = skip, 1 = static sync, 2 = dynamic sync.
 * Mirrors entityNeedsPhysics + shouldSyncPhysicsBodyEntity + isDynamicPhysicsBodyEntity
 * (projectile forced dynamic). Quiet revisits read the byte; applyStamp refreshes on
 * simTier / pinnedExact flips.
 *
 * Partition flips take an entity in or out of the spatial-hash physics layers — a
 * consumer caching "members the hash cannot see" (the travel-infrastructure
 * uncovered set) latches on this epoch rather than walking entityList every call.
 */
let PHYSICS_PARTITION_EPOCH = 0;
let HULL_PHYSICS_PARTITION_EPOCH = 0;
export function physicsPartitionEpoch() { return PHYSICS_PARTITION_EPOCH; }
export function hullPhysicsPartitionEpoch() { return HULL_PHYSICS_PARTITION_EPOCH; }

function notePhysicsPartitionChange(entity) {
  PHYSICS_PARTITION_EPOCH += 1;
  // Projectile partition churn cannot change the non-projectile hull query.
  if (entity.type === 'ship' || entity.type === 'drone') HULL_PHYSICS_PARTITION_EPOCH += 1;
}

export function refreshPhysicsPartition(entity) {
  const before = entity && entity._physicsPartition;
  if (!entity || entity.alive === false) {
    if (entity) {
      entity._physicsPartition = 0;
      if (before === 1 || before === 2) notePhysicsPartitionChange(entity);
    }
    return 0;
  }
  if (!entityNeedsPhysics(entity) || !shouldSyncPhysicsBodyEntity(entity)) {
    entity._physicsPartition = 0;
    if (before === 1 || before === 2) notePhysicsPartitionChange(entity);
    return 0;
  }
  const kind = (isDynamicPhysicsBodyEntity(entity) || entity.type === 'projectile') ? 2 : 1;
  entity._physicsPartition = kind;
  if (kind !== before) notePhysicsPartitionChange(entity);
  return kind;
}

/** True for a body physics leaves alone: far off screen, or with no physics shape at all. */
export function physicsSkips(entity) {
  return entity._physicsPartition === 0;
}

/**
 * Move a body that physics is not stepping. From here its owner accounts for the time it
 * spends off screen, so the catch-up on its way back must not cover that time again.
 */
export function carryUnsteppedBody(entity, vx, vz, dt) {
  entity.vel.x = vx;
  entity.vel.z = vz;
  entity.pos.x += vx * dt;
  entity.pos.z += vz * dt;
  if (entity.activity) entity.activity.lastExactT = NaN;
}

/**
 * Exact/near craft keep the 60 Hz flight integrator. Abstract/dormant/aggregate craft are
 * owned by catch-up / scheduled wakes — continuous drag on a shelved actor fights that
 * authority and burns registry.step on the settled long-tail. A live intent on a wake edge
 * still steps once so the command is consumed.
 */
export function entityNeedsFlightStep(entity) {
  if (!entity || entity.alive === false) return false;
  if (isCoasting(entity)) return false;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  if (isExactTier(activity.simTier)) return true;
  const intent = entity.data && entity.data.intent;
  return !!(intent && typeof intent === 'object');
}

export function entityNeedsAiThink(entity, state = null) {
  if (!entity || entity.alive === false) return false;
  const runtime = state && RUNTIMES.get(state);
  if (runtime && runtime.wakeTokensById.get(entity.id) === (state.tick | 0)) return true;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  const tier = activity.simTier;
  if (tier === SIM_TIER.S0_EXACT) return true;
  if (tier === SIM_TIER.S1_NEAR) {
    if (!hasNearWorkSlot(state, entity)) return false;
    const tick = state && Number.isInteger(state.tick) ? state.tick : 0;
    return shouldOwnerThink(tick, entity, {
      nearPeriodTicks: 2,
      playerId: state && state.playerId,
    });
  }
  if (tier === SIM_TIER.S2_ABSTRACT || tier === SIM_TIER.S3_DORMANT || tier === SIM_TIER.S4_AGGREGATE) {
    const due = Number(activity.nextEventAtT);
    const simTime = state && Number.isFinite(state.simTime) ? state.simTime : -1;
    return Number.isFinite(due) && due >= 0 && simTime >= due;
  }
  return isExactTier(tier);
}

export { isExactTier };
