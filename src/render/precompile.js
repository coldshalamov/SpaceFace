import * as THREE from 'three';
import { releaseStaticBatchGeometryForObject } from './staticBatchGeometryCache.js';
import { SHIPS } from '../data/ships.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { WEAPONS } from '../data/weapons.js';
import { ENEMY_BY_ID, ENEMY_TYPES } from '../data/enemies.js';
import {
  MANIFEST_PASSES,
  MANIFEST_PASS_SCREEN,
  LEVEL_MODE_ADVENTURE,
  LEVEL_MODE_SWARM,
  adventureSectorManifest,
  levelManifest,
  manifestFamily,
  manifestProofLedger,
  needSetFor,
  setManifestLeanProbe,
  swarmRunEnemyIds,
} from './contentManifest.js';
import { currentResidencyContextGeneration } from './residencyManager.js';
import { leanPassesEnabled } from './leanDrawProof.js';
import { createVisualFactory } from './visualFactory.js';
import { installVisualOverrides } from './visualOverrides.js';
import {
  getAuthoredUpgradeQueueStats,
  holdAuthoredUpgradeQueueForFirstFlight,
  isInitialAuthoredCompositionEntity,
  pumpAuthoredUpgradeQueue,
  requestOpeningCompositionUpgrades,
  resumeAuthoredUpgradeQueueAfterOpening,
  shipArchetypeKeyForDefId,
  shipArchetypesForPrecompile,
  waitForAuthoredUpgradeQueueIdle,
} from './partsLibrary.js';
import { applyRealtimeCanopyPolicy } from './canopyMaterialPolicy.js';
import { build47aScenarioProp } from './scenarioProps47a.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { pacedBootShellYield } from '../core/bootShellPacing.js';
import { createWormholePipelineMesh } from './spaceBackground.js';
import { buildVfxPrecompileSalvoSliced, createVfxPrecompileSalvo, visiblePointLightBudget } from './vfx.js';
import { ensurePlumeNoiseVolume } from './thruster/volume/plumeNoiseVolume.js';
import { GAS_VOLUME_PAYLOAD_READY } from './combat/gas/gasVolumeData.js';
import { DENSITY_VOLUME_PAYLOAD_READY } from './combat/densityVolumeData.js';
import { createBombPresentationPrecompileMesh } from './bombPresentation.js';
import { createActionPrimitivePrecompileMesh } from './vfx/actionPrimitives.js';
export { visiblePointLightBudget };
import { waitForRockSurfaceLibraryReady } from './rockSurfaceLibrary.js';
import { opticCellBodyMaterial } from './opticCellPresentation.js';
import { createDynamicBufferCoordinator } from './dynamicBufferRanges.js';
import { compileScenePipelinesSafely } from './compilePipelinesSafely.js';
import { compileScenePipelinesForRenderTarget } from './bloom.js';
import { noteShadowCensusLightMutation } from './shadowDepthAdmission.js';
import { beginRigidBatchShadowWarm } from './rigidBatchShadowGate.js';
import { nocturneForScene } from './nocturne/bridge.js';
import { createBeaconLampPrecompileMesh } from './beaconLampLife.js';
import { arenaMaterials } from './arenaFinish.js';
import { createArenaStagePrecompileGroup } from './arenaSets/arenaStageSet.js';
import { createCanonicalShaderWarmupGroup } from './canonicalMaterials.js';
import { createStatusMatterPrewarmGroup } from './vfx/statusMatterVfx.js';
import { createFireHazardPrewarmGroup } from './vfx/hazardFireVfx.js';

const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));
const WEAPON_BY_ID = new Map(WEAPONS.map((weapon) => [weapon.id, weapon]));
const COMPILE_GRID_SPACING = 92;
export const POINT_LIGHT_BUDGET_STAGING_NAME = 'SF_Precompile_EventLight_Staging';
const compiledShipKeysByRenderer = new WeakMap();
const manifestProofRendererIds = new WeakMap();
let manifestProofRendererSerial = 0;

// The content manifest is pure data and cannot import the pass flag; the render side tells it
// whether lean is on, so an unmanifested body latches a miss under lean and records nothing in
// legacy.
setManifestLeanProbe(leanPassesEnabled);

/**
 * LEAN PASSES C2: the load-proof context token for `renderer`. Proofs made on one renderer or
 * one GPU context never vouch for another: the token changes with the renderer and with the
 * residency context generation (a context loss). The in-flight decision reads the same token.
 */
export function manifestProofContextFor(renderer) {
  if (!renderer || (typeof renderer !== 'object' && typeof renderer !== 'function')) return null;
  let id = manifestProofRendererIds.get(renderer);
  if (id == null) {
    manifestProofRendererSerial += 1;
    id = manifestProofRendererSerial;
    manifestProofRendererIds.set(renderer, id);
  }
  return `r${id}:g${currentResidencyContextGeneration()}`;
}

/**
 * The pass variants one precompile run actually linked. The non-incremental path with no host
 * compile links the screen variant (compileScenePipelinesSafely, null target) and the linear
 * off-screen variant (compileStagingLinearWorkspaceVariant). A host `preparePipelines` decides
 * for itself and says so with `options.proofPasses`; without that the run is taken as screen only
 * (main.js's title-dwell warm runs compileScenePipelinesSafely, the null target).
 */
export function manifestProofPassesFor(options = {}) {
  if (Array.isArray(options.proofPasses) && options.proofPasses.length) return options.proofPasses.slice();
  if (typeof options.preparePipelines === 'function') return [MANIFEST_PASS_SCREEN];
  return MANIFEST_PASSES.slice();
}

/**
 * Feed the content-manifest proof ledger from a finished precompile. Every hull whose program
 * family (shipArchetypeKeyForDefId) this renderer compiled is proven per id. `passes` is exactly
 * what was linked (see manifestProofPassesFor): never more, so a screen-only warm cannot vouch
 * for the off-screen variant the flight world draws. The global group (projectiles, the common
 * rock) proves nothing here: those families are own-lane (MANIFEST_OWN_LANE_FAMILIES) and the
 * in-flight decision never reads them.
 */
export function feedManifestProofFromPrecompile(renderer, {
  compiledShipKeys = compiledShipKeysFor(renderer),
  ledger = manifestProofLedger(),
  passes = MANIFEST_PASSES,
  presetId = 'medium',
} = {}) {
  const context = manifestProofContextFor(renderer);
  if (context == null) return { hulls: 0 };
  let hulls = 0;
  for (const enemy of ENEMY_TYPES) {
    if (!enemy || !enemy.id || !enemy.shipId) continue;
    if (!compiledShipKeys.has(shipArchetypeKeyForDefId(enemy.shipId, enemy.silhouette || enemy.id))) continue;
    ledger.noteProven('enemy-hull', enemy.id, passes, context);
    hulls += 1;
  }
  for (const ship of SHIPS) {
    if (!ship || !ship.id) continue;
    if (!compiledShipKeys.has(shipArchetypeKeyForDefId(ship.id, ''))) continue;
    ledger.noteProven('traffic-hull', ship.id, passes, context);
    ledger.noteProven('player-hull', ship.id, passes, context);
    hulls += 1;
  }
  if (hulls > 0) ledger.noteFeeder('precompile.ship-archetypes', { ok: true, context });
  // Receipt only: which closed content lists this warm covered, by their stable names (the loader
  // and the residency owner say load(manifestId) / prefetch(manifestId) with these).
  const needSet = needSetFor(presetId);
  const manifestIds = [LEVEL_MODE_SWARM, LEVEL_MODE_ADVENTURE]
    .map((levelId) => levelManifest({ tier: 'mode', levelId, presetId: needSet.id }).manifestId);
  return { hulls, context, manifestIds };
}

function openingRecipeValue(value) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(openingRecipeValue);
  if (typeof value !== 'object') return String(value);
  const result = {};
  for (const key of Object.keys(value).sort()) {
    const entry = value[key];
    if (typeof entry === 'function' || entry === undefined) continue;
    result[key] = openingRecipeValue(entry);
  }
  return result;
}

function openingScenarioMaterialRecipe(material) {
  return {
    name: String(material && material.name || ''),
    type: String(material && material.type || 'Material'),
    color: material && material.color && typeof material.color.getHexString === 'function'
      ? material.color.getHexString() : null,
    emissive: material && material.emissive && typeof material.emissive.getHexString === 'function'
      ? material.emissive.getHexString() : null,
    emissiveIntensity: Number(material && material.emissiveIntensity) || 0,
    roughness: Number(material && material.roughness) || 0,
    metalness: Number(material && material.metalness) || 0,
    opacity: Number.isFinite(Number(material && material.opacity)) ? Number(material.opacity) : 1,
    transparent: material && material.transparent === true,
    depthWrite: material && material.depthWrite !== false,
    side: Number(material && material.side) || 0,
    blending: Number(material && material.blending) || 0,
    programFamily: String(material && material.userData?.spacefaceProgramFamily || ''),
  };
}

/**
 * Publish the generated 47-A pod's producer-owned recipe before the exact opening census reads it.
 * Unlike authored GLBs it has no byte package, so its immutable leaf/material recipe is the hash
 * boundary. Renderer admission calls this producer helper; it does not synthesize provenance from
 * renderer counters or replace a package that the prop already owns.
 */
