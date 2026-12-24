import * as THREE from 'three';
import {
  prepareExactShaderProgram, programCompleted, programCompletion, programReadyForDraw,
  programReleasedOnly, programWrapperDead,
} from './shaderLinkReporter.js';
export { programWrapperDead, retireScenePipelineReadinessPrograms } from './shaderLinkReporter.js';
import { flightBindings, useStockProgram } from './programTable.js';
import { canonicalizeObjectSurfaceProgramKeys } from './surfaceProgramKeys.js';
import { materialTextureFault } from './residencyManager.js';
import { wallNowMs as unreadyGuardNowMs } from '../core/wallNow.js';
import { captureGpuResidencyPass, touchSubjectOnExactTarget } from './residencyManager.js';
import { currentResidencyContextGeneration } from './gpuResidency.js';
import {
  LEAN_PASS_OFFSCREEN,
  leanDrawProven, previousDrawMap, publishDrawBinding, submittedDrawBinding,
  leanPassKind,
  leanPassesEnabled,
  noteGuardedDraw,
  noteLeanDraw,
  noteLeanPass,
  proveAfterCleanDraw,
} from './leanDrawProof.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { programKeyTable } from './programCanon.js';
import { makeGpuQueuePacer, deviceBudgetRemaining, deviceBudgetSpent, deviceLifetime, scheduleDeviceCheck } from './gpuQueuePace.js';
import {
  orientationDetachedHoldActive,
  orientationHoldHidesDrawable,
  detachedGeometryUploadPending,
  packageDetachSerialNow,
  preparePresentedDraw, presentedGeometryBlocked,
  presentedDetachDrawsArmed,
  queuePresentedDetachRehydrate,
} from './packageCpuDetach.js';
import { detachBankStaticImageTexturesForMaterial as detachStaticImageTexturesForMaterial } from './textureBank.js';


