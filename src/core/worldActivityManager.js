// One per-tick activity authority. Physics, AI, and presentation consume this
// frame; they do not rebuild membership themselves.

export {
  ensureActivityClassified,
  entityNeedsAiThink,
  entityNeedsPhysics,
  getActivityOwnerEntities,
  getActivityTransitionEntities,
  getActivityInitialInactiveEntities,
  getActivityWakeEvents,
  physicsReachWuFromState,
  registerActivityPresentationMirror,
} from '../world/activityRuntime.js';

export {
  SYSTEM_ACTIVITY_SCOPE,
  SYSTEM_ACTIVITY_SCOPES,
  NEAR_PLAYER_ACTIVITY_RADIUS_WU,
  getSystemActivityScope,
  getSystemActivityRadius,
  isSystemScopeActive,
} from './activityScheduler.js';

import { ensureActivityClassified as classify } from '../world/activityRuntime.js';
import { SIM_TIER } from '../world/activityClassification.js';
import {
  getSystemActivityScope,
  isSystemScopeActive,
} from './activityScheduler.js';
import { resolveActiveSimMode, SIM_MODE } from './catchupPolicy.js';
import { getSystemWorkCounters } from './systemWorkCounters.js';

// System-owned time is distinct from the existing physics-owned activity stamp.
// The optional versioned bag is saved by the world owner. No second tick queue is
// introduced: a converted owner calls this authority from its existing update.
export const SYSTEM_ACTIVITY_SCHEMA_VERSION = 1;
const READY_SCOPE = Object.freeze({ ready: true, runCurrent: true, work: 0 });
const PREPARED_SCOPE = Object.freeze({ ready: true, runCurrent: false, work: 0 });
const SLEEPING_SCOPE = Object.freeze({ ready: false, runCurrent: false, work: 0 });

function applyUntrackedCurrent(options, tick) {
  if (typeof options.applyCurrent !== 'function') return READY_SCOPE;
  options.applyCurrent({ tick, dt: 1 / 60 });
  return { ready: true, runCurrent: false, work: 0 };
}

function plainCursor(value, depth = 0) {
  if (depth > 16) throw new TypeError('System activity cursor is too deeply nested');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (!value || typeof value !== 'object'
      || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype
        && Object.getPrototypeOf(value) !== null)) throw new TypeError('System activity cursor must be plain JSON');
  for (const child of Object.values(value)) plainCursor(child, depth + 1);
}