export function ensureOpeningGeneratedScenarioPropPackage(root) {
  const scenarioPod = !!root && root.userData?.scenarioAssetRef === 'asset.slice.civilian_pod';
  const generatedVisual = !!root && root.userData?.generatedVisualProducer === 'visual-factory-procedural';
  if (!scenarioPod && !generatedVisual) return null;
  if (root.userData.openingSubmissionPackage) return root.userData.openingSubmissionPackage;
  const leaves = [];
  root.traverse((object) => {
    if (!object || !object.geometry || !object.material) return;
    const geometry = object.geometry;
    const materials = Array.isArray(object.material) ? object.material.filter(Boolean) : [object.material];
    leaves.push({
      name: String(object.name || object.type || ''),
      type: String(object.type || ''),
      castShadow: object.castShadow === true,
      receiveShadow: object.receiveShadow === true,
      position: object.position && typeof object.position.toArray === 'function'
        ? object.position.toArray() : null,
      rotation: object.rotation
        ? [object.rotation.x, object.rotation.y, object.rotation.z, object.rotation.order]
        : null,
      scale: object.scale && typeof object.scale.toArray === 'function'
        ? object.scale.toArray() : null,
      geometry: {
        type: String(geometry.type || 'BufferGeometry'),
        parameters: openingRecipeValue(geometry.parameters || null),
        attributes: Object.keys(geometry.attributes || {}).sort().map((name) => {
          const attribute = geometry.attributes[name];
          return {
            name,
            itemSize: Number(attribute && attribute.itemSize) || 0,
            count: Number(attribute && attribute.count) || 0,
            normalized: attribute && attribute.normalized === true,
          };
        }),
        indexCount: Number(geometry.index && geometry.index.count) || 0,
        drawRange: geometry.drawRange
          ? { start: Number(geometry.drawRange.start) || 0, count: Number(geometry.drawRange.count) || 0 }
          : null,
      },
      materials: materials.map(openingScenarioMaterialRecipe),
    });
  });
  if (scenarioPod) {
    return stampOpeningSubmissionPackage(root, {
      schema: 'spaceface.scenario47aGeneratedPropProducer.v1',
      producer: 'scenario-47a-generated-prop',
      assetRef: root.userData.scenarioAssetRef,
      assetId: root.userData.assetId || null,
      renderContract: openingRecipeValue(root.userData.renderContract || null),
      leaves,
    }, {
      producer: 'scenario-47a-generated-prop',
      assetId: root.userData.assetId || 'SF_47A_CIVILIAN_POD',
    });
  }
  // Generated factory visuals (D157): the producer marker was set at the factory boundary when
  // this root was built — see stampBuiltVisual. The leaf recipe is the same recipe contract the
  // pod publishes, so a mounted beacons/drone/freighter hull proves producer provenance instead
  // of sitting unverified in the first picture. A root that later mounts an authored packaged
  // body keeps both boundaries: this recipe describes the procedural substrate, and the
  // packaged descendant carries its own loader-verified `spacefaceRenderPackage` identity.
  return stampOpeningSubmissionPackage(root, {
    schema: 'spaceface.generatedVisualProducerManifest.v1',
    producer: 'visual-factory-procedural',
    kind: String(root.userData.kind || ''),
    visualLanguage: String(root.userData.visualLanguage || ''),
    interactionKind: String(root.userData.interactionKind || ''),
    renderContract: openingRecipeValue(root.userData.renderContract || null),
    leaves,
  }, {
    producer: 'visual-factory-procedural',
    assetId: root.userData.assetId || root.name || 'generated-visual-root',
  });
}

export function countVisiblePointLights(scene) {
  let count = 0;
  if (!scene || typeof scene.traverseVisible !== 'function') return count;
  scene.traverseVisible((object) => { if (object && object.isPointLight === true) count++; });
  return count;
}

export function releaseVisiblePointLightBudget(scene) {
  const staging = scene && typeof scene.getObjectByName === 'function'
    ? scene.getObjectByName(POINT_LIGHT_BUDGET_STAGING_NAME)
    : null;
  if (!staging) return null;
  staging.removeFromParent();
  if (typeof staging.clear === 'function') staging.clear();
  noteShadowCensusLightMutation();
  return staging;
}

export function syncVisiblePointLightBudget(scene, video) {
  releaseVisiblePointLightBudget(scene);
  const nocturne = nocturneForScene(scene);
  const target = nocturne && Array.isArray(nocturne.pointLights)
    ? nocturne.pointLights.length
    : visiblePointLightBudget(video);
  const visible = countVisiblePointLights(scene);
  if (!scene || visible >= target) return null;
  const lightStaging = new THREE.Group();
  lightStaging.name = POINT_LIGHT_BUDGET_STAGING_NAME;
  scene.add(lightStaging);
  for (let i = visible; i < target; i++) {
    const standIn = new THREE.PointLight(0xffffff, 0, 400, 2.0);
    standIn.name = `SF_Precompile_EventLight_${i}`;
    standIn.position.set(i * 24, 10, 0);
    lightStaging.add(standIn);
  }
  noteShadowCensusLightMutation();
  return lightStaging;
}

/**
 * Chunked twin of syncVisiblePointLightBudget: the staging-group search and the
 * visible-light count share ONE iterative visible-subtree walk (the budget
 * staging group is skipped for counting, matching release-then-count), yielding
 * every `nodesPerSlice` visited nodes so a paced leg can drive the census on
 * its own slice clock instead of paying two atomic O(scene) traverses.
 */
export function* syncVisiblePointLightBudgetSteps(scene, video, nodesPerSlice = 512) {
  const every = Math.max(1, Math.floor(Number(nodesPerSlice) || 1));
  let staging = null;
  let visible = 0;
  if (scene) {
    // Stack entries carry ancestor visibility: the name search descends
    // everywhere (getObjectByName parity — a staging group re-parented under an
    // invisible holder still releases), while the light count keeps
    // traverseVisible semantics (invisible subtrees don't count lights).
    const stack = [[scene, true]];
    let sinceYield = 0;
    while (stack.length > 0) {
      const entry = stack.pop();
      const object = entry && entry[0];
      const ancestorVisible = entry[1];
      if (!object) continue;
      if ((++sinceYield % every) === 0) yield;
      if (object.name === POINT_LIGHT_BUDGET_STAGING_NAME) {
        // Found the stale group — it releases below; its stand-ins must not
        // count toward the live census (release-before-count semantics).
        staging = object;
        continue;
      }
      // traverseVisible parity: visibility inherits under `!== false` (an
      // undefined `.visible` reads visible), not `=== true`. The old strict
      // compare diverged both the count and the descent on the node's own bit.
      const nodeVisible = ancestorVisible && object.visible !== false;
      if (nodeVisible && object.isPointLight === true) visible += 1;
      const children = object.children;
      if (children) for (let i = children.length - 1; i >= 0; i -= 1) stack.push([children[i], nodeVisible]);
    }
  }
  if (staging) {
    staging.removeFromParent();
    if (typeof staging.clear === 'function') staging.clear();
    noteShadowCensusLightMutation();
  }
  const nocturne = nocturneForScene(scene);
  const target = nocturne && Array.isArray(nocturne.pointLights)
    ? nocturne.pointLights.length
    : visiblePointLightBudget(video);
  if (!scene || visible >= target) return null;
  const lightStaging = new THREE.Group();
  lightStaging.name = POINT_LIGHT_BUDGET_STAGING_NAME;
  scene.add(lightStaging);
  for (let i = visible; i < target; i++) {
    const standIn = new THREE.PointLight(0xffffff, 0, 400, 2.0);
    standIn.name = `SF_Precompile_EventLight_${i}`;
    standIn.position.set(i * 24, 10, 0);
    lightStaging.add(standIn);
  }
  noteShadowCensusLightMutation();
  return lightStaging;
}
/**
 * Warm the linear working-space program variants alongside the screen-target compile above.
 * Three keys every program on the active target's output color space: a null target compiles
 * the sRGB screen variants, while any bound HDR/graph target compiles the linear working-space
 * variants the live scene actually draws into (bloom.js keeps every RT texture linear). Without
 * this second compile the first live draw of each staged material links synchronously on the
 * driver — the first-sector pop-in/hitch the trail-instancing WebGL pin guards against.
 * The scratch target is never drawn into; only its (linear) working-space key matters.
 */
async function compileStagingLinearWorkspaceVariant(renderer, staging, camera, lightingScene) {
  if (!renderer || typeof renderer.compileAsync !== 'function') return null;
  if (typeof renderer.setRenderTarget !== 'function' || typeof renderer.getRenderTarget !== 'function') {
    return null;
  }
  let scratch = null;
  try {
    scratch = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, stencilBuffer: false });
    return await compileScenePipelinesForRenderTarget(
      renderer, scratch, staging, camera, lightingScene,
    );
  } catch (_) {
    return { skipped: true, reason: 'linear-workspace scratch compile unavailable' };
  } finally {
    if (scratch && typeof scratch.dispose === 'function') scratch.dispose();
  }
}

const pipelineKeepAliveByRenderer = new WeakMap();
const globalPipelinesCompiledByRenderer = new WeakSet();
const globalPrecompilePromiseByRenderer = new WeakMap();
const precompileGenerationByRenderer = new WeakMap();
// The Adventure opening warm's linked ship and station probes. A program stays linked only while a
// material that uses it lives, so the probes are parked here (not in the scene) after the title warm.
const openingKeepAliveByRenderer = new WeakMap();
// Spec keys whose probe is linked AND still held in the keep-alive group (the shared compiled-key set
// also marks probes the global warm disposed, so it cannot say "still retained").
const openingRetainedKeysByRenderer = new WeakMap();

export async function precompilePipelines(renderer, scene, camera, options = {}) {
  if (!renderer || !scene || !camera || typeof renderer.compileAsync !== 'function') {
    return { skipped: true, reason: 'compileAsync unavailable' };
  }
  const sector = options && options.sector || null;
  const includeGlobalPipelines = !sector || options.includeGlobalPipelines === true;
  const compiledShipKeys = compiledShipKeysFor(renderer);
  const shipSpecs = (sector ? shipSpecsForSector(sector) : allShipSpecsForPrecompile())
    .filter((spec) => !compiledShipKeys.has(spec.key));

  if (!shipSpecs.length && (!includeGlobalPipelines || globalPipelinesCompiledByRenderer.has(renderer))) {
    return { skipped: true, reason: 'already compiled' };
  }
  if (!sector && globalPrecompilePromiseByRenderer.has(renderer)) {
    return globalPrecompilePromiseByRenderer.get(renderer);
  }

  const generation = precompileGenerationFor(renderer);
  const run = precompileNow(
    renderer, scene, camera, shipSpecs, includeGlobalPipelines, compiledShipKeys, generation, options,
  );
  if (!sector) return rememberGlobalPrecompile(renderer, run);
  return run;
}

