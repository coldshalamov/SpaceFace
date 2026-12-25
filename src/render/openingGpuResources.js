// Build the opening GPU baseline behind the loading screen. The last
// sector settle and the first opening must agree on what was resident.
import { getLoadSession } from '../core/loadSession.js';
import { yieldForLoadWork as yieldToBrowser } from '../core/pacedSlice.js';
import { pacedFrameSpend, PACED_FRAME_BUDGET_MS, notePacedFrameSpend } from './decodeTasks.js';
import { openingLoadPolicy } from './openingLoadPolicy.js';
import { isMobileRenderContext, shouldAwaitOpeningGpuCook } from './renderCapabilityProfile.js';
import { openingAdmissionSubjects } from './runtime/openingAdmissionPlanning.js';
import { survivalRunHoldsArena } from './runtime/residencyAdmissionQueries.js';
import { collectOpeningResidencySubjects, prepareStartupGpuResidency } from './residencyManager.js';
import { createSectorStepRunner } from './rendererShared.js';
import { createOpeningSubmissionReceipt, createOpeningSubmissionReceiptSteps } from './openingSubmissionPlan.js';
import { createSlicedYield, OPENING_CENSUS_SLICE_MS, raceDeadline, recordOpeningCookStep } from './pipelineReadiness.js';
import { seatReadyRockSurfaceTextures } from './parallaxLayers.js';

function pacedOpening(state, sliceMs, pause = yieldToBrowser) {
  return createSlicedYield(pause, {
    sliceMs,
    shouldYield: () => state.mode === 'flight' && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS,
    debit: notePacedFrameSpend,
    debitGate: () => state.mode === 'flight',
  });
}

export function createOpeningCensusRunner(state, inactive, pause) {
  return (lane, steps, sync, partial) => createSectorStepRunner(
    state, inactive, pacedOpening(state, OPENING_CENSUS_SLICE_MS, pause),
  )(lane, steps, sync, partial);
}

export async function captureResidentReceipt(state, run, renderer, plan, scene, programMaterials) {
  const picture = getLoadSession(state).picture;
  const context = {
    scene, programMaterials,
    shadowProgramKeys: picture.shadowAdmission?.programCacheKeys,
    shadowProgramBindingFailures: picture.shadowAdmission?.programBindingFailures,
  };
  return run('openingReceipt', createOpeningSubmissionReceiptSteps(renderer, plan, context),
    () => createOpeningSubmissionReceipt(renderer, plan, context), picture.receipt);
}

// All three decoders are already running. Give each its own deadline from
// entry, release losing timers, and never leave a later rejection unobserved.
export async function waitForOpeningLibraries(owner, render) {
  const started = performance.now();
  const surfaces = owner.rockSurfaceLibraryReady;
  const maps = surfaces
    ? raceDeadline(Promise.resolve(surfaces).then(() => 'resolved'), 12000, 'timeout')
    : Promise.resolve('skipped');
  await Promise.all([
    maps.then(outcome => recordOpeningCookStep(render, 'opening.rockSurfaceLibrary', started, outcome)),
    owner.rockFamilyLibraryReady && raceDeadline(owner.rockFamilyLibraryReady, 4000),
    owner.creatureSkinLibraryReady && raceDeadline(owner.creatureSkinLibraryReady, 4000),
  ]);
}