function validTick(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function scopeTick(state) {
  if (!validTick(state?.tick)) throw new RangeError('System activity requires a nonnegative integer tick');
  return state.tick;
}

function scopeIdentity(state, systemId, options) {
  const entity = options.entity;
  const sectorId = options.sectorId ?? entity?.sectorId ?? entity?.data?.sectorId
    ?? entity?.homeSectorId ?? entity?.data?.homeSectorId ?? state.world?.currentSectorId;
  if (getSystemActivityScope(systemId) === 'sector') {
    if (sectorId == null) return null;
    const suffix = options.recordId == null ? '' : `:record:${String(options.recordId)}`;
    return { key: `sector:${String(sectorId)}${suffix}`, sectorId, entityId: null, generation: null };
  }
  if (!entity || entity.id == null) return null;
  const durableId = options.recordId ?? entity.worldRecordId ?? entity.data?.worldRecordId;
  const generation = entity.occupantGeneration ?? 0;
  return { key: durableId == null ? `entity:${entity.id}:${generation}` : `record:${String(durableId)}`,
    sectorId: sectorId ?? null, entityId: entity.id, generation };
}

function systemBag(state, systemId, create = false) {
  if (!state.world) return null;
  let activity = state.world.systemActivity;
  if (!activity && create) {
    activity = state.world.systemActivity = { schemaVersion: SYSTEM_ACTIVITY_SCHEMA_VERSION, systems: {}, budgets: {} };
  }
  if (!activity) return null;
  if (!Object.prototype.hasOwnProperty.call(activity.systems, systemId)) {
    if (!create) return null;
    Object.defineProperty(activity.systems, systemId, { value: {}, enumerable: true, writable: true, configurable: true });
  }
  return activity.systems[systemId];
}

function bypassSystemScope(state, systemId) {
  const scope = getSystemActivityScope(systemId);
  return !state?.world || scope === 'global' || scope === 'entity-tier'
    || resolveActiveSimMode(state) === SIM_MODE.SWARM;
}

/** Readiness is gameplay authority; presentation need not wait on this flag. */
export function isSystemScopeReady(state, systemId, options = {}) {
  if (bypassSystemScope(state, systemId)) return true;
  const identity = scopeIdentity(state, systemId, options);
  if (!identity) return true;
  const record = systemBag(state, systemId)?.[identity.key];
  return !record || record.ready === true;
}

/** Targeted owner events call this before reading/mutating a sleeping place. */
export function requestSystemScopeWake(state, systemId, options = {}) {
  if (bypassSystemScope(state, systemId)) return true;
  const identity = scopeIdentity(state, systemId, options);
  if (!identity) return true;
  const record = systemBag(state, systemId)?.[identity.key];
  if (!record || record.ready) return true;
  record.wakeRequested = true;
  return false;
}

/** Retired entity lives must not leave unbounded historical processing cursors. */
export function forgetSystemScope(state, systemId, options = {}) {
  const identity = scopeIdentity(state, systemId, options);
  const records = systemBag(state, systemId);
  if (identity && records) delete records[identity.key];
}

/** Commit only after the owner has applied its ordinary current-tick rule. */
export function completeSystemScopeTick(state, systemId, options = {}) {
  if (bypassSystemScope(state, systemId)) return;
  const identity = scopeIdentity(state, systemId, options);
  const record = identity && systemBag(state, systemId)?.[identity.key];
  if (!record) return;
  const tick = scopeTick(state);
  if (record.currentGrantTick !== tick || record.processedThroughTick !== tick - 1 || record.cursor != null) {
    throw new Error('Cannot commit an incomplete system activity tick');
  }
  record.processedThroughTick = tick;
  record.ready = true;
  record.simTier = SIM_TIER.S0_EXACT;
  record.wakeRequested = false;
  delete record.currentGrantTick;
}

/**
 * Extend the existing activity authority for one independently reconstructible
 * sector/entity record. The owner still executes its ordinary current-tick rule
 * when runCurrent is true, then calls completeSystemScopeTick. Supplying
 * applyCurrent executes and commits that rule here, after it returns successfully.
 * reconstruct receives the exact missing tick interval.
 * replayOne performs ONE original record visit and returns { done, cursor };
 * done ends that historical tick, otherwise cursor resumes the same tick.
 * Replay may only use owned state and preserved historical inputs, never today's
 * neighbor state or a reordered shared RNG stream.
 * Only the owning update calls this once per record per tick. Event handlers use
 * the read/wake functions, retaining one-shot requests in their own saved queue.
 */
export function updateSystemScope(state, systemId, options = {}) {
  return advanceSystemScope(state, systemId, options, false);
}

/**
 * A synchronous gameplay read needs the historical state before the ordinary
 * owner slot. Use the same reconstruction and shared work budget, publish only
 * the completed history, and leave this tick's normal rule unconsumed.
 */
export function prepareSystemScope(state, systemId, options = {}) {
  return advanceSystemScope(state, systemId, { ...options, wake: true }, true);
}

function advanceSystemScope(state, systemId, options, prepareOnly) {
  if (bypassSystemScope(state, systemId)) return prepareOnly
    ? PREPARED_SCOPE : applyUntrackedCurrent(options, state?.tick);
  const identity = scopeIdentity(state, systemId, options);
  if (!identity) return prepareOnly ? PREPARED_SCOPE : applyUntrackedCurrent(options, state?.tick);
  const tick = scopeTick(state);
  const active = isSystemScopeActive(state, systemId, options);
  let records = systemBag(state, systemId);
  let record = records?.[identity.key];
  if (record?.currentGrantTick === tick) return SLEEPING_SCOPE;
  if (!record && active) return prepareOnly ? PREPARED_SCOPE : applyUntrackedCurrent(options, tick);
  if (!record) {
    records = systemBag(state, systemId, true);
    record = records[identity.key] = { ...identity, simTier: SIM_TIER.S3_DORMANT,
      dormantTick: tick, processedThroughTick: tick - 1, targetTick: tick - 1,
      cursor: null, ready: false, wakeRequested: false };
  }
  // A newly targeted place may have no prior sleeping stamp to request against.
  // This is the same one-shot wake as requestSystemScopeWake, admitted while the
  // owner creates its first scope record at the ordinary update boundary.
  if (options.wake === true) record.wakeRequested = true;
  if (!active && !record.wakeRequested) {
    if (record.ready) {
      record.ready = false;
      record.dormantTick = tick;
      record.processedThroughTick = tick - 1;
      record.targetTick = tick - 1;
      record.cursor = null;
      record.simTier = SIM_TIER.S3_DORMANT;
    }
    return SLEEPING_SCOPE;
  }
  // Do not publish a stale fixed arrival target. Every invocation catches up to
  // the live rule boundary, then the caller executes the current tick normally.
  const targetTick = tick - 1;
  if (record.processedThroughTick > targetTick) {
    // Repeated same-tick readers must not apply the current rule twice.
    return { ready: record.ready, runCurrent: false, work: 0 };
  }
  record.targetTick = targetTick;
  record.ready = false;
  let work = 0;
  if (record.processedThroughTick < targetTick) {
    if (typeof options.reconstruct === 'function') {
      if (record.cursor != null) throw new Error('Cannot replace a partial replay with closed-form reconstruction');
      const fromTick = record.processedThroughTick + 1;
      options.reconstruct({ fromTick, toTick: targetTick,
        elapsedTicks: targetTick - record.processedThroughTick, record });
      record.processedThroughTick = targetTick;
    } else if (typeof options.replayOne === 'function') {
      record.replay = true;
      const medianWork = options.medianWork;
      if (!Number.isFinite(medianWork) || medianWork < 0) throw new RangeError('Catch-up requires the measured S1 median');
      const limit = medianWork * 0.1;
      const budgets = state.world.systemActivity.budgets;
      let budget = budgets[systemId];
      if (!budget || budget.tick !== tick) budget = budgets[systemId] = { tick, limit, spent: 0 };
      if (budget.limit !== limit) throw new Error('All partitions of a system must share its S1 budget');
      // No banking/rounding up: U below one cannot pay one indivisible record.
      while (record.processedThroughTick < targetTick && budget.spent + 1 <= limit) {
        budget.spent += 1;
        work += 1;
        const replayTick = record.processedThroughTick + 1;
        const context = { tick: replayTick, dt: 1 / 60, cursor: record.cursor, record };
        const counter = getSystemWorkCounters();
        const result = counter
          ? counter.replayRecord(systemId, options.replayOne, null, [context])
          : options.replayOne(context);
        if (!result || typeof result.done !== 'boolean') throw new TypeError('Replay must return its record cursor and tick completion');
        if (!result.done && result.cursor == null) throw new TypeError('Partial replay requires a resumable cursor');
        if (!result.done) plainCursor(result.cursor);
        record.cursor = result.done ? null : result.cursor;
        if (result.done) record.processedThroughTick = replayTick;
      }
    } else {
      throw new Error(`Dormant system ${systemId} has no reconstruction rule`);
    }
  }
  record.ready = false;
  if (record.processedThroughTick !== targetTick) return { ready: false, runCurrent: false, work };
  if (prepareOnly) {
    // A ready record always has processedThroughTick === targetTick + 1 in the
    // saved schema. Preparing tick zero has the empty boundary (-1, -2).
    record.targetTick = record.processedThroughTick - 1;
    record.ready = true;
    record.simTier = SIM_TIER.S0_EXACT;
    // A targeted read outside the player's scope must still admit the ordinary
    // current rule when that owner reaches its slot later in the same tick.
    record.wakeRequested = true;
    return { ready: true, runCurrent: false, work };
  }
  record.currentGrantTick = tick;
  if (typeof options.applyCurrent !== 'function') return { ready: false, runCurrent: true, work };
  options.applyCurrent({ tick, dt: 1 / 60 });
  completeSystemScopeTick(state, systemId, options);
  return { ready: true, runCurrent: false, work };
}

/**
 * Additive world-bag migration. Older envelopes omit this optional bag entirely;
 * preserving absence avoids a schema-only change to the pinned replay hash.
 * World restore calls this before sector entry or any converted owner can run.
 */
export function migrateSystemActivity(input, savedTick) {
  if (input == null) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || input.schemaVersion !== SYSTEM_ACTIVITY_SCHEMA_VERSION) {
    throw new TypeError('Unsupported system activity save schema');
  }
  if (savedTick !== undefined && !validTick(savedTick)) throw new TypeError('Invalid system activity save tick');
  const out = { schemaVersion: SYSTEM_ACTIVITY_SCHEMA_VERSION, systems: {}, budgets: {} };
  for (const [systemId, records] of Object.entries(input.systems || {})) {
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new TypeError('Invalid system activity records');
    const target = {};
    Object.defineProperty(out.systems, systemId, { value: target, enumerable: true, writable: true, configurable: true });
    for (const [key, raw] of Object.entries(records)) {
      if (!raw || !validTick(raw.dormantTick) || !Number.isSafeInteger(raw.processedThroughTick)
          || raw.processedThroughTick < -1 || !Number.isSafeInteger(raw.targetTick)
          || raw.targetTick < (raw.ready && raw.processedThroughTick === -1 ? -2 : -1)
          || typeof raw.ready !== 'boolean' || typeof raw.wakeRequested !== 'boolean'
          || raw.key !== key || (raw.ready ? raw.processedThroughTick !== raw.targetTick + 1
            || raw.cursor != null : raw.processedThroughTick > raw.targetTick)
          || (savedTick !== undefined && (raw.dormantTick > savedTick || raw.processedThroughTick > savedTick
            || raw.targetTick >= savedTick))
          || (raw.currentGrantTick != null && (raw.currentGrantTick !== raw.targetTick + 1 || raw.ready))
          || (raw.replay && !Object.prototype.hasOwnProperty.call(input.budgets || {}, systemId))) {
        throw new TypeError('Invalid system activity cursor');
      }
      plainCursor(raw.cursor);
      Object.defineProperty(target, key, { value: structuredClone(raw), enumerable: true, writable: true, configurable: true });
    }
  }
  for (const [systemId, raw] of Object.entries(input.budgets || {})) {
    if (!validTick(raw?.tick) || !Number.isFinite(raw.limit) || raw.limit < 0
        || !Number.isSafeInteger(raw.spent) || raw.spent < 0 || raw.spent > raw.limit
        || (savedTick !== undefined && raw.tick > savedTick)) {
      throw new TypeError('Invalid system activity work budget');
    }
    Object.defineProperty(out.budgets, systemId, { value: { tick: raw.tick, limit: raw.limit, spent: raw.spent },
      enumerable: true, writable: true, configurable: true });
  }
  return out;
}