async function precompileNow(
  renderer, scene, camera, shipSpecs, includeGlobalPipelines, compiledShipKeys, generation, options = {},
) {
  const staging = new THREE.Group();
  staging.name = 'SF_Precompile_Staging';
  staging.userData.precompileStaging = true;
  staging.position.set(-50000, -50000, -50000);
  scene.add(staging);
  let lightStaging = null;
  let canopyPipelineWarmup = null;
  let keepWarmupPrograms = false;
  let stagingAttached = true;

  try {
    const vf = installVisualOverrides(createVisualFactory(), { releaseMode: true });
    const incremental = options.incremental === true
      && typeof options.preparePipelines === 'function';
    const yieldToMain = typeof options.yieldToMain === 'function'
      ? options.yieldToMain
      : yieldToBrowser;

    // Warm shaders against the EXACT light configuration the game runs with. three bakes the
    // visible light count into every shader program, so compiling against a different count
    // makes every warmed program a cache miss — the whole scene then recompiles synchronously
    // the first time a weapon flash fires (measured as multi-second freezes on Intel/ANGLE).
    // The vfx event-light pool keeps its lights permanently visible (intensity-only flashes);
    // if it hasn't attached yet, stage stand-ins so the compiled count still matches runtime.
    // WebGLRenderer.compile(staging, camera, scene) gathers target-scene lights and then gathers
    // lights from the staging subject. A stand-in parented under staging is therefore visited
    // twice because staging is already attached to scene, producing a 12-light shader key for
    // the six-light live pool. Keep temporary lights as a target-scene sibling so each is counted
    // exactly once while every compiled material still sees the production light cardinality.
    lightStaging = syncVisiblePointLightBudget(scene, options.video);

    if (incremental) await yieldToMain();
    let index = 0;
    for (const spec of shipSpecs) {
      const mesh = vf.build(makeProbeEntity(spec, index));
      if (!mesh) continue;
      mesh.position.set((index % 8) * COMPILE_GRID_SPACING, 0, Math.floor(index / 8) * COMPILE_GRID_SPACING);
      staging.add(mesh);
      index++;
      if (incremental) {
        if (options.retainProbeMeshes === true) {
          // Staging only ever holds the probe in flight: the walk per compile stays one probe long.
          staging.updateMatrix();
          staging.matrixWorld.copy(staging.matrix);
          mesh.updateMatrixWorld(true);
        } else staging.updateMatrixWorld(true);
        await options.preparePipelines(mesh);
        if (precompileGenerationFor(renderer) === generation) {
          compiledShipKeys.add(spec.key);
          // Only a finished probe is kept, and it leaves the scene at once. An abort mid-probe
          // disposes the partial one with staging.
          if (options.retainProbeMeshes === true) {
            openingKeepGroupFor(renderer).add(mesh);
            retainedKeysFor(renderer).add(spec.key);
          }
        }
        await yieldToMain();
      }
    }
    if (includeGlobalPipelines && !globalPipelinesCompiledByRenderer.has(renderer)) {
      const globalWarmup = new THREE.Group();
      globalWarmup.name = 'SF_Precompile_Global_Pipelines';
      staging.add(globalWarmup);
      // One warm-up group per task: the incremental warm yields after each so no single frame
      // carries all of the construction work.
      const yieldBetweenGroups = incremental ? yieldToMain : null;
      addWeaponProjectileWarmup(globalWarmup, vf, index);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      addBeamWarmup(globalWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      canopyPipelineWarmup = addAuthoredCanopyPipelineWarmup(globalWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      addAuthoredOpaquePipelineWarmup(canopyPipelineWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      canopyPipelineWarmup.add(createCanonicalShaderWarmupGroup());
      if (yieldBetweenGroups) await yieldBetweenGroups();
      addBombPresentationWarmup(canopyPipelineWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      addLateWorldPipelineWarmup(canopyPipelineWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      // Only the common-rock probe needs decoded rock maps. Awaiting them here overlaps the texture
      // load with every ship/global compile above instead of idling the driver before any work.
      await waitForRockSurfaceLibraryReady();
      // Wave-143: the salvo synchronously decodes the transient-density + gas volume films.
      // Both payloads arrive via dynamic import kicked at module eval — settle them here so
      // the synchronous decoder contract holds (the same promise gates _initPools at boot).
      // The plume's 64^3 noise volume bakes in ~2 ms slabs here (not one ~150 ms call inside the salvo).
      await Promise.all([
        GAS_VOLUME_PAYLOAD_READY,
        DENSITY_VOLUME_PAYLOAD_READY,
        ensurePlumeNoiseVolume(options.dwellSliceMs > 0 ? { yieldToMain, sliceMs: options.dwellSliceMs } : { yieldToMain }),
      ]);
      const commonRockWarmup = addCommonRockPipelineWarmup(canopyPipelineWarmup, vf);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      // OPTIC-LOOK-1: the refractive prism and scorched absorber compile behind
      // the veil so programsOnGlass stays 0 when the Foundry lattice appears.
      addOpticCellPipelineWarmup(canopyPipelineWarmup, vf);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      const vfxWarmup = incremental
        ? await buildVfxPrecompileSalvoSliced({}, yieldToMain, options.dwellSliceMs > 0 ? { sliceMs: options.dwellSliceMs } : {})
        : createVfxPrecompileSalvo();
      globalWarmup.add(vfxWarmup);
      retainVfxPipelineWarmups(vfxWarmup, canopyPipelineWarmup);
      if (yieldBetweenGroups) await yieldBetweenGroups();
      addShipAuxPipelineWarmup(scene, canopyPipelineWarmup);
      if (incremental) {
        globalWarmup.updateMatrixWorld(true);
        await options.preparePipelines(globalWarmup);
        await prepareDirectionalShadowPipelineVariant(
          renderer,
          scene,
          globalWarmup,
          options.preparePipelines,
          () => addCommonRockShadowDepthWarmups(canopyPipelineWarmup, commonRockWarmup),
        );
        await yieldToMain();
      }
    }
    const authoredQueue = getAuthoredUpgradeQueueStats(scene);
    if (!incremental) {
      staging.updateMatrixWorld(true);
      if (typeof options.preparePipelines === 'function') {
        await options.preparePipelines(staging);
      } else {
        await compileScenePipelinesSafely(renderer, staging, camera, scene);
        await compileStagingLinearWorkspaceVariant(renderer, staging, camera, scene);
      }
    }

    // Synthetic probes never survive into opening composition residency. Startup used to follow
    // this detach with a full live-scene render, making driver cost proportional to every root in a
    // restored campaign. The deliberately scoped prepareOpeningGpuResources pass owns real opening
    // uploads and the covered first frame; this phase retains only the finite synthetic programs.
    scene.remove(staging);
    stagingAttached = false;
    if (lightStaging) lightStaging.removeFromParent();
    if (canopyPipelineWarmup) canopyPipelineWarmup.removeFromParent();

    const stillCurrent = precompileGenerationFor(renderer) === generation;
    keepWarmupPrograms = !!canopyPipelineWarmup && stillCurrent;

    if (!incremental && stillCurrent) {
      for (const spec of shipSpecs) compiledShipKeys.add(spec.key);
    }
    if (includeGlobalPipelines && stillCurrent) globalPipelinesCompiledByRenderer.add(renderer);
    // C2: what this renderer has now linked is proven for the run's manifest, whichever path
    // (lean or legacy) later reads it. Recording is a few hundred Set lookups, load-time only.
    if (stillCurrent) {
      // Only what THIS run linked, with the variants it linked: an earlier run fed its own.
      feedManifestProofFromPrecompile(renderer, {
        compiledShipKeys: new Set(shipSpecs.map((spec) => spec.key)),
        passes: manifestProofPassesFor(options),
      });
    }
    return {
      skipped: false,
      shipArchetypes: shipSpecs.length,
      globalPipelines: includeGlobalPipelines,
      retainedCanopyVariants: countCanopyVariants(canopyPipelineWarmup),
      retainedPipelines: retainedPipelineIds(canopyPipelineWarmup),
      authoredUpgradeQueue: authoredQueue,
      programs: renderer.info && renderer.info.programs ? renderer.info.programs.length : 0,
    };
  } finally {
    if (stagingAttached) scene.remove(staging);
    if (lightStaging) {
      lightStaging.removeFromParent();
      lightStaging.clear();
    }
    if (canopyPipelineWarmup) {
      canopyPipelineWarmup.removeFromParent();
      // retainWarmupOnEarlyExit: an aborted dwell warm keeps the canopy cohort's
      // linked programs — the cook's exact-scene compile still hits them; only
      // the queue's unfinished tail is surrendered.
      if (keepWarmupPrograms || options.retainWarmupOnEarlyExit === true) {
        retainPipelineWarmup(renderer, canopyPipelineWarmup);
      } else {
        disposeObject(canopyPipelineWarmup);
      }
    }
    disposeObject(staging);
  }
}

/**
 * Force first-touch GPU buffer uploads for the resident scene graph under the load shell.
 * Staging probes must already be detached so their synthetic attributes are not uploaded.
 *
 * Host `preparePipelines` is intentionally not invoked here: callers pass it as a per-probe
 * exact-target compile for staging subjects, and the live scene is admitted separately via
 * `compileCurrentPipelines` after authored visuals commit. This path only owns bufferData warm.
 */
async function warmResidentSceneGpuBuffers(renderer, scene, camera, options = {}, yieldToMain = yieldToBrowser) {
  if (typeof yieldToMain === 'function') await yieldToMain();

  // When no host prepare hook is driving admission, compile resident materials directly so the
  // subsequent draw does not also pay first-use program links on the same frame as bufferData.
  if (typeof options.preparePipelines !== 'function' && typeof renderer.compileAsync === 'function') {
    try {
      await compileScenePipelinesSafely(renderer, scene, camera, scene);
    } catch (_) { /* best-effort; buffer warm below still runs */ }
  }

  if (typeof options.warmPostProcess === 'function') {
    const result = await options.warmPostProcess();
    return { warmed: result !== false, mode: 'warmPostProcess' };
  }
  if (typeof renderer.render !== 'function') {
    return { warmed: false, mode: 'unavailable' };
  }

  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const coordinator = scene && scene.isScene === true
    ? createDynamicBufferCoordinator(scene)
    : null;
  let epoch = null;
  try {
    if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(null);
    // Continue/New Game warmup used to render without a coordinator epoch. THREE's first
    // InstancedMesh bufferData then looked like an unsolicited upload and retired the owner.
    if (coordinator && typeof coordinator.arm === 'function') epoch = coordinator.arm();
    renderer.render(scene, camera);
    return { warmed: true, mode: 'renderer.render' };
  } finally {
    if (epoch != null && coordinator && typeof coordinator.disarm === 'function') {
      coordinator.disarm(epoch);
    }
    if (typeof renderer.setRenderTarget === 'function') {
      renderer.setRenderTarget(previousTarget || null);
    }
  }
}

export function precompileGlobalPipelines(renderer, scene, camera, options = {}) {
  if (!renderer || !scene || !camera || typeof renderer.compileAsync !== 'function') {
    return Promise.resolve({ skipped: true, reason: 'compileAsync unavailable' });
  }
  if (globalPipelinesCompiledByRenderer.has(renderer)) {
    return Promise.resolve({ skipped: true, reason: 'already compiled' });
  }
  if (globalPrecompilePromiseByRenderer.has(renderer)) {
    return globalPrecompilePromiseByRenderer.get(renderer);
  }
  const run = precompileNow(
    renderer, scene, camera, [], true, compiledShipKeysFor(renderer), precompileGenerationFor(renderer), options,
  );
  return rememberGlobalPrecompile(renderer, run);
}

/**
 * The Adventure door's title warm: the opening sector's ship, station and gate probes, built and
 * linked through the host's `preparePipelines` while the player reads the title. The opening sector
 * is NEW_GAME.startingSectorId (the id the New Game path boots into). No global group: the global
 * warm is its own lane. The linked probes stay alive (retainProbeMeshes) so the post-click drain of
 * the live scene finds every program already linked. Calling it again compiles only what is left.
 */
export function precompileAdventureOpeningPipelines(renderer, scene, camera, options = {}) {
  if (!renderer || !scene || !camera || typeof renderer.compileAsync !== 'function') {
    return Promise.resolve({ skipped: true, reason: 'compileAsync unavailable' });
  }
  const held = retainedKeysFor(renderer);
  const specs = adventureOpeningWarmSpecs().filter((spec) => !held.has(spec.key));
  if (!specs.length) return Promise.resolve({ skipped: true, reason: 'already compiled' });
  return precompileNow(
    renderer, scene, camera, specs, false, compiledShipKeysFor(renderer), precompileGenerationFor(renderer),
    { ...options, retainProbeMeshes: true },
  );
}

function openingKeepGroupFor(renderer) {
  let keep = openingKeepAliveByRenderer.get(renderer);
  if (!keep) {
    keep = new THREE.Group();
    keep.name = 'SF_Precompile_Adventure_Opening';
    openingKeepAliveByRenderer.set(renderer, keep);
  }
  return keep;
}

// The kept probes borrow cache-shared textures and materials (visualFactory's caches), so release
// frees only what a probe owns: its geometry. Programs stay with the live materials that use them.
function releaseProbeGeometry(root) {
  root.traverse((object) => {
    releaseStaticBatchGeometryForObject(object);
    if (object.geometry && typeof object.geometry.dispose === 'function'
      && !(object.geometry.userData && object.geometry.userData.spacefaceSharedAsset)) {
      object.geometry.dispose();
    }
  });
  root.clear();
}

function retainedKeysFor(renderer) {
  let keys = openingRetainedKeysByRenderer.get(renderer);
  if (!keys) { keys = new Set(); openingRetainedKeysByRenderer.set(renderer, keys); }
  return keys;
}

/** The post-click drain has linked the opening plan (or the run went elsewhere): let the probes go. */
export function releaseAdventureOpeningWarm(renderer) {
  if (!renderer) return false;
  openingRetainedKeysByRenderer.delete(renderer);
  const keep = openingKeepAliveByRenderer.get(renderer);
  openingKeepAliveByRenderer.delete(renderer);
  if (!keep) return false;
  releaseProbeGeometry(keep);
  return true;
}

/** The opening sector's warm set: ship hulls (manifest), each station, one gate. */
export function adventureOpeningWarmSpecs() {
  const sector = SECTOR_BY_ID.get(NEW_GAME.startingSectorId) || null;
  if (!sector) return [];
  const specs = shipSpecsForSector(sector);
  for (const station of sector.stations || []) {
    specs.push({
      kind: 'station', key: `station|${station.id}`, defId: station.id, stationId: station.id,
      stationTypeId: station.type || null, size: station.size || 'M', services: station.services || [],
      factionId: station.factionId || sector.factionId,
    });
  }
  const gate = { kind: 'gate', key: `gate|${sector.id}`, defId: `gate|${sector.id}`, factionId: sector.factionId };
  specs.push(gate);
  return uniqueSpecs(specs);
}

/**
 * PQ-210.02 — the opening is as smooth as minute two. The live-sector cook's own upgrade-idle
 * step is the last consumer of a shared prepare budget; on a contended host the budget is spent
 * before that step runs (measured 2026-09-25, open route: `live.leftoverUpgradeIdle 460ms timeout
 * (pending=3,inFlight=2,compiling=true)`), and the loading shell releases with the opening
 * composition's serial lane still working. Those composes then finish inside flight frames —
 * the +12.8 s NOVEL program link and the +17 s ~10 MB first-draw upload burst in
 * .devshots/smooth-open-pq210-02-before-1.txt are exactly that lane landing in the sample.
 *
 * This tail settle spends the gpu-resources gate's own headroom while the shell still owns the
 * picture: kick every opening-composition entity still waiting for a first draw, lift the
 * first-flight queue hold for the drain (nothing can present during loading, so the guard's
 * flight-boundary purpose is not served here), prioritize opening-composition jobs on the serial
 * lane, and wait — bounded, fail-open — for every in-flight compose, pipeline compile and GPU
 * residency upload to reach a terminal state. Committed swaps that cross the opening publication
 * gate park exactly as the cook leaves them; the expensive decode/compile/upload work is what
 * this moves behind the shell. Render/asset-side only: no sim entities are created.
 *
 * Counted exit, like the packet's other leaves: the receipt names kicks, polls, wait time and
 * the final queue/residency counters so a probe can diff first-20 s events, not vibes.
 */
export async function settleOpeningCompositionTail(state, options = {}) {
  const render = state && state.render;
  const scene = render && render.scene;
  const renderer = render && render.renderer;
  const meshes = render && render.meshes;
  if (!state || !scene || !renderer || !meshes) {
    return { skipped: true, reason: 'render-state-unavailable' };
  }
  const budgetMs = Math.max(0, Number(options.budgetMs) || 20000);
  const now = typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();
  const started = now();
  const deadline = started + budgetMs;
  const onlyOpening = (job) => !!(job && job.entity
    && isInitialAuthoredCompositionEntity(job.entity, state));
  let laneDrain = null;
  const flushPipelineLane = () => {
    if (laneDrain || typeof render.drainPendingPipelineAdmissions !== 'function') return;
    try {
      laneDrain = Promise.resolve(render.drainPendingPipelineAdmissions({
        timeoutMs: Math.min(4000, Math.max(0, deadline - now())),
      }))
        .catch(() => null)
        .finally(() => { laneDrain = null; });
    } catch { /* the wait below still bounds the settle */ }
  };
  const yieldToMain = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : async () => {
      flushPipelineLane();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
  const residencyPending = () => {
    try {
      const value = typeof render.pendingAuthoredGpuResidency === 'function'
        ? render.pendingAuthoredGpuResidency()
        : 0;
      return Number.isFinite(value) ? value : 0;
    } catch { return 0; }
  };
  let kicked = { requested: 0, ids: [] };
  let stats = { idle: false, pending: null, inFlight: null, compiling: null };
  let polls = 0;
  while (state.mode === 'loading' && now() < deadline) {
    // Open-composition boundaries that mounted after the cook's own request pass sit at
    // 'awaiting-authored-admission' and would otherwise request on their first live draw.
    // requestOpeningCompositionUpgrades is idempotent over the admission state.
    try {
      const request = requestOpeningCompositionUpgrades(state, renderer, scene, meshes);
      if (request && Number.isFinite(request.requested)) {
        kicked = {
          requested: kicked.requested + request.requested,
          ids: kicked.ids.concat(request.ids || []).slice(0, 16),
        };
      }
    } catch { /* a refused request leaves the live trigger armed */ }
    // During loading nothing presents, so lift the hold for the drain and restore the restricted
    // loading lane below: held non-opening leftovers stay deferred, while the
    // opening composition's own jobs may finish their decode/compile/upload behind the shell
    // instead of at the in-flight latch inside the first 20 s of flight.
    resumeAuthoredUpgradeQueueAfterOpening(scene);
    stats = await waitForAuthoredUpgradeQueueIdle(scene, {
      timeoutMs: Math.min(4000, Math.max(0, deadline - now())),
      yieldToMain,
      pump: () => pumpAuthoredUpgradeQueue(scene, { only: onlyOpening }),
    });
    polls += 1;
    flushPipelineLane();
    if (stats && stats.idle === true && residencyPending() === 0) break;
  }
  // The tail await of the last lane drain must stay bounded: a wedged compile otherwise
  // parks here past the budget and (worse) leaves the first-flight hold un-rearmed below.
  if (laneDrain) {
    try {
      await Promise.race([
        laneDrain,
        new Promise((resolve) => setTimeout(resolve, Math.min(4000, Math.max(0, deadline - now())))),
      ]);
    } catch { /* best effort */ }
  }
  if (scene && state.mode === 'loading') holdAuthoredUpgradeQueueForFirstFlight(scene, { loading: true });
  const residency = residencyPending();
  return {
    skipped: false,
    waitedMs: Math.round(now() - started),
    polls,
    kicked: kicked.requested,
    kickedIds: kicked.ids,
    settled: !!(stats && stats.idle === true) && residency === 0,
    pending: stats ? stats.pending : null,
    inFlight: stats ? stats.inFlight : null,
    compiling: stats ? stats.compiling : null,
    residency,
    budget: budgetMs,
  };
}

export function invalidatePrecompileState(renderer, options = {}) {
  if (!renderer) return;
  compiledShipKeysByRenderer.delete(renderer);
  globalPipelinesCompiledByRenderer.delete(renderer);
  globalPrecompilePromiseByRenderer.delete(renderer);
  precompileGenerationByRenderer.set(renderer, precompileGenerationFor(renderer) + 1);
  // The programs the manifest proofs vouched for are gone with this state.
  manifestProofLedger().invalidate();
  const root = pipelineKeepAliveByRenderer.get(renderer);
  pipelineKeepAliveByRenderer.delete(renderer);
  if (root && options.dispose !== false) disposeObject(root);
  const opening = openingKeepAliveByRenderer.get(renderer);
  openingKeepAliveByRenderer.delete(renderer);
  openingRetainedKeysByRenderer.delete(renderer);
  if (opening && options.dispose !== false) releaseProbeGeometry(opening);
}

/** The linked Adventure opening probes the title warm keeps alive (null before any ran). */
export function adventureOpeningWarmKeepAlive(renderer) {
  return (renderer && openingKeepAliveByRenderer.get(renderer)) || null;
}

export function getPrecompileKeepAliveDiagnostics(renderer) {
  const root = renderer && pipelineKeepAliveByRenderer.get(renderer);
  if (!root) return {
    retainedCanopyVariants: 0,
    variants: [],
    retainedPipelines: [],
    programs: [],
  };
  const variants = [];
  const programs = [];
  root.traverse((object) => {
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material ? [object.material] : [];
    const owner = retainedPipelineOwner(object, root);
    for (let index = 0; index < materials.length; index++) {
      const material = materials[index];
      const properties = renderer.properties && typeof renderer.properties.get === 'function'
        ? renderer.properties.get(material)
        : null;
      const programKey = properties && properties.currentProgram
        ? String(properties.currentProgram.cacheKey || '') || null
        : null;
      programs.push({
        owner,
        object: String(object.name || object.type || ''),
        material: String(material && (material.name || material.type) || ''),
        materialIndex: index,
        programKey,
      });
      if (object.userData && object.userData.precompileCanopyVariant) {
        variants.push({ id: object.userData.precompileCanopyVariant, programKey });
      }
    }
  });
  return {
    retainedCanopyVariants: variants.length,
    variants,
    retainedPipelines: retainedPipelineIds(root),
    programs,
  };
}

function retainedPipelineOwner(object, root) {
  let cursor = object;
  while (cursor && cursor !== root.parent) {
    const pipeline = cursor.userData && cursor.userData.precompileRetainedPipeline;
    if (pipeline) return String(pipeline);
    const canopy = cursor.userData && cursor.userData.precompileCanopyVariant;
    if (canopy) return `canopy:${canopy}`;
    if (cursor === root) break;
    cursor = cursor.parent;
  }
  return String(object && (object.name || object.type) || 'unowned');
}

function yieldToBrowser() {
  // Boot-shell pacing (see bootShellPacing.js): compositor-frame handoffs while the intro
  // visualizer is the picture; plain task-queue yield everywhere else.
  return pacedBootShellYield(() => {
    if (globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
      return globalThis.scheduler.yield();
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  });
}

export function allShipSpecsForPrecompile() {
  const specs = [];
  for (const entry of shipArchetypesForPrecompile()) addShipSpec(specs, entry.defId);
  for (const enemy of ENEMY_TYPES) addEnemySpec(specs, enemy.id);
  // Every archetype the content manifest names is also in ENEMY_TYPES; listing them by id keeps
  // a manifest hull from ever dropping out of the global pass if ENEMY_TYPES is filtered later.
  for (const enemyId of swarmRunEnemyIds()) addEnemySpec(specs, enemyId);
  return uniqueSpecs(specs);
}

export function shipSpecsForSector(sector) {
  // The sector's hostile pool, traffic, law hulls, scripted opening cohort and boss anomaly all
  // come from the content manifest — the same list the in-flight guard checks against.
  const manifest = adventureSectorManifest(sector);
  const specs = [];
  for (const entry of manifestFamily(manifest, 'traffic-hull')) {
    addShipSpec(specs, entry.id, { team: entry.id === 'ship_hornet' ? 3 : 2 });
  }
  for (const enemyId of manifest.enemyIds) addEnemySpec(specs, enemyId);
  return uniqueSpecs(specs);
}

function addEnemySpec(specs, enemyId) {
  const enemy = ENEMY_BY_ID.get(enemyId);
  if (!enemy) return;
  addShipSpec(specs, enemy.shipId, {
    key: shipArchetypeKeyForDefId(enemy.shipId, enemy.silhouette || enemy.id),
    silhouette: enemy.silhouette || null,
    lootTableId: enemy.id,
    team: enemy.factionLawful ? 2 : 1,
    visualTier: 12,
  });
}

function addShipSpec(specs, defId, extra = {}) {
  specs.push({
    defId,
    key: extra.key || shipArchetypeKeyForDefId(defId, extra.silhouette || ''),
    silhouette: extra.silhouette || null,
    lootTableId: extra.lootTableId || null,
    team: extra.team != null ? extra.team : 2,
    visualTier: extra.visualTier != null ? extra.visualTier : 10,
  });
}

function uniqueSpecs(specs) {
  const seen = new Set();
  const out = [];
  for (const spec of specs) {
    if (!spec || !spec.defId || seen.has(spec.key)) continue;
    seen.add(spec.key);
    out.push(spec);
  }
  return out;
}

/** The staged entity a warm spec builds (exported so a test can build the live-equivalent). */
export function makeProbeEntity(spec, index) {
  if (spec.kind !== 'station' && spec.kind !== 'gate') return makeShipEntity(spec, index);
  return {
    id: -100000 - index,
    type: 'station',
    team: 2,
    factionId: spec.factionId || 'faction_free',
    pos: { x: 0, y: 0, z: 0 },
    prevPos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0,
    prevRot: 0,
    radius: 42,
    hull: 1e6,
    hullMax: 1e6,
    flags: {},
    data: {
      stationId: spec.stationId || null,
      stationTypeId: spec.stationTypeId || null,
      size: spec.size || 'M',
      services: spec.services || [],
      dockRadius: 72,
      isGate: spec.kind === 'gate',
      precompileProbe: true,
    },
  };
}

function makeShipEntity(spec, index) {
  const def = SHIP_BY_ID.get(spec.defId) || SHIP_BY_ID.get('ship_kestrel');
  const radius = def && def.collisionRadius || 14;
  const data = {
    defId: spec.defId,
    fittings: defaultFittings(def),
    visualTier: spec.visualTier,
    miningBeam: true,
    // Shader probes are synthetic and must never become authored-asset residency demand. The
    // procedural visual grammar covers the same material/light/program families without decoding
    // every catalog GLB solely for a staging scene that is disposed immediately after compile.
    precompileProbe: true,
  };
  if (spec.silhouette) data.silhouette = spec.silhouette;
  if (spec.lootTableId) data.lootTableId = spec.lootTableId;
  return {
    id: -100000 - index,
    type: 'ship',
    team: spec.team,
    factionId: spec.team === 1 ? 'faction_vael' : 'faction_free',
    pos: { x: 0, y: 0, z: 0 },
    prevPos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0,
    prevRot: 0,
    radius,
    hull: def && def.hull || 100,
    hullMax: def && def.hull || 100,
    shield: def && def.shield || 0,
    shieldMax: def && def.shield || 0,
    flags: {},
    data,
  };
}

function defaultFittings(def) {
  const slots = def && def.slots;
  if (!slots) return [];
  const out = [];
  for (const type of ['weapon', 'shield', 'engine', 'cargo', 'mining', 'utility']) {
    const list = slots[type] || [];
    for (const slot of list) {
      out.push(type === 'weapon' ? weaponForSlot(slot) : null);
    }
  }
  return out;
}

function weaponForSlot(slot) {
  const size = typeof slot === 'string' ? slot : slot && slot.size || 'S';
  return WEAPONS.find((weapon) => weapon.size === size)?.id || WEAPONS[0]?.id || null;
}

function addWeaponProjectileWarmup(staging, vf, startIndex) {
  let index = 0;
  for (const weapon of WEAPONS) {
    const projectile = vf.build({
      id: -110000 - index,
      type: 'projectile',
      team: index % 3,
      radius: weapon.size === 'L' ? 1.1 : weapon.size === 'M' ? 0.85 : 0.65,
      pos: { x: 0, y: 0, z: 0 },
      prevPos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      rot: 0,
      flags: {},
      data: {
        weaponId: weapon.id,
        damageType: weapon.damageType || 'energy',
        kind: weapon.tracking === 'homing' || /missile|torpedo/i.test(weapon.id) ? 'missile' : 'bullet',
      },
    });
    if (projectile) {
      projectile.position.set(((startIndex + index) % 8) * COMPILE_GRID_SPACING, 18, Math.floor((startIndex + index) / 8) * COMPILE_GRID_SPACING);
      staging.add(projectile);
    }
    index++;
  }
}

function addBeamWarmup(staging) {
  const beamWeapons = WEAPONS.filter((weapon) => weapon.continuous || weapon.tracking === 'hitscan' || /beam|lance/i.test(weapon.id));
  for (let i = 0; i < Math.max(1, beamWeapons.length); i++) {
    const weapon = beamWeapons[i] || WEAPONS[0];
    const color = weapon.damageType === 'kinetic' ? 0xfff3c0 : 0x60d0ff;
    const geometry = new THREE.PlaneGeometry(18, 1.4);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(geometry, material);
    beam.name = `SF_Precompile_Beam_${weapon.id || i}`;
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(i * 10, 4, 0);
    staging.add(beam);
  }
}

function compiledShipKeysFor(renderer) {
  let keys = compiledShipKeysByRenderer.get(renderer);
  if (!keys) {
    keys = new Set();
    compiledShipKeysByRenderer.set(renderer, keys);
  }
  return keys;
}

function precompileGenerationFor(renderer) {
  return precompileGenerationByRenderer.get(renderer) || 0;
}

function rememberGlobalPrecompile(renderer, run) {
  const tracked = Promise.resolve(run).catch((error) => {
    if (globalPrecompilePromiseByRenderer.get(renderer) === tracked) {
      globalPrecompilePromiseByRenderer.delete(renderer);
    }
    throw error;
  });
  globalPrecompilePromiseByRenderer.set(renderer, tracked);
  return tracked;
}

async function warmResidentSceneWithShadowPipelines(
  renderer, scene, camera, retainedRoot, options = {}, yieldToMain = yieldToBrowser,
) {
  const shadowRoot = retainedRoot?.getObjectByName('SF_Precompile_ShadowDepth_KeepAlive') || null;
  const retainedParent = shadowRoot?.parent || null;
  const restoreShadowState = beginDirectionalShadowWarm(renderer, scene);
  if (shadowRoot) {
    shadowRoot.removeFromParent();
    scene.add(shadowRoot);
  }
  try {
    return await warmResidentSceneGpuBuffers(renderer, scene, camera, options, yieldToMain);
  } finally {
    restoreShadowState();
    if (shadowRoot) {
      shadowRoot.removeFromParent();
      if (retainedParent) retainedParent.add(shadowRoot);
    }
  }
}

function beginDirectionalShadowWarm(renderer, scene) {
  const shadowMap = renderer?.shadowMap;
  let keyLight = null;
  if (shadowMap && scene) {
    scene.traverseVisible((object) => {
      if (!keyLight && object.isDirectionalLight) keyLight = object;
    });
  }
  if (!shadowMap || !keyLight) return () => {};
  const previousEnabled = shadowMap.enabled;
  const previousCastShadow = keyLight.castShadow;
  shadowMap.enabled = true;
  keyLight.castShadow = true;
  // castShadow is a light-census signature term — the flip and the restore both
  // mint distinct live sets, so each write bumps the census epoch.
  noteShadowCensusLightMutation();
  return () => {
    shadowMap.enabled = previousEnabled;
    keyLight.castShadow = previousCastShadow;
    noteShadowCensusLightMutation();
  };
}

export async function prepareDirectionalShadowPipelineVariant(
  renderer, scene, subject, preparePipelines, beforePrepare = null,
) {
  const shadowMap = renderer && renderer.shadowMap;
  if (!shadowMap || typeof preparePipelines !== 'function' || !scene || !subject) {
    return { skipped: true, reason: 'directional shadow compiler unavailable' };
  }
  let keyLight = null;
  scene.traverseVisible((object) => {
    if (!keyLight && object.isDirectionalLight) keyLight = object;
  });
  if (!keyLight) return { skipped: true, reason: 'no directional light' };

  const previousEnabled = shadowMap.enabled;
  const previousCastShadow = keyLight.castShadow;
  const addedPipelineOwners = typeof beforePrepare === 'function' && beforePrepare() === true;
  if (previousEnabled && previousCastShadow) {
    if (!addedPipelineOwners) {
      return { skipped: true, reason: 'directional shadow variant already active' };
    }
    const endRigidBatchShadowWarm = beginRigidBatchShadowWarm(renderer);
    try {
      subject.updateMatrixWorld(true);
      await preparePipelines(subject);
      return { skipped: false, reason: 'new pipeline owners admitted under active directional shadows' };
    } finally { endRigidBatchShadowWarm(); }
  }
  const endRigidBatchShadowWarm = beginRigidBatchShadowWarm(renderer);
  try {
    shadowMap.enabled = true;
    keyLight.castShadow = true;
    noteShadowCensusLightMutation();
    subject.updateMatrixWorld(true);
    await preparePipelines(subject);
    return { skipped: false };
  } finally {
    try {
      shadowMap.enabled = previousEnabled;
      keyLight.castShadow = previousCastShadow;
      noteShadowCensusLightMutation();
    } finally { endRigidBatchShadowWarm(); }
  }
}

function addAuthoredCanopyPipelineWarmup(staging) {
  // The authored cockpit catalog deliberately contains three texture-slot layouts. They compile to
  // distinct Three.js programs even though all three share the same semantic canopy material role.
  // Warm those declared layouts with 1x1 textures so a late traffic spawn cannot compile a canopy
  // shader during exposed flight. This creates no authored GLB residency and retains only the three
  // tiny synthetic variants needed to keep their shared driver programs alive.
  const baseColor = warmupTexture([210, 230, 250, 255], THREE.SRGBColorSpace);
  const normal = warmupTexture([128, 128, 255, 255]);
  const surface = warmupTexture([255, 180, 0, 255]);
  const variants = [
    { id: 'surface', roughnessMap: surface, metalnessMap: surface },
    { id: 'normal-surface-ao', normalMap: normal, roughnessMap: surface, metalnessMap: surface, aoMap: surface },
    { id: 'base-normal-surface', map: baseColor, normalMap: normal, roughnessMap: surface, metalnessMap: surface },
  ];
  const root = new THREE.Group();
  root.name = 'SF_Precompile_Canopy_KeepAlive';
  const classes = [
    {
      suffix: '',
      make: (maps) => new THREE.MeshPhysicalMaterial({
        color: 0xd7edff,
        metalness: 0,
        roughness: 0.12,
        transmission: 0.65,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        dithering: true,
        ...maps,
      }),
    },
    // The observed draw-time miss this warmup exists for is `physical,STANDARD`: every authored
    // canopy loads through assetLoader's physical conversion — MeshPhysicalMaterial with
    // defines { STANDARD, PHYSICAL } — and the program-canon pass then fills all six texture
    // slots plus dithering, so a sourced MeshStandardMaterial never reaches the GPU and a
    // standard-class probe mints a key nothing can hit. Mint the one key the real canopy
    // program owns: physical + STANDARD/PHYSICAL defines + the canonical slot set.
    {
      suffix: '_Canon',
      layouts: ['canon'],
      make: () => {
        const material = new THREE.MeshPhysicalMaterial({
          color: 0xd7edff,
          metalness: 0,
          roughness: 0.12,
          clearcoat: 1,
          transmission: 0.65,
          side: THREE.DoubleSide,
          forceSinglePass: true,
          dithering: true,
          map: baseColor,
          normalMap: normal,
          roughnessMap: surface,
          metalnessMap: surface,
          aoMap: surface,
          emissiveMap: baseColor,
        });
        material.defines = { STANDARD: '', PHYSICAL: '' };
        return material;
      },
    },
    // Signature axes the canopy conversion path (GLTF physical clone → realtime-canopy policy →
    // canon slot fill) leaves variable post-canonicalization: authored doubleSided, alphaMode
    // MASK, vertex colors, object-space normals, and the KHR extension slots canon never fills.
    // The first canopy carrying any one of them would otherwise link a cold program at draw.
    // Probes enumerate the single-axis classes; each still rides the canon slot set + policy.
    {
      suffix: '_Axis',
      layouts: [
        'frontside', 'tangentless', 'vertexcolors', 'mask',
        'iridescence', 'sheen', 'anisotropy', 'transmission-map',
        'clearcoat-map', 'objectspace-normal',
        // KHR map slots shipped canopies actually carry (catalog grep: clearcoat ~793 GLBs,
        // specular ~502, anisotropy ~10): each mints a USE_* variant the canon slot set lacks.
        'clearcoat-roughness-map', 'clearcoat-normal-map',
        'specular-intensity-map', 'specular-color-map', 'anisotropy-map',
      ],
      make: (maps, axisId) => {
        const material = new THREE.MeshPhysicalMaterial({
          color: 0xd7edff,
          metalness: 0,
          roughness: 0.12,
          clearcoat: 1,
          transmission: 0.65,
          side: axisId === 'frontside' ? THREE.FrontSide : THREE.DoubleSide,
          forceSinglePass: true,
          dithering: true,
          map: baseColor,
          normalMap: normal,
          roughnessMap: surface,
          metalnessMap: surface,
          aoMap: surface,
          emissiveMap: baseColor,
        });
        material.defines = { STANDARD: '', PHYSICAL: '' };
        switch (axisId) {
          case 'vertexcolors':
            material.vertexColors = true;
            break;
          case 'mask':
            material.alphaTest = 0.5;
            break;
          case 'iridescence':
            material.iridescence = 1;
            material.iridescenceIOR = 1.3;
            break;
          case 'sheen':
            material.sheen = 1;
            material.sheenColor = new THREE.Color(0xffffff);
            break;
          case 'anisotropy':
            material.anisotropy = 1;
            break;
          case 'transmission-map':
            material.transmissionMap = surface;
            break;
          case 'clearcoat-map':
            material.clearcoatMap = surface;
            break;
          case 'clearcoat-roughness-map':
            material.clearcoatRoughnessMap = surface;
            break;
          case 'clearcoat-normal-map':
            material.clearcoatNormalMap = normal;
            break;
          case 'specular-intensity-map':
            material.specularIntensityMap = surface;
            break;
          case 'specular-color-map':
            material.specularColorMap = baseColor;
            break;
          case 'anisotropy-map':
            material.anisotropy = 1;
            material.anisotropyMap = surface;
            break;
          case 'objectspace-normal':
            material.normalMapType = THREE.ObjectSpaceNormalMap;
            break;
          default:
            break;
        }
        return material;
      },
      prepareGeometry: (geometry, axisId) => {
        if (axisId !== 'tangentless') geometry.computeTangents();
        if (axisId === 'vertexcolors') {
          const count = geometry.attributes.position.count;
          const colors = new Float32Array(count * 3).fill(1);
          geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        }
      },
    },
    // Shipped glass that never reaches the canopy policy — names outside /canopy|cockpit.?glass/
    // keep authored transmission or alpha-blend programs (GLB audit: cockpit glass = physical +
    // transmission + DOUBLE_SIDED, with and without TEXCOORD_1; pelican/wasp window glass =
    // standard + BLEND + DOUBLE_SIDED). Every existing probe mints the policy-converted key
    // (transmission zeroed, forceSinglePass set), so these signatures would link cold at the
    // first glass admission.
    {
      suffix: '_Glass',
      skipPolicy: true,
      layouts: ['trans', 'trans-uv1', 'blend-standard'],
      make: (maps, axisId) => {
        if (axisId === 'blend-standard') {
          const material = new THREE.MeshStandardMaterial({
            color: 0xd7edff,
            metalness: 0,
            roughness: 0.12,
            side: THREE.DoubleSide,
            transparent: true,
            dithering: true,
            map: baseColor,
            normalMap: normal,
            roughnessMap: surface,
            metalnessMap: surface,
            aoMap: surface,
            emissiveMap: baseColor,
          });
          material.defines = { STANDARD: '' };
          return material;
        }
        const material = new THREE.MeshPhysicalMaterial({
          color: 0xd7edff,
          metalness: 0,
          roughness: 0.12,
          transmission: 0.65,
          side: THREE.DoubleSide,
          dithering: true,
          map: baseColor,
          normalMap: normal,
          roughnessMap: surface,
          metalnessMap: surface,
          aoMap: surface,
          emissiveMap: baseColor,
        });
        material.defines = { STANDARD: '', PHYSICAL: '' };
        return material;
      },
      prepareGeometry: (geometry, axisId) => {
        geometry.computeTangents();
        if (axisId === 'trans-uv1' && geometry.attributes.uv) {
          geometry.setAttribute('uv1', geometry.attributes.uv);
        }
      },
    },
  ];
  for (const { suffix, layouts, make, prepareGeometry, skipPolicy } of classes) {
    const classLayouts = Array.isArray(layouts) ? layouts : variants.map((variant) => variant.id);
    for (let i = 0; i < classLayouts.length; i++) {
      const id = classLayouts[i];
      const variant = variants.find((entry) => entry.id === id);
      const { id: _variantId, ...maps } = variant || { id };
      const material = make(maps, id);
      material.name = `SF_Precompile_Canopy${suffix}_${id}`;
      if (skipPolicy !== true) applyRealtimeCanopyPolicy(material);
      const geometry = new THREE.PlaneGeometry(8, 5);
      if (typeof prepareGeometry === 'function') prepareGeometry(geometry, id);
      else geometry.computeTangents();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `SF_Precompile_Canopy${suffix}_${id}`;
      mesh.userData.precompileCanopyVariant = suffix ? `${suffix.replace(/^_/, '').toLowerCase()}_${id}` : id;
      mesh.position.set(i * 10, suffix ? 48 : 28, 0);
      root.add(mesh);
    }
  }
  staging.add(root);
  return root;
}

function addBombPresentationWarmup(root) {
  if (!root) return null;
  const mesh = createBombPresentationPrecompileMesh();
  mesh.position.set(14, 36, 0);
  root.add(mesh);
  const action = createActionPrimitivePrecompileMesh();
  action.position.set(24, 36, 0);
  root.add(action);
  return mesh;
}

function addAuthoredOpaquePipelineWarmup(root) {
  // Common authored traffic uses one full base/normal/ORM layout, but its calibrated response
  // policy produces three physical program keys: ordinary metal, clear-coated metal, and coated
  // transmissive glass. The first Helios Span can spawn after flight begins, so retain one tiny
  // owner for each exact layout rather than linking those programs during exposed flight.
  const baseColor = warmupTexture([190, 205, 220, 255], THREE.SRGBColorSpace);
  const normal = warmupTexture([128, 128, 255, 255]);
  const surface = warmupTexture([255, 164, 96, 255]);
  const variants = [
    { id: 'standard', clearcoat: 0, transmission: 0 },
    { id: 'clearcoat', clearcoat: 0.7, transmission: 0 },
    { id: 'clearcoat-transmission', clearcoat: 0.7, transmission: 0.45 },
  ];

  for (let index = 0; index < variants.length; index++) {
    const variant = variants[index];
    const geometry = new THREE.PlaneGeometry(2, 2);
    geometry.computeTangents();
    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.55,
      map: baseColor,
      normalMap: normal,
      aoMap: surface,
      roughnessMap: surface,
      metalnessMap: surface,
      clearcoat: variant.clearcoat,
      transmission: variant.transmission,
      transparent: false,
      side: THREE.FrontSide,
      dithering: true,
    });
    material.name = `SF_Precompile_AuthoredOpaque_${variant.id}`;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.frustumCulled = false;
    mesh.userData.precompileRetainedPipeline = `authored-opaque-${variant.id}`;
    mesh.position.set(index * 3, 32, 0);
    root.add(mesh);
  }
}

/**
 * Tiny retained group for recurring mid-fight procedural shader families (beacons, Swarm threat
 * marks, Brood remains, Foundry instanced lenses/deck, arena three-value/lamps, Counterweight).
 * Both title-dwell precompile and live HDR warmups (SF_CrucibleBoundedWarm) mount this group so
 * their programs compile against the exact presented target and remain pinned for the run.
 */
export function createLateCombatPipelineWarmupGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_LateCombat_KeepAlive';
  group.add(createBeaconLampPrecompileMesh());
  group.add(createStatusMatterPrewarmGroup(), createFireHazardPrewarmGroup());
  const tinyPlane = new THREE.PlaneGeometry(1, 1);
  const tinyBox = new THREE.BoxGeometry(1, 1, 1);
  const tinyMat4 = new THREE.Matrix4();
  const tinyColor = new THREE.Color(0xffffff);
  const addRetainedMesh = (
    name,
    geometry,
    material,
    { borrowed = false, instanced = false, instanceColor = false, castShadow = false, receiveShadow = false } = {},
  ) => {
    const mesh = instanced
      ? new THREE.InstancedMesh(geometry, material, 1)
      : new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if (borrowed) {
      mesh.userData.precompileBorrowedResources = true;
      mesh.userData.borrowedGeometryMaterial = true;
    }
    if (instanced) {
      mesh.count = 1;
      mesh.setMatrixAt(0, tinyMat4);
      if (instanceColor) mesh.setColorAt(0, tinyColor);
    }
    group.add(mesh);
    return mesh;
  };
  // Swarm threat plates (DoubleSide) and armed nose lamp (FrontSide).
  addRetainedMesh('SF_Precompile_SwarmThreatPlate', tinyPlane.clone(),
    new THREE.MeshBasicMaterial({
      color: 0xff1a3a, side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false, toneMapped: true,
    }));
  addRetainedMesh('SF_Precompile_SwarmThreatLamp', tinyPlane.clone(),
    new THREE.MeshBasicMaterial({
      color: 0xffe4ea, depthWrite: false, depthTest: false, fog: false, toneMapped: true,
    }));
  // Brood remains (flat-shaded opaque shell, smooth emissive glow, flat-shaded translucent glass).
  addRetainedMesh('SF_Precompile_BroodRemainShell', tinyBox.clone(),
    new THREE.MeshStandardMaterial({
      color: 0x6b614d, emissive: 0x111111, emissiveIntensity: 0.55, roughness: 0.74, metalness: 0.12, flatShading: true,
    }));
  addRetainedMesh('SF_Precompile_BroodRemainGlow', tinyBox.clone(),
    new THREE.MeshStandardMaterial({
      color: 0x1c3a1c, emissive: 0x4d994d, emissiveIntensity: 1.15, roughness: 0.5, metalness: 0.05,
    }));
  addRetainedMesh('SF_Precompile_BroodRemainGlass', tinyBox.clone(),
    new THREE.MeshStandardMaterial({
      color: 0x8c9e94, emissive: 0x334d42, emissiveIntensity: 0.6, roughness: 0.14, metalness: 0.05,
      transparent: true, opacity: 0.5, flatShading: true,
    }));
  // Foundry instanced basic lenses (no instanceColor) & instanced Lambert/Standard deck blocks.
  addRetainedMesh('SF_Precompile_FoundryLensInstanced', tinyBox.clone(),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    { instanced: true, instanceColor: false, castShadow: false, receiveShadow: false });
  addRetainedMesh('SF_Precompile_FoundryLambertInstanced', tinyBox.clone(),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    { instanced: true, instanceColor: true, castShadow: true, receiveShadow: true });
  addRetainedMesh('SF_Precompile_FoundryStandardInstanced', tinyBox.clone(),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76, metalness: 0.22 }),
    { instanced: true, instanceColor: true, castShadow: true, receiveShadow: true });
  // FOUNDRY-HALL-1: the level's flat decal batches (light pools, scorch: basic + map + instance colour).
  {
    const decalMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    decalMap.needsUpdate = true;
    addRetainedMesh('SF_Precompile_FoundryDecalInstanced', tinyBox.clone(),
      new THREE.MeshBasicMaterial({ map: decalMap, transparent: true, depthWrite: false }),
      { instanced: true, instanceColor: true, castShadow: false, receiveShadow: false });
  }
  // Arena three-value (vertexColors, no uv) and arena work-lamp standard materials (borrowed singletons).
  const arenaMats = arenaMaterials();
  const vcGeo = tinyBox.clone();
  if (vcGeo.getAttribute('uv')) vcGeo.deleteAttribute('uv');
  vcGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vcGeo.attributes.position.count * 3).fill(1), 3));
  addRetainedMesh('SF_Precompile_ArenaThreeValue', vcGeo, arenaMats.threeValue,
    { borrowed: true, castShadow: true, receiveShadow: true });
  addRetainedMesh('SF_Precompile_ArenaLamp', tinyBox.clone(), arenaMats.lamp, { borrowed: true });
  // Non-Foundry Swarm arena stage materials (deck shadow filter, instanced steel, HDR cores).
  group.add(createArenaStagePrecompileGroup());
  // Counterweight circuit transparent line marks.
  const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0)]);
  const cwLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({
    color: 0xd7be83, transparent: true, opacity: 0.85, depthWrite: false,
  }));
  cwLine.name = 'SF_Precompile_CounterweightLine';
  cwLine.frustumCulled = false;
  group.add(cwLine);
  tinyPlane.dispose();
  tinyBox.dispose();
  return group;
}