export function createOpeningGpuPreparation(owner, {
  state, scene, renderer, cam, captureLiveSectorCookStale, buildOpeningSubmissionPlanSteps,
  stampProducerReceipt, recordAuthoredAdmissionBlockingSlice, flightPrograms, postRoute,
}) {
  return async function prepareOpeningGpuResources(options = {}) {
    const stale = captureLiveSectorCookStale();
    const inactive = () => stale() || !!(options.isActive && !options.isActive());
    const assertOpeningActive = () => {
      if (inactive()) throw new Error('opening GPU residency owner became inactive');
    };
    const run = createOpeningCensusRunner(state, inactive);
    assertOpeningActive();
    const required = options.required === true;
    if (!required) {
      await waitForOpeningLibraries(owner, state.render);
      assertOpeningActive();
    }
    seatReadyRockSurfaceTextures();
    const restore = !required && owner._livingHullPresentation?.beginGpuWarmup();
    try {
      let openingStepStarted = performance.now();
      const admission = !required && owner._firstPresentGpuAdmission;
      const outcome = admission
        ? await raceDeadline(Promise.resolve(admission).then(() => 'resolved'), 8000, 'timeout')
        : 'skipped';
      recordOpeningCookStep(state.render, 'opening.firstPresentAdmission', openingStepStarted, outcome);
      assertOpeningActive();
      const resourcePolicy = openingLoadPolicy({
        shouldAwaitGpuCook: shouldAwaitOpeningGpuCook({ gpu: state.render?.gpu, renderer }),
        mode: state.mode,
      });
      let plan = getLoadSession(state).picture.plan;
      if (!plan && resourcePolicy.serialLinkRoute && owner.planetDetailLibraryReady) {
        const started = performance.now();
        const status = await raceDeadline(Promise.resolve(owner.planetDetailLibraryReady).then(() => 'resolved'), 4000, 'timeout');
        assertOpeningActive();
        recordOpeningCookStep(state.render, 'opening.planetDetailLibrary', started, status);
        plan = getLoadSession(state).picture.plan;
      }
      if (!plan) {
        plan = await run('openingPlan', buildOpeningSubmissionPlanSteps.call(owner));
        assertOpeningActive();
        if (plan) stampProducerReceipt(plan);
      }
      if (!plan || plan.complete !== true
        || !plan.firstPlayablePipelineSet
        || plan.firstPlayablePipelineSet.complete !== true) {
        // Refusing here left New Game on gpu-resources until the 90s playable
        // gate fired. Enter flight and keep admitting behind the first picture.
        const failRole = Array.isArray(plan && plan.blockingReasons)
          ? plan.blockingReasons.find((entry) => entry && (
            entry.role === 'productionBoundary'
            || entry.role === 'producerResourceIdentityCensus'
            || entry.role === 'firstPlayablePipelineSet'
            || (entry.reason && String(entry.reason).includes('no-currently-instantiated'))
          ))
          : null;
        recordOpeningCookStep(state.render, 'opening.plan', performance.now(), 'skipped', {
          reason: 'opening-plan-incomplete',
          fail: failRole
            ? `${failRole.role || ''}:${String(failRole.reason || '').slice(0, 48)}`
            : (plan && plan.firstPlayablePipelineSet && plan.firstPlayablePipelineSet.reason)
              || 'unknown',
          drawLeaves: plan && Array.isArray(plan.drawLeaves) ? plan.drawLeaves.length : 0,
        });
        return { skipped: true, reason: 'opening-plan-incomplete' };
      }
      openingStepStarted = performance.now();
      const pools = Array.isArray(plan.pooledResourceSubjects) ? plan.pooledResourceSubjects : [];
      const openingResidencyLeaves = openingAdmissionSubjects(
        Array.isArray(plan.residencySubjects) ? plan.residencySubjects : [],
        required ? pools.filter(draw => draw?.userData?.spacefaceOpeningImmediateFirstUse === true) : pools,
        scene,
        { mobileFirstPicture: isMobileRenderContext() && !survivalRunHoldsArena(state) },
      );
      const openingResidencySubjects = collectOpeningResidencySubjects({
        residencySubjects: openingResidencyLeaves,
        textureRefs: plan.textureRefs,
      });
      const { residencyBudgetMs } = resourcePolicy;
      const residency = prepareStartupGpuResidency(renderer, openingResidencySubjects, {
        geometryBatchDrawables: resourcePolicy.geometryBatchDrawables,
        ...resourcePolicy.textureBatch,
        yieldToMain: pacedOpening(state, 16),
        includeEmpty: true,
        includeGeometry: true,
        leavesOnly: true,
        adoptCurrentTextureUploads: required,
        isActive: () => !inactive(),
        beforeSubmit: assertOpeningActive,
        onBlockingSlice: recordAuthoredAdmissionBlockingSlice,
        textures: plan.textureRefs,
        deadlineMs: !required && resourcePolicy.serialLinkRoute ? residencyBudgetMs : undefined,
      });
      const result = required ? await residency : await raceDeadline(residency, residencyBudgetMs, {
        skipped: true, reason: 'loading-budget', textures: 0,
      });
      assertOpeningActive();
      const residencyOutcome = result && (
        result.reason === 'loading-budget'
        || result.reason === 'loading-deadline'
        || result.reason === 'loading-deadline-partial'
      ) ? 'timeout' : 'resolved';
      recordOpeningCookStep(state.render, 'opening.residency', openingStepStarted, residencyOutcome, {
        subjects: Array.isArray(plan.residencySubjects) ? plan.residencySubjects.length : undefined,
        textureRefs: Array.isArray(plan.textureRefs) ? plan.textureRefs.length : undefined,
        textures: result ? result.textures : undefined,
        reason: result && result.reason || undefined,
      });
      // Soft-GPU partial deadline must continue to receipt. Only abandon when residency
      // itself refused the whole stage (legacy loading-budget skip without partial work).
      if (result && result.skipped === true && result.partial !== true
          && result.reason !== 'loading-deadline-partial') {
        result.openingSubmissionPlan = plan;
        return result;
      }
      result.openingSubmissionPlan = plan;
      result.openingCompositionRoots = plan.roots.length;
      result.vfxRoots = plan.roots.filter((root) => root.role === 'vfx').length;
      result.vfxTextures = plan.textures.length;
      openingStepStarted = performance.now();
      let openingPostMaterials = [];
      if (owner._renderGraph && typeof owner._renderGraph.prepareResources === 'function') {
        const graph = owner._renderGraph;
        const graphContext = state.contextRestoreSeq;
        result.post = await graph.prepareResources({
          yieldToMain: yieldToBrowser,
          camera: cam.obj,
          isActive: () => owner._renderGraph === graph && state.contextRestoreSeq === graphContext
            && !inactive(),
        });
        assertOpeningActive();
        openingPostMaterials = graph.openingProgramMaterials();
      }
      recordOpeningCookStep(state.render, 'opening.postResources', openingStepStarted, 'resolved', {
        route: postRoute,
      });
      // Finish the one context table before recording the live binding snapshot.
      const tableStart = performance.now();
      const programs = await flightPrograms();
      recordOpeningCookStep(state.render, 'opening.programTable', tableStart, 'resolved', {
        programs: programs.size,
      });
      assertOpeningActive();
      openingStepStarted = performance.now();
      const receipt = await captureResidentReceipt(state, run, renderer, plan, scene, openingPostMaterials);
      assertOpeningActive();
      getLoadSession(state).picture.receipt = receipt;
      recordOpeningCookStep(state.render, 'opening.receipt', openingStepStarted, 'resolved');
      state.render.startupGpuResidency = result;
      return result;
    } finally {
      if (typeof restore === 'function') restore();
    }
  };
}