export function restoreSystemActivity(state, input) {
  const candidate = migrateSystemActivity(input, state.tick);
  if (candidate === undefined) delete state.world.systemActivity;
  else state.world.systemActivity = candidate;
}

export function publishActivityFrame(state) {
  return classify(state);
}

export function getActivityFrame(state) {
  const runtime = classify(state);
  if (!runtime) return null;
  const frame = runtime.frame || (runtime.frame = {
    exactIds: runtime.exactIds,
    nearIds: runtime.nearIds,
    abstractIds: runtime.abstractIds,
    dormantIds: runtime.dormantIds,
    activeAiEntities: runtime.activeAiEntities,
    activeTrafficEntities: runtime.activeTrafficEntities,
    activityTransitionAiEntities: runtime.activityTransitionAiEntities,
    renderGlassIds: runtime.glassIds,
    renderRunwayIds: runtime.runwayIds,
    exactDynamicEntities: runtime.physicsDynamics,
    exactStaticCells: runtime.physicsStatics,
    physicsReachWu: runtime.physicsReachWu,
    counts: runtime.counts,
    reasonsById: runtime.reasonsById,
    changedIds: runtime.changedIds,
    wakeEventsById: runtime.wakeEventsById,
    wakeTokensById: runtime.wakeTokensById,
  });
  frame.exactIds = runtime.exactIds;
  frame.nearIds = runtime.nearIds;
  frame.abstractIds = runtime.abstractIds;
  frame.dormantIds = runtime.dormantIds;
  frame.activeAiEntities = runtime.activeAiEntities;
  frame.activeTrafficEntities = runtime.activeTrafficEntities;
  frame.activityTransitionAiEntities = runtime.activityTransitionAiEntities;
  frame.renderGlassIds = runtime.glassIds;
  frame.renderRunwayIds = runtime.runwayIds;
  frame.exactDynamicEntities = runtime.physicsDynamics;
  frame.exactStaticCells = runtime.physicsStatics;
  frame.physicsReachWu = runtime.physicsReachWu;
  frame.counts = runtime.counts;
  frame.reasonsById = runtime.reasonsById;
  frame.changedIds = runtime.changedIds;
  frame.wakeEventsById = runtime.wakeEventsById;
  frame.wakeTokensById = runtime.wakeTokensById;
  frame.classifyVisits = runtime.classifyVisits;
  frame.classifyMode = runtime.classifyMode;
  return frame;
}