function addLateWorldPipelineWarmup(root) {
  // These exact procedural owners can first appear well after the opening flight route: the rare
  // deep-field wormhole and the 47-A evidence spindle. Retain their tiny materials beside the
  // canopy probes so their driver programs cannot be evicted before the late world reveal.
  const wormholeTexture = warmupTexture([3, 5, 12, 255], THREE.SRGBColorSpace);
  const wormhole = createWormholePipelineMesh({
    size: 2,
    l1Texture: wormholeTexture,
    name: 'SF_Precompile_L5b_Wormhole',
  });
  root.add(wormhole);
  const spindle = build47aScenarioProp({
    radius: 10,
    data: { assetRef: 'asset.slice.47a_spindle' },
  });
  if (spindle) {
    spindle.name = 'SF_Precompile_47A_Evidence_Spindle';
    root.add(spindle);
  }
  root.add(createLateCombatPipelineWarmupGroup());
}

function retainVfxPipelineWarmups(vfxWarmup, retainedRoot) {
  if (!vfxWarmup || !retainedRoot) return;
  // compileAsync() only links a program while a material owns it. Disposing the synthetic salvo
  // immediately releases every rare VFX program whose zero-count live pool was skipped by the
  // current-scene compile. Keep the bounded off-scene salvo beside the canopy probes so first-use
  // ribbon, seam, particle, and sprite wakes cannot relink shaders during exposed flight.
  vfxWarmup.userData.precompileRetainedPipeline = 'vfx-salvo';
  let plume = null;
  vfxWarmup.traverse((object) => {
    if (!plume && object.userData?.continuousPlume) plume = object;
  });
  if (plume) plume.userData.precompileRetainedPipeline = 'hitch-main-plume';
  retainedRoot.add(vfxWarmup);
}

