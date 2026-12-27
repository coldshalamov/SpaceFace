import { armAdmissionShadows } from './shadowAdmission.js';
import {
  bindOpeningEnvironment, captureGpuResidencyPass, collectAdmissionUnitsPaced,
  createSpeculativeQueue, prepareStartupGpuResidency, retryPendingExactTouch, yieldToBrowser,
} from './residencyManager.js';
import { syncVisiblePointLightBudget } from './precompile.js';
import {
  assertMobileOpeningGraphicsHealthy,
  captureDeferredArrival,
  createSlicedYield,
  openingFailureIsRetryable,
  prepareFlightPrograms,
  raceDeadline,
  recordOpeningCookStep,
  registerPostOpeningPipelineGate,
} from './pipelineReadiness.js';
import { openingAdmissionSubjects } from './runtime/openingAdmissionPlanning.js';
import { openingResourceRosterFor } from './openingAdmission.js';
import { openingPlanIsCurrent, openingTouchDrawables } from './openingSubmissionPlan.js';
import { assertCompleteAppearanceAdmission } from './appearanceAdmissionReceipt.js';
import {
  isMobileRenderContext,
  shouldAwaitOpeningGpuCook,
} from './renderCapabilityProfile.js';
import {
  survivalRunHoldsArena,
} from './runtime/residencyAdmissionQueries.js';
import {
  bootLedger,
  getLoadRequirement,
  getLoadSession,
} from '../core/loadSession.js';
import {
  asteroidFirstFlightCookKey,
  collectFirstFlightCookEntitiesSteps,
  collectPreparedAuthoredCompileRoots,
} from './partsLibrary.js';
import {
  OPENING_LOAD_LIMITS,
  openingLoadPolicy,
} from './openingLoadPolicy.js';
import { crowdProgramLayoutSteps } from './instanceLayer/bodyArchetypes.js';
import {
  collectAsteroidInstancePoolRoots,
  registerAsteroidBaseLeaf,
  reserveAsteroidInstanceCapacity,
  warmAsteroidInstanceKeys,
  warmAsteroidInstanceVariants,
} from './instanceLayer/instanceLayer.js';
import {
  asteroidLeafResources,
  asteroidPoolCensusKeys,
  asteroidPoolWarmResources,
} from './visualFactory.js';
import {
  GOVERNOR_RESIDENCY_BYTE_CEILING,
} from './resourceGovernor.js';
import { FOUNDRY_BANK_IDS } from '../data/foundryArenaPlan.js';
import { FOUNDRY_ARENA_ID, roomSolidId } from '../data/swarmArenaLayout.js';
import { swarmCourseFor } from '../data/swarmCourse.js';

// The hall's static rows are already in the scene. Seat its bank foundations
// before upload from the actual physics poses (including pilot clearance).
// installBanks latches a wave, so never give it a partial worker publication.
export function prepareFoundryOpening(state, set) {
  const run = state.run;
  if (!set || run?.ruleset !== 'swarm' || run.arenaId !== FOUNDRY_ARENA_ID) return false;
  const course = swarmCourseFor(run.wave, run.arenaId);
  if (!course || !state.entityList) return false;
  const pending = new Set(FOUNDRY_BANK_IDS.map(id => roomSolidId(course.round, id)));
  for (const body of state.entityList) {
    if (body?.alive === false || body?.data?.roomKind !== 'plate' || !body.pos) continue;
    pending.delete(body.data.roomSolidId);
    if (!pending.size) return set.installBanks(state.entityList, course.round);
  }
  return false;
}

// Each collector keeps its own traversal cursor. Use the cook's existing
// slice clock across collectors, and retire partial layouts on supersession.
async function collectSteps(steps, pace, active) {
  try {
    while (active()) {
      const step = steps.next();
      if (step.done) return step.value;
      await pace();
    }
  } finally {
    steps.return();
  }
}

// An authored boundary can publish while the driver is linking, uploading
// or staging depth. Run just the changed owners through the same preparation
// before crediting the sector, up to two follow-up batches.
export async function prepareOpeningDrawBatches(frame, table, uploads, {
  prepare, pace, active, extraRoots, environment,
}) {
  let first;
  for (let round = 0; ; round++) {
    if (!active() || !frame?.current()) return null;
    let visited = 0;
    for (const draw of table) {
      bindOpeningEnvironment(draw, environment());
      if (++visited % 256 === 0) { await pace(); if (!active()) return null; }
    }
    const result = await prepare(table, uploads, round === 0);
    if (!active() || !frame.current()) return null;
    first ??= result;
    const changed = frame.changedRoots();
    // A live world keeps mounting (spawns, streamed rocks). After two
    // follow-up batches the remaining arrivals take their ordinary on-use
    // admission; a busy sector must never turn into a failed launch.
    if (!changed.size || round >= 2) return first;
    const next = await collectSteps(frame.refreshSteps(extraRoots), pace, active);
    if (!active() || !next?.current()) return null;
    // Include mounts which arrived during the paced refresh itself.
    for (const root of frame.changedRoots()) changed.add(root);
    frame = next;
    table = uploads = frame.select(changed);
  }
}

// Linking a dormant WebGL program doesn't necessarily submit its native
// pipeline. The first shot used to pay that cost inside an ANGLE flush.
// An opted-in, zero-filled instance has no visible pixels. Lend it only
// during the synchronous draw. No emitter, clocks or live counts advance.
export function primeEmptyEventSurface(draw, touch) {
  const geometry = draw?.geometry;
  if (!draw?.userData?.spacefaceOpeningPrimeEmpty || !geometry?.isInstancedBufferGeometry
      || geometry.instanceCount !== 0 || draw.visible) return;
  geometry.instanceCount = 1;
  try {
    return touch([draw], null, { scissorForWarmup: true });
  } finally {
    geometry.instanceCount = 0;
  }
}

