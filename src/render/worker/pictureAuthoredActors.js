import * as THREE from 'three';
import { HELIOS_ROPE_CACHE } from '../../data/worldOneOffs.js';
import { adventureReactivePlaceReserveSpecs } from '../../runtime/adventureReactivePlaceReserve.js';
import { adventureSpectrumRecipe } from '../../runtime/adventureSpectrumRecipes.js';
import { isAdventurePlayerRecipeKey } from '../../runtime/adventurePlayerPictureRecipe.js';
import { adventureTrafficVisualReserveRows } from '../../runtime/adventureTrafficRecipes.js';
import { representativeCombatActorRecipe } from '../../runtime/representativeCombatActors.js';
import { ledgerAwarePos } from '../../world/presentationSources.js';
import { getAuthoredAssetDiagnostic } from '../assetLoader.js';
import { measureLivePackageCpuPayloads } from '../packageCpuDetach.js';
import { isLanternWardBody } from '../lanternWardVisuals.js';
import { countOpaqueChunkConsolidation, OPAQUE_BATCH_MAX_INSTANCES, OPAQUE_BATCH_MAX_VERTS,
  OPAQUE_BATCH_MAX_INDICES, supportsOpaqueMaterialBatch } from '../opaqueMaterialBatch.js';
import {
  authoredCompositionFingerprintForEntity, bindAuthoredPartsRuntime, buildAuthoredCargoCapsule,
  buildAuthoredPlaceProp, buildAuthoredStationArchetype,
  cancelAuthoredUpgradeQueue, describeFoundryFlightStock, disposeDetachedObject, PART_LIBRARY_CONTRACT, pumpAuthoredUpgradeQueue,
  resolvePlaceFileForEntity, syncAuthoredInstancePools,
  visitAuthoredInstancePoolOwnerSlots, wrapShipWithAuthoredParts,
} from '../partsLibrary.js';
import { applyRepresentativeActorPose } from '../representativeCombatActors.js';
import { createRetainedRigidOpaqueBatchController, planRigidOpaqueBatchSpecimenGroups } from '../rigidOpaqueBatch.js';
import { createOwnedRockSurfaceLibrary } from '../rockSurfaceLibrary.js';
import { collectStartupGeometries, collectStartupTextures } from '../startupGpuResidency.js';
import { createVisualFactory } from '../visualFactory.js';
import { installVisualOverrides } from '../visualOverrides.js';
import { createPictureActorLayer, pictureActorLifeKey } from './pictureActorLayer.js';
import { createPictureAdventureRoster } from './pictureAdventurePlaces.js';
import { createPictureAdventureResidency, pictureAdventureActorUsesSpatialResidency } from './pictureAdventureResidency.js';
import { createPictureFoundryStock } from './pictureFoundryStock.js';
import { loadPictureImageTexture } from './pictureImageTexture.js';

const ADVENTURE_PLACE_PREFETCH_LIMIT = 6;
const ADVENTURE_OPENING_PLACE_PREFETCH_LIMIT = 3;
const ADVENTURE_OPENING_PLACE_PREFETCH_MS = 2000;
const FOUNDRY_RIGID_BATCH_TRIAL = false;
const FOUNDRY_EXACT_VIEW_MAX_SLOTS = 8;
const FOUNDRY_EXACT_VIEW_RESERVED_UNIFORM_VECTORS = 128;

export function foundryExactViewSlotLimit(gl) {
  const available = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
  return Number.isFinite(available)
    ? Math.max(0, Math.min(FOUNDRY_EXACT_VIEW_MAX_SLOTS,
        Math.floor((available - FOUNDRY_EXACT_VIEW_RESERVED_UNIFORM_VECTORS) / 4)))
    : 0;
}

export function createFoundryExactViewProjection(camera, slotLimit) {
  const batches = new WeakMap();
  const combined = new THREE.Matrix4();

  function write(row, source) {
    if (row.view?.equals(camera.matrixWorldInverse) && row.world.equals(source.matrixWorld)) return true;
    combined.multiplyMatrices(camera.matrixWorldInverse, source.matrixWorld);
    if (!combined.elements.every(Number.isFinite)) return false;
    if (!row.matrix.equals(combined)) row.matrix.copy(combined);
    (row.view ??= new THREE.Matrix4()).copy(camera.matrixWorldInverse);
    (row.world ??= new THREE.Matrix4()).copy(source.matrixWorld);
    return true;
  }

  return {
    prepare(mesh, visitCandidateSources) {
      const rows = Array.from({ length: slotLimit }, () => ({ source: null, matrix: new THREE.Matrix4() }));
      let valid = typeof visitCandidateSources === 'function';
      let count = 0;
      visitCandidateSources?.((source, candidate, slot) => {
        if (candidate !== mesh || !valid) return;
        const row = rows[slot];
        if (!row || row.source || source.material === mesh.material) {
          valid = false;
          return;
        }
        source.updateWorldMatrix(true, false);
        valid = write(row, source);
        row.source = source;
        count++;
      });
      if (!valid || count < 2) return false;
      const material = mesh.material;
      const compile = material.onBeforeCompile;
      const cacheKey = material.customProgramCacheKey();
      const matrices = rows.map(row => row.matrix);
      material.customProgramCacheKey = () => `${cacheKey}|foundry-exact-model-view-v1:${slotLimit}`;
      material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        const chunk = '#include <project_vertex>';
        if (!shader.vertexShader.includes(chunk)) throw new Error('Foundry exact model-view projection chunk missing');
        shader.uniforms.sfDirectModelViews = { value: matrices };
        shader.vertexShader = `uniform mat4 sfDirectModelViews[${slotLimit}];\n` + shader.vertexShader.replace(chunk, `
          #ifdef USE_BATCHING
            vec4 mvPosition = sfDirectModelViews[int(getIndirectIndex(gl_DrawID))] * vec4(transformed, 1.0);
            gl_Position = projectionMatrix * mvPosition;
          #else
            ${chunk}
          #endif
        `);
      };
      material.needsUpdate = true;
      batches.set(mesh, rows);
      return true;
    },
    sync(controller) {
      let valid = true;
      controller.visitActiveSources((source, mesh, slot) => {
        const row = batches.get(mesh)?.[slot];
        valid = valid && row?.source === source && write(row, source);
      });
      return valid;
    },
    refreshCandidate(mesh, visitCandidateSources) {
      const rows = batches.get(mesh);
      if (!rows) return false;
      let count = 0;
      let valid = true;
      visitCandidateSources((source, candidate, slot) => {
        if (candidate !== mesh || !valid) return;
        const row = rows[slot];
        valid = row?.source === source;
        if (valid) {
          source.updateWorldMatrix(true, false);
          valid = write(row, source);
          count++;
        }
      });
      return valid && count === rows.filter(row => row.source).length;
    },
  };
}

export function syncFoundryRigidBatchPose(controller, roots) {
  // Packet selection updates local poses before Three propagates the scene.
  // Refresh only the retained leaves and their parents before reading them.
  controller.visitActiveSources(source => source.updateWorldMatrix(true, false));
  return controller.sync(roots, { maintainOnly: true });
}

/** The committed roster supplies identity and pose. This owner acquires the actual authored roots. */
export function buildPictureShipBoundary(actor, options) {
  // A worker ship only becomes drawable after exact authored admission.
  // The empty ownership slot lets that admission run during live flight.
  const substrate = new THREE.Group();
  substrate.name = `${actor.data.defId || 'ship'}_DirectAuthoredAdmission`;
  substrate.visible = false;
  substrate.userData.kind = 'ship';
  substrate.userData.authoredAdmissionSubstrate = true;
  substrate.userData.admissionEntity = actor;
  return wrapShipWithAuthoredParts(actor, substrate, options);
}