function addCommonRockPipelineWarmup(root, vf) {
  if (!root || !vf || typeof vf.build !== 'function') return null;
  const asteroid = vf.build({
    id: 47,
    type: 'asteroid',
    radius: 12,
    data: { typeId: 'ast_common_rock' },
  });
  const source = asteroid?.userData?.asteroidInstanceBody;
  if (!source?.geometry || !source?.material?.map || !source.material.normalMap) return null;

  source.removeFromParent();
  const mesh = new THREE.InstancedMesh(source.geometry, source.material, 1);
  mesh.name = 'SF_Precompile_CommonRock_InstancedPbr';
  mesh.count = 1;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(12, 12, 12));
  // Match asteroidInstancePool's instanceColor lane (USE_INSTANCING_COLOR + Plow rim ABI) so the
  // precompiled common-rock variant is byte-identical to live pooled chunks.
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
  mesh.userData.precompileRetainedPipeline = 'common-rock-instanced-pbr';
  // The visual factory owns these globally cached resources. Retaining the exact material pins its
  // custom geology program, but precompile invalidation must never dispose the shared maps.
  mesh.userData.precompileBorrowedResources = true;
  getCommonRockShadowDepthRoot(root).add(mesh);
  return mesh;
}

/**
 * OPTIC-LOOK-1: warm the Foundry lattice looks behind the veil — one
 * refractive diamond body (transmission), its sooty spent twin, the scorched
 * absorber stone, the iron reflector and both facet families. Builds go
 * through the visual factory so the warmed programs are byte-identical to the
 * live lattice (shared caches, same geometry/material objects).
 */