// GPU preparation belongs to the active LoadSession. Actor construction and
// camera choice stay with the renderer. A cook retains no copies of the world.
export function createFlightCook(owner, {
  state, renderer, scene, cam, captureLiveSectorCookStale,
  rendererGenerationIsActive, resolveWorldPresentationEntity,
  touchExactTargetSubjects, mintTouchDrawableSession, warmOpeningShadowPipelines,
  createOpeningSpecimenCohort,
  // Test seam only (production passes nothing): the GPU-residency pass capture.
  captureGpuPass = captureGpuResidencyPass,
}) {
  // LOAD-16: optional pooled dressing warms on this bounded lane; it never gates the
  // arrival requirement and its failures never fail the required picture.
  // A drain can still be awaiting a GPU slice when a new attempt enqueues.
  // Never let that old drain consume the next attempt's unsubmitted entries.
  let speculative = createSpeculativeQueue();
  let queueAttempt = null;
  const run = async (roots, { isActive, upload, leavesOnly, yieldToMain, bodies, gpuPass, openingCook }) => {
    let crowd, restore;
    try {
      if (bodies?.length) {
        crowd = await collectSteps(crowdProgramLayoutSteps(bodies, {
          foundry: state.run?.arenaId === FOUNDRY_ARENA_ID ? owner._foundrySet : null,
          lease: owner._crowdDraw?.surfaceLease,
        }), yieldToMain, isActive);
        if (!isActive()) return { skipped: true, reason: 'superseded' };
      }
      restore = armAdmissionShadows({
        renderer, light: owner._shadowDepthLight(), enabled: owner._shadowDepthEnabled(),
      });
      syncVisiblePointLightBudget(scene, state.settings?.video);
      const layouts = roots.concat(crowd?.draws || []);
      return await prepareFlightPrograms(renderer, owner._renderGraph.sceneTarget, cam.obj, scene, layouts,
        { isActive, upload, leavesOnly, yieldToMain, gpuPass, openingCook });
    } finally {
      crowd?.dispose();
      restore?.();
    }
  };

  // Prepare the exact draw set on the real colour target. Bind only the
  // difference from the current context's receipts. A linked program is
  // never accepted as a receipt for a draw or a geometry upload.
  async function submitInner(plan, options = {}) {
    // B3: exact-owner validation is FIRST — before GPU-pass capture, active
    // checks, plan validation or subject construction. On a strict route a
    // missing originating requirement is never cured by a current lookup:
    // strict evidence requires the captured owner object itself.
    {
      const sessionAtEntry = getLoadSession(owner);
      const currentAtEntry = getLoadRequirement(sessionAtEntry);
      // B3: a captured originating SESSION must still be the live session —
      // the same requirement object rebound elsewhere is a stale attempt.
      if (options.originatingSession && options.originatingSession !== sessionAtEntry) {
        throw Object.assign(new Error('opening submission owner became inactive'),
          { code: 'OPENING_EXACT_OWNER_INACTIVE' });
      }
      if (options.originatingRequirement) {
        if (options.originatingRequirement !== currentAtEntry) {
          throw Object.assign(new Error('opening submission owner became inactive'),
            { code: 'OPENING_EXACT_OWNER_INACTIVE' });
        }
      } else if (options.strict === true) {
        throw Object.assign(new Error('strict opening submission has no originating requirement'),
          { code: 'OPENING_EXACT_OWNER_INACTIVE' });
      }
    }
    const stale = captureLiveSectorCookStale();
    const gpuPass = captureGpuPass(renderer);
    const active = () => rendererGenerationIsActive() && gpuPass?.current() !== false
      && !stale() && options.isActive?.() !== false;
    const assertActive = () => {
      // B3: the code is the contract — the wrapper's retry owner classifies on
      // it, so an inactive owner must never arrive as a plain terminal Error.
      if (!active()) throw Object.assign(new Error('opening submission owner became inactive'),
        { code: 'OPENING_EXACT_OWNER_INACTIVE' });
    };
    assertActive();
    if (!plan?.complete || !plan.firstPlayablePipelineSet?.complete) {
      throw Object.assign(new Error('Opening submission plan is incomplete; refusing first-playable admission'),
        { code: 'OPENING_PLAN_INCOMPLETE' });
    }
    const admitted = new Set(plan.firstPlayablePipelineSet.openingProgramKeys.map(row => row.key));
    const covered = new Set();
    for (const row of plan.programCompileSubjects) {
      const key = row.programSubjectKey || row.openingProgramSubjectKey || row.programKey || row.customProgramKey;
      if (!key || !admitted.has(key)) throw new Error('Opening pipeline set omitted exact draw leaf ' + row.leafId);
      covered.add(row.leafId);
    }
    const subjects = plan.drawLeaves.map((leaf, index) => {
      if (!covered.has(leaf.id)) throw new Error('Opening pipeline set omitted exact draw leaf ' + leaf.id);
      const draw = plan.compileSubjects[index];
      if (!draw) throw new Error('Opening submission leaf has no live subject: ' + leaf.id);
      return draw;
    });
    const live = new Set(subjects);
    const leafIdByDraw = new Map(subjects.map((draw, index) => [draw, plan.drawLeaves[index].id]));
    const pooled = (plan.pooledResourceSubjects || []).filter(draw => draw && !live.has(draw));
    const touchDrawables = openingTouchDrawables(plan);
    if (!touchDrawables && owner._envMap) {
      for (const draw of openingAdmissionSubjects(subjects, pooled, scene, {
        mobileFirstPicture: isMobileRenderContext() && !survivalRunHoldsArena(state),
      })) bindOpeningEnvironment(draw, owner._envMap);
    }
    const pace = createSlicedYield(yieldToBrowser, { sliceMs: 6 });
    const loadSession = getLoadSession(owner);
    // B3 (mobile chain): a producer-supplied originating requirement is
    // VALIDATED by identity against the session's current requirement before
    // any work — a stale helper's drain can neither mutate nor fail its
    // successor's requirement.
    let requirement = getLoadRequirement(loadSession);
    if (options.originatingRequirement) {
      if (options.originatingRequirement !== requirement) {
        throw Object.assign(new Error('opening submission owner became inactive'),
          { code: 'OPENING_EXACT_OWNER_INACTIVE' });
      }
      requirement = options.originatingRequirement;
    }
    // B3: publish this attempt's requirement to the caller's holder BEFORE any
    // work, so its failure attribution never needs a late current lookup.
    if (options.requirementHolder) options.requirementHolder.requirement = requirement;
    // B3/B4: attempt identity revalidation at every yield boundary — the
    // requirement must still belong to THIS submission's session. A
    // rebind during any await makes this attempt stale before it can
    // invalidate, subscribe, or complete in the successor's name.
    const assertAttempt = () => {
      if (!requirement) return;
      if (requirement.snapshot?.()?.ownerSession !== loadSession
        || getLoadRequirement(loadSession) !== requirement) {
        throw Object.assign(new Error('opening submission owner became inactive'),
          { code: 'OPENING_EXACT_OWNER_INACTIVE' });
      }
    };
    // B6: a fitting change detected below invalidates previously completed
    // receipts on THIS requirement before the attempt throws.
    const invalidateFit = () => {
      try { requirement?.invalidateReceipts?.(); } catch (_) { /* metering only */ }
    };
    const assertFittedPlan = () => {
      assertAttempt();
      if (openingPlanIsCurrent(plan)) return;
      invalidateFit();
      throw Object.assign(new Error('Opening attachment changed during admission'),
        { code: 'OPENING_PLAN_INCOMPLETE' });
    };
    assertFittedPlan();
    const arrival = requirement && captureDeferredArrival(state, loadSession, requirement);
    const receiptEpoch = state.contextRestoreSeq ?? null;
    const lives = new Map();
    const delta = [];
    const cold = [];
    let visited = 0;
    const enumerationStarted = performance.now();
    bootLedger.begin('root-enumeration');
    try {
      for (const draw of subjects) {
        if (++visited % 128 === 0) { await pace(); assertActive(); }
        if (gpuPass) {
          const life = gpuPass.life(draw);
          lives.set(draw, life);
          // LOAD-21: a leaf already attached under this pass (device epoch,
          // pass, target) holds a verified receipt — retry and door swap join
          // it instead of touching every subject again. The reconcile loop
          // below credits its unit; only unattached leaves enter the delta.
          // A refit leaf fails attached()'s life/input check and re-enters.
          if (gpuPass.attached(draw)) continue;
          if (!gpuPass.uploaded(draw)) cold.push(draw);
        }
        delta.push(draw);
      }
    } finally {
      bootLedger.end('root-enumeration');
    }
    const enumerationMs = Math.max(0, performance.now() - enumerationStarted);
    // LOAD-16/I1: pooled dressing is speculative — EXCEPT immediate first-use
    // pooled subjects, whose first draw lands on the opening picture itself:
    // those compile as required work here. The rest warms on the bounded lane;
    // its failure or deferral never gates or fails the required picture.
    // LOAD-21: pooled dressing whose exact layout row is already linked and
    // uploaded under this pass joins that receipt on every route — retry and
    // door swap never re-warm it. ready() implies attached() proof strength
    // (linked row + uploaded buffer + resident buffers) minus the leaf stamp.
    const pooledPending = pooled.filter(draw => !(gpuPass && gpuPass.ready(draw)));
    const immediatePooled = pooledPending.filter(draw => draw?.userData?.spacefaceOpeningImmediateFirstUse === true);
    const speculativePooled = pooledPending.filter(draw => draw?.userData?.spacefaceOpeningImmediateFirstUse !== true);
    if (immediatePooled.length) {
      const uploadImmediate = () => prepareStartupGpuResidency(renderer, immediatePooled, {
        gpuPass, leavesOnly: true, includeEmpty: true, isActive: active, yieldToMain: pace,
      });
      await run(immediatePooled, { isActive: active, leavesOnly: true, yieldToMain: pace,
        bodies: immediatePooled, gpuPass, upload: uploadImmediate });
      assertActive();
    }
    if (state.mode === 'loading') {
      for (const draw of pooled) {
        if (!draw.userData?.spacefaceOpeningPrimeEmpty) continue;
        const warm = primeEmptyEventSurface(draw, touchExactTargetSubjects);
        if (warm) {
          await warm;
          assertActive();
          assertAttempt();
        }
      }
    }
    if (speculativePooled.length && arrival && requirement.isCurrent()
        && requirement.deferredActive(arrival.attempt) && requirement.matchesKey(arrival.key)
        && !requirement.deferredStarted('speculative')) {
      if (queueAttempt !== arrival.attempt) {
        speculative = createSpeculativeQueue();
        queueAttempt = arrival.attempt;
      }
      const queue = speculative;
      const drop = () => queue.releaseOwner(loadSession);
      const warmActive = () => arrival.current() && !owner._contextLost && !stale()
        && rendererGenerationIsActive() && gpuPass?.current() !== false
        && requirement.deferredActive(arrival.attempt);
      queue.enqueue(loadSession, speculativePooled, async (drawsToWarm) => {
        if (!warmActive()) return;
        const uploadPooled = () => prepareStartupGpuResidency(renderer, drawsToWarm, {
          gpuPass, leavesOnly: true, includeEmpty: true, isActive: warmActive, yieldToMain: pace,
        });
        await run(drawsToWarm, { isActive: warmActive, leavesOnly: true, yieldToMain: pace,
          bodies: drawsToWarm, gpuPass, upload: uploadPooled });
      });
      requirement.armDeferredRelease(loadSession, arrival.key, 'speculative',
        () => { void queue.drain(); }, drop, warmActive);
    }
    // Reconcile already-attached required leaves before enqueueing any touch work: their GPU
    // proof already exists in this context, so no completion is owed a second time.
    if (requirement && gpuPass) {
      for (const draw of subjects) {
        if (gpuPass.attached(draw)) {
          requirement.completeUnit(`leaf:${leafIdByDraw.get(draw)}`, { contextEpoch: receiptEpoch });
        }
      }
    }
    const units = await collectAdmissionUnitsPaced(delta, pace);
    assertActive();
    assertAttempt();
    // Binding dedupes material layouts, and upload dedupes buffers. Neither
    // permits omission of a different occupant's physical draw on a material
    // match alone — LOAD-21 shares only an exact layout-row receipt (linked
    // program + uploaded buffer under this pass/target/device), and the first
    // leaf of every row still draws for real below.
    const draws = [...new Set(delta)];
    const result = { skipped: !draws.length, touched: 0, issued: 0 };
    let receipt;
    let uploadMs = 0;
    let compileMs = 0;
    if (draws.length) {
      const upload = cold.length ? () => {
        const startedAt = performance.now();
        bootLedger.begin('texture-upload');
        return Promise.resolve(prepareStartupGpuResidency(renderer, cold, {
          gpuPass, leavesOnly: true, includeEmpty: true, isActive: active, yieldToMain: pace,
        })).finally(() => {
          bootLedger.end('texture-upload');
          uploadMs += Math.max(0, performance.now() - startedAt);
        });
      } : undefined;
      const compileStarted = performance.now();
      bootLedger.begin('shader-compile');
      try {
        receipt = await run(draws, { isActive: active, leavesOnly: true, yieldToMain: pace,
          bodies: draws, gpuPass, upload });
      } finally {
        bootLedger.end('shader-compile');
        compileMs = Math.max(0, performance.now() - compileStarted - uploadMs);
      }
      assertActive();
      if (upload) assertCompleteAppearanceAdmission(receipt.buffers);
      result.issued = receipt.issued;
      const session = await mintTouchDrawableSession(scene, touchDrawables);
      // B3: the drawable-session await is a yield — revalidate THIS
      // attempt's identity before any fitted-life work, invalidation or
      // subscription in the new session's name.
      assertAttempt();
      // LOAD-21: touch one representative per exact layout row (geometry
      // content, materials, program layout under this pass/target/device).
      // A sibling joins the row's verified receipt — linked program plus its
      // own uploaded buffer, proven by attach() — and completes its unit the
      // same way the reconcile loop credits attached leaves, instead of a
      // second physical draw. The first leaf of every row always touches, a
      // sibling whose representative did not draw or whose receipt attach
      // fails falls back to its own touch next round, and a failed variant
      // never attaches: ready() is false until its fallback row links.
      // Layout identity belongs to this submission, not a particular 16-leaf slice.
      // Keep only successful rows across yields. A missed attachment gets a real draw.
      const touchedRows = new Set();
      let cursor = 0, retry = [];
      while (cursor < draws.length || retry.length) {
        assertAttempt();
        const slice = retry;
        retry = [];
        while (slice.length < 16 && cursor < draws.length) slice.push(draws[cursor++]);
        if (gpuPass && slice.some(draw => !lives.get(draw).current())) {
          invalidateFit();
          throw new Error('Opening fitting changed');
        }
        const representatives = [];
        const siblings = [];
        const pendingRows = new Set();
        if (gpuPass) {
          for (const draw of slice) {
            const row = gpuPass.entry(draw)?.row;
            if (row && touchedRows.has(row) && gpuPass.attach(draw, lives.get(draw))) {
              requirement?.completeUnit(`leaf:${leafIdByDraw.get(draw)}`, { contextEpoch: receiptEpoch });
              continue;
            }
            if (row && pendingRows.has(row)) {
              siblings.push(draw);
              continue;
            }
            if (row) pendingRows.add(row);
            representatives.push(draw);
          }
        } else representatives.push(...slice);
        if (!representatives.length) {
          await pace();
          assertAttempt();
          continue;
        }
        // Subscribe BEFORE enqueueing the touch work (B3): the deferred promise
        // is adopted by the real touch below, so no completion or rejection can
        // land before its subscription exists. A retryable rejection stays with
        // the retry owner instead of terminally failing the unit here.
        // A representative the touch EXCLUDED (settled: it draws nothing in
        // this pass — invisible instances/material, hidden fallback) owes
        // no draw proof either: its unit settles on the exclusion verdict.
        // Before this, drawn-or-nothing acceptance left such leaves pending
        // forever while the submission reported success (gate2 hand-over).
        let settleTouch;
        const touchPromise = new Promise((resolve) => { settleTouch = resolve; });
        if (requirement) {
          for (const draw of representatives) {
            requirement.subscribeUnit(`leaf:${leafIdByDraw.get(draw)}`, touchPromise, {
              accept: (value) => (Array.isArray(value?.drawnLeafIds) && value.drawnLeafIds.includes(draw.uuid))
                || (Array.isArray(value?.excludedLeafIds) && value.excludedLeafIds.includes(draw.uuid)),
              receipt: () => ({ contextEpoch: receiptEpoch }),
              isRetryable: openingFailureIsRetryable,
              originatingSession: loadSession,
            });
          }
        }
        const touchWork = retryPendingExactTouch(
          () => touchExactTargetSubjects(representatives, session, { scissorForWarmup: true }),
          { renderer, isActive: active },
        );
        settleTouch(touchWork);
        const touch = await touchWork;
        assertActive();
        if (touch?.contextLost || touch?.incomplete || (touch?.skipped && !touch.excluded)) {
          const error = new Error('opening GPU admission touch skipped: ' + touch.reason);
          // B3: preserve the touch's own classification across this boundary.
          if (touch.code) error.code = touch.code;
          else if (touch.readinessTimedOut) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
          else if (touch.contextLost) error.code = 'GPU_CONTEXT_LOST';
          throw error;
        }
        if (gpuPass) {
          const drawn = new Set(touch.drawnLeafIds);
          if (!drawn.size && !touch.excluded) throw new Error('Opening touch did not submit a color draw');
          for (const draw of representatives) {
            if (!drawn.has(draw.uuid)) continue;
            if (!gpuPass.attach(draw, lives.get(draw))) {
              invalidateFit();
              throw new Error('Opening draw lost its fitted GPU residency: ' + draw.uuid);
            }
            const row = gpuPass.entry(draw)?.row;
            if (row) touchedRows.add(row);
          }
        }
        result.touched += touch.drawnLeafIds?.length || 0;
        if (siblings.length) {
          assertAttempt();
          for (const draw of siblings) {
            if (touchedRows.has(gpuPass.entry(draw)?.row) && gpuPass.attach(draw, lives.get(draw))) {
              requirement?.completeUnit(`leaf:${leafIdByDraw.get(draw)}`, { contextEpoch: receiptEpoch });
            } else retry.push(draw);
          }
        }
        await pace();
        assertAttempt();
      }
    }
    const shadowStarted = performance.now();
    bootLedger.begin('shadow-warm');
    let shadowResult;
    try {
      // I1/B4: required shadow warming covers the live required subjects only.
      // Pooled subjects are speculative (or required-compiled above) and never
      // gate this wait.
      shadowResult = await warmOpeningShadowPipelines(subjects);
    } finally {
      bootLedger.end('shadow-warm');
    }
    const shadowMs = Math.max(0, performance.now() - shadowStarted);
    assertActive();
    assertFittedPlan();
    for (const life of lives.values()) {
      if (!life.current()) {
        invalidateFit();
        throw new Error('Opening fitting changed');
      }
    }
    getLoadSession(owner).picture.shadowAdmission = shadowResult;
    owner._firstPresentGpuReady = true;
    if (requirement) {
      requirement.completeUnit('shadow', { contextEpoch: receiptEpoch });
      // B4: this producer no longer publishes attachment/GPU readiness. The one
      // authority is pipelineReadiness's outer path, which publishes them only
      // after every required gate (program compile, residency, post-opening
      // pipelines, fatal hard gates, pending drain) has settled.
      requirement.setStage('residency');
    }
    const programTable = Object.freeze({ table: receipt?.table || 0, issued: result.issued,
      incomplete: 0, skipped: result.skipped });
    recordOpeningCookStep(state.render, 'exact.units', performance.now(), 'resolved', {
      requiredLeaves: subjects.length, pooledLeaves: pooled.length, deltaLeaves: delta.length,
      materials: units.materialCount, geometries: units.geometryCount,
      enumerationMs: Math.round(enumerationMs), uploadMs: Math.round(uploadMs),
      compileMs: Math.round(compileMs), shadowMs: Math.round(shadowMs),
    });
    return { schema: plan.schema, programTable, drawLeaves: subjects.length,
      materials: units.materialCount, geometries: units.geometryCount, result, shadowResult };
  }

  // LOAD-16: a failed required submission verdicts the requirement `retry` at this stage;
  // a superseded launch's requirement is already cancelled and ignores the failure. A
  // retryable failure (inactive owner, lost context) does not verdict here: the single-owner
  // wrapper's automatic second attempt runs under this same requirement (blocker 2).
  async function submit(plan, options = {}) {
    // B3: bind the failure to the EXACT attempt's requirement — captured at
    // entry and published by submitInner before any work. No late
    // current-requirement lookup anywhere on this path.
    const holder = {
      // B3: strict routes never adopt a looked-up requirement as their own.
      requirement: options.strict === true
        ? (options.originatingRequirement || null)
        : (options.originatingRequirement || getLoadRequirement(getLoadSession(owner))),
    };
    // B3/B4: this submission's originating SESSION, captured at entry. A
    // requirement rebound onto a successor session during the async work
    // must never receive this abandoned attempt's verdict.
    const entrySession = options.originatingSession || getLoadSession(owner);
    try {
      return await submitInner(plan, { ...options, requirementHolder: holder });
    } catch (error) {
      try {
        const requirement = holder.requirement;
        if (requirement && requirement.snapshot?.()?.ownerSession === entrySession
          && getLoadRequirement(entrySession) === requirement
          && requirement.isCurrent() && !openingFailureIsRetryable(error)) {
          requirement.fail('submission', error);
        }
      } catch (_) { /* metering must not mask the real failure */ }
      throw error;
    }
  }

  async function cook(options = {}) {
    const load = getLoadSession(state);
    // B3: this attempt's originating requirement, captured before any work.
    const originatingRequirement = getLoadRequirement(load);
    if (state.mode !== 'loading' && !load.holds.sectorShellAdmission) {
      return { skipped: true, reason: 'not-loading' };
    }
    const stale = captureLiveSectorCookStale();
    const gpuPass = captureGpuPass(renderer);
    const active = () => !stale() && gpuPass?.current() !== false && options.isActive?.() !== false;
    const superseded = { skipped: true, reason: 'sector-superseded' };
    if (!active()) return superseded;
    const started = performance.now();
    const pace = createSlicedYield(options.yieldToMain || yieldToBrowser, { sliceMs: 6 });
    const survival = survivalRunHoldsArena(state);
    if (survival && prepareFoundryOpening(state, owner._foundrySet)) owner._shadowMapDirty = true;
    // Swarm's final arena drain can mount a fresh player boundary after
    // composition settled. Its first package replaces a resolving marker
    // on that same root. Join the mount before taking any fitted snapshot,
    // so the cook admits the hull and still rejects every subsequent refit.
    if (survival && state.mode === 'loading' && state.playerId != null) {
      const player = owner._meshes.get(state.playerId) || state.entities?.get(state.playerId)?.mesh;
      const data = player?.userData;
      if (data?.authoredAdmissionSubstrate && data.authoredUpgradePromise) {
        await raceDeadline(data.authoredUpgradePromise, OPENING_LOAD_LIMITS.COMPOSITION_SETTLE_MS, null);
        if (!active()) return superseded;
      }
    }
    const warm = !options.skipCompile && (!options.holdLeftoverFx || options.warmFirstFlightFx);
    const ids = load.roster.liveSectorFirstFlightIds;
    const entities = ids?.size
      ? Array.from(ids, id => resolveWorldPresentationEntity(state, id)).filter(Boolean)
      : await collectSteps(collectFirstFlightCookEntitiesSteps(state), pace, active);
    if (!active()) return superseded;
    // The first arena frame applies the hall's stored light to ship skins.
    // Seat it on the live roots before taking their fitted snapshots. A
    // plain skin compiled here would otherwise change program at reveal.
    // The hall owns the bindings and reuses them when the frame arrives.
    if (survival && state.run.arenaId === FOUNDRY_ARENA_ID && owner._foundrySet?.tintBodies) {
      const ships = [];
      for (const entity of entities) {
        if (entity?.type !== 'ship' || entity.alive === false) continue;
        const mesh = owner._meshes.get(entity.id) || entity.mesh;
        if (mesh) ships.push({ mesh });
      }
      owner._foundrySet.tintBodies(ships, owner._asteroidInstancePool, scene);
    }
    const bodies = new Set();
    const lives = new Map();
    for (const entity of entities) {
      if (!entity || (entity.type === 'wreck' && !survival)) continue;
      const root = owner._meshes.get(entity.id) || entity.mesh;
      if (root) {
        bodies.add(root);
        if (gpuPass) lives.set(root, gpuPass.life(root, entity));
      }
    }
    if (!scene.environment) owner._bakeEnv({ force: true });
    const resources = new Set(bodies);
    const vfx = [];
    const specimens = createOpeningSpecimenCohort();
    try {
      if (warm) {
        state.render.warmupLiveFlightEffects?.();
        vfx.push(...(state.render.collectVfxGpuResidencyRoots?.() || []));
        for (const root of collectPreparedAuthoredCompileRoots(scene)) resources.add(root);
        const roster = owner._earlyCrucibleWarm || owner._beginCrucibleBoundedRosterWarm({
          yieldToMain: pace, decodeDeadline: true, profile: survival ? 'crucible' : 'opening',
        });
        owner._earlyCrucibleWarm = null;
        if (roster?.root) {
          if (roster.root.parent !== scene) {
            scene.add(roster.root);
            owner._noteShadowMeshAdded?.(roster.root);
          }
          if (!owner._rosterPrewarmRoots.includes(roster.root)) owner._rosterPrewarmRoots.push(roster.root);
          await (roster.menuCensusPromise || owner._finishCrucibleBoundedRosterWarm(roster, {
            yieldToMain: pace, budgetRemainingMs: () => (options.deadlineMs ?? 120000) - (performance.now() - started),
          }));
          if (!active()) return superseded;
          resources.add(roster.root);
        }
        await stockRocks(entities, resources, specimens, active);
        if (!active()) return superseded;
        for (const root of owner._rosterPrewarmRoots) if (root?.parent) resources.add(root);
      }
      const policy = openingLoadPolicy({
        shouldAwaitGpuCook: shouldAwaitOpeningGpuCook({ gpu: state.render.gpu, renderer }), mode: state.mode,
      });
      const extras = warm ? [...specimens.leaves, owner._rosterPartCatalogRoot, owner._contactShadowPool?.mesh,
        ...(owner._floorMarks?.getCompileSubjects() || []),
        owner._shipAuxPool?.shield?.mesh, owner._shipAuxPool?.nav?.mesh] : [];
      const roster = openingResourceRosterFor(owner, state, scene, resolveWorldPresentationEntity);
      const extraRoots = [...resources, ...vfx, ...extras];
      const frame = await collectSteps(roster.refreshSteps(extraRoots), pace, active);
      if (!active() || !frame?.current()) return superseded;
      if (warm) {
        for (const root of frame.effects) resources.add(root);
        for (const root of vfx) resources.add(root);
      }
      // Select actual leaves, including detached prepared owners and dormant
      // layers. Scene coverage and explicit stock overlap by object identity.
      const roots = [...resources];
      if (!options.skipBuffers) roots.unshift(scene);
      const uploadDraws = frame.select(roots);
      if (survival && options.skipBuffers) roots.unshift(scene);
      const tableDraws = frame.select([...roots, ...extras]);
      let cookUploadMs = 0;
      let cookCompileMs = 0;
      const upload = (draws) => {
        const startedAt = performance.now();
        bootLedger.begin('texture-upload');
        return Promise.resolve(prepareStartupGpuResidency(renderer, draws, {
          geometryBatchDrawables: policy.geometryBatchDrawables, ...policy.textureBatch,
          includeGeometry: true, includeEmpty: true, leavesOnly: true, isActive: active, yieldToMain: pace, gpuPass,
        })).finally(() => {
          bootLedger.end('texture-upload');
          cookUploadMs += Math.max(0, performance.now() - startedAt);
        });
      };
      // B6: a fitted life changed under the broad cook — invalidate the
      // attempt's requirement receipts instead of silently skipping the root
      // and completing the sector as if this picture were current. `bodies`
      // is a Set: iterate it directly (repair-4 called `.some()` on it and
      // threw TypeError on every valid picture).
      const assertFittedLivesCurrent = () => {
        for (const root of bodies) {
          if (lives.get(root)?.current() === false) {
            try { originatingRequirement?.invalidateReceipts?.(); } catch (_) { /* metering only */ }
            throw Object.assign(new Error('Opening fitting changed during sector cook'),
              { code: 'OPENING_FIT_CHANGED' });
          }
        }
      };
      const programs = await prepareOpeningDrawBatches(frame, tableDraws, uploadDraws, {
        active, pace, extraRoots, environment: () => scene.environment,
        async prepare(draws, uploads, initial) {
          const compileStarted = performance.now();
          const priorUpload = cookUploadMs;
          bootLedger.begin('shader-compile');
          let result;
          try {
            result = options.skipCompile ? { skipped: true, buffers: await upload(uploads) }
              : await run(draws, { isActive: active, upload: () => upload(uploads),
                leavesOnly: true, yieldToMain: pace, gpuPass, openingCook: state.mode === 'loading',
                bodies: warm ? (initial ? [...bodies, ...owner._rosterPrewarmRoots] : draws) : null });
          } finally {
            bootLedger.end('shader-compile');
            cookCompileMs += Math.max(0, performance.now() - compileStarted - (cookUploadMs - priorUpload));
          }
          if (!active()) return null;
          assertCompleteAppearanceAdmission(result.buffers);
          assertFittedLivesCurrent();
          if (owner._shadowDepthEnabled() && warm) {
            bootLedger.begin('shadow-warm');
            try { await warmOpeningShadowPipelines(draws); }
            finally { bootLedger.end('shadow-warm'); }
          }
          return result;
        },
      });
      if (!programs || !active()) return superseded;
      const { buffers } = programs;
      assertFittedLivesCurrent();
      for (const root of bodies) {
        root.userData.geometryPending = false;
        root.userData.spacefaceGeometryResident = true;
      }
      recordOpeningCookStep(state.render, 'cook.programTable', started, 'resolved', {
        bindings: programs.bindings, issued: programs.issued, programs: programs.table,
        textures: buffers.textures, geometries: buffers.geometryResidency?.geometryWorkItems,
        uploadMs: Math.round(cookUploadMs), compileMs: Math.round(cookCompileMs),
        offTable: programs.offTable, offTableNew: programs.offTableNew, offTableProvisional: programs.offTableProvisional,
        offTableNames: programs.offTableNames?.length ? programs.offTableNames.join(' | ') : undefined,
        issueTurns: programs.issueTurns, issueMs: programs.issueMs, linkWaitMs: programs.linkWaitMs,
      });
      try {
        // B3: attempt-bound only — no late current lookup on success either.
        originatingRequirement?.completeUnit(`sector:${state.world?.currentSectorId}`, {
          contextEpoch: state.contextRestoreSeq ?? null,
        });
      } catch (_) { /* metering must not fail a completed cook */ }
      return { skipped: false, liveScene: true, programs, buffers };
    } catch (error) {
      if (!active()) return superseded;
      // Retryable failures defer to the wrapper's automatic second attempt (blocker 2).
      try {
        const requirement = originatingRequirement;
        if (requirement?.isCurrent() && !openingFailureIsRetryable(error)) {
          requirement.fail('current-sector', error);
        }
      } catch (_) { /* metering must not mask the real failure */ }
      throw error;
    } finally {
      specimens.dispose();
      if (active() && warm) state.render.restLiveFlightEffectsAfterCook?.();
    }
  }

  async function stockRocks(entities, resources, specimens, active) {
    const pool = owner._asteroidInstancePool;
    if (!pool) return;
    for (const entity of entities) {
      if (!entity || (entity.type !== 'asteroid' && entity.type !== 'payload')) continue;
      const root = owner._meshes.get(entity.id) || entity.mesh;
      if (root) registerAsteroidBaseLeaf(pool, entity, root);
    }
    const requiredByVariant = [0, 0, 0, 0, 0];
    const requiredByKey = new Map();
    const field = state.world?.asteroidField?.rocks || [];
    const ids = new Set();
    const count = rock => {
      if (!rock || rock.alive === false || ids.has(rock.id)) return;
      ids.add(rock.id);
      for (const key of asteroidPoolCensusKeys(rock)) requiredByKey.set(key, (requiredByKey.get(key) || 0) + 1);
      if (rock.data?.typeId !== 'ast_common_rock' || rock.data.tint != null) return;
      const variant = Number(asteroidFirstFlightCookKey(rock).split('|').pop());
      if (variant >= 0 && variant < requiredByVariant.length) requiredByVariant[variant]++;
    };
    for (const rock of field) count(rock);
    for (const entity of state.entityList || []) if (entity?.type === 'asteroid') count(entity);
    reserveAsteroidInstanceCapacity(pool, requiredByVariant, {
      rosterCount: requiredByVariant.reduce((sum, n) => sum + n, 0), byteCeiling: GOVERNOR_RESIDENCY_BYTE_CEILING,
    });
    const common = requiredByVariant.map((_, variant) => asteroidLeafResources('ast_common_rock', variant));
    const keyed = asteroidPoolWarmResources();
    warmAsteroidInstanceVariants(pool, common, requiredByVariant);
    warmAsteroidInstanceKeys(pool, keyed, requiredByKey);
    for (const draw of collectAsteroidInstancePoolRoots(pool)) resources.add(draw);
    const options = { isActive: active, compileActive: active, reuseFieldStockPool: true, cohort: specimens };
    // The actual dormant chunks above carry the geometry, material and
    // instance attributes the player will see. Only brood remains have no
    // standing chunk yet.
    if (active()) await owner._runBroodRemainSpecimenWarm(options);
  }

  // Late publishers already hold their roots until admission. Only join
  // explicit opening work. The ambient queue can include the whole sector.
  // One outstanding set per finish drive: a joining call appends only
  // genuinely new entries to the in-flight gate, and the gate awaits each
  // entry once — late shadow/post variants participate in the same release
  // instead of being dropped or rerunning the whole pass.
  let finishJoin = null;
  function appendFinishWarm(join, openingWarm) {
    for (const entry of openingWarm || []) {
      if (join.seen.has(entry)) continue;
      join.seen.add(entry);
      join.outstanding.push(entry);
    }
  }
  function finish(openingWarm = []) {
    const session = getLoadSession(state);
    if (finishJoin && owner._postOpeningPipelinesInFlight === finishJoin.pending
        && session.promises.postOpeningPipelines === finishJoin.pending) {
      appendFinishWarm(finishJoin, openingWarm);
      return finishJoin.pending;
    }
    const stale = captureLiveSectorCookStale();
    const context = state.contextRestoreSeq;
    const cancelled = () => stale() || session.aborted || state.contextRestoreSeq !== context;
    const check = () => {
      if (state.contextRestoreSeq !== context) {
        const error = new Error('WebGL context changed during opening');
        error.code = 'GPU_CONTEXT_LOST';
        throw error;
      }
      if (cancelled()) throw Object.assign(new Error('Opening superseded'), { name: 'AbortError' });
      assertMobileOpeningGraphicsHealthy(state.render);
    };
    const join = { pending: null, outstanding: [], seen: new Set(), settled: 0 };
    appendFinishWarm(join, openingWarm);
    finishJoin = join;
    const drainWarm = async () => {
      for (;;) {
        const batch = join.outstanding.slice(join.settled);
        if (!batch.length) return;
        const results = await Promise.allSettled(batch);
        join.settled += batch.length;
        check();
        const failed = results.find(row => row.status === 'rejected' && row.reason?.name !== 'AbortError');
        if (failed) throw failed.reason;
      }
    };
    const pending = registerPostOpeningPipelineGate(state.render, async () => {
      check();
      if (owner._postOpeningPipelineAdmissionReleased) return { skipped: true, reason: 'already-released' };
      // Which of these a stalled launch was in; the loading screen's stall report prints it.
      session.opening.finishStep = 'warm';
      await drainWarm();
      session.opening.finishStep = 'footprints';
      await owner._floorMarks?.warmFootprints();
      check();
      session.opening.finishStep = 'late warm';
      for (;;) {
        await drainWarm();
        if (join.outstanding.length === join.settled) break;
      }
      owner._drainFoundryEnvPending?.();
      check();
      session.opening.finishStep = null;
      session.opening.pendingPostOpeningSector = null;
      owner._postOpeningPipelineAdmissionReleased = true;
      return { skipped: false, publishers: join.seen.size };
    });
    join.pending = pending;
    owner._postOpeningPipelinesInFlight = pending;
    const clear = () => {
      if (finishJoin === join) finishJoin = null;
      if (owner._postOpeningPipelinesInFlight === pending) owner._postOpeningPipelinesInFlight = null;
    };
    pending.then(clear, () => {
      clear();
      // B5: ANY failed post-opening promise leaves the cache — Retry must
      // re-prepare, never re-await the same rejection.
      if (session.promises.postOpeningPipelines === pending) {
        session.promises.postOpeningPipelines = null;
      }
    });
    return pending;
  }

  return { cook, submit, finish, get speculative() { return speculative; } };
}