import { shouldStartHeavyAdmission } from './admissionSliceBudget.js';
import { bootLedger, createLoadRequirement, getLoadRequirement, getLoadSession, noteLoadTimerExpired, watchOpeningHandles } from '../core/loadSession.js';
import { forcedFrameSpend, FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from './decodeTasks.js';
import { beginBootWork, reportBootWork } from '../core/bootWork.js';
import { armCallbackAfterPresent } from './compilePresentSlice.js';
import { dedupWarn } from '../core/warnDedup.js';
import { cookLiveSceneGpu } from './liveSceneCook.js';
import { openingPlanIsCurrent } from './openingSubmissionPlan.js';
import { yieldToBrowser } from './residencyManager.js';
import { wallNowMs as ledgerNow } from '../core/wallNow.js';

/**
 * Failure codes the single-owner wrapper may still recover by an automatic second attempt
 * (a recapture after a drifting census, a residency owner that went inactive mid-admission,
 * or a lost context being rebuilt). A requirement must NOT verdict `retry` for these while
 * that attempt is still coming: it fails only when the wrapper gives up (LOAD-16 blocker 2).
 */
export const OPENING_RETRYABLE_FAILURE_CODES = Object.freeze([
  'OPENING_PLAN_INCOMPLETE', 'GPU_RESIDENCY_OWNER_INACTIVE', 'OPENING_EXACT_OWNER_INACTIVE',
  'GPU_CONTEXT_LOST',
]);

export function openingFailureIsRetryable(error) {
  return OPENING_RETRYABLE_FAILURE_CODES.includes(error?.code)
    || error?.message === 'webgl-context-lost-during-live-sector-cook';
}

function gpuContextIsLost(state) {
  const render = state && state.render;
  if (!render) return false;
  if (render.contextLost === true) return true;
  if (render.contextRecovery && render.contextRecovery.pending === true) return true;
  const renderer = render.renderer;
  try {
    const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    return !!(gl && typeof gl.isContextLost === 'function' && gl.isContextLost());
  } catch {
    return true;
  }
}

function timeout(ms, value = { ok: false, timeout: true }) {
  let timer = null;
  const promise = new Promise((resolve) => {
    timer = setTimeout(() => {
      timer = null;
      resolve(value);
    }, ms);
  });
  return {
    promise,
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

// A settled admission must release the losing timer, including rejection paths.
// This only owns the deadline; it does not cancel the underlying GPU operation.
export function raceDeadline(promise, timeoutMs, timeoutValue) {
  const limit = timeout(timeoutMs, timeoutValue);
  return Promise.race([promise, limit.promise]).finally(() => limit.cancel());
}

/**
 * Wait for a promise to settle, however long that takes, and report how it ended as
 * `{ ok: true, value }` or `{ ok: false, error }`. There is no timeout: a startup wait ends when its
 * work ends (the owner promise settles) or the load stall watch fails the launch.
 */
async function waitUntilSettled(promise) {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, error };
  }
}

/** A launch snapshots entity references, never reusable ids or the world's growing work queue. */
export function createOpeningLoadingAdmission({ entities = [], isRequired = () => false, isActive = () => true } = {}) {
  const required = new Set([...entities].filter(isRequired));
  // The structural roster stays immutable. Exact first-flight representatives
  // can be minted later, and even a pooled object can change occupants.
  let actors = null;
  let currentActor = null;
  const ownsFirstFlightActor = (entity) => !!(actors && entity && entity.alive !== false
    && isActive() && actors.has(entity) && actors.get(entity) === entity.occupantGeneration
    && currentActor(entity.id) === entity);
  const work = new Map();
  // A resident hull remains on its normal upgrade queue. Once this opening has
  // spent its wait, neither the publication drain nor the next census should
  // join that same job again. Never carry the decision to another launch.
  let residentShips;
  let failure = null;
  const assertActive = () => {
    if (isActive()) return;
    const error = new Error('opening loading admission was superseded');
    error.name = 'AbortError';
    throw error;
  };
  return {
    bindFirstFlightActors(roster, resolve) {
      assertActive();
      actors = new Map(roster.map(entity => [entity, entity.occupantGeneration]));
      currentActor = resolve;
    },
    ownsFirstFlightActor,
    // Adventure can publish an exact presentation actor absent from the
    // structural snapshot. Resolve the accepted life before falling back
    // to ordinary mounted places and entities that entered the camera.
    *attachments(meshes, entities) {
      const seen = new Set();
      for (const entity of actors?.keys() || []) {
        if (!ownsFirstFlightActor(entity)) continue;
        seen.add(entity.id);
        yield [entity.id, meshes.get(entity.id), entity];
      }
      for (const entity of required) {
        if (seen.has(entity.id) || entities?.get(entity.id) !== entity) continue;
        seen.add(entity.id);
        yield [entity.id, meshes.get(entity.id), entity];
      }
      for (const [id, root] of meshes) {
        if (!seen.has(id)) yield [id, root, entities?.get(id)];
      }
    },
    get hasResidentShips() { return !!residentShips; },
    retainResidentShip(root) {
      residentShips ??= new WeakSet();
      residentShips.add(root);
      for (const [promise, subject] of work) if (subject === root) work.delete(promise);
    },
    usesResidentShip(root) { return residentShips?.has(root) === true; },
    owns(entity) { return (isActive() && required.has(entity)) || ownsFirstFlightActor(entity); },
    entities() { return [...required]; },
    track(promise, owner = null) {
      assertActive();
      const completion = Promise.resolve(promise);
      if (residentShips?.has(owner?.root)) return completion;
      const tracked = completion.then((value) => value, (error) => {
        if (!isActive() || failure) throw error;
        if (residentShips?.has(owner?.root) && !openingGpuAbortReason(error)) return;
        // A typed cancellation only stops blocking this launch when its captured entity no
        // longer owns a required opening slot. A live required subject, and every real error,
        // still fail closed. This matters when a queued pool upload retires with its old owner
        // while the current world continues to own the loading cohort.
        if (error?.name === 'AbortError'
            && error?.code === 'GPU_RESIDENCY_OWNER_INACTIVE'
            && typeof owner?.isStillRequired === 'function') {
          let stillRequired = true;
          try { stillRequired = owner.isStillRequired() === true; } catch { /* fail closed */ }
          if (!stillRequired) return { skipped: true, reason: 'retired-opening-owner' };
        }
        failure = error;
        throw error;
      });
      work.set(tracked, owner?.root);
      tracked.then(() => work.delete(tracked), () => work.delete(tracked));
      return completion;
    },
    async drain() {
      assertActive();
      while (work.size > 0) {
        await Promise.all(work.keys());
        assertActive();
      }
      if (failure) throw failure;
      return { requiredCount: required.size };
    },
  };
}

// A ship publishes its hull on root readiness and moves each pooled part onto its instanced
// chunk as that chunk's own preparation lands. A move inside the capture changes the drawn leaves
// between the plan's walk and its producer census, and the census refuses the plan, so every
// capture starts only once the promotions in flight have landed. With none in flight it returns
// null, so the capture keeps its place in the opening's turn order.
function settleOpeningPoolPromotions(render, assertActive) {
  const pending = typeof render.pendingPoolPromotions === 'function' ? render.pendingPoolPromotions() : null;
  if (!pending || pending.length === 0) return null;
  return Promise.allSettled(pending).then(() => {
    assertActive();
    return settleOpeningPoolPromotions(render, assertActive);
  });
}

const LIVE_SECTOR_CONTEXT_LOST = 'webgl-context-lost-during-live-sector-cook';

// These are the only terminal graphics verdicts for a current opening. A
// skipped upload, incomplete census or unlinked variant says nothing about
// whether the device can still draw the resident picture.
export const OPENING_GPU_ABORT_REASONS = Object.freeze({
  device: 'device-lost',
  allocation: 'allocation-failed',
});

export function openingGpuAbortReason(error) {
  if (error?.contextLost === true || error?.geometryResidency?.contextLost === true
      || error?.code === 'GPU_CONTEXT_LOST' || error?.code === 0x9242
      || error?.message === LIVE_SECTOR_CONTEXT_LOST) return OPENING_GPU_ABORT_REASONS.device;
  if (error?.code === 'GPU_ALLOCATION_FAILED' || error?.code === 'GPU_OUT_OF_MEMORY'
      || error?.code === 'OUT_OF_MEMORY' || error?.code === 0x0505
      || error?.name === 'GPUOutOfMemoryError'
      || error?.allocationFailed === true || error?.geometryResidency?.allocationFailed === true
      || /^(?:WebGL[: ]+|GPU )?(?:out of memory|allocation failed|failed to allocate (?:texture|buffer|render target))\b/i.test(error?.message)) {
    return OPENING_GPU_ABORT_REASONS.allocation;
  }
  return null;
}

export function checkOpeningGpuResult(result) {
  const reason = openingGpuAbortReason(result);
  if (reason) {
    if (result instanceof Error) throw result;
    const lost = reason === OPENING_GPU_ABORT_REASONS.device;
    throw Object.assign(new Error(lost ? 'Opening GPU resources were not admitted: context lost'
      : 'Opening GPU allocation failed'), { code: lost ? 'GPU_CONTEXT_LOST' : 'GPU_ALLOCATION_FAILED' });
  }
  if (openingGpuAbortReason(result?.error)) throw result.error;
}

function noteOpeningFallback(render, stage, reason, startedAt = ledgerNow()) {
  const detail = String(reason?.message || reason || 'unavailable').slice(0, 320);
  recordOpeningCookStep(render, 'opening.resident', startedAt, 'skipped', { stage, reason: detail });
  console.info('[render] using the resident opening picture', stage, detail);
}

const OPENING_HULL_WAIT_MS = 4000;
const authoredHullReady = root => root.userData?.authoredAssetState === 'authored'
  || root.userData?.authoredAssetState === 'authored-with-cleanup-error';

/** Admit the opening roster's actual ship boundaries before the picture is sealed. */
export async function admitRequiredOpeningShipMeshes(cohort, {
  rootFor, isBound, waitForBuilds, admit, renderer, render, showResident, isActive = () => true,
}) {
  const ships = cohort.entities().filter((entity) => entity.type === 'ship' && entity.alive !== false);
  // B2: capture session + originating requirement BEFORE the build wait —
  // a same-owner replacement during mesh staging must never become this
  // producer's completion or evidence target.
  const capturedSession = render ? getLoadSession(render) : null;
  const originatingRequirement = capturedSession ? getLoadRequirement(capturedSession) : null;
  // Evidence from a departed cast (ids no longer in this roster) is pruned
  // at producer start, and any completion it backed is reverted.
  {
    const evidence = capturedSession?.picture?.shipAdmissions;
    if (evidence?.size) {
      const currentIds = new Set(ships.map(entity => `ship:${entity.id}`));
      for (const id of [...evidence.keys()]) {
        if (!currentIds.has(id)) {
          evidence.delete(id);
          try { originatingRequirement?.revertUnit?.(id); } catch (_) { /* metering only */ }
        }
      }
    }
  }
  // The opening drain yields between builds. Join it once for the whole cast
  // before capturing any roots, and never follow a replacement launch's ids.
  if (waitForBuilds && ships.some(ship => !rootFor(ship))) {
    await waitForBuilds(ships);
    if (!isActive()) throw Object.assign(new Error('opening ship builds superseded'), { name: 'AbortError' });
  }
  const progress = renderer && ships.length ? beginBootWork(renderer, 'actors', ships.length) : null;
  // B2: bind completions to THIS attempt's originating requirement — never to
  // whatever requirement is current when an asynchronous admission settles.
  // (Captured above, before the build wait.)
  // LOAD-16/B2: each ship's ACTUAL admission (or its retained, drawable
  // resident hull) feeds exactly one requirement unit AND is recorded as
  // evidence owned by this session's capture (occupant + fitted root).
  // Reconciliation completes only evidence still belonging to the current
  // occupant — a later world reusing the numeric id gets nothing.
  const completeShipUnit = (entity, root) => {
    // B2/R: async completion binds to the CAPTURED session + requirement
    // pair. If the originating requirement was superseded during the build
    // wait, this attempt records neither evidence nor completion — a later
    // attempt re-admits the ship against its own capture.
    if (originatingRequirement && !(originatingRequirement.isCurrent?.() ?? true)) return;
    if (capturedSession && render && getLoadSession(render) !== capturedSession) return;
    recordShipAdmission(capturedSession, entity, root);
    try { originatingRequirement?.completeUnit(`ship:${entity.id}`); } catch (_) { /* metering only */ }
  };
  let completed = 0;
  await Promise.all(ships.map(async (entity) => {
    const root = rootFor(entity);
    const generation = entity.occupantGeneration;
    const owns = () => isActive() && entity.alive !== false && entity.occupantGeneration === generation
      && isBound(entity, root);
    const startedAt = ledgerNow();
    const fallback = reason => {
      if (!isActive()) throw Object.assign(new Error('opening ship builds superseded'), { name: 'AbortError' });
      // R: only a correctly bound, drawable resident hull counts as admitted.
      // A missing root or a stale binding is NOT a successful required
      // admission — the unit stays pending for the stall/Retry path instead
      // of letting flight begin without the required ship's drawable body.
      let admitted = false;
      if (root && owns()) {
        cohort.retainResidentShip(root);
        showResident?.(root);
        root.traverse?.((node) => { if (node.isMesh && node.geometry && node.material) admitted = true; });
      }
      noteOpeningFallback(render, 'required-meshes', `ship ${entity.id} (${entity.data?.defId || 'unknown hull'}): ${reason}`, startedAt);
      if (admitted) completeShipUnit(entity, root);
      progress?.update(++completed);
    };
    if (!root || !owns()) {
      return fallback(root ? 'stale binding' : entity._meshBuildLastError || 'no root');
    }
    if (cohort.usesResidentShip(root) && !authoredHullReady(root)) {
      // R: a resident hull completes the unit only when it is drawable.
      let drawable = false;
      root.traverse?.((node) => { if (node.isMesh && node.geometry && node.material) drawable = true; });
      if (!drawable) return fallback('resident hull not drawable');
      completeShipUnit(entity, root);
      progress?.update(++completed);
      return;
    }
    if (typeof root.userData?.requestAuthoredUpgrade === 'function' && (entity.isPlayer || !authoredHullReady(root))) {
      // A cancelled queue entry re-arms the boundary and resolves its *old*
      // promise. Give the queue a turn, then join the replacement once.
      // One deadline covers both attempts, in parallel across the roster.
      const prepare = async () => {
        checkOpeningGpuResult(await admit(entity, root, owns));
        if (owns() && !cohort.usesResidentShip(root) && root.userData.authoredAssetState === 'awaiting-authored-admission') {
          await yieldToBrowser();
          if (owns() && !cohort.usesResidentShip(root) && !authoredHullReady(root)) {
            checkOpeningGpuResult(await admit(entity, root, owns));
          }
        }
        return true;
      };
      try {
        const settled = await raceDeadline(prepare(), OPENING_HULL_WAIT_MS, false);
        if (!settled && !authoredHullReady(root)) return fallback(`${root.userData.authoredAssetState} (timed out)`);
      } catch (error) {
        if (openingGpuAbortReason(error)) throw error;
        return fallback(error?.message || error);
      }
      if (!authoredHullReady(root)) return fallback(root.userData.authoredAssetState || 'unknown');
    }
    if (['unavailable', 'fallback-after-error', 'cancelled-before-load'].includes(root.userData?.authoredAssetState)) {
      return fallback(root.userData.authoredAssetState);
    }
    let drawable = false;
    root.traverse?.((node) => { if (node.isMesh && node.geometry && node.material) drawable = true; });
    if (!owns() || !drawable) {
      return fallback('no drawable bound body');
    }
    completeShipUnit(entity, root);
    progress?.update(++completed);
  }));
  return true;
}

const openingFirstPictureRuns = new WeakMap();
const exactOpeningReceipts = new WeakMap();
const openingSectorContextLosses = new WeakMap();
const openingPresentationHolds = new WeakMap();
const openingContextWasLost = error => openingGpuAbortReason(error) === OPENING_GPU_ABORT_REASONS.device;

function openingPictureOwner(state, render) {
  const world = state.world;
  return {
    world, generation: render.admissionRunGeneration, serial: world?.enterSerial,
    sector: world?.currentSectorId, renderer: render.renderer, context: state.contextRestoreSeq,
  };
}

// B1/B2: the one ship-cohort filter, shared by declaration and reconciliation
// on every exact path. It is the ship producer's own filter
// (`admitRequiredOpeningShipMeshes`): living ships only. Declaring a dead
// ship's unit strands the requirement; completing one the producer never ran
// fakes it. Both sides read the same roster through this helper.
function requiredShipUnitIds(session) {
  const ids = [];
  try {
    for (const entity of session?.opening?.loadingAdmission?.entities?.() || []) {
      if (entity?.type === 'ship' && entity.alive !== false) ids.push(`ship:${entity.id}`);
    }
  } catch (_) { /* the recipe is re-read at the next declaration point */ }
  return ids;
}

const shipUnitDecl = (id) => ({ id, weight: 1, unstampedOk: true });

function declareRequiredShipUnits(requirement, session) {
  try {
    requirement?.declareUnits(requiredShipUnitIds(session).map(shipUnitDecl));
  } catch (_) { /* metering must not fail a launch */ }
}

// B2: admission evidence is owned by the SESSION's capture — keyed by ship id
// to the occupant generation and fitted root that were actually admitted.
// It dies with the session, so a later world reusing a numeric id can never
// inherit it; an occupant change invalidates the entry on sight.
function shipAdmissionEvidenceFor(session) {
  if (!session) return null;
  if (!session.picture) session.picture = {};
  if (!session.picture.shipAdmissions) session.picture.shipAdmissions = new Map();
  return session.picture.shipAdmissions;
}
function recordShipAdmission(session, entity, root) {
  const evidence = shipAdmissionEvidenceFor(session);
  if (!evidence || !entity) return;
  evidence.set(`ship:${entity.id}`, {
    occupant: entity.occupantGeneration ?? null,
    root: root || null,
  });
}
export function reconcileRecordedShipUnits(requirement, render, context) {
  if (!requirement) return 0;
  const session = render ? getLoadSession(render) : null;
  const evidence = shipAdmissionEvidenceFor(session);
  if (!evidence || !evidence.size) return 0;
  const cohort = session?.opening?.loadingAdmission;
  const roster = new Map();
  try {
    for (const entity of cohort?.entities?.() || []) {
      if (entity?.type === 'ship' && entity.alive !== false) roster.set(`ship:${entity.id}`, entity);
    }
  } catch (_) { /* roster unreadable — no evidence reconciles */ }
  let completed = 0;
  for (const [id, record] of [...evidence.entries()]) {
    const entity = roster.get(id);
    // B2: evidence is valid only while the CURRENT occupant still owns the
    // recorded fitted root. Occupant change, root swap, or departure deletes
    // the evidence AND reverts any completion it backed.
    let valid = !!entity && (entity.occupantGeneration ?? null) === record.occupant;
    if (valid && typeof cohort?.rootFor === 'function') {
      let currentRoot = null;
      try { currentRoot = cohort.rootFor(entity); } catch (_) { currentRoot = null; }
      valid = currentRoot != null && currentRoot === record.root
        && (typeof cohort.isBound !== 'function' || cohort.isBound(entity, record.root) === true);
    } else if (valid && record.root) {
      let drawable = false;
      try { record.root.traverse?.((node) => { if (node.isMesh && node.geometry && node.material) drawable = true; }); } catch (_) { drawable = false; }
      valid = drawable;
    }
    if (!valid) {
      evidence.delete(id);
      try { requirement.revertUnit?.(id); } catch (_) { /* metering only */ }
      continue;
    }
    if (requirement.completeUnit(id, { contextEpoch: context ?? null })) completed += 1;
  }
  return completed;
}

function matchesOpeningPictureOwner(expected, current) {
  return expected.world === current.world && expected.generation === current.generation
    && expected.serial === current.serial && expected.sector === current.sector
    && expected.renderer === current.renderer && expected.context === current.context;
}
const OPENING_INACTIVE_LIFECYCLE_STATES = new Set([
  'hidden-or-minimized',
  'system-suspended',
]);

function openingClockNow(options = {}) {
  if (typeof options.now === 'function') {
    const value = Number(options.now());
    if (Number.isFinite(value)) return value;
  }
  const performanceNow = globalThis.performance?.now;
  if (typeof performanceNow === 'function') return performanceNow.call(globalThis.performance);
  return Date.now();
}

function openingLifecyclePort(options = {}) {
  if (Object.prototype.hasOwnProperty.call(options, 'lifecyclePort')) return options.lifecyclePort;
  return globalThis.window?.spacefaceLifecycle || null;
}

function openingVisibilityTarget(options = {}) {
  if (Object.prototype.hasOwnProperty.call(options, 'visibilityTarget')) return options.visibilityTarget;
  return globalThis.document || null;
}

export function openingFirstPictureIsReady(state) {
  const render = state?.render;
  const owner = getLoadSession(render)?.picture.owner;
  return getLoadSession(render)?.picture.ready === true && !!owner
    && owner.world === state.world && owner.generation === render.admissionRunGeneration
    && owner.serial === state.world?.enterSerial && owner.sector === state.world?.currentSectorId
    && owner.renderer === render.renderer && owner.context === state.contextRestoreSeq
    && !gpuContextIsLost(state);
}

/** Decide how a loading-mode notification affects the currently live opening owner. */
export function openingLoadingModeResetAction(state, admission, player) {
  if (state?.mode !== 'loading') return 'ignore';
  if (admission?.owns(player) === true) {
    if (openingFirstPictureIsReady(state) || getLoadSession(state)?.picture.ready !== true) return 'preserve';
    return 'clear-receipt';
  }
  return 'retire-cohort';
}

/**
 * The main time-effects owner holds the spawn state until an actual world submit has painted.
 * The hold has no clock: it ends when a world frame is submitted (`release`), when the launch is
 * replaced or abandoned (`cancel`), or when the launch fails (the failure path cancels it). A picture
 * that never comes is the load stall watch's business while the veil is up.
 */
export function holdOpeningPresentationUntilPaint(state, timeEffects) {
  const render = state.render;
  openingPresentationHolds.get(state)?.cancel();
  const generation = render.admissionRunGeneration;
  const world = state.world;
  const baseline = Number(render.worldSubmittedFrames) || 0;
  let active = true;
  const current = () => active && openingPresentationHolds.get(state)?.release === release
    && state.render === render && state.world === world
    && render.admissionRunGeneration === generation && render.releaseOpeningPresentationHold === release;
  const cancel = () => {
    active = false;
    if (render.releaseOpeningPresentationHold === release) {
      render.releaseOpeningPresentationHold = null;
      render.cancelOpeningPresentationHold = null;
    }
    // Explicit retirement owns the request by callback identity, even after its world/gen left.
    // A replacement on another render-state object still owns the same public source name.
    if (openingPresentationHolds.get(state)?.release === release) {
      openingPresentationHolds.delete(state);
      timeEffects.clear('runtime:first-picture');
    }
  };
  const release = () => {
    if (!current()) { cancel(); return false; }
    if (state.mode !== 'flight' || !(Number(render.worldSubmittedFrames) > baseline)) return false;
    cancel();
    return true;
  };
  render.releaseOpeningPresentationHold = release;
  render.cancelOpeningPresentationHold = cancel;
  openingPresentationHolds.set(state, { release, cancel });
  timeEffects.set('runtime:first-picture', { scale: 0 });
  return cancel;
}

// ---- LIFE-35B staged candidate session owner -------------------------------
// Readiness preparation is NOT private: finalize's waits run on the live
// session/render (see simLaneMain's finalize-boundary install note), and
// bindRun.ready() checks `world.session.preparedForRun(...)` directly with
// the production key {generation, arrival, contextEpoch}. Staging privacy
// comes from buildLane's shadow state + staged projection, not from a
// readiness contract — earlier key-capture helpers here had zero callers
// and were deleted (35B review IMPORTANT-1). The one surface the publish
// path actually uses is the session-owner stamp below.
/**
 * The session owner a staged candidate lane hands to bindRun's publish:
 * installPrepared() stamps `_loadSession` on it at the frame-boundary
 * commit, alongside the live render owner. It holds no session
 * pre-commit in the production route (finalize prepares the live
 * session); it exists so the publish stamp has a candidate-side owner
 * whose previous value rollback can restore.
 */
export function createPrivateSessionOwner() {
  return { _loadSession: null };
}

export function liveArrivalKey(state) {
  return {
    generation: state.render.admissionRunGeneration ?? null,
    arrival: state.world?.currentSectorId ?? null,
    contextEpoch: state.contextRestoreSeq ?? null,
  };
}

// Loading ends before the first draw. Deferred providers own the captured
// arrival through that submission and any subsequent queue yields.
export function captureDeferredArrival(state, session, requirement) {
  const { render, world } = state;
  const { renderer, contextRecovery } = render;
  const serial = world?.enterSerial;
  const key = liveArrivalKey(state);
  const attempt = requirement.deferredAttempt();
  const current = () => state.mode === 'flight' && state.render === render && state.world === world
    && world?.enterSerial === serial && render.renderer === renderer && !render.contextLost && !render._contextLost
    && render.contextRecovery === contextRecovery && !contextRecovery?.pending
    && getLoadSession(render) === session && getLoadRequirement(session) === requirement
    && requirement.isCurrent() && requirement.deferredAttempt() === attempt
    && requirement.matchesKey(key) && requirement.matchesKey(liveArrivalKey(state));
  return { key, attempt, current };
}

export function armOpeningPublication(state, session, requirement) {
  if (!requirement?.isCurrent()) return false;
  const { key, current } = captureDeferredArrival(state, session, requirement);
  const armed = requirement.armDeferredRelease(session, key, 'publication', () => {
    session.holds.firstFlightDeferred = false;
    const work = state.render.resumeDeferredPipelineAdmissions?.({ force: true });
    work?.catch?.(() => {}); // optional admission does not own the reveal
  }, null, current);
  if (armed && !requirement.submittedKey()) session.holds.firstFlightDeferred = true;
  return armed;
}

/** Both launch routes join one exact-picture preparation owned by this renderer/run/context. */
export function waitForOpeningFirstPicture(state, options = {}) {
  const render = state?.render;
  if (!render) return Promise.reject(new Error('opening renderer is unavailable'));
  const owner = openingPictureOwner(state, render);
  // B3/B4: this wait's originating session, captured before any work —
  // submission ownership and failure verdicts bind to it immutably.
  const waitSession = getLoadSession(render);
  const { world, generation, serial, sector, renderer: nativeRenderer, context } = owner;
  const recovery = render.contextRecovery;
  const recoveryGeneration = recovery?.generation;
  const recoveryLosses = recovery?.losses;
  const prior = openingFirstPictureRuns.get(render);
  // B3/B4: joining is SESSION-specific — a successor session (Retry
  // transfer) never joins the previous session's wait, settled or not;
  // same-session callers keep joining (including cached success).
  if (prior && prior.session === waitSession && prior.requirement === getLoadRequirement(waitSession)
      && prior.requirement?.isCurrent() && prior.attempt === prior.requirement.deferredAttempt()
      && matchesOpeningPictureOwner(prior, owner) && !gpuContextIsLost(state)) return prior.promise;
  let active = true;
  const ownsLoadingWorld = () => state.mode === 'loading' && state.render === render && state.world === world
    && render.admissionRunGeneration === generation && world?.enterSerial === serial && world?.currentSectorId === sector
    && render.renderer === nativeRenderer;
  const isActive = () => active && ownsLoadingWorld() && state.contextRestoreSeq === context
    && getLoadSession(render) === waitSession
    && (typeof options.isActive !== 'function' || options.isActive());
  // If a residency await rejects as superseded while the launch transition token still appears
  // current, preserve the exact owner predicate that changed. This is read only on the rejected
  // path by the renderer's failure receipt; it does not alter cancellation or admission behavior.
  isActive.ownerSnapshot = () => {
    let transitionActive = true;
    if (typeof options.isActive === 'function') {
      try { transitionActive = options.isActive() === true; } catch (_) { transitionActive = false; }
    }
    return {
      localActive: active,
      expectedMode: 'loading',
      currentMode: state.mode,
      renderMatches: state.render === render,
      worldMatches: state.world === world,
      expectedEnterSerial: serial ?? null,
      currentEnterSerial: world?.enterSerial ?? null,
      expectedSector: sector ?? null,
      currentSector: world?.currentSectorId ?? null,
      expectedAdmissionGeneration: generation ?? null,
      currentAdmissionGeneration: render.admissionRunGeneration ?? null,
      rendererMatches: render.renderer === nativeRenderer,
      expectedContextRestoreSeq: context ?? null,
      currentContextRestoreSeq: state.contextRestoreSeq ?? null,
      transitionActive,
    };
  };
  const assertActive = () => {
    if (!isActive()) {
      const error = new Error('opening first-picture admission was superseded');
      error.name = 'AbortError';
      throw error;
    }
    if (gpuContextIsLost(state)) throw Object.assign(new Error('WebGL context was lost while preparing the first picture'),
      { code: 'GPU_CONTEXT_LOST' });
  };
  let phase = null;
  let rejectedSectorCook = null;
  let sectorContextLost = false;
  let residentLedger = null;
  // LOAD-16: this attempt's one arrival requirement, created before any stage enqueues work so
  // completions can be subscribed first and already-finished units reconciled at capture.
  let requirement = null;
  // B1: keys are normalized at capture — an undefined field is the un-named
  // null creation records, never a distinct key that replaces the requirement.
  const requirementKey = {
    generation: generation ?? null, arrival: sector ?? null, contextEpoch: context ?? null,
  };
  const recordPhase = (step, startedAt, outcome, detail) => {
    if (!residentLedger || getLoadSession(render).census.cookLedger === residentLedger) {
      recordOpeningCookStep(render, step, startedAt, outcome, detail);
    }
  };
  const ownsRecoveryFromThisAttempt = () => ownsLoadingWorld() && recovery && render.contextRecovery === recovery
    && Number.isSafeInteger(recoveryLosses) && recovery.losses === recoveryLosses + 1
    && Number.isSafeInteger(recoveryGeneration)
    && (recovery.generation === recoveryGeneration || recovery.generation === recoveryGeneration + 1);
  const finishPhase = (outcome) => {
    if (!phase || phase.outcome !== 'pending' || !isActive() || getLoadSession(render).picture.phase !== phase) return;
    phase.outcome = outcome;
    phase.ms = Math.round(ledgerNow() - phase.startedAt);
    recordPhase(`exact.${phase.stage}`, phase.startedAt, outcome);
  };
  const startPhase = (stage) => {
    assertActive();
    finishPhase('resolved');
    phase = { stage, startedAt: ledgerNow(), outcome: 'pending' };
    getLoadSession(render).picture.phase = phase;
    try { requirement?.setStage(stage); } catch (_) { /* metering only */ }
  };
  const work = (async () => {
    {
      const session = getLoadSession(render);
      requirement = getLoadRequirement(session);
      if (requirement && !requirement.matchesKey(requirementKey)
          && requirement.snapshot?.()?.reopened === true
          && typeof requirement.adoptKey === 'function') {
        // B5: the player-Retry carry is established HERE, once, at the owning
        // wait — the reopened requirement adopts this launch's key instead of
        // being superseded for a key mismatch, and the transfer is consumed.
        requirement.adoptKey(requirementKey);
      } else if (!requirement || !requirement.matchesKey(requirementKey)) {
        const initialUnits = requiredShipUnitIds(session).map(shipUnitDecl);
        initialUnits.push({ id: `sector:${sector}`, weight: 1 });
        requirement = createLoadRequirement(session, {
          ...requirementKey,
          units: initialUnits,
          stage: 'mesh-staging',
        });
      } else {
        requirement.acknowledgeReopen?.();
      }
      armOpeningPublication(state, session, requirement);
    }
    // The direct keep-GPU route never opens the older GPU-resource wait's ledger. Pin this
    // attempt before either mesh staging or the resident sector work can record its phases.
    if (!getLoadSession(render).promises.openingLiveSector && typeof render.prepareLiveSectorBeforeFlight === 'function'
        && sector != null && render.sessionLiveSectorCookedId === sector) {
      assertActive();
      residentLedger = beginOpeningCookLedger(render, 'opening-recook', generation);
    }
    startPhase('mesh-staging');
    await Promise.resolve().then(() => {
      // The launch may be replaced before this queued callback runs. Mesh staging releases the
      // current graph/defer holds, so reject stale work before entering that mutating owner.
      assertActive();
      return render.beginOpeningLoadingAdmission?.();
    });
    assertActive();
    // B2: declare the actual required ship cohort NOW — the admission recipe
    // exists only after mesh staging began, and the ship producer runs next.
    // Its completions can only land on units that already exist.
    declareRequiredShipUnits(requirement, getLoadSession(render));
    // The Swarm Plan owns cast decode for the whole run, before either GPU cook entry.
    const castLoad = state.run?.kind === 'survival' && getLoadSession(render).promises.swarmCastLoad;
    if (castLoad?.handle?.ready) {
      startPhase('cast-decode');
      await Promise.resolve(castLoad.handle.ready).catch(() => null);
      assertActive();
    }
    if (typeof render.prepareRequiredOpeningShipMeshes === 'function') {
      startPhase('required-meshes');
      const requiredMeshes = Promise.resolve().then(() => render.prepareRequiredOpeningShipMeshes({ isActive }));
      getLoadSession(render).promises.requiredShipMeshes = requiredMeshes;
      watchOpeningHandles(getLoadSession(render));
      checkOpeningGpuResult(await requiredMeshes);
      assertActive();
    }
    // Main calls this gate after its library and visual prerequisites. Per-subject work
    // starts earlier, but the broad cook must census/freeze their committed composition.
    let sectorReceipt;
    if (getLoadSession(render).promises.openingLiveSector || typeof render.prepareLiveSectorBeforeFlight === 'function') {
      startPhase('current-sector');
      const sectorCook = getLoadSession(render).promises.openingLiveSector || observePipelineAdmission(Promise.resolve()
        .then(() => render.prepareLiveSectorBeforeFlight({ isActive })));
      getLoadSession(render).promises.openingLiveSector = sectorCook;
      let cooked;
      try {
        cooked = await sectorCook;
      } catch (error) {
        const ownerInactive = error?.code === 'GPU_RESIDENCY_OWNER_INACTIVE';
        sectorContextLost = openingContextWasLost(error) || ((ownerInactive
          || error?.code === 'OPENING_EXACT_OWNER_INACTIVE') && ownsRecoveryFromThisAttempt());
        if (sectorContextLost || ownerInactive || error?.code === OPENING_PLAN_INCOMPLETE
            || openingFailureIsRetryable(error)) {
          // B3: EVERY retryable rejected sector cook is retired, so the
          // wrapper's recapture recooks instead of re-awaiting this rejection.
          rejectedSectorCook = sectorCook;
        }
        throw error;
      }
      if (cooked?.reason === 'sector-superseded' && ownsRecoveryFromThisAttempt()) {
        // The sector wrapper can hide an exact rejection once the native context owner changes.
        rejectedSectorCook = sectorCook;
        sectorContextLost = true;
        throw new Error(LIVE_SECTOR_CONTEXT_LOST);
      }
      assertActive();
      checkOpeningGpuResult(cooked);
      try { requirement?.completeUnit(`sector:${sector}`, { contextEpoch: context }); } catch (_) { /* metering only */ }
      if (cooked === false || cooked?.partial === true || cooked?.superseded === true
          || cooked?.cancelled === true || cooked?.reason === 'sector-superseded'
          || cooked?.cook?.reason === 'sector-superseded'
          || cooked?.opening?.settled === false) {
        const opening = cooked && cooked.opening;
        const diagnostic = {
          reason: cooked?.reason || cooked?.cook?.reason || opening?.reason || null,
          pending: Number.isFinite(opening?.pending) ? opening.pending : null,
          ids: Array.isArray(opening?.ids) ? opening.ids.slice(0, 6).map(String) : [],
          statuses: Array.isArray(opening?.statuses) ? opening.statuses.slice(0, 6).map(String) : [],
        };
        render.openingCurrentSectorFailure = diagnostic;
        const details = [
          diagnostic.reason && `reason=${diagnostic.reason}`,
          diagnostic.pending !== null && `pending=${diagnostic.pending}`,
          diagnostic.ids.length && `ids=${diagnostic.ids.join('/')}`,
          diagnostic.statuses.length && `statuses=${diagnostic.statuses.join('/')}`,
        ].filter(Boolean).join(' ');
        const error = new Error(`opening current-sector preparation did not complete${details ? ` (${details})` : ''}`);
        error.diagnostic = diagnostic;
        throw error;
      }
      sectorReceipt = exactOpeningReceipts.get(cooked?.exactOpeningReceipt);
    } else if (state.run?.kind === 'survival') {
      startPhase('current-sector');
      const cooked = await waitForOpeningGpuResources(state, { settleTail: true, throwOnError: true });
      assertActive();
      if (cooked !== true) throw new Error(getLoadSession(render).census.requiredPackageAdmission?.reason || 'arena GPU admission did not complete');
      try { requirement?.completeUnit(`sector:${sector}`, { contextEpoch: context }); } catch (_) { /* metering only */ }
    }
    const prepareExactPicture = async () => {
      startPhase('seal');
      if (await render.prepareOpeningFirstPicture({ isActive }) === false) {
        throw new Error('opening first-picture preparation failed');
      }
      assertActive();
      startPhase('capture');
      const promotions = settleOpeningPoolPromotions(render, assertActive);
      if (promotions) await promotions;
      render.openingFirstPicturePlanFailure = null;
      let plan;
      bootLedger.begin('root-enumeration');
      try {
      if (typeof render.captureOpeningSubmissionPlanSteps === 'function') {
        const steps = render.captureOpeningSubmissionPlanSteps();
        // The census yields between small legs. Several legs share one presented frame
        // (see OPENING_CENSUS_SLICE_MS); the owner is still checked before every leg.
        const censusYield = createSlicedYield(yieldToBrowser, { sliceMs: OPENING_CENSUS_SLICE_MS });
        try {
          for (;;) {
            assertActive();
            const step = steps.next();
            if (step.done) { plan = step.value; break; }
            await censusYield();
          }
        } finally { steps.return?.(); }
      } else plan = render.captureOpeningSubmissionPlan();
      assertActive();
      } finally {
        bootLedger.end('root-enumeration');
      }
      if (!plan || plan.complete !== true || plan.firstPlayablePipelineSet?.complete !== true) {
        throw openingPlanIncompleteError(render, plan, 'opening');
      }
      // LOAD-16: freeze required membership now, before the submission enqueue below subscribes
      // leaf completions. Ships and the sector already finished feed by reconciliation.
      try {
        if (requirement) {
          const session = getLoadSession(render);
          const expanded = plan.drawLeaves.map(leaf => ({ id: `leaf:${leaf.id}`, weight: 1 }));
          expanded.push({ id: 'shadow', weight: 1 });
          expanded.push({ id: `sector:${sector}`, weight: 1 });
          for (const id of requiredShipUnitIds(session)) expanded.push(shipUnitDecl(id));
          // B2: a recapture REPLACES membership (departed units leave, new
          // units join) instead of freezing attempt one's cohort forever.
          requirement.recaptureMembership(expanded);
          requirement.freeze();
          requirement.completeUnit(`sector:${sector}`, { contextEpoch: context });
          reconcileRecordedShipUnits(requirement, render, context);
        }
      } catch (_) { /* metering must not fail a complete plan */ }
      startPhase('submission');
      const submission = Promise.resolve(render.drainOpeningSubmissionPlan(plan, {
        strict: true, isActive, originatingRequirement: requirement,
        originatingSession: waitSession,
      }));
      getLoadSession(render).promises.openingSubmission = submission;
      getLoadSession(render).promises.exactPipelineWarmup = submission;
      const admitted = await submission;
      assertActive();
      checkOpeningGpuResult(admitted);
      if (admitted === false || admitted?.ok === false) throw new Error('opening submission admission failed');
      await compileOpeningProgramTable(render, plan, { isActive, submission: admitted });
      assertActive();
      startPhase('residency');
      const residency = Promise.resolve(render.prepareOpeningGpuResources({ required: true, isActive }));
      getLoadSession(render).promises.openingGpuResidency = residency;
      const resources = await residency;
      assertActive();
      return resources;
    };
    const exactWork = (async () => {
      const currentReceipt = sectorReceipt?.state === state && sectorReceipt.render === render
        && matchesOpeningPictureOwner(sectorReceipt.owner, owner)
        && sectorReceipt.plan === getLoadSession(render).picture.plan && sectorReceipt.plan.complete === true
        && sectorReceipt.plan.firstPlayablePipelineSet?.complete === true && openingPlanIsCurrent(sectorReceipt.plan);
      if (currentReceipt) startPhase('residency');
      const resources = currentReceipt ? sectorReceipt.resources : await prepareExactPicture();
      checkOpeningGpuResult(resources);
      if (resources?.partial === true || resources?.contextLost === true
          || resources?.geometryResidency?.partial === true || resources?.geometryResidency?.contextLost === true
          || (resources?.geometryResidency?.skipped === true
            && resources.geometryResidency.reason !== 'no drawable geometry')) {
        throw new Error('Required opening GPU residency did not complete');
      }
      const classification = classifyRequiredPackageAdmission({
        capturedGeneration: generation, currentGeneration: render.admissionRunGeneration,
        settled: { ok: true, value: resources },
      });
      if (!classification.ready) throw new Error(classification.reason || 'opening GPU resources are not ready');
      rememberRequiredPackageAdmission(render, generation, classification);
      // The full cook normally admits the late cohort before parking its warm roots.
      // Keep-GPU restores and exact-only paths reach the same gate here.
      const postOpening = getLoadSession(render).promises.postOpeningPipelines
        ?? render.preparePostOpeningPipelines?.();
      if (postOpening) {
        startPhase('post-opening-pipelines');
        await postOpening;
        assertActive();
      }
      // Exact residency and late attachments can enqueue more work after that pass.
      // Drain each captured cohort before handing control to flight.
      if (typeof render.drainPendingPipelineAdmissions === 'function') {
        const warmDrainStarted = ledgerNow();
        for (;;) {
          assertActive();
          const drained = await render.drainPendingPipelineAdmissions({
            ignoreInactive: true,
            stale: () => !isActive(),
          });
          assertActive();
          if (!drained?.remainingCount || drained.skipped === true) break;
        }
        recordPhase('opening.warmPipelineDrain', warmDrainStarted, 'resolved');
      }
      // B4: the ONE publication authority waits for every remaining fatal gate
      // (flight-programs, foundry-hall, any late post-opening registration)
      // before attachment/GPU readiness is published. A fatal rejection throws
      // here and verdicts through the wrapper — never a premature `prepared`.
      await waitForFatalHardAdmissionGates(render, generation);
      assertActive();
      if (currentReceipt && getLoadSession(render).picture.plan !== sectorReceipt.plan) {
        throw new Error('opening submission plan changed after strict sector admission');
      }
      if (!openingPlanIsCurrent(getLoadSession(render).picture.plan)) {
        requirement?.invalidateReceipts();
        throw Object.assign(new Error('Opening attachment changed before publication'),
          { code: OPENING_PLAN_INCOMPLETE });
      }
      getLoadSession(render).picture.owner = owner;
      getLoadSession(render).picture.ready = true;
      // LOAD-16: preparation is complete; reveal still waits for the first submitted frame
      // matching this requirement (noted by the renderer). A carried exact receipt reconciles
      // its leaves and shadow warm instead of re-touching them.
      try {
        if (requirement) {
          if (currentReceipt) {
            // B2: the carried path first aligns membership with the carried
            // plan (declaring any missing leaves), then reconciles RECORDED
            // successful admissions — sector (awaited above) and ships the
            // producer actually recorded. Membership alone never completes.
            const membership = (sectorReceipt.plan.drawLeaves || []).map(leaf => ({ id: `leaf:${leaf.id}`, weight: 1 }));
            membership.push({ id: 'shadow', weight: 1 });
            membership.push({ id: `sector:${sector}`, weight: 1 });
            for (const id of requiredShipUnitIds(getLoadSession(render))) membership.push(shipUnitDecl(id));
            requirement.recaptureMembership(membership);
            requirement.freeze();
            const carried = (sectorReceipt.plan.drawLeaves || []).map(leaf => ({
              id: `leaf:${leaf.id}`,
              receipt: { contextEpoch: context },
            }));
            carried.push({ id: 'shadow', receipt: { contextEpoch: context } });
            carried.push({ id: `sector:${sector}`, receipt: { contextEpoch: context } });
            requirement.reconcileUnits(carried);
            reconcileRecordedShipUnits(requirement, render, context);
          }
          requirement.markAttached({ contextEpoch: context });
          requirement.noteGpuReceipt({ contextEpoch: context });
        }
      } catch (_) { /* metering must not fail a ready picture */ }
      // Publication owes every required unit, exactly like
      // publishRequirementReadiness: an incomplete snapshot here means a
      // producer silently dropped a leaf (its completion returned false or
      // its touch verdict was never accepted). Never publish that as a
      // ready picture — the hand-over would refuse it as unprepared with
      // only uuids named. Fail as a stale plan instead: the single-owner
      // wrapper recaptures once under this same requirement.
      if (requirement) {
        const published = requirement.snapshot?.();
        if (!published || !published.requiredUnits
            || published.completedUnits !== published.requiredUnits) {
          getLoadSession(render).picture.ready = false;
          try { requirement.invalidateReceipts?.(); } catch (_) { /* metering only */ }
          throw Object.assign(new Error(
            `Opening picture still has pending leaves at publication (${(requirement.pendingUnitIds?.() ?? []).join(',')})`),
            { code: OPENING_PLAN_INCOMPLETE });
        }
      }
      finishPhase('resolved');
      return true;
    })();
    return exactWork;
  })();
  // A slow cook can keep making progress. If it stops entirely, retire its
  // submission owner before the presenter's launch-wide stall verdict.
  let watch;
  const idle = new Promise((_, reject) => {
    watch = createLoadStallWatch({
      progress: () => renderWorkProgressMark(render),
      canCount: () => !globalThis.document?.hidden && !gpuContextIsLost(state),
      stallMs: LOAD_STALL_MS / 2,
      onStall: () => {
        // The one record of this wedge. The rejection verdicts the requirement `retry` at the
        // stalled stage; the row names the stage it gave up on and the work still pending.
        // In loud mode the note's throw rejects this wait instead of leaving it hanging.
        try {
          const { picture, opening, veil } = getLoadSession(render);
          const pending = picture.pendingStep?.() ?? opening.currentActor ?? veil.work.pending?.();
          noteLoadTimerExpired('opening-idle', { stage: phase?.stage || null, ...pending }, LOAD_STALL_MS / 2);
        } catch (error) {
          reject(error);
          return;
        }
        reject(Object.assign(new Error(`opening ${phase?.stage} stopped progressing`), { code: 'LOAD_STALLED' }));
      },
    });
    watch.start();
  });
  const promise = Promise.race([work, idle]).finally(() => watch.stop()).catch((error) => {
    // LOAD-16 blocker 2: this attempt does NOT verdict the requirement. The single-owner
    // wrapper above may still recapture once (a drifting census, an inactive residency
    // owner) or rebuild a lost context and attempt again under this same requirement; a
    // failure verdict here would cut that automatic second attempt off. The wrapper fails
    // the requirement only when it gives up. A superseded attempt's requirement is already
    // cancelled and ignores failure in any case.
    finishPhase('error');
    if (openingFirstPictureRuns.get(render)?.promise === promise) {
      if (rejectedSectorCook && getLoadSession(render).promises.openingLiveSector === rejectedSectorCook && ownsLoadingWorld()) {
        // Only the rejected cook is retired here. The renderer's promise has already unwound.
        getLoadSession(render).promises.openingLiveSector = null;
        if (sectorContextLost && ownsRecoveryFromThisAttempt()) {
          const session = getLoadSession(render);
          if (session.veil.hardGateFailure?.name === 'post-opening-pipelines') {
            session.veil.hardGateFailure = null;
          }
          openingSectorContextLosses.set(promise, {
            recovery, recoveryGeneration, recoveryLosses,
            isCurrent: () => ownsLoadingWorld() && render.contextRecovery === recovery
              && !activeOpeningRun(render) && !getLoadSession(render).promises.openingLiveSector,
          });
        }
      }
      openingFirstPictureRuns.delete(render);
    }
    active = false;
    throw error;
  });
  // B3/B4: the run carries its ORIGINATING requirement (created/reused
  // synchronously inside `work` above) so joined callers and the wrapper bind
  // failures to this run's requirement, never to a later current one.
  const run = { ...owner, promise, requirement, session: waitSession,
    attempt: requirement?.deferredAttempt(), settled: false };
  openingFirstPictureRuns.set(render, run);
  // B4: completed runs retire from ACTIVE authority on success too — a
  // fulfilled run stays joinable by exact-owner callers (same promise), but
  // is no longer "nested" for a later standalone helper.
  promise.then(() => { run.settled = true; }, () => { run.settled = true; });
  return promise;
}

/**
 * The still-active outer run for this render, if one owns publication now.
 * With an owner tuple the match is by identity (world/generation/serial/
 * sector/context), never by mere presence or settlement alone.
 */
function activeOpeningRun(render, owner) {
  const run = render ? openingFirstPictureRuns.get(render) : null;
  if (!run || run.settled === true) return null;
  // B3/B4: publication ownership is session-specific — a run from a
  // previous session (even holding the rebound requirement object) is
  // never the current live owner.
  if (run.session && run.session !== getLoadSession(render)) return null;
  if (owner && !matchesOpeningPictureOwner(run, owner)) return null;
  return run;
}

async function waitForOpeningContextRebuild(loss, state, options, isTransitionCurrent) {
  const { recovery, recoveryGeneration, recoveryLosses, isCurrent } = loss;
  if (!Number.isSafeInteger(recoveryGeneration) || !Number.isSafeInteger(recoveryLosses)) return false;
  // Waits for the renderer's own recovery verdict: rebuilt (true), or terminal / superseded (false).
  for (;;) {
    if (!isTransitionCurrent() || !isCurrent() || recovery.terminal === true
        || recovery.losses > recoveryLosses + 1 || recovery.generation > recoveryGeneration + 1) return false;
    if (recovery.losses === recoveryLosses + 1 && recovery.generation === recoveryGeneration + 1
        && recovery.pending === false && state.render.contextLost === false && !gpuContextIsLost(state)) return true;
    await new Promise(resolve => setTimeout(resolve, 16));
  }
}

const OPENING_PLAN_INCOMPLETE = 'OPENING_PLAN_INCOMPLETE';

// Both exact-picture gates refuse an incomplete plan the same way: the capture's own verdict is
// kept on render.openingFirstPicturePlanFailure and named in the thrown message, so a failed
// restart says why instead of a bare "incomplete" whose reason lived on a field nobody saved.
function openingPlanIncompleteError(render, plan, label, owned = true) {
  const failure = render.openingPlanCaptureFailure || {
    reason: plan ? 'incomplete-plan-no-capture-detail' : 'null-plan-no-capture-detail',
  };
  // Only an owned (strict) admission records the verdict as the opening's failure.
  if (owned) render.openingFirstPicturePlanFailure = failure;
  const names = (rows, pick) => {
    const named = (Array.isArray(rows) ? rows : []).slice(0, 4).map(pick).filter(Boolean);
    return named.length ? `[${named.join('/')}]` : '';
  };
  const leaf = failure.uncoveredProgramLeaf;
  const resourceDrift = Object.entries(failure.resourceDifferences || {})
    .filter(([, diff]) => diff && (diff.producerOnlyCount > 0 || diff.capturedOnlyCount > 0))
    .map(([key, diff]) => `${key}:producerOnly=${diff.producerOnlyCount}${names(diff.producerOnly, String)}`
      + `,capturedOnly=${diff.capturedOnlyCount}${names(diff.capturedOnly, String)}`);
  // An empty root names its entity and why each drawable it holds was left out of the picture
  // (a group node is never drawable, so that exclusion says nothing).
  const emptyRoot = (row) => {
    const excluded = new Set();
    for (const leafRow of Array.isArray(row?.descendants) ? row.descendants : []) {
      for (const why of leafRow?.exclusions || []) if (why !== 'not-drawable') excluded.add(why);
    }
    const who = [row?.entityType, row?.defId].filter(Boolean).join('/');
    return `${row?.name || row?.rootId || '?'}${who ? `{${who}}` : ''}${excluded.size ? `:${[...excluded].join('+')}` : ''}`;
  };
  const staleFields = failure.reason === 'stale-capture' && failure.expected && failure.actual
    ? Object.keys(failure.expected).filter(key => failure.expected[key] !== failure.actual[key])
      .concat(['sameWorld', 'sameRender', 'sameState', 'rendererActive'].filter(key => failure.actual[key] === false))
    : [];
  const why = [failure.reason,
    staleFields.length > 0 && `changed=${staleFields.join('/')}`,
    failure.emptyBlockingRootCount > 0
      && `emptyRoots=${failure.emptyBlockingRootCount}${names(failure.emptyBlockingRoots, emptyRoot)}`,
    failure.unverifiedBlockingRootCount > 0
      && `unverifiedRoots=${failure.unverifiedBlockingRootCount}${names(failure.unverifiedBlockingRoots, row => row?.name || row?.rootId)}`,
    leaf?.reason && `uncovered=${leaf.reason}@${leaf.leafName || leaf.leafId || '?'}<${leaf.rootId || '?'}>`
      + (leaf.materialType ? `:${leaf.materialType}` : '') + (leaf.producerSawLeaf === false ? ':producer-missed-leaf' : ''),
    failure.firstPlayableReason && `firstPlayable=${failure.firstPlayableReason}`,
    failure.failureReasonCount > 0 && `failures=${names(failure.failureReasons, row => `${row?.role}:${row?.reason}`)}`,
    ...resourceDrift,
  ].filter(Boolean).join(' ');
  const error = new Error(`${label} submission plan is incomplete${why ? ` (${why})` : ''}`);
  error.code = OPENING_PLAN_INCOMPLETE;
  error.diagnostic = failure;
  return error;
}

// Strict submissions return the driver's table. A standalone plan (before
// a captured picture exists) can use the same non-owning view in one issue.
export async function compileOpeningProgramTable(render, plan, { isActive, submission } = {}) {
  // Strict submission already linked this plan through the real scene
  // target and settled the entire driver cohort. Never census it twice.
  if (submission?.programTable) {
    getLoadSession(render).census.programTable = submission.programTable;
    return submission.programTable;
  }
  const subjects = plan && Array.isArray(plan.compileSubjects) ? plan.compileSubjects : [];
  // LOAD-21: a standalone retry/door-swap against the same session census
  // reuses the verified table receipt instead of reissuing the post-route
  // compile — only for the exact program-key set, device generation and
  // render-graph target that receipt was issued under. A new context
  // (generation bump), a changed key set or an inactive owner always
  // reissues through the real route below.
  const tableKeys = programKeyTable({ subjects });
  const nativeRenderer = render?.renderer;
  const gl = nativeRenderer?.getContext?.();
  const target = render?._renderGraph?.sceneTarget ?? null;
  const reuseKey = JSON.stringify([
    gl ? deviceLifetime(gl, nativeRenderer.domElement).generation : null,
    target?.texture?.uuid ?? target?.uuid ?? null, target?.samples,
    target?.texture?.format, target?.texture?.type, target?.texture?.colorSpace,
    tableKeys,
  ]);
  const reuseInfo = nativeRenderer?.info ?? null;
  try {
    const prior = getLoadSession(render).census.programTable;
    if (prior?._reuseKey === reuseKey && prior._reuseInfo === reuseInfo
        && prior.incomplete === 0 && prior.skipped !== true
        && isActive?.() !== false) {
      return prior;
    }
  } catch (_) { /* receipt only */ }
  const view = flightBindings(subjects, true);
  const receipt = { table: tableKeys.length, issued: 0, incomplete: 0, skipped: false };
  const camera = render && render.camera;
  const scene = render && render.scene;
  if (!view.draws.length || !render || typeof render._compilePostRoute !== 'function' || !camera || !scene) {
    receipt.skipped = true;
  } else {
    const result = await render._compilePostRoute('renderGraph', view, camera, scene, { isActive });
    receipt.issued = 1;
    receipt.incomplete = result?.incomplete ? 1 : 0;
  }
  receipt._reuseKey = reuseKey;
  receipt._reuseInfo = reuseInfo;
  try { getLoadSession(render).census.programTable = receipt; } catch (_) { /* receipt only */ }
  return receipt;
}

/** The launch verdict. A strict pass can refuse a receipt without refusing
 * flight. Only the original loading world may reveal its resident picture. */
export async function waitForOpeningFirstPictureWithSingleOwnerRetry(state, options = {}) {
  const isTransitionCurrent = () => {
    try { return options.isTransitionCurrent?.() !== false && options.isActive?.() !== false; }
    catch { return false; }
  };
  // LOAD-16 blocker 2: the requirement verdicts `retry` only here, when this wrapper gives
  // up. Every automatic second attempt below (recapture, context rebuild) runs under the
  // same requirement without a failure ever being recorded against it.
  // B3: the failure belongs to the EXACT attempt's requirement. It is captured
  // immediately AFTER `waitForOpeningFirstPicture` returns its promise — that
  // call creates/reuses its requirement synchronously, before its first
  // await — and never looked up again in a rejection continuation, where a
  // replacement installed meanwhile could receive (or steal) the verdict.
  const failRequirement = (render, error, originating, attemptSession) => {
    try {
      const requirement = originating;
      // B3/B4: only this attempt's requirement in its ORIGINATING session
      // is failed — a rebound successor (Retry transfer) is untouched.
      if (requirement && attemptSession && requirement.snapshot?.()?.ownerSession === attemptSession
        && getLoadRequirement(attemptSession) === requirement
        && requirement?.isCurrent()) requirement.fail(null, error);
    } catch (_) { /* metering must not mask the real failure */ }
  };
  let attempt = 0;
  for (;;) {
    const render = state.render;
    const owner = render && openingPictureOwner(state, render);
    const firstPicture = waitForOpeningFirstPicture(state, options);
    // B3: joined attempts bind to the RUN's stored requirement, not to
    // whatever the session holds now.
    const attemptRequirement = (render && openingFirstPictureRuns.get(render)?.requirement)
      || (render ? getLoadRequirement(getLoadSession(render)) : null);
    // B3/B4: this attempt's originating session, captured synchronously
    // with its requirement — verdicts bind to the pair, never to a
    // requirement that has since been rebound elsewhere.
    const attemptSession = render ? (openingFirstPictureRuns.get(render)?.session || getLoadSession(render)) : null;
    try {
      return await firstPicture;
    } catch (error) {
      if (!render || state.render !== render || state.mode !== 'loading' || !isTransitionCurrent()) {
        failRequirement(render, error, attemptRequirement, attemptSession);
        throw error;
      }
      const loss = openingSectorContextLosses.get(firstPicture);
      if (loss) {
        if (attempt || !await waitForOpeningContextRebuild(loss, state, options, isTransitionCurrent)) {
          failRequirement(render, error, attemptRequirement, attemptSession);
          throw error;
        }
      } else {
        if (!matchesOpeningPictureOwner(owner, openingPictureOwner(state, render))
            || gpuContextIsLost(state) || openingGpuAbortReason(error)) {
          failRequirement(render, error, attemptRequirement, attemptSession);
          throw error;
        }
        // A stepped census can straddle an attachment or a pooled owner's
        // retirement. Recapture once. Never loop on a genuinely absent key.
        // LOAD-16: every other failure propagates and verdicts `retry` at its stage;
        // marking a resident picture ready here was synthetic success that hid required
        // failures and stalls from the player.
        if (attempt || (error?.code !== OPENING_PLAN_INCOMPLETE && error?.code !== 'GPU_RESIDENCY_OWNER_INACTIVE'
            && error?.code !== 'OPENING_EXACT_OWNER_INACTIVE')) {
          failRequirement(render, error, attemptRequirement, attemptSession);
          throw error;
        }
      }
      attempt++;
    }
  }
}

/**
 * Phone launch admits the exact playable picture once. Offscreen streaming and dormant effects
 * keep their ordinary admission owners instead of becoming a second, whole-sector startup gate.
 */
export async function prepareMobileOpeningFirstPicture(render, options = {}) {
  if (!render) throw new Error('mobile opening renderer is unavailable');
  const strict = options.strict === true;
  const state = options.state;
  if (strict && state?.render !== render) throw new Error('strict opening renderer is not owned by this state');
  const owner = strict ? openingPictureOwner(state, render) : null;
  const yieldToMain = typeof options.yieldToMain === 'function' ? options.yieldToMain : yieldToBrowser;
  let active = true;
  // B3/B4: the ENTRY session identity is immutable for this attempt. A
  // same-object requirement rebound onto a different session (Retry
  // transfer) changes its owner session — object identity alone must
  // never let this stale attempt keep working in its new home.
  const entrySession = strict ? getLoadSession(render) : null;
  const isActive = () => active && (!owner || (state.mode === 'loading' && state.render === render
    && state.world === owner.world && state.world?.enterSerial === owner.serial
    && state.world?.currentSectorId === owner.sector && state.contextRestoreSeq === owner.context
    && render.renderer === owner.renderer && render.admissionRunGeneration === owner.generation
    && getLoadSession(render) === entrySession))
    && (typeof options.isActive !== 'function' || options.isActive());
  const assertActive = () => {
    if (!isActive()) {
      const error = new Error('mobile opening admission superseded');
      if (strict) error.code = 'OPENING_EXACT_OWNER_INACTIVE';
      throw error;
    }
  };
  // B3: this route's originating requirement, captured at ENTRY (before any
  // work) and re-captured only where this route itself creates it at freeze —
  // every failure attribution below uses it, never a late current lookup. A
  // pre-freeze failure with no requirement yet belongs to the outer wrapper.
  let originatingRequirement = strict ? getLoadRequirement(entrySession) : null;
  const work = (async () => {
    assertActive();
    if (await render.prepareOpeningFirstPicture({ isActive }) === false) {
      throw new Error('mobile opening first-picture preparation failed');
    }
    assertActive();
    const promotions = settleOpeningPoolPromotions(render, assertActive);
    if (promotions) await promotions;
    if (strict) render.openingFirstPicturePlanFailure = null;
    let plan;
    if (typeof render.captureOpeningSubmissionPlanSteps === 'function') {
      const steps = render.captureOpeningSubmissionPlanSteps();
      // Same shared-frame census clock as the desktop capture: small legs share a frame.
      const censusYield = createSlicedYield(yieldToMain, { sliceMs: OPENING_CENSUS_SLICE_MS });
      try {
        for (;;) {
          assertActive();
          const step = steps.next();
          if (step.done) { plan = step.value; break; }
          await censusYield();
        }
      } finally {
        if (typeof steps.return === 'function') steps.return();
      }
    } else plan = render.captureOpeningSubmissionPlan();
    assertActive();
    if (!plan || plan.complete !== true || plan.firstPlayablePipelineSet?.complete !== true) {
      throw openingPlanIncompleteError(render, plan, 'mobile opening', strict);
    }
    if (strict) {
      // LOAD-16: the strict route declares its required membership before the drain enqueues
      // leaf work (the sector unit rides the cook feed: completed below once residency lands).
      // Under waitForOpeningFirstPicture the requirement already exists unfrozen and this
      // expansion is the same freeze the wrapper would do at its own capture; standalone, it
      // is the one requirement this launch gets. Non-strict has no live launch caller (every
      // renderer route passes strict:true), so it declares nothing and stays the legacy shape.
      // B3 (mobile chain): a requirement installed by a NEWER attempt during
      // this helper's earlier awaits stops the stale helper BEFORE it can
      // recapture/freeze that requirement's membership or drain into it.
      let freezeStale = false;
      try {
        const session = getLoadSession(render);
        // B1: normalized capture, same as the desktop route.
        const key = {
          generation: owner.generation ?? null, arrival: owner.sector ?? null,
          contextEpoch: owner.context ?? null,
        };
        let requirement = getLoadRequirement(session);
        let createdHere = false;
        // B3: establish same-session + same-requirement ownership BEFORE the
        // creation branch. A requirement installed by a newer attempt during
        // this helper's earlier awaits (matching key or not) is never ours:
        // this stale helper must not create over it (that would silently
        // cancel the newer attempt), recapture it, or drain into it.
        // Creation is legitimate only for this attempt's FIRST requirement:
        // none installed yet, or the one captured at entry is still ours.
        if (session !== entrySession) {
          // B3: the session itself changed under this attempt (same-object
          // rebind included) — this helper is stale regardless of identity.
          freezeStale = true;
        } else if (requirement && requirement !== originatingRequirement) {
          freezeStale = true;
        } else if (!requirement?.matchesKey(key)) {
          requirement = createLoadRequirement(session, {
            ...key, units: [{ id: `sector:${owner.sector}`, weight: 1 }], stage: 'current-sector',
          });
          createdHere = true;
        }
        // B3: only a requirement THIS route created becomes its originating
        // target (and, via the return, the publication owner).
        if (createdHere) {
          originatingRequirement = requirement;
        } else if (requirement !== originatingRequirement) {
          freezeStale = true;
        }
        if (!freezeStale) {
          const expanded = (plan.drawLeaves || []).map(leaf => ({ id: `leaf:${leaf.id}`, weight: 1 }));
          expanded.push({ id: 'shadow', weight: 1 });
          expanded.push({ id: `sector:${owner.sector}`, weight: 1 });
          for (const id of requiredShipUnitIds(session)) expanded.push(shipUnitDecl(id));
          // B2: recapture replaces membership; freeze still seals this attempt.
          requirement.recaptureMembership(expanded);
          requirement.freeze();
        }
      } catch (_) { /* metering must not fail a complete plan */ }
      if (freezeStale) {
        throw Object.assign(new Error('mobile opening admission superseded'),
          { code: 'OPENING_EXACT_OWNER_INACTIVE' });
      }
    }
    if (strict && typeof render.prepareRequiredOpeningShipMeshes === 'function') {
      // B4: standalone strict admission runs the ship producer itself —
      // nested under the outer wait the producer already ran, and a second
      // run is a no-op re-admission against the same evidence. Declared
      // ship units must never reach publication unadmitted.
      const requiredMeshes = Promise.resolve()
        .then(() => render.prepareRequiredOpeningShipMeshes({ isActive }));
      getLoadSession(render).promises.requiredShipMeshes = requiredMeshes;
      checkOpeningGpuResult(await requiredMeshes);
      assertActive();
      // A producer run may have completed ships against a requirement this
      // route did not capture at entry (created at freeze above); keep the
      // captured pair exact for failure attribution.
      if (!originatingRequirement) {
        originatingRequirement = getLoadRequirement(entrySession);
      }
    }
    const submissionWork = strict
      ? Promise.resolve(render.drainOpeningSubmissionPlan(plan, {
        strict: true, isActive, originatingRequirement, originatingSession: entrySession,
      }))
      : render.drainOpeningSubmissionPlan(plan);
    if (strict) {
      getLoadSession(render).promises.openingSubmission = submissionWork;
      getLoadSession(render).promises.exactPipelineWarmup = submissionWork;
    }
    const submission = await submissionWork;
    assertActive();
    checkOpeningGpuResult(submission);
    assertMobileOpeningGraphicsHealthy(render);
    if (submission === false || submission?.ok === false) {
      throw new Error('mobile opening submission admission failed');
    }
    await compileOpeningProgramTable(render, plan, { isActive, submission });
    assertActive();
    const residency = Promise.resolve(render.prepareOpeningGpuResources({ required: true, isActive }));
    if (strict) getLoadSession(render).promises.openingGpuResidency = residency;
    const resources = await residency;
    assertActive();
    checkOpeningGpuResult(resources);
    assertMobileOpeningGraphicsHealthy(render);
    if (!resources || resources.skipped === true || resources.ok === false
        || resources.partial === true || resources.contextLost === true
        || resources.geometryResidency?.partial === true
        || resources.geometryResidency?.contextLost === true
        || (resources.geometryResidency?.skipped === true
          && resources.geometryResidency.reason !== 'no drawable geometry')) {
      throw new Error('mobile opening GPU resources were not admitted');
    }
    if (strict) {
      try {
        originatingRequirement
          ?.completeUnit(`sector:${owner.sector}`, { contextEpoch: owner.context });
      } catch (_) { /* metering must not fail a completed admission */ }
    }
    return { plan, submission, resources };
  })();
  // No wall budget: the admission ends when its work ends; a wedge is the load stall watch's business.
  const settled = await waitUntilSettled(work);
  active = false;
  if (!settled.ok) {
    // Retryable failures (plan incomplete, inactive owner, lost context) defer to the
    // single-owner wrapper's automatic second attempt; only a terminal failure verdicts.
    try {
      const requirement = strict ? originatingRequirement : null;
      // B4: fail only THIS attempt's requirement in THIS session — a
      // rebound successor must never receive the stale attempt's verdict.
      if (requirement && getLoadSession(render) === entrySession
        && getLoadRequirement(entrySession) === requirement
        && requirement.isCurrent() && !openingFailureIsRetryable(settled.error)) {
        requirement.fail('submission', settled.error);
      }
    } catch (_) { /* metering must not mask the real failure */ }
    throw settled.error;
  }
  const admitted = settled.value;
  if (strict && admitted.plan === getLoadSession(render).picture.plan
      && (!admitted.resources.openingSubmissionPlan || admitted.resources.openingSubmissionPlan === admitted.plan)) {
    // B4 (outermost-only): when an outer `waitForOpeningFirstPicture` run owns
    // this launch (this helper is nested inside its sector cook), the OUTER
    // path is the sole publication authority — it publishes attachment/GPU
    // readiness only after its own post-opening/pending-drain/fatal settle.
    // A nested strict helper must never certify `prepared` early. The renderer
    // sector-cook caller also passes `deferPublication` when IT still owes
    // post-opening work after this helper returns; it publishes afterwards
    // via `publishRequirementReadiness`. Standalone otherwise, this route IS
    // the outermost owner and publishes after fatal settle.
    // B4: nested authority requires BOTH tuple match and requirement
    // identity — a tuple-matching run for a different requirement does
    // not suppress this route's publication duty.
    const outerRun = activeOpeningRun(render, owner);
    const nestedUnderOuterWait = options.deferPublication === true
      || (outerRun !== null && (!outerRun.requirement || outerRun.requirement === originatingRequirement));
    if (!nestedUnderOuterWait) {
      try {
        await waitForFatalHardAdmissionGates(render, owner.generation);
      } catch (error) {
        try {
          const requirement = originatingRequirement;
          if (requirement && getLoadSession(render) === entrySession
            && getLoadRequirement(entrySession) === requirement
            && requirement.isCurrent() && !openingFailureIsRetryable(error)) {
            requirement.fail('submission', error);
          }
        } catch (_) { /* metering must not mask the real failure */ }
        throw error;
      }
    }
    // LOAD-16: the strict drain already fed leaf and shadow units through flightCook.
    try {
      const requirement = originatingRequirement;
      if (getLoadSession(render) === entrySession && requirement?.matchesKey({
        generation: owner.generation ?? null, arrival: owner.sector ?? null,
        contextEpoch: owner.context ?? null,
      })) {
        requirement.completeUnit('shadow', { contextEpoch: owner.context });
        // B2: reconcile only RECORDED successful ship admissions.
        reconcileRecordedShipUnits(requirement, render, owner.context);
      }
    } catch (_) { /* metering must not fail a completed admission */ }
    // B4: standalone (non-deferred) publication revalidates the FULL owner
    // identity after the fatal settle — session requirement, key, attempt.
    // `isCurrent()` alone follows a rebindable owner across attempts.
    if (!nestedUnderOuterWait && originatingRequirement) {
      const liveSession = getLoadSession(render);
      const liveRequirement = getLoadRequirement(liveSession);
      const viewNow = typeof originatingRequirement.snapshot === 'function'
        ? originatingRequirement.snapshot() : null;
      const stillOurs = liveSession === entrySession
        && viewNow?.ownerSession === entrySession
        && liveRequirement === originatingRequirement
        && originatingRequirement.matchesKey({
          generation: owner.generation ?? null, arrival: owner.sector ?? null,
          contextEpoch: owner.context ?? null,
        })
        && viewNow && !viewNow.cancelled && !viewNow.failure
        && viewNow.requiredUnits > 0 && viewNow.completedUnits === viewNow.requiredUnits;
      if (!stillOurs) {
        throw Object.assign(new Error('mobile opening admission superseded'), {
          code: 'OPENING_EXACT_OWNER_INACTIVE',
        });
      }
      try {
        originatingRequirement.markAttached({ contextEpoch: owner.context });
        originatingRequirement.noteGpuReceipt({ contextEpoch: owner.context });
      } catch (_) { /* metering must not fail a completed admission */ }
    }
    // This capability can only come from a completed strict drain and required residency.
    const exactOpeningReceipt = Object.freeze({});
    exactOpeningReceipts.set(exactOpeningReceipt, { state, render, owner, plan: admitted.plan, resources: admitted.resources });
    // B4: ONE exact publication owner travels with the result — a
    // requirement this helper created must reach the renderer's exit.
    return { ...admitted, exactOpeningReceipt, publicationRequirement: originatingRequirement };
  }
  return { ...admitted, publicationRequirement: originatingRequirement };
}

// Memory counts also change when resources are evicted. Only the active
// launch's completed work can advance its no-progress timer.
export function renderWorkProgressMark(render) {
  return render ? getLoadSession(render).veil.work.sequence : 0;
}

// LOAD STALL WATCH (R27 / I18). A launch has no wall-clock ceiling: total load time is unbounded
// while work moves. The one exit for a load that can never finish (a wedged promise, a worker that
// never replies, a lost GPU) is this liveness detector: it fires only when NOTHING has moved for
// LOAD_STALL_MS of watched time (foreground, visible, not recovering a lost context, not waiting
// on the player). It never releases anything; its only action is `onStall`, which raises the one
// existing startup-failure screen (Retry / Back to menu).
export const LOAD_STALL_MS = 90000;
const LOAD_STALL_TICK_MS = 1000;

/**
 * Pure no-progress detector. `progress()` returns any value whose change means work moved;
 * `canCount()` says whether this moment is watched time. Injected clock and scheduler make it
 * testable in fake time. Fires `onStall({ idleMs })` once, then stops.
 */
export function createLoadStallWatch({
  now = openingClockNow,
  canCount = () => true,
  progress = () => 0,
  onStall = () => {},
  stallMs = LOAD_STALL_MS,
  tickMs = LOAD_STALL_TICK_MS,
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  let running = false;
  let timer = null;
  let mark;
  let lastAt = null;
  let idleMs = 0;
  const readMark = () => { try { return progress(); } catch { return mark; } };
  const readCan = () => { try { return canCount() !== false; } catch { return false; } };
  function tick() {
    if (!running) return;
    const t = now();
    const counting = readCan();
    const next = readMark();
    if (next !== mark) { mark = next; idleMs = 0; }
    else if (counting && lastAt !== null) idleMs += Math.max(0, t - lastAt);
    lastAt = counting ? t : null;
    if (idleMs >= stallMs) {
      stop();
      try { onStall({ idleMs }); } catch { /* the failure screen must not throw into the timer */ }
      return;
    }
    timer = schedule(tick, tickMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  function stop() {
    running = false;
    if (timer !== null) { cancel(timer); timer = null; }
  }
  function start() {
    if (running) return;
    running = true;
    mark = readMark();
    idleMs = 0;
    lastAt = readCan() ? now() : null;
    timer = schedule(tick, tickMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  return { start, stop, tick, get running() { return running; }, get idleMs() { return idleMs; } };
}

/** Foreground/visible gauge for the stall watch: hidden tab and lifecycle-inactive time do not count. */
export function createLoadForegroundGauge(options = {}) {
  const visibilityTarget = openingVisibilityTarget(options);
  const lifecyclePort = openingLifecyclePort(options);
  let lifecycleForeground = true;
  let unsubscribe = null;
  if (typeof lifecyclePort?.subscribe === 'function') {
    unsubscribe = lifecyclePort.subscribe((command) => {
      const lifecycleState = command?.state;
      if (OPENING_INACTIVE_LIFECYCLE_STATES.has(lifecycleState)) lifecycleForeground = false;
      else if (lifecycleState === 'foreground-visible' || lifecycleState === 'foreground-occluded') lifecycleForeground = true;
    });
  }
  return {
    foreground() {
      if (visibilityTarget?.visibilityState === 'hidden' || visibilityTarget?.hidden === true) return false;
      return lifecycleForeground;
    },
    dispose() { if (typeof unsubscribe === 'function') unsubscribe(); unsubscribe = null; },
  };
}

/** True while the GPU context is lost or recovering (a recovery is not a stall of the load). */
export function loadContextRecovering(state) {
  const render = state?.render;
  return !!render && (render.contextRecovery?.terminal === true || gpuContextIsLost(state));
}

// The link reporter already records driver failures. Read that result rather than issuing
// another synchronous shader query or replacing an incompatible shader with a loading timeout.
export function assertMobileOpeningGraphicsHealthy(render) {
  const renderer = render?.renderer;
  let failure = null;
  if (gpuContextIsLost({ render })) {
    failure = new Error('The WebGL graphics context was lost while preparing the opening scene.');
    failure.code = 'GPU_CONTEXT_LOST';
  } else {
    const program = renderer?.info?.programs?.find((entry) => entry?.diagnostics?.runnable === false);
    if (program) {
      const diagnostic = program.diagnostics;
      const logs = [diagnostic.programLog, diagnostic.vertexShader?.log, diagnostic.fragmentShader?.log]
        .filter(Boolean).join('\n');
      failure = new Error(`Opening shader failed to link (${program.name || program.type || 'unnamed material'}): ${logs || 'driver reported LINK_STATUS=false'}`);
      failure.code = 'GPU_SHADER_LINK_FAILED';
    }
  }
  if (failure) { failure.stage = 'gpu-resources'; throw failure; }
}

function settleOutcome(result) {
  return result && result.ok === true ? 'resolved' : 'error';
}

/**
 * Loading-shell cook ledger (getLoadSession(state).census.cookLedger). Every awaited step of the opening and
 * jump cooks pushes one row: its wall milliseconds and whether it resolved, timed out, or was skipped.
 * The gpu-resources stage is bounded by waits, not work, so the only honest way to shorten it is to
 * know which wait owns the time and why it ended. Diagnostic only; nothing reads the rows back.
 */
export function beginOpeningCookLedger(render, kind, admissionRunGeneration) {
  if (!render || typeof render !== 'object') return null;
  const ledger = [{
    step: 'begin', ms: 0, outcome: 'resolved', t: 0, kind: String(kind || 'cook'),
    wallMs: Date.now(), startedAt: ledgerNow(),
    ...(Number.isSafeInteger(admissionRunGeneration) ? { admissionRunGeneration } : {}),
  }];
  getLoadSession(render).census.cookLedger = ledger;
  return ledger;
}

export function recordOpeningCookStep(render, step, startedMs, outcome, detail = null, finishedMs = ledgerNow()) {
  if (!render || typeof render !== 'object') return null;
  let ledger = getLoadSession(render).census.cookLedger;
  if (!Array.isArray(ledger) || ledger.length === 0) ledger = beginOpeningCookLedger(render, 'implicit');
  const at = finishedMs;
  const origin = Number(ledger[0] && ledger[0].startedAt);
  const row = {
    step: String(step),
    ms: Math.round(at - (Number.isFinite(startedMs) ? startedMs : at)),
    outcome: String(outcome || 'resolved'),
    t: Number.isFinite(origin) ? Math.round(at - origin) : 0,
  };
  if (detail && typeof detail === 'object') {
    for (const [key, value] of Object.entries(detail)) {
      if (value !== undefined && !(key in row)) row[key] = value;
    }
  }
  ledger.push(row);
  reportBootWork(render, { kind: 'cook-step', ...row });
  return row;
}

/** One compact console line for a finished cook ledger. */
export function formatOpeningCookLedger(ledger) {
  const rows = Array.isArray(ledger) ? ledger.filter(Boolean) : [];
  const head = rows[0] && rows[0].step === 'begin' ? rows[0] : null;
  const total = rows.reduce((max, row) => Math.max(max, Number(row.t) || 0), 0);
  // 1 Hz lane samples stay in the ledger array for probes; the console line keeps only their count.
  const samples = rows.filter((row) => row.step === 'lane').length;
  const parts = rows.filter((row) => row !== head && row.step !== 'lane').map((row) => {
    const detail = Object.entries(row)
      .filter(([key]) => key !== 'step' && key !== 'ms' && key !== 'outcome' && key !== 't')
      .map(([key, value]) => `${key}=${value !== null && typeof value === 'object' ? JSON.stringify(value) : value}`)
      .join(',');
    return `${row.step} ${row.ms}ms ${row.outcome}${detail ? ` (${detail})` : ''}`;
  });
  if (samples > 0) parts.push(`lane samples ${samples}`);
  return `[render] ${head ? head.kind : 'cook'} ledger ${total} ms: ${parts.join(' | ')}`;
}

function logOpeningCookLedger(ledger) {
  if (!Array.isArray(ledger)) return;
  try { console.info(formatOpeningCookLedger(ledger)); } catch { /* diagnostics must not throw */ }
}

/**
 * A yield that only yields once `sliceMs` of work has run since the last real yield, so several small
 * loading-shell items (touches, texture uploads, mesh builds) share one frame instead of each paying a
 * whole frame. `await sliced(true)` always yields. `sliced.yields` counts real yields for the ledger.
 */
export function createSlicedYield(yieldFn, options = {}) {
  if (typeof yieldFn !== 'function') throw new TypeError('createSlicedYield requires a yield function');
  const sliceMs = Number.isFinite(Number(options.sliceMs)) ? Math.max(0, Number(options.sliceMs)) : 8;
  const now = typeof options.now === 'function' ? options.now : ledgerNow;
  const shouldYield = typeof options.shouldYield === 'function' ? options.shouldYield : null;
  const debit = typeof options.debit === 'function' ? options.debit : null;
  // `debitGate` is sampled where `sliceStarted` is minted so a gating term that
  // flips mid-slice can't forfeit (or double-count) the slice's posted spend.
  const debitGate = typeof options.debitGate === 'function' ? options.debitGate : null;
  let debitArmed = debitGate ? !!debitGate() : true;
  let sliceStarted = now();
  const due = (tick = now()) => tick - sliceStarted >= sliceMs || !!shouldYield?.(tick - sliceStarted);
  const sliced = async (force = false) => {
    const tick = now();
    if (force !== true && !due(tick)) return false;
    sliced.yields += 1;
    if (debit && debitArmed) debit(tick - sliceStarted);
    await yieldFn();
    sliceStarted = now();
    if (debitGate) debitArmed = !!debitGate();
    return true;
  };
  sliced.due = due;
  sliced.yields = 0;
  // A caller that just yielded through another path (a serial-route queue pace) restarts the
  // slice so the next call does not spend a second frame on a slice that already ended.
  sliced.restart = () => { sliceStarted = now(); };
  return sliced;
}

// The opening censuses (submission-plan capture on both doors, the residency receipt) yield
// between small read-only legs. The frame host starts at most four continuations a frame, so a
// raw yield per leg paid a quarter of a frame for a fraction of a millisecond of reading. The
// legs now share one frame until this much reading has run, the same cadence as the cook's own
// census pace (flightCook.js). Each leg keeps its own owner check.
export const OPENING_CENSUS_SLICE_MS = 6;

/** 1 Hz `lane` rows while a cook runs, from the renderer's sampler when it has one. */
function startOpeningCookLaneSampler(render) {
  const sample = render && typeof render.sampleOpeningCookLane === 'function'
    ? render.sampleOpeningCookLane
    : null;
  if (!sample || typeof setInterval !== 'function') return () => {};
  const timer = setInterval(() => {
    try { recordOpeningCookStep(render, 'lane', NaN, 'sample', sample()); } catch { /* diagnostics only */ }
  }, 1000);
  return () => clearInterval(timer);
}

// Program reflection belongs to prepareFlightPrograms while the load is
// active. The presenter reads this term inside requestAnimationFrame. Keep
// the idle allowance for GC, with a frame bound on busy devices.
export const VEIL_MIN_MS = 1200;
export const VEIL_IDLE_MS = 16;
export const VEIL_IDLE_PERIODS = 3;
export const VEIL_IDLE_FRAMES = 120;

const veilNowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now() : Date.now());

export function createVeilReadiness(render, options = {}) {
  const host = options.host || globalThis;
  const minMs = Number.isFinite(options.minMs) ? options.minMs : VEIL_MIN_MS;
  const idleMs = Number.isFinite(options.idleMs) ? options.idleMs : VEIL_IDLE_MS;
  const periods = Number.isFinite(options.idlePeriods) ? options.idlePeriods : VEIL_IDLE_PERIODS;
  const idleFrames = Number.isFinite(options.idleFrames) ? options.idleFrames : VEIL_IDLE_FRAMES;
  const clock = typeof options.now === 'function' ? options.now : veilNowMs;
  const ric = typeof host.requestIdleCallback === 'function' ? host.requestIdleCallback.bind(host) : null;
  let since = null;
  let streak = 0;
  let frames = 0;
  let settled = false;
  let armed = false;
  let generation = 0;
  const reset = () => {
    generation += 1; since = null; streak = 0; frames = 0; settled = false; armed = false;
  };
  // One forced first use per frame-ish gap; returns 1 while unused programs remain.
  const watchIdle = () => {
    if (!ric || settled || since === null) return;
    const owner = generation;
    armed = true;
    ric((deadline) => {
      // A previous launch's queued idle callback cannot count toward a new veil or
      // disarm its watcher after a retry/Continue replaces the presentation owner.
      if (owner !== generation) return;
      armed = false;
      if (settled || since === null) return;
      let left = 0;
      try { left = deadline && !deadline.didTimeout ? Number(deadline.timeRemaining()) || 0 : 0; } catch (_) { left = 0; }
      streak = left >= idleMs ? streak + 1 : 0;
      watchIdle();
    }, { timeout: 500 });
  };
  const publish = (term) => {
    if (render && typeof render === 'object' && getLoadSession(render).veil.readinessTerm !== term) getLoadSession(render).veil.readinessTerm = term;
    return term;
  };
  return function veilReadinessPending() {
    const held = render && getLoadSession(render).veil.holdsSim === true;
    const drawn = held && Number.isFinite(getLoadSession(render).paint.firstPlayableFrameAt);
    if (!drawn) { if (since !== null || settled) reset(); return publish(0); }
    const t = clock();
    if (since === null) { since = t; streak = 0; frames = 0; }
    frames += 1;
    if (settled) return publish(0);
    if (!armed) watchIdle();
    const elapsed = t - since;
    // Read on every call: the presenter decides residency on the same call that starts `since`.
    const resident = getLoadSession(render).veil.residentLift === true;
    const floorMs = resident ? 0 : minMs;
    const idled = streak >= periods || !ric;
    if (elapsed >= floorMs && (idled || frames >= idleFrames)) {
      settled = true;
      getLoadSession(render).veil.readiness = { ms: Math.round(elapsed), idlePeriods: streak, frames, byFrames: !idled, resident };
      return publish(0);
    }
    return publish(1);
  };
}

// HARD ADMISSION GATES (R27): work a launch must finish before the loading veil lifts, named so the
// reveal can wait for it past the ordinary drain caps (the Swarm 500 ms and general 3000 ms caps
// bound only the soft pending admissions). The Foundry hall's compile against the flight rig, and
// anything the title dwell runner hands over on Play, register here. A gate has NO timer: it opens
// when its promise settles. A fatal gate that rejects fails the launch (the presenter raises
// GATE_FAILED); a best-effort gate (the title's warm work) that rejects releases and is only
// recorded. A gate that never settles is the stall watch's business, never a silent release.
// Gates registered with a run generation only count for that generation, so an abandoned launch's
// leftover gate cannot hold a later one.
const gateCounts = (gate, generation) => generation === undefined || gate.generation === undefined
  || gate.generation === generation;

// The first failure owns its generation. An unnumbered failure has no
// evidence that it supersedes a numbered launch.
function canRecordGateFailure(existing, generation) {
  if (!existing) return true;
  if (typeof existing.generation === 'number') {
    return typeof generation === 'number' && generation > existing.generation;
  }
  return existing.generation !== generation;
}

// The gates live on the render's LoadSession (`veil.hardGates`), so a launch's gates go with it.
// The title's hand-over gates (registered at Play, no generation) are the one thing a loading-mode
// swap carries (see carryVeil in loadSession.js).
export function registerHardAdmissionGate(render, name, promise, options = {}) {
  const gate = {
    name: String(name || 'gate'), at: Date.now(),
    generation: options.generation, fatal: options.fatal === true,
    promise: Promise.resolve(promise),
  };
  const veil = () => getLoadSession(render).veil;
  if (gate.generation !== undefined) {
    // A newer launch supersedes every OLDER generation's gates. Numeric
    // generations compare by age (an older registration never deletes a
    // newer launch's gates); non-numeric differing generations keep the
    // legacy supersede rule.
    for (const [key, other] of veil().hardGates) {
      if (other.generation === undefined || other.generation === gate.generation) continue;
      const bothNumeric = typeof other.generation === 'number' && typeof gate.generation === 'number';
      if (bothNumeric ? other.generation < gate.generation : true) veil().hardGates.delete(key);
    }
  }
  veil().hardGates.set(gate, gate);
  Promise.resolve(promise).then(
    () => {
      const live = veil();
      if (live.hardGates.delete(gate) && gateCounts(gate, render.admissionRunGeneration)) live.work.sequence++;
    },
    (error) => {
      const live = veil();
      // Context recreation takes ownership of this gate. Keep the veil
      // closed until the new cache has issued its replacement table.
      if (options.retryOnRestore && error?.code === 'GPU_CONTEXT_LOST') return;
      if (!live.hardGates.delete(gate)) return;
      const failure = {
        name: gate.name, error, fatal: gate.fatal, generation: gate.generation,
        // B4: the exact promise instance that recorded this failure, so a
        // later table's success can only clear its OWN recorded failure.
        tableRecord: promise?.__flightTableRecord ?? null,
      };
      // B4: fatal means fatal. A fatal gate's rejection is the recorded launch
      // failure whatever the error — it is never downgraded to best-effort
      // because the error was not a GPU abort. The one exception is a gate the
      // producer path itself awaits (`propagated`): its rejection already
      // throws through that awaiter (post-opening pipelines, the flight
      // program table), so recording it here would raise a second failure.
      if (gate.fatal && options.propagated !== true) {
        if (canRecordGateFailure(live.hardGateFailure, gate.generation)) {
          live.hardGateFailure = failure;
        }
      } else {
        if (gate.fatal) noteOpeningFallback(render, gate.name, error);
        failure.fatal = false;
        live.hardGateBestEffortFailures.push(failure);
        if (live.hardGateBestEffortFailures.length > 16) live.hardGateBestEffortFailures.shift();
        if (!gate.fatal) dedupWarn(`hard-gate:${gate.name}`, '[startup] best-effort hand-over item failed', gate.name, error);
      }
    },
  );
  return promise;
}

/** Own the post-opening compile promise and its loading-card stage for this launch. */
export function registerPostOpeningPipelineGate(render, prepare) {
  const session = getLoadSession(render);
  const work = Promise.resolve().then(prepare);
  session.promises.postOpeningPipelines = work;
  // B5: a FAILED post-opening promise is discarded from the cache at once, so
  // player Retry (or the wrapper's second attempt) re-prepares instead of
  // preferentially re-awaiting the same rejected promise forever.
  work.then(undefined, () => {
    if (session.promises.postOpeningPipelines === work) session.promises.postOpeningPipelines = null;
  });
  watchOpeningHandles(session);
  return registerHardAdmissionGate(render, 'post-opening-pipelines', work, {
    generation: render.admissionRunGeneration ?? null,
    fatal: true,
    // The exact-picture path awaits this promise itself (B4): its rejection
    // throws through that await, so the registry must not record it twice.
    propagated: true,
  });
}

/**
 * Settle-or-reject contract (design call 2026-12-06 21:55): no admission gate may wait on a dead
 * thing. When the sim lane fails, every still-pending hard gate on this render's LoadSession
 * settles at once as a fatal rejection, so the veil takes the existing gate-failure path and shows
 * the load-error screen with the reason instead of hanging behind a promise that can never settle.
 * Returns how many gates it failed.
 */
export function failPendingHardAdmissionGates(render, reason) {
  const veil = getLoadSession(render)?.veil;
  if (!veil) return 0;
  const error = reason instanceof Error ? reason : new Error(String(reason || 'the simulation lane died'));
  let failed = 0;
  for (const gate of Array.from(veil.hardGates.values())) {
    veil.hardGates.delete(gate);
    // B4: same generation-aware slot rule as gate rejection recording — a
    // newer generation's failure is never obscured by an older record.
    if (canRecordGateFailure(veil.hardGateFailure, gate.generation)) {
      veil.hardGateFailure = { name: gate.name, error, fatal: true, generation: gate.generation };
    }
    failed += 1;
  }
  return failed;
}

/** How many FATAL hard gates are still open (for one run generation when given). */
export function pendingFatalHardAdmissionGates(render, generation) {
  let count = 0;
  const { veil } = getLoadSession(render);
  for (const gate of veil.hardGates.values()) {
    if (gate.fatal && gateCounts(gate, generation)) count++;
  }
  return count;
}

/**
 * B4: settle every pending fatal gate for this launch, including gates
 * registered while waiting. Resolves when none remain pending; throws the
 * first fatal rejection (its own error, codes preserved). A gate that never
 * settles stays the stall watch's business, exactly like every other gate.
 */
export async function waitForFatalHardAdmissionGates(render, generation) {
  for (;;) {
    // B4: a fatal gate that ALREADY rejected left the pending map and recorded
    // `hardGateFailure` — the waiter must not then succeed. Peek (the
    // presenter's poll still owns consuming it); throw its own error.
    const recorded = getLoadSession(render).veil.hardGateFailure;
    if (recorded && gateCounts(recorded, generation)) throw recorded.error;
    const pending = [];
    for (const gate of getLoadSession(render).veil.hardGates.values()) {
      if (gate.fatal && gateCounts(gate, generation) && gate.promise) pending.push(gate.promise);
    }
    if (!pending.length) return;
    const settled = await Promise.allSettled(pending);
    const rejected = settled.find((row) => row.status === 'rejected');
    if (rejected) throw rejected.reason;
  }
}

/**
 * B4: the deferred-publication authority for callers that owed work after
 * the strict helper returned (renderer sector cook: its post-opening settle
 * is the last required gate). No-ops while an outer wait run is active —
 * that run remains the sole authority — and unless every unit completed.
 */
export async function publishRequirementReadiness(render, contextEpoch, requirement) {
  // B4: bind failure attribution to the session captured AT ENTRY. A
  // requirement rebound to a successor session during the fatal wait must
  // never receive this stale publisher's verdict (`isCurrent()` follows
  // the rebind).
  const sessionAtEntry = render ? getLoadSession(render) : null;
  const failPublication = (error) => {
    try {
      const view = requirement?.snapshot?.();
      if (requirement && !view?.cancelled && !view?.failure
        && view?.ownerSession === sessionAtEntry
        && getLoadRequirement(sessionAtEntry) === requirement) {
        requirement.fail?.('submission', error);
      }
    } catch (_) { /* the throw below carries the verdict */ }
    throw error;
  };
  if (!render || !requirement || typeof requirement.snapshot !== 'function') {
    // B4: a deferred exit with NO publication owner must fail loudly, never
    // report success while the first draw stays covered.
    return failPublication(Object.assign(
      new Error('opening publication has no exact requirement owner'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  // Identity-matched authority: an unsettled outer run owning THIS
  // requirement publishes itself — the ONE legitimate deferral. Authority
  // needs BOTH the requirement identity and a tuple matching its key.
  const activeRun = activeOpeningRun(render);
  if (activeRun && activeRun.requirement === requirement) {
    if (requirement.matchesKey({
      generation: activeRun.generation, arrival: activeRun.sector, contextEpoch: activeRun.context,
    })) return false;
  }
  const session = sessionAtEntry;
  if (getLoadRequirement(session) !== requirement || !requirement.isCurrent?.()) {
    return failPublication(Object.assign(
      new Error('opening publication requirement was replaced'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  const view = requirement.snapshot();
  if (!view || view.cancelled || view.failure) {
    return failPublication(Object.assign(
      new Error('opening publication requirement is not publishable'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  if (!view.requiredUnits || view.completedUnits !== view.requiredUnits) {
    return failPublication(Object.assign(
      new Error('opening publication requirement is incomplete'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  const keyBefore = view.key;
  // Every required gate of THIS publication settles first — including
  // fatal hard gates the deferred path previously skipped. A fatal
  // rejection routes through entry-bound failure attribution (the
  // captured requirement verdicts) and then propagates.
  try {
    await waitForFatalHardAdmissionGates(render, view.key?.generation ?? null);
  } catch (error) {
    return failPublication(error);
  }
  // B4: after the fatal settle, revalidate the FULL attempt identity —
  // session requirement, key, membership/attempt state. `isCurrent()`
  // alone follows a rebindable owner across sessions and would publish
  // readiness under the wrong attempt.
  const after = requirement.snapshot();
  const stillOurs = getLoadRequirement(session) === requirement
    && requirement.isCurrent?.()
    && after && !after.cancelled && !after.failure
    && requirement.matchesKey(keyBefore)
    && after.requiredUnits > 0 && after.completedUnits === after.requiredUnits;
  if (!stillOurs) {
    return failPublication(Object.assign(
      new Error('opening publication requirement changed during fatal settle'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  const epoch = contextEpoch === undefined ? (view.key?.contextEpoch ?? null) : (contextEpoch ?? null);
  const attached = requirement.markAttached?.({ contextEpoch: epoch }) === true;
  const receipted = requirement.noteGpuReceipt?.({ contextEpoch: epoch }) === true;
  if (!(attached && receipted)) {
    return failPublication(Object.assign(
      new Error('opening publication receipts were not recorded'),
      { code: 'OPENING_EXACT_OWNER_INACTIVE' },
    ));
  }
  return true;
}

/**
 * B6: after a context reconstruction actually re-uploads/rebuilds the GPU
 * set, restore the requirement to prepared: RE-COMPLETE exactly the stamped
 * units the loss/replacement invalidation reverted (leaves, shadow, sector)
 * under the LIVE epoch, then republish attachment/GPU readiness. Guards:
 * an invalidation marker must exist, membership must be frozen, the
 * requirement must still be the session's current owner, and the live
 * epoch must equal the requirement's key epoch (restore already advanced
 * both). A merely unprepared requirement never qualifies.
 */
export function republishRequirementAfterContextReconstruction(render, liveEpoch) {
  try {
    const requirement = getLoadRequirement(getLoadSession(render));
    if (!requirement || typeof requirement.snapshot !== 'function') return false;
    if (!requirement.isCurrent?.()) return false;
    const view = requirement.snapshot();
    if (!view || view.cancelled || view.failure || view.prepared) return false;
    if (!view.frozen || view.invalidated !== true) return false;
    const epoch = liveEpoch === undefined ? (view.key?.contextEpoch ?? null) : (liveEpoch ?? null);
    if ((view.key?.contextEpoch ?? null) !== epoch) return false;
    // B6: the invalidation marker must name THIS live epoch — a stale
    // marker from an earlier loss never qualifies a new reconstruction.
    if ((view.invalidatedEpoch ?? null) !== epoch) return false;
    if (typeof requirement.recompleteRevertedUnits !== 'function') return false;
    // The first playable paint retires the opening cohort that ship evidence
    // is checked against (applyFirstPlayablePaintRelease). A restore after
    // that is mid-flight: there is no roster to validate a binding against
    // and no ship producer left to re-earn one, so reconciliation would read
    // every recorded ship as departed and strand the restored picture behind
    // the pre-submit gate. The reconstruction that just re-uploaded and
    // warmed the whole live scene is those ships' admission.
    const openingCohortLive = !!getLoadSession(render)?.opening?.loadingAdmission;
    // B6: during the opening, valid STAMPED ships regain completion through
    // current binding evidence FIRST — reconciliation re-completes ships
    // whose recorded occupant/root still binds (stamped receipt under the
    // live epoch) and revokes credit for those whose binding no longer
    // validates. Only then do epoch-receipt units re-complete; ships never
    // credit by epoch alone, and revoked ships stay pending.
    if (openingCohortLive) {
      try { reconcileRecordedShipUnits(requirement, render, epoch); } catch (_) { /* metering only */ }
    }
    requirement.recompleteRevertedUnits(epoch, { ships: !openingCohortLive });
    const after = requirement.snapshot();
    if (!after.requiredUnits || after.completedUnits !== after.requiredUnits) return false;
    const attached = requirement.markAttached?.({ contextEpoch: epoch }) === true;
    const receipted = requirement.noteGpuReceipt?.({ contextEpoch: epoch }) === true;
    return attached && receipted;
  } catch (_) {
    return false;
  }
}

/** How many named hard gates are still open (for one run generation when given). */
export function pendingHardAdmissionGates(render, generation) {
  let count = 0;
  const { veil } = getLoadSession(render);
  for (const gate of veil.hardGates.values()) {
    if (!gateCounts(gate, generation)) continue;
    // LOAD-16: no elapsed-time promotion. A gate counts until its own work settles; a gate
    // that never settles is the stall watch's business and verdicts `retry`, never a release.
    count++;
  }
  return count;
}
export function hardAdmissionGateNames(render, generation) {
  const names = [];
  for (const gate of getLoadSession(render).veil.hardGates.values()) if (gateCounts(gate, generation)) names.push(gate.name);
  return names;
}
/** The fatal gate failure for this run generation, once, then cleared (null when none). */
export function takeHardAdmissionGateFailure(render, generation) {
  const veil = getLoadSession(render).veil;
  const failure = veil.hardGateFailure;
  if (!failure) return null;
  if (generation !== undefined && failure.generation !== undefined && failure.generation !== generation) {
    veil.hardGateFailure = null; // an abandoned launch's failure is not this launch's
    return null;
  }
  veil.hardGateFailure = null;
  return failure;
}

export function observePipelineAdmission(promise, onRejected = null) {
  Promise.resolve(promise).then(undefined, (error) => {
    if (error && error.name === 'AbortError') return;
    if (typeof onRejected !== 'function') return;
    try {
      onRejected(error);
    } catch { }
  });
  return promise;
}

/** Track authored-root GPU uploads independently from shader compilation. The loading route flushes
 * deferred shader batches before flight; texture uploads begin in the resolved compile continuations
 * and can otherwise outlive that flush. Exposing one aggregate promise lets startup wait for the
 * exact roots to finish residency and publish, without coupling the renderer to boundary internals. */
export function createGpuResidencyAdmissionTracker(prepare) {
  if (typeof prepare !== 'function') throw new TypeError('GPU residency tracker requires prepare()');
  const pending = new Set();
  const pendingBySubject = new Map();
  const capturedPlans = new WeakMap();
  // One completions aggregate per captured plan, bound by its first waiter: duplicate
  // waits on the same target reuse it instead of rescanning/re-aggregating its entries.
  const planCompletions = new WeakMap();
  // Option-less waits in flight on one plan share a single execution/outcome. Waits
  // carrying stale/timeout options keep their own wrapper over the shared aggregate,
  // so a duplicate's deadline or supersede gate is never inherited from another waiter.
  const inflightPlainWaits = new WeakMap();
  let nextAdmissionId = 0;
  // Drop the strong plan reference on mutation, including the last settlement.
  // A waiter retaining an earlier plan still has its own captured entries.
  let currentPendingView = null;

  function captureEntries(entries, pendingCount, extra = {}) {
    const plan = Object.freeze({
      watermark: nextAdmissionId,
      pendingCount,
      ...extra,
    });
    capturedPlans.set(plan, entries);
    return plan;
  }

  function capturePending() {
    return currentPendingView ??= captureEntries([...pending], pending.size);
  }

  function captureSubjects(subjects) {
    const uniqueSubjects = [...new Set(Array.isArray(subjects) ? subjects : [])];
    const entries = uniqueSubjects.flatMap((subject) => [...(pendingBySubject.get(subject) || [])]);
    return captureEntries(entries, entries.length, {
      boundSubjectCount: uniqueSubjects.length,
    });
  }

  async function waitForCaptured(plan, options = {}) {
    const entries = capturedPlans.get(plan);
    if (!entries) throw new TypeError('GPU residency tracker requires a captured admission plan');
    const stale = typeof options.stale === 'function' ? options.stale : null;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(0, options.timeoutMs) : null;
    const result = () => ({
      watermark: plan.watermark,
      capturedCount: entries.length,
      remainingCount: pending.size,
    });
    if (stale && stale()) return { ...result(), superseded: true };
    // First waiter on this plan binds the shared aggregate; duplicates attach to it
    // (first actual target binding retained) instead of rescanning the captured
    // entries. The aggregate settles only when every captured entry completes, so
    // no waiter can reveal early on a later, uncaptured admission.
    let completions = planCompletions.get(plan);
    if (!completions) {
      completions = Promise.all(entries.map((entry) => entry.completion));
      planCompletions.set(plan, completions);
    }
    if (stale || timeoutMs != null) {
      if (timeoutMs == null) {
        await completions;
      } else {
        const outcome = await raceDeadline(
          completions.then(() => 'resolved', () => 'rejected'), timeoutMs, 'timeout',
        );
        if (outcome === 'timeout') return { ...result(), timedOut: true };
        await completions;
      }
      if (stale && stale()) return { ...result(), superseded: true };
      await Promise.resolve();
      await Promise.resolve();
      return result();
    }
    const inflight = inflightPlainWaits.get(plan);
    if (inflight) return inflight;
    const execution = (async () => {
      await completions;
      await Promise.resolve();
      await Promise.resolve();
      return result();
    })();
    inflightPlainWaits.set(plan, execution);
    // Two-arg cleanup: a rejected shared execution is observed here, never leaked
    // as an unhandled rejection, and the slot frees before awaiters resume.
    const releaseInflight = () => {
      if (inflightPlainWaits.get(plan) === execution) inflightPlainWaits.delete(plan);
    };
    execution.then(releaseInflight, releaseInflight);
    return execution;
  }

  // Test-only wait: each iteration pays a whole-queue flushQueued() — production
  // waits go through waitForCaptured (watermark-scoped, batch-capped).
  async function waitForPending(options = {}) {
    const stale = typeof options.stale === 'function' ? options.stale : null;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(0, options.timeoutMs) : null;
    const deadline = timeoutMs == null ? null : Date.now() + timeoutMs;
    while (pending.size > 0) {
      if (stale && stale()) return { skipped: false, pendingCount: pending.size, superseded: true };
      if (deadline != null && Date.now() >= deadline) {
        return { skipped: false, pendingCount: pending.size, timedOut: true };
      }
      const completions = Promise.all([...pending].map((entry) => entry.completion));
      if (deadline == null) {
        await completions;
      } else {
        const outcome = await raceDeadline(
          completions.then(() => 'resolved', () => 'rejected'),
          Math.max(0, deadline - Date.now()), 'timeout',
        );
        if (outcome === 'timeout') return { skipped: false, pendingCount: pending.size, timedOut: true };
        await completions;
      }
    }
    // Boundary admission commits in the await continuation registered before this aggregate wait.
    // Give that continuation a deterministic turn before startup checks committed visual readiness.
    await Promise.resolve();
    await Promise.resolve();
    return { skipped: false, pendingCount: 0 };
  }

  return {
    prepare(subject, options = {}) {
      const preparation = Promise.resolve().then(() => prepare(subject, options));
      const entry = {
        id: ++nextAdmissionId,
        subject,
        ownerKey: options.ownerKey ?? options.isActive?.ownerKey ?? options.isActive ?? null,
        isActive: typeof options.isActive === 'function' ? options.isActive : null,
        passKey: options.gpuPass?.key ?? null,
        completion: null,
      };
      entry.completion = preparation.finally(() => {
        if (pending.delete(entry)) currentPendingView = null;
        const entries = pendingBySubject.get(subject);
        if (entries) {
          entries.delete(entry);
          if (entries.size === 0) pendingBySubject.delete(subject);
        }
      });
      pending.add(entry);
      currentPendingView = null;
      let entries = pendingBySubject.get(subject);
      if (!entries) {
        entries = new Set();
        pendingBySubject.set(subject, entries);
      }
      entries.add(entry);
      return entry.completion;
    },
    capturePending,
    captureSubjects,
    waitForCaptured,
    waitForPending,
    // Outstanding upload for a subject, if one is queued or running. Callers that
    // would queue a second walk for the same root join the existing entry instead.
    pendingFor(subject, ownerKey = undefined, passKey = undefined) {
      const entries = pendingBySubject.get(subject);
      if (!entries || entries.size === 0) return null;
      const compatible = [...entries].filter((entry) => {
        // An exact admission attaches only rows its own GPU pass noted. Work recorded under
        // another pass key (or none) uploads the same buffers but leaves this pass unproved.
        if (passKey !== undefined && entry.passKey !== passKey) return false;
        if (ownerKey === undefined) return true;
        // Ownerless residency is shared resource work. Owner-bound work can be joined only by
        // the same captured owner; a replacement owner must submit its own live admission rather
        // than inherit a queued promise that may be retired before its upload.
        if (entry.ownerKey !== null && entry.ownerKey !== ownerKey) return false;
        if (entry.isActive) {
          try { if (entry.isActive() !== true) return false; } catch { return false; }
        }
        return true;
      });
      return compatible.length > 0
        ? Promise.all(compatible.map((entry) => entry.completion))
        : null;
    },
    get pendingCount() { return pending.size; },
  };
}

const WALL_CLOCK_SKIP_REASONS = new Set([
  'loading-budget',
  'loading-deadline',
  'loading-deadline-partial',
  'timeout',
]);

function admissionErrorText(error) {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error.message === 'string' && error.message) return error.message;
  return String(error);
}

function packageIdFromText(text) {
  const named = String(text || '').match(/\b((?:ship|station|asset|pkg|package)_[A-Za-z0-9_]+)\b/);
  return named ? named[1] : null;
}

function admissionPackageId(value) {
  if (!value || typeof value !== 'object') return null;
  if (typeof value.packageId === 'string' && value.packageId) return value.packageId;
  if (typeof value.assetId === 'string' && value.assetId) return value.assetId;
  const wrapped = value.package;
  if (wrapped && typeof wrapped === 'object') {
    if (typeof wrapped.assetId === 'string' && wrapped.assetId) return wrapped.assetId;
    if (typeof wrapped.id === 'string' && wrapped.id) return wrapped.id;
  }
  return null;
}

function isProceduralStandIn(value) {
  if (!value || typeof value !== 'object') return false;
  return [value.reason, value.status, value.authoredAssetState, value.fallback, value.primitive]
    .some((mark) => mark === 'procedural-settled' || mark === 'cube' || mark === 'empty' || mark === 'empty-success');
}

function isNullPackage(value) {
  if (value == null) return true;
  if (typeof value !== 'object') return true;
  return value.packageId === null || value.package === null;
}

/** Resume an accepted record without inventing a null id, which reads as a missing package. */
function acceptedResumeValue(record) {
  const value = { skipped: false };
  const packageId = admissionPackageId(record);
  if (packageId) value.packageId = packageId;
  return value;
}

function isOpeningPlanIncomplete(value) {
  return !!(value && typeof value === 'object' && value.skipped === true && value.reason === 'opening-plan-incomplete');
}

function isWallClockSkip(value) {
  return !!(value && typeof value === 'object' && value.skipped === true && WALL_CLOCK_SKIP_REASONS.has(value.reason));
}

/**
 * One required opening package is only pending, rejected, superseded, or accepted.
 * `ready` is true solely for accepted. A timeout is pending. A known failure stays
 * rejected for that generation. A mismatched generation publishes nothing.
 */
export function classifyRequiredPackageAdmission(attempt = {}) {
  const capturedGeneration = attempt.capturedGeneration;
  const currentGeneration = attempt.currentGeneration;
  const existing = attempt.existing || null;
  const settled = attempt.settled || null;
  const failedId = settled && settled.ok === false ? packageIdFromText(admissionErrorText(settled.error)) : null;
  const valueId = admissionPackageId(settled && settled.value);

  if (capturedGeneration !== currentGeneration) {
    return {
      status: 'superseded',
      ready: false,
      packageId: failedId || valueId || (existing && existing.packageId) || null,
      reason: 'a newer run replaced this admission',
      publish: false,
      releaseOwn: true,
    };
  }

  if (existing && existing.status === 'rejected' && existing.generation === capturedGeneration) {
    return {
      status: 'rejected',
      ready: false,
      packageId: existing.packageId || null,
      reason: existing.reason || 'required package was rejected',
      publish: false,
      releaseOwn: false,
    };
  }

  if (attempt.canceledStamp === true) {
    return {
      status: 'rejected',
      ready: false,
      packageId: null,
      reason: 'this sector cook belongs to a canceled run',
      publish: true,
      releaseOwn: false,
    };
  }

  if (!settled || settled.timeout === true) {
    return {
      status: 'pending',
      ready: false,
      packageId: (existing && existing.packageId) || null,
      reason: 'opening package has not settled',
      publish: true,
      releaseOwn: false,
      resumeAccepted: attempt.resumeAccepted === true,
    };
  }

  if (settled.ok === false) {
    const reason = admissionErrorText(settled.error) || 'required package failed';
    return {
      status: 'rejected',
      ready: false,
      packageId: packageIdFromText(reason),
      reason,
      publish: true,
      releaseOwn: false,
    };
  }

  const value = settled.value;
  if (isOpeningPlanIncomplete(value) || isWallClockSkip(value)) {
    return {
      status: 'pending',
      ready: false,
      packageId: admissionPackageId(value),
      reason: value && value.reason ? String(value.reason) : 'opening-plan-incomplete',
      publish: true,
      releaseOwn: false,
    };
  }

  if (attempt.resumeAccepted === true && value && typeof value === 'object' && value.skipped !== true
      && !isProceduralStandIn(value) && !isNullPackage(value)) {
    return {
      status: 'accepted',
      ready: true,
      packageId: admissionPackageId(value) || (existing && existing.packageId) || null,
      reason: '',
      publish: true,
      releaseOwn: false,
    };
  }

  if (isNullPackage(value) || isProceduralStandIn(value) || (value && value.ok === false) || (value && value.skipped === true)) {
    const reason = (value && (value.reason || value.status))
      || (value == null ? 'required package is missing' : 'required package was not accepted');
    return {
      status: 'rejected',
      ready: false,
      packageId: admissionPackageId(value) || packageIdFromText(reason),
      reason: String(reason),
      publish: true,
      releaseOwn: false,
    };
  }

  return {
    status: 'accepted',
    ready: true,
    packageId: admissionPackageId(value),
    reason: '',
    publish: true,
    releaseOwn: false,
  };
}

function rememberRequiredPackageAdmission(render, capturedGeneration, classification) {
  if (!render || !classification || classification.publish !== true) return false;
  if (render.admissionRunGeneration !== capturedGeneration) return false;
  const existing = getLoadSession(render).census.requiredPackageAdmission;
  if (existing && existing.status === 'rejected' && existing.generation === capturedGeneration
      && classification.status !== 'rejected') {
    return false;
  }
  const record = {
    status: classification.status,
    ready: classification.status === 'accepted' && classification.ready === true,
    packageId: classification.packageId || (existing && existing.packageId) || null,
    reason: classification.reason || '',
    generation: capturedGeneration,
  };
  if (classification.resumeAccepted === true) record.resumeAccepted = true;
  if (classification.continueOpening === true) record.continueOpening = true;
  getLoadSession(render).census.requiredPackageAdmission = record;
  return true;
}

export function commitRequiredPackageAdmission(render, capturedGeneration, classification) {
  return rememberRequiredPackageAdmission(render, capturedGeneration, classification);
}

/**
 * After a pending opening wait, classify the promises already stored on the render state.
 * No new timer: a cook that has not settled stays pending, and a late result whose
 * generation changed writes nothing.
 */
// The settle waits for the cook's real completion (no timeout): a wedged cook is the load stall
// watch's business, and a rejection classifies through the owner's own error.
export async function settleRequiredPackageAdmission(state) {
  const render = state && state.render;
  if (!render) return null;
  const generation = render.admissionRunGeneration;
  const existing = getLoadSession(render).census.requiredPackageAdmission || null;
  const preparePromise = getLoadSession(render).promises.openingGpuResidency;
  const livePromise = getLoadSession(render).promises.liveScenePresent;
  let prepareSettled = null;
  if (preparePromise && typeof preparePromise.then === 'function') {
    prepareSettled = await waitUntilSettled(preparePromise);
  }
  let liveSettled = null;
  if (livePromise && typeof livePromise.then === 'function') {
    liveSettled = await waitUntilSettled(livePromise);
  }
  if (render.admissionRunGeneration !== generation) {
    return classifyRequiredPackageAdmission({
      capturedGeneration: generation,
      currentGeneration: render.admissionRunGeneration,
      existing: getLoadSession(render).census.requiredPackageAdmission,
      settled: prepareSettled,
    });
  }
  const resumeAccepted = !!(existing && (existing.status === 'accepted' || existing.resumeAccepted === true));
  let classification;
  if (prepareSettled && prepareSettled.ok === false) {
    classification = classifyRequiredPackageAdmission({
      capturedGeneration: generation,
      currentGeneration: render.admissionRunGeneration,
      existing,
      settled: prepareSettled,
    });
  } else if (liveSettled && liveSettled.ok === false) {
    classification = classifyRequiredPackageAdmission({
      capturedGeneration: generation,
      currentGeneration: render.admissionRunGeneration,
      existing,
      settled: liveSettled,
    });
  } else {
    const settled = prepareSettled && prepareSettled.ok === true
      ? prepareSettled
      : (resumeAccepted
        ? { ok: true, value: acceptedResumeValue(existing) }
        : { timeout: true });
    classification = classifyRequiredPackageAdmission({
      capturedGeneration: generation,
      currentGeneration: render.admissionRunGeneration,
      existing,
      settled,
      resumeAccepted,
    });
  }
  if (classification && classification.continueOpening === true && (!liveSettled || liveSettled.ok === true)) {
    if (existing && existing.status === 'pending' && existing.generation === generation) {
      getLoadSession(render).census.requiredPackageAdmission = null;
    }
    return {
      status: 'pending',
      ready: false,
      continueOpening: true,
      packageId: classification.packageId || null,
      reason: classification.reason || 'opening-plan-incomplete',
    };
  }
  rememberRequiredPackageAdmission(render, generation, classification);
  return getLoadSession(render).census.requiredPackageAdmission || classification;
}

export async function waitForOpeningGpuResources(state, options = {}) {
  const render = state && state.render;
  const sectorId = state && state.world && state.world.currentSectorId;
  const capturedGeneration = render ? render.admissionRunGeneration : undefined;
  const generationNow = () => (render ? render.admissionRunGeneration : undefined);
  const sameGeneration = () => generationNow() === capturedGeneration;
  // The present leg belongs to the opening this call was started for. Capture whether the
  // loading shell owned the picture at entry: on software GL the cook is fire-and-forget, so by
  // the time prepare settles (~0.7 s) the mode is already 'flight' and a live read of state.mode
  // skipped the present leg outright — liveScenePresentReady was never assigned.
  const shellOwnedAtEntry = !!(state && state.mode === 'loading');
  const resident = !!(render
    && getLoadSession(render).census.requiredPackageAdmission
    && getLoadSession(render).census.requiredPackageAdmission.status === 'accepted'
    && getLoadSession(render).census.requiredPackageAdmission.ready === true
    && getLoadSession(render).census.requiredPackageAdmission.generation === capturedGeneration
    && render.sessionLiveSectorCookedId
    && render.sessionLiveSectorCookedId === sectorId
    && gpuContextIsLost(state) !== true);
  const bareStamp = !!(render
    && !resident
    && render.sessionLiveSectorCookedId
    && sectorId
    && render.sessionLiveSectorCookedId === sectorId
    && gpuContextIsLost(state) !== true);
  const prepare = render && render.prepareOpeningGpuResources;
  const ledger = beginOpeningCookLedger(render, resident ? 'opening-recook' : 'opening');
  const stopLaneSampler = startOpeningCookLaneSampler(render);
  let ledgerFinished = false;
  const finishLedger = () => {
    if (ledgerFinished) return;
    ledgerFinished = true;
    stopLaneSampler();
    logOpeningCookLedger(ledger);
  };
  const publish = (classification) => rememberRequiredPackageAdmission(render, capturedGeneration, classification);
  // Callers that await this gate opt in to the composition-tail settle so every
  // path that holds the shell (New Game and Continue alike) finishes the serial
  // lane's open composes/compiles/uploads behind it. Fire-and-forget callers omit
  // it — a settle after the shell released would land the same work in flight the
  // settle exists to keep out.
  const settleTail = async () => {
    if (options.settleTail !== true || !(state && state.mode === 'loading')) return;
    const tailStarted = ledgerNow();
    // Only the opening gate drains the scene. A static import here makes every
    // material readiness check load the full ship, sector and VFX builders.
    const { settleOpeningCompositionTail } = await import('./precompile.js');
    if (state.mode !== 'loading') return;
    const tail = await settleOpeningCompositionTail(state);
    if (render) render.openingCompositionTail = tail;
    recordOpeningCookStep(render, 'opening.compositionTail', tailStarted,
      tail && tail.skipped === true ? 'skipped' : 'resolved');
  };
  let prepareClassification = null;
  let prepareValue = null;

  if (bareStamp) {
    const stamped = getLoadSession(render).census.requiredPackageAdmission;
    const ownedHere = !!(stamped && stamped.generation === capturedGeneration);
    // A timeout or rejection already recorded for this run stays that status. A stamp
    // from another run is not acceptance and not a refusal: this run still prepares.
    if (ownedHere && (stamped.status === 'pending' || stamped.status === 'rejected')) {
      recordOpeningCookStep(render, 'wait.prepareOpeningGpuResources', ledgerNow(), 'skipped', {
        reason: stamped.status === 'pending' ? 'pending-run' : 'rejected-run',
      });
      finishLedger();
      return false;
    }
  }

  if (!resident && typeof prepare === 'function') {
    const prepareStarted = ledgerNow();
    // I1: this gate awaits the result as required admission — pooled dressing
    // must not ride the unfiltered (budget-raced) branch into the wait.
    const preparePromise = Promise.resolve().then(() => prepare({ required: true }));
    if (sameGeneration()) getLoadSession(render).promises.openingGpuResidency = preparePromise;
    const result = await waitUntilSettled(preparePromise);
    recordOpeningCookStep(render, 'wait.prepareOpeningGpuResources', prepareStarted, settleOutcome(result));
    if (!sameGeneration()) {
      if (getLoadSession(render).promises.openingGpuResidency === preparePromise) getLoadSession(render).promises.openingGpuResidency = null;
      finishLedger();
      return false;
    }
    if (gpuContextIsLost(state)) {
      finishLedger();
      if (options.throwOnError === true) assertMobileOpeningGraphicsHealthy(render);
      return false;
    }
    if (options.throwOnError === true && result.error) {
      finishLedger();
      throw result.error;
    }
    prepareValue = result && result.ok === true ? result.value : null;
    if (options.throwOnError === true) checkOpeningGpuResult(prepareValue);
    prepareClassification = classifyRequiredPackageAdmission({
      capturedGeneration,
      currentGeneration: generationNow(),
      existing: getLoadSession(render).census.requiredPackageAdmission,
      settled: result,
    });
    if (prepareClassification.releaseOwn && getLoadSession(render).promises.openingGpuResidency === preparePromise) {
      getLoadSession(render).promises.openingGpuResidency = null;
    }
    if (prepareClassification.publish === true && prepareClassification.status === 'rejected') {
      publish(prepareClassification);
    } else if (prepareClassification.publish === true
        && prepareClassification.status === 'pending'
        && prepareClassification.continueOpening !== true) {
      publish(prepareClassification);
    }
    if (prepareClassification.status === 'superseded') {
      finishLedger();
      return false;
    }
  } else {
    recordOpeningCookStep(render, 'wait.prepareOpeningGpuResources', ledgerNow(), 'skipped', {
      reason: resident ? 'session-recook' : 'unavailable',
    });
  }
  // Maps and geometries just landed. Publish the held next-sector upgrades,
  // drain their compiles, and touch the live materials so first flight bloom
  // is not the first ANGLE draw of those keys.
  // Same-sector F9 recook skips the opening 1x1; programs/buffers are resident.
  // That shortcut runs only after this generation already accepted the package.
  // A stamp this generation did not accept is not a shortcut and not a refusal.
  if (!shellOwnedAtEntry) {
    finishLedger();
    if (prepareClassification && prepareClassification.status === 'rejected') return false;
    if (prepareClassification && prepareClassification.status === 'pending'
        && prepareClassification.continueOpening !== true) return false;
    return gpuContextIsLost(state) !== true;
  }
  if (!sameGeneration()) {
    finishLedger();
    return false;
  }
  const presentStarted = ledgerNow();
  // settleTail === false is the software-GL route that does not await this cook (main.js):
  // the shell will not hold for it, so the present leg only parks — it never starts the
  // whole-sector cook that would otherwise race on into presented flight.
  const parkOnly = options.settleTail === false;
  const presentCook = Promise.resolve().then(() => (
    typeof render.prepareLiveSectorBeforeFlight === 'function'
      ? (parkOnly ? render.prepareLiveSectorBeforeFlight({ parkOnly: true }) : render.prepareLiveSectorBeforeFlight())
      : (parkOnly ? { skipped: true, reason: 'park-only' } : cookLiveSceneGpu(state, { present: true, skipBuffers: true }))
  ));
  if (sameGeneration()) getLoadSession(render).promises.liveScenePresent = presentCook;
  // PQ-210.00 — a survival arena cooks its whole bounded field (hulls, promoted rock variants, site
  // props) behind this wait. The wait has no ceiling: the shell is what pays, never the round, so a
  // slow host holds the loading screen until the cook really ends (or the stall watch fails it).
  const presentResult = await waitUntilSettled(presentCook);
  const presentOutcome = settleOutcome(presentResult);
  recordOpeningCookStep(render, 'wait.prepareLiveSectorBeforeFlight', presentStarted, presentOutcome);
  finishLedger();
  if (!sameGeneration()) {
    if (getLoadSession(render).promises.liveScenePresent === presentCook) getLoadSession(render).promises.liveScenePresent = null;
    return false;
  }
  const lost = gpuContextIsLost(state) === true;
  if (options.throwOnError === true && presentResult.error) throw presentResult.error;
  if (options.throwOnError === true) checkOpeningGpuResult(presentResult.value);
  if (options.throwOnError === true && lost) assertMobileOpeningGraphicsHealthy(render);
  if (parkOnly) {
    // The park-only leg cooked nothing, so it must not mint acceptance after flight: keep the
    // pre-fix software-route verdict (refusals still refuse; otherwise only a lost context fails).
    if (prepareClassification && prepareClassification.status === 'rejected') return false;
    if (prepareClassification && prepareClassification.status === 'pending'
        && prepareClassification.continueOpening !== true) return false;
    return !lost;
  }
  if (prepareClassification && prepareClassification.status === 'rejected') return false;
  if (prepareClassification && prepareClassification.status === 'pending'
      && prepareClassification.continueOpening !== true) return false;
  if (prepareClassification && prepareClassification.continueOpening === true) {
    if (!presentResult.ok || lost) return false;
    if (getLoadSession(render).census.requiredPackageAdmission && getLoadSession(render).census.requiredPackageAdmission.generation !== capturedGeneration) {
      getLoadSession(render).census.requiredPackageAdmission = null;
    }
    await settleTail();
    return true;
  }
  if (!resident && !prepareClassification) {
    if (!presentResult.ok || lost) return false;
    await settleTail();
    return true;
  }
  if (!presentResult.ok || lost) {
    return false;
  }
  const accepted = classifyRequiredPackageAdmission({
    capturedGeneration,
    currentGeneration: generationNow(),
    existing: getLoadSession(render).census.requiredPackageAdmission,
    settled: {
      ok: true,
      value: resident ? acceptedResumeValue(getLoadSession(render).census.requiredPackageAdmission) : prepareValue,
    },
    resumeAccepted: resident,
  });
  if (accepted.status !== 'accepted' || !sameGeneration()) return false;
  publish(accepted);
  const record = getLoadSession(render).census.requiredPackageAdmission;
  const ready = !!(record && record.status === 'accepted' && record.ready === true && sameGeneration());
  if (ready) await settleTail();
  return ready;
}

// TEXTURE-LATE-1: how long a presented draw may wait for a map whose pixels never arrive.
// Matches the residency lane's own hold deadline so an object is never invisible longer than
// the rest of the unready class.
const TEXTURE_REFUSAL_DEADLINE_MS = 600;

// Three replaces info and its program cache together on context restoration.
// Keep a single promise for that lifetime, including errors, so concurrent load
// sessions cannot resubmit a partial table or admit an unsuccessful link.
const flightTables = new WeakMap();
let flightTableSeq = 0;
function currentFlightTable(info, gl) {
  const table = flightTables.get(info);
  return table && table.gl === gl && table.generation === contextLossGeneration(gl) ? table : null;
}

// One reservation at a time per producer. Only GL issue runs in the callback.
// Further slices go to the back, where uploads and other compiles get a turn.
// The caller's own pacing (boot film, presented flight frame) still runs
// between its slices; siblings keep using the queue meanwhile.
// Every further slice already waits for its own device turn, which is a real
// task boundary. A slice clock that kept running through that wait billed the
// idle hop as issue work and bought a presented-frame yield on top of the turn:
// two clocks paced one issue (1,212 bindings at eight units a turn is 152
// turns, and a 6 ms clock restarted only by its own yield tripped on roughly
// every second hop). Restart the caller's clock when the turn really resumes,
// so its pacing still fires, but only once `sliceMs` of issue work has run.
// An issue that answers 'wait' has nothing to submit until the driver finishes a link.
function issueProgramSlices(gl, issue, pace) {
  return new Promise((resolve, reject) => {
    const queue = () => { scheduleDeviceCheck(gl, resume, 0); };
    const resume = turn => step(turn, true);
    const step = (turn, resumed = false) => {
      try {
        if (resumed) pace?.restart?.();
        const done = issue(turn);
        if (done === 'wait') scheduleDeviceCheck(gl, resume);
        else if (done) resolve();
        else if (pace) Promise.resolve(pace()).then(queue).catch(reject);
        else queue();
      } catch (error) { reject(error); }
    };
    scheduleDeviceCheck(gl, step, 0, true);
  });
}

function prepareProgramsCooperatively(renderer, programs, options) {
  return Promise.all(programs.map(program => prepareExactShaderProgram(renderer, program, options)
    .then(() => ({ ok: true }), error => ({ ok: false, error }))));
}

function applyPreparedFlightProgram(renderer, program, outcome, options, roots) {
  if (outcome?.ok) return null;
  const error = outcome?.error || new Error('exact shader program is unavailable');
  if (options?.isActive?.() === false || error?.name === 'AbortError') throw error;
  // A link that never finished is a stage timer giving up, not a failed program: report it, then
  // keep the fallback continuation (the draws switch to Three's own program).
  if (error?.code === 'SHADER_LINK_TIMEOUT') {
    noteLoadTimerExpired('shader-link',
      { program: program?.name || program?.cacheKey || null }, options?.timeoutMs ?? 20000);
  }
  return fallBackFromFailedProgram(renderer, program, roots, error);
}

// Every link in flight takes a processor thread and about 75 MB of compiler memory. Eight at once took the
// graphics process from 270 MB to 900 MB in four seconds with every core busy, and on a laptop short of
// memory that ended the process and the picture with it. One count for the whole context: the declared table
// and the scene's own materials share it.
const LINKS_IN_FLIGHT = 3;
const LINK_GIVEN_UP_MS = 20_000;
const linksInFlight = new WeakMap();

/** How many more links this context may start now. A link that never answers stops counting after 20 s. */
function linkRoom(gl, turn) {
  const linking = linksInFlight.get(gl);
  if (!linking) return LINKS_IN_FLIGHT;
  for (const [program, since] of linking) {
    if (deviceBudgetSpent(turn)) break;
    if (shaderPollNow() - since > LINK_GIVEN_UP_MS || programCompletion(gl, program, turn) !== 'pending') linking.delete(program);
  }
  return Math.max(0, LINKS_IN_FLIGHT - linking.size);
}

function noteLinksStarted(gl, programs) {
  let linking = linksInFlight.get(gl);
  if (!linking) linksInFlight.set(gl, linking = new Map());
  for (const program of programs) if (!linking.has(program) && !programCompleted(gl, program)) linking.set(program, shaderPollNow());
}

export function flightTablePending(renderer) {
  return currentFlightTable(renderer.info, renderer.getContext())?.pending === true;
}

export function precompileFlightTable(renderer, render) {
  const { info, properties } = renderer;
  const gl = renderer.getContext();
  const existing = currentFlightTable(info, gl);
  if (existing) {
    // B4: a boot-cached table reused by a NEW launch registers under that
    // launch's generation — registry ownership follows the launch, and a
    // failure of this exact table instance is recorded for it.
    const existingLaunchGeneration = render?.admissionRunGeneration ?? undefined;
    if (render && existing.gateGeneration !== existingLaunchGeneration
        && (typeof existing.gateGeneration !== 'number' || existingLaunchGeneration > existing.gateGeneration)) {
      existing.gateGeneration = existingLaunchGeneration;
      existing.promise.__flightTableRecord = existing;
      // B4: retire THIS promise's previous registration first — one
      // promise, one live gate; the unnumbered boot gate must not
      // survive beside its numbered re-registration.
      const existingGates = getLoadSession(render).veil.hardGates;
      for (const gate of [...existingGates.keys()]) {
        if (gate.name === 'flight-programs' && gate.promise === existing.promise) {
          existingGates.delete(gate);
        }
      }
      registerHardAdmissionGate(render, 'flight-programs', existing.promise, {
        fatal: true, retryOnRestore: true, generation: existingLaunchGeneration,
      });
    }
    return existing.promise;
  }
  const generation = deviceLifetime(gl, renderer.domElement).generation;
  const isActive = () => renderer.info === info && renderer.properties === properties
    && renderer.getContext() === gl && !gl.isContextLost?.() && generation === contextLossGeneration(gl);
  const table = (async () => {
    const recipes = renderer.spacefaceProgramFactory.declaredPrograms();
    const programs = [];
    let first = 0;
    if (recipes.length) await issueProgramSlices(gl, turn => {
      if (!isActive()) throw new Error('flight program context changed');
      const room = linkRoom(gl, turn);
      if (room <= 0) return 'wait';
      const end = Math.min(recipes.length, first + Math.min(room, deviceBudgetRemaining(turn)));
      if (end === first) return false;
      turn.queries += end - first;
      // Absolute indices keep cache keys unique across issue slices.
      const issued = renderer.compileFlightPrograms(recipes.slice(first, end), first);
      programs.push(...issued);
      noteLinksStarted(gl, issued);
      first = end;
      return first === recipes.length;
    }, yieldToBrowser);
    const ready = new Set();
    const options = { isActive, timeoutMs: 60_000 };
    if (programs.length) {
      const outcomes = await prepareProgramsCooperatively(renderer, programs, options);
      if (!isActive()) throw new Error('flight program context changed');
      for (let i = 0; i < programs.length; i++) {
        // A declared program that cannot link leaves the table. Only a lost
        // owner fails the gate; live materials then build their own programs.
        if (!applyPreparedFlightProgram(renderer, programs[i], outcomes[i], options, [])) ready.add(programs[i]);
      }
    }
    return ready;
  })().catch(error => {
    if (isActive()) throw error;
    throw Object.assign(new Error('WebGL context lost during flight precache', { cause: error }),
      { code: 'GPU_CONTEXT_LOST' });
  });
  const record = {
    gl, generation, promise: table, pending: true, gateGeneration: undefined,
    seq: (flightTableSeq += 1),
  };
  table.__flightTableRecord = record;
  flightTables.set(info, record);
  const settled = () => { record.pending = false; };
  table.then(settled, settled);
  // B4: a fresh table that actually succeeds supersedes its own earlier
  // recorded fatal failure — Retry must not stay poisoned by it. Identity:
  // only a failure recorded for THIS generation clears.
  // B4: the hard gate's generation domain is the LAUNCH generation — the
  // WebGL device-lifetime generation above owns only the cache record.
  const launchGeneration = render?.admissionRunGeneration ?? undefined;
  table.then(() => {
    try {
      const veil = getLoadSession(render)?.veil;
      // A cached table may have moved from boot to a numbered launch while
      // pending. Clear only its own or an earlier table's tagged failure there.
      const recorded = veil?.hardGateFailure;
      if (recorded?.name === 'flight-programs' && recorded.generation === record.gateGeneration
        && (recorded.tableRecord === record || recorded.tableRecord?.seq < record.seq)) {
        veil.hardGateFailure = null;
      }
    } catch (_) { /* metering only */ }
  }, () => {});
  // B5: a rejected table leaves the cache at once — every Retry re-prepares
  // instead of re-awaiting the original rejection until the context changes.
  table.then(undefined, () => {
    if (flightTables.get(info) === record) flightTables.delete(info);
  });
  // An unnumbered boot registration cannot supersede a numbered launch.
  const gates = getLoadSession(render).veil.hardGates;
  for (const gate of gates.keys()) {
    if (gate.name !== 'flight-programs') continue;
    if (typeof gate.generation !== 'number'
        || (typeof launchGeneration === 'number' && gate.generation <= launchGeneration)) {
      gates.delete(gate);
    }
  }
  // Fatal-recorded (B4): this table is also started unawaited
  // (`precompileFlightTable` at renderer boot), where no awaiter owns its
  // rejection — the registry must record it so the veil can fail on it.
  // Awaited callers still see the same rejection through the returned table.
  record.gateGeneration = launchGeneration;
  registerHardAdmissionGate(render, 'flight-programs', table, {
    fatal: true, retryOnRestore: true, generation: launchGeneration,
  });
  return table;
}

// WebGLRenderer.compile walks the subject for materials and the scene for
// lights. Split only the former. Each material can issue two face variants.
// A multi-material mesh borrows its real layout without mutating the mesh.
function programDraws(subject) {
  if (subject.draws && !subject.draws.some(draw => Array.isArray(draw.material))) return subject.draws;
  const draws = [];
  subject.traverse(draw => {
    if (!(draw.isMesh || draw.isPoints || draw.isLine || draw.isSprite) || !draw.material) return;
    if (Array.isArray(draw.material)) {
      for (const material of draw.material) {
        if (material) draws.push(Object.assign(Object.create(draw), { material }));
      }
    } else draws.push(draw);
  });
  return draws;
}

function issueTargetPrograms(renderer, gl, target, subject, camera, scene, programs, active, native, pace, stats = null) {
  const draws = native && subject.traverse ? programDraws(subject) : null;
  const feedback = native && renderer.compile.selectsDuringTraversal;
  const known = new Set();
  const started = [];
  let first = 0, linkingNow = true;
  function variants(draw) {
    const m = draw.material;
    return m?.transparent && m.side === THREE.DoubleSide && m.forceSinglePass === false ? 2 : 1;
  }
  function traverseVisible(visit) {
    if (subject !== scene) subject.traverseVisible?.(visit);
  }
  return issueProgramSlices(gl, turn => {
    if (stats) stats.issueTurns++;
    if (!active()) return true;
    let chunk = subject;
    if (draws?.length) {
      let room = linkRoom(gl, turn);
      if (!room) return 'wait';
      if (feedback) {
        // Three selects and records each face synchronously inside visit().
        // Charge a unit per novel program but only one for eight cache hits.
        // Still check elapsed CPU time and reserve BOTH faces before a visit.
        if (variants(draws[first]) > room) return 'wait';
        if (variants(draws[first]) > deviceBudgetRemaining(turn)) return false;
        chunk = { traverseVisible, traverse(visit) {
          let cached = 0;
          while (first < draws.length) {
            const cost = variants(draws[first]);
            if (cost > room || cost > deviceBudgetRemaining(turn)) break;
            const before = programs.size;
            visit(draws[first++]);
            const selected = programs.size - before;
            room -= selected;
            if (selected) turn.queries += selected;
            else if ((cached++ & 7) === 0) turn.queries++;
          }
        } };
      } else {
        // Older compile adapters report only at batch end.
        const limit = Math.min(deviceBudgetRemaining(turn), linkingNow ? Math.max(2, room) : Infinity);
        let end = first, units = 0;
        while (end < draws.length) {
          const cost = variants(draws[end]);
          if (units + cost > limit) break;
          units += cost;
          end++;
        }
        if (first === end) return false;
        turn.queries += units;
        if (first || end < draws.length) {
          const slice = draws.slice(first, end);
          chunk = { draws: slice, materials: subject.materials, traverseVisible,
            traverse(visit) { for (const draw of slice) visit(draw); } };
        }
        first = end;
      }
    } else turn.queries++;

    // Even a retry can run between two presented frames. Borrow the target
    // at issue time and put it back before the queue visits another owner.
    const previous = renderer.getRenderTarget?.() ?? null;
    // Before the reflection map is baked, a program built without one is a program no fight ever
    // draws with: the title linked a dozen of those, and Launch then linked the real ones.
    const pendingReflections = scene?.environment === null ? scene.userData?.sfPendingReflections : null;
    try {
      if (pendingReflections) scene.environment = pendingReflections;
      renderer.setRenderTarget?.(target);
      if (native) {
        renderer.compile(chunk, camera, scene, programs);
        started.length = 0;
        if (known.size !== programs.size) {
          for (const program of programs) {
            if (known.has(program)) continue;
            known.add(program);
            if (typeof program?.isReady === 'function') started.push(program);
          }
        }
        linkingNow = started.length > 0;
        if (linkingNow) noteLinksStarted(gl, started);
      } else {
        const materials = compileWithProgramCapture(renderer, chunk, camera, scene, programs);
        for (const material of materials ?? []) {
          const program = renderer.properties.get(material)?.currentProgram;
          if (typeof program?.isReady === 'function') programs.add(program);
        }
      }
    } finally {
      if (pendingReflections) scene.environment = null;
      renderer.setRenderTarget?.(previous);
    }
    return !draws || first === draws.length;
  }, pace);
}

/** Name a program by what it draws: material type, material name, the thing and how it is drawn. */
export function flightProgramLabel(material, draw) {
  return `${material?.type || 'material'}:${material?.name || '-'}:${draw?.name || draw?.parent?.name || '-'}:${draw?.isBatchedMesh ? 'batched' : draw?.isInstancedMesh ? 'instanced' : 'native'}`;
}

export async function prepareFlightPrograms(renderer, target, camera, scene, roots, {
  isActive, upload, yieldToMain, leavesOnly = false, gpuPass = captureGpuResidencyPass(renderer, target),
} = {}) {
  const { info, properties } = renderer;
  const gl = renderer.getContext();
  const device = deviceLifetime(gl, renderer.domElement);
  const generation = device.generation;
  const declared = currentFlightTable(info, gl)?.promise;
  const selectedPrograms = new Set();
  const before = info.programs?.length || 0;
  const active = () => {
    if (renderer.info !== info || renderer.properties !== properties || renderer.getContext() !== gl
        || device.generation !== generation || gl.isContextLost?.()) {
      throw Object.assign(new Error('WebGL context changed during flight binding'), { code: 'GPU_CONTEXT_LOST' });
    }
    return gpuPass?.current() !== false && isActive?.() !== false;
  };
  const superseded = { skipped: true, reason: 'superseded' };
  // Preserve every geometry in the plan even though Three only needs one
  // representative per material/vertex layout. Never issue a warm binding.
  const missing = new Map();
  if (gpuPass) {
    const stack = [...roots], seen = new Set();
    while (stack.length) {
      const draw = stack.pop();
      if (!draw || seen.has(draw)) continue;
      seen.add(draw);
      if (yieldToMain && !(seen.size % 128)) {
        await yieldToMain();
        if (!active()) return superseded;
      }
      if (!leavesOnly && draw.children) for (const child of draw.children) stack.push(child);
      if (!(draw.isMesh || draw.isLine || draw.isPoints || draw.isSprite)) continue;
      const layout = gpuPass.entry(draw);
      if (layout && !gpuPass.linked(layout)) missing.set(draw, layout);
    }
  }
  if (!active()) return superseded;
  const view = gpuPass ? flightBindings(missing.keys(), true) : flightBindings(roots, leavesOnly);
  const bind = (bindings, selected, counts = null) => bindings.draws.length
    ? issueTargetPrograms(renderer, gl, target ?? null, bindings, camera, scene, selected, active,
      !!declared || renderer.compile.collectsPrograms, yieldToMain, counts)
    : Promise.resolve();
  const fallbacks = new Set();
  const offTable = new Set();
  const stats = { issueTurns: 0, issueMs: 0, linkWaitMs: 0 };
  const prepare = async (programs, recovery = false) => {
    const ready = await declared;
    const pending = [];
    for (const program of programs) {
      if (!ready?.has(program) || programWrapperDead(gl, program)) pending.push(program);
    }
    if (!recovery) for (const program of pending) offTable.add(program);
    if (!pending.length || !active()) return;
    const options = { isActive: active };
    const outcomes = await prepareProgramsCooperatively(renderer, pending, options);
    if (!active()) return;
    for (let i = 0; i < pending.length; i++) {
      const moved = applyPreparedFlightProgram(renderer, pending[i], outcomes[i], options, view.draws);
      if (gpuPass && moved && (recovery || !moved.length)) throw outcomes[i].error;
      if (moved && !recovery) for (const draw of moved) fallbacks.add(draw);
    }
  };
  const link = async () => {
    const t0 = performance.now(); await bind(view, selectedPrograms, stats); stats.issueMs += performance.now() - t0;
    if (!active()) return;
    if (gpuPass && view.draws.length && !selectedPrograms.size) throw new Error('No flight program selected');
    const t1 = performance.now(); await prepare(selectedPrograms); stats.linkWaitMs += performance.now() - t1;
    if (!active()) return;
    // A failed shared link is never reflected. Rebind its draws on the
    // original target and finish the stock programs before releasing the cook.
    if (fallbacks.size) {
      const replacements = new Set();
      await bind(flightBindings(fallbacks, true), replacements);
      if (!active()) return;
      if (!replacements.size) throw new Error('Flight recovery did not bind a replacement program');
      await prepare(replacements, true);
      if (!active()) return;
    }
    // A stock-program fallback changes the shader define on the shared
    // material, including draws deduped out of the representative view.
    for (const [draw, layout] of missing) gpuPass.noteLinked(fallbacks.size ? gpuPass.entry(draw) : layout);
  };
  // Link reflection and upload can finish in either order. Retain both
  // leases until both legs settle, including a cancellation or a failure.
  const [linked, uploaded] = await Promise.allSettled([
    link(), Promise.resolve().then(() => active() && upload?.(gpuPass)),
  ]);
  if (!active()) return superseded;
  if (linked.status === 'rejected') throw linked.reason;
  if (uploaded.status === 'rejected') throw uploaded.reason;
  // The upload may have finished under the former material layout. Reuse
  // the verified buffers and maps through the producer for the new variant.
  const buffers = gpuPass && upload && fallbacks.size ? await upload(gpuPass) : uploaded.value;
  if (!active()) return superseded;
  const fresh = new Set((info.programs || []).slice(before));
  const offTableNew = [...offTable].filter(program => fresh.has(program));
  const unnamed = new Set(offTableNew); const offTableNames = [];
  for (const draw of view.draws) {
    if (!unnamed.size || offTableNames.length === 40) break;
    for (const material of Array.isArray(draw.material) ? draw.material : [draw.material]) {
      const program = material && renderer.properties.get(material)?.currentProgram;
      if (!program || !unnamed.delete(program)) continue;
      offTableNames.push(flightProgramLabel(material, draw));
    }
  }
  for (const program of unnamed) if (offTableNames.length < 40) offTableNames.push(`${program.type || 'program'}:${program.name || '-'}:-:-`);
  return { skipped: false, table: selectedPrograms.size, bindings: view.draws.length,
    materials: view.materials, issued: Math.max(0, (info.programs?.length || 0) - before),
    incomplete: 0, buffers, fallbacks: fallbacks.size,
    offTable: offTable.size, offTableNew: offTableNew.length, offTableNames,
    issueTurns: stats.issueTurns, issueMs: Math.round(stats.issueMs), linkWaitMs: Math.round(stats.linkWaitMs) };
}

const reportedFallbacks = new WeakSet();

export function fallBackFromFailedProgram(renderer, program, roots = [], reason = null) {
  const draws = drawsBoundTo(renderer, program, roots);
  let switched = 0;
  for (const draw of draws) {
    for (const material of Array.isArray(draw.material) ? draw.material : [draw.material]) {
      if (programsOf(renderer, material)?.includes(program) && useStockProgram(material)) switched++;
    }
  }
  // A declared program (no roots yet) or one whose draws just switched leaves
  // Three's caches, so no later material is handed it again. One that failed
  // under draws outside `roots` stays put: dropping it would make those draws
  // rebuild the same failing source every frame.
  if (!roots.length || switched) renderer.sfAbandonDeadProgram?.(program, true);
  if (switched || !reportedFallbacks.has(program)) {
    reportedFallbacks.add(program);
    console.warn('[render] a shared flight program could not link (' + String(reason?.message || 'link failed')
      + '); ' + switched + ' material(s) now use their own program: ' + String(program?.name || '')
      + ' ' + String(program?.cacheKey || '').slice(0, 160));
  }
  return draws;
}

function programsOf(renderer, material) {
  if (!material || !renderer.properties?.has?.(material)) return null;
  const record = renderer.properties.get(material);
  const programs = record.programs ? [...record.programs.values()] : [];
  if (record.currentProgram) programs.push(record.currentProgram);
  return programs;
}

// Objects under `roots` (children included) with a material bound to `program`.
function drawsBoundTo(renderer, program, roots) {
  const found = [];
  const seen = new Set();
  const stack = [...roots];
  while (stack.length) {
    const node = stack.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    if (node.children) for (const child of node.children) stack.push(child);
    if (!node.material) continue;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.some(material => programsOf(renderer, material)?.includes(program))) found.push(node);
  }
  return found;
}
/**
 * Compile one Object3D subtree against the exact output target used by the live renderer.
 *
 * Three.js includes the active render target's output color space in its shader-program key. A
 * screen-target compile therefore does not prepare the linear-HDR variants used by the bloom pass.
 * The queue owns target selection only during issue, including serial drivers and retries.
 */
export async function compileScenePipelinesForRenderTarget(
  renderer, renderTarget, subject, camera, lightingScene = subject, options = {},
) {
  if (!renderer || typeof renderer.compileAsync !== 'function') {
    return { skipped: true, reason: 'compileAsync unavailable' };
  }
  // An owned compile borrows the target only while it issues, so the hall can
  // submit its next pair. An adapter may read it until it settles.
  const owned = ownsPipelineReadiness(renderer);
  const previous = owned ? null : renderer.getRenderTarget?.() ?? null;
  let admission;
  try {
    if (!owned) renderer.setRenderTarget?.(renderTarget ?? null);
    const pending = compilePipelinesContextSafe(
      renderer, subject, camera, lightingScene || subject, options, renderTarget ?? null,
    );
    if (owned) options?.onIssueComplete?.();
    admission = await pending;
  } finally {
    if (!owned) renderer.setRenderTarget?.(previous);
  }
  if (admission?.contextLost || admission?.skipped) {
    return { ...admission, skipped: true };
  }
  if (admission?.readinessTimedOut === true || admission?.incomplete === true) {
    return { skipped: false, incomplete: true, readinessTimedOut: admission.readinessTimedOut === true };
  }
  return {
    skipped: false,
    programCount: Array.isArray(renderer.info?.programs) ? renderer.info.programs.length : null,
  };
}

/**
 * Three's compileAsync() owns an internal readiness timer that cannot be cancelled. If a WebGL
 * context is lost while that timer is alive, it can resume after restoration and call
 * glGetProgramiv() with program handles from the dead context. Use the same compile/isReady contract
 * for real WebGLRenderer instances, but own the timer so context loss can retire it immediately.
 * Lightweight render/test adapters keep using compileAsync() directly.
 */
/**
 * Shared shader-readiness batch.
 *
 * `renderer.compile()` under KHR_parallel_shader_compile only *starts* the driver link; the wait is
 * the poll on `program.isReady()`. Admitting one unit at a time therefore serializes waits that the
 * driver is perfectly willing to overlap. Measured on this project's Intel/ANGLE D3D11 baseline:
 * 238 opening admissions spent 0.12 s inside `renderer.compile()` and 25.8 s waiting, one program
 * at a time, with 31 units carrying 23.9 s of it.
 *
 * While a batch is open, `compilePipelinesContextSafe` hands its programs to the batch and suspends
 * instead of running its own timer. `drain()` polls the whole cohort once and settles every waiter
 * together, so the cohort costs roughly the slowest link rather than the sum of all of them. The
 * programs compiled, their cache keys, and the resulting picture are identical either way — only
 * the waiting is pooled.
 *
 * A caller that joins an open batch is still settled only after ITS programs are linked, because
 * `drain()` waits for every registered program before settling anyone. Early resolution is not
 * possible, so an unrelated compile that lands mid-batch is slowed, never made unsafe.
 */
let pipelineReadinessBatch = null;

// Handle ownership and completion live with the reporter. Never call
// gl.isProgram() here: it can stall behind every queued link.
function contextLossGeneration(gl) {
  return gl ? deviceLifetime(gl).generation : 0;
}

const shaderPollNow = () => globalThis.performance?.now?.() ?? Date.now();

// A loading cohort and an individual compile can own the same native link.
// Poll it once per context turn, and resume at the first unvisited program.
// A stalled link at the head cannot starve a completed or released tail.
function watchShaderLinks(gl, generation, programs, timeoutMs, finish, fail, progress) {
  const deadline = shaderPollNow() + timeoutMs;
  const total = programs.size;
  const context = gl || programs;
  let cursor, stopped = false, cancel;
  const check = poll => {
    if (stopped) return;
    try {
      if (gl?.isContextLost?.() || generation !== contextLossGeneration(gl)) {
        finish({ contextLost: true, reason: 'WebGL context lost during shader compilation' }, 'context-lost');
        return;
      }
      cursor ??= programs.values();
      while (!deviceBudgetSpent(poll)) {
        const next = cursor.next();
        if (next.done) { cursor = null; break; }
        const program = next.value;
        const invalid = programWrapperDead(gl, program);
        const readiness = invalid ? 'invalid' : programCompletion(gl, program, poll);
        if (readiness === 'invalid') {
          const released = invalid ? programReleasedOnly(gl, program, generation)
            : !!gl && !gl.isContextLost?.() && generation === contextLossGeneration(gl);
          finish({ contextLost: true, reason: 'WebGL program invalidated during shader compilation', released },
            invalid ? 'invalid-program-handle' : 'invalid-program-readiness');
          return;
        }
        if (readiness === 'ready') programs.delete(program);
      }
      if (stopped) return;
      progress?.update(total - programs.size);
      if (!programs.size) finish({ contextLost: false });
      else if (shaderPollNow() >= deadline) finish({ contextLost: false, readinessTimedOut: true });
      else cancel = scheduleDeviceCheck(context, check);
    } catch (error) { fail(error); }
  };
  cancel = scheduleDeviceCheck(context, check);
  return () => { stopped = true; cancel(); };
}

export function beginScenePipelineReadinessBatch(renderer = null, options = {}) {
  const independent = options.independent === true;
  if (!independent && pipelineReadinessBatch) {
    pipelineReadinessBatch.depth += 1;
    return pipelineReadinessBatch.handle;
  }
  const batch = {
    depth: 1,
    accepting: true,
    programs: new Set(),
    issuing: [],
    waiters: [],
    gl: null,
    generation: 0,
    renderer: renderer || null,
    entryTarget: renderer && typeof renderer.getRenderTarget === 'function'
      ? renderer.getRenderTarget()
      : null,
    handle: null,
  };
  const settleAll = (result) => {
    const waiters = batch.waiters.splice(0);
    for (const waiter of waiters) {
      try { waiter(result); } catch (_) { /* a waiter's own cleanup must not strand the rest */ }
    }
  };
  // Serial-route queue pacer (null when KHR_parallel_shader_compile is present — that route's
  // links overlap on purpose and pacing would serialize them). Each call yields one task-queue
  // slot then finishes the GL queue while it is still ~one unit deep, so a whole cohort never
  // drains inside one compositor readback. Callers invoke it between issued units.
  const paceQueue = makeGpuQueuePacer(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded });
  batch.handle = {
    paceQueue,
    join(gl, programs, settle, issuance) {
      if (!batch.accepting) return false;
      // A shared drain can poll only one WebGL context. Another renderer keeps its own guarded
      // standalone wait rather than mixing foreign handles into this cohort.
      if (gl && batch.gl && gl !== batch.gl) return false;
      if (gl && !batch.gl) {
        batch.gl = gl;
        batch.generation = contextLossGeneration(gl);
      }
      const collect = () => {
        if (batch.depth > 0) for (const program of programs) batch.programs.add(program);
      };
      // Reserve the join before the first yield. Drain may start while a
      // sibling still has a target slice queued behind an upload.
      if (issuance) batch.issuing.push(issuance.then(collect));
      else collect();
      batch.waiters.push(settle);
      return true;
    },
    async drain(options = {}) {
      batch.accepting = false;
      if (batch.issuing.length) await Promise.all(batch.issuing);
      const gl = batch.gl;
      const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : 20000;
      const total = batch.programs.size;
      if (!total) {
        settleAll({ contextLost: false });
        return { contextLost: false, programs: 0 };
      }
      const links = batch.renderer ? beginBootWork(batch.renderer, 'shader-links', total) : null;
      return new Promise((resolve, reject) => {
        const finish = (result, reason) => {
          batch.cancelDrain = null;
          const remaining = result.readinessTimedOut ? batch.programs.size : 0;
          batch.programs.clear();
          settleAll(result);
          // Owners retry a released material on a live context. A real loss
          // must still stop the opening and trigger device recovery.
          resolve(reason ? {
            contextLost: !result.released, programs: 0, reason,
            ...(result.released != null ? { released: result.released } : {}),
          } : { contextLost: false, programs: remaining });
        };
        const cancel = watchShaderLinks(gl, batch.generation, batch.programs, timeoutMs, finish, reject, links);
        batch.cancelDrain = () => { cancel(); finish({ contextLost: false }); };
      });
    },
    // Compatibility for callers staging their own targets around a cohort.
    restoreEntryTarget() {
      if (!batch.renderer || typeof batch.renderer.setRenderTarget !== 'function') return false;
      batch.renderer.setRenderTarget(batch.entryTarget || null);
      return true;
    },
    close() {
      batch.depth -= 1;
      if (batch.depth > 0) return;
      batch.accepting = false;
      batch.cancelDrain?.();
      batch.programs.clear();
      // A throw between open and drain must never strand a suspended compile: the startup gate
      // would simply time out twenty seconds later with no attribution.
      settleAll({ contextLost: false });
      if (pipelineReadinessBatch === batch) pipelineReadinessBatch = null;
    },
  };
  if (!independent) pipelineReadinessBatch = batch;
  return batch.handle;
}

/** Diagnostics: whether a pooled readiness batch is currently open to joiners. */
export function scenePipelineReadinessBatchOpen() {
  return !!(pipelineReadinessBatch && pipelineReadinessBatch.accepting);
}

// Stock Three returns only materials. For hosts without native variant collection, capture
// assignments and cache hits during the synchronous compile, including the early-out
// cache hit which does not assign currentProgram. Never retain or poll other cache entries.
function compileWithProgramCapture(renderer, subject, camera, lightingScene, programs) {
  const store = renderer.properties;
  const original = store.get;
  const descriptor = Object.getOwnPropertyDescriptor(store, 'get');
  const propertiesProxies = new WeakMap();
  const mapProxies = new WeakMap();
  const record = (program) => {
    if (store.get === captureGet && program && typeof program.isReady === 'function') programs.add(program);
    return program;
  };
  const captureMap = (map) => {
    if (!(map instanceof Map)) return map;
    if (!mapProxies.has(map)) mapProxies.set(map, new Proxy(map, {
      get(target, key) {
        if (key === 'get') return (cacheKey) => record(target.get(cacheKey));
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }));
    return mapProxies.get(map);
  };
  function captureGet(object) {
    const properties = original.call(this, object);
    if (!object?.isMaterial || !properties || typeof properties !== 'object') return properties;
    if (!propertiesProxies.has(properties)) propertiesProxies.set(properties, new Proxy(properties, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        return key === 'programs' ? captureMap(value) : value;
      },
      set(target, key, value, receiver) {
        if (key === 'currentProgram') record(value);
        return Reflect.set(target, key, value, receiver);
      },
    }));
    return propertiesProxies.get(properties);
  }
  try {
    store.get = captureGet;
    return renderer.compile(subject, camera, lightingScene);
  } finally {
    if (descriptor) Object.defineProperty(store, 'get', descriptor);
    else delete store.get;
  }
}

const RELEASED_PROGRAM_RETRY_ATTEMPTS = 3;

/**
 * A program released mid-poll (a sibling material's dispose destroyed its wrapper) is not a lost
 * context: recompile up to three attempts in total. Persistent destruction, real context loss,
 * retired wrappers and rejected handles return as before, so strict admission still fails loudly.
 */
export async function compilePipelinesContextSafe(renderer, subject, camera, lightingScene, options = {},
  entryTarget = renderer.getRenderTarget?.() ?? null) {
  const device = currentResidencyContextGeneration();
  let result;
  for (let attempt = 1; attempt <= RELEASED_PROGRAM_RETRY_ATTEMPTS; attempt++) {
    result = await compilePipelinesOnce(renderer, subject, camera, lightingScene, options, entryTarget);
    if (device !== currentResidencyContextGeneration()) {
      return { contextLost: true, reason: 'shader compilation belongs to a retired graphics context' };
    }
    if (!result?.contextLost || !result.released || renderer.getContext?.()?.isContextLost?.()) return result;
  }
  return result;
}

function ownsPipelineReadiness(renderer) {
  const canvas = renderer && renderer.domElement;
  return !!(typeof renderer.compile === 'function'
    && renderer.properties && typeof renderer.properties.get === 'function'
    && renderer.extensions && typeof renderer.extensions.get === 'function'
    && canvas && typeof canvas.addEventListener === 'function'
    && typeof canvas.removeEventListener === 'function'
    && typeof renderer.getContext === 'function');
}

function compilePipelinesOnce(renderer, subject, camera, lightingScene, options, target) {
  // Callers forward a nullable compileOptions slot: an explicit null slips past the `= {}`
  // default and would throw on the skipSharedBatch read below, rejecting every admission.
  if (options == null) options = {};
  const canvas = renderer && renderer.domElement;
  if (!ownsPipelineReadiness(renderer)) {
    // Lightweight preview adapters only expose compileAsync.
    const previous = renderer.getRenderTarget?.() ?? null;
    if (previous === (target ?? null)) return renderer.compileAsync(subject, camera, lightingScene);
    try {
      renderer.setRenderTarget?.(target);
      return renderer.compileAsync(subject, camera, lightingScene);
    } finally {
      renderer.setRenderTarget?.(previous);
    }
  }

  return new Promise((resolve, reject) => {
    const gl = renderer.getContext();
    let cancelPoll = null;
    let settled = false;

    const cleanup = () => {
      cancelPoll?.();
      cancelPoll = null;
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onContextLost = () => finish({
      contextLost: true,
      reason: 'WebGL context lost during shader compilation',
    });

    canvas.addEventListener('webglcontextlost', onContextLost, false);

    const { info, properties } = renderer;
    const generation = contextLossGeneration(gl);
    const active = () => {
      if (settled) return false;
      if (gl?.isContextLost?.() || generation !== contextLossGeneration(gl) || renderer.info !== info
          || renderer.properties !== properties || renderer.domElement !== canvas
          || (gl?.canvas && renderer.getContext() !== gl)) {
        onContextLost();
        return false;
      }
      if (options.isActive?.() === false) {
        finish({ skipped: true, reason: 'superseded' });
        return false;
      }
      return true;
    };
    const programs = new Set();
    const parallel = renderer.extensions.get('KHR_parallel_shader_compile');
    const batch = parallel && options.skipSharedBatch !== true
      && (options.readinessBatch || pipelineReadinessBatch?.handle);
    try {
      canonicalizeObjectSurfaceProgramKeys(subject);
      const issuance = issueTargetPrograms(renderer, gl, target, subject, camera, lightingScene, programs,
        active, renderer.compile.collectsPrograms).then(() => {
        if (!active()) {
          programs.clear();
          return;
        }
        if (options.selectedPrograms) {
          options.selectedPrograms.clear();
          for (const program of programs) options.selectedPrograms.add(program);
        }
        // A serial compile never waits on the GPU inside the issue callback.
        // Exact flight admission separately owns link success and reflection.
        if (!parallel) programs.clear();
        else for (const program of programs) {
          if (programCompleted(gl, program)) programs.delete(program);
        }
        if (!programs.size) finish({ contextLost: false });
      }).catch(error => { programs.clear(); fail(error); });
      if (batch && batch.join(gl, programs, finish, issuance)) return;
      issuance.then(() => {
        if (settled) return;
        const timeout = Number.isFinite(options.readinessTimeoutMs) ? options.readinessTimeoutMs : 20000;
        cancelPoll = watchShaderLinks(gl, generation, programs, timeout, finish, fail);
      });
    } catch (error) { fail(error); }
  });
}

/**
 * Force one exact-target draw while the application is still on its loading route.
 *
 * Some WebGL drivers expose shader-program readiness through a query that is nominally asynchronous
 * but still performs a blocking command-buffer wait for every material polled by compileAsync(). A
 * single batched draw lets the driver link and admit the same programs in one submission instead of
 * multiplying those waits per authored object. The authored roots are staged only for this offscreen
 * draw; ownership, visibility, culling flags, and the renderer target are restored before returning.
 */
export async function warmScenePipelinesForRenderTarget(
  renderer, renderTarget, subject, camera, lightingScene, { preserveDrawableEligibility = false, gpuPass } = {},
) {
  if (!renderer || typeof renderer.render !== 'function') {
    return { skipped: true, reason: 'render unavailable' };
  }
  if (!subject || !lightingScene || typeof lightingScene.add !== 'function') {
    return { skipped: true, reason: 'pipeline staging scene unavailable' };
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const previousParent = subject.parent || null;
  const previousIndex = previousParent && Array.isArray(previousParent.children)
    ? previousParent.children.indexOf(subject)
    : -1;
  const objectState = [];
  if (!preserveDrawableEligibility && typeof subject.traverse === 'function') {
    subject.traverse((object) => {
      objectState.push({ object, visible: object.visible, frustumCulled: object.frustumCulled });
      object.visible = true;
      if ('frustumCulled' in object) object.frustumCulled = false;
    });
  }
  let alreadyInScene = subject === lightingScene;
  for (let current = subject; current && !alreadyInScene; current = current.parent) {
    if (current === lightingScene) alreadyInScene = true;
  }
  try {
    if (!alreadyInScene && subject !== lightingScene && subject.parent !== lightingScene) {
      lightingScene.add(subject);
    }
    if (typeof subject.updateMatrixWorld === 'function') subject.updateMatrixWorld(true);
    if (gpuPass) {
      const receipt = touchSubjectOnExactTarget(renderer, renderTarget, subject, camera, lightingScene);
      if (!receipt.skipped && !receipt.incomplete && !receipt.contextLost) {
        const drawn = new Set(receipt.drawnLeafIds);
        const owners = new Map();
        subject.traverse(draw => {
          if (!drawn.has(draw.uuid) || draw.userData?.authoredReadableFallbackLayer) return;
          const life = gpuPass.life(draw);
          const attached = gpuPass.attach(draw, life);
          owners.set(life.root, attached && owners.get(life.root) !== false);
        });
        for (const [root, attached] of owners) {
          if (!attached || root.userData?.presentationEntityId == null) continue;
          root.userData.sfAdmittedOnce = true;
          root.userData.spacefaceGeometryResident = true;
        }
      }
      return receipt;
    }
    renderer.setRenderTarget(renderTarget || null);
    renderer.render(lightingScene, camera);
    return {
      skipped: false,
      programCount: Array.isArray(renderer.info && renderer.info.programs)
        ? renderer.info.programs.length
        : null,
      mode: preserveDrawableEligibility ? 'native-render' : 'forced-render',
    };
  } finally {
    if (subject.parent && subject.parent !== previousParent) subject.parent.remove(subject);
    if (previousParent && subject.parent !== previousParent) {
      previousParent.add(subject);
      if (previousIndex >= 0 && previousIndex < previousParent.children.length - 1) {
        const currentIndex = previousParent.children.indexOf(subject);
        previousParent.children.splice(currentIndex, 1);
        previousParent.children.splice(previousIndex, 0, subject);
      }
    }
    for (const entry of objectState) {
      entry.object.visible = entry.visible;
      entry.object.frustumCulled = entry.frustumCulled;
    }
    renderer.setRenderTarget(previousTarget || null);
  }
}

// Programs created inside a presented scene pass (see renderScenePass): the proof instrument for
// 'no shader compiles while the world is live'.
const ON_GLASS_PROGRAM_LOG_N = 64;
const onGlassPrograms = { rows: new Array(ON_GLASS_PROGRAM_LOG_N), head: 0, programs: 0, passes: 0 };

// Every byte handed to the driver, streamed rows included. A long gap is read against how much was
// sent in it, so this counts at the context, where no producer can be missed.
const UPLOAD_CALLS = ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D',
  'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexImage3D', 'compressedTexSubImage3D'];
function countUploadBytes(gl, counts) {
  if (!gl) return;
  // The context outlives a renderer rebuild: its one tap follows the newest counter.
  if (gl.sfUploadCounts) { gl.sfUploadCounts.to = counts; return; }
  const tap = gl.sfUploadCounts = { to: counts };
  for (const name of UPLOAD_CALLS) {
    const send = gl[name];
    if (typeof send !== 'function') continue;
    gl[name] = function () {
      for (let i = arguments.length - 1; i > 0; i--) {
        const source = arguments[i];
        if (source === null || typeof source !== 'object') continue;
        const wide = source.BYTES_PER_ELEMENT || 1;
        // bufferSubData(target, at, source, from, length) sends a part of its array.
        const part = name === 'bufferSubData' && arguments[4] > 0 ? arguments[4] * wide : source.byteLength;
        tap.to.uploadBytes += part ?? (source.width || 0) * (source.height || 0) * 4;
        break;
      }
      return send.apply(this, arguments);
    };
  }
}

// Count actual GL issues, including misses during streaming outside a scene pass.
// A buffer upload is a new allocation with data. Ordinary streamed updates of
// existing instance buffers do not represent first use.
export function installFlightGpuCounters(renderer, render, revealed, round = () => null) {
  const counts = render.flightGpu = {
    shaderCompiles: 0, programLinks: 0, textureUploads: 0, bufferUploads: 0, uploadBytes: 0,
    lastLink: null, lastLinkAtMs: null,
  };
  countUploadBytes(renderer.getContext?.(), counts);
  // Once per actual program, even if a hundred new instances select it.
  // The table and admission touches already reflected their variants. A
  // lazy effect can beat its mount touch, so settle its exact selection
  // before Three reads a single uniform location. On serial drivers move
  // first-use discovery outside the submitting frame as well.
  const linking = new WeakSet();
  renderer.sfDeferFlightLink = (program, object) => {
    if (linking.has(program)) return true;
    if (!revealed()) return false;
    linking.add(program);
    const info = renderer.info;
    const isActive = () => renderer.info === info && !!program.program && info.programs.includes(program);
    prepareProgramsCooperatively(renderer, [program], { isActive })
      .then(([outcome]) => {
        if (isActive()) applyPreparedFlightProgram(renderer, program, outcome, { isActive }, [object]);
      })
      .catch(error => {
        if (error?.name !== 'AbortError' && isActive()) console.warn('[render] late flight link', error);
      })
      .finally(() => linking.delete(program));
    return true;
  };
  renderer.onFlightGpuSubmission = (kind, name, key, subject) => {
    if (!revealed()) return;
    counts[kind]++;
    if (kind !== 'programLinks') return;
    if (render.drawMisses) render.drawMisses.lateCompile++;
    renderer.sfRecordFlightLink?.(name, key, subject);
    counts.lastLink = subject ? flightProgramLabel([].concat(subject.material)[0], subject) : name || 'program';
    counts.lastLinkAtMs = ledgerNow();
    render.programCensus?.noteLateLink(counts.lastLink, round());
    if (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) {
      onGlassPrograms.programs++;
      onGlassPrograms.rows[onGlassPrograms.head] = { name, key };
      onGlassPrograms.head = (onGlassPrograms.head + 1) % ON_GLASS_PROGRAM_LOG_N;
    }
  };
}

export function readProgramsCreatedOnGlass() {
  const rows = [];
  for (let i = 0; i < ON_GLASS_PROGRAM_LOG_N; i++) {
    const row = onGlassPrograms.rows[(onGlassPrograms.head + i) % ON_GLASS_PROGRAM_LOG_N];
    if (row) rows.push(row);
  }
  return { programs: onGlassPrograms.programs, passes: onGlassPrograms.passes, rows };
}
if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof globalThis !== 'undefined' && !globalThis.__SF_LIVE_PROGRAMS__) globalThis.__SF_LIVE_PROGRAMS__ = readProgramsCreatedOnGlass;

// Programs already counted in renderer.info can still be linking. Three's draw path
// never polls isReady() — gl.useProgram waits out the driver, which is the leftover
// ~200 ms bloomScene with programs/geometries/textures unchanged. Hide those
// drawables until the link finishes; admission still owns first-time compile.
//
// This guard is deliberately renderer-scoped rather than bloom-scoped: the native and
// render-graph post routes face the same synchronous-link hazard on their scene passes,
// so all three bracket their presented draws with the same hide→render→restore pair.
const UNREADY_SCENE_CAP = 512;

// Three's material properties describe the last-bound program, not every linked variant.
// WebGLPrograms places instancing/color/morph in bits 0–2 of its first boolean mask. A render
// target can also select a different output color space and tone-mapping variant (notably the
// no-tone-mapping transmission pass). Memoize exact alternate keys per live program so a ready
// last-bound sibling cannot make a pending pass variant look safe.
const drawPassVariantKeys = new WeakMap();

function instancingFlags(object) {
  if (!object || object.isInstancedMesh !== true) return 0;
  return 1 | (object.instanceColor !== null ? 2 : 0) | (object.morphTexture !== null ? 4 : 0);
}

function linkedDrawProgramVariant(renderer, rec, material, object, target = renderer?.getRenderTarget?.() ?? null) {
  const current = rec && rec.currentProgram;
  if (!current || typeof rec.instancing !== 'boolean' || material.isRawShaderMaterial === true) return current;
  // Canonical programs carry instancing/color as runtime vertex-feature inputs; fallback
  // programs (custom or near the attribute limit) still compile those shape bits. Only
  // instanced morphing always changes GLSL.
  const wantedShape = instancingFlags(object);
  const canonical = current.spacefaceCanonicalVertexFeatures === true;
  const wanted = canonical ? (wantedShape & 4) : wantedShape;
  const bound = canonical
    ? (rec.instancingMorph ? 4 : 0)
    : ((rec.instancing ? 1 : 0) | (rec.instancingColor ? 2 : 0) | (rec.instancingMorph ? 4 : 0));
  const toneMapping = Number(material.toneMapped === true
    && (!target || target.isXRRenderTarget === true)
    ? renderer.toneMapping
    : THREE.NoToneMapping);
  const outputColorSpace = !target
    ? renderer.outputColorSpace
    : target.isXRRenderTarget === true
      ? target.texture && target.texture.colorSpace
      : THREE.ColorManagement.workingColorSpace;
  const boundToneMapping = Number(rec.toneMapping);
  const hasPassMetadata = Number.isFinite(boundToneMapping)
    && typeof rec.outputColorSpace === 'string';
  if (wanted === bound && hasPassMetadata
      && toneMapping === boundToneMapping
      && outputColorSpace === rec.outputColorSpace) return current;
  const variants = rec.programs;
  if (!variants || typeof variants.get !== 'function') return null;
  if (rec.__version !== undefined && rec.__version !== material.version) return null;
  let keys = drawPassVariantKeys.get(current);
  if (!keys) {
    const key = current.cacheKey;
    if (typeof key !== 'string' || typeof material.customProgramCacheKey !== 'function') return null;
    let customKey;
    try { customKey = material.customProgramCacheKey(); } catch (_) { return null; }
    customKey = customKey == null ? '' : String(customKey);
    // The custom suffix can contain commas (including a complete onBeforeCompile function).
    // Remove its exact length before locating the two boolean masks and output color space.
    const customDelimiter = key.length - customKey.length - 1;
    if (customDelimiter < 0 || key[customDelimiter] !== ',' || !key.endsWith(customKey)) return null;
    const colorDelimiter = key.lastIndexOf(',', customDelimiter - 1);
    const secondMaskDelimiter = key.lastIndexOf(',', colorDelimiter - 1);
    const firstMaskDelimiter = key.lastIndexOf(',', secondMaskDelimiter - 1);
    if (firstMaskDelimiter < 0 || secondMaskDelimiter <= firstMaskDelimiter) return null;
    const maskText = key.slice(firstMaskDelimiter + 1, secondMaskDelimiter);
    if (!/^\d+$/.test(maskText)) return null;
    const mask = Number(maskText);
    if (!Number.isSafeInteger(mask) || (mask & 7) !== bound) return null;

    const keyParts = key.slice(0, customDelimiter).split(',');
    const maskIndex = keyParts.length - 3;
    const toneMappingIndex = maskIndex - 4;
    if (maskIndex < 0 || Number(keyParts[maskIndex]) !== mask) return null;
    const precisionValues = new Set(['highp', 'mediump', 'lowp']);
    let outputColorSpaceIndex = -1;
    for (let i = 1; i < keyParts.length - 1; i++) {
      if (precisionValues.has(keyParts[i - 1])
          && (rec.outputColorSpace == null || keyParts[i] === rec.outputColorSpace)) {
        outputColorSpaceIndex = i;
        break;
      }
    }
    const keyToneMapping = Number(keyParts[toneMappingIndex]);
    if (toneMappingIndex < 0 || !Number.isFinite(keyToneMapping)
        || (Number.isFinite(boundToneMapping) && keyToneMapping !== boundToneMapping)
        || outputColorSpaceIndex < 0) return null;
    keys = {
      mask,
      keyParts,
      customSuffix: key.slice(customDelimiter),
      maskIndex,
      toneMappingIndex,
      outputColorSpaceIndex,
      boundToneMapping: keyToneMapping,
      boundOutputColorSpace: keyParts[outputColorSpaceIndex],
      variantsByColorSpace: new Map(),
    };
    drawPassVariantKeys.set(current, keys);
  }
  // Some Three compile adapters expose the current wrapper before mirroring its common
  // metadata. The pinned vendor key is authoritative in that case, so a ready matching
  // wrapper remains drawable instead of being re-queued forever.
  if (wanted === bound && toneMapping === keys.boundToneMapping
      && outputColorSpace === keys.boundOutputColorSpace) return current;
  let toneVariants = keys.variantsByColorSpace.get(outputColorSpace);
  if (!toneVariants) {
    toneVariants = new Map();
    keys.variantsByColorSpace.set(outputColorSpace, toneVariants);
  }
  let variantsByMask = toneVariants.get(toneMapping);
  if (!variantsByMask) {
    variantsByMask = new Array(8);
    toneVariants.set(toneMapping, variantsByMask);
  }
  let alternateKey = variantsByMask[wanted];
  if (alternateKey === undefined) {
    const parts = keys.keyParts.slice();
    parts[keys.maskIndex] = String((keys.mask & ~7) | wantedShape);
    parts[keys.toneMappingIndex] = String(toneMapping);
    parts[keys.outputColorSpaceIndex] = outputColorSpace;
    alternateKey = parts.join(',') + keys.customSuffix;
    variantsByMask[wanted] = alternateKey;
  }
  return variants.get(alternateKey) || null;
}

// Draw-time safety net for the hide→render→restore pair below. The scene walk exits
// early once every known program reports ready, so a stamped authored/shared material
// that has NEVER compiled (a shader-hook-dropping clone, a late variant) reaches the
// draw with no currentProgram and would link synchronously inside the presented frame.
// A missing or pending variant is an admission miss. Offscreen admission still retries it, and
// a usable body keeps the intended material visible on the bound draw target.
// The wrapper is per-renderer — this guard exists twice per renderer (bloom's own and
// the renderer's route-level instance) — and composes with the perf-counter drawObject
// wrapper whichever installs first. Warm variants allocate nothing on the draw path.
const drawGuardContextBindings = new WeakMap();

/** Rebind the installed color guard before a replacement context admits any programs. */
export function rebindUnreadyDrawableGuardContext(renderer) {
  drawGuardContextBindings.get(renderer)?.();
}

function hasPresentedColorDraw(object) {
  return object.__sfPresentedOnce !== false
    && !!(object.__sfPresentedMaterial || object.__sfPresentedGroupMaterials);
}

// Stand-in for "some off-screen target" when a lean proof resolves the variant three will select
// there: linkedDrawProgramVariant only reads whether a target exists and whether it is XR.
const LEAN_OFFSCREEN_TARGET = Object.freeze({ isXRRenderTarget: false, texture: null });

// One pending request per material on this device. A restored renderer gets a
// new set, so an old completion can neither block nor clear a replacement.
function queueDrawProgramAdmission(renderer, object, material) {
  const queue = renderer.userData?.spacefaceQueuePipelineAdmission;
  if (!material || typeof queue !== 'function') return;
  const pending = renderer.__sfPipelineAdmissions ??= new WeakSet();
  if (pending.has(material)) return;
  pending.add(material);
  const complete = () => pending.delete(material);
  try {
    Promise.resolve(queue(object)).then(complete, complete);
  } catch (error) {
    complete();
    throw error;
  }
}

function installUnreadyDrawGuard(renderer) {
  if (!renderer || renderer.__sfUnreadyDrawGuardWrapped === true) return;
  if (typeof renderer.renderBufferDirect !== 'function') return;
  renderer.__sfUnreadyDrawGuardDepth = 0;
  const inner = renderer.renderBufferDirect;
  // LEAN PASSES (C1): an object proven drawable once (leanDrawProof.js) skips the per-draw
  // readiness work below. Resolved once per guard; SF_RENDER_PATH decides, default legacy.
  const leanOn = leanPassesEnabled();
  let drawGuardGl;
  let drawGuardCtxRecord;
  const bindContext = () => {
    renderer.__sfPipelineAdmissions = new WeakSet();
    drawGuardGl = renderer.getContext?.() ?? null;
    drawGuardCtxRecord = drawGuardGl && typeof drawGuardGl === 'object' ? deviceLifetime(drawGuardGl) : null;
    renderer.__sfBindingDevice = drawGuardCtxRecord;
  };
  drawGuardContextBindings.set(renderer, bindContext);
  bindContext();
  const guardNow = typeof renderer.__sfDrawGuardNow === 'function'
    ? renderer.__sfDrawGuardNow : unreadyGuardNowMs;
  // Exact-target admission uses the same context-generation ownership as presented draws.
  renderer.__sfExactProgramInvalid = (program) => programWrapperDead(drawGuardGl, program);
  renderer.__sfDeferSelectedProgram = (program, object, material) => {
    let ready = !!program && !programWrapperDead(drawGuardGl, program);
    if (ready && typeof program.isReady === 'function') {
      try { ready = programReadyForDraw(program); } catch (_) { ready = false; }
    }
    if (ready) return false;
    queueDrawProgramAdmission(renderer, object, material);
    return true;
  };
  // An object already on screen may keep drawing with the last material that proved a
  // linked program. That is strictly better than refusing the draw and blanking a body the
  // player is watching; the new material joins admission and takes over when it links.
  function presentedFallbackMaterial(object, geometry, group, material, props) {
    if (!object || !hasPresentedColorDraw(object) || object.__sfPresentedMaterialGeometry !== geometry) return null;
    const previous = group ? object.__sfPresentedGroupMaterials?.get(group) : object.__sfPresentedMaterial;
    if (!previous || previous === material || !props || typeof props.get !== 'function') return null;
    let rec = null;
    try { rec = props.get(previous); } catch (_) { return null; }
    if (!rec || !rec.currentProgram) return null;
    let variant = null;
    try { variant = linkedDrawProgramVariant(renderer, rec, previous, object); } catch (_) { return null; }
    if (!variant || programWrapperDead(drawGuardGl, variant)) return null;
    if (typeof variant.isReady === 'function') {
      try { if (!programReadyForDraw(variant)) return null; } catch (_) { return null; }
    }
    return previous;
  }
  // The proof's program question, asked with the guard's own variant rules: the exact wrapper
  // three will select for this material on a screen or off-screen target, live and linked.
  renderer.__sfLeanResolveVariant = (rec, material, object, kind) => {
    let variant = null;
    try {
      variant = linkedDrawProgramVariant(renderer, rec, material, object,
        kind === LEAN_PASS_OFFSCREEN ? LEAN_OFFSCREEN_TARGET : null);
    } catch (_) { return null; }
    if (!variant || programWrapperDead(drawGuardGl, variant)) return null;
    if (typeof variant.isReady === 'function') {
      try { if (!programReadyForDraw(variant)) return null; } catch (_) { return null; }
    }
    return variant;
  };
  // First submitted lean draw of one proven entry in one pass kind: the residency proof and loose
  // image release the guard would have done, once. What they record cannot change while the proof
  // holds, so later lean draws skip them.
  function bookLeanEntry(entry, kind, geometry, material, object) {
    entry.booked[kind] = true;
    const residency = renderer.__sfResidencyManager;
    if (residency && typeof residency.noteDrawn === 'function') residency.noteDrawn(object, geometry, material);
    detachStaticImageTexturesForMaterial(renderer, material);
  }
  // Every submitted lean colour draw: the presented-material record (what the body falls back to if
  // a later material is not ready) must name the look actually on screen. A body that swaps
  // A -> B -> A (hit flash, state swap) draws A plainly again; an identity compare keeps the record
  // on A so an unready C later falls back to A, not B.
  function recordPresentedMaterial(geometry, material, object, group) {
    if (object.__sfPresentedMaterialGeometry !== geometry) {
      object.__sfPresentedMaterialGeometry = geometry;
      object.__sfPresentedMaterial = null;
      object.__sfPresentedGroupMaterials = null;
    }
    if (group) {
      const groups = (object.__sfPresentedGroupMaterials ??= new WeakMap());
      if (groups.get(group) !== material) groups.set(group, material);
    } else {
      if (object.__sfPresentedMaterial !== material) object.__sfPresentedMaterial = material;
      if (object.parent?.userData?.asteroidInstanceBody === object) {
        object.__sfPresentedMaterialContext = currentResidencyContextGeneration();
      }
    }
  }
  function authoredDrawBody(object) {
    for (let node = object; node; node = node.parent) {
      const data = node.userData;
      if (!data) continue;
      if (data.authoredAssetState || data.authoredVisualRoot || data.spacefaceRenderPackage
          || data.foundryPreparedRecipeKey != null) return true;
    }
    return false;
  }
  function unreadyDrawGuard(camera, scene, geometry, material, object, group, admitExactTouchProgram) {
    // Three already ran object/material before-hooks. Its instance renderer skips
    // zero counts only after program/uniform/binding work; avoid that work here.
    // Match Three's dispatch precedence: BatchedMesh owns its draw list, and an
    // InstancedMesh uses object.count even with an InstancedBufferGeometry.
    if (object && geometry && object.isBatchedMesh !== true) {
      const emptyInstanced = object.isInstancedMesh === true ? object.count === 0
        : (geometry.isInstancedBufferGeometry === true && geometry.instanceCount === 0
          && (geometry._maxInstanceCount === undefined
            || (typeof geometry._maxInstanceCount === 'number' && geometry._maxInstanceCount >= 0)));
      if (emptyInstanced) {
        // Pooled flipbooks often sit at count zero after their sheets were pre-uploaded. The
        // zero-count draw never reaches three's binder, but the proven GPU copy already exists,
        // so the loose image release still belongs here rather than in a per-frame scene walk.
        detachStaticImageTexturesForMaterial(renderer, material);
        return undefined;
      }
    }
    // Only a presented pass is gated for readiness. Admission, residency-proxy and compile
    // passes draw deliberately off-screen; gating them would stop the very work that makes a
    // later presented draw safe (and the boot route depends on it). Upload *safety* below
    // (detached payloads) still applies to every draw.
    const presented = renderer.__sfPresentedPass === true;
    // LEAN PASSES: a proven object draws plainly. No residency admission, presented-draw
    // texture-slot checks, texture-fault reads, fallback bookkeeping or noteDrawn: the proof
    // answered all of them once and its stamp is still exact for this draw.
    const submission = presented && object && material && !renderer.__sfExactTargetTouch;
    if (submission && drawGuardGl?.isContextLost?.()) return undefined;
    const target = submission ? renderer.getRenderTarget?.() ?? null : null;
    const kind = leanPassKind(renderer, target);
    const entry = leanOn && submission && object.__sfLeanProven
      ? leanDrawProven(renderer, object, geometry, material, kind) : null;
    const binding = submission && submittedDrawBinding(renderer, object, geometry, material, scene, group, kind, target, entry);
    const presentedColor = presented && !!scene && !scene.overrideMaterial && scene.userData?.spacefaceFullscreenPass !== true
      && renderer.__sfGraphNormalPass !== true && !renderer.__sfExactTargetTouch;
    let leanClean = false;
    if (leanOn && submission) {
      if (entry && binding && binding.program === entry.variants[kind] && !presentedGeometryBlocked(renderer, geometry)) {
        noteLeanDraw();
        const leanResult = admitExactTouchProgram
          ? inner.call(this, camera, scene, geometry, material, object, group, admitExactTouchProgram)
          : inner.call(this, camera, scene, geometry, material, object, group);
        // Like the guard: only a draw that was actually submitted records presentation.
        if (leanResult !== false) {
          if (entry.booked[kind] !== true) bookLeanEntry(entry, kind, geometry, material, object);
          if (presentedColor) recordPresentedMaterial(geometry, material, object, group);
        }
        return leanResult;
      }
      noteGuardedDraw();
      leanClean = true;
    }
    const residency = renderer.__sfResidencyManager;
    const gated = presented && !!residency && !renderer.__sfExactTargetTouch;
    if (gated && residency.admitGeometry(object, geometry) === false) {
      // Honest draw-point counter: unlike the hold path it also sees refusals that arrive
      // through a route this manager did not hold (the reason is for probe context).
      const reason = (object && object.__sfResidencyRefusalReason) || 'geometry-not-resident';
      if (object) object.__sfResidencyRefusalReason = null;
      residency.noteRefusedDraw?.(object, reason);
      return undefined;
    }
    // Recover available mip donors and check live upload safety in one allocation-free
    // slot pass. Released payloads keep drawing from stamp-matched GPU copies; a
    // fresh upload or orientation hold waits for real bytes before three binds them.
    if (submission && !binding) renderer.__sfBindingScans = (renderer.__sfBindingScans | 0) + 1;
    const uploadBlocked = binding ? presentedGeometryBlocked(renderer, geometry)
      : preparePresentedDraw(renderer, geometry, material);
    if (uploadBlocked) {
      leanClean = false;
      queuePresentedDetachRehydrate(renderer, { geometry, material });
      if (!presentedColor || !object || !material) {
        if (presented) residency?.noteRefusedDraw?.(object, 'presented-detach');
        return undefined;
      }
    }
    // The compiled check is deliberately NOT scoped to the armed scene scan. The scan is
    // skipped at settle (M2) to stop paying for the walk, but a new material mounted on
    // an existing object after settle changes neither the program count nor the scene
    // child count before its first draw — that draw would link the driver program inside
    // the presented frame (measured: 5 in-frame links in one flight). A linked program's
    // isReady() is a cached boolean in three, so the settled cost is one properties read.
    // TEXTURE-LATE-1: nothing is drawn before its textures. A material whose map three cannot
    // sample yet (no image, still decoding/transcoding, or no GPU copy on this renderer) would
    // draw its raw color factor — the owner's "reflective gold, then the textures blip in".
    // This runs before drawing, so a refused map cannot have submitted pixels.
    // A body already on the glass keeps its last proven material instead of
    // blinking out; a body that has never drawn simply arrives on the frame its maps are proven.
    if (!binding && presented && !renderer.__sfExactTargetTouch && material && presentedColor && residency
        && renderer.__sfTextureAdmission !== false) {
      // 'report' is the probe's before capture: the exact same census, no refusal and no
      // off-frame upload, i.e. the pre-fix path the owner saw.
      const enforceTextureAdmission = renderer.__sfTextureAdmission !== 'report';
      const textureProps = renderer.properties;
      let textureFault = materialTextureFault(material, renderer);
      let textureDeadlineExpired = false;
      if (textureFault) {
        if (!enforceTextureAdmission) {
          // Report mode: the draw proceeds exactly as before the fix — this is the census.
          residency.noteTextureFault?.(object, material, textureFault, { drawn: true, request: false });
          textureFault = null;
        } else {
          if (object) {
            const now = guardNow();
            const { texture } = textureFault;
            const version = texture.version;
            const context = currentResidencyContextGeneration();
            const refusals = (object.__sfTextureRefusals ??= new WeakMap());
            const refusal = refusals.get(material);
            if (!refusal || refusal.texture !== texture || refusal.version !== version || refusal.context !== context) {
              refusals.set(material, { texture, version, context, startedAt: now });
            } else {
              // Keep drawing after the deadline while this same upload keeps retrying.
              // A sibling material can recover independently on a grouped mesh.
              textureDeadlineExpired = now - refusal.startedAt >= TEXTURE_REFUSAL_DEADLINE_MS;
            }
          }
        }
      } else {
        object?.__sfTextureRefusals?.delete(material);
      }
      if (textureFault) {
        leanClean = false;
        const fallback = presentedFallbackMaterial(object, geometry, group, material, textureProps);
        // A map-only refit may reuse the same material object. Keep the old
        // uploaded map for this draw only, without reverting the pending refit.
        const oldMap = textureFault.slot === 'map' && !fallback && previousDrawMap(object, material, kind, group);
        if (oldMap && oldMap !== material.map && object.__sfPresentedMaterialGeometry === geometry
            && (group ? object.__sfPresentedGroupMaterials?.get(group) : object.__sfPresentedMaterial) === material
            && Object.getOwnPropertyDescriptor(material, 'map')?.writable) {
          const pendingMap = material.map;
          try {
            material.map = oldMap;
            if (submittedDrawBinding(renderer, object, geometry, material, scene, group, kind)
                && !preparePresentedDraw(renderer, geometry, material)) {
              const priorResult = inner.call(this, camera, scene, geometry, material, object, group);
              if (priorResult !== false) {
                material.map = pendingMap;
                residency.noteTextureFault?.(object, material, textureFault, { drawn: false, request: true });
                if (gated) residency.noteDrawn(object, geometry, material);
                return priorResult;
              }
            }
          } finally { material.map = pendingMap; }
        }
        const fallbackDrawable = fallback
          && !materialTextureFault(fallback, renderer)
          && !preparePresentedDraw(renderer, geometry, fallback);
        if (fallbackDrawable) {
          const fallbackResult = inner.call(this, camera, scene, geometry, fallback, object, group);
          if (fallbackResult !== false) {
            residency.noteTextureFault?.(object, material, textureFault, { drawn: false, request: true });
            renderer.__sfCompileFallbacks = (renderer.__sfCompileFallbacks | 0) + 1;
            if (gated) residency.noteDrawn(object, geometry, fallback);
            return fallbackResult;
          }
        }
        if (!textureDeadlineExpired || uploadBlocked) {
          residency.noteTextureFault?.(object, material, textureFault, { drawn: false, request: true });
          return undefined;
        }
        residency.noteTextureFailOpen?.();
        residency.noteTextureFault?.(object, material, textureFault, { drawn: true, request: true });
      }
    }
    let admittedProgram = null;
    if (presented && !renderer.__sfExactTargetTouch && material) {
      const props = renderer.properties;
      // A native renderer can identify which program missed offscreen admission.
      let compiled = !uploadBlocked;
      let deadProgram = null;
      try {
        if (compiled && props && typeof props.get === 'function') {
          const rec = props.get(material);
          const current = rec && rec.currentProgram;
          if (current) {
            const drawMask = instancingFlags(object)
              | (object && object.isBatchedMesh === true ? 8 : 0)
              | (geometry && geometry.isInstancedBufferGeometry === true ? 16 : 0);
            const target = typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : null;
            const toneMapping = Number(material.toneMapped === true
              && (!target || target.isXRRenderTarget === true)
              ? renderer.toneMapping
              : THREE.NoToneMapping);
            const cs = !target
              ? renderer.outputColorSpace
              : target.isXRRenderTarget === true
                ? target.texture && target.texture.colorSpace
                : THREE.ColorManagement.workingColorSpace;
            const ctxGen = drawGuardCtxRecord ? drawGuardCtxRecord.generation : 0;
            const cacheValid = rec.__sfWarmGl === drawGuardGl
              && rec.__sfWarmCtxGen === ctxGen
              && rec.__sfWarmProg === current
              && rec.__sfWarmVer === material.version
              && rec.__sfWarmTone === toneMapping
              && rec.__sfWarmCs === cs;
            const cachedVariant = cacheValid && rec.__sfWarmVariants ? rec.__sfWarmVariants[drawMask] : null;
            if (cachedVariant && cachedVariant.program && !programWrapperDead(drawGuardGl, cachedVariant)
                && cachedVariant.program === (rec.__sfWarmHandles && rec.__sfWarmHandles[drawMask])) {
              compiled = true;
              admittedProgram = cachedVariant;
            } else {
              const variant = linkedDrawProgramVariant(renderer, rec, material, object);
              // The current wrapper can still be linking when the scoped scene scan
              // misses a live bind, just as a cached sibling can. Validate either
              // selected wrapper before first-use discovery can block this draw.
              // Three caches ready=true; warm draws issue no new GL readiness query.
              compiled = !!variant && !programWrapperDead(drawGuardGl, variant);
              if (variant && !compiled) deadProgram = variant;
              if (compiled && typeof variant.isReady === 'function') {
                try { compiled = programReadyForDraw(variant); } catch (_) { compiled = false; }
              }
              if (compiled && variant) {
                admittedProgram = variant;
                if (!cacheValid) {
                  rec.__sfWarmGl = drawGuardGl;
                  rec.__sfWarmCtxGen = ctxGen;
                  rec.__sfWarmProg = current;
                  rec.__sfWarmVer = material.version;
                  rec.__sfWarmTone = toneMapping;
                  rec.__sfWarmCs = cs;
                  if (!rec.__sfWarmVariants) rec.__sfWarmVariants = [];
                  else rec.__sfWarmVariants.length = 0;
                  if (!rec.__sfWarmHandles) rec.__sfWarmHandles = [];
                  else rec.__sfWarmHandles.length = 0;
                }
                rec.__sfWarmVariants[drawMask] = variant;
                rec.__sfWarmHandles[drawMask] = variant.program;
              } else if (rec.__sfWarmVariants) {
                rec.__sfWarmVariants[drawMask] = null;
                if (rec.__sfWarmHandles) rec.__sfWarmHandles[drawMask] = null;
              }
            }
          } else {
            // No program at all: this draw would link it inside the presented frame.
            // Stamped or not — VFX, tether and prop materials are the unstamped class
            // that produced the measured in-frame links. Record the miss for pipeline admission.
            compiled = false;
          }
        }
      } catch (_) { /* draw as today */ }
      if (!compiled) {
        leanClean = false;
        if (drawGuardGl && typeof drawGuardGl.isContextLost === 'function' && drawGuardGl.isContextLost()) {
          return undefined;
        }
        if (deadProgram) {
          // The admission lane must select a fresh wrapper; turning this into a normal
          // fallback draw would either touch the stale handle or compile on the glass.
          if (renderer.sfAbandonDeadProgram?.(deadProgram) === true) queueDrawProgramAdmission(renderer, object, material);
          return undefined;
        }
        // Prefer keeping the already-drawn body on its last proven material over refusing
        // the draw: blanking a body the player is watching is the worse failure.
        const fallback = presentedColor && !authoredDrawBody(object)
          ? presentedFallbackMaterial(object, geometry, group, material, props)
          : null;
        const fallbackDetached = fallback && preparePresentedDraw(renderer, geometry, fallback);
        if (fallbackDetached) queuePresentedDetachRehydrate(renderer, { geometry, material: fallback });
        if (fallback && !fallbackDetached) {
          // The new material still needs its program: queue admission while the old
          // material keeps the body on screen, or the swap would never converge.
          if (!uploadBlocked) queueDrawProgramAdmission(renderer, object, material);
          const fallbackResult = inner.call(this, camera, scene, geometry, fallback, object, group);
          if (fallbackResult !== false) {
            renderer.__sfCompileFallbacks = (renderer.__sfCompileFallbacks | 0) + 1;
            if (gated) residency.noteDrawn(object, geometry, fallback);
            return fallbackResult;
          }
          if (!uploadBlocked) return fallbackResult;
        }
        if (uploadBlocked) {
          residency?.noteRefusedDraw?.(object, 'presented-detach');
          return undefined;
        }
        // The run manifest is supposed to make this branch unreachable. When it still
        // happens, the correct material links once here and the miss is counted as the
        // assertion failure it is — never hide the body, and never paint an authored body
        // with last-frame's wrong material.
        renderer.__sfCompileRefusalCount = (renderer.__sfCompileRefusalCount | 0) + 1;
        if (gated) residency.noteRefusedDraw?.(object, 'program-not-linked');
        queueDrawProgramAdmission(renderer, object, material);
      }
    }
    const result = admitExactTouchProgram
      ? inner.call(this, camera, scene, geometry, material, object, group, admitExactTouchProgram)
      : inner.call(this, camera, scene, geometry, material, object, group);
    // Keep the last successful color material for the same geometry and draw group.
    if (result !== false && presentedColor && object && material) {
      recordPresentedMaterial(geometry, material, object, group);
    }
    // The draw just uploaded any missing buffers; record the residency proof so the next
    // frame takes the cheap path and the held-drawable counters see the body as ready.
    if (gated && result !== false) residency.noteDrawn(object, geometry, material);
    // A clean guarded colour draw of the flight world (or of a pooled effect / opted-in owner
    // object) proves the body, or extends its proof to this material/pass, so its next draw takes
    // the plain path.
    if (leanClean && admittedProgram && result !== false) {
      const proved = proveAfterCleanDraw(renderer, object, material, scene);
      if (!binding && (!proved || group || !presentedColor)) {
        publishDrawBinding(renderer, object, geometry, material, scene, group, admittedProgram);
      }
    }
    return result;
  }
  renderer.__sfUnreadyDrawGuardInner = inner;
  renderer.__sfUnreadyDrawGuardFn = unreadyDrawGuard;
  unreadyDrawGuard.spacefaceSelectsPresentedProgram = inner.spacefaceSelectsPresentedProgram === true;
  renderer.renderBufferDirect = unreadyDrawGuard;
  renderer.__sfUnreadyDrawGuardWrapped = true;
}

// Steady-state unwrap (finish-program M2): once the program set and the detach latch both
// report settled, the owning guard swaps the raw renderBufferDirect back in so hot draws stop
// paying the safety pass; a mount, a new release, dead attribute records or an aspect hold
// re-wraps it. Both swaps are identity-checked — a foreign wrapper stacked on top (perf
// counters install whichever lands first) is never disturbed; in that case the guard simply
// stays armed, which is the safe outcome anyway.
export function rearmPresentedDrawGuard(renderer) {
  if (!renderer || renderer.__sfUnreadyDrawGuardWrapped !== true) return false;
  if (renderer.renderBufferDirect !== renderer.__sfUnreadyDrawGuardInner) return false;
  renderer.renderBufferDirect = renderer.__sfUnreadyDrawGuardFn;
  return true;
}

export function disarmPresentedDrawGuard(renderer) {
  if (!renderer || renderer.renderBufferDirect !== renderer.__sfUnreadyDrawGuardFn) return false;
  renderer.renderBufferDirect = renderer.__sfUnreadyDrawGuardInner;
  return true;
}

// Mounts under a scene descendant (socket.add, mesh.add, parent.add) never touch the
// scene.add hook — the known nested-mount helpers record the attached root here and the
// guard drains it the same way the next presented pass.
const pendingNestedMountedRoots = [];

export function recordMountedRootForUnreadyScan(object) {
  if (object && object.isObject3D === true) pendingNestedMountedRoots.push(object);
}

export function createUnreadyDrawableGuard(renderer, options = {}) {
  installUnreadyDrawGuard(renderer);
  // Production callers opt into the steady-state unwrap (M2): when every program reports ready
  // and the detach latch is clean, hide() swaps the raw renderBufferDirect back in and a later
  // mount/release/hold re-wraps it. Default off so the guard's wrapped contract stays absolute
  // for call sites that never asked for the swap.
  const disarmOnSettle = options.disarmOnSettle === true;
  const leanPassesOn = leanPassesEnabled();
  // The scene each open presented pass was opened for (nested passes restore the outer one). Only
  // the flight world's post routes open a presented pass, so this is what the lean proof keys on.
  const leanSceneStack = [];
  const unreadySceneScratch = new Array(UNREADY_SCENE_CAP);
  const unreadySceneLayerMasks = new Array(UNREADY_SCENE_CAP);
  let unreadySceneCount = 0;
  function hideDrawableForPass(object, wholeBranch = false) {
    if (!object || object.visible !== true) return;
    const layers = object.layers;
    if (!wholeBranch && layers && typeof layers.mask === 'number') {
      if (layers.mask === 0) return;
      unreadySceneScratch[unreadySceneCount] = object;
      unreadySceneLayerMasks[unreadySceneCount++] = layers.mask;
      layers.mask = 0;
    } else {
      unreadySceneScratch[unreadySceneCount] = object;
      unreadySceneLayerMasks[unreadySceneCount++] = null;
      object.visible = false;
    }
  }
  function hidePendingDrawable(object) {
    if (object && !hasPresentedColorDraw(object) && (object.isMesh || object.isSkinnedMesh || object.isPoints
        || object.isLine || object.isSprite || object.isInstancedMesh)) hideDrawableForPass(object);
  }
  // Pending-programs latch: the ONLY producers of hideable drawables are still-linking programs.
  // Poll the program set instead of the scene: while a link is pending the traverse runs (and
  // keeps running until it drains, so a mesh that binds to a mid-link program is still caught);
  // once every program reports ready and the set stops growing, steady-state frames skip both
  // the poll and the scene walk entirely.
  let unreadyProgramsPending = true;
  let unreadyProgramCount = -1;
  let unreadyProgramTail = null;
  // Three reports direct additions and removals, including attach() and clear().
  // Retiring a pool member cannot make its neighbours cold. A fresh scene,
  // device, target or unobserved child-count change still needs one full walk.
  let lastAdmissionTarget, lastAdmissions, mountWatchScene;
  let expectedChildren = 0;
  const unreadyMountedRoots = new Set();
  const UNREADY_PENDING_SWEEP_FRAMES = 30;
  let unreadyPendingSweep = 0;
  function onAdd({ child }) {
    expectedChildren++;
    unreadyMountedRoots.add(child);
  }
  function onRemove({ child }) {
    expectedChildren--;
    unreadyMountedRoots.delete(child);
  }
  function ensureSceneMountWatch(scene) {
    if (scene === mountWatchScene) return;
    mountWatchScene?.removeEventListener?.('childadded', onAdd);
    mountWatchScene?.removeEventListener?.('childremoved', onRemove);
    mountWatchScene = scene;
    unreadyMountedRoots.clear();
    scene.addEventListener?.('childadded', onAdd);
    scene.addEventListener?.('childremoved', onRemove);
  }
  let admissionScene = null;
  let admissionTarget = null;
  let admissionPendingSubjects = null;
  let admissionGl = null;
  // Per-pass verdict memos: authored meshes share materials and programs, so the
  // traverse was paying a props.get + program.isReady() GL query per drawable even
  // though the verdict is identical for every sibling. A material's verdict cannot
  // change mid-pass (isReady only goes false→true asynchronously), so memoizing the
  // same-object verdict for the duration of one walk is exact — keyed by the draw's
  // instancing flags, because one shared material now draws both pooled InstancedMesh
  // buckets and direct leaves in the same pass, and those bind different program
  // variants with independent readiness.
  const unreadyCheckedMaterials = new Map();
  const unreadyHiddenMaterials = new Map();

  function scanPresentedDrawables(root) {
    // Three skips an invisible object's whole subtree. The readiness walk
    // should do the same instead of examining every resident off-camera hull.
    // A mounted root can also sit beneath an invisible scene ancestor.
    for (let node = root; node; node = node.parent) {
      if (node.visible === false) return;
    }
    const traverse = typeof root.traverseVisible === 'function'
      ? root.traverseVisible : root.traverse;
    traverse.call(root, hideOneUnreadySceneDrawable);
  }

  function hideUnreadySceneDrawables(scene, target = renderer?.getRenderTarget?.() ?? null) {
    // The flight table has already settled behind the veil. A newly mounted
    // mesh may still need a material binding, which Three can make against the
    // retained program on this draw. Never veil it for a missing local binding.
    // Keep the separate CPU payload safety check for orientation/context loss.
    if (options.isRevealed?.()) {
      unreadyMountedRoots.clear();
      pendingNestedMountedRoots.length = 0;
      unreadySceneCount = 0;
      const serial = packageDetachSerialNow();
      const orientation = orientationDetachedHoldActive(renderer);
      if (orientation || serial !== renderer.__sfDrawGuardDetachSerial || renderer.__sfDrawGuardDetachPending) {
        renderer.__sfDrawGuardDetachSerial = serial;
        renderer.__sfDrawGuardDetachPending = presentedDetachDrawsArmed(renderer);
      }
      if (orientation || renderer.__sfDrawGuardDetachPending) {
        rearmPresentedDrawGuard(renderer);
        if (orientation) scene.traverseVisible(hideDetachedGeometry);
      } else {
        disarmPresentedDrawGuard(renderer);
        renderer.__sfRawFlightScene = scene;
      }
      return;
    }
    const deviceChanged = renderer?.__sfPipelineAdmissions !== lastAdmissions;
    lastAdmissions = renderer?.__sfPipelineAdmissions;
    const admissionTargetChanged = target !== lastAdmissionTarget || deviceChanged || scene !== mountWatchScene;
    lastAdmissionTarget = target;
    admissionTarget = target;
    if (renderer) {
      renderer.__sfUnreadyDrawGuardDepth = (renderer.__sfUnreadyDrawGuardDepth || 0) + 1;
      renderer.__sfPresentedPass = true;
      if (leanPassesOn) {
        noteLeanPass();
        leanSceneStack.push(renderer.__sfLeanPresentedScene ?? null);
        renderer.__sfLeanPresentedScene = scene ?? null;
      }
    }
    unreadySceneCount = 0;
    // Aspect-flip hold: three uploads attributes inside projectObject, before the
    // draw guard can refuse. Force this walk even when the program set is steady,
    // and hide the released meshes so that upload never sees a zero-length array.
    const orientationHold = orientationDetachedHoldActive(renderer);
    // Detach latch (M2 unwrap safety): a new release, dead attribute records, a dropped
    // residency ledger or an aspect hold can put a presented payload back on the upload path —
    // exactly what the draw-time guard intercepts. While the latch is dirty the wrapper stays
    // on; the armed scan re-verifies pending state on a bounded cadence so a release whose
    // geometry never draws cannot tax every presented frame.
    let detachGuardSettled = true;
    if (disarmOnSettle && renderer) {
      const detachSerial = packageDetachSerialNow();
      if (deviceChanged || orientationHold || detachSerial !== renderer.__sfDrawGuardDetachSerial
          || renderer.__sfDrawGuardDetachPending === true) {
        rearmPresentedDrawGuard(renderer);
        if (deviceChanged || orientationHold || detachSerial !== renderer.__sfDrawGuardDetachScanSerial
            || (renderer.__sfDrawGuardDetachScanIn = Math.max(0, (renderer.__sfDrawGuardDetachScanIn || 0) - 1)) === 0) {
          renderer.__sfDrawGuardDetachScanSerial = detachSerial;
          renderer.__sfDrawGuardDetachPending = presentedDetachDrawsArmed(renderer);
          renderer.__sfDrawGuardDetachScanIn = renderer.__sfDrawGuardDetachPending === true
            ? UNREADY_PENDING_SWEEP_FRAMES : 0;
          if (renderer.__sfDrawGuardDetachPending !== true) {
            renderer.__sfDrawGuardDetachSerial = detachSerial;
          }
        }
      }
      detachGuardSettled = detachSerial === renderer.__sfDrawGuardDetachSerial
        && renderer.__sfDrawGuardDetachPending !== true;
    }
    // Roots whose pipeline compile is still queued have no currentProgram at all on non-KHR
    // drivers. Gate their drawables until admission resolves, but leave their descendant lights
    // visible: hiding a root changes the scene light census and links different program keys.
    // An sfAdmittedOnce root already has linked content worth drawing — a re-admission on it
    // (a late-mounted drawable discovered under it, a live-geometry re-link) must not blank
    // the whole ship for the admission window: the per-material scan below and the
    // renderBufferDirect guard still cover its never-compiled children.
    const pendingSubjects = renderer && renderer.userData
      ? renderer.userData.spacefacePendingPipelineSubjects
      : null;
    const pending = pendingSubjects?.size > 0;
    if (disarmOnSettle && (pending || renderer?.__sfDrawHistogramArmed)) rearmPresentedDrawGuard(renderer);
    if (pendingSubjects && pendingSubjects.size > 0) {
      for (const subject of pendingSubjects) {
        if (subject && subject.visible === true
            && !(subject.userData && (subject.userData.sfAdmittedOnce === true
              || subject.userData.sfFamilyAdmitted === true))) {
          // Prune a cold lightless branch as a unit. A branch with presentation evidence
          // keeps each prior color draw reachable while its cold leaves wait for admission.
          if (subject.hasLightsOrLod?.() === false && subject.__sfPresentedOnce !== true
              && !hasPresentedColorDraw(subject)) hideDrawableForPass(subject, true);
          else if (typeof subject.traverseVisible === 'function') subject.traverseVisible(hidePendingDrawable);
          else hidePendingDrawable(subject);
        }
      }
    }
    const props = renderer && renderer.properties;
    if (!scene || typeof scene.traverse !== 'function' || !props || typeof props.get !== 'function') {
      return;
    }
    unreadyCheckedMaterials.clear();
    unreadyHiddenMaterials.clear();
    admissionGl = renderer && typeof renderer.getContext === 'function'
      ? renderer.getContext() : null;
    const programs = renderer.info && renderer.info.programs;
    if (!Array.isArray(programs)) {
      admissionScene = scene;
      admissionPendingSubjects = pendingSubjects;
      scanPresentedDrawables(scene);
      admissionScene = null;
      admissionPendingSubjects = null;
      admissionGl = null;
      return;
    }
    ensureSceneMountWatch(scene);
    // Fold nested-mount records into the drain only when their ancestor chain reaches this
    // scene — a mount recorded for another graph or detached before the pass stays out.
    if (pendingNestedMountedRoots.length) {
      for (const root of pendingNestedMountedRoots) {
        let top = root;
        while (top && top.parent) top = top.parent;
        if (top === scene) unreadyMountedRoots.add(root);
      }
      pendingNestedMountedRoots.length = 0;
    }
    const childCount = scene.children?.length ?? 0;
    const sceneSetChanged = expectedChildren !== childCount;
    expectedChildren = childCount;
    // length+tail catches every mutation: acquireProgram pushes at the tail, releaseProgram
    // swap-removes (tail moves into the gap). Same length + same tail ⇒ the set is unchanged.
    // A grew-without-drain change means a mount path bypassed scene.add — failsafe below.
    const unchanged = !deviceChanged && unreadyProgramsPending !== true && programs.length === unreadyProgramCount
      && programs[programs.length - 1] === unreadyProgramTail;
    unreadyProgramsPending = false;
    unreadyProgramCount = programs.length;
    unreadyProgramTail = programs[programs.length - 1] || null;
    for (let i = 0; !unchanged && i < programs.length; i++) {
      const program = programs[i];
      if (!program || typeof program.isReady !== 'function') continue;
      if (programWrapperDead(admissionGl, program)) continue;
      let ready = true;
      try { ready = programReadyForDraw(program); } catch (_) { ready = false; }
      if (!ready) { unreadyProgramsPending = true; break; }
    }
    if (!admissionTargetChanged && !orientationHold && detachGuardSettled && !unreadyProgramsPending && (unchanged || !pending)
      && !sceneSetChanged && unreadyMountedRoots.size === 0) {
      // Unwrap BEFORE the draw. Unwrapping on restore only meant every
      // submitted draw still ran the full readiness pass.
      if (disarmOnSettle && !pending && renderer?.__sfUnreadyDrawGuardDepth === 1 && !renderer.__sfDrawHistogramArmed) {
        disarmPresentedDrawGuard(renderer);
      }
      return;
    }
    // Not settled this pass — the draw-time wrapper must be on before this frame's draws.
    if (disarmOnSettle) rearmPresentedDrawGuard(renderer);
    unreadyCheckedMaterials.clear();
    unreadyHiddenMaterials.clear();
    admissionScene = scene;
    admissionPendingSubjects = pendingSubjects;
    // Drain before traversal. A mount during admission belongs to the next pass.
    const drainRoots = unreadyMountedRoots.size ? Array.from(unreadyMountedRoots) : null;
    unreadyMountedRoots.clear();
    const pendingOnlyWindow = unreadyProgramsPending !== true
      && pendingSubjects && pendingSubjects.size > 0;
    // The pending-PROGRAM latch shares the pending-subject window's scoped
    // contract: per-frame work stays O(pendingSubjects ∪ instrumented mounts)
    // and the 30-frame full sweep remains the failsafe for binds no mount path
    // instrumented (a material swap on a live mounted mesh waits at most one
    // sweep window — the draw-time renderBufferDirect guard already refuses
    // on-glass links for stamped materials in the meantime).
    const scopedPendingWindow = pendingOnlyWindow || unreadyProgramsPending === true;
    if (admissionTargetChanged || orientationHold || !detachGuardSettled
        || sceneSetChanged
        || (!scopedPendingWindow && !drainRoots)) {
      // Uninstrumented growth with nothing queued, or no pending latch at all:
      // any existing drawable could hold the unready program — full traverse.
      unreadyPendingSweep = 0;
      scanPresentedDrawables(scene);
    } else if (scopedPendingWindow) {
      // The pending latch already gates those roots' drawables; the scoped scan still catches
      // interior mounts inside them and inside the instrumented drain, and the
      // periodic sweep below keeps the uninstrumented-mount failsafe bounded.
      unreadyPendingSweep = (unreadyPendingSweep + 1) % UNREADY_PENDING_SWEEP_FRAMES;
      if (unreadyPendingSweep === 0) {
        scanPresentedDrawables(scene);
      } else {
        if (pendingSubjects) {
          for (const subject of pendingSubjects) {
            if (subject && typeof subject.traverse === 'function') {
              scanPresentedDrawables(subject);
            }
          }
        }
        if (drainRoots) {
          for (const root of drainRoots) {
            if (root && typeof root.traverse === 'function') scanPresentedDrawables(root);
          }
        }
      }
    } else {
      for (let i = 0; i < drainRoots.length; i++) {
        if (drainRoots[i] && typeof drainRoots[i].traverse === 'function') {
          scanPresentedDrawables(drainRoots[i]);
        }
      }
    }
    admissionScene = null;
    admissionPendingSubjects = null;
    admissionGl = null;
  }

  function hideDetachedGeometry(object) {
    const pending = detachedGeometryUploadPending(object.geometry, renderer);
    if (orientationHoldHidesDrawable(renderer, object) || pending) {
      if (pending) queuePresentedDetachRehydrate(renderer, { geometry: object.geometry, material: object.material });
      hideDrawableForPass(object);
      return true;
    }
    return false;
  }

  function hideOneUnreadySceneDrawable(object) {
    if (!object || object.visible !== true) return;
    if (object.layers && object.layers.mask === 0) return;
    if (!(object.isMesh || object.isSkinnedMesh || object.isPoints
        || object.isLine || object.isSprite || object.isInstancedMesh)) {
      return;
    }
    if (object.isInstancedMesh && !(Number(object.count) > 0)) return;
    if (hideDetachedGeometry(object)) return;
    // Keep the ordinary readiness walk bounded. Orientation holds must journal every released
    // drawable first, though, so a large detached package cannot leave the tail visible long
    // enough for Three to upload its empty attributes before the draw guard runs.
    if (unreadySceneCount >= UNREADY_SCENE_CAP) return;
    // Let the draw guard decide shader readiness per group on the bound target. A whole-mesh
    // mask here would discard valid handbacks and bypass the measured retry deadline.
    if (hasPresentedColorDraw(object)) return;
    const props = renderer.properties;
    const list = object.material;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        if (hideIfProgramUnready(object, list[i], props)) return;
      }
      return;
    }
    hideIfProgramUnready(object, list, props);
  }

  function hideIfProgramUnready(object, material, props) {
    if (!material || unreadySceneCount >= UNREADY_SCENE_CAP) return false;
    const wanted = instancingFlags(object);
    if (unreadyCheckedMaterials.get(material) === wanted) return false;
    if (unreadyHiddenMaterials.get(material) === wanted) {
      hideDrawableForPass(object);
      return true;
    }
    let rec = null;
    try {
      rec = props.get(material);
    } catch (_) {
      return false;
    }
    // The draw guard binds the object's instancing variant, not necessarily the
    // last-bound currentProgram — evaluate the exact wrapper the draw will, or
    // the walk passes a bucket whose non-instanced variant is current while the
    // guard then refuses the instanced draw (the family flaps hidden-ready
    // while its missing variant links, 2026-10-18 asteroid-appear probe).
    const variant = (rec && rec.currentProgram)
      ? linkedDrawProgramVariant(renderer, rec, material, object, admissionTarget)
      : null;
    // Never compiled, or the variant this draw needs is not linked yet: drawing
    // would link the driver program inside this presented pass. Hide the
    // drawable and route its scene root through the pipeline admission lane;
    // the pending latch keeps it hidden until compile + residency settle. The
    // material stamp dedupes re-queues across sibling meshes and successive
    // scans while one admission is in flight.
    if (!variant || programWrapperDead(admissionGl, variant)) {
      // Hidden draws never reach the submit path that retires stale aliases.
      if (variant) renderer.sfAbandonDeadProgram?.(variant);
      let root = object;
      while (admissionScene && root.parent && root.parent !== admissionScene) root = root.parent;
      if (!admissionPendingSubjects?.has(root)) queueDrawProgramAdmission(renderer, root, material);
      unreadyHiddenMaterials.set(material, wanted);
      hideDrawableForPass(object);
      return true;
    }
    if (typeof variant.isReady !== 'function') {
      unreadyCheckedMaterials.set(material, wanted);
      return false;
    }
    let ready = true;
    try { ready = programReadyForDraw(variant); } catch (_) { ready = false; }
    if (ready) {
      unreadyCheckedMaterials.set(material, wanted);
      return false;
    }
    unreadyHiddenMaterials.set(material, wanted);
    hideDrawableForPass(object);
    return true;
  }

  function restoreUnreadySceneDrawables() {
    admissionTarget = null;
    if (renderer) {
      renderer.__sfRawFlightScene = null;
      renderer.__sfUnreadyDrawGuardDepth = Math.max(0, (renderer.__sfUnreadyDrawGuardDepth || 0) - 1);
      if (renderer.__sfUnreadyDrawGuardDepth === 0) renderer.__sfPresentedPass = false;
      if (leanPassesOn && leanSceneStack.length) renderer.__sfLeanPresentedScene = leanSceneStack.pop();
    }
    // Keep the temporary visibility record only while the opt-in draw histogram will consume it.
    // Unarmed readiness passes must not retain drawable roots across frames.
    const recordHiddenDrawables = renderer?.__sfDrawHistogramArmed === true;
    let hiddenLog = recordHiddenDrawables ? renderer.__sfLastHiddenDrawables : null;
    for (let i = 0; i < unreadySceneCount; i++) {
      const object = unreadySceneScratch[i];
      if (object && unreadySceneLayerMasks[i] !== null && object.layers) {
        object.layers.mask = unreadySceneLayerMasks[i];
      } else if (object) object.visible = true;
      if (object && recordHiddenDrawables) {
        hiddenLog ||= (renderer.__sfLastHiddenDrawables = new Set());
        if (hiddenLog.size < 4096) hiddenLog.add(object);
      }
      unreadySceneScratch[i] = null;
      unreadySceneLayerMasks[i] = null;
    }
    if (!recordHiddenDrawables && renderer) {
      renderer.__sfLastHiddenDrawables?.clear?.();
      renderer.__sfLastHiddenDrawables = null;
    }
    unreadySceneCount = 0;
  }

  return {
    renderer,
    hide: hideUnreadySceneDrawables,
    restore: restoreUnreadySceneDrawables,
  };
}