export function addOpticCellPipelineWarmup(root, vf) {
  if (!root || !vf || typeof vf.build !== 'function') return null;
  const warmRoot = new THREE.Group();
  warmRoot.name = 'SF_Precompile_OpticCell_KeepAlive';
  warmRoot.userData.precompileRetainedPipeline = 'optic-cell';
  const specs = [
    { kind: 'diamond', typeId: 'ast_crystalline', radius: 13, tint: 0xe7fbff },
    { kind: 'spent', typeId: 'ast_crystalline', radius: 13, tint: 0x3a4a58 },
    { kind: 'metal', typeId: 'ast_metallic', radius: 16, tint: 0xd5dee8 },
  ];
  // All five stone variants share the scorched common-rock program; build one
  // live stone per variant slot (hash-picked in the factory) so each displaced
  // geometry uploads once.
  for (let v = 0; v < 5; v++) {
    specs.push({ kind: 'stone', typeId: 'ast_common_rock', radius: 34, tint: 0x6b6358, variant: v });
  }
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const entity = {
      id: `warm:optic:${spec.kind}:${spec.variant ?? 'x'}:${i}`,
      type: 'asteroid',
      radius: spec.radius,
      data: {
        typeId: spec.typeId,
        opticMaterial: spec.kind,
        opticStructureId: 'warm:optic',
        opticCell: `${i},0`,
        tint: spec.tint,
      },
    };
    const built = vf.build(entity);
    if (!built) continue;
    built.position.set(i * 28, 52, 0);
    // Retain the exact shared resources; disposal must not free the lattice.
    built.traverse((object) => {
      if (object.userData) object.userData.precompileBorrowedResources = true;
    });
    warmRoot.add(built);
  }
  // Direct material pins: the test and any future optic finish read the same
  // cache keys this warmup compiles.
  for (const kind of ['diamond', 'spent']) {
    void opticCellBodyMaterial(kind);
  }
  root.add(warmRoot);
  return warmRoot;
}