export function createPictureAuthoredActors({
  scene, camera, renderer, graph, signal, admissionGeneration, lifecycleGeneration, origin, settings,
  admission, mode = 'foundry', streamAdventurePlaces = false, onRejected = () => {}, onStockDraw,
  adventurePrefetchLimit, onAdventureResidency, adventureSpatialLiveActors = false,
  traceTimeline = false, onRigidTrial, loadAuthoredPart,
  now = () => performance.now(),
}) {
  const prefetchLimit = adventurePrefetchLimit === 3 ? 3 : ADVENTURE_PLACE_PREFETCH_LIMIT;
  const rigidTrial = FOUNDRY_RIGID_BATCH_TRIAL && mode === 'foundry'
    && supportsOpaqueMaterialBatch(renderer.getContext()) && renderer.extensions?.has('WEBGL_multi_draw') === true;
  const rigidViewLimit = rigidTrial ? foundryExactViewSlotLimit(renderer.getContext()) : 0;
  const rigidProjection = rigidViewLimit >= 2 ? createFoundryExactViewProjection(camera, rigidViewLimit) : null;
  let rigidBatch;
  let rigidCohort;
  let rigidAttempted = false;
  let rigidDrawObserved = false;
  const rigidProofs = rigidTrial ? new WeakMap() : null;
  const rigidCoverage = rigidTrial ? { sourceSlots: 0, colorSlots: 0, normalSlots: 0,
    colorBatches: 0, normalBatches: 0 } : null;
  let rigidCoverageStamp = -1;
  let rigidShadowStamp = -1;
  let rigidProjectionStamp = -1;
  let opaqueCensusDone = !traceTimeline || mode !== 'foundry';
  let censusCastRadius = 0;
  const rockSurfaceLibrary = createOwnedRockSurfaceLibrary(renderer, loadPictureImageTexture);
  const factory = createVisualFactory({ rockSurfaceLibrary, ownChromeMaterials: mode === 'adventure' });
  const adventureFactory = { build: actor => factory.build(actor) };
  const combineAdventure = mode === 'adventure' ? createPictureAdventureRoster() : null;
  const classifyAdventurePlaces = combineAdventure && streamAdventurePlaces
    ? createPictureAdventureResidency(settings, adventureSpatialLiveActors) : null;
  const fullAdventureView = { current: null, tiers: null, prefetchSeats: new Set() };
  const visibleAdventureView = { active: true, epoch: 0, coverageTick: 0, residencyRevision: 0,
    entities: [], byId: new Map() };
  const adventurePins = new Set();
  const optionalRecords = new Set();
  const placeReserves = new Map();
  if (combineAdventure) installVisualOverrides(adventureFactory, {
    releaseMode: true,
    authoredPlaceBuilder: loadAuthoredPart
      ? (actor, options) => buildAuthoredPlaceProp(actor, { ...options, loadAuthoredPart }) : undefined,
  });
  const worldSiteA11y = { reducedMotion: !!settings?.video?.motionReduce,
    reducedFlash: !!settings?.accessibility?.flashReduce };
  const state = { mode: 'loading', contextRestoreSeq: 0, settings, entities: new Map(),
    render: { renderer, scene, camera, admissionRunGeneration: admissionGeneration, worldSubmittedFrames: 0, ...admission } };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const records = new Map();
  const byRoot = new WeakMap();
  const drawsByMesh = new WeakMap();
  const slotProofs = new WeakMap();
  const poolFrame = { frameId: 0, authored: [] };
  const frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4();
  const liveBounds = adventureSpatialLiveActors ? new THREE.Sphere() : null;
  const visibleLiveActor = liveBounds && ((actor, radius) => {
    const pos = ledgerAwarePos(actor, state);
    liveBounds.center.set(pos.x - origin.x, pos.y ?? 0, pos.z - origin.z);
    liveBounds.radius = radius;
    return frustum.intersectsSphere(liveBounds);
  });
  let snapshot;
  let selectedRoster;
  let waitingForAssets = false;
  let drawStamp = 0;
  let colorTarget;
  let disposed = false;
  let preparation = Promise.resolve();
  let wavePlan;
  let wavePlanHasResidents = false;
  let openingPrefetchStart;
  let openingPrefetchDone = false;
  const stock = createPictureFoundryStock({ renderer, scene, state, signal, build, onRejected });

  function bindAdventureSector(descriptor) {
    if (!combineAdventure || !descriptor
        || descriptor.admissionGeneration !== admissionGeneration
        || descriptor.lifecycleGeneration !== lifecycleGeneration) return false;
    if (!state.run) {
      state.run = { kind: 'adventure', seed: descriptor.seed, epoch: descriptor.epoch };
      state.world = { currentSectorId: descriptor.sectorId, enterSerial: descriptor.enterSerial, frameOrigin: origin };
      state.playerId = descriptor.playerId;
    }
    // One admission owns one sector visit. An origin revision reposes these same lives.
    return state.world.currentSectorId === descriptor.sectorId
      && state.world.enterSerial === descriptor.enterSerial && state.run.seed === descriptor.seed
      && state.run.epoch === descriptor.epoch && state.playerId === descriptor.playerId;
  }

  function bindAdventureScene(candidate) {
    const { adventureScene: descriptor, observation, wavePlan: foundryPlan } = candidate ?? {};
    return !foundryPlan && !!descriptor && !!observation && descriptor.epoch === observation.epoch
      && descriptor.revision === observation.adventureSceneRevision && descriptor.playerId === observation.playerId
      && bindAdventureSector(descriptor);
  }

  function planStock(next, actorView) {
    if (combineAdventure || !next || (next === wavePlan && (wavePlanHasResidents || !actorView))) return;
    const residentCandidates = actorView?.entities.filter(actor => actor.type === 'asteroid'
      && actor.data.authoredGeologySkin === true && !records.has(pictureActorLifeKey(actor)));
    if (next === wavePlan && !residentCandidates?.length) return;
    const sameRun = wavePlan?.epoch === next.epoch && wavePlan.runToken === next.runToken && wavePlan.seed === next.seed
      && wavePlan.arenaId === next.arenaId && wavePlan.sectorId === next.sectorId;
    if (!sameRun) {
      state.run = { kind: 'survival', arenaId: next.arenaId, seed: next.seed, retireToken: next.runToken };
      state.world = { currentSectorId: next.sectorId, enterSerial: next.epoch };
    }
    state.run.wave = next.wave;
    const carried = [];
    const carriedGeology = new Map();
    if (sameRun) {
      for (const { actor, root, claimed } of records.values()) {
        const key = root?.userData.foundryPreparedRecipeKey;
        const live = actorView?.byId.get(actor.id);
        if (!claimed || !key || live?.occupantGeneration !== actor.occupantGeneration
            || live.worldEpoch !== actor.worldEpoch || root.userData.flightStockTemplateCopy) continue;
        if (actor.type === 'asteroid') carriedGeology.set(key, (carriedGeology.get(key) ?? 0) + 1);
        else carried.push({ key, count: 1 });
      }
    }
    stock.plan(next.plan, { seed: next.seed, carried, carriedGeology, residentCandidates, terrainStock: next.terrainStock,
      carriedSharesWaveBudget: sameRun && (wavePlan.plan.swarm.killTarget <= 0 || next.plan.swarm.killTarget <= 0) });
    wavePlan = next;
    wavePlanHasResidents = (residentCandidates?.length ?? 0) > 0;
  }

  function build(actor) {
    const opts = { releaseMode: true };
    if (actor.farResident) return adventureFactory.build(actor);
    if (actor.type === 'station' && actor.data.roomKind !== 'plate') return buildAuthoredStationArchetype(actor, opts);
    const liveSpectrum = mode === 'adventure' && actor.type === 'fx' && actor.data.persistenceOwner === 'spectrum';
    if (actor.isAdventurePlace || liveSpectrum) {
      const root = adventureFactory.build(actor);
      const { placeId, lanternWardRole } = actor.data;
      // These place families are intentionally procedural in the ordinary place
      // library. Everything else must finish its exact authored upgrade.
      const procedural = typeof placeId === 'string'
        && (placeId.startsWith('alien_growth_') || placeId.startsWith('machine_'))
        && !resolvePlaceFileForEntity(actor);
      const lanternDressing = actor.source === 'dressing' && (lanternWardRole === 'service_cheek' || lanternWardRole === 'shore_spine')
        && isLanternWardBody(actor) && root?.userData.lanternWardAssetId === placeId;
      if ((!liveSpectrum && (procedural || lanternDressing)) || typeof root?.userData.requestAuthoredUpgrade === 'function') return root;
      if (root) disposeDetachedObject(root, state);
      throw new Error(`No exact Adventure place root (${placeId || actor.data.landmarkGlb || actor.id})`);
    }
    if (mode === 'adventure' && actor.type === 'payload' && actor.data.oneOffId === HELIOS_ROPE_CACHE.id) {
      const root = adventureFactory.build(actor);
      if (typeof root?.userData.requestAuthoredUpgrade === 'function') return root;
      if (root) disposeDetachedObject(root, state);
      return null;
    }
    if (actor.type === 'ship') {
      const useAuthoredHullPolicy = mode === 'adventure' && actor.isPlayer && isAdventurePlayerRecipeKey(actor.visualRecipe?.key);
      return buildPictureShipBoundary(actor, { ...opts, requiredWholeShip: !useAuthoredHullPolicy });
    }
    const substrate = factory.build(actor);
    if (!substrate?.isObject3D) return null;
    if (actor.type === 'asteroid' && actor.data.authoredGeologySkin === true) {
      return buildAuthoredPlaceProp(actor, { ...opts, fallbackRoot: substrate });
    }
    if (actor.type === 'payload' || actor.type === 'container') {
      return buildAuthoredCargoCapsule(actor, { ...opts, fallbackRoot: substrate }) ?? substrate;
    }
    return substrate;
  }

  function traceOptionalSeat(record, phase, reason) {
    if (!onAdventureResidency) return;
    if (phase === 'started') {
      const { actor } = record;
      record.optionalTrace = { id: actor.id, generation: actor.occupantGeneration,
        asset: resolvePlaceFileForEntity(actor) ?? actor.data.placeId ?? actor.data.landmarkGlb ?? null };
    }
    if (!record.optionalTrace) return;
    onAdventureResidency({ ...record.optionalTrace, action: phase, atMs: performance.timeOrigin + performance.now(),
      status: record.status, stage: record.stage,
      ...(reason ? { reason } : {}) });
    if (phase === 'promoted' || phase === 'released') record.optionalTrace = null;
  }

  function releaseRecord(record, reason = record.status) {
    traceOptionalSeat(record, 'released', reason);
    record.controller.abort();
    optionalRecords.delete(record);
    if (record.reserveKey && placeReserves.get(record.reserveKey) === record) placeReserves.delete(record.reserveKey);
    if (records.get(record.key) === record) records.delete(record.key);
    if (state.entities.get(record.actor.id) === record.actor) state.entities.delete(record.actor.id);
    // Let an in-progress composer unwind its own temporary objects before retiring the boundary.
    if (record.status === 'preparing') return;
    releaseRecordRoot(record);
  }

  function releaseRecordRoot(record) {
    const { root } = record;
    if (!root) return;
    if (rigidCohort?.roots.delete(root)) maintainRigidBatch();
    if (state.entities.get(record.actor.id) === record.actor) state.entities.delete(record.actor.id);
    record.root = null;
    byRoot.delete(root);
    record.poolRecord.mesh = null;
    // A claimed stock root keeps its authored slots across transfer. The next accepted
    // roster omits those slots from pool sync until a new life claims the parked root.
    if (!disposed && record.stock && record.claimed && stock.park(root)) return;
    if (record.actor.mesh === root) record.actor.mesh = null;
    root.removeFromParent();
    disposeDetachedObject(root, state);
  }

  function selectAdventureResidency(roster, candidate, cameraFrame) {
    const { observation, adventureScene, line, acquisition } = candidate;
    adventurePins.clear();
    const pinLife = (id, generation) => {
      const actor = roster.byId.get(id);
      if (actor?.worldEpoch === observation.epoch && actor.occupantGeneration === generation) adventurePins.add(id);
    };
    const tether = line?.tether;
    if (tether?.active === true) {
      pinLife(tether.sourceId, tether.sourceGeneration);
      pinLife(tether.targetId, tether.targetGeneration);
    }
    const target = acquisition?.selected;
    if (target) pinLife(target.targetId, target.occupantGeneration);
    if (liveBounds) frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const tiers = classifyAdventurePlaces(roster, adventureScene, cameraFrame, observation.simTime,
      (id, generation) => {
        const actor = roster.byId.get(id);
        return actor?.occupantGeneration === generation ? records.get(pictureActorLifeKey(actor))?.root : null;
      }, adventurePins, { opening: state.mode === 'loading', targetId: adventureScene.targetId,
        playerMaxSpeed: adventureScene.playerMaxSpeed, visibleLiveActor });
    if (!tiers) return null;
    fullAdventureView.current = roster;
    fullAdventureView.tiers = tiers;
    const { prefetchSeats } = fullAdventureView;
    prefetchSeats.clear();
    let edgeId;
    let edgeReady;
    for (const id of tiers.prefetch) {
      const actor = roster.byId.get(id);
      const record = records.get(pictureActorLifeKey(actor));
      if (record?.claimed || record?.status === 'rejected') continue;
      const ready = record?.status === 'ready' && optionalRecords.has(record);
      if (prefetchSeats.size === prefetchLimit) {
        // Retain the ready incumbent for a one-rank oscillation at the last
        // seat. A more urgent arrival always owns one of the earlier seats.
        if (ready && !edgeReady) {
          prefetchSeats.delete(edgeId);
          prefetchSeats.add(id);
        }
        break;
      }
      prefetchSeats.add(id);
      edgeId = id;
      edgeReady = ready;
    }

    for (const record of optionalRecords) {
      const { id } = record.actor;
      const actor = roster.byId.get(id);
      const sameLife = !!actor && pictureActorLifeKey(actor) === record.key;
      if (tiers.required.has(id) && sameLife) {
        // The same prepared boundary becomes ordinary required work. The actor
        // layer claims it when the full visible roster can submit.
        traceOptionalSeat(record, 'promoted');
        optionalRecords.delete(record);
      } else if (!tiers.prefetch.has(id) || !sameLife
          || (record.status !== 'rejected' && !prefetchSeats.has(id))) {
        releaseRecord(record, !sameLife ? 'life-changed' : tiers.prefetch.has(id) ? 'lost-seat' : 'left-runway');
      }
    }

    const selected = visibleAdventureView;
    const previousCount = selected.entities.length;
    selected.byId.clear();
    let count = 0;
    let changed = selected.epoch !== roster.epoch;
    for (const actor of roster.entities) {
      if (pictureAdventureActorUsesSpatialResidency(actor, adventureSpatialLiveActors) && !tiers.required.has(actor.id)) {
        const retained = records.get(pictureActorLifeKey(actor));
        if ((!tiers.keep.has(actor.id) && !tiers.prefetch.has(actor.id))
            || retained?.claimed !== true || retained.status !== 'ready') continue;
      }
      if (selected.entities[count] !== actor) changed = true;
      selected.entities[count++] = actor;
      selected.byId.set(actor.id, actor);
    }
    selected.entities.length = count;
    selected.epoch = roster.epoch;
    selected.coverageTick = roster.coverageTick;
    if (changed || count !== previousCount) selected.residencyRevision++;
    return selected;
  }

  // True means one optional preparation is live. The held opening can drain
  // its nearest arrivals without exposing or advancing an incomplete picture.
  function prepareOneAdventurePlace(limit = prefetchLimit) {
    if (!fullAdventureView.tiers) return false;
    let preparedCount = 0;
    for (const record of optionalRecords) {
      if (record.status === 'preparing') return true;
      if (record.status === 'ready') preparedCount++;
    }
    if (preparedCount >= limit) return false;
    const { current, prefetchSeats } = fullAdventureView;
    for (const id of prefetchSeats) {
      const actor = current.byId.get(id);
      if (!actor || records.has(pictureActorLifeKey(actor))) continue;
      const record = takePlaceReserve(actor) ?? requestRecord(actor);
      optionalRecords.add(record);
      traceOptionalSeat(record, 'started');
      if (record.status === 'ready') traceOptionalSeat(record, 'ready');
      return true;
    }
    return false;
  }

  function watchMesh(mesh) {
    let draw = drawsByMesh.get(mesh);
    if (draw) return draw;
    draw = { mesh, stamp: -1, colorStamp: -1, callsBefore: NaN };
    drawsByMesh.set(mesh, draw);
    const { onBeforeRender, onAfterRender } = mesh;
    if (rigidTrial || !opaqueCensusDone) {
      draw.rigidHookSafe = onBeforeRender === THREE.Object3D.prototype.onBeforeRender
        && onAfterRender === THREE.Object3D.prototype.onAfterRender && mesh.frustumCulled !== false;
    }
    function isWorldDraw(drawingRenderer, drawnScene, drawnCamera, geometry, material) {
      return colorTarget && drawingRenderer === renderer && drawnScene === scene && drawnCamera === camera
        && renderer.getRenderTarget() === colorTarget && graph.sceneTarget === colorTarget
        && geometry === mesh.geometry && (material?.colorWrite === true || material?.depthWrite === true);
    }
    function isNormalDraw(drawingRenderer, drawnScene, drawnCamera, geometry, material) {
      return rigidTrial && drawingRenderer === renderer && drawnScene === scene && drawnCamera === camera
        && renderer.__sfGraphNormalPass === true && !renderer.__sfExactTargetTouch
        && renderer.getRenderTarget() === graph.normalTarget && geometry === mesh.geometry
        && material === graph.normalMaterial && material.colorWrite === true;
    }
    mesh.onBeforeRender = function (...args) {
      onBeforeRender.apply(this, args);
      draw.callsBefore = (isWorldDraw(...args) || isNormalDraw(...args)) ? renderer.info.render.calls : NaN;
    };
    mesh.onAfterRender = function (...args) {
      onAfterRender.apply(this, args);
      if (isWorldDraw(...args) && renderer.info.render.calls > draw.callsBefore) {
        draw.stamp = drawStamp;
        if (args[4]?.colorWrite === true) {
          if (!opaqueCensusDone || (rigidTrial && !rigidAttempted)) {
            draw.colorCalls = (draw.colorStamp === drawStamp ? draw.colorCalls : 0)
              + renderer.info.render.calls - draw.callsBefore;
          }
          draw.colorStamp = drawStamp;
        }
      }
      if (isNormalDraw(...args) && renderer.info.render.calls > draw.callsBefore) draw.normalStamp = drawStamp;
      draw.callsBefore = NaN;
    };
    if (draw.rigidHookSafe) {
      draw.rigidBeforeRender = mesh.onBeforeRender;
      draw.rigidAfterRender = mesh.onAfterRender;
    }
    return draw;
  }

  function watchDrawables(record, dataRoot) {
    function visit(mesh) {
      // The staging boundary itself stays hidden until the complete roster is ready.
      if (mesh !== dataRoot && mesh.visible === false) return;
      if (mesh.isMesh && mesh.geometry && mesh.material) record.draws.push(watchMesh(mesh));
      for (const child of mesh.children) visit(child);
    }
    visit(dataRoot);
  }

  function hasDrawables(record) {
    return record.draws.length || visitAuthoredInstancePoolOwnerSlots(scene, record.root, () => {});
  }

  function bindRoot(record, root) {
    const { actor } = record;
    record.root = root;
    root.userData.presentationEntityId = actor.id;
    root.userData.presentationEntityType = actor.type;
    root.userData.presentationOccupantGeneration = actor.occupantGeneration;
    actor.mesh = root;
    byRoot.set(root, record);
    state.entities.set(actor.id, actor);
    root.visible = false;
    scene.add(root);
  }

  const refusalText = value => value == null ? undefined : String(value).slice(0, 320);

  function rejectRecord(record, reason, details = {}) {
    const { actor } = record;
    record.failure = { ...details, id: actor.id, generation: actor.occupantGeneration,
      epoch: actor.worldEpoch, birthTick: actor.birthTick, appearanceRevision: actor.appearanceRevision,
      kind: actor.type, key: actor.visualRecipe.key, phase: record.stage, reason: refusalText(reason) };
    record.status = 'rejected';
    onRejected(record.failure);
  }

  function takeStock(record) {
    const { actor } = record;
    if (actor.farResident) return null;
    const root = stock.take(actor);
    if (!root) return null;
    bindRoot(record, root);
    watchDrawables(record, root.userData.hull ?? root);
    if (!hasDrawables(record)) {
      record.stage = 'stock-bind';
      root.removeFromParent();
      disposeDetachedObject(root, state);
      state.entities.delete(actor.id);
      record.root = null;
      rejectRecord(record, 'Stock has no authored drawables');
      return false;
    }
    record.status = 'ready';
    record.stock = true;
    return root;
  }

  async function prepareRecord(record) {
    const { actor, controller } = record;
    const isActive = () => !disposed && !signal.aborted && !controller.signal.aborted
      && records.get(record.key) === record && !renderer.getContext().isContextLost();
    let upgradeStatus;
    try {
      if (!isActive()) return;
      if (takeStock(record) !== null) return;
      if (actor.type === 'asteroid' && actor.data.authoredGeologySkin !== true) {
        record.stage = 'rock-surface-maps';
        await rockSurfaceLibrary.preload();
      }
      if (!isActive()) return;
      record.stage = 'build-root';
      const root = build(actor);
      if (!root) throw new Error('No exact actor root');
      bindRoot(record, root);
      const upgrade = root.userData.requestAuthoredUpgrade;
      let observedRoot = root;
      if (typeof upgrade === 'function') {
        record.stage = 'authored-upgrade';
        const upgraded = upgrade(renderer, scene, {
          signal: controller.signal, lodLevel: 'lod0', admissionVisible: true,
          upgradeJobKey: record.key, isResidencyOwnerActive: isActive,
        });
        pumpAuthoredUpgradeQueue(scene);
        const receipt = await upgraded;
        upgradeStatus = receipt?.status;
        if (!isActive()) return;
        if (root.userData.authoredAssetState !== 'authored') {
          throw new Error(`Authored ${actor.type} did not become ready (${upgradeStatus || 'missing receipt'})`);
        }
        observedRoot = root.userData.hull;
      }
      if (!observedRoot?.isObject3D || (actor.type === 'ship' && root.userData.authoredAssetState !== 'authored')) {
        throw new Error('No authored draw root');
      }
      record.stage = 'gpu-residency';
      const residency = await admission.prepareAuthoredGpuResidency(observedRoot, { isActive });
      if (!isActive()) return;
      if (residency.skipped) throw new Error(`Incomplete actor residency (${residency.reason})`);
      watchDrawables(record, observedRoot);
      if (!hasDrawables(record)) throw new Error('No authored drawables');
      if (record.reserveKey?.startsWith('spectrum:')) root.removeFromParent();
      record.status = 'ready';
      traceOptionalSeat(record, 'ready');
    } catch (error) {
      if (isActive()) {
        const { authoredAssetState, authoredFallbackReason, authoredFallbackMessage } = record.root?.userData ?? {};
        let assetFailure;
        if (authoredFallbackReason === 'place-load-unavailable') {
          const file = resolvePlaceFileForEntity(actor);
          if (file) {
            const url = PART_LIBRARY_CONTRACT.releaseRoot + file;
            const failure = await getAuthoredAssetDiagnostic(renderer, url, 'place');
            if (failure) assetFailure = { url, code: refusalText(failure.code), message: refusalText(failure.message || failure) };
          }
        }
        if (!isActive()) return;
        rejectRecord(record, error?.message || error, { upgradeStatus, authoredAssetState, authoredFallbackReason,
          authoredFallbackMessage: refusalText(authoredFallbackMessage), assetFailure });
        // Keep the life-scoped failure for a later required selection. It
        // owns neither GPU resources nor one of the speculative slots.
        traceOptionalSeat(record, 'released', 'rejected');
        releaseRecordRoot(record);
      }
    } finally {
      if (record.status === 'preparing') {
        record.status = 'cancelled';
        releaseRecord(record);
      }
    }
  }

  function streamLifeDiagnostic(actor, phase) {
    const record = records.get(pictureActorLifeKey(actor));
    const unknown = reason => ({ disposition: 'unknown', eligibility: 'unknown', reason });
    if (!record) return unknown('no-exact-life-record');
    if (record.status === 'preparing') {
      return { disposition: 'pending', eligibility: 'unknown', reason: record.stage,
        stock: describeFoundryFlightStock(actor, renderer, scene, state) };
    }
    if (record.status === 'rejected') {
      return { disposition: 'rejected', eligibility: 'unknown', reason: record.failure?.reason ?? record.stage };
    }
    // Foundry advances the chase camera and poses only after the roster can
    // submit. A blocked picture has no exact candidate frustum to inspect.
    if (phase !== 'confirmed' || !record.root || !record.claimed) return unknown('no-confirmed-life-pose');
    const root = record.root;
    if (root !== actors.rootFor(actor.id, actor.occupantGeneration)) return unknown('no-confirmed-life-root');
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const poolProxies = new Set();
    let visible = false;
    let submittedColor = false;
    let missedSlot = false;
    let culled = false;
    let missingBounds = false;
    const hasColor = mesh => {
      const color = material => material?.visible === true && material.colorWrite === true;
      return Array.isArray(mesh.material)
        ? mesh.geometry?.groups?.some(group => color(mesh.material[group.materialIndex]))
        : color(mesh.material);
    };
    const inView = (mesh, layerSource) => {
      if (!layerSource.layers.test(camera.layers)) { culled = true; return false; }
      const sphere = mesh.boundingSphere ?? mesh.geometry?.boundingSphere;
      if (!sphere) { missingBounds = true; return false; }
      if (!frustum.intersectsObject(mesh)) { culled = true; return false; }
      visible = true;
      return true;
    };
    visitAuthoredInstancePoolOwnerSlots(scene, root, (mesh, proxy, _index, submitted, eligible) => {
      poolProxies.add(proxy);
      if (!eligible || !hasColor(mesh) || !inView(proxy, mesh)) return;
      if (!submitted) missedSlot = true;
      if (submitted && record.poolColorStamp === drawStamp) submittedColor = true;
    });
    for (const draw of record.draws) {
      const { mesh } = draw;
      if (poolProxies.has(mesh) || !hasColor(mesh)) continue;
      let node = mesh;
      while (node && node !== scene && node.visible) node = node.parent;
      if (node !== scene || !inView(mesh, mesh)) continue;
      if (draw.colorStamp === drawStamp) submittedColor = true;
    }
    if (submittedColor) return { disposition: 'drawn', eligibility: 'visible', reason: 'native-color' };
    if (visible) return { disposition: 'no-color', eligibility: 'visible',
      reason: missedSlot ? 'visible-pool-slot-not-submitted' : 'visible-life-without-native-color' };
    if (culled && !missingBounds) return { disposition: 'culled', eligibility: 'culled', reason: 'outside-camera-or-layers' };
    return unknown(missingBounds ? 'missing-confirmed-drawable-bounds' : 'no-confirmed-color-drawable');
  }

  function requestRecord(actor, reserveKey = null) {
    const key = pictureActorLifeKey(actor);
    // The accepted view mutates its retained rows. The queued composer needs
    // its own copy of the recipe and the exact data for this occupant.
    const spec = { ...actor, data: { ...actor.data }, pos: { ...actor.pos }, vel: { ...actor.vel } };
    const record = { key, actor: spec, reserveKey, root: null, draws: [], poolRecord: { mesh: null, renderDirty: true },
      status: 'preparing', stage: 'queued', controller: new AbortController(), claimed: false, poolColorStamp: -1 };
    records.set(key, record);
    if (takeStock(record) === null) preparation = preparation.then(() => prepareRecord(record));
    return record;
  }

  function matchesSpectrumRecipe(actor, spectrum) {
    return spectrum && actor.visualRecipe === spectrum && actor.type === spectrum.type
      && actor.alive === true && !actor.isAdventurePlace && actor.radius === spectrum.radius
      && actor.team === spectrum.team && actor.factionId === spectrum.factionId
      && !actor.data.worldSitePresentation
      && Object.keys(spectrum.data).every(key => actor.data[key] === spectrum.data[key]);
  }

  function matchesSpectrumComposition(actor, spectrum) {
    const options = { releaseMode: true };
    return matchesSpectrumRecipe(actor, spectrum)
      && authoredCompositionFingerprintForEntity(actor, options)
        === authoredCompositionFingerprintForEntity({ ...spectrum, id: actor.id }, options);
  }

  function takePlaceReserve(actor) {
    const spectrum = adventureSpectrumRecipe(actor.visualRecipe.key);
    const spectrumMatch = matchesSpectrumRecipe(actor, spectrum);
    const record = placeReserves.get(spectrumMatch ? `spectrum:${spectrum.key}` : actor.data.reactivePlaceKey);
    if (!record) return null;
    const options = { releaseMode: true };
    const matches = record.status === 'ready' && record.actor.worldEpoch === actor.worldEpoch
      && (spectrumMatch || (actor.isAdventurePlace && actor.source === 'entity')) && !actor.data.worldSitePresentation
      && authoredCompositionFingerprintForEntity({ ...record.actor, id: actor.id }, options)
        === authoredCompositionFingerprintForEntity(actor, options);
    if (!matches) {
      releaseRecord(record);
      return null;
    }
    placeReserves.delete(record.reserveKey);
    record.reserveKey = null;
    records.delete(record.key);
    state.entities.delete(record.actor.id);
    Object.assign(record.actor, actor, { mesh: record.root, data: { ...actor.data },
      pos: { ...actor.pos }, vel: { ...actor.vel } });
    record.key = pictureActorLifeKey(actor);
    record.root.userData.presentationEntityId = actor.id;
    record.root.userData.presentationOccupantGeneration = actor.occupantGeneration;
    records.set(record.key, record);
    state.entities.set(actor.id, record.actor);
    if (spectrumMatch) scene.add(record.root);
    return record;
  }

  const actors = createPictureActorLayer({
    admissionGeneration, lifecycleGeneration,
    readPrepareRefusal: actor => records.get(pictureActorLifeKey(actor))?.failure,
    canRebind(previous, actor) {
      if (!combineAdventure || previous?.fieldResident !== true || actor.fieldResident === true
        || actor.type !== 'asteroid' || previous.id !== actor.id || previous.radius !== actor.radius
        || actor.fieldRockSourceLife !== previous.fieldRockLife
        || previous.data.authoredGeologySkin || actor.data.authoredGeologySkin
        || previous.data.opticMaterial || actor.data.opticMaterial) return false;
      return previous.data.typeId === actor.data.typeId && previous.data.substance === actor.data.substance
        && previous.data.material === actor.data.material && previous.data.tint === actor.data.tint
        && previous.data.variant === actor.data.variant && previous.data.materialVariant === actor.data.materialVariant
        && previous.data.authoredBoulderId === actor.data.authoredBoulderId;
    },
    rebind(root, actor) {
      const record = byRoot.get(root);
      records.delete(record.key);
      record.key = pictureActorLifeKey(actor);
      Object.assign(record.actor, actor, { data: { ...actor.data }, pos: { ...actor.pos }, vel: { ...actor.vel },
        fieldResident: false, fieldRockLife: undefined });
      root.userData.presentationOccupantGeneration = actor.occupantGeneration;
      records.set(record.key, record);
    },
    beginRoster(view) {
      for (const record of records.values()) {
        const actor = view.byId.get(record.actor.id);
        if ((!actor || pictureActorLifeKey(actor) !== record.key) && !record.claimed
          && !record.reserveKey && !optionalRecords.has(record)) {
          releaseRecord(record);
        }
      }
    },
    prepare(actor) {
      const key = pictureActorLifeKey(actor);
      let record = records.get(key) ?? takePlaceReserve(actor);
      if (!record) {
        // A detached speculative job cannot occupy the queue ahead of a newly
        // required life that the next picture must show.
        for (const optional of optionalRecords) {
          if (optional.status === 'preparing') releaseRecord(optional, 'required-preemption');
        }
        record = requestRecord(actor);
      }
      if (record.status === 'ready') {
        record.claimed = true;
        return record.root;
      }
      return record.status === 'rejected' ? false : null;
    },
    attach(root) { root.visible = true; },
    pose(root, actor) {
      if (!actor.isAdventurePlace && !actor.fieldResident && !actor.farResident) {
        return applyRepresentativeActorPose(root, actor, origin);
      }
      const pos = ledgerAwarePos(actor, state);
      root.position.set(pos.x - origin.x, 0, pos.z - origin.z);
      root.rotation.y = -actor.rot;
      if (root.matrixAutoUpdate === false) root.updateMatrix();
      if (actor.data.worldSitePresentation && root.userData.livingMachineAwake !== false) {
        root.userData.updateWorldSitePresentation?.(actor, state.simTime, worldSiteA11y);
      }
      return true;
    },
    release(root) { releaseRecord(byRoot.get(root)); },
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    snapshot = null;
    selectedRoster = null;
    rigidBatch?.dispose();
    rigidBatch = rigidCohort = null;
    stock?.dispose();
    cancelAuthoredUpgradeQueue(scene, 'packet-actor-owner-disposed');
    actors.dispose();
    for (const record of records.values()) releaseRecord(record);
    factory.disposeOwnedRockMaterials();
    factory.disposeOwnedChromeMaterials();
    rockSurfaceLibrary.dispose();
    unbind();
  }
  signal.addEventListener('abort', dispose, { once: true });

  function watchPoolDraw(mesh) { watchMesh(mesh); }

  function retireRigidBatch() {
    rigidBatch?.dispose();
    rigidBatch = rigidCohort = null;
  }

  function keepRigidTarget() {
    if (!rigidCohort || disposed || signal.aborted || renderer.getContext().isContextLost()) return false;
    if (!supportsRigidShadows()) return false;
    const { color, normal, width, height } = rigidCohort;
    return graph.sceneTarget === color && graph.normalTarget === normal && color.width === width && color.height === height;
  }

  function maintainRigidBatch() {
    if (!rigidBatch) return;
    if (!keepRigidTarget() || !rigidCohort.roots.size) {
      retireRigidBatch();
      return;
    }
    syncFoundryRigidBatchPose(rigidBatch, [...rigidCohort.roots]);
    rigidProjectionStamp = rigidProjection.sync(rigidBatch) ? drawStamp : -1;
  }

  function watchRigidDraw(mesh) {
    const proof = { colorStamp: -1, color: new Set() };
    rigidProofs.set(mesh, proof);
    const { onBeforeRender, onAfterRender } = mesh;
    let beforeCalls;
    mesh.onBeforeRender = function (...args) {
      onBeforeRender.apply(this, args);
      beforeCalls = renderer.info.render.calls;
    };
    mesh.onAfterRender = function (...args) {
      onAfterRender.apply(this, args);
      if (args[0] !== renderer || args[1] !== scene || args[2] !== camera || renderer.__sfExactTargetTouch
        || renderer.info.render.calls <= beforeCalls || args[4]?.colorWrite !== true) return;
      if (renderer.getRenderTarget() !== graph.sceneTarget) return;
      const ids = mesh._indirectTexture?.image?.data;
      const count = mesh._multiDrawCount;
      if (!ids || !Number.isSafeInteger(count) || count < 1 || count > ids.length) return;
      if (proof.colorStamp !== drawStamp) proof.color.clear();
      for (let i = 0; i < count; i++) proof.color.add(ids[i]);
      proof.colorStamp = drawStamp;
    };
  }

  function startRigidBatch() {
    const tick = snapshot?.observation.coverageTick;
    if (!rigidTrial || rigidAttempted || wavePlan?.wave !== 12 || !(tick >= 220)) return;
    rigidAttempted = true;
    const attempt = 1;
    let lastVisitedGroup;
    let settled = false;
    const reportTerminal = details => {
      if (settled) return;
      settled = true;
      onRigidTrial?.({ phase: 'terminal', attempt, tick, ...details, ...(lastVisitedGroup ? { lastVisitedGroup } : null) });
    };
    onRigidTrial?.({ phase: 'start', attempt, tick, status: 'started' });
    if (!rigidProjection) {
      reportTerminal({ status: 'skipped', reason: 'vertex-uniform-capacity', directlyEligible: 0, groups: 0 });
      return;
    }
    if (!supportsRigidShadows()) {
      reportTerminal({ status: 'skipped', reason: 'unsupported-shadow-mode', directlyEligible: 0, groups: 0 });
      return;
    }
    if (typeof admission.prepareRigidBatch !== 'function') {
      reportTerminal({ status: 'skipped', reason: 'admission-unavailable', directlyEligible: 0, groups: 0 });
      return;
    }
    const roots = new Set();
    const sources = new Set();
    for (const actor of selectedRoster.entities) {
      const root = actors.rootFor(actor.id, actor.occupantGeneration);
      for (const draw of byRoot.get(root)?.draws ?? []) {
        const { mesh } = draw;
        if (draw.colorStamp !== drawStamp || draw.colorCalls !== 1 || !rigidSourceEligible(mesh)) continue;
        roots.add(root);
        sources.add(mesh);
      }
    }
    const color = graph.sceneTarget;
    rigidCohort = { roots, color, normal: graph.normalTarget, width: color.width, height: color.height };
    rigidBatch = createRetainedRigidOpaqueBatchController({
      scene, assumeUniqueRoots: true,
      maxGroupSources: rigidViewLimit,
      retirePendingGroups: true,
      selectSource: source => sources.has(source),
      isRenderHookSafe: rigidSourceEligible,
      capturePreparationGuard: () => keepRigidTarget,
      prepare: async (meshes, { isActive, isGroupActive, visitCandidateSources }) => {
        for (const [index, mesh] of meshes.entries()) {
          if (!isActive()) return false;
          if (!isGroupActive(mesh)) continue;
          const noteProgress = onRigidTrial ? (pass, step) => {
            if (isGroupActive(mesh)) lastVisitedGroup = { index: index + 1, count: meshes.length, pass, step };
          } : undefined;
          noteProgress?.('color', 'seed-view');
          // The original source draws with its authored depth material during
          // the native shadow traversal. The retained mesh only receives shadows.
          mesh.castShadow = false;
          if (!rigidProjection.prepare(mesh, visitCandidateSources)) {
            return { skipped: true, reason: 'exact-model-view-slots-unavailable' };
          }
          const prepared = await admission.prepareRigidBatch(mesh, {
            isActive: () => isGroupActive(mesh),
            colorOnly: true,
            onProgress: noteProgress,
            refreshColorView: () => rigidProjection.refreshCandidate(mesh, visitCandidateSources),
          });
          if (!isActive()) return false;
          if (!isGroupActive(mesh)) continue;
          if (prepared !== true) return { skipped: true, reason: 'exact-gpu-admission-declined' };
          watchRigidDraw(mesh);
          noteProgress?.('color', 'ready');
        }
        return true;
      },
    });
    const reportTrial = result => {
      reportTerminal({ status: result?.status ?? 'failed', reason: result?.lastReason ?? 'request-rejected',
        directlyEligible: result?.eligibleMeshes ?? 0, groups: result?.groups ?? 0,
        selectedLeaves: sources.size, ...(result?.lastError ? { detail: result.lastError } : null) });
    };
    const result = rigidBatch.request([...roots], { onPreparationCancelled: reportTrial });
    if (typeof result?.then === 'function') result.then(reportTrial, () => reportTrial());
    else reportTrial(result);
  }

  function rigidSourceEligible(mesh) {
    const draw = drawsByMesh.get(mesh);
    return draw?.rigidHookSafe === true && mesh.onBeforeRender === draw.rigidBeforeRender
      && mesh.onAfterRender === draw.rigidAfterRender && mesh.frustumCulled !== false && mesh.material?.allowOverride === true
      && mesh.material.depthWrite === true && mesh.material.colorWrite === true && supportsRigidShadows();
  }

  function supportsRigidShadows() {
    const shadow = renderer.shadowMap;
    return !shadow.enabled || shadow.type === THREE.PCFShadowMap;
  }

  function withWorldShadows(draw) {
    if (!rigidBatch?.hasActiveSources() || !keepRigidTarget()) return draw();
    const result = rigidBatch.withOriginalCasterLayers(draw);
    rigidShadowStamp = drawStamp;
    return result;
  }

  function withWorldNormals(draw) {
    return rigidBatch.withOriginalNormalSources(draw);
  }

  function confirmRigidBatch() {
    if (!rigidBatch?.hasActiveSources()) return true;
    if (!keepRigidTarget() || rigidProjectionStamp !== drawStamp) return false;
    if (renderer.shadowMap.enabled && rigidShadowStamp !== drawStamp) return false;
    if (rigidCoverageStamp === drawStamp) return true;
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let complete = true;
    let sourceSlots = 0;
    let colorSlots = 0;
    let normalSlots = 0;
    let colorBatches = 0;
    rigidBatch.visitActiveSources((source, mesh, slot, visible) => {
      if (!complete) return;
      const proof = rigidProofs.get(mesh);
      const selected = visible && camera.layers.isEnabled(0)
        && (!source.frustumCulled || frustum.intersectsObject(source));
      const colorSubmitted = proof?.colorStamp === drawStamp && proof.color.has(slot);
      const draw = drawsByMesh.get(source);
      const normalSubmitted = draw.normalStamp === drawStamp;
      sourceSlots++;
      if (selected !== colorSubmitted || (graph.options.ao && selected !== normalSubmitted)) {
        complete = false;
      } else if (selected) {
        colorSlots++;
        if (proof.confirmedColorStamp !== drawStamp) {
          proof.confirmedColorStamp = drawStamp;
          colorBatches++;
        }
        if (normalSubmitted) normalSlots++;
        draw.stamp = drawStamp;
        draw.colorStamp = drawStamp;
      }
    });
    if (complete) {
      Object.assign(rigidCoverage, { sourceSlots, colorSlots, normalSlots, colorBatches });
      rigidCoverageStamp = drawStamp;
    }
    return complete;
  }

  function recordOpaqueCensus() {
    const tick = snapshot?.observation.coverageTick;
    if (opaqueCensusDone || wavePlan?.wave !== 12 || !(tick >= 220)) return;
    opaqueCensusDone = true;
    const chunks = new Set();
    const poolMeshes = new Set();
    const direct = new Set();
    for (const actor of selectedRoster.entities) {
      const root = actors.rootFor(actor.id, actor.occupantGeneration);
      for (const draw of byRoot.get(root)?.draws ?? []) {
        if (draw.colorStamp === drawStamp && draw.colorCalls === 1
          && !draw.mesh.isInstancedMesh && !draw.mesh.isBatchedMesh) direct.add(draw.mesh);
      }
      visitAuthoredInstancePoolOwnerSlots(scene, root, (mesh, proxy, index, submitted, eligible, chunk) => {
        const draw = drawsByMesh.get(mesh);
        if (!eligible || !submitted || draw?.colorStamp !== drawStamp) return;
        poolMeshes.add(mesh);
        if (draw.colorCalls === 1) chunks.add(chunk);
      });
    }
    const multiDrawExtension = supportsOpaqueMaterialBatch(renderer.getContext());
    const multiDraw = multiDrawExtension && renderer.extensions?.has('WEBGL_multi_draw') === true;
    const player = snapshot.actors.byId.get(snapshot.observation.playerId);
    const pools = countOpaqueChunkConsolidation(chunks, {
      playerX: player.pos.x - origin.x, playerZ: player.pos.z - origin.z, castRadius: censusCastRadius, multiDraw,
    });
    const directPlan = planRigidOpaqueBatchSpecimenGroups(selectedRoster.entities.map(actor =>
      actors.rootFor(actor.id, actor.occupantGeneration)), {
      isRenderHookSafe: mesh => direct.has(mesh) && drawsByMesh.get(mesh)?.rigidHookSafe === true,
    });
    let directEligible = 0;
    let directGroups = 0;
    let directSourceCalls = 0;
    let trialSources = 0;
    let trialGroups = 0;
    for (const { surfaces } of directPlan.groups) {
      directEligible += surfaces.length;
      if (surfaces.length < 2 || surfaces.length > OPAQUE_BATCH_MAX_INSTANCES) continue;
      let vertices = 0;
      let indices = 0;
      for (const geometry of new Set(surfaces.map(surface => surface.geometry))) {
        const count = geometry.getAttribute('position').count;
        vertices += count;
        indices += geometry.index?.count ?? count;
      }
      if (vertices > OPAQUE_BATCH_MAX_VERTS || indices > OPAQUE_BATCH_MAX_INDICES) continue;
      directGroups++;
      directSourceCalls += surfaces.length;
      const trialCount = surfaces.filter(rigidSourceEligible).length;
      if (trialCount >= 2) {
        trialGroups++;
        trialSources += trialCount;
      }
    }
    performance.mark(`sf.picture.opaqueCensus:${JSON.stringify({
      tick, multiDrawExtension, multiDraw, poolSubmittedChunks: poolMeshes.size, pools,
      directSingleDrawLeaves: direct.size, directEligible, directGroups, directSourceCalls,
      directCallsSaved: multiDraw ? directSourceCalls - directGroups : 0,
      trialGroups, trialSources, trialCallsSaved: multiDraw ? trialSources - trialGroups : 0,
    })}`);
  }

  return {
    async prepareAdventureVisualReserves(descriptor, isActive = () => true) {
      const current = () => !disposed && !signal.aborted && isActive() && bindAdventureSector(descriptor);
      if (!current()) return false;
      const spectrumKeys = [...(descriptor.pendingSpectrumRecipeKeys ?? [])];
      const requiredSpectrum = new Map();
      for (const spec of adventureReactivePlaceReserveSpecs(descriptor.sectorId)) {
        const actor = { ...spec, worldEpoch: descriptor.epoch, occupantGeneration: 1, birthTick: 0,
          appearanceRevision: 0, visualRecipe: { key: Number.MAX_SAFE_INTEGER } };
        const reserveKey = actor.data.reactivePlaceKey;
        if (!placeReserves.has(reserveKey)) placeReserves.set(reserveKey, requestRecord(actor, reserveKey));
      }
      for (const key of spectrumKeys) {
        const recipe = adventureSpectrumRecipe(key);
        if (recipe?.data.sectorId !== descriptor.sectorId) return false;
        const reserveKey = `spectrum:${key}`;
        const existing = placeReserves.get(reserveKey) ?? [...records.values()].find(record =>
          !record.reserveKey && record.actor.worldEpoch === descriptor.epoch
          && matchesSpectrumComposition(record.actor, recipe));
        if (existing) {
          requiredSpectrum.set(key, existing);
          continue;
        }
        const actor = { ...recipe, id: `adventure-place-reserve:${reserveKey}`, alive: true,
          worldEpoch: descriptor.epoch, occupantGeneration: 1, birthTick: 0, appearanceRevision: 0,
          visualRecipe: recipe, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
        const record = requestRecord(actor, reserveKey);
        placeReserves.set(reserveKey, record);
        requiredSpectrum.set(key, record);
      }
      await preparation;
      const activeKeys = descriptor.pendingSpectrumRecipeKeys ?? [];
      if (!current() || activeKeys.length !== spectrumKeys.length
          || spectrumKeys.some((key, index) => activeKeys[index] !== key)) return false;
      for (const [key, record] of requiredSpectrum) {
        if (records.get(record.key) !== record || record.status !== 'ready' || !record.root
          || !matchesSpectrumComposition(record.actor, adventureSpectrumRecipe(key))) return false;
        if (record.reserveKey && (placeReserves.get(record.reserveKey) !== record
          || record.root.parent !== null || record.root.visible)) return false;
      }
      return true;
    },
    prepareAdventureStock(descriptor) {
      if (!bindAdventureSector(descriptor)) return false;
      return stock.prepareAdventure(adventureTrafficVisualReserveRows(descriptor.sectorId, representativeCombatActorRecipe));
    },
    prepareWavePlan(plan) { if (!wavePlan) planStock(plan); },
    openingStockStatus(plan) { return stock?.openingStatus(plan.plan); },
    select(candidate, cameraFrame) {
      if (combineAdventure) factory.setChromeEnvironment(scene.environment);
      snapshot = null;
      selectedRoster = null;
      waitingForAssets = false;
      let roster = candidate?.actors;
      if (combineAdventure) {
        if (!bindAdventureScene(candidate)) return false;
        const descriptor = candidate.adventureScene;
        roster = combineAdventure(roster, descriptor);
        if (!roster) {
          onRejected({ kind: 'sector', reason: descriptor.placePicture?.reason ?? descriptor.fieldPicture?.reason
            ?? descriptor.farPicture?.reason ?? 'Invalid Adventure roster' });
          return false;
        }
        for (const record of placeReserves.values()) {
          const recipe = record.actor.visualRecipe;
          if (adventureSpectrumRecipe(recipe.key) === recipe
              && !descriptor.pendingSpectrumRecipeKeys?.includes(recipe.key)
              && !roster.entities.some(actor => actor.visualRecipe === recipe)) releaseRecord(record);
        }
      }
      state.simTime = combineAdventure ? candidate.observation.simTime : candidate.observation.coverageTick / 60;
      if (classifyAdventurePlaces) {
        roster = selectAdventureResidency(roster, candidate, cameraFrame);
        if (!roster) return false;
      }
      planStock(candidate.wavePlan, candidate.actors);
      if (candidate.foundryStreamHint) stock?.prepareStreamHint(candidate.foundryStreamHint);
      if (!actors.select(combineAdventure ? { ...candidate, actors: roster } : candidate)) {
        waitingForAssets = actors.waitingForAssets;
        return false;
      }
      if (classifyAdventurePlaces && state.mode === 'loading' && !openingPrefetchDone) {
        const clock = now();
        openingPrefetchStart ??= clock;
        if (clock - openingPrefetchStart < ADVENTURE_OPENING_PLACE_PREFETCH_MS
            && prepareOneAdventurePlace(Math.min(ADVENTURE_OPENING_PLACE_PREFETCH_LIMIT, prefetchLimit))) {
          waitingForAssets = true;
          return false;
        }
        // Once the visible roster has completed, optional work may never
        // consume the enclosing worker's entire opening deadline.
        openingPrefetchDone = true;
      }
      drawStamp++;
      snapshot = candidate;
      selectedRoster = roster;
      return true;
    },
    adventureResidency() {
      if (!fullAdventureView.tiers) return null;
      const tiers = fullAdventureView.tiers;
      return { manifest: fullAdventureView.current.entities.length, selected: visibleAdventureView.entities.length,
        requiredPlaces: tiers.required.size, prefetchPlaces: tiers.prefetch.size, keptPlaces: tiers.keep.size };
    },
    measureSubmittedAdventureAssetMemory() {
      const roots = [];
      for (const actor of selectedRoster?.entities ?? []) {
        const root = actors.rootFor(actor.id, actor.occupantGeneration);
        const record = root && byRoot.get(root);
        if (record?.claimed === true && record.status === 'ready' && root.parent === scene && root.visible) roots.push(root);
      }
      const { geometries, textures, uniqueBuffers, liveCpuBufferBytes, incrementalCpuBufferBytes, opaqueImages } =
        measureLivePackageCpuPayloads([{
          geometries: collectStartupGeometries(roots, { includeEmpty: true }),
          textures: collectStartupTextures(roots),
        }]);
      return { roots: roots.length, geometries, textures, uniqueBuffers, liveCpuBufferBytes,
        incrementalCpuBufferBytes, opaqueImages };
    },
    syncPools(player, castRadius) {
      if (!snapshot) return false;
      if (rigidBatch) maintainRigidBatch();
      if (!opaqueCensusDone) censusCastRadius = castRadius;
      poolFrame.frameId = drawStamp;
      poolFrame.authored.length = 0;
      for (const actor of selectedRoster.entities) {
        const record = byRoot.get(actors.rootFor(actor.id, actor.occupantGeneration));
        if (!record) return false;
        record.poolRecord.mesh = record.root;
        poolFrame.authored.push(record.poolRecord);
        visitAuthoredInstancePoolOwnerSlots(scene, record.root, watchPoolDraw);
      }
      // Use the accepted roster as the working set. The final picture clips slots with its camera.
      syncAuthoredInstancePools(scene, { entityFrame: poolFrame, playerX: player.pos.x - origin.x,
        playerZ: player.pos.z - origin.z, castRadius, castRadiusSq: castRadius * castRadius });
      colorTarget = graph.sceneTarget;
      return true;
    },
    get waitingForAssets() { return waitingForAssets; },
    get lastRefusal() { return actors.lastRefusal; },
    pendingLives({ requiredOnly = false } = {}) {
      const pending = [];
      for (const record of records.values()) {
        if (requiredOnly && optionalRecords.has(record)) continue;
        const { actor, status, stage, root } = record;
        if (status === 'preparing') pending.push({ id: actor.id, generation: actor.occupantGeneration,
          kind: actor.type, recipe: actor.visualRecipe.key, birthTick: actor.birthTick, stage,
          asset: actor.data.placeId ?? actor.data.defId ?? actor.data.typeId ?? null,
          authoredAssetState: root?.userData.authoredAssetState ?? null,
          ...(stock ? { stock: describeFoundryFlightStock(actor, renderer, scene, state) } : {}) });
        if (pending.length === 5) break;
      }
      return pending;
    },
    rootFor: actors.rootFor,
    streamLifeDiagnostic,
    hasSubmittedColor(id, generation) {
      const record = byRoot.get(actors.rootFor(id, generation));
      return !!record && (record.poolColorStamp === drawStamp
        || record.draws.some(draw => draw.colorStamp === drawStamp));
    },
    hasActiveRigidBatch() { return rigidBatch?.hasActiveSources() === true; },
    withWorldShadows,
    withWorldNormals,
    rigidBatchCoverage() { return rigidCoverageStamp === drawStamp ? rigidCoverage : null; },
    confirmRigidBatch,
    rollbackRigidBatch() {
      retireRigidBatch();
      drawStamp++;
    },
    confirm() {
      if (disposed || !snapshot) return false;
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const actor of selectedRoster.entities) {
        const root = actors.rootFor(actor.id, actor.occupantGeneration);
        const record = byRoot.get(root);
        if (!record) return false;
        let missingSlot;
        visitAuthoredInstancePoolOwnerSlots(scene, root, (mesh, proxy, index, submitted, eligible) => {
          if (!eligible) return;
          if (!mesh.layers.test(camera.layers) || (mesh.frustumCulled && mesh.boundingSphere
              && !frustum.intersectsObject(mesh))) {
            slotProofs.set(proxy, drawStamp);
            return;
          }
          if (!submitted || drawsByMesh.get(mesh)?.stamp !== drawStamp) {
            missingSlot ??= { name: mesh.name, index, submitted };
            return;
          }
          slotProofs.set(proxy, drawStamp);
          if (!proxy.geometry?.boundingSphere) proxy.geometry?.computeBoundingSphere();
          if (drawsByMesh.get(mesh)?.colorStamp === drawStamp
              && proxy.geometry?.boundingSphere && frustum.intersectsObject(proxy)) record.poolColorStamp = drawStamp;
        });
        if (missingSlot !== undefined) {
          onRejected({ id: actor.id, kind: actor.type, ...missingSlot, reason: 'Authored pool slot did not submit' });
          return false;
        }
        for (const { mesh, stamp } of record.draws) {
          if (stamp === drawStamp || slotProofs.get(mesh) === drawStamp || !mesh.layers.test(camera.layers)) continue;
          if (mesh.frustumCulled && mesh.geometry.boundingSphere && !frustum.intersectsObject(mesh)) continue;
          onRejected({ id: actor.id, kind: actor.type, name: mesh.name, reason: 'Authored mesh did not submit' });
          return false;
        }
      }
      return true;
    },
    didSubmit() {
      state.mode = 'flight';
      state.render.worldSubmittedFrames++;
      if (!opaqueCensusDone) {
        try { recordOpaqueCensus(); }
        catch (_) { performance.mark('sf.picture.opaqueCensus.error'); }
      }
      if (rigidTrial) startRigidBatch();
      if (traceTimeline && !rigidDrawObserved && rigidBatch?.hasActiveSources()) {
        rigidDrawObserved = true;
        const { hiddenSources, batches } = rigidBatch.getDiagnostics();
        performance.mark(`sf.picture.rigidBatchActive:${JSON.stringify({
          tick: snapshot.observation.coverageTick, hiddenSources, batches,
        })}`);
      }
      if (classifyAdventurePlaces) prepareOneAdventurePlace();
      if (onStockDraw) {
        for (const record of records.values()) {
          if (!record.stock || record.stockDrawn || (record.poolColorStamp !== drawStamp
              && !record.draws.some(draw => draw.colorStamp === drawStamp))) continue;
          const { actor } = record;
          onStockDraw({ id: actor.id, generation: actor.occupantGeneration, recipe: actor.visualRecipe.key,
            kind: actor.type, birthTick: actor.birthTick, coverageTick: snapshot.observation.coverageTick });
          record.stockDrawn = true;
        }
      }
    },
    dispose,
  };
}
