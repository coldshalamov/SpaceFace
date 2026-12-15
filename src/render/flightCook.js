import {
  armAdmissionShadows,
  bindEnvironmentToStandardMaterials,
  bindEnvironmentToStandardMaterialsSteps,
  collectAdmissionUnitsPaced,
  collectFirstFlightEffectRootsSteps,
  collectFirstFlightLayerDrawablesSteps,
  prepareStartupGpuResidency,
  retryPendingExactTouch,
  yieldToBrowser,
} from './residencyManager.js';
import {
  retainedWormholePipeline,
  syncVisiblePointLightBudget,
} from './precompile.js';
import {
  assertMobileOpeningGraphicsHealthy,
  createSlicedYield,
  prepareFlightPrograms,
  recordOpeningCookStep,
  registerPostOpeningPipelineGate,
} from './pipelineReadiness.js';
import {
  openingAdmissionSubjects,
  openingPreparationDelta,
} from './runtime/openingAdmissionPlanning.js';
import {
  isMobileRenderContext,
  shouldAwaitOpeningGpuCook,
} from './renderCapabilityProfile.js';
import {
  survivalRunHoldsArena,
} from './runtime/residencyAdmissionQueries.js';
import {
  getLoadSession,
} from '../core/loadSession.js';
import {
  asteroidFirstFlightCookKey,
  collectFirstFlightCookEntitiesSteps,
  collectPreparedAuthoredCompileRoots,
} from './partsLibrary.js';
import {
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

// GPU preparation belongs to the active LoadSession. Actor construction and
// camera choice stay with the renderer. A cook retains no copies of the world.
export function createFlightCook(owner, {
  state, renderer, scene, cam, captureLiveSectorCookStale,
  rendererGenerationIsActive, resolveWorldPresentationEntity, openingResourceContext,
  touchExactTargetSubjects, mintTouchDrawableSession, warmOpeningShadowPipelines,
  createOpeningSpecimenCohort,
}) {
  const run = async (roots, { isActive, upload, leavesOnly, yieldToMain, bodies }) => {
    let crowd, restore;
    try {
      if (bodies?.length) {
        crowd = await collectSteps(crowdProgramLayoutSteps(bodies, { foundry: owner._foundrySet }), yieldToMain, isActive);
        if (!isActive()) return { skipped: true, reason: 'superseded' };
      }
      restore = armAdmissionShadows({
        renderer, light: owner._shadowDepthLight(), enabled: owner._shadowDepthEnabled(),
      });
      syncVisiblePointLightBudget(scene, state.settings?.video);
      const layouts = roots.concat(crowd?.draws || []);
      if (state.run?.kind === 'adventure') layouts.push(retainedWormholePipeline(renderer));
      return await prepareFlightPrograms(renderer, owner._renderGraph.sceneTarget, cam.obj, scene, layouts,
        { isActive, upload, leavesOnly, yieldToMain });
    } finally {
      crowd?.dispose();
      restore?.();
    }
  };

  // Prepare the exact draw set on the real colour target. Bind only the
  // difference from the current context's receipts. A linked program is
  // never accepted as a receipt for a draw or a geometry upload.
  async function submit(plan, options = {}) {
    const stale = captureLiveSectorCookStale();
    const active = () => rendererGenerationIsActive() && !stale() && options.isActive?.() !== false;
    const assertActive = () => {
      if (!active()) throw new Error('opening submission owner became inactive');
    };
    assertActive();
    if (!plan?.complete || !plan.firstPlayablePipelineSet?.complete) {
      throw new Error('Opening submission plan is incomplete; refusing first-playable admission');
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
    const pooled = (plan.pooledResourceSubjects || []).filter(draw => draw && !live.has(draw));
    const all = openingAdmissionSubjects(subjects, pooled, scene, {
      mobileFirstPicture: isMobileRenderContext() && !survivalRunHoldsArena(state),
    });
    const delta = options.strict
      ? openingPreparationDelta(all, getLoadSession(owner).picture.preparedLeaves, openingResourceContext())
      : all;
    const pace = createSlicedYield(yieldToBrowser, { sliceMs: 6 });
    const units = await collectAdmissionUnitsPaced(delta, pace);
    assertActive();
    const draws = [...new Set([...units.programSubjects, ...units.geometrySubjects])];
    const result = { skipped: !draws.length, touched: 0, issued: 0 };
    let receipt;
    if (draws.length) {
      if (owner._envMap) for (const draw of draws) bindEnvironmentToStandardMaterials(draw, owner._envMap);
      receipt = await run(draws, { isActive: active, leavesOnly: true, yieldToMain: pace, bodies: draws });
      assertActive();
      result.issued = receipt.issued;
      const session = await mintTouchDrawableSession(scene);
      for (let i = 0; i < draws.length; i += 16) {
        const group = draws.slice(i, i + 16);
        const touch = await retryPendingExactTouch(
          () => touchExactTargetSubjects(group, session, { scissorForWarmup: true }),
          { renderer, isActive: active },
        );
        assertActive();
        if (touch?.contextLost || touch?.incomplete || (touch?.skipped && !touch.excluded)) {
          const error = new Error('opening GPU admission touch skipped: ' + touch.reason);
          if (touch.readinessTimedOut) error.code = 'SF_PIPELINE_READINESS_TIMEOUT';
          throw error;
        }
        result.touched += touch.drawnLeafIds?.length || 0;
        await pace();
      }
    }
    const shadowResult = await warmOpeningShadowPipelines(all);
    assertActive();
    getLoadSession(owner).picture.shadowAdmission = shadowResult;
    owner._firstPresentGpuReady = true;
    const programTable = Object.freeze({ table: receipt?.table || 0, issued: result.issued,
      incomplete: 0, skipped: result.skipped });
    recordOpeningCookStep(state.render, 'exact.units', performance.now(), 'resolved', {
      requiredLeaves: subjects.length, pooledLeaves: pooled.length, deltaLeaves: delta.length,
      materials: units.materialCount, geometries: units.geometryCount,
    });
    return { schema: plan.schema, programTable, drawLeaves: subjects.length,
      materials: units.materialCount, geometries: units.geometryCount, result, shadowResult };
  }

  async function cook(options = {}) {
    const load = getLoadSession(state);
    if (state.mode !== 'loading' && !load.holds.sectorShellAdmission) {
      return { skipped: true, reason: 'not-loading' };
    }
    const stale = captureLiveSectorCookStale();
    const active = () => !stale() && options.isActive?.() !== false;
    const superseded = { skipped: true, reason: 'sector-superseded' };
    if (!active()) return superseded;
    const started = performance.now();
    const pace = createSlicedYield(options.yieldToMain || yieldToBrowser, { sliceMs: 6 });
    const survival = survivalRunHoldsArena(state);
    const warm = !options.skipCompile && (!options.holdLeftoverFx || options.warmFirstFlightFx);
    const ids = load.roster.liveSectorFirstFlightIds;
    const entities = ids?.size
      ? Array.from(ids, id => resolveWorldPresentationEntity(state, id)).filter(Boolean)
      : await collectSteps(collectFirstFlightCookEntitiesSteps(state), pace, active);
    if (!active()) return superseded;
    const bodies = new Set();
    for (const entity of entities) {
      if (!entity || (entity.type === 'wreck' && !survival)) continue;
      const root = owner._meshes.get(entity.id) || entity.mesh;
      if (root) bodies.add(root);
    }
    if (!scene.environment) owner._bakeEnv({ force: true });
    const resources = new Set(bodies);
    const specimens = createOpeningSpecimenCohort();
    try {
      if (warm) {
        state.render.warmupLiveFlightEffects?.();
        const effects = await collectSteps(collectFirstFlightEffectRootsSteps(scene), pace, active);
        if (!active()) return superseded;
        const vfx = state.render.collectVfxGpuResidencyRoots?.() || [];
        for (const root of effects) resources.add(root);
        const layers = await collectSteps(collectFirstFlightLayerDrawablesSteps([...effects, ...vfx]), pace, active);
        if (!active()) return superseded;
        for (const root of layers) resources.add(root);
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
      const roots = [...resources].filter(Boolean);
      const upload = () => prepareStartupGpuResidency(renderer, options.skipBuffers ? roots : [scene, ...roots], {
        geometryBatchDrawables: policy.geometryBatchDrawables, ...policy.textureBatch,
        includeGeometry: true, includeEmpty: true, isActive: active, yieldToMain: pace,
      });
      // The live scene includes hidden pools. Detached stock enters the same
      // table. Never touch a synthetic mesh merely to obtain a shader handle.
      const tableRoots = survival || !options.skipBuffers ? [scene, ...roots] : roots.slice();
      if (warm) {
        tableRoots.push(...specimens.leaves,
          owner._rosterPartCatalogRoot, owner._contactShadowPool?.mesh,
          ...(owner._floorMarks?.getCompileSubjects() || []),
          owner._shipAuxPool?.shield?.mesh, owner._shipAuxPool?.nav?.mesh);
      }
      if (scene.environment) {
        for (const root of tableRoots) {
          if (!root || root.parent === scene && survival) continue;
          for (const _ of bindEnvironmentToStandardMaterialsSteps(root, scene.environment)) {
            await pace();
            if (!active()) return superseded;
          }
        }
      }
      const programs = options.skipCompile ? { skipped: true, buffers: await upload() }
        : await run(tableRoots, { isActive: active, upload, yieldToMain: pace,
          bodies: warm ? [...bodies, ...owner._rosterPrewarmRoots] : null });
      if (!active()) return superseded;
      const { buffers } = programs;
      if (!buffers || buffers.partial || buffers.contextLost || buffers.geometryResidency?.partial
          || buffers.geometryResidency?.contextLost) throw new Error('Flight buffer residency incomplete');
      for (const root of bodies) {
        root.userData.geometryPending = false;
        root.userData.spacefaceGeometryResident = true;
      }
      if (owner._shadowDepthEnabled() && warm) await warmOpeningShadowPipelines(tableRoots.filter(Boolean));
      if (!active()) return superseded;
      recordOpeningCookStep(state.render, 'cook.programTable', started, 'resolved', {
        bindings: programs.bindings, issued: programs.issued, programs: programs.table,
        textures: buffers.textures, geometries: buffers.geometryResidency?.geometryWorkItems,
      });
      return { skipped: false, liveScene: true, programs, buffers };
    } catch (error) {
      if (!active()) return superseded;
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
  function finish(openingWarm = []) {
    const session = getLoadSession(state);
    if (owner._postOpeningPipelinesInFlight && session.promises.postOpeningPipelines === owner._postOpeningPipelinesInFlight) {
      return owner._postOpeningPipelinesInFlight;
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
    const pending = registerPostOpeningPipelineGate(state.render, async () => {
      check();
      if (owner._postOpeningPipelineAdmissionReleased) return { skipped: true, reason: 'already-released' };
      const results = await Promise.allSettled(openingWarm);
      check();
      const failed = results.find(row => row.status === 'rejected' && row.reason?.name !== 'AbortError');
      if (failed) throw failed.reason;
      await owner._floorMarks?.warmFootprints();
      check();
      owner._drainFoundryEnvPending?.();
      check();
      session.opening.pendingPostOpeningSector = null;
      owner._postOpeningPipelineAdmissionReleased = true;
      return { skipped: false, publishers: openingWarm.length };
    });
    owner._postOpeningPipelinesInFlight = pending;
    const clear = () => {
      if (owner._postOpeningPipelinesInFlight === pending) owner._postOpeningPipelinesInFlight = null;
    };
    pending.then(clear, error => {
      clear();
      if (error?.code === 'GPU_CONTEXT_LOST' && session.promises.postOpeningPipelines === pending) {
        session.promises.postOpeningPipelines = null;
      }
    });
    return pending;
  }

  return { cook, submit, finish };
}