function addCommonRockShadowDepthWarmups(root, commonRockWarmup) {
  if (!root || !commonRockWarmup || root.userData.commonRockShadowDepthWarm) return false;
  root.userData.commonRockShadowDepthWarm = true;
  const shadowRoot = getCommonRockShadowDepthRoot(root);
  const layouts = [
    { id: 'shadow-depth-map-instanced', mapped: true, instanced: true },
    { id: 'shadow-depth-map-mesh', mapped: true, instanced: false },
    { id: 'shadow-depth-solid-mesh', mapped: false, instanced: false },
  ];
  for (let index = 0; index < layouts.length; index++) {
    const layout = layouts[index];
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.MeshDepthMaterial({
      map: layout.mapped ? warmupTexture([128, 128, 128, 255]) : null,
      // WebGLShadowMap flips ordinary FrontSide casters to BackSide for PCF shadow rendering.
      side: THREE.BackSide,
    });
    material.name = `SF_Precompile_${layout.id}`;
    const mesh = layout.instanced
      ? new THREE.InstancedMesh(geometry, material, 1)
      : new THREE.Mesh(geometry, material);
    mesh.name = `SF_Precompile_${layout.id}`;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.userData.precompileRetainedPipeline = layout.id;
    mesh.position.set(index * 3, 36, 0);
    if (layout.instanced) {
      mesh.count = 1;
      mesh.setMatrixAt(0, new THREE.Matrix4());
    }
    shadowRoot.add(mesh);
  }
  return true;
}

function getCommonRockShadowDepthRoot(root) {
  let shadowRoot = root.getObjectByName('SF_Precompile_ShadowDepth_KeepAlive');
  if (shadowRoot) return shadowRoot;
  shadowRoot = new THREE.Group();
  shadowRoot.name = 'SF_Precompile_ShadowDepth_KeepAlive';
  root.add(shadowRoot);
  return shadowRoot;
}

function addShipAuxPipelineWarmup(scene, retainedRoot) {
  let source = null;
  scene.traverse((object) => {
    if (!source && object.userData?.shipAuxPool === 'shieldBubble') source = object;
  });
  if (!source?.geometry || !source?.material) return;

  const mesh = new THREE.InstancedMesh(source.geometry.clone(), source.material.clone(), 1);
  mesh.name = 'SF_Precompile_ShipShieldBubble_Pool';
  mesh.count = 1;
  mesh.frustumCulled = false;
  mesh.userData.precompileRetainedPipeline = 'ship-shield-bubble';
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.setColorAt(0, new THREE.Color(0x5fd0ff));
  const flash = mesh.geometry.getAttribute('instanceFlash');
  const base = mesh.geometry.getAttribute('instanceBase');
  if (flash) flash.setX(0, 1);
  if (base) base.setX(0, 0.15);
  for (let i = 0; i < 4; i++) {
    const hit = mesh.geometry.getAttribute(`instanceHit${i}`);
    if (hit && typeof hit.setXYZW === 'function') hit.setXYZW(0, 0, 1, 0, i === 0 ? 1 : 0);
  }
  retainedRoot.add(mesh);
}

function countCanopyVariants(root) {
  let count = 0;
  if (root) root.traverse((object) => { if (object.userData?.precompileCanopyVariant) count++; });
  return count;
}

function retainedPipelineIds(root) {
  const ids = [];
  if (root) root.traverse((object) => {
    const id = object.userData?.precompileRetainedPipeline;
    if (id) ids.push(id);
  });
  return ids.sort();
}

function warmupTexture(rgba, colorSpace = THREE.NoColorSpace) {
  const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

function retainPipelineWarmup(renderer, root) {
  const previous = pipelineKeepAliveByRenderer.get(renderer);
  if (previous && previous !== root) disposeObject(previous);
  pipelineKeepAliveByRenderer.set(renderer, root);
}

function disposeObject(root) {
  root.traverse((object) => {
    if (object.userData?.precompileBorrowedResources) return;
    try { object.userData?.releaseAuthoredAssetResidency?.('precompile-disposed'); } catch { /* continue teardown */ }
    releaseStaticBatchGeometryForObject(object);
    if (object.geometry && typeof object.geometry.dispose === 'function'
      && !(object.geometry.userData && object.geometry.userData.spacefaceSharedAsset)) {
      object.geometry.dispose();
    }
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      for (const key of ['map', 'alphaMap', 'aoMap', 'emissiveMap', 'metalnessMap', 'roughnessMap', 'normalMap']) {
        const texture = material && material[key];
        if (texture && typeof texture.dispose === 'function') texture.dispose();
      }
      if (material && typeof material.dispose === 'function') material.dispose();
    }
  });
}

/**
 * The program census: how many programs the renderer holds at each named stage, and how many it
 * linked after the load finished. Every program a run can show must link inside the load (R27), so
 * `afterLoad()` is the number that must stay 0; the stage list is the per-need-set log a boot reads
 * from `state.render.programCensus`. It reads `renderer.info.programs.length` only (an array
 * length), so sampling is free.
 */
export function createProgramCensus(renderer, { now = () => 0 } = {}) {
  const count = () => {
    const programs = renderer && renderer.info && renderer.info.programs;
    return programs && Number.isFinite(programs.length) ? programs.length : 0;
  };
  const stages = [];
  let loadCount = null;
  const names = () => {
    const programs = renderer && renderer.info && renderer.info.programs;
    if (!Array.isArray(programs)) return [];
    return programs.map((program) => program && (program.name || program.cacheKey || program.type) || 'unnamed');
  };
  let loadNames = null;
  return {
    note(label) {
      const row = { label: String(label), programs: count(), at: now() };
      stages.push(row);
      return row;
    },
    /** Keys/materials linked after the load completed — the late-link offenders a boot names. */
    lateLinked() {
      if (loadNames == null) return [];
      return names().slice(loadNames.length);
    },
    /** The load is complete: programs linked from now on are late links. */
    loadComplete() {
      if (loadCount == null) { loadCount = count(); loadNames = names(); stages.push({ label: 'load-complete', programs: loadCount, at: now() }); }
      return loadCount;
    },
    isLoadComplete: () => loadCount != null,
    afterLoad() { return loadCount == null ? 0 : Math.max(0, count() - loadCount); },
    snapshot() {
      return { stages: stages.slice(), loadCount, afterLoad: loadCount == null ? 0 : Math.max(0, count() - loadCount) };
    },
  };
}
