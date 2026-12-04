export { isPackagedLiveWholeShipFile } from '../data/wholeShipVisualIdentity.js';
import { assertCompleteAppearanceAdmission } from './appearanceAdmissionReceipt.js';
import {
  WHOLE_SHIP_FILE_BY_DEF_ID,
  WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID,
  WHOLE_SHIP_LOD_FAMILY_BY_FILE,
  isPackagedLiveWholeShipFile,
  packagedLiveWholeShipFile,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID,
  WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
  SPAN_FACTION_KIT_BY_FACTION,
  WASP_FACTION_KIT_BY_FACTION,
  RIG_FACTION_KIT_BY_FACTION,
  CRADLE_FACTION_KIT_BY_FACTION,
  DRIFTER_FACTION_KIT_BY_FACTION,
  MULE_FACTION_KIT_BY_FACTION,
  RANGER_FACTION_KIT_BY_FACTION,
  KESTREL_FACTION_KIT_BY_FACTION,
  IRONBACK_FACTION_KIT_BY_FACTION,
  liveWholeShipSelection,
  factionIdForVisual,
  ordinaryWholeShipVisualForEntity,
} from '../data/wholeShipVisualIdentity.js';
import { lastShiftPackagedFile } from './lastShiftVisualIdentity.js';
import { LAST_SHIFT, lastShiftBodyKey } from '../data/lastShift.js';
import {
  salvageTenderWholeShipVisual,
  salvageTenderRequiresAuthoredHull,
} from '../features/salvageTender/visualIdentity.js';
import { isOrchardFrame, isOrchardPod, orchardPlaceTransform, orchardCatalogRows, ORCHARD_FRAME_FILE, ORCHARD_POD_FILE } from '../data/anvilOrchardIdentity.js';
import { recordOrchardAuthoredSource } from './anvilOrchardVisuals.js';
// LAST_ARGUMENT_INTEGRATION_V1
import { LAST_ARGUMENT as LAST_ARGUMENT_SPEC } from '../data/lastArgument.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { createIronKrakenVisual } from './ironKrakenVisuals.js';
import { isLastArgument } from '../data/lastArgumentBody.js';
import { isLatchActor,LATCH_PLACE_FILE,latchPlaceTransform,latchNineCatalogRow } from './latchNineVisuals.js';
import { isTallyThreeAssessor, TALLY_THREE_PLACE_FILE } from './tallyThreeVisuals.js';
import { tallyThreePlaceTransform } from '../data/tallyThreeBody.js';
import { isRedKiteEntity, RED_KITE_RADIUS } from '../data/redKiteBody.js';
import { isSableVennEntity, SABLE_VENN_RADIUS } from '../data/sableVennBody.js';
import { isIlexArkEntity, isIlexVaultEntity, ILEX_ARK_RADIUS } from '../data/ilexArkBody.js';
import { isKilnbackEntity, isKilnbackCask } from './kilnbackVisuals.js';
import { KILNBACK_RADIUS } from '../data/kilnbackBody.js';
import { isScissorwakeEntity, SCISSORWAKE_RADIUS } from '../data/scissorwakeBody.js';
import { isTowlineCrewEntity, isTowlineCleanupEntity, towlineCrewRadius } from '../data/towlineTableBodies.js';
import { isBorrowedVoiceRing, isBorrowedVoiceRecorder } from '../data/borrowedVoiceBody.js';
import { isPalletJackEntity, PALLET_JACK_RADIUS } from '../data/palletJackBody.js';
import { isMothlightTender, isMothlightLamp, MOTHLIGHT_RADIUS } from '../data/mothlightBody.js';
import { recordCeresWorkfleetAuthoredSource, recordLatchAuthoredSource } from '../core/machineryPresentation.js';
import { dedupWarn, noteLaneFault } from '../core/warnDedup.js';
import { rootTextureFault } from './textureReadiness.js';
import { installCeresCradleLayoutGuard, installCeresCradleLayoutGuardSteps } from './ceresCradleLayoutVisuals.js';
import { ceresWorkfleetCatalogRows, ceresWorkfleetRole, isCeresWorkfleetPlace, ceresWorkfleetPlaceFile, ceresWorkfleetPlaceTransform, CERES_BREAKER_ASSET, CERES_BREAKER_FILE, CERES_BREAKER_NORMALIZED_SCALE } from './ceresWorkfleetVisuals.js';
import { normalizeCeresWorkfleetPackageNodes } from './ceresWorkfleetPackageNodes.js';
import { CERES_SHIPBREAK_FILES, isCeresShipbreakSection, ceresShipbreakTransform, ceresShipbreakCatalogCollision } from './ceresShipbreakVisuals.js';
// GLTFKit: authored ship-part composition over the synchronous procedural visual boundary.
//
// The renderer must receive an Object3D immediately. We therefore return a stable boundary root,
// then install the authored payload once the real renderer/scene is available. Static opaque authored
// pieces are merged into ship-local batches; stateful pieces such as glass, thrusters, sockets,
// damage lights, and LOD hooks stay as normal objects.
import * as THREE from 'three';
import { handedFinPlacement, mirroredFinNode, mirroredFinPrimitive, oneSidedFinRecord,
  prepareMirroredFinGeometries, reflectFinMatrix } from './modularFinHandedness.js';
import { fitLegacyMultiroleFins } from './modularMultiroleFinPlacement.js';
import { fitLegacyMultiroleCockpit } from './modularMultiroleCockpitPlacement.js';
import { attachSwarmSpecialistVisual } from './swarmSpecialistVisuals.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { detachPackageTexture, isPackageGeometryDetached, rehydrateDetachedGeometries, retainPackageGeometryCpu, LIVE_PACKAGE_CPU_PAYLOAD } from './packageCpuDetach.js';
import { textureGpuResident } from './startupGpuResidency.js';
import { FACTION_PALETTES, TEAM_FALLBACK_PALETTES, paintDecalForPersonality } from '../data/palettes.js';
import { paletteWithShipAppearance, resolveShipDecal, shipAppearanceSignature } from '../core/shipAppearance.js';
import { FACTION_META } from '../data/factions.js';
import { stencilPayloadFor } from './illustratedStencils.js';
import { SHIPS } from '../data/ships.js';
import { modelTruthMountFractions, modelTruthRow, modelTruthRowForEntity } from '../data/modelTruth.js';
import { factionBerthById } from '../data/factionBerths.js';
import { placeDrawScaleFromRow } from '../data/modelTruthMounts.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { SWARM_ROSTER, SWARM_BOSS_ROTATION, SWARM_RULESET, bossPackagesFor } from '../data/swarmMode.js';
import { makeSwarmStockVisualSpec } from '../runtime/representativeCombatActors.js';
import { ARENA_ROOM_OWNER, planFoundryFurniture } from '../data/foundryArenaPlan.js';
import { currentResidencyContextGeneration } from './residencyManager.js';
import { representativeActorForId } from './representativeCombatActors.js';
import { adventureGateRecipeForEntity } from '../runtime/adventureGateRecipes.js';
import { foundryGeologyStockRecipe } from '../runtime/foundryVisualReservePlan.js';
import { representativeCombatActorRecipe, representativeCombatRecipeForEntity } from '../runtime/representativeCombatActors.js';
import { FIRST_ADVENTURE_TRAFFIC_KEY } from '../runtime/adventureTrafficRecipes.js';
import { HELIOS_ACTIVITY_SECTOR_ID } from '../data/sectorActivityPockets.js';
import { noteSharedTextureConsumer, releaseSharedTextureConsumer } from './pooledPresentationMarks.js';
import { authoredBoundaryPreparationSignature } from './runtime/sectorBoundaryLifecycle.js';
import { WEAPONS } from '../data/weapons.js';
import { MODULES } from '../data/modules.js';
import { EVERYDAY_SPACE_KIT_MODEL_BY_ID, EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { WRECK_AFTERMATH_MODEL_BY_ID, WRECK_AFTERMATH_PLACE_FILE_BY_ID } from '../data/wreckAftermathDressing.js';
import { buildAlienGrowthProp } from './faunaVisuals.js'; // Alien Ecology â€” procedural infestation kit
import { buildMachineProp } from './machineVisuals.js'; // Verge-Layer machine structures (doc 07)
import { dropWedgedAuthoredTasks, invalidateFailedAuthoredAssets, loadAuthoredPart, peekSettledAuthoredRecords } from './assetLoader.js';
import { detachBoundaryResolvingMarker, installBoundaryResolvingMarker, packagedPropSpec } from './visualOverrides.js';
import { getAssetResidency } from './assetResidency.js';
import { attachAuthoredMotionDriver, attachAuthoredMotionDriverSteps, bindInstanceMotion, bindInstanceMotionSteps } from './authoredMotion.js';
import { lampShareToken } from './lampBus.js';
import { installSingleSamplePackedOrmShader } from './packedOrmShader.js';
export { installSingleSamplePackedOrmShader } from './packedOrmShader.js';
import { configureRealtimeCanopyMaterials } from './canopyMaterialPolicy.js';
import { invalidateShadowCasterPolicy } from './shadowCasterPolicy.js';
import { armCallbackAfterPresent, postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS, forcedFrameSpend, FORCED_FRAME_BUDGET_MS, noteForcedFrameSpend } from './decodeTaskBudget.js';
import { createAsyncAdmission, AUTHORED_ASYNC_DEADLINE_MS } from './asyncAdmission.js';
import {
  TABLE_BAND,
  TABLE_DECODE_RUNWAY_SECONDS,
  TABLE_FRAME_SKIRT_WU,
  TABLE_PROMOTE_HORIZON_SECONDS,
  authoredPrefetchRadius,
  classifyTableBand,
  glassHalfExtents,
  isCriticalHubInCurrentSector,
  isCriticalStartingHub as isTableCriticalStartingHub,
  isOpeningStoryActor,
  tableCameraEnvelope,
  tableInstanceFarCullWu,
  tableLookAtDelta,
  tableOpeningCompositionWu,
  tableTravelSpeed,
} from './tabletopPolicy.js';
import { authoredRunwayHorizonSeconds, closingVelocity, declaredPlaceTargetRadius, willEntityEnterAuthoredUpgradeRunway } from './authoredAdmissionPolicy.js';
import { isReleaseAssetMode } from './releaseMode.js';
import { entityVisualCullRadius, primeDrawnCullStamps } from './visualCullRadius.js';
import { RENDER_PACKAGE_PILOTS } from './renderPackageManifest.js';
import * as kit from './ships/shipKit.js';
import { attachRetroMounts, isPairedRetroNozzle, sharedRetroHardwareMaterial, sharedRetroIdleHotMaterial } from './thruster/retroMounts.js';
import { attachPlaceHlod, attachStationHlod } from './hlod.js';
import { freezeStaticChildMatrices, freezeStaticChildMatricesSteps, freezeStaticTransformRootMarked, installStaticLodLeafMatrixUpdate } from './staticChildMatrices.js';
import { createDetonatorDartFuse, optimizeStaticBatchesForRoot } from './visualFactory.js';
import { attachLodState } from './lod.js';
import {
  canInstallWholeShipLodFamily,
  isOrdinaryLodShip,
  initialShipLodFromProjection,
  initialShipLodStillSafe,
  lodFileFromFamily,
  normalizeRequestedLod,
  resolveLiveWholeShipLodTransition,
  shouldCommitWholeShipLodLoad,
  WHOLE_SHIP_LOD_RUNTIME_DEMOTION,
} from './wholeShipLodPolicy.js';
import {
  instancePoolIdentity,
  packageBatchPoolKeyFromMaterial,
  stampGeometryBatchKey,
} from './materialBatchKey.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import {
  canBatchRenderPackageOwner,
  isRigidOpaqueBatchableSurface,
} from './rigidOpaqueBatchPolicy.js';
import {
  mountRigidOpaqueBatchSpecimenTwins,
  settleRigidOpaqueBatchSpecimenTwins,
} from './rigidOpaqueBatch.js';
import {
  AUTHORED_UPGRADE_OPENING_LIMIT,
  authoredUpgradeConcurrencyLimit as resolveAuthoredUpgradeConcurrency,
  combatantAdmissionPriority,
  openingFrameAdmissionPriority,
  planarRangeWU,
  sectorArrivalPriorityHint,
  survivalDefersArenaDressingJob,
} from './authoredUpgradePolicy.js';
import { shouldStartHeavyAdmissionEventually } from './admissionSliceBudget.js';
import {
  computeLoadoutFingerprint,
  MATERIAL_ABI_VERSION,
  createFlightRenderPackageCache,
} from './flightRenderPackage.js';
import { cookFlightProduct, cookFlightProductSteps } from './flightProductCooker.js';
import {
  FLIGHT_READY_ROLE,
  PLACE_PACKAGE_LAYER,
  createFlightReadySet,
  isFlightReadyStatus,
  isPlaceLayerBlockingFlightReady,
  selectPlacePackageLayer,
} from './flightReadySet.js';
import { entityPresenceRadius, PRESENTATION_TIER } from '../world/activityClassification.js';
import { ledgerAwarePos } from '../world/presentationSources.js';
import { canonicalizeObjectSurfaceProgramKeys, hasAttestedIllustratedPlowRimHook, installIllustratedSurface } from './illustratedSurface.js';
import { bindPlowRimDrawHandback, unbindPlowRimDrawHandback } from './forceLanguage/plowRim.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { sharedMaterialRoleFromAuthored, stampSharedMaterialRole } from './sharedMaterialRoles.js';

const flightRenderPackages = createFlightRenderPackageCache();
// A composed root is reusable only when it has no renderer-owned package/instance slots. Those
// slots carry scene and residency ownership and must be created through their package API. The
// safe template lane below covers immutable procedural/static-batch compositions and rebuilds only
// per-instance callbacks, bindings, transforms, and materials on a cache hit.
const flightRootTemplates = new Map();
// Eviction can drop the cache's strong reference while a live instance still owns the entry.
// Index those entries weakly for the context-loss walk; the instance's release closure owns
// their lifetime. Older environments without WeakRef use the same reference-counted lifetime.
const retiredFlightTemplateRefs = new Set();
const FLIGHT_ROOT_TEMPLATE_CACHE_LIMIT = 32;
// A count limit alone does not bound geometry memory: a handful of large ship compositions can
// retain far more than the same number of small templates. Keep the reusable set within a byte
// budget as well; active instances remain protected by the existing reference fence.
const FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES = 32 * 1024 * 1024;
let flightRootTemplateGeometryBytes = 0;
let flightTemplateProbeSequence = 0;

export function getFlightRenderPackageCache() {
  return flightRenderPackages;
}

export function getFlightRootTemplateCacheDiagnostics() {
  let liveInstanceRefs = 0;
  for (const entry of flightRootTemplates.values()) liveInstanceRefs += entry.instanceRefs;
  let retiredLiveEntries = 0;
  let retiredInstanceRefs = 0;
  let retiredGeometryBytes = 0;
  let retiredUnreachableRefs = 0;
  for (const ref of retiredFlightTemplateRefs) {
    const entry = ref && typeof ref.deref === 'function' ? ref.deref() : null;
    if (!entry || entry.disposed === true) {
      retiredUnreachableRefs++;
      continue;
    }
    retiredLiveEntries++;
    retiredInstanceRefs += Math.max(0, Number(entry.instanceRefs) || 0);
    retiredGeometryBytes += Math.max(0, Number(entry.retainedGeometryBytes) || 0);
  }
  return Object.freeze({
    size: flightRootTemplates.size,
    liveInstanceRefs,
    geometryBytes: flightRootTemplateGeometryBytes,
    geometryBudgetBytes: FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES,
    retiredReferenceCount: retiredFlightTemplateRefs.size,
    retiredLiveEntries,
    retiredInstanceRefs,
    retiredGeometryBytes,
    retiredUnreachableRefs,
    keys: Object.freeze([...flightRootTemplates.keys()]),
  });
}

/** Roots whose shared GPU resources may still carry the renderer's lost-generation listeners. */
export function collectFlightRootTemplateContextLossRoots() {
  const roots = new Set(detachedFoundryFlightRoots);
  for (const entry of flightRootTemplates.values()) {
    if (entry && !entry.disposed && entry.root) roots.add(entry.root);
  }
  for (const ref of retiredFlightTemplateRefs) {
    const entry = ref.deref();
    if (!entry || entry.disposed) retiredFlightTemplateRefs.delete(ref);
    else if (entry.root) roots.add(entry.root);
  }
  return [...roots];
}
import { applyInstanceChunkSubmitPolicy } from './instanceChunkSubmitPolicy.js';
import {
  createOpaqueMaterialBatchState,
  syncOpaqueMaterialBatches,
} from './opaqueMaterialBatch.js';
import {
  rememberStaticBatchGeometry,
  ensureStaticBatchGeometryBounds,
  staticBatchGeometryCacheKey,
  takeCachedStaticBatchGeometry,
  retainStaticBatchGeometry,
  retainStaticBatchGeometryForObject,
  releaseStaticBatchGeometryForObject,
  retainStaticBatchGeometryTree,
  releaseStaticBatchGeometryTree,
  isManagedStaticBatchGeometry,
} from './staticBatchGeometryCache.js';
import { configureTransparentSinglePassSurfaces } from './transparentSinglePassPolicy.js';
import {
  canonicalizeAuthoredProgramState,
  canonicalProgramsLinked,
  mountCanonicalProgramSpecimens,
  noteCanonicalProgramsLinked,
  settleCanonicalProgramSpecimens,
} from './programCanon.js';
import { installWorldSitePresentation } from './worldSitePresentation.js';
import { resolveCollisionProxyManifest, effectiveCorridorBearingDeg } from '../data/collisionProxyManifests.js';
import { STORMSHIFT_RECEIVER_COLLISION, STORMSHIFT_RECEIVER_SOLIDS, STORMSHIFT_RECEIVER_SOURCE_SCALE } from '../data/stormshiftReceiverCollision.js';
import {
  entityRequiresAuthoredPresentation,
  entityIsMissionCritical,
  hasExplicitAuthoredGeologyPresentation,
  hasExplicitAuthoredPayloadPresentation,
  PRESENTATION_ADMISSION,
  setPresentationAdmission,
} from '../core/presentationAdmission.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createDynamicBufferCoordinator,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  unregisterDynamicBufferOwner,
} from './dynamicBufferRanges.js';
import {
  createWebGlDisposeListenerProvenance,
  describeWebGlDisposeListenerProvenance,
  mergeWebGlDisposeListenerProvenance,
} from './contextResourceLifecycle.js';

const PART_ROOT = 'assets/ships/parts/';
const PART_RELEASE_ROOT = 'assets/ships/release/parts/';
const AUTHORED_CARGO_CAPSULE_FILE = 'pods/pod_cargo_container.glb';
// PQ-195.00: the SP-07 flywheel assembly is the second authored payload body. File and loader
// slot follow the entity's own authoredPayloadAssetId; the capsule variant below is untouched.
const AUTHORED_SP07_PAYLOAD_ASSET_ID = 'place_breakaway_sp07';
const AUTHORED_SP07_PAYLOAD_FILE = 'places/place_breakaway_sp07.glb';
// ANI-11: jettisoned-cargo payloads (the pods the starter beam splits) render the rigged
// place pod â€” its render package carries the door rig's MOTION_* pivots + sealed motion bank.
// Matches data.payloadType === 'jettisoned_cargo' (JETTISONED_CARGO_PAYLOAD_TYPE in lootShards).
const AUTHORED_RIGGED_POD_FILE = 'places/place_cargo_pod_standard.glb';
function authoredPayloadIsSpindle(entity) {
  return entity?.data?.authoredPayloadAssetId === AUTHORED_SP07_PAYLOAD_ASSET_ID;
}
function authoredPayloadIsRiggedPod(entity) {
  return entity?.data?.payloadType === 'jettisoned_cargo';
}
export function authoredPayloadFileForEntity(entity) {
  if (isOrchardPod(entity)) return ORCHARD_POD_FILE;
  if (isMothlightLamp(entity)) return 'wholeships/mothlight_lamp.glb';
  if (isBorrowedVoiceRing(entity)) return 'wholeships/borrowed_voice_ring.glb';
  if (isBorrowedVoiceRecorder(entity)) return `wholeships/borrowed_voice_${entity.data.borrowedVoiceRecorderId}.glb`;
  if (isKilnbackCask(entity)) return 'wholeships/kilnback_cask.glb';
  if (isTowlineCleanupEntity(entity)) return 'wholeships/towline_debris.glb';
  if (isIlexVaultEntity(entity)) return 'wholeships/ilex_vault.glb';
  if (authoredPayloadIsRiggedPod(entity)) return AUTHORED_RIGGED_POD_FILE;
  return authoredPayloadIsSpindle(entity) ? AUTHORED_SP07_PAYLOAD_FILE : AUTHORED_CARGO_CAPSULE_FILE;
}
export function authoredPayloadSlotForEntity(entity) {
  if (isOrchardPod(entity)) return 'place';
  // The ring is an inert wreck carrying one exact Forge hull, never a dockable station.
  if (isBorrowedVoiceRing(entity)) return 'hull';
  return (authoredPayloadIsSpindle(entity) || authoredPayloadIsRiggedPod(entity)) ? 'place' : 'pod';
}
// Draw-time fit: the spindle is authored 1:1 in WU (scale 1 always); the capsule keeps
// the longest-axis fit. Exported for the PQ-195.00 render-selector contract test.
export function authoredPayloadDrawScale(entity, targetRadius, authoredEnvelope) {
  if (isOrchardPod(entity)) return 1;
  if (isMothlightLamp(entity)) return 1;
  if (isBorrowedVoiceRing(entity) || isBorrowedVoiceRecorder(entity)) return 1;
  if (isKilnbackCask(entity) || isTowlineCleanupEntity(entity)) return 1;
  if (isIlexVaultEntity(entity)) return 1;
  if (authoredPayloadIsSpindle(entity)) return 1;
  return (targetRadius * 2) / authoredEnvelope;
}
const WRECK_CATHEDRAL_PLACE_ID = 'place_landmark_wreck_cathedral';
const CLAIM_RELAY_PLACE_ID = 'place_claim_outpost_relay';
const WRECK_CATHEDRAL_CLOSED_MATERIAL_ROLES = new Set([
  'copper_coil',
  'heat_affected_alloy',
  'hull',
  'maintenance_mark',
  'mechanical',
  'signal',
  'warning',
]);
const KESTREL_HERO_ASSET_ID = 'SF_K0_KESTREL_BORROWED_TIME';
const INSTANCE_CHUNK_SIZE = 64;
const AUTHORED_INSTANCE_MATRIX = 0;
const INSTANCE_FAR_CULL_RADIUS = tableInstanceFarCullWu();
const INSTANCE_FRUSTUM_PAD = 420;
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_AUTHORED_DISPOSE_PROBE_RECEIPT = Object.freeze({ captured: false, listener: null });
const HIDDEN_INSTANCE_OWNER_FRAME = Object.freeze({ frame: 0, visible: false });
const sceneStates = new WeakMap();
const libraryByRenderer = new WeakMap();
const resolvedLibraryByRenderer = new WeakMap();
const planAdmissionByRenderer = new WeakMap();
const decodeAdmissionDiagnosticsByRenderer = new WeakMap();
const sharedMaterialVariants = new Map();
const sharedReadabilityShellVariants = new Map();
const ownerReleaseState = new WeakMap();
const transferringOwnerInstances = new WeakSet();
const compositionPrimitiveCache = new WeakMap();
const upgradeQueuesByScene = new WeakMap();
// Kept boundaries can be reused by a new queue after save/load retires the old one. A late
// continuation must only release or publish resources belonging to its own admission.
const upgradeTokensByBoundary = new WeakMap();
const publishedShipSceneByBoundary = new WeakMap();
const bootstrapResidencyOwnersByRenderer = new WeakMap();
const authoredInstancedMeshDisposeRegistrationByRenderer = new WeakMap();
const authoredInstancedMeshDisposeProbeByRenderer = new WeakMap();
// Probe renders attempted in this context generation. Registration normally completes in one; the
// cap keeps a registration that cannot complete (a renderer change, a lost context mid-probe) from
// costing a probe scene render â€” and its program links â€” on every later frame.
const authoredInstancedMeshDisposeProbeAttemptsByRenderer = new WeakMap();
const AUTHORED_DISPOSE_PROBE_MAX_ATTEMPTS = 3;
const contractRecordsBySlot = new Map();
const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));
const WEAPON_BY_ID = new Map(WEAPONS.map((weapon) => [weapon.id, weapon]));
const MODULE_BY_ID = new Map(MODULES.map((module) => [module.id, module]));
const IDENTITY_MATRIX = new THREE.Matrix4();
const BATCH_INVERSE = new THREE.Matrix4();
const BATCH_LOCAL = new THREE.Matrix4();
const CULL_PROJECTION = new THREE.Matrix4();
const CULL_FRUSTUM = new THREE.Frustum();
const CULL_CAMERA_POSITION = new THREE.Vector3();
const CULL_SPHERE = new THREE.Sphere(new THREE.Vector3(), INSTANCE_FRUSTUM_PAD);
let fallbackNavLightGeometry = null;
const SHIP_ASSEMBLY_SLOTS = Object.freeze(['hull', 'cockpit', 'engine', 'fin', 'weapon', 'greeble', 'gear', 'pod']);
const STATION_ARCHETYPE_FILES = Object.freeze([
  'places/place_station_trade_hub.glb',
  'places/place_station_refinery.glb',
  'places/place_station_military.glb',
  'places/place_station_blackmarket.glb',
  'places/place_station_fab.glb',
  'places/place_station_mining.glb',
  'places/place_station_research.glb',
  'places/place_gate_jump_ring.glb',
  'places/place_claim_outpost_base.glb',
  'places/place_nyx_false_gate.glb',
]);
// PQ-193.09: existing foundry trade-hub overlay identities. Garnish on the live hub, never a
// replacement body and never a new faction system.
const TRADE_HUB_OVERLAY_FILE_BY_FACTION = Object.freeze({
  faction_free: 'places/var_station_trade_hub_free_overlay_v01.glb',
  faction_mts: 'places/var_station_trade_hub_mts_overlay_v01.glb',
  faction_scn: 'places/var_station_trade_hub_scn_overlay_v01.glb',
});
const TRADE_HUB_OVERLAY_FILES = Object.freeze(Object.values(TRADE_HUB_OVERLAY_FILE_BY_FACTION));
// Row 512: faction station kits. One authored garnish set per expansion faction in a
// canonical station-envelope shell (tools/blender/forge/station_kit.py); at compose the
// kit's measured bounds are stretched per-axis onto the resolved archetype's authored
// bounds x STATION_KIT_FIT_MARGIN, so the same refinery reads Drift orange in Ceres and
// Vael nacre in the Veil without a body per faction x archetype. The three authored Helios
// overlays keep precedence on the hub they were built for.
const STATION_KIT_OVERLAY_FILE_BY_FACTION = Object.freeze({
  faction_scn: 'places/var_station_kit_concord_v01.glb',
  faction_mts: 'places/var_station_kit_meridian_v01.glb',
  faction_dmc: 'places/var_station_kit_drift_v01.glb',
  faction_reach: 'places/var_station_kit_reach_v01.glb',
  faction_quiet: 'places/var_station_kit_quiet_v01.glb',
  faction_vael: 'places/var_station_kit_vael_v01.glb',
  faction_free: 'places/var_station_kit_frontier_v01.glb',
  faction_choir: 'places/var_station_kit_choir_v01.glb',
  faction_helix: 'places/var_station_kit_helix_v01.glb',
  faction_understory: 'places/var_station_kit_understory_v01.glb',
  faction_fulfillment: 'places/var_station_kit_fulfillment_v01.glb',
  faction_archive: 'places/var_station_kit_archive_v01.glb',
  faction_pitborn: 'places/var_station_kit_pitborn_v01.glb',
  faction_verge_layers: 'places/var_station_kit_verge_v01.glb',
});
const STATION_KIT_OVERLAY_FILES = Object.freeze(Object.values(STATION_KIT_OVERLAY_FILE_BY_FACTION));
const STATION_KIT_OVERLAY_FILE_SET = new Set(STATION_KIT_OVERLAY_FILES);
// The kit's own measured bounds are the canonical shell: garnish authored at the shell
// lands at the station's authored bounds x this margin â€” just proud of the silhouette.
const STATION_KIT_FIT_MARGIN = 1.05;
// The seven station archetypes the kits dress (05 Â§5). The jump ring and the billboard
// prop are not stations in this sense â€” they keep their bare authored body.
const STATION_KIT_ARCHETYPE_FILE_SET = new Set([
  'places/place_station_trade_hub.glb',
  'places/place_station_refinery.glb',
  'places/place_station_military.glb',
  'places/place_station_blackmarket.glb',
  'places/place_station_fab.glb',
  'places/place_station_mining.glb',
  'places/place_station_research.glb',
]);
const CLAIM_SPECIALIZATION_PLACE_FILE_BY_ID = Object.freeze({
  spec_refinery: 'places/place_claim_outpost_refinery.glb',
  spec_relay: 'places/place_claim_outpost_relay.glb',
  spec_bastion: 'places/place_claim_outpost_bastion.glb',
});
// PQ-193.10: opening dock / dead hulk / debris chunk publish the remastered packaged
// GLBs already on disk. Same-slot identities. Military/grit dock variants stay unrouted
// (sealed foreground hid the selected ship).
export const OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID = Object.freeze({
  place_dock_interior: 'places/place_dock_interior.glb',
  place_dead_hulk: 'places/place_dead_hulk.glb',
  place_debris_chunk: 'places/place_debris_chunk.glb',
});
// PQ-193.05: the five WORLD_VISUAL_CENSUS A shapes publish packaged bodies, never primitives.
// Drone/wreck/gate entries mirror the live runtime selectors (visualFactory packaged bodies for
// drone/wreck entities, the station-archetype path for gates). Mine + massSeed have no authored
// body on disk and stay explicitly uncommissioned rather than borrowing a substitute prop.
export const PQ_193_05_DRONE_PACKAGED_FILE = 'places/place_mining_drone.glb';
export const PQ_193_05_GATE_PACKAGED_FILE = 'places/place_gate_jump_ring.glb';
export const PQ_193_05_WRECK_PACKAGED_FILES = Object.freeze([
  'places/place_aftermath_aft_engine_section.glb',
  'places/place_aftermath_aft_cockpit_section.glb',
  'places/place_aftermath_aft_cargo_module.glb',
  'places/place_aftermath_wreck_corvette_turret.glb',
  'places/place_aftermath_aft_weapon_spar.glb',
  'places/place_aftermath_aft_pressure_tank.glb',
]);
export const PQ_193_05_UNCOMMISSIONED_ENTITY_TYPES = Object.freeze(['mine', 'massSeed']);
export function resolve19305CensusAEntityPackagedFile(entity) {
  if (!entity) return null;
  if (entity.type === 'drone') return PQ_193_05_DRONE_PACKAGED_FILE;
  if (entity.type === 'station' && entity.data
    && (entity.data.isGate === true || entity.data.isWormhole === true)) {
    return PQ_193_05_GATE_PACKAGED_FILE;
  }
  // Wreck: the per-entity choice (hazardous / military / hash) lives with the visualFactory
  // packaged-body pointer; the legal body set is PQ_193_05_WRECK_PACKAGED_FILES. Mine +
  // massSeed: uncommissioned â€” null, never a substitute.
  return null;
}

/** The canonical jump rings present in this Adventure sector's actual roster. */
export function isAdventureEntryGate(entity, state) {
  return entity?.type === 'station' && entity.alive !== false && entity.data?.isGate === true
    && entity.data.homeSectorId === state?.world?.currentSectorId
    && Number.isSafeInteger(entity.occupantGeneration) && entity.occupantGeneration > 0
    && !!adventureGateRecipeForEntity(entity);
}
export function is19305PackagedWreckFile(file) {
  const normalized = String(file || '').replace(/^.*places\//, 'places/');
  return PQ_193_05_WRECK_PACKAGED_FILES.includes(normalized);
}
const PLACE_FILES = Object.freeze([
  'places/place_last_shift_fairlead.glb',
  LATCH_PLACE_FILE,
  ...Object.values(CERES_SHIPBREAK_FILES),
  'places/place_lane_beacon.glb',
  'places/place_nav_buoy.glb',
  'places/place_47a_rescue_capsule.glb',
  'places/place_asteroid_seamed.glb',
  OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID.place_debris_chunk,
  'places/place_station_billboard.glb',
  'places/place_memorial_array.glb',
  OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID.place_dead_hulk,
  OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID.place_dock_interior,
  'places/place_ceres_bait_wreck.glb',
  'places/place_ceres_grave_shard.glb',
  'places/place_conveyor_barge.glb',
  'places/place_charon_colony_service_barge.glb',
  'places/place_last_shift_fairlead.glb',
  'places/place_mining_drone.glb',
  'places/place_lane_pin.glb',
  'places/place_cold_locker.glb',
  'places/place_tally_post.glb',
  'places/place_claim_mark.glb',
  'places/place_ash_pin.glb',
  'places/place_whistle.glb',
  'places/place_asteroid_rock_a.glb',
  'places/place_asteroid_rock_b.glb',
  'places/place_asteroid_rock_c.glb',
  'places/place_asteroid_graffiti.glb',
  // Row 495: the 24-body rock family (05 Â§2 â€” three sizes x eight substances). The swarm
  // ladder throws these; each reads its substance from silhouette and surface language.
  'places/place_rock_cooked_rock_boulder.glb',
  'places/place_rock_cooked_rock_monolith.glb',
  'places/place_rock_cooked_rock_pebble.glb',
  'places/place_rock_crystal_boulder.glb',
  'places/place_rock_crystal_monolith.glb',
  'places/place_rock_crystal_pebble.glb',
  'places/place_rock_ice_boulder.glb',
  'places/place_rock_ice_monolith.glb',
  'places/place_rock_ice_pebble.glb',
  'places/place_rock_junk_boulder.glb',
  'places/place_rock_junk_monolith.glb',
  'places/place_rock_junk_pebble.glb',
  'places/place_rock_metallic_ore_boulder.glb',
  'places/place_rock_metallic_ore_monolith.glb',
  'places/place_rock_metallic_ore_pebble.glb',
  'places/place_rock_reef_metal_boulder.glb',
  'places/place_rock_reef_metal_monolith.glb',
  'places/place_rock_reef_metal_pebble.glb',
  'places/place_rock_silicate_boulder.glb',
  'places/place_rock_silicate_monolith.glb',
  'places/place_rock_silicate_pebble.glb',
  'places/place_rock_slag_boulder.glb',
  'places/place_rock_slag_monolith.glb',
  'places/place_rock_slag_pebble.glb',
  'places/place_claim_outpost_base.glb',
  // PQ-022.heist-receivers-promote: the Tethys heist catcher/fence wear their own KEEP re-authored
  // bodies; the shared base/refinery files above stay with the World Site stages.
  'places/place_claim_outpost_catcher.glb',
  'places/place_claim_outpost_fence.glb',
  // PQ-018 admission: the Wreck Cathedral hero landmark resolves through the same authored-place
  // path as every other place. Its World Site manifest, Ceres placement, and route acceptance are
  // separate PQ-018 phases; registration here only makes the release artifact resolvable.
  'places/place_landmark_wreck_cathedral.glb',
  // Forge hero landmarks (D54): the named wonders get their own bodies.
  'places/place_landmark_candle_fleet.glb',
  'places/place_landmark_resonant_cathedral.glb',
  'places/place_landmark_skerris_throne.glb',
  // PQ-195.00: the SP-07 spindle (authored payload) and the capture fork machine resolve through
  // the same authored-place path. The fork GLB's origin is the mouth plane (no recentering).
  'places/place_breakaway_sp07.glb',
  'places/place_breakaway_fork.glb',
  // GFX-4: the Quiessence becalmed dark freighters â€” three bespoke hulls ringing the buoy.
  'places/place_quiessence_freighter_a.glb',
  'places/place_quiessence_freighter_b.glb',
  'places/place_quiessence_freighter_c.glb',
  // SEED-SC-08 / SEED-SC-15's postcard wrecks (place_rhea_slag_hauler /
  // place_proteus_funnel) are deliberately NOT in this list: they resolve through
  // POSTCARD_LANDMARK_PLACE_FILE_BY_ID's authored-set-piece gate like the other
  // postcards, so ordinary dressing can never borrow them.
  ...Object.values(CLAIM_SPECIALIZATION_PLACE_FILE_BY_ID),
  ...STATION_ARCHETYPE_FILES,
  ...TRADE_HUB_OVERLAY_FILES,
  ...STATION_KIT_OVERLAY_FILES,
]);
const PLACE_FILE_BY_ID = Object.freeze(Object.fromEntries(PLACE_FILES.map((file) => [
  file.replace(/^places\//, '').replace(/\.glb$/, ''),
  file,
])));
let fallbackPlaceGeometry = null;
let fallbackStationCoreGeometry = null;
let fallbackStationRingGeometry = null;
let fallbackStationSparGeometry = null;
let boundsProxyGeometry = null;

// Runtime slots mirror assets/ships/parts/parts_manifest.json. Only list files that are actually
// vendored; missing slots fall back procedurally instead of producing browser 404s.
// WebGL context restore: authored part blueprints and their derived shared material variants
// hold GPU resources that are invalid after the context is recreated. Clear them so subsequent
// ships reload authored parts and rebuild fresh materials.
export function invalidatePartsLibraryCaches(renderer) {
  sharedMaterialVariants.clear();
  sharedReadabilityShellVariants.clear();
  if (renderer) {
    const bootstrapOwner = bootstrapResidencyOwnersByRenderer.get(renderer);
    if (bootstrapOwner) {
      const residency = getAssetResidency(renderer);
      if (residency) residency.releaseOwner(bootstrapOwner, 'parts-library-invalidated');
      bootstrapResidencyOwnersByRenderer.delete(renderer);
    }
    const promises = libraryByRenderer.get(renderer);
    if (promises) promises.clear();
    const resolved = resolvedLibraryByRenderer.get(renderer);
    if (resolved) resolved.clear();
    const admissions = planAdmissionByRenderer.get(renderer);
    if (admissions) admissions.clear();
  }
}

export function syncAuthoredInstancePools(scene, opts = {}) {
  const state = scene && sceneStates.get(scene);
  return state ? syncSceneState(state, opts) : null;
}

/** Visit live slots owned by one boundary after pool sync. Eligibility is the visible authored
 * chain. Submission also requires a populated slot in a visible, attached source chunk. */
export function visitAuthoredInstancePoolOwnerSlots(scene, owner, visit) {
  const slots = sceneStates.get(scene)?.ownerSlots.get(owner)?.slots;
  if (!slots) return 0;
  let ownerVisible = false;
  for (let node = owner; node?.visible; node = node.parent) {
    if (node === scene) {
      ownerVisible = true;
      break;
    }
  }
  let count = 0;
  for (const slot of slots) {
    const { chunk, index, proxy } = slot;
    // Pending package allocations have not acquired the surface from its direct mesh.
    if (slot.released || chunk.retired || chunk.slots.get(index) !== slot
        || (chunk.packageAdmission && !chunk.packageAdmission.activated)) continue;
    const mesh = chunk.mesh;
    const eligible = ownerVisible && visibleProxyChainReachesOwner(proxy, owner);
    const submitted = eligible && slot.lastSubmitted && slot.matrixInitialized
      && chunk.visibleIndices.has(index) && index < mesh.count && mesh.visible
      && boundaryBelongsToScene(mesh, scene) && instanceSlotPoseCurrent(slot);
    visit(mesh, proxy, index, submitted, eligible, chunk);
    count++;
  }
  return count;
}

export function collectAuthoredInstancePoolRoots(scene) {
  const state = scene && sceneStates.get(scene);
  if (!state) return [];
  const roots = [];
  for (const pool of state.pools.values()) {
    for (const chunk of pool.chunks) {
      const mesh = chunk && chunk.mesh;
      if (mesh && mesh.visible !== false && mesh.count > 0 && mesh.parent) roots.push(mesh);
    }
  }
  return roots;
}

/**
 * Capture Three's renderer/context-generation disposal callbacks without relying on Function.name.
 * A private one-instance InstancedMesh is rendered once through the real renderer into a private
 * target. Its geometry, main/shadow materials, sampled texture, target, and object cannot receive
 * foreign listeners, so every captured callback is exact provenance even after minification.
 */
export function beginAuthoredInstanceMeshDisposeRegistrationProbe(scene, renderer) {
  if (!scene || typeof scene.add !== 'function' || !renderer) return null;
  const currentRegistration = authoredInstancedMeshDisposeRegistrationByRenderer.get(renderer);
  if (currentRegistration?.complete === true) return null;
  if (authoredInstancedMeshDisposeProbeByRenderer.has(renderer)) return null;
  const attempts = authoredInstancedMeshDisposeProbeAttemptsByRenderer.get(renderer) || 0;
  if (attempts >= AUTHORED_DISPOSE_PROBE_MAX_ATTEMPTS) return null;
  authoredInstancedMeshDisposeProbeAttemptsByRenderer.set(renderer, attempts + 1);
  // How many times the private probe actually rendered: it should be once per context generation.
  // A count that keeps climbing in flight means registration never completes and every frame pays
  // a probe scene render (read by the launch probes).
  if (renderer.userData && typeof renderer.userData === 'object') {
    renderer.userData.spacefaceDisposeProbeRuns = (renderer.userData.spacefaceDisposeProbeRuns || 0) + 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, 0,
    0.5, -0.5, 0,
    0, 0.5, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0,
    1, 0,
    0.5, 1,
  ], 2));
  const texture = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  texture.needsUpdate = true;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  const material = new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5 });
  material.colorWrite = false;
  material.depthTest = false;
  material.depthWrite = false;
  const probe = new THREE.InstancedMesh(geometry, material, 1);
  probe.name = 'SF_PrivateInstancedMeshDisposeRegistrationProbe';
  // One instance, not zero: the vendored three skips count<=0 InstancedMeshes before objects.update()
  // (W140-F-C), so a zero-count probe never attached a single dispose listener, registration never
  // completed, and the probe re-rendered (and re-linked its depth/distance programs) every frame.
  // Nothing is visible: colorWrite/depthWrite are off and the target is a private 1x1.
  probe.count = 1;
  probe.visible = true;
  probe.frustumCulled = false;
  probe.castShadow = true;
  probe.userData.spacefacePrivateContextProbe = true;

  const probeScene = new THREE.Scene();
  const probeCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
  probeCamera.position.set(0, 0, 2);
  probeCamera.lookAt(0, 0, 0);
  probeCamera.updateMatrixWorld(true);
  const directionalLight = new THREE.DirectionalLight(0xffffff, 0);
  directionalLight.castShadow = true;
  directionalLight.position.set(0, 0, 2);
  directionalLight.target.position.set(0, 0, 0);
  directionalLight.shadow.mapSize.set(1, 1);
  const pointLight = new THREE.PointLight(0xffffff, 0, 4);
  pointLight.castShadow = true;
  pointLight.position.set(0, 0, 2);
  pointLight.shadow.mapSize.set(1, 1);
  probeScene.add(probe, directionalLight, directionalLight.target, pointLight);

  const renderTarget = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
  });
  renderTarget.texture.generateMipmaps = false;

  const receipt = {
    captured: createWebGlDisposeListenerProvenance(),
    captureErrors: [],
    directionalLight,
    ended: false,
    geometry,
    material,
    pointLight,
    probe,
    probeCamera,
    probeScene,
    renderTarget,
    renderer,
    scene,
    texture,
  };
  const capturePrivateRegistration = (resource, key) => {
    const addEventListener = resource.addEventListener;
    Object.defineProperty(resource, 'addEventListener', {
      configurable: true,
      writable: true,
      value(type, listener) {
        if (type === 'dispose') receipt.captured[key].add(listener);
        return addEventListener.call(this, type, listener);
      },
    });
  };
  capturePrivateRegistration(probe, 'instancedMeshes');
  capturePrivateRegistration(geometry, 'geometries');
  capturePrivateRegistration(material, 'materials');
  capturePrivateRegistration(texture, 'textures');
  capturePrivateRegistration(renderTarget, 'renderTargets');
  authoredInstancedMeshDisposeProbeByRenderer.set(renderer, receipt);

  const canRenderProbe = typeof renderer.render === 'function'
    && typeof renderer.setRenderTarget === 'function';
  if (canRenderProbe) {
    const previousTarget = typeof renderer.getRenderTarget === 'function'
      ? renderer.getRenderTarget()
      : null;
    const previousCubeFace = typeof renderer.getActiveCubeFace === 'function'
      ? renderer.getActiveCubeFace()
      : 0;
    const previousMipmapLevel = typeof renderer.getActiveMipmapLevel === 'function'
      ? renderer.getActiveMipmapLevel()
      : 0;
    const shadowMap = renderer.shadowMap || null;
    const previousShadowState = shadowMap ? {
      autoUpdate: shadowMap.autoUpdate,
      enabled: shadowMap.enabled,
      needsUpdate: shadowMap.needsUpdate,
    } : null;
    try {
      if (shadowMap) {
        shadowMap.enabled = true;
        shadowMap.autoUpdate = true;
        shadowMap.needsUpdate = true;
      }
      renderer.setRenderTarget(renderTarget, 0, 0);
      renderer.render(probeScene, probeCamera);
    } catch (error) {
      receipt.captureErrors.push(String(error?.message || error));
    } finally {
      try {
        renderer.setRenderTarget(previousTarget, previousCubeFace, previousMipmapLevel);
      } catch (error) {
        receipt.captureErrors.push(`render-target restore failed: ${String(error?.message || error)}`);
      }
      if (shadowMap && previousShadowState) {
        shadowMap.enabled = previousShadowState.enabled;
        shadowMap.autoUpdate = previousShadowState.autoUpdate;
        shadowMap.needsUpdate = previousShadowState.needsUpdate;
      }
    }
  }
  return receipt;
}

export function endAuthoredInstanceMeshDisposeRegistrationProbe(receipt) {
  if (!receipt || receipt.ended === true) {
    return EMPTY_AUTHORED_DISPOSE_PROBE_RECEIPT;
  }
  receipt.ended = true;
  const {
    captured,
    captureErrors,
    directionalLight,
    geometry,
    material,
    pointLight,
    probe,
    probeScene,
    renderTarget,
    renderer,
    texture,
  } = receipt;
  let registration = renderer
    ? authoredInstancedMeshDisposeRegistrationByRenderer.get(renderer)
    : null;
  if (!registration) {
    registration = createWebGlDisposeListenerProvenance();
    registration.captureErrors = [];
  }
  mergeWebGlDisposeListenerProvenance(registration, captured);
  registration.captureErrors.push(...captureErrors);
  const provenanceStatus = describeWebGlDisposeListenerProvenance(registration);
  registration.complete = provenanceStatus.complete;
  if (renderer && Object.values(provenanceStatus.listenerCounts).some((count) => count > 0)) {
    authoredInstancedMeshDisposeRegistrationByRenderer.set(renderer, registration);
  }
  if (renderer && authoredInstancedMeshDisposeProbeByRenderer.get(renderer) === receipt) {
    authoredInstancedMeshDisposeProbeByRenderer.delete(renderer);
  }

  // Probe cleanup must never mask the caller's render failure. Exhaust every private resource and
  // report capture state; the next draw retries automatically when no listener was registered.
  try { probe?.removeFromParent?.(); } catch (_) { /* private cleanup only */ }
  try { probe?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { directionalLight?.shadow?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { pointLight?.shadow?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { renderTarget?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { geometry?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { material?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { texture?.dispose?.(); } catch (_) { /* preserve caller render result/error */ }
  try { probeScene?.clear?.(); } catch (_) { /* preserve caller render result/error */ }
  const listener = captured.instancedMeshes.values().next().value || null;
  return {
    captured: listener !== null,
    captureErrors: registration.captureErrors.slice(),
    complete: registration.complete,
    listener,
    provenanceStatus,
    registration,
  };
}

/**
 * Detached package-pool targets are not reachable from the live scene while a sector boundary is
 * being prepared. Three attaches one object-level disposal listener when an InstancedMesh reaches
 * an actual render. Its Function.name is not stable in the shipped minified bundle, so the renderer
 * captures the exact callback identity with a private probe. Detach only that proven old-context
 * identity; foreign listeners remain untouched and the first restored draw captures the successor.
 */
export function prepareAuthoredInstancePoolsForContextLoss(scene, renderer) {
  const state = scene && sceneStates.get(scene);
  const provenance = renderer
    ? authoredInstancedMeshDisposeRegistrationByRenderer.get(renderer)
    : null;
  const roots = [];
  const seenRoots = new Set();
  const addRoot = (root) => {
    if (!root || seenRoots.has(root)) return;
    seenRoots.add(root);
    roots.push(root);
  };
  addRoot(scene);
  if (!state) {
    if (renderer) {
      authoredInstancedMeshDisposeRegistrationByRenderer.delete(renderer);
      authoredInstancedMeshDisposeProbeAttemptsByRenderer.delete(renderer);
    }
    return {
      provenance: provenance || createWebGlDisposeListenerProvenance(),
      provenanceStatus: describeWebGlDisposeListenerProvenance(provenance),
      roots,
    };
  }
  for (const preparedRoots of state.preparedAuthoredRoots?.values() || EMPTY_ARRAY) {
    for (const root of preparedRoots) addRoot(root);
  }
  const chunks = new Set(state.retiringChunks || EMPTY_ARRAY);
  for (const pool of state.pools.values()) {
    for (const chunk of pool.chunks) chunks.add(chunk);
  }
  for (const chunk of chunks) {
    const mesh = chunk && chunk.mesh;
    if (!mesh) continue;
    addRoot(mesh);
  }
  if (renderer) {
    authoredInstancedMeshDisposeRegistrationByRenderer.delete(renderer);
    authoredInstancedMeshDisposeProbeAttemptsByRenderer.delete(renderer);
  }
  return {
    provenance: provenance || createWebGlDisposeListenerProvenance(),
    provenanceStatus: describeWebGlDisposeListenerProvenance(provenance),
    roots,
  };
}

function registerPreparedAuthoredRoot(scene, boundary, root) {
  if (!scene || !boundary || !root) return false;
  const state = sceneState(scene);
  let roots = state.preparedAuthoredRoots.get(boundary);
  if (!roots) {
    roots = new Set();
    state.preparedAuthoredRoots.set(boundary, roots);
  }
  roots.add(root);
  return true;
}

function unregisterPreparedAuthoredRoot(scene, boundary, root) {
  const state = scene && sceneStates.get(scene);
  const roots = state?.preparedAuthoredRoots?.get(boundary);
  if (!roots) return false;
  roots.delete(root);
  if (roots.size === 0) state.preparedAuthoredRoots.delete(boundary);
  return true;
}

function registerPreparedAuthoredAdmission(scene, boundary, authored) {
  const root = authored?.root;
  if (!root) return false;
  const contextRoots = new Set([root]);
  for (const object of authored.ownerLocalObjects || EMPTY_ARRAY) contextRoots.add(object);
  for (const geometry of authored.ownerLocalGeometries || EMPTY_ARRAY) contextRoots.add(geometry);
  for (const material of authored.ownerLocalMaterials || EMPTY_ARRAY) contextRoots.add(material);
  for (const instance of authored.renderPackageInstances || EMPTY_ARRAY) {
    if (instance?.root) contextRoots.add(instance.root);
    for (const node of instance?.planNodes || EMPTY_ARRAY) contextRoots.add(node);
  }
  let registered = false;
  for (const contextRoot of contextRoots) {
    registered = registerPreparedAuthoredRoot(scene, boundary, contextRoot) || registered;
  }
  if (!registered) return false;
  // A real mounted boundary owns these prepared bytes before its first GPU upload/detach.
  // Publication keeps the lease; the existing epoch-scoped owner cleanup retires failures,
  // replacement admissions and removed boundaries without pinning cache-only packages.
  const releaseCpu = scene[LIVE_PACKAGE_CPU_PAYLOAD]?.(boundary, root, contextRoots);
  if (typeof releaseCpu === 'function') {
    releaseCpu.unregisterOwner = registerOwnerRelease(boundary, releaseCpu);
    // A superseded prepared disposer deliberately cannot act on the newer boundary epoch.
    // Its own admission settlement can still retire this uncommitted CPU lease exactly.
    const completion = boundary.userData?.authoredUpgradePromise;
    const retireUnpublished = () => {
      if (root[LIVE_PACKAGE_CPU_PAYLOAD] === releaseCpu && root.parent !== boundary) releaseCpu();
    };
    if (completion?.then) completion.then(retireUnpublished, retireUnpublished);
  }
  authored.preparedContextRoots = [...contextRoots];
  authored.preparedScene = scene;
  authored.preparedBoundary = boundary;
  return true;
}

function unregisterPreparedAuthoredAdmission(authored) {
  if (!authored) return false;
  let removed = false;
  for (const contextRoot of authored.preparedContextRoots || [authored.root]) {
    removed = unregisterPreparedAuthoredRoot(
      authored.preparedScene,
      authored.preparedBoundary,
      contextRoot,
    ) || removed;
  }
  authored.preparedContextRoots = null;
  authored.preparedScene = null;
  authored.preparedBoundary = null;
  return removed;
}

export function getAuthoredInstancePoolDiagnostics(scene) {
  const state = scene && sceneStates.get(scene);
  if (!state) return {
    pools: 0,
    chunks: 0,
    pooledInstanceSlots: 0,
    submittedInstanceSlots: 0,
    visibleInstancePools: 0,
    offscreenInstancePools: 0,
    culledInstanceSlots: 0,
    hiddenInstanceSlots: 0,
    avgPoolOccupancy: 0,
    tinyPools: 0,
    shadowCastingInstanceChunks: 0,
    opaqueBatches: 0,
    opaqueBatchInstances: 0,
    opaqueBatchHiddenChunks: 0,
    matrixUploads: 0,
    matrixReuses: 0,
    frameBounded: false,
    ownersVisited: 0,
    slotsVisited: 0,
  };
  return { ...state.stats };
}

/** Forensic dump: per-pool chunk/slot state and which owners still hold slots. */
export function dumpAuthoredInstancePoolState(scene) {
  const state = scene && sceneStates.get(scene);
  if (!state) return null;
  const ownerLabel = (owner) => {
    const ud = owner && owner.userData || {};
    return owner && (ud.sfStableEntityKey || ud.entityId || owner.name || owner.type) || 'null';
  };
  const pools = [];
  for (const [key, pool] of state.pools) {
    pools.push({
      key,
      retirementPending: !!pool.retirementPending,
      chunks: [...pool.chunks].map((chunk) => ({
        name: chunk.mesh && chunk.mesh.name,
        ordinal: chunk.ordinal,
        retired: !!chunk.retired,
        settling: !!chunk.retirementSettling,
        inScene: !!(chunk.mesh && chunk.mesh.parent),
        count: chunk.mesh ? chunk.mesh.count : -1,
        slots: chunk.slots.size,
        slotOwners: [...chunk.slots.values()].map((slot) => ownerLabel(slot.owner)),
      })),
    });
  }
  const retiring = [...state.retiringChunks].map((chunk) => ({
    name: chunk.mesh && chunk.mesh.name,
    retired: !!chunk.retired,
    settling: !!chunk.retirementSettling,
    slots: chunk.slots.size,
    inScene: !!(chunk.mesh && chunk.mesh.parent),
  }));
  const owners = [...state.ownerSlots.keys()].map(ownerLabel);
  return { pools, retiring, owners };
}

export const PART_LIBRARY_CONTRACT = Object.freeze({
  version: 1,
  root: PART_ROOT,
  releaseRoot: PART_RELEASE_ROOT,
  slots: Object.freeze({
    // Seven class-authored hull GLBs (GR-9). Each carries LOD0/LOD1/LOD2 meshes, nine assembly
    // mounts (MOUNT_COCKPIT / ENGINE_{FL,FR,BL,BR} / FIN_{L,R}) and SOCKET_{Trail_Main,Weapon_Front},
    // with 1024Â² embedded KTX2 baseColor + OpenGL normal + packed ORM. See assetLoader.js for the
    // full spacefaceAsset contract they were authored against.
    hull: Object.freeze([
      'hulls/hull_starter.glb',
      'hulls/hull_fighter.glb',
      'hulls/hull_miner.glb',
      'hulls/hull_freighter.glb',
      'hulls/hull_interceptor.glb',
      'hulls/hull_corvette.glb',
      'hulls/hull_frigate.glb',
      'hulls/hull_capital.glb',
      'hulls/hull_multirole.glb',
      'hulls/hull_gunship.glb',
      // K0 promotes the production Borrowed Time Kestrel: a complete body with structural LODs,
      // semantic materials, stable sockets, and no baked plume. Ashline adds three production Reach
      // hostile bodies selected by combat archetype below. Helios civilian bodies are selected by
      // trafficRole so the courier can share ship_kestrel gameplay stats without replacing the
      // player's Borrowed Time body; blocked accessory exports remain omitted.
      'wholeships/kestrel.glb',
      'wholeships/ashline_dart.glb',
      'wholeships/ashline_lode.glb',
      'wholeships/ashline_rig.glb',
      'wholeships/helios_lark.glb',
      'wholeships/helios_cradle.glb',
      'wholeships/helios_span.glb',
    ]),
    cockpit: Object.freeze([
      'cockpits/cockpit_dome.glb',
      'cockpits/cockpit_slab.glb',
      'cockpits/cockpit_recessed.glb',
    ]),
    engine: Object.freeze([
      'engines/engine_ion_small.glb',
      'engines/engine_ion_twin.glb',
      'engines/engine_industrial.glb',
      'engines/engine_resonator.glb',
      'engines/engine_vector.glb',
      'engines/engine_plasma_ring.glb',
    ]),
    fin: Object.freeze([
      'fins/fin_wedge.glb',
      'fins/fin_radiator_grid.glb',
      'fins/fin_swept_smuggler.glb',
      'fins/fin_crystalline.glb',
      'fins/fin_delta.glb',
      'fins/fin_stabilator.glb',
    ]),
    weapon: Object.freeze([
      'weapons/weapon_pulse_cannon.glb',
      'weapons/weapon_heavy_cannon.glb',
      'weapons/weapon_turret_dual.glb',
      'weapons/weapon_lance.glb',
      'weapons/weapon_gatling.glb',
      'weapons/weapon_railgun.glb',
    ]),
    greeble: Object.freeze([
      'greebles/greeble_vents.glb',
      'greebles/greeble_hatches.glb',
      'greebles/greeble_pipes.glb',
      'greebles/greeble_rcs.glb',
      'greebles/greeble_antennas.glb',
      'greebles/greeble_nav_lights.glb',
      'greebles/greeble_armor_plates.glb',
    ]),
    gear: Object.freeze([
      'gear/skid_trio.glb',
      'gear/skid_quad.glb',
    ]),
    pod: Object.freeze([
      'pods/pod_utility.glb',
      'pods/pod_cargo_container.glb',
      'pods/pod_repair_patch.glb',
    ]),
    place: PLACE_FILES,
  }),
  assembly: Object.freeze({
    coordinateSystem: '+X forward, +Y up, +Z starboard; metres',
    sharedOpaquePrimitives: 'ship-local merged static batches',
    mutableHooks: 'per-ship meshes sharing immutable geometry/textures',
    authoredMounts: 'MOUNT_COCKPIT / MOUNT_ENGINE_* / MOUNT_FIN_* on hull parts',
    authoredSlots: 'hull / cockpit / engine / fin / weapon / greeble / gear / pod / place',
    missingPart: 'procedural slot fallback; never blank an entity',
  }),
});

// The player-facing boot gate used to decode every authored file in the catalog at once. Keep the
// canonical cache bootstrap scoped to the player's production Kestrel. Other opening-runway ships
// are admitted through their live entity boundaries while loading, so their residency can hand off
// and release normally instead of being pinned by a global bootstrap owner.
const AUTHORED_BOOTSTRAP_PLAN = Object.freeze({
  hull: Object.freeze(['wholeships/kestrel.glb']),
});
// Gate the same spatial runway used by live authored prefetch so its initial decode/composition and
// associated garbage collection finish behind loading. Distant authored-only boundaries remain
// hidden and continue to stream on demand.
export const REGULAR_HULL_FILES = Object.freeze(
  PART_LIBRARY_CONTRACT.slots.hull.filter((file) => !String(file).startsWith('wholeships/')),
);

export function authoredBootstrapPreloadPlan() {
  return clonePreloadPlan(AUTHORED_BOOTSTRAP_PLAN);
}

function entityOnOpeningTable(entity, state) {
  const player = resolvePlanarPlayer(state);
  if (!player || !player.pos || !entity || !entity.pos) return false;
  const dx = Number(entity.pos.x) - Number(player.pos.x);
  const dz = Number(entity.pos.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return false;
  const radius = tableOpeningCompositionWu(state);
  return radius > 0 && dx * dx + dz * dz <= radius * radius;
}

function openingReadinessRoot(entity, state) {
  const resolve = state?.render?.resolveAuthoredReadinessRoot;
  return resolve ? resolve(entity) : entity?.mesh;
}

// The loading runway pin waits on a contact's packaged body committing on its mesh. A contact
// with no mesh at all has nothing to commit: the opening composition never scheduled it (it
// entered the runway envelope after the one-shot census, or a producer/renderer stamped it
// _noMesh), and nothing builds meshes for it while the loading shell is up. Pinning it held the
// gate until the 180 s initial-visuals timeout -> AUTHORED_VISUALS_UNAVAILABLE ("The starter
// ship did not finish preparing"). Such a contact streams in on demand after the reveal like any
// other late arrival.
function startupAuthoredContactOnRunway(entity, state) {
  const distanceSq = playerPlanarDistanceSq(entity, state);
  if (!Number.isFinite(distanceSq)) return false;
  const radius = tableOpeningCompositionWu(state)
    + authoredPrefetchRadius(tableTravelSpeed(state));
  return Math.sqrt(distanceSq) - entityPresenceRadius(entity) <= radius;
}

// The loading veil and its restricted queue must agree on the same live contact.
function loadingContactOwnsFlightGate(entity, state, rootForEntity = row => openingReadinessRoot(row, state)) {
  if (!entity || !state || state.mode !== 'loading' || entity.alive === false || entity._noMesh === true) return false;
  if (typeof state.entities?.get === 'function' && state.entities.get(entity.id) !== entity) return false;
  if (entity.type !== 'wreck' && entity.type !== 'drone' && !startupPayloadOwnsVeilPin(entity, state)) return false;
  const root = rootForEntity(entity);
  return !!root && !authoredOpeningFailedClosed(authoredAssetState(entity, root))
    && startupAuthoredContactOnRunway(entity, state);
}

function criticalHubWithinStartupRunway(entity, state) {
  const currentSectorId = state && state.world && state.world.currentSectorId;
  if (!isCriticalHubInCurrentSector(entity, currentSectorId)) return false;
  if (!entity.pos) return true;
  const distanceSq = playerPlanarDistanceSq(entity, state);
  if (!Number.isFinite(distanceSq)) return false;
  return Math.sqrt(distanceSq) - entityPresenceRadius(entity)
    <= TABLE_DECODE_RUNWAY_SECONDS * tableTravelSpeed(state);
}

/**
 * Flight-gate membership. A Helios hub sitting a kilometer off the opening table is a streamable
 * place record and cannot hold the player in the loading shell; only its gameplay shell enters the
 * startup set once it is actually on the opening table.
 * Story cold-start ships and the player remain gated.
 */
export function isOpeningFlightGateEntity(entity, state) {
  if (!entity || entity.alive === false || !state) return false;
  if (entity.id === state.playerId || entity.isPlayer === true) return true;
  if (isOpeningStoryActor(entity, state)) return true;
  if (isTableCriticalStartingHub(entity) || isCriticalStartingHub(entity)) {
    return criticalHubWithinStartupRunway(entity, state);
  }
  return isInitialAuthoredCompositionEntity(entity, state);
}

/**
 * Packaged-contact slice of the opening composition: the wreck/drone/veil-pinned
 * payload rows whose authored upgrade can only begin once a mesh exists. The
 * flight relevance gates are narrower than the startup runway these contacts
 * pin, so without this check they stay meshless (and pending) forever.
 * Ships, places, and story actors keep their own streaming lanes.
 */
export function isStartupPackagedContactEntity(entity, state) {
  if (!entity || entity.alive === false || !state) return false;
  if (entity.type !== 'wreck' && entity.type !== 'drone'
      && !startupPayloadOwnsVeilPin(entity, state)) return false;
  // Composition radius, not the longer authored-decode prefetch radius: a contact that is only
  // inside the prefetch window is still an ordinary inbound decode, and keeping every R3_UNLOADED
  // wreck at 1 km alive defeated the residency poll (presentation-residency regression).
  const distanceSq = playerPlanarDistanceSq(entity, state);
  if (!Number.isFinite(distanceSq)) return false;
  return Math.sqrt(distanceSq) - entityPresenceRadius(entity) <= tableOpeningCompositionWu(state);
}

/** Opening-shot quality gate: nearby actors settle behind loading, distant world stays on-demand. */
export function isInitialAuthoredCompositionEntity(entity, state) {
  if (!entity || entity.alive === false || !state) return false;
  if (entity.id === state.playerId || entity.isPlayer === true) return true;
  // A critical place without a pose is the loading-shell record and must be admitted. Once the
  // world has positioned that place, only the opening-table envelope belongs to the authored
  // startup composition; far hub detail is a streamable package and must not trigger a full GLB
  // decode merely because its identity is `station_helios`.
  if (isTableCriticalStartingHub(entity) || isCriticalStartingHub(entity)) {
    return criticalHubWithinStartupRunway(entity, state);
  }
  if (isOpeningStoryActor(entity, state)) return true;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : (state.entityList || []).find((candidate) => candidate && candidate.id === state.playerId);
  if (!player || !player.pos || !entity.pos) return false;
  const dx = Number(entity.pos.x) - Number(player.pos.x);
  const dz = Number(entity.pos.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return false;
  const isPlace = (entity.type === 'station' || entity.type === 'fx') && placeFileForEntity(entity);
  // The readiness gate pins any on-runway payload that packagedPropSpec can mount
  // (GLASS_ACTORS, below) â€” the composition must schedule the same set or the pin waits on an
  // admission that never starts. The on-table 47-A spindle keeps its dedicated first-flight
  // cook lane instead; a spindle-class payload parked in the runway margin still joins the
  // composition so its pin cannot deadlock.
  const isPackagedContact = entity.type === 'wreck' || entity.type === 'drone'
    || startupPayloadOwnsVeilPin(entity, state);
  if (entity.type !== 'ship' && !isPlace && !isPackagedContact) return false;
  if (isPackagedContact) return startupAuthoredContactOnRunway(entity, state);
  const radius = tableOpeningCompositionWu(state);
  return radius > 0 && dx * dx + dz * dz <= radius * radius;
}

// A payload the packaged-prop lane can mount pins the loading veil only when its admission is
// schedulable during loading. The on-table 47-A spindle is the exception: it owns the dedicated
// first-flight cook lane below (it must not compose early), so pinning it here would wait on an
// admission the gate itself cannot start. A spindle-class body parked off-table is NOT covered by
// the cook lane (isFirstFlightCookEntity requires the table) and stays pinned + composed.
function startupPayloadOwnsVeilPin(entity, state) {
  if ((entity.type !== 'payload' && entity.type !== 'beacon') || !packagedPropSpec(entity)) return false;
  return !(entityOnOpeningTable(entity, state) && isExplicitFirstFlightCookEntity(entity));
}

/**
 * First-flight cook set. The on-table 47-A payload (the evidence spindle) is deliberately kept
 * out of the opening composition, so it has no mesh until this lane runs â€” without it the first
 * presented frame links its untextured env-mapped standard program as a 100 ms+ bloom brick.
 */
export function isFirstFlightCookEntity(entity, state) {
  if (isInitialAuthoredCompositionEntity(entity, state)) return true;
  if (!entity || entity.alive === false || !state) return false;
  if (!entityOnOpeningTable(entity, state)) return false;
  return isExplicitFirstFlightCookEntity(entity);
}

function isExplicitFirstFlightCookEntity(entity) {
  const data = entity && entity.data || {};
  const ref = typeof data.assetRef === 'string' ? data.assetRef : '';
  return ref === 'asset.slice.47a_spindle'
    || data.scenarioActorId === 'evidence_spindle_47a';
}

const FIRST_FLIGHT_ROCK_TRAVEL_SECONDS = 3;
// Bounds distinct cook keys (typeId|tint|variant), not raw promotes: the shipped field
// key space tops out at 5 typeIds Ã— 5 hash variants = 25, so a cap of 25 is
// coverage-until-exhausted for every field while still bounding total promotes. The
// previous 8 covered only the nearest third of a tier-1 field â€” the other ~17 variant
// keys mounted cold on the live frame (pop + first-variant upload hitch).
export const FIRST_FLIGHT_ROCK_COOK_CAP = 25;
// Must match visualFactory.hashId(id) % ASTEROID_INSTANCE_VARIANT_COUNT.
const FIRST_FLIGHT_ASTEROID_VARIANT_COUNT = 5;

function asteroidVariantHash(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

export function asteroidFirstFlightTypeKey(entity) {
  const data = entity && entity.data || {};
  return `${data.typeId || 'ast_common_rock'}|${data.tint || ''}`;
}

export function asteroidFirstFlightCookKey(entity) {
  const variant = asteroidVariantHash(entity && entity.id) % FIRST_FLIGHT_ASTEROID_VARIANT_COUNT;
  return `${asteroidFirstFlightTypeKey(entity)}|${variant}`;
}

function resolvePlanarPlayer(state) {
  return state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : (state && state.entityList || []).find((candidate) => candidate && candidate.id === state.playerId);
}

function planarDistanceSqToPlayer(entity, player) {
  if (!player || !player.pos || !entity || !entity.pos) return Infinity;
  const dx = Number(entity.pos.x) - Number(player.pos.x);
  const dz = Number(entity.pos.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return Infinity;
  return dx * dx + dz * dz;
}

function playerPlanarDistanceSq(entity, state) {
  return planarDistanceSqToPlayer(entity, resolvePlanarPlayer(state));
}

export function firstFlightRockCookRadiusWu(state) {
  return tableOpeningCompositionWu(state) + Math.max(0, tableTravelSpeed(state)) * FIRST_FLIGHT_ROCK_TRAVEL_SECONDS;
}

/** Opening ships/places, the 47-A spindle, and the nearest inbound rock variants. */
export function collectFirstFlightCookEntities(state) {
  const steps = collectFirstFlightCookEntitiesIterator(state, Infinity, false);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Canonical first-flight cook walk. The synchronous API above drains this
 * generator with an infinite slice; the opening cook yields every
 * `rowsPerSlice` scanned entities under its own slice clock. The distance sort
 * and capped variant admit stay whole over the radius-filtered asteroid subset. */
export function* collectFirstFlightCookEntitiesSteps(state, rowsPerSlice = 256) {
  return yield* collectFirstFlightCookEntitiesIterator(state, rowsPerSlice, true);
}

function* collectFirstFlightCookEntitiesIterator(state, rowsPerSlice, snapshotList) {
  const list = Array.isArray(state && state.entityList) ? state.entityList : [];
  const selected = [];
  const asteroids = [];
  const rockRadius = firstFlightRockCookRadiusWu(state);
  const rockRadiusSq = rockRadius * rockRadius;
  const cookPlayer = resolvePlanarPlayer(state);
  const every = Math.max(1, Math.floor(Number(rowsPerSlice) || 1));
  let sinceYield = 0;
  // Walk a snapshot: a despawn splice across a suspension shifts unvisited rows
  // under a live for..of cursor (swap-pop lands a never-visited tail member at an
  // already-scanned index), while the snapshot still visits every member once.
  const snapshot = snapshotList ? list.slice() : null;
  const visit = (entity) => {
    if (!entity || entity.alive === false) return;
    if (isFirstFlightCookEntity(entity, state)) {
      selected.push(entity);
      return;
    }
    if (entity.type !== 'asteroid') return;
    const distanceSq = planarDistanceSqToPlayer(entity, cookPlayer);
    if (distanceSq <= rockRadiusSq) asteroids.push({ entity, distanceSq });
  };
  for (const entity of snapshot || list) {
    visit(entity);
    sinceYield += 1;
    if (sinceYield >= every) {
      sinceYield = 0;
      yield;
    }
  }
  // Rows appended past the snapshot's span mid-walk are the remaining miss â€”
  // rescan the live tail; a member re-pushed after removal double-admits once,
  // which the cook's own enqueue dedupe absorbs.
  if (snapshot) {
    for (let index = snapshot.length; index < list.length; index++) {
      visit(list[index]);
      sinceYield += 1;
      if (sinceYield >= every) {
        sinceYield = 0;
        yield;
      }
    }
  }
  asteroids.sort((left, right) => left.distanceSq - right.distanceSq);
  const seenKeys = new Set();
  for (const { entity } of asteroids) {
    if (seenKeys.size >= FIRST_FLIGHT_ROCK_COOK_CAP) break;
    const key = asteroidFirstFlightCookKey(entity);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    selected.push(entity);
  }
  return selected;
}

/** Pure per-entity residency plan. Complete authored bodies need one GLB. Modular ships predict the
 * exact deterministic records consumed by live assembly before any decode/upload begins. */
// The fit plan re-runs whole-ship predicates, contract record walks and seeded mount
// picks every call â€” several Âµs per warm poll per entity â€” yet its inputs barely move:
// every entity/data field the plan or the whole-ship predicate chain reads, plus a
// content fingerprint of the mutable fittings/weapons arrays and the plan-shaping
// options. Memo on that full tuple: a mount or identity change mints a different key
// and re-plans (the ensureEntityLibrary retry loop depends on that), while unchanged
// polls serve the same plan object (callers only read plans, never mutate).
const authoredPreloadPlanMemo = new WeakMap();

function authoredPreloadPlanKey(entity, options) {
  const data = entity.data || {};
  const fittings = Array.isArray(data.fittings) ? data.fittings : null;
  const weapons = Array.isArray(data.weapons) ? data.weapons : null;
  let key = [
    entity.id, entity.factionId, entity.team, entity.radius,
    data.defId, data.hullDefId, data.factionId,
    data.lootTableId, data.silhouette, data.assetRef, data.trafficRole,
    data.towlineMemberId, data.towlineBody, data.authoredAssetId, data.persistenceOwner,
    data.mothlightKey, data.mothlightLampId, data.kilnbackKey, data.kilnbackCaskId,
    data.authoredCharacter, data.redKiteActorId, data.worldRecordId,
    data.itinerary?.kind, data.itinerary?.role,
    data.ceresWorkfleetRole, data.placeId,
    fittings ? fittings.join(',') : '',
    options.forceWholeShipFile || '', options.lodLevel || '',
    options.requiredWholeShip === true ? '1' : '',
  ].join('|');
  if (weapons) {
    for (const weapon of weapons) {
      key += `|${weapon ? `${weapon.defId || ''}:${weapon.facing || ''}:${weapon.size || ''}` : ''}`;
    }
  }
  return key;
}

export function authoredPreloadPlanForEntity(entity, options = {}) {
  if (!entity || entity.type !== 'ship') return {};
  const key = authoredPreloadPlanKey(entity, options);
  const memoized = authoredPreloadPlanMemo.get(entity);
  if (memoized && memoized.key === key) return memoized.plan;
  const plan = authoredPreloadPlanForEntityUncached(entity, options);
  authoredPreloadPlanMemo.set(entity, { key, plan });
  return plan;
}

function authoredPreloadPlanForEntityUncached(entity, options = {}) {
  const whole = wholeShipVisualForEntity(entity, options);
  if (whole && whole.file) {
    const file = options.forceWholeShipFile
      || (options.lodLevel
        ? wholeShipLodFileForEntity(entity, options.lodLevel, options)
        : whole.file);
    // The body bakes the silhouette, not the fit: fitted guns and budget-heavy modules still
    // mount on its authored SOCKET_* contract, so cook exactly the parts the live build reads.
    const plan = { hull: [file] };
    // Every whole-ship selection resolves to a Forge body under wholeships/ whose metadata
    // integrates hardpoints, so compose never mounts kit records for them (the
    // hullIntegratesHardpoints gates below). Do not decode bolt-on records they cannot draw;
    // a non-integrated whole ship (none are live-selectable today) would keep this path.
    const fitSeed = hashString(`${entity.id}|${entity.data && entity.data.defId}|${entity.factionId || ''}`);
    if (!String(file).startsWith('wholeships/')) {
      const fitDef = SHIP_BY_ID.get(entity.data && entity.data.defId);
      addPlanFiles(plan, 'weapon', authoredWeaponMounts(entity, fitDef, contractRecords('weapon'), fitSeed, { fittedOnly: true })
        .map((mount) => mount.record && mount.record.url));
      const moduleMounts = fittedModuleMounts(entity, contractRecords('pod'), contractRecords('greeble'), fitSeed);
      addPlanFiles(plan, 'pod', moduleMounts
        .filter((mount) => String(mount.file).startsWith('pods/'))
        .map((mount) => mount.record && mount.record.url));
      addPlanFiles(plan, 'greeble', moduleMounts
        .filter((mount) => !String(mount.file).startsWith('pods/'))
        .map((mount) => mount.record && mount.record.url));
    } else {
      // RC-37 â€” Forge bodies still bolt verb modules on, so their part files must cook
      // alongside the hull (passive kit records stay undecoded for these bodies).
      const verbMounts = fittedModuleMounts(entity, contractRecords('pod'), contractRecords('greeble'), fitSeed)
        .filter((mount) => mount.verb);
      addPlanFiles(plan, 'pod', verbMounts
        .filter((mount) => String(mount.file).startsWith('pods/'))
        .map((mount) => mount.record && mount.record.url));
      addPlanFiles(plan, 'greeble', verbMounts
        .filter((mount) => !String(mount.file).startsWith('pods/'))
        .map((mount) => mount.record && mount.record.url));
    }
    return plan;
  }

  // A required body without a packaged-live selection stays empty. Never request a modular kit
  // that could later be mistaken for the missing whole ship.
  if (options.requiredWholeShip === true || requiresProductionWholeShipForEntity(entity)) return {};

  const defId = entity.data && entity.data.defId;
  const seed = hashString(`${entity.id}|${defId}|${entity.factionId || ''}`);
  const shipDef = SHIP_BY_ID.get(defId);
  const mappedHull = HULL_FILE_BY_DEF_ID[defId];
  const hullFile = mappedHull || (REGULAR_HULL_FILES.length
    ? REGULAR_HULL_FILES[((seed ^ hashString('hull')) >>> 0) % REGULAR_HULL_FILES.length]
    : null);
  const plan = {};
  addPlanFiles(plan, 'hull', [hullFile]);
  addPlanFiles(plan, 'cockpit', [seededContractFile('cockpit', seed)]);
  addPlanFiles(plan, 'engine', [engineRecordFor(contractRecords('engine'), entity, seed)?.url]);
  addPlanFiles(plan, 'fin', [seededContractFile('fin', seed)]);
  addPlanFiles(plan, 'weapon', authoredWeaponMounts(entity, shipDef, contractRecords('weapon'), seed)
    .map((mount) => mount.record && mount.record.url));
  const moduleMounts = fittedModuleMounts(entity, contractRecords('pod'), contractRecords('greeble'), seed);
  addPlanFiles(plan, 'pod', [
    ...authoredPodMounts(entity, shipDef, contractRecords('pod'), seed)
      .map((mount) => mount.record && mount.record.url),
    ...moduleMounts.filter((mount) => String(mount.file).startsWith('pods/'))
      .map((mount) => mount.record && mount.record.url),
  ]);
  addPlanFiles(plan, 'gear', [authoredGearMount(entity, shipDef, contractRecords('gear'), seed)?.record?.url]);
  addPlanFiles(plan, 'greeble', [
    ...authoredGreebleMounts(entity, shipDef, contractRecords('greeble'), seed)
      .map((mount) => mount.record && mount.record.url),
    ...moduleMounts.filter((mount) => !String(mount.file).startsWith('pods/'))
      .map((mount) => mount.record && mount.record.url),
  ]);
  return plan;
}

/** Roster hulls the empty-admission path must publish as complete packaged bodies. */
export const REQUIRED_WHOLE_SHIP_DEF_IDS = Object.freeze([
  'ship_kestrel',
  'ship_wasp',
  'ship_pelican',
  'ship_mule',
  'ship_drifter',
  'ship_hornet',
  'ship_ironback',
  'ship_bastion',
  'ship_atlas',
  'ship_ranger',
  'ship_warden',
  'ship_colossus',
  'ship_leviathan',
  'ship_hawser',
  'ship_saucer',
]);
const REQUIRED_WHOLE_SHIP_DEF_ID_SET = Object.freeze(new Set(REQUIRED_WHOLE_SHIP_DEF_IDS));
const REQUIRED_WHOLE_SHIP_TRAFFIC_ROLES = Object.freeze(new Set([
  'express',
  'smuggler',
  'pirate',
]));
const REQUIRED_WHOLE_SHIP_ASSET_REFS = Object.freeze(new Set([
  'asset.slice.meridian_recovery_tug',
]));

/** Keep sector preparation on the same complete-body selector as the installed visual factory.
 * Hostile and traffic roles already select complete bodies inside wholeShipVisualForEntity; roster
 * defs, the liner, opening smuggler/pirate traffic, and the recovery tug are required so modular
 * kit cannot substitute while those bodies decode. Traffic-role maps still win over defId, so
 * Helios Lark/Span/Cradle stay on courier/hauler/miner. */
export function requiresProductionWholeShipForEntity(entity) {
  if (salvageTenderRequiresAuthoredHull(entity)) return true;
  if (isKilnbackEntity(entity) || isScissorwakeEntity(entity) || isTowlineCrewEntity(entity)) return true;
  if (isIlexArkEntity(entity)) return true;
  if (isRedKiteEntity(entity)) return true;
  if (isSableVennEntity(entity)) return true;
  if (ceresWorkfleetRole(entity) === 'breaker') return true;
  if (!entity || entity.type !== 'ship' || !entity.data) return false;
  const data = entity.data;
  // hullDefId is the far-actor table's canonical ship-def alias (leanIdentityData): a hull
  // promoted before defId is re-stamped must still resolve its required body.
  if (REQUIRED_WHOLE_SHIP_DEF_ID_SET.has(data.defId || data.hullDefId)) {
    return true;
  }
  if (REQUIRED_WHOLE_SHIP_TRAFFIC_ROLES.has(String(data.trafficRole || ''))) return true;
  if (REQUIRED_WHOLE_SHIP_ASSET_REFS.has(String(data.assetRef || ''))) return true;
  return false;
}

function weaponMountIdentity(weapons) {
  return Array.isArray(weapons)
    ? weapons.map((weapon) => ({
        defId: weapon?.defId || null,
        facing: weapon?.facing || null,
        size: weapon?.size || null,
      }))
    : [];
}

/**
 * Stable identity for the exact authored composition selected for one entity. Sector-entry staging
 * captures this before any decode/composition work and refuses to publish if gameplay changes the
 * hull, fitted hardware, traffic/hostile role, or authored place envelope while that work is in
 * flight. Dynamic pose, damage, and job state are deliberately excluded: they are applied by the
 * live presentation boundary after publication and must not invalidate an otherwise reusable root.
 */
export function authoredCompositionFingerprintForEntity(entity, options = {}) {
  if (!entity) return 'missing';
  const data = entity.data || {};
  const requiredWholeShip = options.requiredWholeShip === true
    || requiresProductionWholeShipForEntity(entity);
  const weapons = weaponMountIdentity(data.weapons);
  const fittings = Array.isArray(data.fittings) ? data.fittings.map(String) : [];
  const declaredTargetRadius = declaredPlaceTargetRadius(entity);
  return JSON.stringify({
    id: entity.id == null ? null : String(entity.id),
    type: entity.type || null,
    team: entity.team == null ? null : entity.team,
    isPlayer: entity.isPlayer === true,
    factionId: entity.factionId || null,
    radius: Number.isFinite(Number(entity.radius)) ? Number(entity.radius) : null,
    requiredWholeShip,
    selector: {
      defId: data.defId || null,
      lootTableId: data.lootTableId || null,
      assetRef: data.assetRef || null,
      silhouette: data.silhouette || null,
      trafficRole: data.trafficRole || null,
      placeId: data.placeId || null,
      assetId: data.assetId || null,
      landmarkGlb: data.landmarkGlb || null,
      archetypeGlb: data.archetypeGlb || null,
      claimSpecId: data.claimSpecId || null,
      claimOwned: data.claimOwned === true,
      placeScale: Number.isFinite(Number(data.placeScale)) ? Number(data.placeScale) : null,
      placeTargetRadius: Number.isFinite(declaredTargetRadius) ? declaredTargetRadius : null,
      visualRadius: Number.isFinite(Number(data.visualRadius)) ? Number(data.visualRadius) : null,
      dockRadius: Number.isFinite(Number(data.dockRadius)) ? Number(data.dockRadius) : null,
      stationRadius: Number.isFinite(Number(data.stationRadius)) ? Number(data.stationRadius) : null,
      authoredGeologySkin: data.authoredGeologySkin === true,
      typeId: data.typeId || null,
      tint: data.tint == null ? null : data.tint,
      paletteClass: data.paletteClass || null,
      authoredPayloadAssetId: data.authoredPayloadAssetId || null,
      payloadStableId: data.payloadStableId || null,
      appearancePresent: !!data.appearance && typeof data.appearance === 'object',
      appearance: shipAppearanceSignature(data.appearance, data.defId || null),
      fittings,
      weapons,
    },
    plan: authoredPreloadPlanForEntity(entity, { ...options, requiredWholeShip }),
  });
}

/**
 * Exact authored records needed by the entities materialized for one sector.
 *
 * This is deliberately derived from live entity identities rather than a curated asset list. Whole
 * ships, modular selections, explicit places/geology, and physical cargo capsules therefore use the
 * same selectors as their eventual presentation boundaries. Supplying the slot is important: the
 * loader cache key is URL + slot, so a slotless prewarm would decode a second generation when the
 * boundary later requested the same file with its real slot.
 */
export function authoredPrewarmRequestsForEntities(entities, options = {}) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const exactSectorId = options.sectorId == null ? null : String(options.sectorId);
  const playerId = options.playerId == null ? null : String(options.playerId);
  const includePlayer = options.includePlayer === true;
  const requests = [];
  const seen = new Set();
  // Shared files take the NEAREST requesting entity's rank â€” a file shared by a near and a far
  // body must not rank by whichever entity happened to be iterated first.
  const rankByKey = new Map();

  const pushPlan = (plan, deadlineRank = Infinity) => {
    for (const [slot, files] of Object.entries(plan || {})) {
      for (const file of files || []) {
        if (!file) continue;
        const url = `${partRoot}${file}`;
        const key = `${url}::${slot}`;
        const prior = rankByKey.get(key);
        if (prior !== undefined && deadlineRank < prior) {
          rankByKey.set(key, deadlineRank);
        }
        if (seen.has(key)) continue;
        seen.add(key);
        if (prior === undefined) rankByKey.set(key, deadlineRank);
        requests.push(Object.freeze({ url, slot, deadlineRank }));
      }
    }
  };

  for (const entity of entities || []) {
    if (!entity || entity.alive === false) continue;
    if (!includePlayer && (entity.isPlayer === true || (playerId && String(entity.id) === playerId))) continue;
    if (exactSectorId) {
      const data = entity.data || {};
      const entitySectorId = entity.homeSectorId || data.homeSectorId || data.sectorId || null;
      if (String(entitySectorId || '') !== exactSectorId) continue;
    }

    const entityDeadlineRank = (options.playerPos && entity.pos)
      ? Math.hypot(
        (Number(entity.pos.x) || 0) - (Number(options.playerPos.x) || 0),
        (Number(entity.pos.z) || 0) - (Number(options.playerPos.z) || 0),
      )
      : Infinity;

    // An explicit packagedPropFile is the entity's authored body (packagedPartUrl scope â€”
    // always the release parts root regardless of asset mode) but placeFileForEntity never
    // consults it, so a prop whose only authored file is its packagedPropFile minted an
    // empty plan and decoded at reveal.
    const packagedFile = entity.data && entity.data.packagedPropFile;
    if (typeof packagedFile === 'string' && packagedFile) {
      const slot = entity.data.packagedPropSlot
        || (String(packagedFile).replace(/\\/g, '/').startsWith('pods/') ? 'pod' : 'place');
      const url = `${PART_RELEASE_ROOT}${packagedFile}`;
      const key = `${url}::${slot}`;
      const prior = rankByKey.get(key);
      if (prior !== undefined && entityDeadlineRank < prior) {
        rankByKey.set(key, entityDeadlineRank);
      }
      if (!seen.has(key)) {
        seen.add(key);
        if (prior === undefined) rankByKey.set(key, entityDeadlineRank);
        requests.push(Object.freeze({ url, slot, deadlineRank: entityDeadlineRank }));
      }
    } else {
      // packagedPropSpec's own resolutions (SCENARIO_47A map, generic tow, rescue beacons) â€”
      // entities whose prop file is map-derived, not data-packaged, decode at reveal without it.
      const spec = entity.data ? packagedPropSpec(entity) : null;
      if (spec && spec.file) {
        const slot = spec.slot
          || (String(spec.file).replace(/\\/g, '/').startsWith('pods/') ? 'pod' : 'place');
        const url = `${PART_RELEASE_ROOT}${spec.file}`;
        const key = `${url}::${slot}`;
        const prior = rankByKey.get(key);
        if (prior !== undefined && entityDeadlineRank < prior) {
          rankByKey.set(key, entityDeadlineRank);
        }
        if (!seen.has(key)) {
          seen.add(key);
          if (prior === undefined) rankByKey.set(key, entityDeadlineRank);
          requests.push(Object.freeze({ url, slot, deadlineRank: entityDeadlineRank }));
        }
      }
    }

    let plan = {};
    if (entity.type === 'ship') {
      const lodLevel = options.lodLevel || (typeof options.initialLodForEntity === 'function'
        ? options.initialLodForEntity(entity) : 'lod0');
      plan = authoredPreloadPlanForEntity(entity, {
        ...options,
        lodLevel,
        requiredWholeShip: options.requiredWholeShip === true
          || requiresProductionWholeShipForEntity(entity),
      });
    } else if (hasExplicitAuthoredPayloadPresentation(entity)) {
      // PQ-195.00: the prewarm slot must match the boundary's real slot or the loader decodes a
      // second generation â€” `place` for the spindle, `pod` for the capsule.
      plan = { [authoredPayloadSlotForEntity(entity)]: [authoredPayloadFileForEntity(entity)] };
    } else {
      // Same resolution order as the decode runway: census dressing (drones, gate stations,
      // site props) claims its packaged file before the generic place mapping.
      const censusFile = resolve19305CensusAEntityPackagedFile(entity);
      const placeFile = censusFile || resolvePlaceFileForEntity(entity);
      if (placeFile) {
        const overlay = censusFile ? null : stationOverlayFileForEntity(entity);
        plan = { place: overlay ? [placeFile, overlay] : [placeFile] };
      }
    }
    pushPlan(plan, entityDeadlineRank);
  }

  // Always retain combat/traffic archetype GLBs for the sector so mid-fight spawns can admit
  // without a cold decode hitch (composition still uses the prepared/defer path). Coverage
  // files have no owner bearing down on the glass â€” they rank behind every live deadline.
  if (options.includeSpawnableArchetypes !== false) {
    pushPlan({ hull: [...spawnableShipArchetypePrewarmUrls()] });
    // Mid-flight packaged bodies (kill aftermath, drones, payload drops) spawn with no entity
    // plan â€” same ambient coverage lane, ranking behind every live deadline like the hull set.
    pushPlan(spawnablePackagedBodyPrewarmFiles());
  }

  // Nearest-deadline-first: the alphabetical census order was stable but served the file the
  // player reaches LAST as readily as the one they reach next. deadlineRank keeps ordering
  // deterministic (distance then url) while the serial lane works the next-visible body first.
  // rankByKey holds the min over all requesting entities for shared files.
  requests.sort((a, b) => (rankByKey.get(`${a.url}::${a.slot}`) ?? a.deadlineRank)
    - (rankByKey.get(`${b.url}::${b.slot}`) ?? b.deadlineRank)
    || a.url.localeCompare(b.url)
    || a.slot.localeCompare(b.slot));
  return Object.freeze(requests);
}

function contractRecords(slot) {
  let records = contractRecordsBySlot.get(slot);
  if (!records) {
    records = Object.freeze((PART_LIBRARY_CONTRACT.slots[slot] || [])
      .map((url) => Object.freeze({ url })));
    contractRecordsBySlot.set(slot, records);
  }
  return records;
}

function seededContractFile(slot, seed) {
  const files = PART_LIBRARY_CONTRACT.slots[slot] || [];
  return files.length ? files[((seed ^ hashString(slot)) >>> 0) % files.length] : null;
}

function addPlanFiles(plan, slot, files) {
  const exact = [...new Set((files || []).filter(Boolean))];
  if (exact.length) plan[slot] = exact;
}

export function isAuthoredPartLibraryUsable(library) {
  if (!(library instanceof Map)) return false;
  return libraryHasPreloadPlan(library, AUTHORED_BOOTSTRAP_PLAN);
}

// Deterministic ship-definition â†’ hull-class selection. The hull is the silhouette-defining slot,
// so it must match the ship's authored role rather than being chosen by the generic seed-based hash.
// Each hull file is keyed to the ship defId (src/data/ships.js) whose role it was modelled for; ships
// outside this map fall back to the seed-based pick across all seven hulls. Roles follow the genius's
// authoring pass: starter/multiroleâ†’starter, fighterâ†’fighter, mining/mining_bargeâ†’miner,
// freighter/heavy_haulerâ†’freighter, interceptor/explorerâ†’interceptor, corvetteâ†’corvette,
// gunship/battlecruiser/flagshipâ†’gunship. New ladder hulls override the older broad buckets where
// the authored library now has role-specific silhouettes.
const ENGINE_FILE_BY_DEF_ID = Object.freeze({
  ship_kestrel: 'engines/engine_ion_small.glb',
  ship_drifter: 'engines/engine_ion_small.glb',
  ship_ranger: 'engines/engine_ion_small.glb',
  ship_pelican: 'engines/engine_ion_twin.glb',
  ship_ironback: 'engines/engine_ion_twin.glb',
  ship_wasp: 'engines/engine_vector.glb',
  ship_hornet: 'engines/engine_vector.glb',
  ship_mule: 'engines/engine_industrial.glb',
  ship_atlas: 'engines/engine_industrial.glb',
  ship_hawser: 'engines/engine_industrial.glb',
  ship_bastion: 'engines/engine_plasma_ring.glb',
  ship_warden: 'engines/engine_plasma_ring.glb',
  ship_colossus: 'engines/engine_plasma_ring.glb',
  ship_leviathan: 'engines/engine_plasma_ring.glb',
  // The saucer's drive glow lives in its rim light chain (design/FLYING_SAUCER_DESIGN.md);
  // the resonator pod is the nearest gravimetric visual for the slot.
  ship_saucer: 'engines/engine_resonator.glb',
});

const ENGINE_FILE_BY_DRIVE_ID = Object.freeze({
  drive_reaction_s: 'engines/engine_vector.glb',
  drive_reaction_m: 'engines/engine_ion_small.glb',
  drive_reaction_l: 'engines/engine_ion_twin.glb',
  drive_gravimetric_s: 'engines/engine_resonator.glb',
  drive_inertialess_s: 'engines/engine_resonator.glb',
  drive_pulse_plate_m: 'engines/engine_vector.glb',
  drive_torch_l: 'engines/engine_plasma_ring.glb',
  drive_field_sail_m: 'engines/engine_resonator.glb',
});

const HULL_FILE_BY_DEF_ID = Object.freeze({
  ship_kestrel: 'hulls/hull_starter.glb',
  ship_drifter: 'hulls/hull_multirole.glb',
  ship_wasp: 'hulls/hull_fighter.glb',
  ship_pelican: 'hulls/hull_miner.glb',
  ship_ironback: 'hulls/hull_miner.glb',
  ship_mule: 'hulls/hull_freighter.glb',
  ship_atlas: 'hulls/hull_freighter.glb',
  ship_hornet: 'hulls/hull_interceptor.glb',
  ship_ranger: 'hulls/hull_multirole.glb',
  ship_bastion: 'hulls/hull_corvette.glb',
  ship_warden: 'hulls/hull_frigate.glb',
  ship_colossus: 'hulls/hull_capital.glb',
  ship_leviathan: 'hulls/hull_capital.glb',
  ship_hawser: 'hulls/hull_freighter.glb',
  ship_saucer: 'hulls/hull_capital.glb',
});

// Only production-validated complete bodies belong here. Accessory-only exports remain unwired so a
// bad whole-ship file can never blank the live ship or silently replace a readable modular hull.
const LIVE_TRADE_HUB_FILE = 'places/place_station_trade_hub.glb';
/** Helios / Kessler opening-flyby NPC slots. Each must resolve a packaged complete hull. */
export const OPENING_FLYBY_NPC_SLOTS = Object.freeze([
  Object.freeze({ id: 'smuggler', data: Object.freeze({ defId: 'ship_drifter', trafficRole: 'smuggler' }) }),
  Object.freeze({ id: 'pirate', data: Object.freeze({ defId: 'ship_hornet', trafficRole: 'pirate' }) }),
  Object.freeze({ id: 'courier', data: Object.freeze({ defId: 'ship_kestrel', trafficRole: 'courier' }) }),
  Object.freeze({ id: 'hauler', data: Object.freeze({ defId: 'ship_mule', trafficRole: 'hauler' }) }),
  Object.freeze({ id: 'miner', data: Object.freeze({ defId: 'ship_pelican', trafficRole: 'miner' }) }),
  Object.freeze({ id: 'tug', data: Object.freeze({ defId: 'ship_hawser', trafficRole: 'tug' }) }),
  Object.freeze({
    id: 'recovery_tug',
    data: Object.freeze({ defId: 'ship_hawser', assetRef: 'asset.slice.meridian_recovery_tug' }),
  }),
]);
const WHOLE_SHIP_URLS = Object.freeze([
  ...Object.values(WHOLE_SHIP_FILE_BY_DEF_ID),
  ...Object.values(WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID).flatMap((family) => Object.values(family)),
  ...Object.values(WHOLE_SHIP_FILE_BY_HOSTILE_ID),
  ...Object.values(WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE),
  ...Object.values(SPAN_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(WASP_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(RIG_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(CRADLE_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(DRIFTER_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(MULE_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(RANGER_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(KESTREL_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
  ...Object.values(IRONBACK_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
]);
// Retail-routable release paths so check:asset-reachability counts the kits as live.
const FACTION_KIT_RELEASE_URLS = Object.freeze([
  'assets/ships/release/parts/wholeships/helios_span_dmc.glb',
  'assets/ships/release/parts/wholeships/helios_span_mts.glb',
  'assets/ships/release/parts/wholeships/helios_span_reach.glb',
  'assets/ships/release/parts/wholeships/wasp_free_militia.glb',
  'assets/ships/release/parts/wholeships/wasp_mts_escort.glb',
  'assets/ships/release/parts/wholeships/wasp_scn_patrol.glb',
  'assets/ships/release/parts/wholeships/hornet_scn_interdictor.glb',
  'assets/ships/release/parts/wholeships/wasp_quiet_ghost.glb',
  'assets/ships/release/parts/wholeships/ashline_dart_choir.glb',
  'assets/ships/release/parts/wholeships/ashline_lode_vael.glb',
  'assets/ships/release/parts/wholeships/ashline_rig_quiet.glb',
  'assets/ships/release/parts/wholeships/helios_cradle_dmc.glb',
  'assets/ships/release/parts/wholeships/drifter_helix_courier.glb',
  'assets/ships/release/parts/wholeships/drifter_archive_censor.glb',
  'assets/ships/release/parts/wholeships/mule_fulfillment_hauler.glb',
  'assets/ships/release/parts/wholeships/ranger_archive_censor.glb',
  'assets/ships/release/parts/wholeships/mule_pitborn_junk.glb',
  'assets/ships/release/parts/wholeships/ironback_pitborn_junk.glb',
  'assets/ships/release/parts/wholeships/kestrel_understory_growth.glb',
  'assets/ships/release/parts/wholeships/ranger_verge_surveyor.glb',
  'assets/ships/release/parts/places/var_station_trade_hub_free_overlay_v01.glb',
  'assets/ships/release/parts/places/var_station_trade_hub_mts_overlay_v01.glb',
  'assets/ships/release/parts/places/var_station_trade_hub_scn_overlay_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_concord_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_meridian_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_drift_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_reach_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_quiet_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_vael_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_frontier_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_choir_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_helix_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_understory_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_fulfillment_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_archive_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_pitborn_v01.glb',
  'assets/ships/release/parts/places/var_station_kit_verge_v01.glb',
]);
void FACTION_KIT_RELEASE_URLS;
const isWholeShipUrl = (url) => WHOLE_SHIP_URLS.some((w) => String(url || '').endsWith(w));
const PRECOMPILE_SHIP_ARCHETYPES = Object.freeze(Object.keys(HULL_FILE_BY_DEF_ID).map((defId) => Object.freeze({
  defId,
  hullFile: HULL_FILE_BY_DEF_ID[defId],
  wholeShipFile: WHOLE_SHIP_FILE_BY_DEF_ID[defId] || null,
})));

export function shipArchetypeKeyForDefId(defId, silhouette = '') {
  const id = defId || 'ship_kestrel';
  const hull = HULL_FILE_BY_DEF_ID[id] || `def:${id}`;
  const whole = WHOLE_SHIP_FILE_BY_DEF_ID[id] || '';
  return [id, hull, whole, silhouette || 'base'].join('|');
}

export function shipArchetypesForPrecompile() {
  return PRECOMPILE_SHIP_ARCHETYPES;
}

// Row 512: any of the seven station archetypes can carry its faction's dressing kit.
// Authored Helios overlays keep precedence on the trade hub they were built against; a
// canonical-shell kit answers every other faction x archetype combination. Garnish on the
// resolved body, never a replacement station and never a new faction system.
export function stationOverlayFileForEntity(entity) {
  if (!entity || entity.type !== 'station') return null;
  const placeFile = placeFileForEntity(entity);
  if (placeFile === LIVE_TRADE_HUB_FILE) {
    const authored = TRADE_HUB_OVERLAY_FILE_BY_FACTION[factionIdForVisual(entity)];
    if (authored) return authored;
  }
  if (!STATION_KIT_ARCHETYPE_FILE_SET.has(placeFile)) return null;
  const kit = STATION_KIT_OVERLAY_FILE_BY_FACTION[factionIdForVisual(entity)];
  return kit || null;
}

// Back-compat name â€” the trade-hub overlays are the authored-space branch of the general
// station overlay path now.
export function tradeHubOverlayFileForEntity(entity) {
  return stationOverlayFileForEntity(entity);
}

// True when the overlay file is a canonical-shell kit that must be envelope-fit onto the
// resolved station body at compose (the three authored Helios overlays already share the
// hub's authored space and instantiate unscaled-relative like any second record).
function stationOverlayIsEnvelopeFit(overlayFile) {
  return !!overlayFile && STATION_KIT_OVERLAY_FILE_SET.has(overlayFile);
}

// The faction garnish instantiates at the same draw scale as the base body, so its measured
// census row unions into every envelope stamp that claims the boundary's drawn extent â€”
// without it, multi-part hubs classify ~3x narrower than their composed silhouette.
function tradeHubOverlayCensusRowForEntity(entity) {
  const overlayFile = stationOverlayFileForEntity(entity);
  if (!overlayFile || stationOverlayIsEnvelopeFit(overlayFile)) return null;
  const stem = overlayFile.slice(overlayFile.lastIndexOf('/') + 1).replace(/\.glb$/i, '');
  return modelTruthRow(stem);
}

function placeFileStem(url) {
  const name = typeof url === 'string' && url ? url.slice(url.lastIndexOf('/') + 1) : null;
  return name ? name.replace(/\.[^.]+$/, '') : null;
}

// Offset-aware union over the base row's extent and (when present) the deterministic
// overlay's census row â€” both draw at the same scale, and a garnish mounted off the hub
// axis contributes its own centerÂ±half extent rather than just its size. Returns the
// union's true authored-space box: an off-center union's far edge lives at (lo+hi)/2,
// not the origin, so the stamp must carry the union center to claim it honestly.
function placeVisualUnionWithOverlay(entity, size, center) {
  if (!Array.isArray(size)) return null;
  const overlayFile = stationOverlayFileForEntity(entity);
  if (stationOverlayIsEnvelopeFit(overlayFile)) {
    // The kit's canonical shell is stretched per-axis to exactly the base authored bounds
    // x the fit margin at compose â€” the drawn garnish box IS that box, centred on the
    // base centre, so the union is the base envelope widened by the margin.
    const baseCenter = Array.isArray(center) ? center : [0, 0, 0];
    return {
      size: size.map((value) => (Number(value) || 0) * STATION_KIT_FIT_MARGIN),
      center: baseCenter,
    };
  }
  const overlayRow = tradeHubOverlayCensusRowForEntity(entity);
  const overlaySize = overlayRow && overlayRow.bounds && overlayRow.bounds.size;
  if (!Array.isArray(overlaySize)) {
    return { size, center: Array.isArray(center) ? center : [0, 0, 0] };
  }
  const overlayCenter = overlayRow.bounds && overlayRow.bounds.center;
  const outSize = [0, 0, 0];
  const outCenter = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const baseHalf = (Number(size[i]) || 0) / 2;
    const baseC = Array.isArray(center) ? Number(center[i]) || 0 : 0;
    const overHalf = (Number(overlaySize[i]) || 0) / 2;
    const overC = Array.isArray(overlayCenter) ? Number(overlayCenter[i]) || 0 : 0;
    const lo = Math.min(baseC - baseHalf, overC - overHalf);
    const hi = Math.max(baseC + baseHalf, overC + overHalf);
    outCenter[i] = (lo + hi) / 2;
    outSize[i] = hi - lo;
  }
  return { size: outSize, center: outCenter };
}

// AUTHORED_APPROACH_CHANNEL_DEG families yaw their composed root by (corridorâˆ’channel)
// at install; the stamp claims the rotated box statically â€” same resolvers, no decode.
// A trade hub yawed ~55Â° draws a rotated silhouette, not the record's axis envelope.
// Takes and returns {size, center}: an off-center union's stamped center yaw-rotates
// with the composed root (rotation.y maps (x,z) â†’ (xÂ·cos+zÂ·sin, âˆ’xÂ·sin+zÂ·cos)).
function placeStampEnvelopeBounds(entity, bounds, boundary) {
  if (!bounds || !Array.isArray(bounds.size) || !entity || entity.type !== 'station') return bounds;
  const size = bounds.size;
  const data = entity.data || {};
  const placeId = (boundary && boundary.userData && boundary.userData.placeId)
    || data.placeId
    || null;
  const channelDeg = AUTHORED_APPROACH_CHANNEL_DEG[placeId];
  if (!Number.isFinite(channelDeg)) return bounds;
  const manifest = resolveCollisionProxyManifest(entity);
  if (!manifest || !manifest.docking) return bounds;
  const corridorDeg = effectiveCorridorBearingDeg(manifest, entity);
  if (!Number.isFinite(corridorDeg)) return bounds;
  const yawDeg = ((corridorDeg - channelDeg + 540) % 360) - 180;
  if (!yawDeg) return bounds;
  const rad = yawDeg * Math.PI / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ac = Math.abs(c);
  const as = Math.abs(s);
  const x = Number(size[0]) || 0;
  const z = Number(size[2]) || 0;
  const center = bounds.center;
  const cx = Array.isArray(center) ? Number(center[0]) || 0 : 0;
  const cy = Array.isArray(center) ? Number(center[1]) || 0 : 0;
  const cz = Array.isArray(center) ? Number(center[2]) || 0 : 0;
  return {
    size: [ac * x + as * z, size[1], as * x + ac * z],
    center: [cx * c + cz * s, cy, -cx * s + cz * c],
  };
}

/** Source-origin fit shared by raw and packaged Ceres hull composition. */
export function wholeShipHullPlacement(record) {
  const towlineId = /^SF_SHIP_TOWLINE_(MARA|ODO|KIT)/.exec(String(record.assetId))?.[1]?.toLowerCase();
  const scale = towlineId ? 1 / towlineCrewRadius(towlineId)
    : String(record.assetId).startsWith('SF_SHIP_LAST_ARGUMENT') ? 1 / LAST_ARGUMENT_SPEC.radius
    : String(record.assetId).startsWith('SF_SHIP_PALLET_JACK') ? 1 / PALLET_JACK_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_MOTHLIGHT_TENDER') ? 1 / MOTHLIGHT_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_KILNBACK') ? 1 / KILNBACK_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_SCISSORWAKE') ? 1 / SCISSORWAKE_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_ILEX_ARK') ? 1 / ILEX_ARK_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_RED_KITE') ? 1 / RED_KITE_RADIUS
    : String(record.assetId).startsWith('SF_SHIP_SABLE_PATCHWORK') ? 1 / SABLE_VENN_RADIUS
    : record.assetId === CERES_BREAKER_ASSET ? CERES_BREAKER_NORMALIZED_SCALE : null;
  return { position: [0, 0, 0], targetLength: scale == null ? 1.72 : record.bounds.size[0] * scale, label: 'Hull' };
}

/** Pure presentation selection hook used by composition and focused asset checks. */
export function wholeShipVisualForEntity(entity, options = {}) {
  const tender = salvageTenderWholeShipVisual(entity);
  if (tender) return tender;
  if (isLastArgument(entity)) return liveWholeShipSelection(LAST_ARGUMENT_SPEC.file, LAST_ARGUMENT_SPEC.assetId, 'last_argument');
  if (isPalletJackEntity(entity)) return liveWholeShipSelection('wholeships/pallet_jack.glb','SF_SHIP_PALLET_JACK','pallet_jack');
  if (isMothlightTender(entity)) return liveWholeShipSelection('wholeships/mothlight.glb','SF_SHIP_MOTHLIGHT_TENDER','mothlight');
  if (isKilnbackEntity(entity)) return liveWholeShipSelection('wholeships/kilnback.glb','SF_SHIP_KILNBACK','kilnback');
  if (isScissorwakeEntity(entity)) return liveWholeShipSelection('wholeships/scissorwake.glb','SF_SHIP_SCISSORWAKE','scissorwake');
  if (isTowlineCrewEntity(entity)) {
    const family='towline_'+entity.data.towlineMemberId;
    return liveWholeShipSelection('wholeships/'+family+'.glb',entity.data.authoredAssetId,family);
  }
  if (isIlexArkEntity(entity)) return liveWholeShipSelection('wholeships/ilex_ark.glb','SF_SHIP_ILEX_ARK','ilex_ark');
  if (isRedKiteEntity(entity)) return liveWholeShipSelection('wholeships/red_kite.glb','SF_SHIP_RED_KITE','red_kite');
  if (isSableVennEntity(entity)) return liveWholeShipSelection('wholeships/sable_patchwork.glb','SF_SHIP_SABLE_PATCHWORK','sable_patchwork');
  if (ceresWorkfleetRole(entity) === 'breaker') {
    return liveWholeShipSelection(CERES_BREAKER_FILE, CERES_BREAKER_ASSET, 'ceres_breaker');
  }
  return ordinaryWholeShipVisualForEntity(entity, {
    requiredWholeShip: options.requiredWholeShip === true || requiresProductionWholeShipForEntity(entity),
  });
}

export function openingFlybyNpcEntity(slot) {
  return {
    id: `opening:${slot && slot.id || 'npc'}`,
    type: 'ship',
    alive: true,
    data: { ...(slot && slot.data || {}) },
  };
}

/** Packaged complete body for one opening-flyby NPC slot. Accessory-only maps fail closed. */
export function openingFlybyNpcBody(slot) {
  return wholeShipVisualForEntity(openingFlybyNpcEntity(slot), { requiredWholeShip: true });
}

/** Seed-stable catalog of opening-flyby NPC bodies. Hitch / Kestrel is never an NPC row. */
export function openingFlybyNpcCatalog() {
  return OPENING_FLYBY_NPC_SLOTS.map((slot) => {
    const visual = openingFlybyNpcBody(slot);
    return Object.freeze({
      id: slot.id,
      file: visual && visual.file || null,
      assetId: visual && visual.assetId || null,
    });
  });
}

// Live solids the loader actually resolves. The model-truth census measures these files;
// it does not invent a second asset list. Behavior of drawing and collision is unchanged.
const STATION_SIZE_REFERENCES = Object.freeze([
  Object.freeze({ name: 'S', dockRadius: 60, entityRadius: 26 }),
  Object.freeze({ name: 'M', dockRadius: 72, entityRadius: 34 }),
  Object.freeze({ name: 'L', dockRadius: 90, entityRadius: 42 }),
]);
const GATE_SIZE_REFERENCES = Object.freeze([
  Object.freeze({ name: 'gate', dockRadius: 70, entityRadius: 32 }),
  Object.freeze({ name: 'wormhole', dockRadius: 80, entityRadius: 38 }),
]);
const DRESSING_RADIUS_BY_PLACE = Object.freeze({
  place_lane_beacon: 18,
  place_nav_buoy: 12,
  place_mining_drone: 8,
  place_station_billboard: 28,
  place_conveyor_barge: 48,
  place_charon_colony_service_barge: 48,
  place_dead_hulk: 42,
  place_debris_chunk: 26,
  place_ceres_bait_wreck: 48,
  place_ceres_grave_shard: 28,
  place_asteroid_seamed: 18,
  place_asteroid_rock_a: 15,
  place_asteroid_rock_b: 18,
  place_asteroid_rock_c: 10,
  place_asteroid_graffiti: 16,
  // Forge hero landmarks: the reference radius is the authored plan half-extent, so a POI's
  // visualRadius is the drawn world radius (D54).
  place_landmark_candle_fleet: 106,
  place_landmark_resonant_cathedral: 90,
  place_landmark_skerris_throne: 109,
});

function placeFamily(placeId) {
  const id = String(placeId || '');
  if (id.includes('buoy') || id === 'place_lane_beacon' || id === 'place_lane_pin' || id === 'place_whistle') return 'buoy';
  if (id.includes('wreck') || id.includes('hulk') || id.includes('debris') || id.includes('grave') || id.includes('aftermath')) return 'wreck';
  if (id.includes('drone')) return 'drone';
  if (id.includes('pod') || id.includes('cargo') || id.includes('container')) return 'pod';
  if (id.includes('asteroid') || id.includes('rock')) return 'rock-authored';
  if (id.includes('billboard')) return 'sign';
  return 'place';
}

function catalogRow(row) {
  return Object.freeze(row);
}

export function liveSolidGlbCatalog() {
  const rows = [];
  const seen = new Set();
  const add = (row) => {
    if (!row || !row.id) return;
    const key = `${row.family}|${row.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(catalogRow(row));
  };

  for (const file of STATION_ARCHETYPE_FILES) {
    const placeId = file.replace(/^places\//, '').replace(/\.glb$/, '');
    const gate = placeId === 'place_gate_jump_ring';
    add({
      id: placeId,
      family: gate ? 'gate' : 'station',
      file,
      fit: 'station',
      dockRadius: gate ? 70 : 72,
      entityRadius: gate ? 32 : 34,
      colliderKind: 'proxy',
      colliderId: gate ? 'gate_jump_ring' : 'station_ring_hub',
      sizes: gate ? GATE_SIZE_REFERENCES : STATION_SIZE_REFERENCES,
      solid: true,
      opening: gate ? 'gate-throat' : 'dock-mouth',
    });
  }

  for (const ship of SHIPS) {
    const selection = wholeShipVisualForEntity(
      { type: 'ship', alive: true, id: ship.id, radius: ship.collisionRadius, data: { defId: ship.id } },
      { requiredWholeShip: true },
    );
    const file = selection && selection.file || WHOLE_SHIP_FILE_BY_DEF_ID[ship.id] || null;
    add({
      id: ship.id,
      family: 'player-hull',
      file,
      lodFamily: (selection && selection.lodFamily) || WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID[ship.id] || null,
      fit: 'ship',
      entityRadius: ship.collisionRadius,
      colliderKind: 'capsule',
      proportionsKey: ship.id,
      solid: true,
      frozenMesh: ship.id === 'ship_kestrel',
      // The forge rebuild ships a re-measured hull under the frozen K0 gameplay anchors:
      // pin the anchor fit scale so sockets/hit volumes land at their pre-forge world
      // positions (the 47a golden pins them bit-exact).
      anchorFitScale: ship.id === 'ship_kestrel' ? 0.853237 : null,
      packagedLive: !!(selection && selection.file),
    });
  }

  for (const enemy of ENEMY_TYPES) {
    const selection = wholeShipVisualForEntity({
      type: 'ship',
      alive: true,
      id: enemy.id,
      radius: enemy.collisionRadius,
      data: { defId: enemy.shipId, silhouette: enemy.silhouette, lootTableId: enemy.id },
    }, { requiredWholeShip: true });
    add({
      id: enemy.id,
      family: 'enemy-hull',
      file: selection && selection.file || null,
      lodFamily: (selection && selection.lodFamily) || null,
      fit: 'ship',
      entityRadius: enemy.collisionRadius,
      colliderKind: 'capsule',
      proportionsKey: enemy.silhouette || enemy.shipId || enemy.id,
      silhouette: enemy.silhouette || null,
      solid: true,
      packagedLive: !!(selection && selection.file),
    });
  }

  for (const [role, file] of Object.entries(WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE)) {
    const selection = wholeShipVisualForEntity({
      type: 'ship', alive: true, id: `traffic:${role}`, radius: 14,
      data: { trafficRole: role, defId: 'ship_kestrel',
        ...(role === 'stormshift_receiver' ? { worldRecordId: 'catalog:anvil_receiver',
          itinerary: { kind: 'anvil_work', role: 'receiver' } } : {}) },
    }, { requiredWholeShip: true });
    if (role === 'stormshift_receiver') {
      const entityRadius = 18, scale = STORMSHIFT_RECEIVER_SOURCE_SCALE * entityRadius;
      add({ id: `traffic:${role}`, family: 'traffic-hull', file: selection.file,
        assetId: selection.assetId, fit: 'authored-origin', placeScale: scale, entityRadius,
        colliderKind: 'compound', colliderId: STORMSHIFT_RECEIVER_COLLISION.id,
        referenceState: 'fixed-service',
        compoundBoxesWU: STORMSHIFT_RECEIVER_SOLIDS.map(({ id, center, size, angle }) => ({
          id, center: { x: center[0] * scale, y: center[2] * scale, z: -center[1] * scale },
          size: { x: size[0] * scale, y: size[2] * scale, z: size[1] * scale }, angleDeg: -angle * 180 / Math.PI,
        })),
        solid: true, packagedLive: true });
      continue;
    }
    add({
      id: `traffic:${role}`,
      family: 'traffic-hull',
      file: (selection && selection.file) || file,
      lodFamily: WHOLE_SHIP_LOD_FAMILY_BY_FILE[file] || (selection && selection.lodFamily) || null,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: role,
      solid: true,
      packagedLive: !!(selection && selection.file) || isPackagedLiveWholeShipFile(file),
    });
  }

  for (const [faction, kit] of Object.entries(SPAN_FACTION_KIT_BY_FACTION)) {
    add({
      id: `span:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: `span:${faction}`,
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(WASP_FACTION_KIT_BY_FACTION)) {
    add({
      id: `wasp:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'ship_wasp',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(RIG_FACTION_KIT_BY_FACTION)) {
    add({
      id: `rig:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'pirate_swoop',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(CRADLE_FACTION_KIT_BY_FACTION)) {
    add({
      id: `cradle:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'miner',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(DRIFTER_FACTION_KIT_BY_FACTION)) {
    add({
      id: `drifter:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_drifter',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(MULE_FACTION_KIT_BY_FACTION)) {
    add({
      id: `mule:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_mule',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(RANGER_FACTION_KIT_BY_FACTION)) {
    add({
      id: `ranger:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_ranger',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(KESTREL_FACTION_KIT_BY_FACTION)) {
    add({
      id: `kestrel:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'ship_kestrel',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(IRONBACK_FACTION_KIT_BY_FACTION)) {
    add({
      id: `ironback:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 24,
      colliderKind: 'capsule',
      proportionsKey: 'ship_ironback',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }

  for (const file of PLACE_FILES) {
    if (file===LATCH_PLACE_FILE || STATION_ARCHETYPE_FILES.includes(file)) continue;
    const placeId = file.replace(/^places\//, '').replace(/\.glb$/, '');
    const family = placeFamily(placeId);
    const lastShiftFairlead = placeId === 'place_last_shift_fairlead';
    const physicalPlace = ceresShipbreakTransform({ placeId });
    const dressingRadius = DRESSING_RADIUS_BY_PLACE[placeId] || 12;
    add({
      id: placeId,
      family,
      file,
      fit: physicalPlace ? 'authored-place-origin' : (lastShiftFairlead || family === 'drone') ? 'packaged-radius' : 'place-scale',
      placeScale: physicalPlace?.scale || 1,
      entityRadius: lastShiftFairlead ? 26 : family === 'drone' ? 2.4 : dressingRadius,
      colliderKind: lastShiftFairlead ? 'proxy' : 'none',
      ...(lastShiftFairlead ? { runtimeColliderFixed: true, runtimeCollisionAuthority: 'lastShift.physicsBody', runtimePackagedConvex: 'last-shift:fairlead:deck:v1' } : {}),
      ...(ceresShipbreakCatalogCollision(placeId) || {}),
      solid: true,
      nonSolidReason: null,
    });
  }

  for (const [id, model] of Object.entries(WRECK_AFTERMATH_MODEL_BY_ID)) {
    if (!model || model.live === false) continue;
    add({
      id,
      family: 'wreck',
      file: model.file,
      fit: 'place-scale',
      placeScale: 1,
      entityRadius: model.radius,
      colliderKind: 'none',
      solid: true,
      nonSolidReason: null,
    });
  }

  for (const [id, model] of Object.entries(EVERYDAY_SPACE_KIT_MODEL_BY_ID)) {
    add({
      id,
      family: placeFamily(id),
      file: model.file,
      fit: 'place-scale',
      placeScale: 1,
      entityRadius: model.radius || 12,
      colliderKind: 'none',
      solid: true,
      nonSolidReason: null,
    });
  }

  add({
    id: 'pod_cargo_container',
    family: 'pod',
    file: authoredPayloadFileForEntity({ type: 'payload', alive: true, data: { authoredPayloadAssetId: 'pod_cargo_container' } }),
    fit: 'payload',
    entityRadius: 5,
    colliderKind: 'ball',
    solid: true,
  });

  // packagedPropSpec's scenario/inline resolutions (visualOverrides.js): spawned props no
  // other loop enumerates â€” without a row the pending stamp falls back to octahedron
  // proportions and under-claims the committed silhouette.
  add({
    id: 'pod_47a_evidence_spindle',
    family: 'pod',
    file: 'pods/pod_47a_evidence_spindle.glb',
    fit: 'payload',
    entityRadius: 5,
    colliderKind: 'ball',
    solid: true,
  });
  add({
    id: 'place_47a_rescue_capsule',
    family: placeFamily('place_47a_rescue_capsule'),
    file: 'places/place_47a_rescue_capsule.glb',
    fit: 'place-scale',
    placeScale: 1,
    entityRadius: 12,
    colliderKind: 'none',
    solid: true,
  });

  for (const typeId of ['ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline', 'ast_gas_cloud', 'ast_rare_exotic']) {
    add({
      id: typeId,
      family: 'rock',
      file: null,
      fit: 'asteroid',
      entityRadius: 12,
      colliderKind: 'ball',
      solid: true,
      opening: typeId === 'ast_gas_cloud' ? 'gas-soft' : null,
    });
  }

  add(latchNineCatalogRow(file => RENDER_PACKAGE_PILOTS.some(pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`)));
  for (const row of orchardCatalogRows(file => RENDER_PACKAGE_PILOTS.some(
    pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`))) add(row);
  for (const row of ceresWorkfleetCatalogRows(file => RENDER_PACKAGE_PILOTS.some(
    pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`))) add(row);

  return Object.freeze(rows);
}

/** LOD0 stays the cold-start admit file. Unpackaged remaster siblings never leave the live path. */
export function wholeShipLodFileForEntity(entity, level, options = {}) {
  const selection = wholeShipVisualForEntity(entity, { ...options, requiredWholeShip: true });
  if (!selection) return null;
  const family = selection.lodFamily;
  const wanted = lodFileFromFamily(family, level, selection.file);
  return packagedLiveWholeShipFile(wanted)
    || packagedLiveWholeShipFile(family && family.lod0)
    || packagedLiveWholeShipFile(selection.file)
    || selection.file;
}

function initialShipProjectionCurrent(sample, state) {
  const camera = sample?.camera, viewport = sample?.viewport;
  if (!camera || !viewport || !(sample.width > 0) || !(sample.height > 0)
      || viewport.width !== sample.width || viewport.height !== sample.height
      || (state?.camera?.obj && state.camera.obj !== camera)
      || (state?.render?.viewport && (state.render.viewport.width !== sample.width
        || state.render.viewport.height !== sample.height))) return false;
  const view = camera.matrixWorldInverse?.elements, projection = camera.projectionMatrix?.elements;
  if (!view || !projection || sample.view?.length !== 16 || sample.projection?.length !== 16) return false;
  // The sample is retaken every presented frame and must be under 250 ms old (the callers check).
  // It used to be refused unless the camera's matrices still equalled the sampled ones to the last
  // bit. A fight's camera moves every frame, so in a fight that never held: every enemy was
  // admitted at full detail and then asked to load, compose and compile a cheaper sibling of
  // itself in live play (measured in the Foundry: six wasps 50 px long on screen, each on its
  // 24-draw, 24,900-triangle body). The projection must still be the same lens; where the camera
  // stands may have moved by one frame, and the publish-time recheck reads the newest sample.
  for (let i = 0; i < 16; i++) {
    if (projection[i] !== sample.projection[i]) return false;
  }
  return true;
}

// IN-FILE SHIP TIERS (Swarm). A whole-ship hull file such as ashline_dart.glb carries its LOD1 and
// LOD2 leaves beside LOD0. The separate-file tier family ignores them: every tier change loads,
// composes and admits a second (then a third) whole body of the same ship in live play, in main-
// thread slices between frames, and a wasp lives ten to twenty seconds. Once the hull leaves are
// pooled proxies (motionPool) a tier change needs none of that: the leaf of the wanted level is
// shown, the others hidden, and the instance pool moves the ship's matrix to that level's draw on
// the same frame. In a Swarm run an ordinary hostile whose active body carries its own lower
// levels therefore keeps that one body for life and the family controller is not installed.
// Files learnt to carry in-file levels are remembered so a later spawn of the same hull is
// admitted on the full file instead of on a single-level sibling.
const IN_FILE_SHIP_TIER_FILES = new Set();

function inFileShipTiersAllowed(boundary) {
  return authoredRuntimeState(boundary)?.run?.kind === 'survival';
}

function activeRootCarriesInFileTiers(boundary) {
  let lod0 = false, lower = false;
  for (const child of boundary?.children || EMPTY_ARRAY) {
    if (!child || child.visible === false || child.userData?.authoredVisualRoot === 'procedural-fallback') continue;
    child.traverse((object) => {
      const level = object.userData?.spacefaceTags?.lod;
      if (level === 'lod0') lod0 = true;
      else if (level === 'lod1' || level === 'lod2') lower = true;
    });
  }
  return lod0 && lower;
}

/** Only a recent projection of this exact boundary and actor can select a cheap first body. */
export function initialWholeShipLodForBoundary(entity, boundary, now = monotonicNow()) {
  const sample = boundary?.userData?.initialShipLodSample;
  const state = authoredRuntimeState(boundary);
  if (!isOrdinaryLodShip(entity) || !sample || sample.entity !== entity
      || sample.protectedBody || entityIsMissionCritical(entity, state)
      || !Number.isFinite(sample.at) || now < sample.at || now - sample.at > 250
      || !initialShipProjectionCurrent(sample, state)) return 'lod0';
  const visual = wholeShipVisualForEntity(entity, { requiredWholeShip: true });
  const family = visual?.lodFamily;
  if (!family || family.lod0 !== visual.file || !packagedLiveWholeShipFile(family.lod1)
      || !packagedLiveWholeShipFile(family.lod2)) return 'lod0';
  // The full file already holds every level: admit it and let the leaves flip.
  if (IN_FILE_SHIP_TIER_FILES.has(visual.file) && inFileShipTiersAllowed(boundary)) return 'lod0';
  return initialShipLodFromProjection(sample.px);
}

export function initialWholeShipLodPublicationSafe(entity, boundary, level, file, now = monotonicNow()) {
  if (level === 'lod0') return true;
  const sample = boundary?.userData?.initialShipLodSample;
  const state = authoredRuntimeState(boundary);
  if (!isOrdinaryLodShip(entity) || !sample || sample.entity !== entity
      || sample.protectedBody || entityIsMissionCritical(entity, state)
      || !Number.isFinite(sample.at) || now < sample.at || now - sample.at > 250
      || !initialShipProjectionCurrent(sample, state)) return false;
  const visual = wholeShipVisualForEntity(entity, { requiredWholeShip: true });
  return !!visual?.lodFamily && visual.lodFamily.lod0 === visual.file
    && packagedLiveWholeShipFile(visual.lodFamily[level]) === file
    && initialShipLodStillSafe(level, sample.px);
}

/**
 * Publish-time recheck for a live family swap. A runtime demotion commits frames after its
 * request, so the admission pick's same-camera-matrix identity cannot apply â€” the camera has
 * legitimately moved while the sibling decoded and compiled. Freshness for a live swap is the
 * selector itself: it re-resolves every frame and republishes wholeShipLodDesiredLevel, which the
 * caller already compares against the pending request. What remains to vet here is the
 * entity/family contract and, when the newest projection sample still belongs to this entity and
 * is fresh, that the ship has not grown back past the promote boundary during the load.
 */
export function liveWholeShipLodPublicationSafe(entity, boundary, level, file, now = monotonicNow()) {
  if (level === 'lod0') return true;
  const state = authoredRuntimeState(boundary);
  if (!isOrdinaryLodShip(entity) || entityIsMissionCritical(entity, state)) return false;
  const visual = wholeShipVisualForEntity(entity, { requiredWholeShip: true });
  if (!visual?.lodFamily || visual.lodFamily.lod0 !== visual.file
      || packagedLiveWholeShipFile(visual.lodFamily[level]) !== file) return false;
  const sample = boundary?.userData?.initialShipLodSample;
  if (!sample || sample.entity !== entity || sample.protectedBody
      || !Number.isFinite(sample.at) || now < sample.at || now - sample.at > 250) return true;
  return initialShipLodStillSafe(level, sample.px);
}

export function authoredPreloadPlanForEntityAtLod(entity, level, options = {}) {
  if (!entity || entity.type !== 'ship') return {};
  const file = wholeShipLodFileForEntity(entity, level, options);
  if (file) return { hull: [file] };
  return authoredPreloadPlanForEntity(entity, options);
}

/**
 * Packaged bodies that materialize mid-flight in ordinary sectors without an entity plan
 * entry â€” kill aftermath wrecks, deployed drones, scripted payload drops, the breakaway
 * spindle. The crucible roster warm already decodes this set menu-side; a close-range kill
 * on a cold sector otherwise mounts the wreck root pending and pops seconds later.
 * Slots mirror packagedDecodeFileForEntity / authoredPayloadSlotForEntity so the warmed
 * record is the same url::slot key the attach path resolves.
 */
export function spawnablePackagedBodyPrewarmFiles() {
  return Object.freeze({
    place: Object.freeze([
      ...PQ_193_05_WRECK_PACKAGED_FILES,
      PQ_193_05_DRONE_PACKAGED_FILE,
      PQ_193_05_GATE_PACKAGED_FILE,
      'places/place_47a_rescue_capsule.glb',
      'places/place_breakaway_sp07.glb',
    ]),
    pod: Object.freeze(['pods/pod_cargo_container.glb']),
  });
}

/** Spawnable combat/traffic presentation keys for sector asset prewarm (not only live entities). */
export function spawnableShipArchetypePrewarmUrls() {
  return Object.freeze([
    ...Object.values(WHOLE_SHIP_FILE_BY_HOSTILE_ID),
    ...Object.values(WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE),
    ...Object.values(SPAN_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(WASP_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(RIG_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(CRADLE_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(DRIFTER_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(MULE_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(RANGER_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(KESTREL_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    ...Object.values(IRONBACK_FACTION_KIT_BY_FACTION).map((kit) => kit.file),
    WHOLE_SHIP_FILE_BY_DEF_ID.ship_wasp,
    // Separate-file LOD siblings load lazily on distance demotion â€” a far spawn's lod1/lod2
    // body is a different GLB with materials the lod0 exemplar never linked (PQ-210.00 wasp
    // link). With runtime demotion on the lod1 file has a live consumer, so both siblings warm;
    // while disabled only the lod2 stand-in is reachable and lod1 decode bytes are skipped.
    ...Object.values(WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID)
      .flatMap((family) => (WHOLE_SHIP_LOD_RUNTIME_DEMOTION === true
        ? [family.lod1, family.lod2]
        : [family.lod2]).filter(Boolean)),
    // File-keyed families (massline express liner) have no def-id row â€” a far spawn's
    // demotion still needs the sibling GLBs resident, so list them explicitly.
    ...Object.values(WHOLE_SHIP_LOD_FAMILY_BY_FILE)
      .flatMap((family) => (WHOLE_SHIP_LOD_RUNTIME_DEMOTION === true
        ? [family.lod1, family.lod2]
        : [family.lod2]).filter(Boolean)),
  ]);
}

function normalizePartUrl(url) {
  return String(url || '').replace(/\\/g, '/').split(/[?#]/, 1)[0];
}

function wholeShipFileForResolution(entity, selection, options = {}) {
  if (options.forceWholeShipFile) return options.forceWholeShipFile;
  if (options.lodLevel) return wholeShipLodFileForEntity(entity, options.lodLevel, options);
  return selection && selection.file || null;
}

/** Pure contract hook used by runtime composition and missing/corrupt fixture checks. */
export function resolveRequiredWholeShipRecord(entity, records, options = {}) {
  const selection = wholeShipVisualForEntity(entity, options);
  if (!selection) {
    if (options.requiredWholeShip === true || requiresProductionWholeShipForEntity(entity)) {
      throw new Error(`Ship ${entity && entity.id} has no required packaged whole-ship selection.`);
    }
    return null;
  }
  const wholeShipFile = wholeShipFileForResolution(entity, selection, options);
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  // Forced LOD siblings may not share the LOD0 assetId; match on file path only then.
  const expectedAssetId = options.forceWholeShipFile ? null : selection.assetId;
  const record = (records || []).find((candidate) => (
    normalizePartUrl(candidate && candidate.url).endsWith(wholeShipFile)
      && (!expectedAssetId || candidate.assetId === expectedAssetId)
  ));
  if (!record) throw new Error(requiredWholeShipMessage(entity, wholeShipFile, records, partRoot));
  return record;
}

/**
 * The resident whole-ship record an admission stand-in may borrow â€” a synchronous lookup, never a
 * load. A warm-decoded lod0 record wins (the real hull shape behind the stand-in); otherwise
 * split-file hulls keep the low-detail body in the `_lod2` sibling GLB and single-file bodies
 * carry it as `tags.lod === 'lod2'` primitives on the lod0 record. Returns null when nothing is
 * resident; the caller falls back to the abstract resolving marker and counts the miss.
 */
export function residentWholeShipStandInRecord(entity, options = {}) {
  const selection = wholeShipVisualForEntity(entity, options);
  if (!selection) return null;
  const lod2File = wholeShipLodFileForEntity(entity, 'lod2', options);
  const baseFile = wholeShipFileForResolution(entity, selection, options);
  // Prefer the real (lod0) record when it is already resident: the warm decode leaves the true
  // hull shape available for the stand-in, and the commit swap becomes a zero-diff swap. The
  // lod2 sibling stays the fallback â€” it is the guaranteed-resident catalog tier.
  const candidates = lod2File && lod2File !== baseFile ? [baseFile, lod2File] : [baseFile];
  const seen = new Set();
  // Scan every resolved library the renderer holds: the entity plan lands in the canonical map,
  // while a split-file `_lod2` sibling decoded for a LOD demotion lives under the
  // 'whole-ship-lod-family' scope.
  const resolved = options.renderer && resolvedLibraryByRenderer.get(options.renderer);
  for (const file of candidates) {
    if (!file || seen.has(file)) continue;
    seen.add(file);
    if (resolved instanceof Map) {
      for (const library of resolved.values()) {
        if (!(library instanceof Map)) continue;
        for (const records of library.values()) {
          const record = (records || []).find(
            (candidate) => recordUrlEndsWith(candidate, file, options.renderer));
          if (record) return record;
        }
      }
    }
  }
  // Sector prewarm decodes spawnable hulls straight into the runtime's asset cache long before
  // their owners' admission jobs run â€” that settled decode is resident too.
  const decoded = peekSettledAuthoredRecords(options.renderer);
  for (const file of candidates) {
    if (!file) continue;
    const record = decoded.find((candidate) => (
      recordIsResident(candidate, options.renderer)
        && typeof candidate.url === 'string'
        && normalizePartUrl(candidate.url).endsWith(file)
    ));
    if (record) return record;
  }
  return null;
}

/**
 * Generic-file twin of residentWholeShipStandInRecord: non-ship pending families (stations,
 * place roots, cargo capsules, packaged props) know their authored file at wrap time but have no
 * catalog selection to route through. Same two residency sources â€” the renderer's resolved
 * libraries first, then the settled decode cache â€” and the same promise: a synchronous lookup,
 * never a load. Returns null when nothing is resident; the caller keeps the abstract marker.
 */
export function residentAuthoredRecordForFile(file, options = {}) {
  if (typeof file !== 'string' || !file) return null;
  const resolved = options.renderer && resolvedLibraryByRenderer.get(options.renderer);
  if (resolved instanceof Map) {
    for (const library of resolved.values()) {
      if (!(library instanceof Map)) continue;
      for (const records of library.values()) {
        const record = (records || []).find(
          (candidate) => recordUrlEndsWith(candidate, file, options.renderer));
        if (record) return record;
      }
    }
  }
  const decoded = peekSettledAuthoredRecords(options.renderer);
  return decoded.find((candidate) => (
    recordIsResident(candidate, options.renderer)
      && typeof candidate.url === 'string'
      && normalizePartUrl(candidate.url).endsWith(file)
  )) || null;
}

/**
 * Statuses a still-mounted boundary may recover from. The prior admission was aborted by its
 * owner's lifecycle â€” entity torn down under a kept-GPU recook, a queued job cancelled, an
 * orphaned swap â€” which says nothing about the content. Terminal content verdicts
 * ('unavailable', 'fallback-after-error', 'procedural-settled', same-semantic fallbacks) stay
 * out: re-requesting those would spin the queue on a real failure.
 */
const READMISSION_STATUSES = new Set([
  'missing',
  'awaiting-authored-admission',
  'cancelled-before-load',
  'orphaned-before-swap',
  'orphaned-after-pipeline-compile',
]);

export function authoredReadmissionStatus(status) {
  return READMISSION_STATUSES.has(status == null ? 'missing' : status);
}

// Statuses enqueueBoundaryUpgrade returns synchronously before a job exists. A refusal leaves
// the boundary stamped 'loading' with a settled promise â€” 'loading' is outside
// READMISSION_STATUSES, so every later request would short-circuit on the dead promise forever
// and the boundary renders its stand-in for the rest of its mounted life. Every wrap restores
// on the full set so the ordinary re-request paths (approach trigger, post-run sector return,
// markAuthoredBoundaryForReadmission) can try again.
const PRE_JOB_REFUSAL_STATUSES = new Set([
  'invalid-upgrade-request',
  'cancelled-before-queue',
  'deferred-arena-dressing',
  'regrade-evict-cooloff',
]);

// Non-counting refusals persist while their class is live (a detached boundary, a survival
// defer, a malformed request): a synchronously re-armed on-glass trigger reposts every
// rendered frame for the whole window â€” a 60 Hz ping-pong of guaranteed-refused enqueues.
// Counting refusals already pace themselves through the repost cap, so only they re-arm
// immediately; the rest poll again at this interval while their class may have cleared
// (re-mount, run end) without a repost per frame.
const REFUSAL_TRIGGER_REARM_DELAY_MS = 1000;
// Paced classes are the on-glass ones â€” an armed trigger reposts every rendered frame,
// and these refusals can re-occur while their class is live, so the pace breaks a 60 Hz
// ping-pong of guaranteed-refused enqueues. 'cancelled-before-queue' arms immediately:
// its boundary is detached, so the trigger provably cannot fire until a fresh mount â€”
// delaying the arm just postpones a legit re-mount repost up to the delay.
const REFUSAL_TRIGGER_PACED_STATUSES = new Set([
  'deferred-arena-dressing',
  'invalid-upgrade-request',
  // A sustained marginal graze reposts guaranteed-refused enqueues every rendered
  // frame: the repost never lands in the domain the repost cap counts, so this
  // pace is the only break on the ping-pong.
  'regrade-evict-cooloff',
]);
// One shared wake-up serves every paced re-arm. A Crucible arena refuses hundreds of boundary
// upgrades in the same tick ('deferred-arena-dressing'), and the old one-timer-plus-one-document-
// listener per refusal made addEventListener alone cost ~2 s of a 5 s loading freeze (every add scans
// the existing list for a duplicate, so adding N distinct listeners is O(N^2)). Semantics are unchanged:
// each arm() runs once, no earlier than REFUSAL_TRIGGER_REARM_DELAY_MS after its refusal - from the
// timer, or from the first visibility return after the delay when a hidden tab throttled the timer.
const pendingRearms = [];
let rearmTimer = null;
let rearmVisibilityHooked = false;

function runDueRearms() {
  if (rearmTimer !== null) { clearTimeout(rearmTimer); rearmTimer = null; }
  const now = monotonicNow();
  const due = [];
  let nextDue = Infinity;
  for (let i = 0; i < pendingRearms.length; i += 1) {
    const entry = pendingRearms[i];
    if (entry.dueAt <= now) due.push(entry);
    else if (entry.dueAt < nextDue) nextDue = entry.dueAt;
  }
  if (due.length) {
    const keep = pendingRearms.filter((entry) => entry.dueAt > now);
    pendingRearms.length = 0;
    for (const entry of keep) pendingRearms.push(entry);
  }
  if (pendingRearms.length && Number.isFinite(nextDue)) {
    rearmTimer = setTimeout(runDueRearms, Math.max(1, nextDue - now));
    if (rearmTimer && typeof rearmTimer.unref === 'function') rearmTimer.unref();
  }
  for (const entry of due) {
    try { entry.arm(); } catch (error) { console.error('[partsLibrary] refusal re-arm failed:', error); }
  }
}

function scheduleRefusalTriggerRearm(status, arm) {
  if (!REFUSAL_TRIGGER_PACED_STATUSES.has(status)) { arm(); return; }
  pendingRearms.push({ dueAt: monotonicNow() + REFUSAL_TRIGGER_REARM_DELAY_MS, arm });
  if (rearmTimer === null) {
    rearmTimer = setTimeout(runDueRearms, REFUSAL_TRIGGER_REARM_DELAY_MS);
    if (rearmTimer && typeof rearmTimer.unref === 'function') rearmTimer.unref();
  }
  // A hidden tab throttles the 1s timeout into minutes - the defer outlives its class
  // entirely. Re-arm on the visibility return once the delay has elapsed instead.
  const doc = typeof document !== 'undefined' ? document : null;
  if (!rearmVisibilityHooked && doc && typeof doc.addEventListener === 'function') {
    rearmVisibilityHooked = true;
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') runDueRearms(); });
  }
}

function restoreBoundaryAfterPreJobRefusal(boundary, status) {
  delete boundary.userData.authoredUpgradePromise;
  if (boundary.userData.authoredAssetState === 'loading') {
    boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  }
  if (status === 'regrade-evict-cooloff') {
    boundary.userData.regradeRestoreCount = (boundary.userData.regradeRestoreCount | 0) + 1;
    boundary.userData.regradeRestoreLastAt = monotonicNow();
  }
  boundary.userData.authoredReadmissionReason = status === 'cancelled-before-queue'
    ? 'cancelled-before-queue-detached'
    : status;
}

/**
 * The entity a kept boundary is currently bound to. `_bindPresentationMesh` stamps
 * `presentationEntityId` at every reattach, so after a save restore the boundary can resolve
 * its live owner instead of the object captured when the boundary was built â€” restore reuses
 * the mesh but replaces the entity record, and a stale capture would be born dead
 * (`entity.alive === false`) and abort every re-admission at its first owner check.
 */
export function boundaryLiveEntity(boundary, fallback) {
  const live = authoredRuntimeState(boundary);
  const id = boundary && boundary.userData && boundary.userData.presentationEntityId;
  const actor = representativeActorForId(live, id);
  const resolved = actor || (id != null && live && live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(id)
    : null);
  const data = boundary && boundary.userData;
  // A recycled id is not a reattached owner. Only the renderer's explicit bind
  // may move this boundary to a new life (including a verified semantic restore).
  const sameType = data?.presentationEntityType == null
    || resolved?.type === data.presentationEntityType;
  const sameLife = data?.presentationOccupantGeneration == null
    || resolved?.occupantGeneration == null
    || resolved.occupantGeneration === data.presentationOccupantGeneration;
  return resolved && resolved.alive !== false && sameType && sameLife ? resolved : fallback;
}

/** True when the admission's residency owner is gone â€” the entity record died mid-admission. */
/**
 * A run is stale for terminal-verdict purposes when a newer admission owns the boundary epoch
 * (re-admission while this run parked) or its own job was stall-aborted. A stale run's async
 * continuation cannot be cancelled, so it keeps reaching fail/settle legs that predate the
 * commit-point guards â€” its 'unavailable'/'same-semantic-fallback'/'procedural-settled' writes
 * and readmission marks would stomp the live run's committed state or delete its publisher.
 * Cleanup legs and epoch-scoped residency releases stay ungated; only verdict writes consult
 * this. Compares the epoch minted for this run, never re-mints.
 */
export function staleAuthoredRunVerdict(boundary, options = {}) {
  const data = boundary && boundary.userData;
  if (!data) return true;
  const minted = options && options.admissionEpoch;
  if (minted != null && data.admissionEpoch != null && data.admissionEpoch !== minted) return true;
  if (typeof (options && options.isAbortedStalledAdmission) === 'function'
      && options.isAbortedStalledAdmission()) return true;
  return false;
}

export function admissionOwnerInactive(options, entity, error = null) {
  const isActive = options && options.isResidencyOwnerActive;
  if (typeof isActive === 'function') {
    let active;
    try { active = isActive(); } catch { active = undefined; }
    if (active === false) return true;
  }
  if (entity && entity.alive === false) return true;
  // A "must be retained before creating [a flight] instance" throw is the owner-inactive race one
  // step later: the package can only lose its boundary-owner retain â€” and become sweepable â€” when
  // the admission's residency context ended between library load and instancing (same
  // classification the whole-ship LOD demotion catch already applies, ~6160).
  return !!(error && /owner became inactive|must be retained before creating/i.test(String(error.message || error)));
}

/**
 * Reset an owner-orphaned boundary to a requestable state. Only valid while the boundary is
 * still mounted: a kept-GPU recook leaves `boundary.parent` set while the restore swaps the
 * entity graph underneath the in-flight admission. Clearing the settled promise is required â€”
 * `requestAuthoredUpgrade` returns it verbatim and would never start the replacement job.
 */
export function markAuthoredBoundaryForReadmission(boundary, reason) {
  if (!boundary || !boundary.userData) return false;
  boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  if (hasMountedAuthoredShip(boundary)) {
    boundary.userData.authoredPendingFallbackDrawn = true;
    boundary.userData.authoredVisualRoot = 'authored-root';
  } else {
    if (publishedShipSceneByBoundary.has(boundary)) delete boundary.userData.authoredPendingFallbackDrawn;
    boundary.userData.authoredVisualRoot = 'none-pending-admission';
  }
  boundary.userData.authoredReadmissionReason = reason || 'owner-inactive';
  delete boundary.userData.authoredUpgradePromise;
  // The orphaned job's publish hook survives its own settle â€” drop it too, or the abandoned
  // body's staged publish suppresses the replacement admission the re-request starts.
  delete boundary.userData.__publishPreparedAuthoredBoundary;
  // A lifecycle re-arm is a new admission episode: restore the retry budget the last one may
  // have spent, or a boundary that once exhausted its retries would strand 'unavailable' the
  // moment a post-restore admission failed. Only the poll's own re-arm keeps counting, so the
  // per-episode cap still bounds churn on a genuinely missing asset.
  if (reason !== 'transient-admission-retry') {
    delete boundary.userData.authoredAdmissionRetryCount;
    delete boundary.userData.authoredAdmissionNextRetryAt;
  }
  return true;
}

function hasMountedAuthoredShip(boundary) {
  const scene = publishedShipSceneByBoundary.get(boundary);
  const hull = boundary?.userData?.hull;
  return !!scene && !!hull && boundaryBelongsToScene(boundary, scene)
    && boundaryBelongsToEntityMesh(hull, boundary);
}

/**
 * Bounded retry for admission verdicts that published nothing drawable. A transient fetch or
 * decode failure otherwise blanks its owner for the whole session: the asset task is cached
 * resolved-null and 'unavailable'/'fallback-after-error' sit outside READMISSION_STATUSES by
 * design. Retry is bounded (attempt cap + exponential backoff) and only applies while the
 * boundary still shows nothing â€” statuses whose procedural body is on screen stay terminal so
 * a late re-admission never pops a second identity over a readable hull.
 */
export const AUTHORED_ADMISSION_RETRY_MAX = 4;
export const AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS = 2500;

function authoredAdmissionRetryNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function authoredAdmissionRetriableStatus(status) {
  return status === 'unavailable' || status === 'fallback-after-error';
}

export function retryFailedAuthoredAdmission(boundary, nowMs) {
  const data = boundary && boundary.userData;
  if (!data || !authoredAdmissionRetriableStatus(data.authoredAssetState)) return false;
  // A retained readable fallback is a real visual; only still-invisible roots retry.
  if (data.authoredReadableFallbackRetained === true) return false;
  const attempts = data.authoredAdmissionRetryCount || 0;
  if (attempts >= AUTHORED_ADMISSION_RETRY_MAX) return false;
  // Callers without a clock (the swarm warm re-kick paths) used to read 0 here: the backoff
  // stamp then landed near t=0 and the next residency-poll call, which passes performance.now(),
  // was always past it â€” so all retries fired back to back (~0.3 s cycles of
  // awaiting/loading/unavailable on glass, swarm seed 4242). Read one shared monotonic clock.
  const now = Number.isFinite(nowMs) ? nowMs : authoredAdmissionRetryNow();
  const nextAt = data.authoredAdmissionNextRetryAt;
  if (Number.isFinite(nextAt) && now < nextAt) return false;
  data.authoredAdmissionRetryCount = attempts + 1;
  data.authoredAdmissionNextRetryAt = now + AUTHORED_ADMISSION_RETRY_BASE_DELAY_MS * (2 ** attempts);
  return markAuthoredBoundaryForReadmission(boundary, 'transient-admission-retry');
}

/**
 * Wrap a ship admission substrate in the authored-asset boundary. Pending authored assets stay
 * invisible; the renderer requests admission as soon as the stable boundary joins the scene.
 */
export function wrapShipWithAuthoredParts(entity, fallbackRoot, options = {}) {
  if (!fallbackRoot || !fallbackRoot.isObject3D || !entity || entity.type !== 'ship') return fallbackRoot;
  // Preview callers use this wrapper directly. Preserve the same articulated identity as
  // the live factory and never queue a generic capital hull over its procedural rig.
  if (ironKrakenProfileFor(entity)) {
    const character = fallbackRoot.userData?.ironKrakenRig ? fallbackRoot : createIronKrakenVisual(entity);
    if (character !== fallbackRoot) disposeDetachedObject(fallbackRoot);
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
    return character;
  }
  // Pipeline precompile entities are deliberately disposable procedural probes. Wrapping them would
  // turn shader warm-up into authored GLB residency demand for ships that may never enter the world.
  if (entity.data && entity.data.precompileProbe === true) return fallbackRoot;
  const releaseMode = isReleaseAssetMode(options);
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.pending);

  const boundary = new THREE.Group();
  boundary.name = `${fallbackRoot.name || 'Ship'}_AuthoredAssetBoundary`;
  // The procedural hull stays drawn for the whole admission window (wrap â†’ commit), same
  // contract as the place wrap: hiding it left only the abstract marker on the glass â€” "a
  // ship will be a box and then it'll be a ship". The fallback's programs are already
  // linked (it was the visible ship an instant ago) so drawing it submits no new work.
  // The commit swaps the fallback out and the fail path already re-shows it.
  let fallbackHasBody = false;
  fallbackRoot.traverse((object) => { if (object && object.isMesh) fallbackHasBody = true; });
  // requiredWholeShip is authored-or-nothing by contract: a procedural stand-in would publish
  // a non-authored identity for a body the rung declared must be authored-only (fail closed).
  const fallbackHidden = options.requiredWholeShip === true
    || requiresProductionWholeShipForEntity(entity);
  fallbackRoot.visible = fallbackHidden ? false : fallbackHasBody;
  if (fallbackRoot.visible) boundary.userData.authoredPendingFallbackDrawn = true;
  boundary.add(fallbackRoot);
  // A substrate carrying a resolving marker keeps exactly one drawable while admission is
  // pending â€” the marker is abstract by design, so this never publishes a substitute identity.
  // The per-frame visibility pass hides the marker again the moment the state is terminal.
  if (fallbackRoot.userData && fallbackRoot.userData.authoredResolvingMarker === true) {
    fallbackRoot.visible = true;
  }
  // The sim-side lock gate cannot see the scene; publish whether this hull carries a real
  // procedural body under the boundary. A resolving marker is explicitly not one â€” this is the
  // pending-window stamp only. syncResolvingMarker republishes it from the drawn truth once the
  // verdict is terminal: the ship's own stand-in hull counts as a real body, a mission-critical
  // required hull may still publish its procedural body, and a bare octahedron stays empty air.
  // A non-required hull's fallback stays drawn through failure, so its settled 'unavailable'
  // verdict leaves a visible ship that must stay lockable.
  entity.presentationFallbackVisible = fallbackRoot.visible === true
    && !(fallbackRoot.userData && fallbackRoot.userData.authoredResolvingMarker === true);

  // Preserve the public inspection surface used by diagnostics/checks while making lifecycle hooks
  // indirect through `active`, so the renderer never needs to know that a payload was replaced.
  Object.assign(boundary.userData, fallbackRoot.userData || {});
  // Per-root shadow bookkeeping is scoped to the subtree it was minted on â€”
  // copying it onto the boundary would let the wrong root answer the checked
  // sync's dirty/stamp/park reads and double-count the tally notes seam.
  delete boundary.userData.__spacefaceShadowCasterPolicyV1;
  delete boundary.userData.__spacefaceDepthStageSelfDirty;
  delete boundary.userData.sfDepthUndrawableCycles;
  delete boundary.userData.shadowMeshNotes;
  boundary.userData.kind = 'ship';
  boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  boundary.userData.authoredAssetMode = releaseMode ? 'release' : 'dev';
  boundary.userData.authoredAssetContractVersion = PART_LIBRARY_CONTRACT.version;
  boundary.userData.authoredSlots = {};
  boundary.userData.authoredReadableFallbackRetained = false;
  boundary.userData.authoredVisualRoot = 'none-pending-admission';
  boundary.userData.renderContract = {
    ...((fallbackRoot.userData && fallbackRoot.userData.renderContract) || {}),
    assetBoundary: 'GLTFKit v2 â€” resolve, prepare, admit',
    gracefulFallback: false,
  };

  let active = fallbackRoot;
  let hasCommittedAuthoredRoot = false;
  boundary.userData.updateDamageState = (liveEntity, now) => {
    const fn = active && active.userData && active.userData.updateDamageState;
    if (typeof fn === 'function') fn(liveEntity, now);
    if (active && active.userData) {
      boundary.userData.damageState = active.userData.damageState;
      boundary.userData.hullFrac = active.userData.hullFrac;
    }
  };
  boundary.userData.updateLod = (level) => {
    const fn = active && active.userData && active.userData.updateLod;
    if (typeof fn === 'function') fn(level);
  };
  // ANI-00: authored rigid-part motion follows the same forwarding grammar as damage/LOD â€”
  // the renderer calls this on the boundary; the live authored root owns the controller set.
  boundary.userData.updateAuthoredMotion = (liveEntity, simNow, a11y, state) => {
    const fn = active && active.userData && active.userData.updateAuthoredMotion;
    if (typeof fn === 'function') fn(liveEntity, simNow, a11y, state);
    const specialist = boundary.userData.swarmSpecialistVisual;
    if (specialist) {
      const status = boundary.userData.authoredAssetState;
      if ((status === 'authored' || status === 'authored-with-cleanup-error') && active?.parent === boundary) {
        boundary.userData.swarmVisualContentRoot = active;
        specialist.update(liveEntity, simNow);
      } else {
        boundary.userData.swarmVisualContentRoot = null;
        specialist.clear();
      }
    }
  };
  if (ceresWorkfleetRole(entity)) {
    boundary.userData.updateCeresPhysicalState = (liveEntity, a11y) =>
      active?.userData?.updateCeresPhysicalState?.(liveEntity, a11y);
  }
  syncActiveSurface(boundary, active);
  attachSwarmSpecialistVisual(boundary, entity);

  let trigger = firstRenderable(fallbackRoot);
  let previousBeforeRender = trigger && trigger.onBeforeRender;
  let armed = true;
  function authoredAssetTrigger(renderer, scene, ...rest) {
    if (typeof previousBeforeRender === 'function') previousBeforeRender.call(this, renderer, scene, ...rest);
    if (!shouldAutoTriggerAuthoredUpgrade(entity, scene)) return;
    // onBeforeRender only fires with the fallback root inside the presented frustum â€” the most
    // in-frame a pending boundary can be â€” so the upgrade posts at the visible decode class.
    startAuthoredUpgrade(renderer, scene, { admissionVisible: true });
  }
  const startAuthoredUpgrade = (renderer, scene, requestOptions = {}) => {
    const state = boundary.userData.authoredAssetState;
    const existing = boundary.userData.authoredUpgradePromise;
    // A settled promise from a lifecycle-aborted admission must not gate re-admission; only an
    // in-flight or completed request is honoured.
    if (existing && !authoredReadmissionStatus(state)) {
      if (requestOptions && requestOptions.admissionVisible === true) {
        regradeJoinedJobAdmissionVisible(
          upgradeQueueState(scene).byBoundary.get(boundary), { options: requestOptions });
      }
      return existing;
    }
    if (existing) delete boundary.userData.authoredUpgradePromise;
    if (!armed) {
      // One-shot disarm spent on an aborted admission re-arms for a still-mounted boundary.
      if (!authoredReadmissionStatus(state)) return null;
      armed = true;
    }
    if (!renderer || !scene) return;
    if (!boundaryBelongsToScene(boundary, scene)) {
      return Promise.resolve({ status: 'cancelled-before-queue' });
    }
    armed = false;
    if (trigger) trigger.onBeforeRender = previousBeforeRender;
    const runtime = authoredRuntimeFor(scene);
    if (runtime) authoredRuntimeByBoundary.set(boundary, runtime);
    else authoredRuntimeByBoundary.delete(boundary);
    const liveEntity = boundaryLiveEntity(boundary, entity);
    const upgradeOptions = {
      releaseMode,
      requiredWholeShip: options.requiredWholeShip === true
        || requiresProductionWholeShipForEntity(liveEntity),
      onSwap: options.onSwap,
      loadAuthoredPart: options.loadAuthoredPart,
      libraryScope: options.libraryScope,
      bootstrapPlan: options.bootstrapPlan,
      ...residencyOptionsForBoundary(liveEntity, boundary, renderer, scene),
      ...requestOptions,
    };
    if (foundryPreparationEntities.has(liveEntity)) upgradeOptions.prepareFoundryInstance = true;
    const preparedFoundryRoot = preparedFoundryFlightRoot(liveEntity, renderer, scene, upgradeOptions);
    if (!requestOptions.lodLevel && !upgradeOptions.bootstrapPlan && !upgradeOptions.forceWholeShipFile
        && upgradeOptions.deferBoundaryPublication !== true
        && !hasCommittedAuthoredRoot
        && !boundary.userData.wholeShipLodFamilyInstalled) {
      const level = initialWholeShipLodForBoundary(liveEntity, boundary);
      if (level !== 'lod0' && !preparedFoundryRoot) {
        upgradeOptions.lodLevel = level;
        upgradeOptions.initialLodFile = wholeShipLodFileForEntity(liveEntity, level, upgradeOptions);
        upgradeOptions.initialLodFingerprint = authoredCompositionFingerprintForEntity(liveEntity);
        upgradeOptions.deferPackagePoolActivation = true;
      }
    }
    if (preparedFoundryRoot) upgradeOptions.preparedFoundryRoot = true;
    boundary.userData.authoredAssetState = 'loading';
    boundary.userData.authoredUpgradeRequestedAt = Date.now();
    const completion = Promise.resolve(enqueueBoundaryUpgrade(scene, {
      // Two exemplar boundaries built from one spec share entity.id â€” without an explicit key the
      // second dedupes into the first's completion and its own compose never runs (the parked
      // 'loading' boundary that hung the opening cohort wait and left roster pool chunks cold).
      key: typeof requestOptions.upgradeJobKey === 'string' ? requestOptions.upgradeJobKey : undefined,
      boundary,
      // The interior root a commit should remove is whatever is live at request time â€” the
      // original procedural fallback on first admission, the previous authored/LOD root on a
      // readmission. Capturing the param `fallbackRoot` here kept the detached substrate tree
      // pinned by this boundary's requestAuthoredUpgrade closure for the boundary's whole life.
      fallbackRoot: active,
      entity: liveEntity,
      renderer,
      scene,
      options: upgradeOptions,
      setActive: (next) => {
        active = next;
        syncActiveSurface(boundary, active);
        if (next !== fallbackRoot) {
          hasCommittedAuthoredRoot = true;
          // Commit detached the procedural substrate â€” drop the references that would otherwise
          // keep that island reachable through the retained request/update/LOD closures, and let
          // `fallbackRoot` track the live interior root a later commit should remove.
          trigger = null;
          previousBeforeRender = null;
          fallbackRoot = next;
        }
      },
    })).then((result) => {
      // Any pre-job refusal is the same armed-but-refused outcome the cancel path
      // restores: enqueue declined before a job existed, leaving 'loading' + a settled
      // promise that would pin every future request at the existing short-circuit.
      // Restore the armed state so the approach trigger and the post-run sector return
      // re-request it.
      if (result && PRE_JOB_REFUSAL_STATUSES.has(result.status)) {
        restoreBoundaryAfterPreJobRefusal(boundary, result.status);
        armed = true;
        if (trigger) scheduleRefusalTriggerRearm(result.status, () => {
          if (trigger) trigger.onBeforeRender = authoredAssetTrigger;
        });
      }
      return result;
    });
    boundary.userData.authoredUpgradePromise = completion;
    return completion;
  };
  boundary.userData.requestAuthoredUpgrade = startAuthoredUpgrade;
  if (trigger) trigger.onBeforeRender = authoredAssetTrigger;

  return boundary;
}

export function buildAuthoredPlaceProp(entity, options = {}) {
  const placeFile = placeFileForEntity(entity);
  if (!placeFile) {
    const data = entity && entity.data || {};
    // Procedural-only place families have no registered GLB by design; the fallback
    // builder owns their geometry, so return it directly instead of an empty admit.
    const pid = String(data.placeId || '');
    if (pid.startsWith('alien_growth_') || pid.startsWith('machine_')) {
      return buildFallbackPlaceProp(entity);
    }
    return null;
  }
  const fallbackRoot = options.fallbackRoot && options.fallbackRoot.isObject3D
    ? options.fallbackRoot
    : buildFallbackPlaceProp(entity, placeFile);
  return wrapPlacePropWithAuthoredPart(entity, fallbackRoot, placeFile, options);
}

/**
 * Exact PQ-019 cargo-pod presentation boundary. The simulation entity remains a `payload`; this
 * wrapper only owns admission of the already-released pod visual and never publishes the generic
 * cylinder while that exact identity is pending or unavailable.
 */
export function buildAuthoredCargoCapsule(entity, options = {}) {
  if (!hasExplicitAuthoredPayloadPresentation(entity)) return null;
  const fallbackRoot = options.fallbackRoot;
  if (!fallbackRoot || !fallbackRoot.isObject3D) return null;

  const releaseMode = isReleaseAssetMode(options);
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.pending);

  const boundary = new THREE.Group();
  boundary.name = `${entity.data.payloadStableId || entity.id || 'cargo_capsule'}_AuthoredPayloadBoundary`;
  fallbackRoot.visible = false;
  boundary.add(fallbackRoot);
  boundary.userData.kind = entity.type;
  boundary.userData.interactionKind = entity.type;
  boundary.userData.authoredPayloadAssetId = entity.data.authoredPayloadAssetId;
  boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  boundary.userData.authoredAssetMode = releaseMode ? 'release' : 'dev';
  boundary.userData.authoredVisualRoot = 'none-pending-admission';
  boundary.userData.authoredParts = [];
  boundary.userData.authoredSlots = {};
  boundary.userData.renderContract = {
    version: 1,
    assetBoundary: 'exact authored PQ-019 cargo capsule',
    gracefulFallback: false,
    coordinateSystem: '+X forward, +Y up, +Z starboard; metres',
  };
  // Same resolving-marker contract as pending ships and stations: an exact-identity payload
  // keeps the abstract affordance on the glass while admission runs instead of popping in.
  // Arm the committed-fit basis so a pending silhouette draws at the size it will commit:
  // the spindle mounts 1:1 (authored draw scale), capsule/pod fit their longest axis to
  // 2*targetRadius â€” matching authoredPayloadDrawScale exactly.
  const markerOptions = { standInFile: authoredPayloadFileForEntity(entity) };
  if (authoredPayloadIsSpindle(entity)) {
    // The spindle commits 1:1 in WU, so its drawn extents ARE the authored bounds â€” arm
    // the fit basis at the authored envelope (the census row is static data) instead of
    // falling through to the unarmed 3.4r marker, which drew ~3.5x oversized.
    const sp07Row = modelTruthRow(entity && entity.data && entity.data.authoredPayloadAssetId);
    const sp07Size = sp07Row && sp07Row.bounds && sp07Row.bounds.size;
    markerOptions.standInFitLength = (sp07Size && Number.isFinite(Number(sp07Size[0])))
      ? Math.max(Number(sp07Size[0]), Number(sp07Size[1]) || 0, Number(sp07Size[2]) || 0)
      : 2 * Math.max(1, Number(entity && entity.radius) || 3);
  } else {
    markerOptions.standInFitLength = 2 * Math.max(1, Number(entity && entity.radius) || 3);
  }
  // The payload commit recenters the record bounds-center onto origin on all three axes â€”
  // the stand-in previews the same committed frame or the capsule's silhouette teleports.
  markerOptions.standInRecenter = 'xyz';
  installBoundaryResolvingMarker(boundary, entity, markerOptions);

  let activeRoot = fallbackRoot;
  // Epoch guard mirroring installPreparedBoundaryPublisher: a deferred swap armed by
  // admission run A must refuse to fire after a newer run re-minted the boundary's
  // epoch â€” grafting A's root under B's epoch would overlay stale geometry. The cell
  // re-stamps at request time: residencyOptionsForBoundary mints the boundary's new
  // epoch on the very upgrade request that arms this swap, so a live commit lands
  // under the newer token and only a superseded run is refused.
  let swapEpoch = boundary.userData.admissionEpoch;
  const setActiveRoot = (next) => {
    if (boundary.userData.admissionEpoch !== swapEpoch) {
      if (boundary.userData.__setActiveVisualRoot === setActiveRoot) {
        delete boundary.userData.__setActiveVisualRoot;
      }
      return;
    }
    activeRoot = next;
    boundary.userData.hull = next;
    boundary.userData.lod = next?.userData?.lod || null;
  };
  boundary.userData.__setActiveVisualRoot = setActiveRoot;
  boundary.userData.updateLod = (level) => {
    const update = activeRoot?.userData?.updateLod;
    if (typeof update === 'function') update(level);
  };
  boundary.userData.requestAuthoredUpgrade = (renderer, scene, requestOptions = {}) => {
    const state = boundary.userData.authoredAssetState;
    const existing = boundary.userData.authoredUpgradePromise;
    if (existing && !authoredReadmissionStatus(state)) {
      if (requestOptions && requestOptions.admissionVisible === true) {
        regradeJoinedJobAdmissionVisible(
          upgradeQueueState(scene).byBoundary.get(boundary), { options: requestOptions });
      }
      return existing;
    }
    if (existing) delete boundary.userData.authoredUpgradePromise;
    if (!renderer || !scene || authoredAdmissionStarted(state)) return false;
    const runtime = authoredRuntimeFor(scene);
    if (runtime) authoredRuntimeByBoundary.set(boundary, runtime);
    else authoredRuntimeByBoundary.delete(boundary);
    const liveEntity = boundaryLiveEntity(boundary, entity);
    boundary.userData.authoredAssetState = 'loading';
    const residency = residencyOptionsForBoundary(liveEntity, boundary, renderer, scene);
    swapEpoch = boundary.userData.admissionEpoch;
    const upgradeOptions = {
      releaseMode,
      loadAuthoredPart: options.loadAuthoredPart,
      onSwap: options.onSwap,
      ...residency,
      ...requestOptions,
    };
    const partRoot = releaseMode ? PART_RELEASE_ROOT : PART_ROOT;
    const completion = Promise.resolve(enqueueBoundaryUpgrade(scene, {
      key: `payload:${entity.data.payloadStableId || entity.id}`,
      boundary,
      entity: liveEntity,
      renderer,
      scene,
      assetUrls: [`${partRoot}${authoredPayloadFileForEntity(entity)}`],
      options: upgradeOptions,
      run: ({ options: admittedOptions }) => upgradeAuthoredCargoCapsuleBoundary(
        boundary,
        // Whatever interior root is live at request time is the one a commit removes â€” not the
        // original param, which would pin the detached substrate via this closure.
        activeRoot,
        liveEntity,
        renderer,
        scene,
        admittedOptions,
        setActiveRoot,
      ),
    })).then((result) => {
      // A pre-job refusal left 'loading' + a settled promise â€” restore so the boundary can be
      // re-requested instead of pinning its stand-in for the rest of its mounted life.
      if (result && PRE_JOB_REFUSAL_STATUSES.has(result.status)) {
        restoreBoundaryAfterPreJobRefusal(boundary, result.status);
      }
      return result;
    });
    boundary.userData.authoredUpgradePromise = completion;
    return completion;
  };

  return boundary;
}

/** Test/probe hook for the same exact payload upgrade used by the live render queue. */
export async function upgradeAuthoredCargoCapsuleBoundaryForProbe(
  boundary,
  fallbackRoot,
  entity,
  renderer,
  scene,
  options = {},
) {
  if (!boundary || !fallbackRoot || !entity || !renderer || !scene) return false;
  const setActiveRoot = typeof boundary.userData.__setActiveVisualRoot === 'function'
    ? boundary.userData.__setActiveVisualRoot
    : (next) => {
        boundary.userData.hull = next;
        boundary.userData.lod = next?.userData?.lod || null;
      };
  boundary.userData.authoredAssetState = 'loading';
  return upgradeAuthoredCargoCapsuleBoundary(
    boundary,
    fallbackRoot,
    entity,
    renderer,
    scene,
    options,
    setActiveRoot,
  );
}

async function upgradeAuthoredCargoCapsuleBoundary(
  boundary,
  fallbackRoot,
  entity,
  renderer,
  scene,
  options,
  setActiveRoot,
) {
  const releaseMode = isReleaseAssetMode(options);
  const partRoot = releaseMode ? PART_RELEASE_ROOT : PART_ROOT;
  const loadPart = typeof options.loadAuthoredPart === 'function'
    ? options.loadAuthoredPart
    : loadAuthoredPart;
  let record = null;
  try {
    record = await waitForAuthoredAdmission(loadPart(`${partRoot}${authoredPayloadFileForEntity(entity)}`, {
      renderer,
      slot: authoredPayloadSlotForEntity(entity),
      optional: true,
      admissionDeadline: true,
      admissionVisible: options.admissionVisible,
      residencyOwner: options.residencyOwner,
      residencyRole: options.residencyRole,
      sectorId: options.sectorId,
      isResidencyOwnerActive: options.isResidencyOwnerActive,
      signal: options.signal,
    }), options);
    assertQueuedAuthoredAdmissionActive(options, 'after-payload-load');
  } catch (error) {
    assertQueuedAuthoredAdmissionActive(options, 'after-payload-load-error');
    return failAuthoredCargoCapsuleAdmission(
      boundary,
      fallbackRoot,
      entity,
      renderer,
      'load-threw',
      error,
      options,
    );
  }
  if (!record) {
    return failAuthoredCargoCapsuleAdmission(
      boundary,
      fallbackRoot,
      entity,
      renderer,
      'load-unavailable',
      null,
      options,
    );
  }
  if (!boundary.parent) {
    releaseBoundaryResidency(renderer, boundary, 'payload-orphaned-before-swap', options.admissionEpoch);
    boundary.userData.authoredAssetState = 'orphaned-before-swap';
    return false;
  }

  let authored;
  const capsuleBuildTrace = { root: null };
  try {
    authored = await driveAuthoredBuildStepsAsync(
      buildAuthoredCargoCapsuleRootSteps(entity, record, scene, boundary, capsuleBuildTrace, {
        isolatePreparedBatchGeometry: options.deferBoundaryPublication === true,
      }),
      capsuleBuildTrace, entity, boundary, options,
    );
  } catch (error) {
    return failAuthoredCargoCapsuleAdmission(
      boundary,
      fallbackRoot,
      entity,
      renderer,
      'build-threw',
      error,
      options,
    );
  }
  if (!authored) {
    // Stale verdict mid-build â€” the driver already disposed the partial; the
    // newer admission owns the boundary now.
    releaseBoundaryResidency(renderer, boundary, 'capsule-build-aborted', options.admissionEpoch);
    return false;
  }
  // Post-build stale re-gate (same window the place/ship paths close): a
  // resolved prepared root arriving after the boundary re-epoched would
  // register onto the live run's ledger and leak its parked tree.
  if (staleAuthoredRunVerdict(boundary, options)) {
    disposeDetachedAuthoredCargoCapsule(authored.root, options.state);
    releaseBoundaryResidency(renderer, boundary, 'capsule-build-stale', options.admissionEpoch);
    return false;
  }
  registerPreparedAuthoredAdmission(scene, boundary, authored);
  let authoredDisposed = false;
  const disposePreparedCargoCapsule = async () => {
    if (authoredDisposed) return false;
    try {
      // Preparation owns a settlement verdict, not a fire-and-forget reclaim. Build the same
      // owner-local journal used by place admissions, then await every paced resource release
      // before the boundary's generic Object3D teardown can inspect the authored root.
      await collectPreparedPlaceCleanupResources(authored, options.state);
      await disposePreparedShipBoundaryResources(boundary, authored, options.admissionEpoch);
      authoredDisposed = true;
    } finally {
      // A disposal throw must not strand the registry entry â€” it pins the boundary and the
      // whole prepared tree as a strong key/value in sceneState.preparedAuthoredRoots.
      unregisterPreparedAuthoredAdmission(authored);
    }
    return true;
  };
  const installedPreparedDisposer = options.deferBoundaryPublication === true
    ? installPreparedBoundaryDisposer(boundary, disposePreparedCargoCapsule)
    : null;
  boundary.userData.authoredAssetState = 'compiling-pipelines';
  try {
    await prepareAuthoredVisualPipelines(authored.root, options);
  } catch (error) {
    await ((installedPreparedDisposer ? installedPreparedDisposer()
      : (isAuthoredAdmissionBoundaryCurrent(options) && disposePreparedAuthoredBoundary(boundary))
        || disposePreparedCargoCapsule())
      || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
    assertQueuedAuthoredAdmissionActive(options, 'after-payload-pipeline-error');
    return failAuthoredCargoCapsuleAdmission(
      boundary,
      fallbackRoot,
      entity,
      renderer,
      'pipeline-compile-failed',
      error,
      options,
    );
  }
  if (!boundary.parent) {
    await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedCargoCapsule()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
    releaseBoundaryResidency(renderer, boundary, 'payload-orphaned-after-pipeline-compile', options.admissionEpoch);
    boundary.userData.authoredAssetState = 'orphaned-after-pipeline-compile';
    return false;
  }
  try {
    const publicationWait = waitForOpeningGraphPublicationRelease(options);
    if (publicationWait) {
      boundary.userData.authoredPreparePhase = 'awaiting-publication';
      await waitForAuthoredAdmission(publicationWait, options);
    }
    assertQueuedAuthoredAdmissionActive(options, 'before-payload-publication');
  } catch (error) {
    await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedCargoCapsule()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
    throw error;
  }
  if (!boundary.parent) {
    await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedCargoCapsule()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
    releaseBoundaryResidency(renderer, boundary, 'payload-orphaned-before-publication', options.admissionEpoch);
    boundary.userData.authoredAssetState = 'orphaned-before-swap';
    return false;
  }
  // A stale run must not commit â€” the boundary re-admitted under a newer epoch while this
  // run parked (stall-abort readmission), the job was stall-aborted, or its owner died.
  // cancelQueuedJob/releaseBoundaryResidency are bookkeeping-only: this async run keeps
  // executing, and without the epoch check its commit would mount a second authored root
  // over the replacement's. The live epoch's commit owns the boundary; this run disposes
  // only what it prepared. Mirrors the ship guard in commitAuthoredBoundary.
  if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
        && boundary.userData.admissionEpoch !== options.admissionEpoch)
      || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
      || (entity && entity.alive === false)) {
    await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedCargoCapsule()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
    return false;
  }
  return commitAuthoredCargoCapsuleBoundary(
    boundary,
    fallbackRoot,
    authored,
    entity,
    setActiveRoot,
    options,
  );
}

function failAuthoredCargoCapsuleAdmission(
  boundary,
  fallbackRoot,
  entity,
  renderer,
  reason,
  error = null,
  options = null,
) {
  const admissionEpoch = options && options.admissionEpoch;
  // A stale run's failure is bookkeeping-only: the epoch-scoped release frees its own pins,
  // but no verdict write â€” a readmission mark would delete the live run's publisher, and an
  // 'unavailable'/visualRoot stamp would overwrite its committed state.
  if (staleAuthoredRunVerdict(boundary, options || {})) {
    releaseBoundaryResidency(renderer, boundary, `payload-${reason}`, admissionEpoch);
    return false;
  }
  // Owner-inactive readmission must be decided before the residency release: releasing a
  // still-mounted boundary marks it a dead owner forever and strands the re-admitted job.
  if (boundary.parent && admissionOwnerInactive(null, entity, error)) {
    markAuthoredBoundaryForReadmission(boundary, `payload-${reason}`);
    return false;
  }
  releaseBoundaryResidency(renderer, boundary, `payload-${reason}`, admissionEpoch);
  fallbackRoot.visible = false;
  boundary.userData.authoredAssetState = 'unavailable';
  boundary.userData.authoredVisualRoot = reason.includes('pipeline')
    ? 'none-pipeline-failed'
    : (reason.includes('build') ? 'none-build-failed' : 'none-load-failed');
  boundary.userData.authoredFailureReason = reason;
  if (error?.message) boundary.userData.authoredFailureMessage = error.message;
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
  return false;
}

async function commitAuthoredCargoCapsuleBoundary(
  boundary,
  fallbackRoot,
  authored,
  entity,
  setActiveRoot,
  options = {},
) {
  // The whole commit is one atomic span â€” debit the paced ledger for its real cost.
  let commitLegStarted = monotonicNow();
  detachBoundaryResolvingMarker(boundary);
  boundary.remove(fallbackRoot);
  boundary.add(authored.root);
  // The swap mutated the tree under no park key â€” a withheld/parked verdict
  // keyed on the fallback subtree stays stale until the recheck backstop
  // (~100-1000 syncs). Same convention as the LOD-family seams below.
  invalidateShadowCasterPolicy(boundary);
  unregisterPreparedAuthoredAdmission(authored);
  setActiveRoot(authored.root);
  carryAdmittedOnceStamp(authored.root, boundary);
  releaseDetachedCargoCapsuleSubstrate(fallbackRoot);
  boundary.userData.authoredVisualRoot = 'authored-root';
  boundary.userData.authoredParts = authored.authoredParts;
  boundary.userData.authoredSlots = authored.authoredSlots;
  boundary.userData.assetId = authored.root.userData.assetId;
  boundary.userData.renderContract = authored.root.userData.renderContract;
  boundary.userData.__socketCache = new Map();
  delete boundary.userData.requestAuthoredUpgrade;
  delete boundary.userData.__setActiveVisualRoot;
  // Graft and publication share the same ownership verdict. A yield here would
  // let a newer admission receive this old root's ready state and callbacks.
  // The resolving marker's envelope stamp only covers the marker's own drawn reach â€” copy the
  // authored capsule's measured bounds (place-commit precedent) or drop the stamp entirely so
  // cull grading no longer classifies the committed body at the marker envelope.
  if (authored.root.userData && authored.root.userData.visualBounds) {
    const measured = authored.root.userData.visualBounds;
    boundary.userData.visualBounds = { center: measured.center.slice(), size: measured.size.slice() };
  } else {
    delete boundary.userData.visualBounds;
  }
  const publish = () => {
    // Same residual-link guard as the ship commit: the exact-target prepare ran while this
    // root was detached, so pay any leftover variant here rather than in a presented pass.
    if (typeof options.touchAuthoredExactTarget === 'function') {
      try { options.touchAuthoredExactTarget(authored.root); }
      catch (error) {
        dedupWarn('partsLibrary:cargo-publish-touch', '[partsLibrary] cargo publish touch failed', entity && entity.id, error);
      }
    }
    boundary.userData.authoredAssetState = 'authored';
    // Provably-linked program set â€” same-family boundaries can now take the resident
    // fast lane instead of re-pacing the serial queue.
    noteCanonicalProgramsLinked(authored.root);
    // The first in-frame cull consult would otherwise pay Box3.setFromObject
    // O(subtree) inside syncEntityViews â€” stamp the envelope + motion pad
    // here, inside the paced commit tail, under the caller-visible key.
    primeDrawnCullStamps(boundary);
    if (typeof options.onSwap === 'function') {
      try { options.onSwap({ boundary, root: authored.root, authoredRoot: authored.root, entity, authoredParts: authored.authoredParts, fallback: fallbackRoot }); }
      catch (error) {
        dedupWarn('partsLibrary:cargo-swap-observer', '[partsLibrary] cargo swap observer failed', entity && entity.id, error);
      }
    }
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
    return true;
  };
  if (options.deferBoundaryPublication === true) {
    boundary.userData.authoredAssetState = 'authored-prepared';
    installPreparedBoundaryPublisher(boundary, publish);
  } else {
    publish();
  }
  notePacedFrameSpend(monotonicNow() - commitLegStarted);
  return true;
}

// Shared by the two authored-commit dispose loops (place + ship): each used to
// mint a private ledger, so K concurrent commits could each skip up to 2Ã— â€”
// N commits stacking NÃ—2 stale skips inside one saturated stretch. One counter
// ages all legs together; every productive slice resets it, same contract the
// paced drains carry.
let authoredDisposeLedgerSkips = 0;

// Place-fallback teardown + detach in one stepped unit: the drain drives the
// dispose slice first, then clears the children links â€” clearing first would
// leave the orphaned subtree unvisited and leak its owner-local GPU records.
function* detachedFallbackTeardownThenClearSteps(root, state = null) {
  yield* disposeDetachedPlaceFallbackSteps(root, state);
  try { root.clear(); } catch (_) { /* best effort â€” drain continues */ }
}

function disposeDetachedAuthoredCargoCapsule(root, state = null) {
  if (!root) return;
  // The authored-motion driver registers controllers under the entity id; a parked/admission-
  // failed tree must release them the same way the boundary teardown path does. Fenced like
  // the other detached teardown hooks â€” a throwing hook must not veto the dispose below.
  if (typeof root.userData?.detachAuthoredMotion === 'function') {
    try { root.userData.detachAuthoredMotion(state); }
    catch (error) { dedupWarn('teardown:authoredMotion', '[partsLibrary] authored-motion detach failed', error); }
  }
  // Authored compositions use cloned batch geometry plus materials marked by the shared-resource
  // policy. Reuse the established detached-place disposer so only owner-local GPU resources
  // retire â€” paced on the shared queue so an abandon inside a presented beat no longer pays
  // the whole traverse+dispose atomically.
  if (queuePacedDetachedTeardown(root, detachedFallbackTeardownThenClearSteps(root, state))) return;
  disposeDetachedPlaceFallback(root, state);
  root.clear();
}

function releaseDetachedCargoCapsuleSubstrate(root) {
  if (!root) return;
  // visualFactory payload geometry/materials are module-level caches shared by ordinary payloads.
  // Sever this one-shot Object3D graph without disposing those shared resources.
  root.traverse((object) => { object.castShadow = false; });
  root.clear();
  root.userData.authoredSubstrateReleased = true;
}

function buildAuthoredCargoCapsuleRoot(entity, record, scene, ownerBoundary) {
  const steps = buildAuthoredCargoCapsuleRootSteps(entity, record, scene, ownerBoundary);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Stepped twin of the build body â€” the whole commit used to be one atomic
// block (instantiatePart + staticBatch flush + canonicalize traverse +
// LOD/motion installs) inside the commit continuation. Yields between legs
// let the async driver pace the build across frames exactly like
// composedShipSteps; the sync twin above keeps single-pass semantics.
// `buildTrace.root` carries the partial out so an aborted run can dispose it.
function* buildAuthoredCargoCapsuleRootSteps(
  entity,
  record,
  scene,
  ownerBoundary,
  buildTrace = null,
  buildOptions = {},
) {
  const palette = paletteFor(entity);
  const root = new THREE.Group();
  root.name = `GLTFKit_${entity.data.payloadStableId || 'cargo_capsule'}`;
  root.userData.kind = entity.type;
  root.userData.interactionKind = entity.type;
  root.userData.authoredPayloadAssetId = entity.data.authoredPayloadAssetId;
  root.userData.assetId = record.assetId;
  if (buildTrace) buildTrace.root = root;

  const bindings = createBindings();
  const mutableMaterials = new Map();
  const staticBatches = createStaticBatchCollector(root, bindings);
  const boundsSize = Array.isArray(record.bounds?.size) ? record.bounds.size : [1, 1, 1];
  const authoredEnvelope = Math.max(1e-6, ...boundsSize.map((value) => Number(value) || 0));
  const targetRadius = Math.max(1, Number(entity.radius) || 3);
  // PQ-195.00: the spindle is authored 1:1 in WU to fill its own 16 WU body (draw-time
  // circumradius 15.02 WU, pinned by test/pq195-00-spindle-fork). The capsule's longest-axis fit
  // would scale it 32/27.8 = 1.15x and break that number at draw time; the capsule keeps the fit.
  const scale = authoredPayloadDrawScale(entity, targetRadius, authoredEnvelope);
  const authoredLength = Math.max(Number(boundsSize[0]) || authoredEnvelope, 1e-6);
  yield* instantiatePartSteps(record, root, {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    targetLength: authoredLength * scale,
    label: 'CargoCapsule',
  }, palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
  yield;
  yield* staticBatches.flushSteps();
  // The static-batch cache deliberately aliases immutable geometry between live consumers. A
  // deferred cargo admission, however, has a private cleanup journal that must be able to retire
  // its staged drawables without disposing the cache entry still available to another capsule.
  // Keep the cache alias for normal committed cargo, but give prepared cargo a private clone.
  const ownerLocalPreparedBatchGeometries = buildOptions.isolatePreparedBatchGeometry === true
    ? isolatePreparedCargoBatchGeometries(root)
    : EMPTY_ARRAY;
  yield;
  reconcileMaplessHullMaterialAliases(palette);
  yield* canonicalizeMaplessHullMaterials(root, palette);
  yield;
  installAuthoredLod(root, bindings, null, authoredLevels(record), true);
  yield;
  root.userData.updateLod('lod0');
  // Payload bodies that carry a sealed motion bank (e.g. the rigged cargo pod) get the
  // same per-frame/per-event driver as ships, so mining events reach their bound pivots.
  if (isBorrowedVoiceRing(entity) || isBorrowedVoiceRecorder(entity))
    root.userData.borrowedVoiceAuthoredSource = { assetId: record.assetId, file: record.url };
  if (isMothlightLamp(entity)) root.userData.mothlightAuthoredSource = {assetId:record.assetId,file:record.url};
  yield* attachAuthoredMotionDriverSteps(root, entity, bindings.authoredMotions);

  const center = Array.isArray(record.bounds?.center) ? record.bounds.center : [0, 0, 0];
  const sourceOrigin = isOrchardPod(entity) || isIlexVaultEntity(entity) || isKilnbackCask(entity) || isTowlineCleanupEntity(entity)
    || isBorrowedVoiceRing(entity) || isBorrowedVoiceRecorder(entity) || isMothlightLamp(entity);
  root.position.set(
    sourceOrigin ? 0 : -(Number(center[0]) || 0) * scale,
    sourceOrigin ? 0 : -(Number(center[1]) || 0) * scale,
    sourceOrigin ? 0 : -(Number(center[2]) || 0) * scale,
  );
  root.userData.authoredWorldScale = scale;
  root.userData.collisionEnvelopeRadius = targetRadius;
  root.userData.visualBounds = {
    // Committed frame: the recenter above lands authored bounds-center at origin â€” stamping
    // the authored center would mis-describe the drawn body to every cull/stamp consumer.
    center: sourceOrigin ? [...center] : [0, 0, 0],
    size: boundsSize.map((value) => (Number(value) || 0) * scale),
  };
  // PQ-195.00: the slot follows the entity's authored body â€” `place` for the spindle, `pod`
  // for the capsule â€” so slot-keyed consumers (loader cache, authoredSlots audits) see one truth.
  const authoredSlot = authoredPayloadSlotForEntity(entity);
  const authoredSlotMap = { [authoredSlot]: [record.url] };
  root.userData.renderContract = {
    version: 1,
    coordinateSystem: '+X forward, +Y up, +Z starboard; authored payload centered on physics origin',
    authoredParts: [record.url],
    authoredSlots: authoredSlotMap,
    collisionEnvelope: isOrchardPod(entity)
      ? 'authored source origin and scale1; exact source convex body owns contacts'
      : authoredPayloadIsSpindle(entity)
      ? 'authored 1:1 in WU; spindle circumradius fills the 16 WU body'
      : 'longest authored axis equals payload diameter',
    gracefulFallback: false,
  };
  return {
    root,
    authoredParts: [record.url],
    authoredSlots: authoredSlotMap,
    ownerLocalGeometries: ownerLocalPreparedBatchGeometries,
  };
}

function isolatePreparedCargoBatchGeometries(root) {
  const ownerLocalGeometries = [];
  root?.traverse?.((object) => {
    if (!object?.isMesh || object.userData?.spacefaceStaticBatch !== true) return;
    const sharedGeometry = object.geometry;
    if (!sharedGeometry || sharedGeometry.userData?.spacefaceSharedAsset !== true
        || typeof sharedGeometry.clone !== 'function') return;
    const ownerGeometry = sharedGeometry.clone();
    ownerGeometry.userData = { ...(ownerGeometry.userData || {}) };
    delete ownerGeometry.userData.spacefaceSharedAsset;
    releaseStaticBatchGeometryForObject(object);
    object.geometry = ownerGeometry;
    ownerLocalGeometries.push(ownerGeometry);
  });
  return ownerLocalGeometries;
}

export function buildAuthoredStationArchetype(entity, options = {}) {
  if (!entity || entity.type !== 'station') return null;
  const placeFile = placeFileForEntity(entity);
  if (!placeFile) {
    // PQ-193.12: fail closed. A station with no resolvable authored archetype publishes nothing â€”
    // the procedural fat-cylinder-plus-hoops body is a defect, not a style, and must never reach
    // the glass as a silent substitute for a designed station.
    const data = entity.data || {};
    throw new Error(
      `[partsLibrary] station ${data.stationId || entity.id || 'unknown'} has no resolvable`
      + ` authored archetype (archetypeGlb=${data.archetypeGlb || 'none'},`
      + ` stationTypeId=${data.stationTypeId || 'none'}); procedural station fallback retired`,
    );
  }
  const placeId = placeFile.replace(/^places\//, '').replace(/\.glb$/, '');
  const loadEntity = {
    ...entity,
    data: {
      ...(entity.data || {}),
      placeId,
      placeTargetRadius: stationArchetypeTargetRadius(entity),
    },
  };
  const fallbackRoot = buildFallbackStationArchetype(loadEntity, placeFile);
  return wrapStationArchetypeWithAuthoredPart(loadEntity, fallbackRoot, placeFile, {
    ...options,
    liveEntity: entity,
  });
}

export function resolvePlaceFileForEntity(entity) {
  const evidence = lastShiftPackagedFile(entity);
  if (evidence) return evidence;
  return placeFileForEntity(entity);
}

/** Test/probe hook: run the same async GLB swap used at runtime for place/station boundaries. */
export async function upgradeAuthoredPlaceBoundaryForProbe(boundary, fallbackRoot, entity, placeFile, renderer, scene, options = {}) {
  if (!boundary || !fallbackRoot || !entity || !placeFile || !renderer || !scene) return false;
  const placementEntity = boundary.userData && Number.isFinite(Number(boundary.userData.placeTargetRadius))
    ? {
        ...entity,
        data: {
          ...(entity.data || {}),
          placeTargetRadius: Number(boundary.userData.placeTargetRadius),
        },
      }
    : entity;
  const publishActive = typeof boundary.userData.__setActiveVisualRoot === 'function'
    ? boundary.userData.__setActiveVisualRoot
    : (next) => { boundary.userData.hull = next; };
  return upgradePlaceBoundary(boundary, fallbackRoot, placementEntity, placeFile, renderer, scene, {
    ...options,
    admissionEntity: entity,
  }, (next) => {
    publishActive(next);
  });
}

export const STATION_ARCHETYPE_PLACE_IDS = Object.freeze(
  STATION_ARCHETYPE_FILES.map((file) => file.replace(/^places\//, '').replace(/\.glb$/, '')),
);

function stationArchetypeTargetRadius(entity) {
  const raw = declaredPlaceTargetRadius(entity);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return stationVisualRadius(entity);
}

function stationVisualRadius(entity) {
  const data = entity && entity.data || {};
  for (const value of [data.visualRadius, data.dockRadius, data.stationRadius, entity && entity.radius]) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return Math.max(40, n);
  }
  return 72;
}

function buildFallbackStationArchetype(entity, placeFile) {
  const data = entity && entity.data || {};
  const placeId = data.placeId || placeFile.replace(/^places\//, '').replace(/\.glb$/, '');
  const radius = stationVisualRadius(entity);
  const group = new THREE.Group();
  group.name = `SF_StationArchetypeFallback_${placeId}`;
  group.userData.kind = 'station';
  group.userData.placeId = placeId;
  group.userData.archetypeGlb = data.archetypeGlb || placeId;
  group.userData.visualRadius = radius;
  group.userData.renderContract = {
    assetBoundary: 'GLTFKit v1 â€” station archetype procedural fallback',
    gracefulFallback: true,
  };
  const color = fallbackPlaceColor(placeId, data.paletteClass);
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.68,
    metalness: 0.35,
    emissive: new THREE.Color(color).multiplyScalar(0.18),
    emissiveIntensity: 0.2,
  });
  // Graceful-fallback stations are still player-visible when an archetype GLB fails to load.
  // Keep them in the global Lacquer & Starlight light language instead of flat physical shading.
  installIllustratedSurface(material);
  const core = new THREE.Mesh(getFallbackStationCoreGeometry(), material);
  core.name = `SF_StationArchetypeFallback_${placeId}_Core`;
  core.scale.set(radius * 0.75, radius * 0.55, radius * 0.75);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  const ring = new THREE.Mesh(getFallbackStationRingGeometry(), material);
  ring.name = `SF_StationArchetypeFallback_${placeId}_Ring`;
  ring.rotation.x = Math.PI / 2;
  ring.scale.setScalar(radius);
  ring.castShadow = true;
  ring.receiveShadow = true;
  group.add(ring);

  for (let i = 0; i < 4; i++) {
    const spar = new THREE.Mesh(getFallbackStationSparGeometry(), material);
    const a = i * Math.PI / 2;
    spar.name = `SF_StationArchetypeFallback_${placeId}_DockSpar_${i}`;
    spar.position.set(Math.cos(a) * radius * 0.45, 0, Math.sin(a) * radius * 0.45);
    spar.rotation.y = -a;
    spar.scale.set(radius, radius, radius);
    spar.castShadow = true;
    spar.receiveShadow = true;
    group.add(spar);
  }
  return group;
}

function wrapStationArchetypeWithAuthoredPart(entity, fallbackRoot, placeFile, options = {}) {
  if (!fallbackRoot || !fallbackRoot.isObject3D || !entity || entity.type !== 'station' || !placeFile) return fallbackRoot;
  const releaseMode = isReleaseAssetMode(options);
  setPresentationAdmission(options.liveEntity || entity, PRESENTATION_ADMISSION.pending);
  const placeId = placeFile.replace(/^places\//, '').replace(/\.glb$/, '');

  const boundary = new THREE.Group();
  boundary.name = `${fallbackRoot.name || 'StationArchetype'}_AuthoredAssetBoundary`;
  fallbackRoot.visible = false;
  boundary.add(fallbackRoot);
  Object.assign(boundary.userData, fallbackRoot.userData || {});
  // Same per-root shadow bookkeeping strip as the ship boundary above.
  delete boundary.userData.__spacefaceShadowCasterPolicyV1;
  delete boundary.userData.__spacefaceDepthStageSelfDirty;
  delete boundary.userData.sfDepthUndrawableCycles;
  delete boundary.userData.shadowMeshNotes;
  boundary.userData.kind = 'station';
  boundary.userData.placeId = placeId;
  boundary.userData.archetypeGlb = entity.data && entity.data.archetypeGlb || placeId;
  boundary.userData.placeTargetRadius = Number.isFinite(declaredPlaceTargetRadius(entity))
    ? declaredPlaceTargetRadius(entity)
    : null;
  boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  boundary.userData.authoredAssetMode = releaseMode ? 'release' : 'dev';
  boundary.userData.authoredAssetContractVersion = PART_LIBRARY_CONTRACT.version;
  boundary.userData.authoredSlots = {};
  boundary.userData.authoredReadableFallbackRetained = false;
  boundary.userData.authoredVisualRoot = 'none-pending-admission';
  boundary.userData.renderContract = {
    ...((fallbackRoot.userData && fallbackRoot.userData.renderContract) || {}),
    assetBoundary: 'GLTFKit v1 â€” authored station archetype',
    gracefulFallback: false,
  };
  stampPendingPlaceVisualBounds(boundary, entity, placeFile);
  // Authored-or-nothing stations must never show the procedural body, but an invisible seat
  // pops in at commit whenever admission outlasts the runway â€” the same abstract marker
  // contract pending ships get (no substitute identity; the per-frame sync drives it off
  // authoredAssetState). The commit recenters the authored bounds-center onto X,Z origin
  // (centerAuthoredPlaceRoot) and may yaw the approach channel â€” the stand-in previews the
  // same committed frame or the silhouette teleports at commit.
  installBoundaryResolvingMarker(boundary, entity, {
    standInFile: placeFile,
    standInRecenter: 'xz',
    standInYawDeg: authoredApproachYawDegFor(entity, boundary.userData.placeId || placeFileStem(placeFile)),
  });

  let activeRoot = fallbackRoot;
  // Same epoch guard as installPreparedBoundaryPublisher: a swap armed under a
  // superseded admission epoch must self-clear instead of grafting stale geometry.
  // Re-stamped at request time â€” residencyOptionsForBoundary mints the epoch the
  // armed commit will land under.
  let swapEpoch = boundary.userData.admissionEpoch;
  const setActiveVisualRoot = (next) => {
    if (boundary.userData.admissionEpoch !== swapEpoch) {
      if (boundary.userData.__setActiveVisualRoot === setActiveVisualRoot) {
        delete boundary.userData.__setActiveVisualRoot;
      }
      return;
    }
    if (!next || !next.isObject3D) return;
    activeRoot = next;
    boundary.userData.hull = next;
    const level = boundary.userData.lod && boundary.userData.lod.level || 'lod0';
    if (typeof next.userData?.updateLod === 'function') next.userData.updateLod(level);
  };
  boundary.userData.hull = fallbackRoot;
  boundary.userData.__setActiveVisualRoot = setActiveVisualRoot;
  boundary.userData.updateLod = (level) => {
    if (typeof activeRoot?.userData?.updateLod === 'function') activeRoot.userData.updateLod(level);
  };
  boundary.userData.updateAuthoredMotion = (liveEntity, simNow, a11y, state) => {
    const fn = activeRoot?.userData?.updateAuthoredMotion;
    if (typeof fn === 'function') fn(liveEntity, simNow, a11y, state);
  };
  const trigger = firstRenderable(fallbackRoot);
  let armed = true;
  const previousBeforeRender = trigger && trigger.onBeforeRender;
  function authoredStationTrigger(renderer, scene, ...rest) {
    if (typeof previousBeforeRender === 'function') previousBeforeRender.call(this, renderer, scene, ...rest);
    if (!armed) return;
    if (!shouldAutoTriggerAuthoredUpgrade(options.liveEntity || entity, scene)) return;
    armed = false;
    trigger.onBeforeRender = previousBeforeRender;
    // onBeforeRender only fires with the fallback root inside the presented frustum â€” the most
    // in-frame a pending boundary can be â€” so the upgrade posts at the visible decode class.
    startAuthoredUpgrade(renderer, scene, { admissionVisible: true });
  }
  const startAuthoredUpgrade = (renderer, scene, requestOptions = {}) => {
    const state = boundary.userData.authoredAssetState;
    const existing = boundary.userData.authoredUpgradePromise;
    if (existing && !authoredReadmissionStatus(state)) {
      if (requestOptions && requestOptions.admissionVisible === true) {
        const queue = upgradeQueueState(scene);
        const job = queue.byBoundary.get(boundary);
        regradeJoinedJobAdmissionVisible(job, { options: requestOptions });
        if (job?.lifecycle === 'queued' && boundPacketGate(job, authoredRuntimeState())) {
          scheduleNextUpgradeFrame(queue);
        }
      }
      return existing;
    }
    if (existing) delete boundary.userData.authoredUpgradePromise;
    if (!renderer || !scene || authoredAdmissionStarted(state)) return null;
    const runtime = authoredRuntimeFor(scene);
    if (runtime) authoredRuntimeByBoundary.set(boundary, runtime);
    else authoredRuntimeByBoundary.delete(boundary);
    const liveEntity = boundaryLiveEntity(boundary, options.liveEntity || entity);
    boundary.userData.authoredAssetState = 'loading';
    const residency = residencyOptionsForBoundary(liveEntity, boundary, renderer, scene);
    swapEpoch = boundary.userData.admissionEpoch;
    const upgradeOptions = {
      releaseMode,
      loadAuthoredPart: options.loadAuthoredPart,
      admissionEntity: liveEntity,
      onSwap: options.onSwap,
      ...residency,
      ...requestOptions,
    };
    const completion = Promise.resolve(enqueueBoundaryUpgrade(scene, {
      boundary,
      entity: liveEntity,
      run: ({ options: admittedOptions }) => upgradePlaceBoundary(
        // Whatever interior root is live at request time is the one a commit removes â€” not the
        // original param, which would pin the detached substrate via this closure.
        boundary, activeRoot, liveEntity, placeFile, renderer, scene, admittedOptions, setActiveVisualRoot,
      ),
      renderer,
      options: upgradeOptions,
    })).then((result) => {
      // A pre-job refusal left 'loading' + a settled promise â€” restore + re-arm the on-glass
      // trigger so the boundary can be re-requested instead of pinning its stand-in.
      if (result && PRE_JOB_REFUSAL_STATUSES.has(result.status)) {
        restoreBoundaryAfterPreJobRefusal(boundary, result.status);
        armed = true;
        if (trigger) scheduleRefusalTriggerRearm(result.status, () => {
          if (trigger) trigger.onBeforeRender = authoredStationTrigger;
        });
      }
      return result;
    });
    boundary.userData.authoredUpgradePromise = completion;
    return completion;
  };
  boundary.userData.requestAuthoredUpgrade = startAuthoredUpgrade;

  if (trigger) {
    trigger.onBeforeRender = authoredStationTrigger;
  }

  const stationed = attachStationHlod(boundary, entity);
  // PQ-193.12: the boundary's only child at wrap time is the hidden diagnostic substrate, so a
  // static-batch pass here could only ever merge invisible placeholder meshes. That merge
  // fabricated a fresh non-shared BufferGeometry out of shared station primitives â€” geometry the
  // authored-commit cleanup then disposed, corrupting the shared fallback set every other station
  // still relies on for failure controls. The authored GLB root batches itself inside
  // buildPlacePropRoot when it arrives; the hidden substrate keeps its shared primitives intact.
  freezeStaticChildMatrices(stationed);
  // The boundary root's own pose arrives only via mount/seat/snapshot writers, which recompose
  // it through the matrixAutoUpdate === false dirty hook (PERF-59).
  freezeStaticTransformRootMarked(stationed);
  return stationed;
}

function wrapPlacePropWithAuthoredPart(entity, fallbackRoot, placeFile, options = {}) {
  const geologySkin = hasExplicitAuthoredGeologyPresentation(entity);
  if (!fallbackRoot || !fallbackRoot.isObject3D || !entity
      || (entity.type !== 'fx' && !geologySkin && !isCeresShipbreakSection(entity) && !isCeresWorkfleetPlace(entity) && !isLatchActor(entity) && !isTallyThreeAssessor(entity) && !isOrchardFrame(entity)) || !placeFile) return fallbackRoot;
  const releaseMode = isReleaseAssetMode(options);
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.pending);

  const boundary = new THREE.Group();
  boundary.name = `${fallbackRoot.name || 'PlaceProp'}_AuthoredAssetBoundary`;
  // A same-envelope procedural body must stay drawn for the whole admission window
  // (wrap â†’ commit): hiding it produced a guaranteed pop-in â€” nothing drew while the
  // job queued, decoded, composed, and compiled. That holds for geology skins AND for
  // fx dressing bodies (claim outposts, site relays, POI props), whose procedural body
  // is the same silhouette the entity drew before admission. The commit swaps the
  // fallback out and the fail path already re-shows it. Place props whose temporary is
  // an empty substrate keep it hidden â€” PIC-11 publishes no placeholder geometry for a
  // missing world-place prop, and an empty root is no stand-in anyway.
  let fallbackHasBody = false;
  fallbackRoot.traverse((object) => { if (object && object.isMesh) fallbackHasBody = true; });
  fallbackRoot.visible = geologySkin ? true : fallbackHasBody;
  if (fallbackHasBody || geologySkin) boundary.userData.authoredPendingFallbackDrawn = true;
  boundary.add(fallbackRoot);
  Object.assign(boundary.userData, fallbackRoot.userData || {});
  // Per-root shadow bookkeeping is scoped to the subtree it was minted on â€”
  // copying it onto the boundary would let the wrong root answer the checked
  // sync's dirty/stamp/park reads and double-count the tally notes seam.
  delete boundary.userData.__spacefaceShadowCasterPolicyV1;
  delete boundary.userData.__spacefaceDepthStageSelfDirty;
  delete boundary.userData.sfDepthUndrawableCycles;
  delete boundary.userData.shadowMeshNotes;
  // The matching procedural geology body stays local to the boundary as the visible stand-in
  // during admission and the emergency fallback afterwards. Never expose its common-rock leaf
  // through the stable boundary: the renderer's asteroid InstancedMesh pool would otherwise
  // submit that leaf during admission and retain a detached ghost after the authored commit.
  // One representative authored rock per field deliberately keeps this fallback local so the
  // boundary has exactly one presentation authority at every lifecycle stage.
  if (geologySkin) delete boundary.userData.asteroidInstanceBody;
  boundary.userData.kind = 'place';
  boundary.userData.placeId = entity.data && entity.data.placeId || placeFile.replace(/^places\//, '').replace(/\.glb$/, '');
  // POI places carry declared authored draw size in data.placeTargetRadius â€” the compose draws
  // the envelope at ~2x it (resolvePlaceDrawScale's poi targetScale), so it is a tight upper
  // bound for the pending-bounds stamp, never overestimating like a census radius would.
  const poiTargetRadius = entity.data && entity.data.poi === true
    ? declaredPlaceTargetRadius(entity) : NaN;
  boundary.userData.placeTargetRadius = geologySkin ? entity.radius
    : (Number.isFinite(poiTargetRadius) && poiTargetRadius > 0 ? poiTargetRadius : null);
  boundary.userData.authoredGeologySkin = geologySkin;
  if (geologySkin) {
    boundary.userData.geologyTypeId = entity.data.typeId;
    boundary.userData.geologyTint = entity.data.tint ?? null;
  }
  // A geology boundary can be re-admitted while its authored replacement is compiling. Keep the
  // readiness proof on the boundary so the renderer can continue drawing the same semantic rock
  // only after this fallback itself has completed compile + residency admission in this context.
  boundary.userData.authoredFallbackActive = geologySkin;
  boundary.userData.authoredFallbackAdmittedOnce = false;
  stampPendingPlaceVisualBounds(boundary, entity, placeFile);
  // An empty substrate is no stand-in: while the authored body queues/decodes/compiles the
  // boundary would draw nothing and pop in at commit. Arm the same resolving marker pending
  // ships, stations, and capsules carry â€” it unions into the pending stamp and detaches at
  // commitAuthoredPlaceBoundary.
  if (!fallbackHasBody && !geologySkin) {
    installBoundaryResolvingMarker(boundary, entity, {
      standInFile: placeFile,
      standInRecenter: 'xz',
      standInYawDeg: authoredApproachYawDegFor(entity, boundary.userData.placeId || placeFileStem(placeFile)),
    });
  }
  boundary.userData.authoredAssetState = 'awaiting-authored-admission';
  boundary.userData.authoredAssetMode = releaseMode ? 'release' : 'dev';
  boundary.userData.authoredAssetContractVersion = PART_LIBRARY_CONTRACT.version;
  boundary.userData.authoredSlots = {};
  boundary.userData.authoredReadableFallbackRetained = false;
  boundary.userData.authoredVisualRoot = 'none-pending-admission';
  boundary.userData.renderContract = {
    ...((fallbackRoot.userData && fallbackRoot.userData.renderContract) || {}),
    assetBoundary: 'GLTFKit v1 â€” authored world-place prop',
    gracefulFallback: false,
  };

  attachLodState(boundary);
  let activeRoot = fallbackRoot;
  // Same epoch guard as installPreparedBoundaryPublisher: a swap armed under a
  // superseded admission epoch must self-clear instead of grafting stale geometry.
  // Re-stamped at request time â€” residencyOptionsForBoundary mints the epoch the
  // armed commit will land under.
  let swapEpoch = boundary.userData.admissionEpoch;
  const setActiveVisualRoot = (next) => {
    if (boundary.userData.admissionEpoch !== swapEpoch) {
      if (boundary.userData.__setActiveVisualRoot === setActiveVisualRoot) {
        delete boundary.userData.__setActiveVisualRoot;
      }
      return;
    }
    if (!next || !next.isObject3D) return;
    activeRoot = next;
    boundary.userData.hull = next;
    const level = boundary.userData.lod && boundary.userData.lod.level || 'lod0';
    if (typeof next.userData?.updateLod === 'function') next.userData.updateLod(level);
  };
  boundary.userData.hull = fallbackRoot;
  boundary.userData.__setActiveVisualRoot = setActiveVisualRoot;
  boundary.userData.updateLod = (level) => {
    if (typeof activeRoot?.userData?.updateLod === 'function') activeRoot.userData.updateLod(level);
  };
  boundary.userData.updateAuthoredMotion = (liveEntity, simNow, a11y, state) => {
    const fn = activeRoot?.userData?.updateAuthoredMotion;
    if (typeof fn === 'function') fn(liveEntity, simNow, a11y, state);
  };
  if (ceresWorkfleetRole(entity)) {
    boundary.userData.updateCeresPhysicalState = (liveEntity, a11y) =>
      activeRoot?.userData?.updateCeresPhysicalState?.(liveEntity, a11y);
  }
  if (isOrchardFrame(entity)) {
    boundary.userData.updateOrchardPhysicalState = (liveEntity, state) =>
      activeRoot?.userData?.updateOrchardPhysicalState?.(liveEntity, state);
    boundary.userData.rebindOrchardPhysicalState = (liveEntity, state) =>
      activeRoot?.userData?.rebindOrchardPhysicalState?.(liveEntity, state);
  }
  if (ceresWorkfleetRole(entity) === 'cradle') {
    boundary.userData.rebindCeresCradleLayout = (liveEntity, state) =>
      activeRoot?.userData?.ceresCradleLayoutGuard?.rebind(liveEntity, state);
    boundary.userData.validateCeresCradlePublication = () =>
      activeRoot?.userData?.ceresCradleLayoutGuard?.publish();
    boundary.userData.updateCeresCradleLayout = (liveEntity, state) => {
      if (boundary.userData.ceresCradleAutomaticPublication === true
        && boundary.userData.authoredAssetState === 'authored-prepared') {
        publishPreparedAuthoredBoundary(boundary);
      }
      return activeRoot?.userData?.ceresCradleLayoutGuard?.refresh(liveEntity, state);
    };
  }
  boundary.userData.updateWorldSitePresentation = (liveEntity, simTime, a11y) => {
    const controller = activeRoot && activeRoot.userData && activeRoot.userData.worldSitePresentationController;
    if (controller && typeof controller.update === 'function') controller.update(liveEntity, simTime, a11y);
  };
  const trigger = firstRenderable(fallbackRoot);
  let armed = true;
  const previousBeforeRender = trigger && trigger.onBeforeRender;
  function authoredPlaceTrigger(renderer, scene, ...rest) {
    if (typeof previousBeforeRender === 'function') previousBeforeRender.call(this, renderer, scene, ...rest);
    if (!armed) return;
    if (!shouldAutoTriggerAuthoredUpgrade(entity, scene)) return;
    armed = false;
    trigger.onBeforeRender = previousBeforeRender;
    startAuthoredUpgrade(renderer, scene, { admissionVisible: true });
  }
  const startAuthoredUpgrade = (renderer, scene, requestOptions = {}) => {
    const state = boundary.userData.authoredAssetState;
    const existing = boundary.userData.authoredUpgradePromise;
    if (existing && !authoredReadmissionStatus(state)) {
      if (requestOptions && requestOptions.admissionVisible === true) {
        regradeJoinedJobAdmissionVisible(
          upgradeQueueState(scene).byBoundary.get(boundary), { options: requestOptions });
      }
      return existing;
    }
    if (existing) delete boundary.userData.authoredUpgradePromise;
    if (!renderer || !scene || authoredAdmissionStarted(state)) return null;
    const runtime = authoredRuntimeFor(scene);
    if (runtime) authoredRuntimeByBoundary.set(boundary, runtime);
    else authoredRuntimeByBoundary.delete(boundary);
    const liveEntity = boundaryLiveEntity(boundary, entity);
    boundary.userData.authoredAssetState = 'loading';
    const residency = residencyOptionsForBoundary(liveEntity, boundary, renderer, scene);
    swapEpoch = boundary.userData.admissionEpoch;
    const upgradeOptions = {
      releaseMode,
      loadAuthoredPart: options.loadAuthoredPart,
      ...residency,
      ...requestOptions,
    };
    if (geologySkin && foundryPreparationEntities.has(liveEntity)) upgradeOptions.prepareFoundryInstance = true;
    const completion = Promise.resolve(enqueueBoundaryUpgrade(scene, {
      boundary,
      entity: liveEntity,
      run: ({ options: admittedOptions }) => upgradePlaceBoundary(
        // Whatever interior root is live at request time is the one a commit removes â€” not the
        // original param, which would pin the detached substrate via this closure.
        boundary, activeRoot, liveEntity, placeFile, renderer, scene, admittedOptions, setActiveVisualRoot,
      ),
      renderer,
      options: upgradeOptions,
    })).then((result) => {
      // A pre-job refusal left 'loading' + a settled promise â€” restore + re-arm the on-glass
      // trigger so the boundary can be re-requested instead of pinning its stand-in.
      if (result && PRE_JOB_REFUSAL_STATUSES.has(result.status)) {
        restoreBoundaryAfterPreJobRefusal(boundary, result.status);
        armed = true;
        if (trigger) scheduleRefusalTriggerRearm(result.status, () => {
          if (trigger) trigger.onBeforeRender = authoredPlaceTrigger;
        });
      }
      return result;
    });
    boundary.userData.authoredUpgradePromise = completion;
    return completion;
  };
  boundary.userData.requestAuthoredUpgrade = startAuthoredUpgrade;

  if (trigger) {
    trigger.onBeforeRender = authoredPlaceTrigger;
  }

  const placed = attachPlaceHlod(boundary, entity);
  optimizeStaticBatchesForRoot(placed);
  freezeStaticChildMatrices(placed);
  freezeStaticTransformRootMarked(placed);
  return placed;
}

function authoredAdmissionStarted(state) {
  return state === 'loading'
    || state === 'compiling-pipelines'
    || state === 'authored-prepared'
    || state === 'same-semantic-fallback-prepared'
    || state === 'authored'
    || state === 'authored-with-cleanup-error'
    || state === 'same-semantic-fallback';
}

// The committed half of authoredAdmissionStarted: every status whose boundary already shows
// committed content (authored or a committed fallback). A released-but-wedged job sitting on
// one of these states must keep its abort exemption â€” re-admission would hide drawn content.
function authoredCommittedBoundaryStatus(state) {
  return state === 'authored'
    || state === 'authored-prepared'
    || state === 'same-semantic-fallback'
    || state === 'same-semantic-fallback-prepared'
    || state === 'authored-with-cleanup-error';
}

async function upgradePlaceBoundary(boundary, fallbackRoot, entity, placeFile, renderer, scene, options, setActive) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const loadPart = options && typeof options.loadAuthoredPart === 'function'
    ? options.loadAuthoredPart
    : loadAuthoredPart;
  let record = null;
  try {
    record = await waitForAuthoredAdmission(loadPart(`${partRoot}${placeFile}`, {
      renderer,
      slot: 'place',
      optional: true,
      residencyOwner: options.residencyOwner,
      residencyRole: options.residencyRole,
      sectorId: options.sectorId,
      isResidencyOwnerActive: options.isResidencyOwnerActive,
      admissionDeadline: true,
      admissionVisible: options.admissionVisible,
      signal: options.signal,
    }), options);
    assertQueuedAuthoredAdmissionActive(options, 'after-place-load');
  } catch (error) {
    assertQueuedAuthoredAdmissionActive(options, 'after-place-load-error');
    handoffBootstrapIfCovered(renderer);
    if (!boundary.parent) {
      releaseBoundaryResidency(renderer, boundary, 'place-orphaned-after-load-error', options.admissionEpoch);
      boundary.userData.authoredAssetState = 'orphaned-before-swap';
      return false;
    }
    return failAuthoredPlaceAdmission(
      boundary, fallbackRoot, entity, renderer, options, setActive,
      'place-load-threw', error,
    );
  }
  handoffBootstrapIfCovered(renderer);
  // The loader also resolves null when a residency owner leaves. Let the failure handler
  // identify cancellation before releasing the mounted owner or writing a terminal verdict.
  if (!record) {
    return failAuthoredPlaceAdmission(
      boundary, fallbackRoot, entity, renderer, options, setActive,
      'place-load-unavailable', null,
    );
  }
  if (boundary.userData && record.bounds) {
    // The pending substrate still classifies by presence radius until the authored body
    // lands â€” stamp the envelope the compose is about to draw at, so glass/runway tests
    // measure the incoming body (often 2-4x the collider) during the compile window. This
    // overwrites the queue-window estimate stamped at boundary build.
    const size = Array.isArray(record.bounds.size) ? record.bounds.size : null;
    const center = Array.isArray(record.bounds.center) ? record.bounds.center : [0, 0, 0];
    if (size) {
      const data = entity && entity.data || {};
      const authoredEnvelope = Math.max(1e-6, ...size.map((value) => Number(value) || 0));
      const pendingScale = resolvePlaceDrawScale(data, {
        targetRadius: declaredPlaceTargetRadius(entity),
        authoredEnvelope,
        censusScale: placeDrawScaleFromRow(modelTruthRow(placeFileStem(record.url)) || modelTruthRowForEntity(entity), entity),
      });
      const union = placeVisualUnionWithOverlay(entity, size, center);
      const stampedBounds = union && placeStampEnvelopeBounds(entity, union, boundary) || union;
      if (stampedBounds) {
        stampPendingCommittedVisualBounds(boundary, stampedBounds, center, pendingScale);
      }
    }
  }
  if (!boundary.parent) {
    releaseBoundaryResidency(renderer, boundary, 'place-orphaned-before-swap', options.admissionEpoch);
    boundary.userData.authoredAssetState = 'orphaned-before-swap';
    return false;
  }

  let overlayRecord = null;
  const overlayFile = stationOverlayFileForEntity(options.admissionEntity || entity);
  if (overlayFile) {
    try {
      overlayRecord = await waitForAuthoredAdmission(loadPart(`${partRoot}${overlayFile}`, {
        renderer,
        slot: 'place',
        optional: true,
        residencyOwner: options.residencyOwner,
        residencyRole: options.residencyRole,
        sectorId: options.sectorId,
        isResidencyOwnerActive: options.isResidencyOwnerActive,
        admissionDeadline: true,
        admissionVisible: options.admissionVisible,
        signal: options.signal,
      }), options);
      assertQueuedAuthoredAdmissionActive(options, 'after-place-overlay-load');
    } catch (error) {
      assertQueuedAuthoredAdmissionActive(options, 'after-place-overlay-error');
      overlayRecord = null;
      dedupWarn('partsLibrary:trade-hub-overlay', '[partsLibrary] trade-hub overlay unavailable; hub still publishes', error);
    }
  }

  let authored = null;
  const placeBuildTrace = { root: null };
  const sourceGeometries = [record, overlayRecord].filter(Boolean)
    .flatMap(source => (source.primitives || []).map(primitive => primitive.geometry));
  const releaseCpu = retainPackageGeometryCpu(sourceGeometries);
  try {
    // UI previews and prior instances can upload/retire this same package before a later
    // place batch reads it. Restore exact authored attributes while the stepped CPU read owns them.
    const refill = await waitForAuthoredAdmission(rehydrateDetachedGeometries(sourceGeometries), options);
    assertQueuedAuthoredAdmissionActive(options, 'after-place-cpu-refill');
    if (refill.errors.length || sourceGeometries.some(isPackageGeometryDetached)) {
      const unresolved = [record, overlayRecord].filter(Boolean).filter(source =>
        (source.primitives || []).some(primitive => isPackageGeometryDetached(primitive.geometry)))
        .map(source => ({ url: source.url, contentHash: source.renderPackage?.contentHash }));
      throw new Error(`[partsLibrary] Authored place CPU refill failed: ${JSON.stringify({ errors: refill.errors, unresolved })}`);
    }
    authored = await driveAuthoredBuildStepsAsync(
      buildPlacePropRootSteps(entity, record, scene, boundary, {
        overlayRecord, layoutEntity: options.admissionEntity || entity,
      }, placeBuildTrace),
      placeBuildTrace, entity, boundary, options,
    );
  } catch (error) {
    return failAuthoredPlaceAdmission(
      boundary, fallbackRoot, entity, renderer, options, setActive,
      'place-build-threw', error,
    );
  } finally {
    releaseCpu();
  }
  if (!authored || !boundary.parent) {
    if (!boundary.parent) {
      releaseBoundaryResidency(renderer, boundary, 'place-swap-not-committed', options.admissionEpoch);
      return false;
    }
    return failAuthoredPlaceAdmission(
      boundary, fallbackRoot, entity, renderer, options, setActive,
      'place-build-unavailable', null,
    );
  }
  // Post-build stale re-gate: the async build returned a prepared root while a
  // newer admission owns the boundary â€” stamping visualBounds or registering
  // the prepared admission would leak the parked tree and stomp the live run's
  // fields. Dispose only this run's authored root; the residency release is
  // epoch-scoped so a live run's pins stay.
  if (staleAuthoredRunVerdict(boundary, options)) {
    try { authored.root.userData?.ceresCradleLayoutGuard?.dispose(); } catch { /* best-effort */ }
    if (!queuePacedDetachedTeardown(authored.root, detachedFallbackTeardownThenClearSteps(authored.root, options.state))) {
      disposeDetachedPlaceFallback(authored.root, options.state);
      authored.root.clear();
    }
    releaseBoundaryResidency(renderer, boundary, 'place-build-stale', options.admissionEpoch);
    return false;
  }
  // The pre-compose stamp covers only the base record â€” re-stamp from the composed root's
  // measured envelope so the compile-window grading sees the body's true drawn reach
  // (base + overlay + extensions), not the under-covering record estimate.
  if (authored.root && authored.root.userData && authored.root.userData.visualBounds) {
    const measured = authored.root.userData.visualBounds;
    boundary.userData.visualBounds = {
      center: measured.center.slice(),
      size: measured.size.slice(),
    };
  } else {
    // No measured envelope on the authored root â€” drop the marker/pre-compose stamp so the
    // committed body classifies from lazy measurement instead of the pending envelope.
    delete boundary.userData.visualBounds;
  }

  registerPreparedAuthoredAdmission(scene, boundary, authored);
  let authoredDisposed = false;
  const disposePreparedPlace = async () => {
    if (authoredDisposed) return false;
    try {
      // Preparation owns a settlement verdict, not a fire-and-forget reclaim. Retain its
      // exact resource journal and await paced cleanup before allowing a fallback publish.
      await collectPreparedPlaceCleanupResources(authored, options.state);
      await disposePreparedShipBoundaryResources(boundary, authored, options.admissionEpoch);
      authoredDisposed = true;
    } finally {
      // A disposal throw must not strand the registry entry â€” it pins the boundary and the
      // whole prepared tree as a strong key/value in sceneState.preparedAuthoredRoots.
      unregisterPreparedAuthoredAdmission(authored);
    }
    return true;
  };
  const installedPreparedDisposer = options.deferBoundaryPublication === true
    ? installPreparedBoundaryDisposer(boundary, disposePreparedPlace)
    : null;

  boundary.userData.authoredAssetState = 'compiling-pipelines';
  const completeAdmission = async () => {
    try {
      const generation = currentResidencyContextGeneration();
      const result = await prepareAuthoredVisualPipelines(authored.root, {
        ...options,
        deferFoundryColor: options.prepareFoundryInstance === true && options.deferBoundaryPublication === true,
      });
      if (options.prepareFoundryInstance === true && options.deferBoundaryPublication === true) {
        if (result?.pipelines && !result.pipelines.skipped && !result.pipelines.incomplete
            && result.pipelines.ok !== false && !result.pipelines.contextLost
            && result?.gpuResidency && !result.gpuResidency.skipped && !result.gpuResidency.incomplete
            && result.gpuResidency.ok !== false && !result.gpuResidency.contextLost
            && (authored.root.userData.sfAdmittedOnce === true
              || typeof result.gpuResidency.touchDeferredFoundryColor === 'function')) {
          preparedFoundryInstanceReceipts.set(boundary, {
            authored, record, scene, renderer, generation, epoch: options.admissionEpoch,
            touch: options.touchAuthoredExactTarget, isActive: options.isResidencyOwnerActive,
            touchDeferredColor: result.gpuResidency.touchDeferredFoundryColor,
            gl: renderer.getContext?.(), environment: scene.environment,
            signature: authoredBoundaryPreparationSignature(renderer, options.state || options.getAuthoredRuntimeState?.() || authoredRuntimeState(), generation),
          });
        } else if (boundary?.userData) {
          boundary.userData.foundryPreparationRefusal = !result?.pipelines ? 'no-pipelines'
            : result.pipelines.skipped ? `pipelines-skipped:${result.pipelines.reason || '?'}`
            : !result?.gpuResidency ? 'no-residency'
            : result.gpuResidency.skipped ? `residency-skipped:${result.gpuResidency.reason || '?'}`
            : (result.pipelines.incomplete || result.gpuResidency.incomplete) ? 'incomplete'
            : 'no-admitted-or-touch';
        }
      }
    } catch (error) {
      try {
        await ((installedPreparedDisposer ? installedPreparedDisposer()
          : (isAuthoredAdmissionBoundaryCurrent(options) && disposePreparedAuthoredBoundary(boundary))
            || disposePreparedPlace())
          || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          'Prepared authored place cleanup failed after pipeline admission failure',
          { cause: error },
        );
      }
      assertQueuedAuthoredAdmissionActive(options, 'after-place-pipeline-error');
      return failAuthoredPlaceAdmission(
        boundary, fallbackRoot, entity, renderer, options, setActive,
        'place-pipeline-compile-failed', error,
      );
    }
    if (!boundary.parent) {
      await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedPlace()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
      releaseBoundaryResidency(renderer, boundary, 'place-orphaned-after-pipeline-compile', options.admissionEpoch);
      return false;
    }
    try {
      const publicationWait = waitForOpeningGraphPublicationRelease(options);
      if (publicationWait) {
        boundary.userData.authoredPreparePhase = 'awaiting-publication';
        await waitForAuthoredAdmission(publicationWait, options);
      }
      assertQueuedAuthoredAdmissionActive(options, 'before-place-publication');
    } catch (error) {
      await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedPlace()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
      throw error;
    }
    if (!boundary.parent) {
      await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedPlace()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
      releaseBoundaryResidency(renderer, boundary, 'place-orphaned-before-publication', options.admissionEpoch);
      return false;
    }
    // Same stale-run guard as the ship commit: a run that parked while its boundary
    // re-admitted under a newer epoch (stall-abort readmission), or whose job was
    // stall-aborted, or whose owner died, must not mount its authored root over the
    // replacement commit. The live epoch owns the boundary; this run disposes only its
    // own prepared tree.
    const commitEntity = options.admissionEntity || entity;
    if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
          && boundary.userData.admissionEpoch !== options.admissionEpoch)
        || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
        || (commitEntity && commitEntity.alive === false)) {
      await ((installedPreparedDisposer ? installedPreparedDisposer() : disposePreparedPlace()) || disposeOwnedPreparedBoundary(boundary, installedPreparedDisposer));
      return false;
    }
    return commitAuthoredPlaceBoundary(
      boundary,
      fallbackRoot,
      authored,
      setActive,
      commitEntity,
      options,
      installedPreparedDisposer || disposePreparedPlace,
    );
  };
  if (options.overlapAuthoredPipelineCompile === true) {
    const pending = completeAdmission();
    boundary.userData.authoredPipelineReady = pending;
    const onAuthoredPipelineStaged = options.onAuthoredPipelineStaged;
    if (typeof onAuthoredPipelineStaged === 'function') {
      delete options.onAuthoredPipelineStaged;
      onAuthoredPipelineStaged();
    }
    return pending;
  }
  return completeAdmission();
}

function failAuthoredPlaceAdmission(
  boundary, fallbackRoot, entity, renderer, options, setActive, reason, error,
) {
  assertQueuedAuthoredAdmissionActive(options, 'before-place-failure');
  const admissionEntity = options.admissionEntity || entity;
  // A stale run's fail legs are bookkeeping-only: the epoch-scoped release frees its own pins,
  // but every verdict write â€” readmission mark, same-semantic-fallback settle, 'unavailable' â€”
  // would stomp the live admission's committed state or burn its retry budget.
  if (staleAuthoredRunVerdict(boundary, options || {})) {
    releaseBoundaryResidency(renderer, boundary, reason, options.admissionEpoch);
    return false;
  }
  // Owner died mid-admission but the boundary stayed mounted (kept-GPU save recook). The abort
  // is a lifecycle event, not a content verdict â€” leave the boundary re-requestable so the
  // restored entity's reattach admits it instead of stranding a required shell at 'unavailable'.
  // The residency release runs only on the terminal path: a released owner can never decode.
  if (boundary.parent && admissionOwnerInactive(options, admissionEntity, error)) {
    markAuthoredBoundaryForReadmission(boundary, reason);
    return false;
  }
  releaseBoundaryResidency(renderer, boundary, reason, options.admissionEpoch);
  if (boundary.parent && hasExplicitAuthoredGeologyPresentation(admissionEntity)) {
    fallbackRoot.visible = true;
    markReadableFallbackLayer(fallbackRoot, renderer);
    fallbackRoot.userData.authoredAssetState = 'same-semantic-fallback';
    fallbackRoot.userData.authoredVisualRoot = 'procedural-geology-fallback';
    if (error?.message) fallbackRoot.userData.authoredFallbackReason = error.message;
    setActive(fallbackRoot);
    boundary.userData.authoredReadableFallbackRetained = true;
    boundary.userData.authoredFallbackActive = true;
    boundary.userData.authoredVisualRoot = 'procedural-geology-fallback';
    boundary.userData.authoredFallbackReason = reason;
    if (error?.message) {
      const resize = error.__sfBufferResizeDiagnostic;
      boundary.userData.authoredFallbackMessage = resize
        ? `${error.message} Cached ${resize.expectedByteLength} bytes, current ${resize.actualByteLength} bytes.`
        : error.message;
    }
    boundary.userData.renderContract = {
      ...(fallbackRoot.userData.renderContract || boundary.userData.renderContract || {}),
      assetBoundary: 'same-semantic procedural geology fallback',
      gracefulFallback: true,
    };
    const publish = () => {
      boundary.userData.authoredAssetState = 'same-semantic-fallback';
      setPresentationAdmission(admissionEntity, PRESENTATION_ADMISSION.ready);
      return true;
    };
    if (options.deferBoundaryPublication === true) {
      boundary.userData.authoredAssetState = 'same-semantic-fallback-prepared';
      installPreparedBoundaryPublisher(boundary, publish);
    } else {
      publish();
    }
    if (error) console.warn('[partsLibrary] authored geology unavailable; retaining the matching procedural asteroid', error);
    return false;
  }

  boundary.userData.authoredAssetState = 'unavailable';
  boundary.userData.authoredVisualRoot = reason.includes('pipeline')
    ? 'none-pipeline-failed'
    : (reason.includes('build') ? 'none-build-failed' : 'none-load-failed');
  setPresentationAdmission(admissionEntity, PRESENTATION_ADMISSION.unavailable);
  // Verbatim per entity â€” the warn carries this asset's own detail (defId/
  // assetRef); dedup'ing under a shared site key suppresses distinct failures.
  if (error) console.warn('[partsLibrary] authored place admission failed; no substitute visual published', error);
  return false;
}

export async function commitAuthoredPlaceBoundary(
  boundary, fallbackRoot, authored, setActive, admissionEntity, options = {},
  disposePrepared = null,
) {
  // A validated place record is the sole presentation authority. The hidden substrate never appears
  // in play, so there is no placeholder frame or blue-clay-to-authored identity swap.
  // Each contiguous leg debits the shared paced ledger â€” the freeze stretch, the atomic
  // graft+publish tail and the deferred dispose all land in inter-present windows other
  // slicers budget against.
  let commitLegStarted = monotonicNow();
  // buildAuthoredPlaceRoot already batches the authored meshes before binding their LODs and
  // specialized materials. Re-batching here replaces those meshes and leaves stale LOD bindings.
  // The freeze legs run pre-graft so a large place record paces across presents instead
  // of landing inside the commit frame; the graft + publish tail stays atomic.
  if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
    const freezeIter = freezeStaticChildMatricesSteps(authored.root);
    for (;;) {
      const freezeStep = freezeIter.next();
      notePacedFrameSpend(monotonicNow() - commitLegStarted);
      if (freezeStep.done) break;
      await waitForAuthoredAdmission(options.yieldToNextPresent(), options);
      // Restamp after the wait â€” an inter-present pause is not ledger spend.
      commitLegStarted = monotonicNow();
    }
  } else {
    freezeStaticChildMatrices(authored.root);
    notePacedFrameSpend(monotonicNow() - commitLegStarted);
    commitLegStarted = monotonicNow();
  }
  freezeStaticTransformRootMarked(authored.root);
  // Post-yield stale re-gate: the freeze legs above span presented frames â€”
  // a re-admission (epoch flip), stall-abort, owner death, or boundary detach
  // landing mid-freeze must not graft this run's root over the live epoch's
  // boundary. Mirrors the caller's pre-commit gate + the ship commit's
  // post-compose gate; this run disposes only its own prepared tree.
  if (!boundary.parent
      || (options.admissionEpoch != null && boundary.userData.admissionEpoch != null
          && boundary.userData.admissionEpoch !== options.admissionEpoch)
      || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
      || (options.asyncAdmission && options.asyncAdmission.signal && options.asyncAdmission.signal.aborted === true)
      || (admissionEntity && admissionEntity.alive === false)) {
    if (disposePrepared) await disposePrepared();
    else unregisterPreparedAuthoredAdmission(authored);
    return false;
  }
  // TEXTURE-LATE-1: the same rule for places — the authored body is not grafted over its
  // finished stock stand-in until every map it samples can be drawn.
  if (typeof options.ensureAuthoredTexturesReady === 'function') {
    try { await options.ensureAuthoredTexturesReady(authored.root); }
    catch (_) { /* fail open on the presented draw guard's bounded deadline */ }
    if (!boundary.parent
        || (options.admissionEpoch != null && boundary.userData.admissionEpoch != null
            && boundary.userData.admissionEpoch !== options.admissionEpoch)
        || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
        || (admissionEntity && admissionEntity.alive === false)) {
      if (disposePrepared) await disposePrepared();
      else unregisterPreparedAuthoredAdmission(authored);
      return false;
    }
  }
  detachBoundaryResolvingMarker(boundary);
  detachBoundaryResolvingMarker(boundary);
  boundary.remove(fallbackRoot);
  boundary.add(authored.root);
  // The swap mutated the tree under no park key â€” a withheld/parked verdict
  // keyed on the fallback subtree stays stale until the recheck backstop
  // (~100-1000 syncs). Same convention as the LOD-family seams below.
  invalidateShadowCasterPolicy(boundary);
  unregisterPreparedAuthoredAdmission(authored);
  setActive(authored.root);
  carryAdmittedOnceStamp(authored.root, boundary);
  boundary.userData.authoredReadableFallbackRetained = false;
  boundary.userData.authoredFallbackActive = false;
  boundary.userData.authoredFallbackAdmittedOnce = false;
  boundary.userData.authoredVisualRoot = 'authored-root';
  boundary.userData.authoredParts = authored.authoredParts;
  boundary.userData.authoredSlots = authored.authoredSlots;
  boundary.userData.authoredCompositionId = authored.root.userData.assetId;
  boundary.userData.authoredRenderContract = authored.root.userData.renderContract;
  boundary.userData.assetId = authored.root.userData.assetId;
  boundary.userData.renderContract = authored.root.userData.renderContract;
  boundary.userData.__socketCache = new Map();

  const publish = () => {
    const layoutGuard = authored.root.userData.ceresCradleLayoutGuard;
    if (layoutGuard && !layoutGuard.publish(admissionEntity, authoredRuntimeState() || undefined)) return false;
    // The reserve awaits the attached-root touch before it can transfer ownership. Normal place
    // admission still kicks the exact-target touch here after grafting the detached composition.
    if (!preparedFoundryInstanceReceipts.has(boundary) && typeof options.touchAuthoredExactTarget === 'function') {
      try { options.touchAuthoredExactTarget(authored.root); }
      catch (error) {
        dedupWarn('partsLibrary:place-publish-touch', '[partsLibrary] place publish touch failed', admissionEntity && admissionEntity.id, error);
      }
    }
    if (authored.root.userData.ceresWorkfleetAuthoredSource) {
      recordCeresWorkfleetAuthoredSource(boundary, authored.root.userData.ceresWorkfleetAuthoredSource);
    }
    if (authored.root.userData.latchNineAuthoredSource) {
      recordLatchAuthoredSource(boundary, authored.root.userData.latchNineAuthoredSource);
    }
    boundary.userData.authoredAssetState = 'authored';
    // Provably-linked program set â€” same-family boundaries can now take the resident
    // fast lane instead of re-pacing the serial queue.
    if (!preparedFoundryInstanceReceipts.get(boundary)?.touchDeferredColor) noteCanonicalProgramsLinked(authored.root);
    // Same commit-tail stamp as the ship/cargo publishes: keep the first
    // envelope measure out of the presented cull pass (bounds-carrying rows
    // skip it â€” only the pad stamps).
    primeDrawnCullStamps(boundary);
    if (typeof options.onSwap === 'function') {
      try { options.onSwap({ boundary, root: authored.root, authoredRoot: authored.root, entity: admissionEntity, authoredParts: authored.authoredParts, fallback: fallbackRoot }); }
      catch (error) {
        dedupWarn('partsLibrary:place-swap-observer', '[partsLibrary] place swap observer failed', admissionEntity && admissionEntity.id, error);
      }
    }
    setPresentationAdmission(admissionEntity, PRESENTATION_ADMISSION.ready);
    return true;
  };
  if (authored.root.userData.ceresCradleLayoutGuard) {
    boundary.userData.authoredAssetState = 'authored-prepared';
    boundary.userData.ceresCradleAutomaticPublication = options.deferBoundaryPublication !== true;
    installPreparedBoundaryPublisher(boundary, publish);
    if (options.deferBoundaryPublication !== true) publishPreparedAuthoredBoundary(boundary);
  } else if (options.deferBoundaryPublication === true) {
    boundary.userData.authoredAssetState = 'authored-prepared';
    installPreparedBoundaryPublisher(boundary, publish);
  } else {
    publish();
  }
  // The graft + publish tail above is the atomic mount span â€” debit it before the
  // dispose's deferred yield so the ledger prices this present correctly.
  notePacedFrameSpend(monotonicNow() - commitLegStarted);
  // Same seam as the ship commit: the fallback teardown walks the whole subtree â€”
  // defer it past a presented frame when the flight-mode stage gate is on. The graft
  // already detached the fallback, so the dispose must run even when the yield
  // rejects (admission abort) â€” nothing else owns the detached subtree. The
  // ledger stamp moves inside the finally so the wait itself isn't charged â€”
  // only the dispose's real cost belongs to the resume frame.
  try {
    if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
      await waitForAuthoredAdmission(options.yieldToNextPresent(), options);
    }
  } finally {
    commitLegStarted = monotonicNow();
    try {
      const disposeIter = disposeDetachedPlaceFallbackSteps(fallbackRoot, options.state);

      for (;;) {
        // Consult the wallet before minting the next slice â€” K concurrent
        // commit disposes otherwise stack their first slices inside the same
        // presented beat. The drain's aging bound keeps a saturated stretch
        // from starving reclaim outright.
        if (authoredDisposeLedgerSkips < 2 && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS
            && options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
          authoredDisposeLedgerSkips += 1;
          await waitForAuthoredAdmission(options.yieldToNextPresent(), options).catch(() => {});
          commitLegStarted = monotonicNow();
          continue;
        }
        const disposeStep = disposeIter.next();
        authoredDisposeLedgerSkips = 0;
        // Per-slice debit with the restamp after the wait â€” a multi-present
        // dispose charges its real work, not the spans between presents.
        notePacedFrameSpend(monotonicNow() - commitLegStarted);
        commitLegStarted = monotonicNow();
        if (disposeStep.done) break;
        if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
          await waitForAuthoredAdmission(options.yieldToNextPresent(), options).catch(() => {});
          commitLegStarted = monotonicNow();
        }
      }
    }
    catch (error) { dedupWarn('partsLibrary:place-fallback-cleanup', '[partsLibrary] place fallback cleanup failed after authored swap', error); }
    notePacedFrameSpend(monotonicNow() - commitLegStarted);
  }
  return true;
}

/**
 * Queue-window visual classification for a pending place boundary. The exact record bounds are
 * only knowable after the GLB resolves, but the queue wait is precisely when rung ordering
 * decides anything â€” a packaged prop whose drawn size far exceeds its collider would classify
 * at presence radius for the whole wait and sit behind real glass jobs while its stand-in
 * draws. When a target radius is declared, the compose draws the envelope at ~2Ã— it regardless
 * of authored units, so that envelope is stamped here; the exact record bounds overwrite the
 * estimate in upgradePlaceBoundary.
 */
function stampPendingPlaceVisualBounds(boundary, entity, placeFile) {
  if (!boundary || !boundary.userData || boundary.userData.visualBounds) return;
  // The compose resolves the same file â€” claimSpecId/claimOwned outrank the entity id chain
  // in placeFileForEntity, so key the stamp off the resolved stem, not the entity. A claim
  // site's landmark rock row would otherwise classify the committed outpost ~5-12x under.
  const resolvedStem = placeFileStem(placeFile);
  const stampRow = (resolvedStem ? modelTruthRow(resolvedStem) : null) || modelTruthRowForEntity(entity);
  const targetRadius = Number(boundary.userData.placeTargetRadius);
  if (Number.isFinite(targetRadius) && targetRadius > 0) {
    const diameter = targetRadius * 2;
    boundary.userData.visualBounds = {
      center: [0, 0, 0],
      size: [diameter, diameter, diameter],
    };
    // The commit resolves targetScale = diameter/envelope on the record's longest axis â€”
    // the fit basis, not the X stamp, is the honest stand-in claim: X-slim records
    // (Z-dominant places like the Resonant Cathedral) would otherwise draw a marker
    // diameter wide for a body committing at diameterÂ·x0/max. When the unioned committed
    // extent outgrows the radius (rotated/offset garnish), arm the fit at that extent â€”
    // a resident stand-in must not under-draw the marker it replaces.
    const row = stampRow;
    const size = row && row.bounds && row.bounds.size;
    // Some postcard landmarks have no model-truth row. Once a previous compose has
    // measured one, use that authored envelope instead of scaling it by diameter/epsilon.
    const measured = resolvedStem && measuredPlaceAuthoredBounds.get(resolvedStem);
    const envelopeSize = Array.isArray(size) ? size : measured && measured.size;
    const committedScaleGuess = resolvePlaceDrawScale(entity && entity.data || {}, {
      entity,
      targetRadius,
      authoredEnvelope: Array.isArray(envelopeSize)
        ? Math.max(1e-6, ...envelopeSize.map((value) => Number(value) || 0))
        : 1,
      censusScale: placeDrawScaleFromRow(row, entity),
    });
    const measuredSize = measuredCommittedSize(resolvedStem, committedScaleGuess);
    if (Array.isArray(size)) {
      const union = placeVisualUnionWithOverlay(entity, size, row.bounds && row.bounds.center);
      const stampedBounds = union && placeStampEnvelopeBounds(entity, union, boundary) || union;
      const stampedSize = stampedBounds && stampedBounds.size;
      const committedX = Math.max(
        (stampedSize && Number(stampedSize[0]) * committedScaleGuess) || 0,
        (measuredSize && measuredSize[0]) || 0,
      );
      if (Number.isFinite(committedX) && committedX > 0) {
        boundary.userData.boundaryResolvingCommittedX = committedX;
        boundary.userData.boundaryResolvingStandInFit = Math.max(diameter, committedX);
      } else {
        boundary.userData.boundaryResolvingStandInFit = diameter;
      }
    } else if (measuredSize && measuredSize[0] > 0) {
      boundary.userData.boundaryResolvingCommittedX = measuredSize[0];
      boundary.userData.boundaryResolvingStandInFit = Math.max(diameter, measuredSize[0]);
    } else {
      boundary.userData.boundaryResolvingStandInFit = diameter;
    }
    unionMeasuredVisualBounds(
      boundary.userData.visualBounds,
      resolvedStem && measuredPlaceAuthoredBounds.get(resolvedStem),
      committedScaleGuess,
    );
    return;
  }
  // Boundaries that declare no authored target radius (every archetype station, every non-POI
  // place) would classify at presence radius for the whole queue wait â€” drawn envelopes run
  // ~2-8x presence per the model-truth census, so the same measured bounds x draw-scale pair
  // buildPlacePropRoot resolves is stamped here instead. Static data: no decode needed.
  const row = stampRow;
  const size = row && row.bounds && row.bounds.size;
  const data = entity && entity.data || {};
  // Same resolver the commit stamp uses: for a world-site root the authored placeScale wins over
  // the census ratio (the D54 override) â€” stamping the census scale here would classify the
  // boundary at a fraction of its drawn size for the whole queue wait. The census envelope only
  // feeds the non-poi targetScale term, which loses to worldSiteScale/censusScale as intended.
  const scale = resolvePlaceDrawScale(data, {
    entity,
    targetRadius: declaredPlaceTargetRadius(entity),
    authoredEnvelope: Array.isArray(size)
      ? Math.max(1e-6, ...size.map((value) => Number(value) || 0))
      : 1e-6,
    censusScale: placeDrawScaleFromRow(row, entity),
  });
  if (Array.isArray(size) && Number.isFinite(scale) && scale > 0) {
    const union = placeVisualUnionWithOverlay(entity, size, row.bounds && row.bounds.center);
    const stampedBounds = union && placeStampEnvelopeBounds(entity, union, boundary) || union;
    stampPendingCommittedVisualBounds(boundary, stampedBounds, row.bounds && row.bounds.center, scale);
  }
  const measuredSize = measuredCommittedSize(resolvedStem, scale);
  if (measuredSize) {
    if (measuredSize[0] > (Number(boundary.userData.boundaryResolvingCommittedX) || 0)) {
      boundary.userData.boundaryResolvingCommittedX = measuredSize[0];
    }
  }
  unionMeasuredVisualBounds(
    boundary.userData.visualBounds,
    resolvedStem && measuredPlaceAuthoredBounds.get(resolvedStem),
    scale,
  );
}

// Pending-place envelope stamp, committed frame. centerAuthoredPlaceRoot recenters the
// record's authored bounds-center onto X,Z origin at commit (the measured compose stamp then
// re-verifies) â€” every pending stamp must describe that same frame or the classified envelope
// sits sÂ·b_c off the silhouette it covers and shifts again at commit.
function stampPendingCommittedVisualBounds(boundary, stampedBounds, authoredCenter, scale) {
  const recenterCenter = authoredCenter;
  boundary.userData.visualBounds = {
    center: [
      (Number(stampedBounds.center && stampedBounds.center[0]) || 0) * scale
        - (Number(recenterCenter && recenterCenter[0]) || 0) * scale,
      (Number(stampedBounds.center && stampedBounds.center[1]) || 0) * scale,
      (Number(stampedBounds.center && stampedBounds.center[2]) || 0) * scale
        - (Number(recenterCenter && recenterCenter[2]) || 0) * scale,
    ],
    size: stampedBounds.size.map((value) => Math.max(0, (Number(value) || 0) * scale)),
  };
  // The scaled stamp's X extent IS the committed drawn X â€” record it before the resolving
  // marker union swells the stamp, so stand-in sizing claims the authored basis.
  const committedX = Number(stampedBounds.size[0]) * scale;
  if (Number.isFinite(committedX) && committedX > 0) {
    boundary.userData.boundaryResolvingCommittedX = committedX;
  }
}

// Place draw-scale resolution. A POI's declared draw size (placeTargetRadius, else placeScale)
// is authored placement intent and outranks the census radius ratio â€” the POI's entity radius is
// its gameplay footprint, not the monument's authored scale. The same holds for world-site roots:
// they carry placeScale = manifest visualRoot.initialScale while entity.radius is the site's
// visualRadius footprint â€” applying the census ratio there blew the Wreck Cathedral out to ~30x
// authored (D54).
export function resolvePlaceDrawScale(data, { targetRadius, authoredEnvelope, censusScale, entity = null }) {
  const physical = orchardPlaceTransform(entity) || latchPlaceTransform(data) || tallyThreePlaceTransform(data) || ceresWorkfleetPlaceTransform(data) || ceresShipbreakTransform(data);
  if (physical) return physical.scale;
  const radius = Number(targetRadius);
  const envelope = Math.max(1e-6, Number(authoredEnvelope) || 1e-6);
  const targetScale = Number.isFinite(radius) && radius > 0 ? (radius * 2) / envelope : null;
  const rawScale = Number(data && data.placeScale);
  const authoredScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : null;
  const worldSiteScale = authoredScale != null
    && data
    && (data.role === 'world_site_root' || data.worldSitePresentation != null)
    ? authoredScale
    : null;
  if (data && data.poi === true) {
    return targetScale ?? authoredScale ?? censusScale ?? 1;
  }
  return worldSiteScale ?? censusScale ?? targetScale ?? authoredScale ?? 1;
}

const _composedPlaceBoundsExpand = new THREE.Box3();

// Stepped twin of `box.setFromObject(root, precise=false)` â€” the union is
// order-free so an explicit-stack DFS reproduces it identically while the
// station-scale walk paces inside the build leg's yield budget.
function* expandComposedPlaceBoundsSteps(root, box) {
  box.makeEmpty();
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    object.updateWorldMatrix(false, false);
    const geometry = object.geometry;
    if (geometry) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox) {
        _composedPlaceBoundsExpand.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
        box.union(_composedPlaceBoundsExpand);
      }
    }
    const kids = object.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}

// Measured committed envelopes per resolved file stem, in authored units (committed
// size Ã· resolvePlaceDrawScale). The pending stamp's record/census estimate covers only the
// base part â€” faction overlays, depth-prepass batches, approach yaw, and authored extensions
// draw past it (station_helios draws ~549x420 against a ~180 record stamp). Once any instance
// of a stem has committed, its measured envelope is the honest arm for the next pending seat;
// stored in authored units so a sibling at a different draw scale still arms correctly, and
// unioned componentwise with the estimate because per-instance yaw varies the extents.
const measuredPlaceAuthoredBounds = new Map();
// Sized to the bounded stem universe (~141 census stems, ~6 numbers each): a FIFO
// smaller than the universe re-opens the census under-cover class on sector re-entry.
const MEASURED_PLACE_AUTHORED_BOUNDS_LIMIT = 256;

function measuredCommittedSize(stem, scale) {
  const measured = stem && measuredPlaceAuthoredBounds.get(stem);
  if (!measured || !Array.isArray(measured.size) || !(scale > 0)) return null;
  return measured.size.map((value) => (Number(value) || 0) * scale);
}

// The stored center is committed-frame too â€” a size-only union can under-cover a
// compose whose measured box sits off the stamped center, so the union runs on
// corners (min/max per axis) and derives both fields.
function unionMeasuredVisualBounds(vb, measured, scale) {
  if (!vb || !Array.isArray(vb.size) || !measured || !Array.isArray(measured.size)) return;
  const mc = Array.isArray(measured.center) ? measured.center : [0, 0, 0];
  const vc = Array.isArray(vb.center) ? vb.center : [0, 0, 0];
  const outSize = [0, 0, 0];
  const outCenter = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const ms = (Number(measured.size[i]) || 0) * scale;
    const mlo = (Number(mc[i]) || 0) * scale - ms * 0.5;
    const mhi = (Number(mc[i]) || 0) * scale + ms * 0.5;
    const vs = Number(vb.size[i]) || 0;
    const vlo = (Number(vc[i]) || 0) - vs * 0.5;
    const vhi = (Number(vc[i]) || 0) + vs * 0.5;
    const lo = Math.min(vlo, mlo);
    const hi = Math.max(vhi, mhi);
    outCenter[i] = (lo + hi) * 0.5;
    outSize[i] = Math.max(0, hi - lo);
  }
  vb.center = outCenter;
  vb.size = outSize;
}

function buildPlacePropRoot(entity, record, scene, ownerBoundary, options = {}) {
  const steps = buildPlacePropRootSteps(entity, record, scene, ownerBoundary, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Stepped twin of the place build â€” station/place authored upgrades used to
// pay the whole compose (two instantiatePart calls incl. the overlay,
// staticBatch flush, canonicalize traverse, center/install/Lod/motion legs)
// atomically inside the commit continuation, mid-approach inside live
// flight. Yields between legs pace the build across frames like
// composedShipSteps; `buildTrace.root` carries the partial out for disposal
// when the driving run goes stale mid-build.
export function* buildPlacePropRootSteps(entity, record, scene, ownerBoundary, options = {}, buildTrace = null) {
  const palette = paletteFor(entity || {});
  const root = new THREE.Group();
  const data = entity && entity.data || {};
  const placeId = data.placeId || record.assetId || 'place_prop';
  root.name = `GLTFKit_${placeId}`;
  const isStation = entity && entity.type === 'station';
  root.userData.kind = isStation ? 'station' : 'place';
  root.userData.placeId = placeId;
  root.userData.authoredGeologySkin = hasExplicitAuthoredGeologyPresentation(entity);
  root.userData.assetId = `GLTFKIT_${placeId}`;
  if (isStation && data.archetypeGlb) root.userData.archetypeGlb = data.archetypeGlb;

  const bindings = createBindings();
  const mutableMaterials = new Map();
  // The Cathedral and claim relay authored LODs are uniformly indexed. Keep that topology through
  // their static merges so the runtime does not transform one duplicate vertex per triangle index.
  // Mixed/index-less authored places retain the conservative ordinary path.
  // Repeated static arena/world scenery props (monoliths, rocks, cover furniture) keep one mesh
  // per canonical material instead of folding into a multi-material group mesh, so identical
  // props across the scene share cross-owner InstancedMesh draws via poolStaticPropLeaves.
  const isInstancableStaticProp = !isStation
    && !options.overlayRecord
    && placeId !== WRECK_CATHEDRAL_PLACE_ID
    && placeId !== CLAIM_RELAY_PLACE_ID
    && !isOrchardFrame(entity)
    && !isCeresWorkfleetPlace(entity)
    && !isCeresShipbreakSection(entity)
    && !isLatchActor(entity)
    && !isTallyThreeAssessor(entity);
  root.userData.staticPropPoolEligible = isInstancableStaticProp;
  const staticBatches = createStaticBatchCollector(root, bindings, {
    preserveIndexedGeometry: placeId === WRECK_CATHEDRAL_PLACE_ID
      || placeId === CLAIM_RELAY_PLACE_ID,
    separateMaterialsForInstancing: isInstancableStaticProp,
  });
  const authoredLength = Math.max(record.bounds && record.bounds.size && record.bounds.size[0] || 1, 1e-6);
  // Key the census scale off the resolved record's file stem â€” claimSpecId/claimOwned picks
  // a different file than the entity id chain predicts, and the claim row's own radius
  // reference is the honest scale basis (a claim landmark rock over-scales ~20%).
  const censusRow = modelTruthRow(placeFileStem(record && record.url)) || modelTruthRowForEntity(entity);
  const censusScale = placeDrawScaleFromRow(censusRow, entity);
  const targetRadius = declaredPlaceTargetRadius(entity);
  const authoredEnvelope = Math.max(
    1e-6,
    ...(record.bounds && Array.isArray(record.bounds.size)
      ? record.bounds.size.map((value) => Number(value) || 0)
      : [authoredLength]),
  );
  const scale = resolvePlaceDrawScale(data, {
    entity,
    targetRadius,
    authoredEnvelope,
    censusScale,
  });
  if (buildTrace) buildTrace.root = root;
  yield* instantiatePartSteps(record, root, {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    targetLength: authoredLength * scale,
    label: 'Place',
  }, palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
  const overlayRecord = options.overlayRecord;
  if (overlayRecord) {
    const overlayLength = Math.max(
      overlayRecord.bounds && overlayRecord.bounds.size && overlayRecord.bounds.size[0] || 1,
      1e-6,
    );
    // Row 512: canonical-shell kits are authored inside a station-envelope box. Wrap the
    // instantiate in a fit group that stretches the kit's measured bounds per-axis onto
    // this resolved archetype's authored bounds x the fit margin, centred on the same
    // authored centre â€” so one kit dresses all seven archetypes and still orbits proud
    // of each one's silhouette. Authored Helios overlays share the hub's authored space
    // already and instantiate flat like any second record.
    const overlayFile = stationOverlayFileForEntity(options.admissionEntity || entity);
    let overlayParent = root;
    if (stationOverlayIsEnvelopeFit(overlayFile)) {
      const b = record.bounds;
      const o = overlayRecord.bounds;
      if (b && Array.isArray(b.size) && Array.isArray(b.center)
        && o && Array.isArray(o.size) && Array.isArray(o.center)
        && o.size.every((v) => (Number(v) || 0) > 1e-6)) {
        const fitGroup = new THREE.Group();
        fitGroup.name = 'StationKitEnvelopeFit';
        const fx = (Number(b.size[0]) || 0) / Number(o.size[0]) * STATION_KIT_FIT_MARGIN;
        const fy = (Number(b.size[1]) || 0) / Number(o.size[1]) * STATION_KIT_FIT_MARGIN;
        const fz = (Number(b.size[2]) || 0) / Number(o.size[2]) * STATION_KIT_FIT_MARGIN;
        fitGroup.scale.set(fx, fy, fz);
        fitGroup.position.set(
          scale * ((Number(b.center[0]) || 0) - (Number(o.center[0]) || 0) * fx),
          scale * ((Number(b.center[1]) || 0) - (Number(o.center[1]) || 0) * fy),
          scale * ((Number(b.center[2]) || 0) - (Number(o.center[2]) || 0) * fz),
        );
        root.add(fitGroup);
        overlayParent = fitGroup;
      }
    }
    yield* instantiatePartSteps(overlayRecord, overlayParent, {
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      targetLength: overlayLength * scale,
      label: 'FactionOverlay',
    }, palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
  }
  yield;
  if (record.flightStaticV3 === true) {
    root.userData.spacefaceFlightStaticV3 = true;
    root.userData.flightRenderPackage = {
      schema: 'spaceface.flightRenderPackage.v1',
      route: 'flight-static-v3',
      assetId: record.renderPackage?.assetId || record.assetId,
      contentHash: record.renderPackage?.contentHash || null,
      fallback: false,
      sourcePlanNodes: record.renderPackage?.planNodeCount || null,
      staticLanes: record.primitives?.length || 0,
      dynamicNodes: 0,
    };
  }
  yield* staticBatches.flushSteps();
  yield;
  reconcileMaplessHullMaterialAliases(palette);
  yield* canonicalizeMaplessHullMaterials(root, palette);
  yield;
  normalizePlacePropBindings(bindings);
  yield;
  centerAuthoredPlaceRoot(root, record, scale, orchardPlaceTransform(entity) || latchPlaceTransform(data) || tallyThreePlaceTransform(data) || ceresWorkfleetPlaceTransform(data) || ceresShipbreakTransform(data));
  yield;
  // Stations key on the placeFile stem recorded on the boundary (e.g. place_station_trade_hub),
  // not the GLB's internal assetId.
  installAuthoredApproachYaw(root, entity, ownerBoundary?.userData?.placeId || placeId);
  installWorldSitePresentation(root, entity);
  yield;
  yield* installWreckCathedralOpaqueDepthPrepass(root, placeId, bindings);
  yield* installStationOpaqueDepthPrepass(root, entity, bindings);
  yield* specializeClaimRelayOpaqueMaterials(root, placeId);
  yield;
  installAuthoredLod(root, bindings, null, authoredLevels(record), true);
  yield;
  root.userData.updateLod('lod0');
  if(isLatchActor(entity))root.userData.latchNineAuthoredSource={assetId:record.assetId,file:record.url};
  if(isTallyThreeAssessor(entity))root.userData.tallyThreeAuthoredSource={assetId:record.assetId,file:record.url};
  // Placement snapshots omit non-enumerable occupant generation; bind the live source.
  const motionEntity = isOrchardFrame(entity) ? (options.layoutEntity || entity) : entity;
  if (isOrchardFrame(motionEntity)) recordOrchardAuthoredSource(root, motionEntity, record);
  // Places carrying a sealed motion bank (e.g. the rigged cargo pod) animate off the same
  // entity-keyed driver surface as ships.
  yield* attachAuthoredMotionDriverSteps(root, motionEntity, bindings.authoredMotions);
  yield* installCeresCradleLayoutGuardSteps(root, options.layoutEntity || entity, ownerBoundary);
  if (isCeresWorkfleetPlace(entity)) {
    root.userData.ceresWorkfleetAuthoredSource = { assetId: record.assetId, file: record.url };
  }
  root.userData.authoredSourceEnvelope = authoredEnvelope;
  root.userData.authoredWorldScale = scale;
  root.userData.placeTargetRadius = Number.isFinite(targetRadius) && targetRadius > 0 ? targetRadius : null;

  root.userData.renderContract = {
    version: 1,
    coordinateSystem: '+X forward, +Y up, +Z starboard; authored world scale',
    authoredParts: options.overlayRecord
      ? [record.url, options.overlayRecord.url]
      : [record.url],
    authoredSlots: {
      place: options.overlayRecord ? [record.url, options.overlayRecord.url] : [record.url],
    },
    hookBinding: isOrchardFrame(entity) || isCeresWorkfleetPlace(entity) || isCeresShipbreakSection(entity)
      ? 'SOCKET_* markers retain source-origin mechanical attachment coordinates; simulation owns collision and service'
      : hasExplicitAuthoredGeologyPresentation(entity)
      ? 'SOCKET_* markers remain available; authored mesh is presentation over a simulation-owned asteroid'
      : 'SOCKET_* markers remain available for debug/probes; world-place props are non-sim scenery',
  };
  // Re-stamp the committed envelope from the measured composed root: record.bounds covers only
  // the base part â€” the faction overlay, depth-prepass batches, approach yaw, and authored
  // extensions draw past it (station_helios draws ~549x420 against a ~180 record stamp).
  // entityVisualCullRadius prefers the stamp over its own lazy measurement, so an
  // under-covering stamp would classify the biggest on-glass bodies at a fraction of their
  // drawn reach for the root's whole life.
  // A compose can suspend while another place is measured. The aggregate belongs
  // to this build; only the one-node transform scratch is safe to share.
  const composedPlaceBoundsBox = new THREE.Box3();
  yield* expandComposedPlaceBoundsSteps(root, composedPlaceBoundsBox);
  if (!composedPlaceBoundsBox.isEmpty()) {
    const measuredCenter = composedPlaceBoundsBox.getCenter(new THREE.Vector3());
    const measuredSize = [
      composedPlaceBoundsBox.max.x - composedPlaceBoundsBox.min.x,
      composedPlaceBoundsBox.max.y - composedPlaceBoundsBox.min.y,
      composedPlaceBoundsBox.max.z - composedPlaceBoundsBox.min.z,
    ];
    root.userData.visualBounds = {
      center: [measuredCenter.x, measuredCenter.y, measuredCenter.z],
      size: measuredSize,
    };
    const measuredStem = placeFileStem(record && record.url);
    if (measuredStem && scale > 0) {
      const invScale = 1 / scale;
      measuredPlaceAuthoredBounds.delete(measuredStem);
      measuredPlaceAuthoredBounds.set(measuredStem, {
        center: [measuredCenter.x * invScale, measuredCenter.y * invScale, measuredCenter.z * invScale],
        size: measuredSize.map((value) => value * invScale),
      });
      if (measuredPlaceAuthoredBounds.size > MEASURED_PLACE_AUTHORED_BOUNDS_LIMIT) {
        measuredPlaceAuthoredBounds.delete(measuredPlaceAuthoredBounds.keys().next().value);
      }
    }
  }
  return {
    root,
    authoredParts: options.overlayRecord
      ? [record.url, options.overlayRecord.url]
      : [record.url],
    authoredSlots: {
      place: options.overlayRecord ? [record.url, options.overlayRecord.url] : [record.url],
    },
  };
}

function* specializeClaimRelayOpaqueMaterials(root, placeId) {
  if (!root || placeId !== CLAIM_RELAY_PLACE_ID) return;
  const variants = new Map();
  const roles = new Set();
  let packedOrmMaterialCount = 0;

  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    if (object.isMesh && object.userData?.spacefaceStaticBatch === true && object.material) {
      const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const specialized = sourceMaterials.map((source) => {
        if (!source) return source;
        let variant = variants.get(source);
        if (!variant) {
          // Preserve the source's shader hooks â€” a bare clone() drops own-property
          // onBeforeCompile, and installSingleSamplePackedOrmShader would then capture the
          // dropped default as its chain target instead of the real patch.
          variant = cloneMaterialPreservingShaderHooks(source);
          variant.name = `${source.name || 'ClaimRelayMaterial'}_ClosedFrontPackedOrm`;
          variant.side = THREE.FrontSide;
          variant.userData = {
            ...(source.userData || {}),
            spacefaceClaimRelayClosedSurface: true,
          };
          installSingleSamplePackedOrmShader(variant);
          if (variant.userData.spacefacePackedOrmSingleSample === true) packedOrmMaterialCount += 1;
          const role = String(variant.userData.spacefaceMaterialRole || variant.name || '').trim();
          if (role) roles.add(role);
          variants.set(source, variant);
        }
        return variant;
      });
      object.material = Array.isArray(object.material) ? specialized : specialized[0];
    }
    const kids = object.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }

  root.userData.claimRelayMaterialPolicy = {
    assetId: placeId,
    surfaceContract: 'closed-authored-primitives-front-sided',
    packedOrmContract: 'one-shared-fetch-for-ao-roughness-metalness',
    materialCount: variants.size,
    packedOrmMaterialCount,
    roles: [...roles].sort(),
  };
}

// Authored approach-channel registration. Some authored station packages draw their real
// open flight lane at a fixed bearing inside the GLB, while the collision corridor that
// lane must serve is stamped per-station (data.corridorBearingDeg â†’ proxy ring gap,
// capture lane, berth, autopilot routing). When the two disagree the corridor runs under
// solid roof and the hull vanishes for the whole approach. Rotate the authored city about
// its visual center so the drawn channel lands on the effective corridor bearing.
// Values are the bearing (deg, world atan2(z,x) convention) of the package's open channel,
// measured on the real meshes â€” see scripts/probe-station-occlusion.mjs SF_OCCL_MAP.
const AUTHORED_APPROACH_CHANNEL_DEG = Object.freeze({
  place_station_trade_hub: 250,
});

// The committed approach-yaw for a station placeId, or null when none applies. Shared by the
// compose (installAuthoredApproachYaw) and the pending stand-in arm â€” the marker must draw
// the same yawed silhouette it previews or the approach-channel body snaps at commit.
function authoredApproachYawDegFor(entity, placeId) {
  const channelDeg = AUTHORED_APPROACH_CHANNEL_DEG[placeId];
  if (!Number.isFinite(channelDeg)) return null;
  if (!entity || entity.type !== 'station') return null;
  const manifest = resolveCollisionProxyManifest(entity);
  if (!manifest || !manifest.docking) return null;
  const corridorDeg = effectiveCorridorBearingDeg(manifest, entity);
  if (!Number.isFinite(corridorDeg)) return null;
  const yawDeg = ((corridorDeg - channelDeg + 540) % 360) - 180;
  return yawDeg || null;
}

function installAuthoredApproachYaw(root, entity, placeId) {
  if (!root || !root.isObject3D) return;
  const yawDeg = authoredApproachYawDegFor(entity, placeId);
  if (yawDeg == null) return;
  // Empirically verified on the live renderer: positive rotation.y moves an
  // authored-bearing-Î² feature to world bearing Î² + Î± in this transform chain.
  root.rotation.y = yawDeg * (Math.PI / 180);
  root.userData.authoredApproachYawDeg = yawDeg;
}

function centerAuthoredPlaceRoot(root, record, scale, physical = null) {
  if (!root || !record || !record.bounds) return;
  const center = record.bounds.center || [0, 0, 0];
  const sx = Number(center[0]) || 0;
  const sy = Number(center[1]) || 0;
  const sz = Number(center[2]) || 0;
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  root.position.set(physical ? 0 : -sx * s, physical?.y || 0, physical ? 0 : -sz * s);
  root.userData.visualCenterOffset = { x: -root.position.x, y: sy * s, z: -root.position.z };
  root.userData.visualBounds = {
    center: [
      (Number(record.bounds.center && record.bounds.center[0]) || 0) * s,
      (Number(record.bounds.center && record.bounds.center[1]) || 0) * s,
      (Number(record.bounds.center && record.bounds.center[2]) || 0) * s,
    ],
    size: [
      (Number(record.bounds.size && record.bounds.size[0]) || 0) * s,
      (Number(record.bounds.size && record.bounds.size[1]) || 0) * s,
      (Number(record.bounds.size && record.bounds.size[2]) || 0) * s,
    ],
  };
}

// Use the same vector-first projection as the visible physical material. Multiplying
// projectionMatrix * modelViewMatrix first changes GPU rounding: the color pass then
// fails its own depth coverage in flickering strips as the camera or body moves.
const OPAQUE_DEPTH_VERTEX_SHADER = [
  'void main() {',
  '  #include <begin_vertex>',
  '  #include <project_vertex>',
  '}',
].join('\n');

function* installWreckCathedralOpaqueDepthPrepass(root, placeId, bindings) {
  if (!root || placeId !== WRECK_CATHEDRAL_PLACE_ID) return;
  const sources = [];
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    if (object.isMesh && object.userData?.spacefaceStaticBatch && opaqueDoubleSidedDepthSource(object)) {
      sources.push(object);
    }
    const kids = object.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  if (sources.length === 0) return;

  // The Cathedral is a close-range capital-wreck shell. Its eight authored PBR material groups are
  // already merged into one mesh per LOD, but shading every hidden fragment made the target route
  // GPU-bound. A position-only closed-surface pass preserves exact geometry, LOD choice, and default
  // quality. Genuinely open exposed-alloy components keep ordinary double-sided color/depth writes.
  const closedDepthMaterial = new THREE.ShaderMaterial({
    colorWrite: false,
    depthTest: true,
    depthWrite: true,
    side: THREE.FrontSide,
    toneMapped: false,
    vertexShader: OPAQUE_DEPTH_VERTEX_SHADER,
    fragmentShader: [
      'void main() {',
      '  gl_FragColor = vec4(0.0);',
      '}',
    ].join('\n'),
  });
  closedDepthMaterial.name = 'SF_WreckCathedral_ClosedDepthPrepass';
  closedDepthMaterial.userData.spacefaceMinimalPositionDepthShader = true;
  const prepasses = [];
  const topologyByLod = {};
  for (const source of sources) {
    yield;
    const tags = clonePrimitiveTags(source.userData.spacefaceTags);
    const topology = specializeWreckCathedralDepthTopology(source);
    if (topology) topologyByLod[tags.lod || 'always'] = topology.report;
    const depthSpecs = topology ? [
      {
        role: 'closed-front',
        material: closedDepthMaterial,
        geometry: wreckCathedralDepthGeometryForIndices(source, topology.closedIndices, topology.report),
      },
    ] : [
      {
        role: 'closed-front',
        material: closedDepthMaterial,
        geometry: wreckCathedralDepthGeometryForRoles(source, WRECK_CATHEDRAL_CLOSED_MATERIAL_ROLES),
      },
    ];
    for (const spec of depthSpecs) {
      if (!spec.geometry) continue;
      const prepass = new THREE.Mesh(spec.geometry, spec.material);
      prepass.name = `${source.name}_${spec.role}_DepthPrepass`;
      prepass.position.copy(source.position);
      prepass.quaternion.copy(source.quaternion);
      prepass.scale.copy(source.scale);
      prepass.matrixAutoUpdate = source.matrixAutoUpdate;
      if (!source.matrixAutoUpdate) prepass.matrix.copy(source.matrix);
      prepass.layers.mask = source.layers.mask;
      prepass.frustumCulled = source.frustumCulled;
      prepass.renderOrder = Math.min(-1, source.renderOrder - 1);
      prepass.castShadow = false;
      prepass.receiveShadow = false;
      prepass.visible = source.visible;
      prepass.userData = {
        spacefaceDepthPrepass: true,
        spacefaceDepthRole: spec.role,
        spacefacePartUrl: source.userData.spacefacePartUrl,
        spacefacePartUrls: source.userData.spacefacePartUrls,
        spacefaceTags: tags,
        spacefaceDepthIndexView: true,
      };
      root.add(prepass);
      registerBinding(prepass, tags, bindings);
      prepasses.push(prepass);
    }
  }
  root.userData.opaqueDepthPrepass = {
    assetId: placeId,
    drawables: prepasses.length,
    geometry: 'shared-authored-position-closed-indices',
    material: 'position-only-front-sided',
  };
  root.userData.cathedralDepthTopology = {
    geometry: 'indexed-zero-area-pruned-closed-depth-open-color',
    byLod: topologyByLod,
  };
  root.userData.cathedralSurfaceCulling = specializeWreckCathedralClosedSurfaces(sources);
}

// Stations are the measured overdraw hotspot (see design/perf/w4-depthprepass-REPORT.md):
// the approach pose stacks ~3.7 opaque layers per covered pixel. The engine disables the
// default opaque painter sort (`setOpaqueSort(() => 0)` in renderer.js â€” opaque draw order
// is scene-traversal order, and renderOrder is dead config), so ordering must be structural:
// each prepass mesh is PREPENDED to index 0 of the highest ancestor whose transform chain
// stays static (the place root in practice), drawing before every sibling subtree â€”
// including its own source â€” without reordering existing children.
// Visibility syncs through the same binding buckets the source joins (LOD, damage
// secondary) via cloned tags; only bulkiest occluders participate â€” greebles, hooks,
// transparent canopies, and collision hulls fall through the eligibility gates below.
const STATION_DEPTH_PREPASS_MIN_WORLD_RADIUS = 40;
let stationOpaqueDepthPrepassMaterial = null;

function stationDepthPrepassMaterial() {
  if (!stationOpaqueDepthPrepassMaterial) {
    stationOpaqueDepthPrepassMaterial = new THREE.ShaderMaterial({
      colorWrite: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.FrontSide,
      toneMapped: false,
      vertexShader: OPAQUE_DEPTH_VERTEX_SHADER,
      fragmentShader: [
        'void main() {',
        '  gl_FragColor = vec4(0.0);',
        '}',
      ].join('\n'),
    });
    stationOpaqueDepthPrepassMaterial.name = 'SF_Station_OpaqueDepthPrepass';
    stationOpaqueDepthPrepassMaterial.userData.spacefaceMinimalPositionDepthShader = true;
  }
  return stationOpaqueDepthPrepassMaterial;
}

// A group/mesh qualifies when its depth equals the surface the color pass would write:
// fully opaque, no clip/offset/displacement rewrites, nearest-facing coverage only.
function stationDepthPrepassEligibleMaterial(material) {
  return !!material
    && material.visible !== false
    && material.transparent !== true
    && material.depthWrite !== false
    && (material.depthFunc === undefined || material.depthFunc === THREE.LessEqualDepth)
    && !(Number(material.alphaTest) > 0)
    && (!Number.isFinite(Number(material.opacity)) || Number(material.opacity) >= 1)
    && !material.displacementMap
    && material.polygonOffset !== true
    && (material.side === THREE.FrontSide || material.side === THREE.DoubleSide);
}

const _stationDepthPrepassScale = new THREE.Vector3();

function stationDepthPrepassDynamicNode(object) {
  const userData = object.userData || {};
  const tags = userData.spacefaceTags || {};
  return !!(userData.animated || userData.hlod || userData.spacefaceSocket
    || userData.updateRuntimeState || userData.updateDriveState || userData.updateLod
    || tags.drive || tags.mount || tags.motionGroup);
}

function stationDepthPrepassScope(source, root) {
  // The copied local matrix is only valid while every node between the attach parent and
  // the source stays static â€” climb to the last ancestor before the first dynamic link.
  let scope = source.parent;
  while (scope && scope !== root && !stationDepthPrepassDynamicNode(scope)) {
    scope = scope.parent;
  }
  return scope || source.parent;
}

function* installStationOpaqueDepthPrepass(root, entity, bindings) {
  if (!root || !entity || entity.type !== 'station') return;
  const sources = [];
  const collectStack = [root];
  let visited = 0;
  while (collectStack.length) {
    const object = collectStack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    if (object.isMesh && !object.isSkinnedMesh && !object.isInstancedMesh
      && !object.userData?.spacefaceDepthPrepass
      && object.parent
      && object.onBeforeRender === THREE.Object3D.prototype.onBeforeRender) {
      const geometry = object.geometry;
      if (geometry?.attributes?.position
        && !(geometry.morphAttributes && Object.keys(geometry.morphAttributes).length)) {
        const tags = object.userData?.spacefaceTags || {};
        if (object.visible !== false || tags.lod) {
          // A prepass sibling copies the source's local matrix once â€” only meshes whose own
          // transform never animates qualify (the same markers shouldFreezeStaticChild uses).
          if (!(tags.drive || tags.motionGroup || object.userData?.animated || object.userData?.hlod
            || object.userData?.updateRuntimeState || object.userData?.updateDriveState)) {
            if (!geometry.boundingSphere) geometry.computeBoundingSphere();
            const localRadius = Number(geometry.boundingSphere?.radius) || 0;
            if (localRadius > 0) {
              object.getWorldScale(_stationDepthPrepassScale);
              const worldScale = Math.max(
                Math.abs(_stationDepthPrepassScale.x),
                Math.abs(_stationDepthPrepassScale.y),
                Math.abs(_stationDepthPrepassScale.z),
              );
              if (localRadius * worldScale >= STATION_DEPTH_PREPASS_MIN_WORLD_RADIUS) {
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                if (materials.some(stationDepthPrepassEligibleMaterial)) {
                  sources.push(object);
                }
              }
            }
          }
        }
      }
    }
    const collectKids = object.children || [];
    for (let i = collectKids.length - 1; i >= 0; i--) collectStack.push(collectKids[i]);
  }
  if (!sources.length) return;

  const depthMaterial = stationDepthPrepassMaterial();
  const prepasses = [];
  for (const source of sources) {
    yield;
    const geometry = source.geometry;
    const materials = Array.isArray(source.material) ? source.material : [source.material];
    const groups = Array.isArray(geometry.groups) && geometry.groups.length
      ? geometry.groups
      : [{
        start: 0,
        count: geometry.index ? geometry.index.count : geometry.attributes.position.count,
        materialIndex: 0,
      }];
    const eligibleGroups = groups.filter(
      (group) => stationDepthPrepassEligibleMaterial(materials[group.materialIndex || 0]),
    );
    if (!eligibleGroups.length) continue;
    let depthGeometries;
    if (eligibleGroups.length === groups.length) {
      // Whole mesh qualifies â€” draw the source geometry verbatim, zero extra buffers.
      depthGeometries = [geometry];
    } else if (geometry.index?.array) {
      const index = geometry.index;
      const indices = [];
      for (const group of eligibleGroups) {
        const start = Math.max(0, Number(group.start) || 0);
        const end = Math.min(index.count, start + Math.max(0, Number(group.count) || 0));
        for (let offset = start; offset < end; offset++) indices.push(index.array[offset]);
      }
      if (!indices.length) continue;
      const view = new THREE.BufferGeometry();
      view.setAttribute('position', geometry.getAttribute('position'));
      view.setIndex(new THREE.BufferAttribute(new index.array.constructor(indices), 1, index.normalized));
      view.boundingSphere = geometry.boundingSphere;
      view.boundingBox = geometry.boundingBox;
      view.userData.spacefaceStationDepthIndexView = true;
      depthGeometries = [view];
    } else {
      // Non-indexed groups are contiguous vertex ranges â€” one drawRange view per eligible run.
      depthGeometries = eligibleGroups.map((group) => {
        const view = new THREE.BufferGeometry();
        view.setAttribute('position', geometry.getAttribute('position'));
        view.setDrawRange(Math.max(0, Number(group.start) || 0), Math.max(0, Number(group.count) || 0));
        view.boundingSphere = geometry.boundingSphere;
        view.boundingBox = geometry.boundingBox;
        view.userData.spacefaceStationDepthDrawRange = true;
        return view;
      }).filter((view) => view.drawRange.count > 0);
      if (!depthGeometries.length) continue;
    }
    // Attach into the highest ancestor whose transform chain to the source is static â€”
    // the earlier the prepass draws, the more overlapping geometry it rejects.
    const scope = stationDepthPrepassScope(source, root);
    const local = new THREE.Matrix4();
    for (let node = source; node && node !== scope; node = node.parent) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      local.premultiply(node.matrix);
    }
    const tags = clonePrimitiveTags(source.userData?.spacefaceTags);
    if (tags) delete tags.mount; // a depth shell must never resolve as an attachment target
    for (const depthGeometry of depthGeometries) {
      const prepass = new THREE.Mesh(depthGeometry, depthMaterial);
      prepass.name = `${source.name || 'StationMesh'}_OpaqueDepthPrepass`;
      prepass.matrixAutoUpdate = false;
      prepass.matrix.copy(local);
      prepass.layers.mask = source.layers.mask;
      prepass.frustumCulled = source.frustumCulled;
      prepass.castShadow = false;
      prepass.receiveShadow = false;
      prepass.visible = source.visible;
      prepass.userData = {
        spacefaceDepthPrepass: true,
        spacefaceDepthRole: 'station-occluder',
        spacefacePartUrl: source.userData?.spacefacePartUrl,
        spacefacePartUrls: source.userData?.spacefacePartUrls,
        spacefaceTags: tags,
      };
      // Traversal order is draw order â€” prepend before every other subtree in the scope.
      scope.add(prepass);
      scope.children.splice(scope.children.indexOf(prepass), 1);
      scope.children.unshift(prepass);
      prepass.matrixWorldNeedsUpdate = true;
      registerBinding(prepass, tags, bindings);
      prepasses.push(prepass);
    }
  }
  if (!prepasses.length) return;
  root.userData.stationOpaqueDepthPrepass = {
    drawables: prepasses.length,
    sources: sources.length,
    geometry: 'shared-position-index-views',
    material: 'position-only-front-sided',
    ordering: 'traversal-prepend-before-siblings',
    minWorldRadius: STATION_DEPTH_PREPASS_MIN_WORLD_RADIUS,
  };
}

function specializeWreckCathedralDepthTopology(source) {
  const geometry = source?.geometry;
  const index = geometry?.index;
  const position = geometry?.getAttribute?.('position');
  const materials = Array.isArray(source?.material) ? source.material : [source?.material];
  const groups = Array.isArray(geometry?.groups) ? geometry.groups : [];
  if (!index?.array || !position || groups.length === 0) return null;

  const sourceIndexCount = index.count;
  const retainedIndices = [];
  const retainedGroups = [];
  const closedIndices = [];
  const exposedIndices = [];
  let removedDegenerateTriangles = 0;
  for (const group of groups) {
    const materialIndex = Number(group.materialIndex) || 0;
    const role = String(materials[materialIndex]?.userData?.spacefaceMaterialRole || '')
      .trim().toLowerCase();
    const start = Math.max(0, Number(group.start) || 0);
    const end = Math.min(index.count, start + Math.max(0, Number(group.count) || 0));
    const groupStart = retainedIndices.length;
    for (let offset = start; offset + 2 < end; offset += 3) {
      const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
      if (!staticTriangleHasRenderableArea(position, triangle[0], triangle[1], triangle[2])) {
        removedDegenerateTriangles += 1;
        continue;
      }
      retainedIndices.push(...triangle);
      if (role === 'exposed_alloy') exposedIndices.push(...triangle);
      else closedIndices.push(...triangle);
    }
    const groupCount = retainedIndices.length - groupStart;
    if (groupCount > 0) retainedGroups.push({ start: groupStart, count: groupCount, materialIndex });
  }

  const exposedClosed = classifyClosedStaticTriangleComponents(position, exposedIndices);
  const openIndices = [];
  let closedExposedTriangles = 0;
  let openExposedTriangles = 0;
  for (let triangle = 0; triangle < exposedIndices.length / 3; triangle += 1) {
    const target = exposedClosed[triangle] ? closedIndices : openIndices;
    target.push(
      exposedIndices[triangle * 3],
      exposedIndices[triangle * 3 + 1],
      exposedIndices[triangle * 3 + 2],
    );
    if (exposedClosed[triangle]) closedExposedTriangles += 1;
    else openExposedTriangles += 1;
  }

  const IndexArray = index.array.constructor;
  geometry.setIndex(new THREE.BufferAttribute(new IndexArray(retainedIndices), 1, index.normalized));
  geometry.clearGroups();
  for (const group of retainedGroups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.userData = {
    ...(geometry.userData || {}),
    spacefaceCathedralDepthTopology: true,
    sourceTriangleIndices: sourceIndexCount,
    retainedTriangleIndices: retainedIndices.length,
    removedDegenerateTriangles,
    closedExposedTriangles,
    openExposedTriangles,
  };
  return {
    closedIndices,
    openIndices,
    report: {
      sourceTriangles: sourceIndexCount / 3,
      retainedTriangles: retainedIndices.length / 3,
      removedDegenerateTriangles,
      closedDepthTriangles: closedIndices.length / 3,
      ordinaryOpenColorTriangles: openIndices.length / 3,
      closedExposedTriangles,
      openExposedTriangles,
      colorMaterialGroups: retainedGroups.length,
    },
  };
}

function wreckCathedralDepthGeometryForIndices(source, sourceIndices, report) {
  const geometry = source?.geometry;
  const index = geometry?.index;
  if (!index?.array || !Array.isArray(sourceIndices) || sourceIndices.length === 0) return null;
  const IndexArray = index.array.constructor;
  const depthGeometry = new THREE.BufferGeometry();
  depthGeometry.setAttribute('position', geometry.getAttribute('position'));
  depthGeometry.setIndex(new THREE.BufferAttribute(new IndexArray(sourceIndices), 1, index.normalized));
  depthGeometry.boundingBox = geometry.boundingBox?.clone?.() || null;
  depthGeometry.boundingSphere = geometry.boundingSphere?.clone?.() || null;
  depthGeometry.userData = {
    spacefaceCathedralRoleDepthIndices: true,
    spacefaceCathedralDepthTopology: true,
    sourceIndexCount: Number(report?.sourceTriangles || 0) * 3,
    selectedIndexCount: sourceIndices.length,
  };
  return depthGeometry;
}

function staticTriangleHasRenderableArea(position, a, b, c) {
  const ax = position.getX(a); const ay = position.getY(a); const az = position.getZ(a);
  const abx = position.getX(b) - ax;
  const aby = position.getY(b) - ay;
  const abz = position.getZ(b) - az;
  const acx = position.getX(c) - ax;
  const acy = position.getY(c) - ay;
  const acz = position.getZ(c) - az;
  const crossX = aby * acz - abz * acy;
  const crossY = abz * acx - abx * acz;
  const crossZ = abx * acy - aby * acx;
  const areaSquared = crossX * crossX + crossY * crossY + crossZ * crossZ;
  const abSquared = abx * abx + aby * aby + abz * abz;
  const acSquared = acx * acx + acy * acy + acz * acz;
  const scale = Math.max(abSquared, acSquared, Number.MIN_VALUE);
  return Number.isFinite(areaSquared) && areaSquared > Number.EPSILON * scale * scale * 4;
}

function classifyClosedStaticTriangleComponents(position, indices) {
  const triangleCount = indices.length / 3;
  const parents = Int32Array.from({ length: triangleCount }, (_, index) => index);
  const weldedByVertex = new Map();
  const weldedByPosition = new Map();
  const edges = new Map();
  const find = (value) => {
    let root = value;
    while (parents[root] !== root) root = parents[root];
    while (parents[value] !== value) {
      const next = parents[value];
      parents[value] = root;
      value = next;
    }
    return root;
  };
  const union = (left, right) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parents[b] = a;
  };
  const weldedVertex = (vertexIndex) => {
    if (weldedByVertex.has(vertexIndex)) return weldedByVertex.get(vertexIndex);
    const key = `${position.getX(vertexIndex)},${position.getY(vertexIndex)},${position.getZ(vertexIndex)}`;
    let welded = weldedByPosition.get(key);
    if (welded == null) {
      welded = weldedByPosition.size;
      weldedByPosition.set(key, welded);
    }
    weldedByVertex.set(vertexIndex, welded);
    return welded;
  };

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const a = weldedVertex(indices[triangle * 3]);
    const b = weldedVertex(indices[triangle * 3 + 1]);
    const c = weldedVertex(indices[triangle * 3 + 2]);
    for (const [left, right] of [[a, b], [b, c], [c, a]]) {
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      let owners = edges.get(key);
      if (!owners) {
        owners = [];
        edges.set(key, owners);
      }
      if (owners.length > 0) union(triangle, owners[0]);
      owners.push(triangle);
    }
  }

  const openRoots = new Set();
  for (const owners of edges.values()) {
    if (owners.length === 2) continue;
    for (const triangle of owners) openRoots.add(find(triangle));
  }
  return Array.from({ length: triangleCount }, (_, triangle) => !openRoots.has(find(triangle)));
}

function wreckCathedralDepthGeometryForRoles(source, acceptedRoles) {
  const geometry = source?.geometry;
  const index = geometry?.index;
  const materials = Array.isArray(source?.material) ? source.material : [source?.material];
  const groups = Array.isArray(geometry?.groups) ? geometry.groups : [];
  if (!index?.array || groups.length === 0) return null;

  const selectedGroups = groups.filter((group) => {
    const material = materials[Number(group.materialIndex) || 0];
    const role = String(material?.userData?.spacefaceMaterialRole || '').trim().toLowerCase();
    return acceptedRoles.has(role);
  });
  const count = selectedGroups.reduce((total, group) => total + Number(group.count || 0), 0);
  if (selectedGroups.length === 0 || count <= 0 || count > index.count) return null;

  const IndexArray = index.array.constructor;
  const indices = new IndexArray(count);
  let offset = 0;
  for (const group of selectedGroups) {
    const start = Number(group.start || 0);
    const end = start + Number(group.count || 0);
    indices.set(index.array.subarray(start, end), offset);
    offset += end - start;
  }

  const depthGeometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes || {})) {
    depthGeometry.setAttribute(name, attribute);
  }
  depthGeometry.setIndex(new THREE.BufferAttribute(indices, 1, index.normalized));
  depthGeometry.boundingBox = geometry.boundingBox?.clone?.() || null;
  depthGeometry.boundingSphere = geometry.boundingSphere?.clone?.() || null;
  depthGeometry.userData = {
    spacefaceCathedralRoleDepthIndices: true,
    sourceIndexCount: index.count,
    selectedIndexCount: count,
  };
  return depthGeometry;
}

function opaqueDoubleSidedDepthSource(object) {
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.length > 0 && materials.every((material) => material
    && material.visible !== false
    && material.transparent !== true
    && material.depthWrite !== false
    && (!(Number(material.alphaTest) > 0))
    && (!Number.isFinite(Number(material.opacity)) || Number(material.opacity) >= 1)
    && material.side === THREE.DoubleSide);
}

function specializeWreckCathedralClosedSurfaces(sources) {
  const variants = new Map();
  const frontSideRoles = new Set();
  const retainedDoubleSideRoles = new Set();
  for (const source of sources) {
    const sourceMaterials = Array.isArray(source.material) ? source.material : [source.material];
    const specialized = sourceMaterials.map((material) => {
      const role = String(material?.userData?.spacefaceMaterialRole || '').trim().toLowerCase();
      const closed = WRECK_CATHEDRAL_CLOSED_MATERIAL_ROLES.has(role);
      const open = role === 'exposed_alloy' && material?.side === THREE.DoubleSide;
      if (!closed && !open) {
        return material;
      }
      if (closed) frontSideRoles.add(role);
      if (open) retainedDoubleSideRoles.add(role);
      let variant = variants.get(material);
      if (!variant) {
        // Preserve the source's shader hooks â€” a bare clone() drops own-property
        // onBeforeCompile, and the packed-ORM installer would then capture the dropped
        // default as its chain target instead of the real patch.
        variant = cloneMaterialPreservingShaderHooks(material);
        variant.name = `${material.name || 'CathedralMaterial'}_${closed ? 'ClosedFront' : 'OpenDouble'}`;
        variant.side = closed ? THREE.FrontSide : THREE.DoubleSide;
        variant.depthFunc = closed ? THREE.EqualDepth : THREE.LessEqualDepth;
        variant.depthWrite = !closed;
        variant.userData = {
          ...(material.userData || {}),
          spacefaceCathedralClosedSurfaceCulled: closed,
          spacefaceCathedralEqualDepth: closed,
          spacefaceCathedralOrdinaryOpenDepth: open,
        };
        installSingleSamplePackedOrmShader(variant);
        variant.needsUpdate = true;
        variants.set(material, variant);
      }
      return variant;
    });
    source.material = Array.isArray(source.material) ? specialized : specialized[0];
  }
  return {
    frontSideRoles: [...frontSideRoles].sort(),
    retainedDoubleSideRoles: [...retainedDoubleSideRoles].sort(),
    depthContract: 'closed-prepass-equal-open-color-depth',
  };
}


function normalizePlacePropBindings(bindings) {
  for (const plume of bindings.drivePlumes) {
    if (!plume || !plume.material) continue;
    plume.material.transparent = true;
    plume.material.depthWrite = false;
    if (!Number.isFinite(plume.material.opacity)) plume.material.opacity = 0.55;
    plume.castShadow = false;
    plume.receiveShadow = false;
  }
}

export function buildFallbackPlaceProp(entity, placeFile = '') {
  const data = entity && entity.data || {};
  const placeId = data.placeId || String(placeFile || '').replace(/^places\//, '').replace(/\.glb$/, '');
  const group = new THREE.Group();
  group.name = `SF_PlaceFallback_${placeId}`;
  group.userData.kind = 'place';
  group.userData.placeId = placeId;
  group.userData.renderContract = {
    assetBoundary: 'GLTFKit v1 â€” authored world-place prop fallback',
    gracefulFallback: true,
  };
  // Alien Ecology program (doc 03): the infestation kit is procedural-only for the slice â€”
  // `alien_growth_<module>` placeIds resolve to organic geometry instead of an empty group.
  if (placeId.startsWith('alien_growth_')) {
    group.add(buildAlienGrowthProp(placeId, data.scale ? data.scale * 10 : entity && entity.radius));
  }
  // Verge-Layer machine layer (doc 07): `machine_<prop>` placeIds resolve to pale-metal
  // machine geometry â€” procedurally distinct from the organic kit on purpose.
  if (placeId.startsWith('machine_')) {
    group.add(buildMachineProp(placeId, data.scale ? data.scale * 10 : entity && entity.radius));
  }
  return group;
}

function getFallbackPlaceGeometry() {
  if (!fallbackPlaceGeometry) fallbackPlaceGeometry = markSharedFallbackGeometry(new THREE.BoxGeometry(1, 1, 1));
  return fallbackPlaceGeometry;
}

function getFallbackStationCoreGeometry() {
  if (!fallbackStationCoreGeometry) fallbackStationCoreGeometry = markSharedFallbackGeometry(new THREE.CylinderGeometry(0.42, 0.5, 0.72, 10));
  return fallbackStationCoreGeometry;
}

function getFallbackStationRingGeometry() {
  if (!fallbackStationRingGeometry) fallbackStationRingGeometry = markSharedFallbackGeometry(new THREE.TorusGeometry(0.82, 0.055, 10, 36));
  return fallbackStationRingGeometry;
}

function getFallbackStationSparGeometry() {
  if (!fallbackStationSparGeometry) fallbackStationSparGeometry = markSharedFallbackGeometry(new THREE.BoxGeometry(0.16, 0.12, 0.72));
  return fallbackStationSparGeometry;
}

// Hidden bounds/debug proxy: identical on every composed hull, so one shared box uploads once
// and the residency census stamps a single resident buffer for the whole fleet. Both shared
// flags ride on it (owner-local sets check spacefaceSharedFallback, teardown traversals check
// spacefaceSharedAsset) and dispose is a no-op â€” a retiring hull must never kill it.
function getBoundsProxyGeometry() {
  if (!boundsProxyGeometry) {
    boundsProxyGeometry = markSharedFallbackGeometry(new THREE.BoxGeometry(1.8, 0.72, 1.18));
    boundsProxyGeometry.userData.spacefaceSharedAsset = true;
    boundsProxyGeometry.dispose = () => {};
  }
  return boundsProxyGeometry;
}

// Shared fallbacks are module-lifetime objects: owner-local sets skip them by flag and any
// teardown path that disposes blind (flight-template finalize included) hits the no-op â€”
// a retiring owner or evicted template must never take a shared buffer down with it.
function markSharedFallbackGeometry(geometry) {
  geometry.userData = { ...(geometry.userData || {}), spacefaceSharedFallback: true };
  geometry.dispose = () => {};
  return geometry;
}

function fallbackPlaceColor(placeId, paletteClass) {
  const token = String(placeId || '');
  if (String(paletteClass || '').toLowerCase() === 'anomaly') return 0x8d66ff;
  if (String(paletteClass || '').toLowerCase() === 'fringe') return 0xff5c5c;
  if (String(paletteClass || '').toLowerCase() === 'belt') return 0xffb35c;
  if (token.includes('asteroid') || token.includes('debris') || token.includes('hulk')) return 0x7b8794;
  return 0x39d0ff;
}

const warnedUnresolvedStationPlaceIds = new Set();

function warnUnresolvedStationPlaceId(entity, id, rescue) {
  const key = String(id);
  if (warnedUnresolvedStationPlaceIds.has(key)) return;
  warnedUnresolvedStationPlaceIds.add(key);
  const data = entity && entity.data || {};
  const label = data.stationId || data.name || (entity && entity.id) || 'station';
  console.warn(
    `[partsLibrary] station place id '${key}' is not in the place registry (${label});`
    + ` resolving ${rescue} instead`,
  );
}

// Keep this narrow predicate in parity with visualFactory's Last Shift selector.
// Importing visualFactory here would cycle the asset loader and prewarm graph.
const LAST_SHIFT_PLACE_FILES = Object.freeze({
  fairlead: 'places/place_last_shift_fairlead.glb',
  cargo: 'places/place_aftermath_aft_cargo_module.glb',
  recorder: 'pods/pod_47a_evidence_spindle.glb',
});
function lastShiftPlaceFile(entity) {
  const data = entity?.data;
  if (entity?.type !== 'wreck' || data?.persistenceOwner !== LAST_SHIFT.persistenceOwner
    || data.lastShiftSiteId !== LAST_SHIFT.siteId
    || !Object.hasOwn(LAST_SHIFT_PLACE_FILES, data.lastShiftClueId)
    || data.lastShiftBodyKey !== lastShiftBodyKey(data.lastShiftClueId)) return null;
  return LAST_SHIFT_PLACE_FILES[data.lastShiftClueId];
}

function placeFileForEntity(entity) {
  // The runaway crucible uses this measured Forge body in physics as well.
  // Keep its beacon simulation identity; presentation is an authored machine.
  if (entity?.data?.storyPropKind === 'runaway_kiln') return 'wholeships/kilnback.glb';
  // The pilgrimage bell is salvaged machinery, with a real flared bell body.
  if (entity?.data?.storyPropKind === 'eighth_bell') return 'places/place_aftermath_deb_ore_freighter_drive_bell.glb';
  if (isOrchardFrame(entity)) return ORCHARD_FRAME_FILE;
  if(isLatchActor(entity))return LATCH_PLACE_FILE;
  if(isTallyThreeAssessor(entity))return TALLY_THREE_PLACE_FILE;
  const data = entity && entity.data || {};
  if (isCeresWorkfleetPlace(entity)) return ceresWorkfleetPlaceFile(entity);
  if (isCeresShipbreakSection(entity)) return CERES_SHIPBREAK_FILES[data.placeId];
  if (entity && entity.type === 'asteroid' && !hasExplicitAuthoredGeologyPresentation(entity)) return null;
  const claimSpecializationFile = CLAIM_SPECIALIZATION_PLACE_FILE_BY_ID[String(data.claimSpecId || '')];
  if (claimSpecializationFile) return claimSpecializationFile;
  if (data.claimOwned === true) return 'places/place_claim_outpost_base.glb';
  const id = String(
    data.archetypeGlb || data.landmarkGlb || data.placeId || data.assetId || '',
  ).replace(/^places\//, '').replace(/\.glb$/, '');
  if (id) {
    const remasterFile = OPENING_DOCK_HULK_DEBRIS_PLACE_FILE_BY_ID[id];
    if (remasterFile) return remasterFile;
    // The family maps are flag-gated so random dressing rows cannot leak into kit/wreck bodies.
    // Authored set pieces are the opposite case: a POI or world one-off that NAMES a family body
    // was placed deliberately (the great tanker in Helios, the resonant cathedral gantry), so the
    // placement flags admit them â€” otherwise they spawn as permanently invisible markers.
    // Stations are excluded: their own type-total fallback below owns station bodies, and a
    // landmark station must never resolve as a dressing prop.
    // CR-BERTH-1: a faction-berth piece (crib row or consigned hulk) is a deliberately authored
    // placement the same way â€” admit it on a berthId that resolves to a real authored berth row,
    // not a bare truthy key (job payloads stamp unrelated berth ids on their own data).
    const authoredSetPiece = entity.type !== 'station'
      && (data.worldOneOff === true || data.landmark === true || data.poi === true
        || (data.berthId != null && !!factionBerthById(data.berthId)));
    // The Tally Three body is the Ceres assessor's by default (isTallyThreeAssessor above) and is
    // deliberately absent from the general place maps so random dressing cannot borrow it. An
    // authored placement that NAMES it â€” the Variance Pier's crib at Sedna â€” was placed on purpose,
    // so it resolves; without this the pier's paper-trail machine was an invisible prop.
    if (authoredSetPiece && id === 'place_tally_three') return TALLY_THREE_PLACE_FILE;
    if (data.everydaySpaceKit === true || authoredSetPiece) {
      const kitFile = EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[id];
      if (kitFile) return kitFile;
    }
    if (data.wreckAftermath === true || authoredSetPiece) {
      const wreckFile = WRECK_AFTERMATH_PLACE_FILE_BY_ID[id];
      if (wreckFile) return wreckFile;
    }
    const explicitFile = PLACE_FILE_BY_ID[id]
      || (PLACE_FILES.includes(`places/${id}.glb`) ? `places/${id}.glb` : null);
    if (explicitFile) return explicitFile;
  }
  // PQ-193.12: a station the player can reach must never fall through to the procedural
  // fat-cylinder-plus-hoops body. The station catalog type vocabulary is total over
  // STATION_TYPES -> places/place_station_<type>.glb and every gate/wormhole ring is the authored
  // jump ring, so resolution is total even when a record forgets or mistypes its archetype tag.
  if (entity && entity.type === 'station') {
    if (data.isGate === true || data.isWormhole === true) {
      if (id) warnUnresolvedStationPlaceId(entity, id, 'the authored jump ring');
      return 'places/place_gate_jump_ring.glb';
    }
    const typeId = String(data.stationTypeId || '');
    if (typeId && PLACE_FILE_BY_ID[`place_station_${typeId}`]) {
      if (id) warnUnresolvedStationPlaceId(entity, id, 'the authored station family body');
      return `places/place_station_${typeId}.glb`;
    }
  }
  return null;
}

// A request deduped onto a still-queued job may carry urgency the first ask did not (the
// decode-runway kick's residencyRole). The job's priority already re-grades at admit, so
// merge only caller-provided option fields â€” undefined never clobbers, and a frozen or
// admitted job's bag is left alone.
function mergeQueuedJobOptions(queuedJob, request) {
  const target = queuedJob && queuedJob.options;
  const incoming = request && request.options;
  if (!target || !incoming || !Object.isExtensible(target)) return;
  for (const optionKey of Object.keys(incoming)) {
    // admissionEpoch is boundary-scoped â€” a merge can join a different boundary's job (the
    // byKey site), where a stamped epoch would poison that job's own commit. Only a
    // same-boundary join carries it, via carryAdmissionEpochToJoinedJob.
    if (optionKey === 'admissionEpoch') continue;
    // Visible grading is monotonic: a job already posted to the glass lane must not be
    // demoted by a later off-glass ask â€” promoteInFlightJobAdmissionVisible mirrors this.
    if (optionKey === 'admissionVisible') {
      if (incoming.admissionVisible === true) target.admissionVisible = true;
      continue;
    }
    if (incoming[optionKey] !== undefined) target[optionKey] = incoming[optionKey];
  }
}

// A same-boundary dedupe join IS the newest admission â€” the joiner's residencyOptionsForBoundary
// already minted its options against the bumped admissionEpoch, so the joined job must carry it
// or the stale-commit guard drops this run's mount with no replacement committer (boundary stuck
// 'loading'). Never call this for a different-boundary join (the byKey site): the epoch counter
// lives on each boundary's own userData.
function carryAdmissionEpochToJoinedJob(joinedJob, request) {
  const incomingEpoch = request && request.options && request.options.admissionEpoch;
  if (incomingEpoch == null || !joinedJob) return;
  // An in-flight job's options were rebuilt at admit â€” the caller's request bag lives on
  // requestOptions and must carry the same epoch or anything still reading it (a re-enqueued
  // request, the joiner-mint bookkeeping) sees a stale counter.
  const bags = joinedJob.requestOptions && joinedJob.requestOptions !== joinedJob.options
    ? [joinedJob.options, joinedJob.requestOptions]
    : [joinedJob.options];
  for (const target of bags) {
    if (target && Object.isExtensible(target)) {
      // Never downgrade: a re-enqueued request can carry an epoch minted before the boundary's
      // latest re-mark (e.g. a byKey-deferred joiner resuming its original bag after the
      // boundary re-admitted). Writing it would strand the job â€” the strict-equality commit
      // guards would drop the live run's only committer.
      target.admissionEpoch = Math.max(Number(target.admissionEpoch) || 0, incomingEpoch);
    }
  }
}

// A same-boundary re-request joins whichever lifecycle the job is in: queued jobs merge the
// option bag (the same monotonic admissionVisible promote the enqueue path applies), in-flight
// jobs take the flag-only promote.
function regradeJoinedJobAdmissionVisible(joinedJob, request) {
  if (joinedJob && joinedJob.lifecycle === 'queued') mergeQueuedJobOptions(joinedJob, request);
  else promoteInFlightJobAdmissionVisible(joinedJob, request);
}

// An admitted job's option bag stays frozen except one field: a request that dedupes onto it
// knowing the boundary is on readable glass promotes admissionVisible. The per-part prefetch
// chain reads job.options.admissionVisible at each post, so the flag re-grades the remaining
// decode tail visible â€” the per-part mirror of deadlineJoin on a single task.
function promoteInFlightJobAdmissionVisible(existingJob, request) {
  if (!existingJob || existingJob.lifecycle !== 'in-flight') return;
  const target = existingJob.options;
  if (!target || target.admissionVisible === true || !Object.isExtensible(target)) return;
  if (request && request.options && request.options.admissionVisible === true) {
    target.admissionVisible = true;
  }
}

export function enqueueBoundaryUpgrade(scene, job) {
  const state = upgradeQueueState(scene);
  if (!job || !job.boundary) return Promise.resolve({ status: 'invalid-upgrade-request' });
  const runtime = authoredRuntimeFor(scene);
  if (runtime) authoredRuntimeByBoundary.set(job.boundary, runtime);
  const boundaryJob = state.byBoundary.get(job.boundary);
  if (boundaryJob) {
    if (boundaryJob.lifecycle === 'queued') mergeQueuedJobOptions(boundaryJob, job);
    else promoteInFlightJobAdmissionVisible(boundaryJob, job);
    carryAdmissionEpochToJoinedJob(boundaryJob, job);
    return boundaryJob.completion;
  }
  if (!boundaryBelongsToScene(job.boundary, scene)) {
    return Promise.resolve({ status: 'cancelled-before-queue', boundary: job.boundary });
  }
  // A live survival run admits the arena's fight roster, not the staging sector's far dressing.
  // Refusing at enqueue keeps the boundary armed ('awaiting-authored-admission'), so the ordinary
  // approach trigger re-requests it if the player ever closes to the fight-fit envelope â€” and
  // anything still deferred re-requests when the run ends and the sector returns.
  // The loading composition explicitly names these subjects for the first picture and regrades
  // their queued work as visible. Do not let the survival off-glass policy refuse that admission:
  // restoring the boundary to awaiting-authored-admission leaves no promise to settle the opening
  // wait, which then times out on a subject it already admitted into the composition.
  if (job.options?.admissionVisible !== true
      && survivalDefersArenaDressingJob(job.entity, authoredRuntimeState(scene))) {
    return Promise.resolve({ status: 'deferred-arena-dressing', boundary: job.boundary });
  }
  // Cool off after an admit re-grade evict. Skipped only while the stamp is fresh AND the
  // exact keep domain still fails on a fresh request â€” glass-law re-requests and a genuinely
  // re-approaching entity pass the same predicate the admit gate runs and post normally.
  const evictedAt = job.boundary.userData && job.boundary.userData.upgradeRegradeEvictedAt;
  if (Number.isFinite(evictedAt)
      && monotonicNow() - evictedAt < AUTHORED_REGRADE_REPOST_COOLDOWN_MS
      && !runwayWantedDomain(job.entity, {
        admissionVisible: !!(job.options && job.options.admissionVisible === true),
        priority: authoredUpgradePriority(job),
        runtimeState: authoredRuntimeState(scene),
      })) {
    return Promise.resolve({ status: 'regrade-evict-cooloff', boundary: job.boundary });
  }
  // The cap binds a sustained oscillation episode, not a lifetime tally: refusals older than
  // the decay window belong to a resolved graze and must not demote a later genuine approach
  // to glass-time admission for the rest of the boundary's mounted life.
  const restoreLastAt = job.boundary.userData && job.boundary.userData.regradeRestoreLastAt;
  const regradeRestores = Number.isFinite(restoreLastAt)
    && monotonicNow() - restoreLastAt > AUTHORED_REGRADE_RESTORE_DECAY_MS
    ? 0
    : (job.boundary.userData && (job.boundary.userData.regradeRestoreCount | 0));
  if (regradeRestores >= AUTHORED_REGRADE_REPOST_MAX
      && !runwayWantedBeyondHorizon(job.entity, {
        admissionVisible: !!(job.options && job.options.admissionVisible === true),
        priority: authoredUpgradePriority(job),
        runtimeState: authoredRuntimeState(scene),
      })) {
    return Promise.resolve({ status: 'regrade-evict-cooloff', boundary: job.boundary });
  }
  let resolveCompletion;
  const completion = new Promise((resolve) => { resolveCompletion = resolve; });
  const queuedJob = {
    ...job,
    priority: authoredUpgradePriority(job),
    key: authoredUpgradeKey(job),
    sequence: state.nextSequence++,
    assetUrls: authoredUpgradeAssetUrls(job),
    estimatedBytes: authoredUpgradeEstimatedBytes(job),
    completion,
    resolveCompletion,
    completionSettled: false,
    lifecycle: 'queued',
    boundaryToken: {},
  };
  const keyedJob = state.byKey.get(queuedJob.key);
  if (keyedJob) {
    if (jobStillNeeded(state, keyedJob)) {
      if (keyedJob.lifecycle === 'queued') mergeQueuedJobOptions(keyedJob, job);
      else promoteInFlightJobAdmissionVisible(keyedJob, job);
      // The shared job only commits its own boundary â€” the joiner's boundary sits 'loading'
      // with no committer (its trigger disarmed, no sweep re-arms it): a permanent stand-in on
      // e.g. station HLOD's dual-boundary nesting. Re-enqueue the joiner once the shared job
      // settles â€” byKey has already been cleared by then, so it queues as its own job and the
      // decode is cache-warm.
      return keyedJob.completion.then(() => {
        // The parked job's epoch was minted at its first request; if the boundary re-admitted
        // under a newer epoch since, the re-enqueue must carry the newest counter or the
        // resumed commit drops at the stale-run guard with no replacement committer.
        const boundaryEpoch = job.boundary && job.boundary.userData
          && job.boundary.userData.admissionEpoch;
        if (boundaryEpoch != null) {
          job.options = {
            ...(job.options || {}),
            admissionEpoch: Math.max((job.options && job.options.admissionEpoch) || 0, boundaryEpoch),
          };
        }
        return enqueueBoundaryUpgrade(scene, job);
      });
    }
    if (keyedJob.lifecycle === 'queued') {
      const staleIndex = state.jobs.indexOf(keyedJob);
      if (staleIndex >= 0) state.jobs.splice(staleIndex, 1);
      cancelQueuedJob(state, keyedJob);
    }
    // An admitted job owns its decode/compile/upload group until its all-settled completion. Leave
    // it running; the serial lane holds this replacement queued, and the identity-guarded map
    // cleanup below cannot delete the replacement when the old job finally settles.
  }
  const insertionIndex = state.jobs.findIndex((candidate) => candidate.priority > queuedJob.priority);
  if (insertionIndex < 0) state.jobs.push(queuedJob);
  else state.jobs.splice(insertionIndex, 0, queuedJob);
  state.byBoundary.set(queuedJob.boundary, queuedJob);
  state.byKey.set(queuedJob.key, queuedJob);
  upgradeTokensByBoundary.set(queuedJob.boundary, queuedJob.boundaryToken);
  if (state.firstFlightHandoffHold === true && firstFlightHoldPassJob(state, queuedJob)) {
    primeNextAuthoredAssetPlan(state);
  }
  if (!state.running) processUpgradeQueue(state);
  else scheduleNextUpgradeFrame(state);
  return completion;
}

function invalidateScheduledUpgradeFrame(state) {
  if (!state) return false;
  state.frameScheduleToken = (Number(state.frameScheduleToken) || 0) + 1;
  const invalidated = state.frameScheduled === true;
  state.frameScheduled = false;
  // The pending callback that would have consumed this marker is being dropped â€” a stale bypass
  // flag must not reorder the next unrelated admission.
  state.stallBypassShipPass = false;
  return invalidated;
}

/**
 * Continue/load handoff cohort: finish at most one queued heavy boundary while loading still owns
 * the picture, then hold the remaining queue until the first playable paint releases it.
 *
 * The hold is checked when the callback executes, not when it is scheduled, so a loading rAF cannot
 * race mode handover and synchronously compose inside the first flight display callback.
 */
export async function prepareFirstQueuedAuthoredBoundaryForOpening(scene) {
  const state = upgradeQueueState(scene);
  state.openingHandoffHold = true;
  invalidateScheduledUpgradeFrame(state);

  // Hulls-only loading must not let a leftover FX compile own the opening barrier. A prior
  // ambient job can still be in flight when the cohort starts; awaiting it burned the whole
  // first-picture budget on CI software GL (GPU_RESIDENCY_UNAVAILABLE / authored boundary
  // cohort timed out) while the player hull and stations stayed queued. Prefer an in-flight
  // hull/glass/contact job; otherwise fall through and admit one from the restricted lane.
  const live = authoredRuntimeState(scene);
  const inFlight = [...state.byBoundary.values()].find((job) => {
    if (!job || job.lifecycle !== 'in-flight') return false;
    if (state.loadingHullsOnly !== true) return true;
    return isLoadingHullUpgradeJob(job)
      || entityIsOnReadableGlass(job.entity, live)
      || openingFrameAdmissionPriority(job.entity, live) !== null
      || loadingContactOwnsFlightGate(job.entity, live);
  });
  if (inFlight) {
    await inFlight.completion;
    return { prepared: true, source: 'in-flight', key: inFlight.key };
  }

  for (const job of [...state.jobs]) {
    if (jobStillNeeded(state, job)) continue;
    const index = state.jobs.indexOf(job);
    if (index >= 0) state.jobs.splice(index, 1);
    cancelQueuedJob(state, job);
  }
  if (state.jobs.length === 0) {
    state.running = false;
    publishUpgradeDiagnostics(state);
    return { prepared: false, source: 'empty' };
  }

  const completion = admitNextUpgradeJob(state);
  if (!completion || typeof completion.then !== 'function') {
    return { prepared: false, source: 'unavailable' };
  }
  const result = await completion;
  return { prepared: true, source: 'queued', result };
}

export function isLoadingHullUpgradeJob(job) {
  const entity = job && job.entity;
  if (!entity) return false;
  if (entity.isPlayer === true) return true;
  // A station is the biggest authored body in most sectors and the one the player steers toward.
  // Leaving it out of the hulls-only cohort meant the jump/Continue cook admitted every hull and
  // then parked the destination station behind the leftover-FX hold. Authored `fx` places stay
  // out: those are exactly the leftover compiles this cohort exists to defer.
  return entity.type === 'ship' || entity.type === 'place' || entity.type === 'station';
}

/** Release the bounded handoff hold after the first playable picture has painted or startup aborts. */
export function resumeAuthoredUpgradeQueueAfterOpening(scene) {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return false;
  const held = state.openingHandoffHold === true || state.firstFlightHandoffHold === true;
  state.openingHandoffHold = false;
  state.firstFlightHandoffHold = false;
  state.firstFlightDressingHoldOnly = false;
  state.firstFlightPrefetchJob = null;
  if (state.heldShipWakeTimer != null) clearTimeout(state.heldShipWakeTimer);
  state.heldShipWakeTimer = null;
  if (state.stalledHogWakeTimer != null) clearTimeout(state.stalledHogWakeTimer);
  state.stalledHogWakeTimer = null;
  state.loadingHullsOnly = false;
  scheduleNextUpgradeFrame(state);
  return held;
}

/** F9 / Continue: admit restored hulls, keep leftover entity:fx compiles held. */
export function resumeAuthoredUpgradeQueueForLoadingHulls(scene) {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return false;
  state.openingHandoffHold = false;
  state.firstFlightHandoffHold = false;
  state.firstFlightDressingHoldOnly = false;
  state.firstFlightPrefetchJob = null;
  if (state.heldShipWakeTimer != null) clearTimeout(state.heldShipWakeTimer);
  state.heldShipWakeTimer = null;
  if (state.stalledHogWakeTimer != null) clearTimeout(state.stalledHogWakeTimer);
  state.stalledHogWakeTimer = null;
  state.loadingHullsOnly = true;
  scheduleNextUpgradeFrame(state);
  return true;
}

/** Stop leftover FX upgrades from publishing during the first flight presents. */
export function holdAuthoredUpgradeQueueForFirstFlight(scene, options = {}) {
  // A loading cohort can still discover required hulls after the cook has finished.
  // Keep its restricted lane open until flight actually begins.
  if (options.loading === true) return resumeAuthoredUpgradeQueueForLoadingHulls(scene);
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return false;
  if (options.onlyLoadingHulls === true && state.loadingHullsOnly !== true) return false;
  // The opening cohort's broad hold is over at the first-flight boundary. Carrying it into
  // flight masks the selective ship lane below, even though firstFlightHandoffHold still fences
  // every non-ship job until the regular release latch.
  state.openingHandoffHold = false;
  state.firstFlightHandoffHold = true;
  state.firstFlightDressingHoldOnly = false;
  state.loadingHullsOnly = false;
  invalidateScheduledUpgradeFrame(state);
  scheduleNextUpgradeFrame(state);
  return true;
}

/**
 * Narrow the first-flight hold to dressing once the first playable frame has painted. A hull
 * or any body the player can hit is a contact, not dressing â€” a mid-flight spawn that parks
 * behind leftover place/fx compiles for the full handoff window shows exactly the hole this
 * packet exists to kill (a colliding ship stuck as a marker for ~20 s). Dressing itself still
 * waits out the handoff window so leftover compiles cannot land inside the first presents.
 */
export function releaseAuthoredUpgradeFirstFlightContactHold(scene) {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state || state.retired) return false;
  if (state.firstFlightHandoffHold !== true || state.firstFlightDressingHoldOnly === true) return false;
  state.firstFlightDressingHoldOnly = true;
  invalidateScheduledUpgradeFrame(state);
  scheduleNextUpgradeFrame(state);
  return true;
}

function upgradeQueueState(scene) {
  let state = upgradeQueuesByScene.get(scene);
  if (!state) {
    state = {
      scene,
      jobs: [],
      running: false,
      inFlight: 0,
      frameScheduled: false,
      frameScheduleToken: 0,
      heldShipWakeTimer: null,
      stalledHogWakeTimer: null,
      firstFlightPrefetchJob: null,
      openingHandoffHold: false,
      firstFlightHandoffHold: false,
      firstFlightDressingHoldOnly: false,
      stallBypassShipPass: false,
      loadingHullsOnly: false,
      lateSkips: 0,
      byBoundary: new Map(),
      byKey: new Map(),
      nextSequence: 0,
      diagnostics: {
        schema: 'spaceface.authoredUpgradeDiagnostics.v1',
        jobs: [],
        activeJobs: 0,
        maxConcurrentJobs: 0,
        activeAdmissionSlots: 0,
        maxConcurrentAdmissionSlots: 0,
        maxConcurrentDecode: 0,
        activePlannedBytes: 0,
        peakActivePlannedBytes: 0,
        partLoads: [],
      },
    };
    if (scene && scene.userData) scene.userData.authoredUpgradeDiagnostics = state.diagnostics;
    upgradeQueuesByScene.set(scene, state);
  }
  return state;
}

export function authoredUpgradePriority(job) {
  const entity = job && job.entity;
  if (entity && entity.isPlayer === true) return 0;
  const live = authoredRuntimeState(job?.boundary);
  // A hostile ship inside the camera's fight-fit envelope is being acted on now: it outranks the
  // critical starting hub and every dressing job. Recomputed on each admission, so a hostile that
  // closes the distance promotes while it waits; nothing in flight is ever pre-empted.
  const combatant = combatantAdmissionPriority(entity, live);
  if (combatant !== null) return combatant;
  // The opening picture's own bodies are deadline work too: visible admissions outrank the
  // hidden flight-stock reserve, while the reserve still runs ahead of ambient dressing.
  if (job?.options?.admissionVisible === true && job?.options?.prepareFoundryInstance !== true) return 0.65;
  // Next-round and opening flight-stock models are required before the wave can spawn:
  // give ship stock fixed priority ahead of ambient dressing/runway work in every mode
  // (loading, flight, and paused between-round screens), and keep geology ahead of dressing.
  if (job?.options?.prepareFoundryInstance === true) {
    return entity?.type === 'asteroid' ? 1.35 : 0.75;
  }
  if (isCriticalHubInCurrentSector(entity, live && live.world && live.world.currentSectorId)) return 1;
  const gate = boundPacketGate(job, live);
  if (gate && gateNeedsArrivalAdmission(gate, live)) return 1.25;
  const background = backgroundUpgradePriority(job);
  // A sector arrival hands this queue the destination's whole authored population in one burst, and
  // steady-flight admission is serial, so queue order decides what the player sees first. Staged
  // arrival bodies grade by how far they are from the player *now* â€” the queue is re-sorted at
  // every admission, and the destination is staged while the player is still in the sector they
  // are leaving, so a distance measured at staging time would just be the width of the jump.
  if (!job || !job.options || job.options.sectorArrivalBody !== true) return background;
  const player = live && live.entities && live.playerId != null
    ? live.entities.get(live.playerId)
    : null;
  const hint = sectorArrivalPriorityHint(planarRangeWU(job.entity, player));
  return typeof hint === 'number' ? Math.min(background, hint) : background;
}

function backgroundUpgradePriority(job) {
  const liveState = authoredRuntimeState(job?.boundary);
  const entity = job && job.entity;
  if (!entity) return 10;
  // The activity runtime's R0_GLASS tier is the strict "the player is already
  // looking at this body" signal â€” an undrawn authored owner on the glass cannot
  // wait behind a locked target, an off-glass hostile, or arrival dressing that
  // merely enqueued first. Only the player, live fight-fit combatants and the
  // critical-hub gate (checked above, in authoredUpgradePriority) stay ahead.
  // Re-graded on every pick, so a body that crosses the glass while queued
  // promotes itself instead of waiting out the background backlog. Checked
  // before the mode gate: the load window has no flight rungs, and a glass body
  // the opening frame shows is exactly the set the belt tail left compiling
  // behind staged furniture. The strict band, not readable glass: explicit-focus
  // owners (player, locked target) carry their own rungs and must not tie the
  // on-glass set from off the frame.
  if (entityIsOnAuthoredGlassBand(entity, liveState)) return 1.5;
  // The law of the glass as an admission rung (ZERO_TO_HERO 5.12): a body the
  // composed frame shows outranks every body it does not â€” load window included,
  // where the arrival distance grade used to be the only ordering left and near
  // station furniture buried the visible set. Fails closed with no composed
  // camera, so the distance grades survive untouched until the frame exists.
  const shown = openingFrameAdmissionPriority(entity, liveState);
  if (shown !== null) return shown;
  if (!liveState || liveState.mode !== 'flight') return 10;
  if (liveState.player && liveState.player.targetId === entity.id) return 2;
  if (entity.team === 1) return 3;
  if (entityIsOnscreen(entity, liveState)) return 4;
  // A hull the admission policy itself flags as due â€” inside the authored prefetch
  // disc, or closing inside the promote horizon â€” parked at rung 10 starves behind
  // every ambient arrival the serial queue keeps feeding (observed 93â€“281 s
  // 'loading' parks on inbound ships): its authored body lands only after the hull
  // crosses the glass. Grade it above ambient. Same pure predicate and horizon the
  // renderer's isEntityAuthoredUpgradeRelevant ends on (partsLibrary cannot import
  // renderer.js â€” the cycle is documented at authoredLiveTableCamera).
  // Payloads are hulls on the same horizon â€” the renderer's deadline classifier and the
  // readable-contact predicate both include them: a jettisoned pod towed into frame starves
  // identically at rung 10 while its capsule waits behind ambient work.
  if (entityRidesAuthoredRunway(entity)
      && willEntityEnterAuthoredUpgradeRunway(entity, liveState, {
        horizonSeconds: authoredRunwayHorizonSeconds(entity),
      })) return 5;
  return 10;
}

// Serial-lane authored riders the runway grade + bypass + release clauses all agree on.
// The set is exactly the entity types that feed enqueueBoundaryUpgrade's four producers
// (ship :2748, payload :2910, place-driven stations/fx/geology :3507/:3659) plus the
// wreck/drone types that mount the same packaged bodies through direct loadPart â€” vacuous
// but harmless members kept so the predicate names "authored packaged body" in one place.
function entityRidesAuthoredRunway(entity) {
  return !!(entity && (entity.type === 'ship' || entity.type === 'wreck'
    || entity.type === 'drone' || entity.type === 'station' || entity.type === 'payload'
    || entity.type === 'fx' || hasExplicitAuthoredGeologyPresentation(entity)));
}

function entityIsAuthoredRunwayInbound(entity, live) {
  return !!(entityRidesAuthoredRunway(entity) && live
    && willEntityEnterAuthoredUpgradeRunway(entity, live, {
      // Stations ride the decode runway (13.5s), hulls the promote horizon (7.5s) â€” a
      // station due inside its own runway but outside the promote horizon must still
      // grade inbound here or a wedged non-ship slot hides it behind the 120s stall bound.
      horizonSeconds: authoredRunwayHorizonSeconds(entity),
    }));
}

const authoredRuntimeByScene = new WeakMap();
const authoredRuntimeByRenderer = new WeakMap();
const authoredRuntimeByBoundary = new WeakMap();

/** Bind the presentation owner's live state accessor before requesting authored visuals. */
export function bindAuthoredPartsRuntime(renderer, scene, getState) {
  const runtime = { renderer, scene, getState };
  authoredRuntimeByScene.set(scene, runtime);
  authoredRuntimeByRenderer.set(renderer, runtime);
  return () => {
    if (authoredRuntimeByScene.get(scene) === runtime) authoredRuntimeByScene.delete(scene);
    if (authoredRuntimeByRenderer.get(renderer) === runtime) authoredRuntimeByRenderer.delete(renderer);
  };
}

function authoredRuntimeFor(owner) {
  for (let object = owner; object; object = object.parent) {
    const runtime = authoredRuntimeByScene.get(object) || authoredRuntimeByBoundary.get(object);
    if (runtime) return runtime;
  }
  return authoredRuntimeByRenderer.get(owner);
}

function readAuthoredRuntime(runtime) {
  if (!runtime) return authoredRuntimeState();
  return authoredRuntimeByScene.get(runtime.scene) === runtime
    && authoredRuntimeByRenderer.get(runtime.renderer) === runtime
    ? runtime.getState() : null;
}

function authoredRuntimeState(owner) {
  const runtime = authoredRuntimeFor(owner);
  if (runtime) return readAuthoredRuntime(runtime);
  return globalThis && globalThis.window && globalThis.window.SF
    ? globalThis.window.SF.state || null
    : null;
}

// The first-flight guard protects leftover places and FX from linking into the opening picture.
// It must not park a combat/contact ship that has reached the readable glass: that leaves its
// zero-draw admission boundary (and the temporary marker) where a ship should be for 20 seconds.
// A complete NPC body can spend several seconds in decode and pipeline preparation. Start queued
// runway ships before the contact reaches the glass instead of making the player watch that work.
function firstFlightReadableContactKind(entity) {
  const type = entity && entity.type;
  if (type === 'ship' || type === 'station' || type === 'wreck'
      || type === 'drone' || type === 'payload' || type === 'asteroid'
      || type === 'beacon') return true;
  return type === 'place' && placeFileForEntity(entity) !== null;
}
function firstFlightClosingToward(entity, player, live) {
  const dx = Number(entity && entity.pos && entity.pos.x) - Number(player && player.pos && player.pos.x);
  const dz = Number(entity && entity.pos && entity.pos.z) - Number(player && player.pos && player.pos.z);
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance) || distance <= 0) return false;
  // Ledger rows carry their motion in the itinerary schedule â€” stored vel is zeroed â€” so
  // both reads go through the itinerary-aware lane; plain entities fall back to raw vel.
  const playerVel = closingVelocity(player, live);
  const entityVel = closingVelocity(entity, live);
  const relativeX = playerVel.x - entityVel.x;
  const relativeZ = playerVel.z - entityVel.z;
  return (dx * relativeX + dz * relativeZ) / distance > 0;
}
// The hold's own runway reach is narrower than the steady-state authored prefetch radius:
// the opening admits the contacts about to become readable (~700 WU at the reference
// table speed), while the wider prefetch horizon exists to pre-warm the decode pipeline.
// A refactor that fused the two radii let rim-band ambient work outrank true contacts.
const FIRST_FLIGHT_SHIP_ADMISSION_RADIUS_WU = 700;
function firstFlightReadableShipJob(job) {
  const live = authoredRuntimeState(job?.boundary);
  const render = live && live.render;
  const entity = job && job.entity;
  const player = live && live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(live.playerId)
    : null;
  const runwayDistance = planarRangeWU(entity, player);
  return !!(live && live.mode === 'flight' && render
    && Number.isFinite(render.firstPlayableFrameAt)
    && render.sectorShellAdmission !== true
    && entity && firstFlightReadableContactKind(entity) && entity.alive !== false
    // Submission includes a ship whose outline intersects the glass even when its pivot does
    // not. The frustum center-point helper can say false while its marker is already drawn.
    && (entityIsOnReadableGlass(entity) || entity.mesh?.visible === true
      || (entity.activity?.presentationTier === PRESENTATION_TIER.R1_RUNWAY
        && ((runwayDistance !== null && runwayDistance <= FIRST_FLIGHT_SHIP_ADMISSION_RADIUS_WU)
          || (firstFlightClosingToward(entity, player, live)
            && willEntityEnterAuthoredUpgradeRunway(entity, live, {
              // The normal ladder admits the same contact the moment its surface crosses the
              // authored prefetch radius with no closing requirement â€” a non-closing ship in
              // that rim band is a stand-in hole if the hold pins it shorter.
              radius: authoredPrefetchRadius(tableTravelSpeed(live)),
              horizonSeconds: TABLE_DECODE_RUNWAY_SECONDS,
            }))))));
}

// Same readable-glass test as the ship variant but type-agnostic: during the handoff
// hold an on-glass station/wreck/place job is also a literal hole in the picture
// (PQ-193.12 forbids drawing its procedural fallback), so it earns the pass behind any
// readable ship rather than waiting out the whole ~20s hold. The owner must still be a
// recognized authored contact â€” an artless place has nothing to draw, so deferring it
// costs the opening frame nothing while its decode work yields to real contacts.
// World POIs are fx rows (including dressing-table rows), not type "place".
// Only a live, explicitly mapped POI earns this glass-only carve-out; ambient FX
// retain the handoff hold and POIs do not inherit the ship runway-distance pass.
function firstFlightAuthoredPoiJob(job, live) {
  const entity = job && job.entity;
  const data = entity && entity.data;
  if (entity?.type !== 'fx' || data?.poi !== true
      || typeof data.poiId !== 'string' || !data.poiId
      || !(data.placeId || data.landmarkGlb)
      || !placeFileForEntity(entity)
      || live?.entities?.get?.(entity.id) !== entity) return false;
  const options = job.options || {};
  const sectorId = options.sectorId || entity.homeSectorId || data.homeSectorId || data.sectorId;
  if (sectorId && sectorId !== live.world?.currentSectorId) return false;
  if (live.render?.liveSectorGpuAdmission === true || options.signal?.aborted) return false;
  const epoch = job.boundary?.userData?.admissionEpoch;
  if (options.admissionEpoch != null && epoch != null && options.admissionEpoch !== epoch) return false;
  try {
    if (typeof options.isResidencyOwnerActive === 'function'
        && options.isResidencyOwnerActive() !== true) return false;
  } catch (_) { return false; }
  return entityIsOnReadableGlass(entity, live);
}

function firstFlightReadableGlassJob(job) {
  const live = authoredRuntimeState(job?.boundary);
  const render = live && live.render;
  const entity = boundPacketGate(job, live) || job?.entity;
  return !!(live && live.mode === 'flight' && render
    && Number.isFinite(render.firstPlayableFrameAt)
    && render.sectorShellAdmission !== true
    && entity && entity.alive !== false
    && (firstFlightReadableContactKind(entity) || firstFlightAuthoredPoiJob(job, live))
    && (entityIsOnReadableGlass(entity) || entity.mesh?.visible === true));
}

function gateNeedsArrivalAdmission(gate, live) {
  if (entityIsOnAuthoredGlassBand(gate, live)) return true;
  const autopilot = live.nav?.autopilot;
  if (autopilot?.active !== true) return false;
  if (autopilot.targetEntityId != null) return autopilot.targetEntityId === gate.id;
  const target = autopilot.target;
  return !!(target && gate.pos && target.x === gate.pos.x && target.z === gate.pos.z);
}

// Once the first paint has narrowed the hold to dressing, anything the player can hit passes
// immediately: hulls and every colliding body â€” a solid asteroid or parked station waiting out
// the window is the same "crash into nothing" hole a marker-ship is.
function firstFlightContactReleaseJob(job) {
  const entity = job && job.entity;
  return !!(entity && entity.alive !== false
    && (firstFlightReadableContactKind(entity) || entity.collides === true));
}

function firstFlightHoldPassJob(state, job) {
  return firstFlightReadableGlassJob(job)
    || firstFlightReadableShipJob(job)
    || (state && state.firstFlightDressingHoldOnly === true && firstFlightContactReleaseJob(job));
}

// Equal-priority ties break toward what the player can hit (STREAM-BUILD-1): a solid body
// closing on the player, then solids by distance, then ships by distance, then dressing â€”
// enqueue order used to let queued dressing starve an inbound ship. Ranking only moves jobs
// inside a priority rung; the rungs themselves still express deadline vs ambient.
function authoredUpgradeContactRank(job, live) {
  const entity = job && job.entity;
  if (!entity || entity.alive === false || !live || live.mode !== 'flight') return 3;
  const player = live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(live.playerId) : null;
  if (entity.collides === true) {
    return player && firstFlightClosingToward(entity, player, live) ? 0 : 1;
  }
  return entity.type === 'ship' ? 2 : 3;
}

// The drawn envelope leads the pivot: a freighter's far edge counts, not just its centre.
function authoredUpgradeContactEdge(job, live) {
  const entity = job && job.entity;
  const player = live && live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(live.playerId) : null;
  const dist = planarRangeWU(entity, player);
  if (dist === null) return Infinity;
  const radius = Number(entity && entity.radius);
  return dist - (Number.isFinite(radius) && radius > 0 ? radius : 0);
}

function scheduleHeldShipWake(state) {
  if (!state || state.retired || state.heldShipWakeTimer != null || state.jobs.length === 0) return;
  state.heldShipWakeTimer = setTimeout(() => {
    state.heldShipWakeTimer = null;
    scheduleNextUpgradeFrame(state);
  }, 100);
  state.heldShipWakeTimer.unref?.();
}

function firstFlightShipCanPassBusyPlace(state) {
  if (!state || state.firstFlightHandoffHold !== true || state.inFlight !== 1
      || !state.jobs.some((job) => firstFlightHoldPassJob(state, job))) return false;
  const active = [...state.byBoundary.values()].filter((job) =>
    job.lifecycle === 'in-flight' && job.serialSlotReleased !== true);
  // A slow hub/place upload may remain in flight long after the opening shell has gone. Reserve
  // one additional serial ship slot for that case. A detached ship that already released its CPU
  // slot may still be linking GPU pipelines and must not block the next visible contact.
  return active.length === 1 && active[0].entity?.type !== 'ship';
}

// OWNER 2026-09-29 ("a ship will be a box and then it'll be a ship"): in steady flight the serial
// lane is concurrency 1, so one station / place / rock job â€” a trade hub is an 82 MB GLB whose
// decode has sat in flight for minutes (ledger D48) â€” held every ship behind it, and the player
// watched stand-ins for as long as it took. The first-flight hold already grants one extra ship
// slot past a busy non-ship job; steady flight gets the same grant for the body the player is
// already looking at (rung â‰¤ on-glass), widened to cover runway-inbound riders due inside
// their own horizon (a hull 6s out held behind a healthy 3-minute station decode still pops
// as a marker â€” the deadline is real even when the holder isn't stalled). Bounding the pass
// to active â‰¤ limit keeps at most one extra job riding beside one non-ship job, so the
// widened grant cannot chain composes the way the serial lane exists to prevent. The glass
// law is type-agnostic â€” the loading hold and the late-present throttle already exempt ANY
// on-glass body â€” so an on-glass or inbound station/place earns the pass the same way a
// ship does, while the in-flight guard keeps the serial ship invariant intact.
const STEADY_SHIP_PASS_MAX_PRIORITY = 1.5;
// The request side admits broad (any glassR+visual crossing inside the runway posts a job);
// a transient graze that never reaches the authored window leaves a queued job consuming a
// serial slot for a dead compose+residency cycle. Re-grade runway-class jobs once more at
// admit: unless the job carries glass law (admissionVisible, urgent grade, or already on
// readable glass), evict it when the tight grade-side predicate says the entity is no longer
// inbound â€” graded at a widened horizon so a rim-skimming borderline keeps its slot instead
// of oscillating out and re-arming the whole request a poll later.
const ADMIT_REGRADE_HORIZON_GRACE = 1.5;
// ~2x the residency poll cadence: inside this window the request side declines to re-post a
// boundary whose job the re-grade just evicted, while the same keep clauses still fail â€” a
// sustained rim-grazer otherwise repeats postâ†’primeâ†’evict on every poll.
const AUTHORED_REGRADE_REPOST_COOLDOWN_MS = 500;
function runwayWantedDomain(entity, { admissionVisible = false, priority = Infinity, runtimeState = authoredRuntimeState() } = {}) {
  if (!entityRidesAuthoredRunway(entity)) return true;
  if (admissionVisible === true) return true;
  if (priority <= STEADY_SHIP_PASS_MAX_PRIORITY) return true;
  const live = runtimeState;
  if (!live || live.mode !== 'flight') return true;
  if (entityIsOnReadableGlass(entity, live)) return true;
  // Unmeasurable geometry is not evidence of departure â€” keep the slot rather than
  // evict a job the predicate simply cannot grade (no pos on either end).
  const player = live.entities && live.playerId != null ? live.entities.get(live.playerId) : live.player;
  if (!entity.pos || !(player && player.pos)) return true;
  return willEntityEnterAuthoredUpgradeRunway(entity, live, {
    horizonSeconds: authoredRunwayHorizonSeconds(entity) * ADMIT_REGRADE_HORIZON_GRACE,
  });
}
function jobRunwayRegradeStillWanted(state, job) {
  return runwayWantedDomain(job && job.entity, {
    admissionVisible: !!(job && job.options && job.options.admissionVisible === true),
    runtimeState: authoredRuntimeState(state.scene),
    priority: authoredUpgradePriority(job),
  });
}
// A rim-grazer oscillating across the runway horizon reposts â†’ primes â†’ evicts â†’ restores at
// ~1-2/s forever: the request-side cooloff only binds while the keep domain still fails, and
// an entity inside the horizon always qualifies. `runwayWantedDomain` minus its horizon
// clause is the hard-evidence floor a capped boundary's repost must clear â€” real need
// (admissionVisible, steady priority, actual glass) posts; drift alone does not.
const AUTHORED_REGRADE_REPOST_MAX = 3;
// The cap exists for a sustained repost/refuse churn inside one oscillation episode; episodes
// are separated by minutes, so a refusal history older than this window no longer counts â€”
// otherwise two distant grazes permanently demote every later approach to glass-time admission.
const AUTHORED_REGRADE_RESTORE_DECAY_MS = 30000;
function runwayWantedBeyondHorizon(entity, { admissionVisible = false, priority = Infinity, runtimeState = authoredRuntimeState() } = {}) {
  if (!entityRidesAuthoredRunway(entity)) return true;
  if (admissionVisible === true) return true;
  if (priority <= STEADY_SHIP_PASS_MAX_PRIORITY) return true;
  const live = runtimeState;
  if (!live || live.mode !== 'flight') return true;
  if (entityIsOnReadableGlass(entity, live)) return true;
  const player = live.entities && live.playerId != null ? live.entities.get(live.playerId) : live.player;
  return !entity.pos || !(player && player.pos);
}
// An evicted job cleans up synchronously, but nothing downstream of the request remembers the
// verdict â€” the next residency poll would re-post the same boundary immediately. Stamp the
// boundary so the request side cools off while the same keep clauses still fail.
function armRegradeEvictCooloff(job) {
  const boundary = job && job.boundary;
  if (boundary && boundary.userData) boundary.userData.upgradeRegradeEvictedAt = monotonicNow();
}
function queuedGlassLawJobStillNeeded(state, job) {
  return !!(job && job.entity && jobStillNeeded(state, job)
    && (authoredUpgradePriority(job) <= STEADY_SHIP_PASS_MAX_PRIORITY
      // Runway-inbound riders grade nearly-on-glass for the pass too: a hull due inside
      // the promote horizon held behind a wedged non-ship crosses the glass as a marker
      // long before the 120s stall bound â€” the pop the runway grade exists to prevent.
      || entityIsAuthoredRunwayInbound(job.entity, authoredRuntimeState(state.scene))));
}
function steadyFlightShipCanPassBusyPlace(state) {
  if (!state || state.firstFlightHandoffHold === true || state.openingHandoffHold === true
      || state.inFlight < 1) return false;
  const live = authoredRuntimeState(state.scene);
  if (!live || live.mode !== 'flight') return false;
  if (!state.jobs.some((job) => queuedGlassLawJobStillNeeded(state, job))) return false;
  const active = [...state.byBoundary.values()].filter((job) =>
    job.lifecycle === 'in-flight' && job.serialSlotReleased !== true);
  // Bound the grant to one overlap: a granted pass leaves the lane over-full only while the
  // extra job still holds a serial slot, so demanding active â‰¤ limit makes the pass single-shot.
  // Without it, a run of non-ship â‰¤1.5 jobs (critical hubs rung ahead of everything) keeps
  // `every(non-ship)` true forever and chains N full composes â€” the measured combat stall the
  // serial lane exists to prevent.
  return active.length > 0 && active.length <= authoredUpgradeConcurrencyLimit(state.scene)
    && active.every((job) => job.entity?.type !== 'ship');
}

// Steady flight runs the serial lane at concurrency 1, so a job whose inner await never settles
// (a wedged decode/transcode/residency park â€” the critical-hub job sat in flight ~11 min behind
// place_station_trade_hub.glb and starved every combat ship queued behind it) would block the
// lane for the rest of the session. Past this bound the same one-extra-slot escape the
// first-flight hold grants applies in steady flight too â€” for every in-flight job, ship or not,
// that has outlived any plausible upload window.
const AUTHORED_UPGRADE_NONSHIP_STALL_MS = AUTHORED_ASYNC_DEADLINE_MS;
// The bypass feeds on-glass holes only: a body already drawn as a marker cannot wait the
// ambient stall bound behind a wedged job. The serial-slot invariant still only yields to
// dead lanes â€” this tightens how long 'plausibly alive' lasts when the picture is missing.
const AUTHORED_UPGRADE_GLASS_STALL_BYPASS_MS = 30000;
// These bounds are plausibility windows tuned for hardware. On a software rasterizer a legitimate
// meshopt/KTX2 decode + pipeline compile runs on the same CPU the frame loop needs, so a whole-ship
// admission can exceed the hardware deadline while still progressing â€” it then settles
// 'unavailable' mid-run (observed ship_mule on CI software GL), and every stall abort restarts the
// decode from zero. Software hosts get a wider window (still inside the visual-stability probe's
// 360s resolve budget); a genuinely wedged lane is still aborted, capped, and settled.
const AUTHORED_UPGRADE_SOFTWARE_BOUND_MS = 240000;
// Stall aborts re-admit for a fresh decode; a genuinely wedged decoder produces the same hang
// every cycle, so the abort+re-admit loop is capped and the boundary settles on its fallback.
const AUTHORED_UPGRADE_STALL_ABORT_LIMIT = 3;
const STALLED_HOG_WAKE_MS = 5000;

function jobIsStalledInFlight(job, nowMs, boundMs = AUTHORED_UPGRADE_NONSHIP_STALL_MS) {
  if (!job || job.lifecycle !== 'in-flight') return false;
  const startedAt = Number(job.inFlightAtMs);
  return Number.isFinite(startedAt) && nowMs - startedAt >= boundMs;
}

function authoredUpgradeSoftwareRenderer(live = authoredRuntimeState()) {
  return live?.render?.gpu?.tier === 'software';
}

function upgradeGlassStallBoundMs(live = authoredRuntimeState()) {
  return authoredUpgradeSoftwareRenderer(live)
    ? AUTHORED_UPGRADE_SOFTWARE_BOUND_MS
    : AUTHORED_UPGRADE_GLASS_STALL_BYPASS_MS;
}

/** Shared watchdog threshold decision, exposed for focused admission-lifecycle checks. */
export function authoredUpgradeStallVerdict(job, nowMs, live = authoredRuntimeState(job?.boundary)) {
  const boundMs = job?.entity && entityIsOnReadableGlass(job.entity, live)
    ? upgradeGlassStallBoundMs(live)
    : AUTHORED_UPGRADE_NONSHIP_STALL_MS;
  return { boundMs, stalled: jobIsStalledInFlight(job, nowMs, boundMs) };
}

function authoredUpgradeAdmissionDeadlineMs(live) {
  return authoredUpgradeSoftwareRenderer(live)
    ? AUTHORED_UPGRADE_SOFTWARE_BOUND_MS
    : AUTHORED_ASYNC_DEADLINE_MS;
}

function queuedShipJobStillNeeded(state, job) {
  return !!(job && job.entity && job.entity.type === 'ship' && jobStillNeeded(state, job));
}

/**
 * One queued on-glass body may pass the concurrency cap while every unreleased in-flight job is
 * stalled past the bound. The admit path hoists the needed job to the head when it fires (the
 * stallBypassShipPass marker), so a stale hog can never farm the lane behind ordinary dressing
 * jobs, and a live ship admission still blocks the bypass â€” the serial ship invariant only
 * yields to dead lanes.
 */
function stalledHogsCanPassShip(state) {
  if (!state || state.firstFlightHandoffHold === true || state.openingHandoffHold === true) {
    return false;
  }
  if (!state.jobs.some((job) => queuedGlassLawJobStillNeeded(state, job))) return false;
  const active = [...state.byBoundary.values()].filter((job) =>
    job.lifecycle === 'in-flight' && job.serialSlotReleased !== true);
  if (!active.length) return false;
  const now = monotonicNow();
  return active.every((job) => jobIsStalledInFlight(job, now, upgradeGlassStallBoundMs(authoredRuntimeState(state.scene))));
}

/**
 * The queue only re-enters on a scheduled frame, and a wedged in-flight job never schedules one â€”
 * poll at a slow cadence while any in-flight job exists so the stall bypass can fire once the
 * bound is crossed and its diagnostic can close on schedule.
 */
function armStalledHogWake(state) {
  // Owns its own timer field: scheduleHeldShipWake's 100ms wake must never wait behind this
  // slow poll, and either callback re-arms what it still needs via scheduleNextUpgradeFrame.
  if (!state || state.retired) return;
  // Overlap releases only the CPU slot. Its detached GPU work still needs owner/deadline
  // cancellation until the admission actually settles.
  const active = [...state.byBoundary.values()].filter((job) =>
    job.lifecycle === 'in-flight'
    && (job.serialSlotReleased !== true
      || job.upgradeDiagnostic?.endedAtMs == null
      || !(job.boundary && job.boundary.userData
        && authoredCommittedBoundaryStatus(job.boundary.userData.authoredAssetState))));
  if (!active.length) {
    if (state.stalledHogWakeTimer != null) clearTimeout(state.stalledHogWakeTimer);
    state.stalledHogWakeTimer = null;
    return;
  }
  if (state.stalledHogWakeTimer != null) return;
  state.stalledHogWakeTimer = setTimeout(() => {
    state.stalledHogWakeTimer = null;
    abortStalledOrInactiveUpgradeJobs(state);
    scheduleNextUpgradeFrame(state);
  }, STALLED_HOG_WAKE_MS);
  state.stalledHogWakeTimer.unref?.();
}

/**
 * Abort the actual admission, rather than only closing its diagnostic. The admission race
 * settles the completion and releases its serial slot even when the underlying await wedges.
 * The poll also notices owners that leave while no decode/compile promise makes progress.
 * A job stalled past the glass bound while its owner sits on the readable glass â€” or past the
 * non-ship bound anywhere â€” is abandoned (its decode/transcode wedged, a lane that can
 * otherwise block for the session, ledger D48's 11-minute critical-hub): the manual abort
 * marks the boundary for readmission so the ordinary relevance poll re-requests it at its
 * natural rung; url::slot decode dedupe makes the re-entry share whatever the wedged attempt
 * already decoded, and a late settle of the abandoned promise is a bookkeeping no-op â€”
 * the job is already out of byBoundary/byKey and its completion is settled.
 */
// Hidden sector-prepared roots have no onBeforeRender trigger and ordinary sector
// requests deliberately skip them. Carry the existing readable-glass scheduling class
// into their live admission options without changing visibility or publication authority.
function boundPacketGate(job, live) {
  const entity = job?.entity;
  const boundary = job?.boundary;
  const data = boundary?.userData;
  if (entity?.type !== 'station' || entity.data?.isGate !== true || data?.combatActorEpoch == null) return null;
  const actor = representativeActorForId(live, entity.id);
  const life = entity.occupantGeneration;
  const sectorId = actor?.data?.homeSectorId || actor?.data?.sectorId;
  return actor && actor.alive !== false && Number.isSafeInteger(life)
    && actor.occupantGeneration === life && data.presentationOccupantGeneration === life
    && data.presentationEntityId === entity.id && data.combatActorEpoch === live.render.combatActors.epoch
    && sectorId === live.world?.currentSectorId
    && actor.mesh === boundary ? actor : null;
}

export function promoteReadableAdmission(job) {
  const live = authoredRuntimeState(job?.boundary);
  const options = job && job.options;
  if (!live || live.mode !== 'flight' || live.render?.sectorShellAdmission === true || live.render?.liveSectorGpuAdmission === true
      || !options || options.admissionVisible === true || !Object.isExtensible(options)
      || job.admission?.signal.aborted || !job.isAdmissionOwnerActive?.()) return false;
  const gate = boundPacketGate(job, live);
  const entity = gate || job.entity;
  if (!gate && ((entity?.data?.isGate === true && job.boundary?.userData?.combatActorEpoch != null)
      || live.entities?.get?.(entity?.id) !== entity)) return false;
  const sectorId = options.sectorId || job.entity?.homeSectorId
    || job.entity?.data?.homeSectorId || job.entity?.data?.sectorId;
  if (sectorId && sectorId !== live.world?.currentSectorId) return false;
  const epoch = job.boundary?.userData?.admissionEpoch;
  if (options.admissionEpoch != null && epoch != null && options.admissionEpoch !== epoch) return false;
  if (!entityIsOnReadableGlass(entity, live)) return false;
  options.admissionVisible = true;
  return true;
}

function abortStalledOrInactiveUpgradeJobs(state) {
  const now = monotonicNow();
  for (const job of state.byBoundary.values()) {
    if (job.lifecycle !== 'in-flight' || !job.admission || job.admission.signal.aborted) continue;
    if (!job.isAdmissionOwnerActive()) {
      job.admission.abort('Authored visual preparation owner became inactive');
      continue;
    }
    // Reuse the existing bounded owner watchdog: a staged body may approach after
    // admission, with no live mesh available to re-request its remaining work.
    promoteReadableAdmission(job);
    const stall = authoredUpgradeStallVerdict(job, now);
    if (stall.stalled) {
      // The stall verdict closes the job's 'running' diagnostic on schedule â€” an aborted
      // job's completion settles 'aborted-stalled' while its record keeps the watchdog
      // verdict, and a still-live job stalls only the record, never healthy in-flight work.
      if (job.upgradeDiagnostic && job.upgradeDiagnostic.status === 'running') {
        job.upgradeDiagnostic.status = 'stalled-slot-released';
      }
      finishUpgradeDiagnostic(state, job, job.upgradeDiagnostic);
      // A job whose serial slot already released is parked in detached GPU prep â€” aborting it
      // rescues nothing (the slot is free) and would re-mark its 'authored-prepared' boundary
      // 'awaiting-authored-admission', duplicating the whole compose+compile+upload it already
      // paid. That protection only holds while the boundary actually reached a committed state:
      // a released job wedged earlier ('loading'/'compiling-pipelines') pins its promise past the
      // readmission gate â€” neither status is a READMISSION status â€” leaving a permanent resolving
      // marker on glass (observed 278 s parked on readable glass). Abort those the same as an
      // unreleased job so the relevance poll re-requests the boundary.
      const releasedButUncommitted = job.serialSlotReleased === true
        && !(job.boundary && job.boundary.userData
          && authoredCommittedBoundaryStatus(job.boundary.userData.authoredAssetState));
      if (job.serialSlotReleased !== true || releasedButUncommitted) {
        abortStalledUpgradeJob(state, job);
      }
    }
  }
}

function abortStalledUpgradeJob(state, job) {
  if (!job || job.lifecycle !== 'in-flight') return false;
  job.lifecycle = 'aborted-stalled';
  job.abortedStalled = true;
  // The promise's own finally skips the serial decrement once serialSlotReleased reads true â€”
  // single accounting, even though the abandoned run settles whenever it unwinds. A job whose
  // slot already released must not decrement twice (the settle watchdog now also aborts those
  // when their boundary never committed).
  if (job.serialSlotReleased !== true) state.inFlight = Math.max(0, state.inFlight - 1);
  job.serialSlotReleased = true;
  state.diagnostics.activeAdmissionSlots = state.inFlight;
  cleanupQueuedJob(state, job);
  // The abandoned run may sit on a decoder task that will never settle â€” every later request
  // deduping onto it wedges identically. Drop the unfinished task entries (and the boundary's
  // pending requests on them) so the readmission decodes fresh. Union the mint-stamped list
  // with a fresh plan derivation: ship decodes re-derive the plan at task start (identity can
  // mutate mid-flight), so the wedged url::slot may sit under urls the mint list no longer names.
  authoredPlanMemo.delete(job);
  const partRoot = isReleaseAssetMode(job && job.options || {}) ? PART_RELEASE_ROOT : PART_ROOT;
  const dropUrls = new Set(authoredUpgradeAssetUrls(job));
  for (const file of Object.values(authoredUpgradePlan(job)).flat()) dropUrls.add(`${partRoot}${file}`);
  dropWedgedAuthoredTasks(job.renderer, [...dropUrls], job.boundary);
  const abortCount = (Number(job.boundary && job.boundary.userData.stallAbortCount) || 0) + 1;
  if (job.boundary && job.boundary.userData) job.boundary.userData.stallAbortCount = abortCount;
  if (job.boundary && job.boundary.parent && abortCount <= AUTHORED_UPGRADE_STALL_ABORT_LIMIT) {
    markAuthoredBoundaryForReadmission(job.boundary, 'upgrade-stall-abort');
  } else if (job.boundary && job.boundary.parent) {
    // Genuine decoder wedge: re-decoding produced the same hang every cycle â€” cap the retry
    // loop and settle the boundary on its fallback rather than burning decode slots forever.
    job.boundary.userData.authoredAssetState = 'unavailable';
    job.boundary.userData.authoredFailureReason = 'upgrade-stall-abort-cap';
    setPresentationAdmission(job.entity, PRESENTATION_ADMISSION.unavailable);
  } else if (job.boundary && job.boundary.userData) {
    // A detached boundary can't mark-readmit (nothing polls a detached owner), but it may
    // remount later â€” leave it re-requestable: 'aborted-stalled' is in no readmission set and
    // the stale authoredUpgradePromise would short-circuit every future request.
    delete job.boundary.userData.authoredUpgradePromise;
    job.boundary.userData.authoredAssetState = 'awaiting-authored-admission';
    job.boundary.userData.authoredReadmissionReason = 'upgrade-stall-abort-detached';
  }
  settleUpgradeJob(job, 'aborted-stalled');
  scheduleNextUpgradeFrame(state);
  return true;
}

export function cancelAuthoredUpgradeQueue(scene, reason = 'scene-retired') {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return false;
  state.retired = true;
  upgradeQueuesByScene.delete(scene);
  invalidateScheduledUpgradeFrame(state);
  if (state.heldShipWakeTimer != null) {
    clearTimeout(state.heldShipWakeTimer);
    state.heldShipWakeTimer = null;
  }
  if (state.stalledHogWakeTimer != null) {
    clearTimeout(state.stalledHogWakeTimer);
    state.stalledHogWakeTimer = null;
  }
  for (const job of [...state.jobs]) {
    const index = state.jobs.indexOf(job);
    if (index >= 0) state.jobs.splice(index, 1);
    cancelQueuedJob(state, job);
  }
  for (const job of [...state.byBoundary.values()]) {
    if (job && job.lifecycle === 'in-flight' && job.admission && !job.admission.signal.aborted) {
      job.admission.abort(reason);
    }
  }
  state.running = state.inFlight > 0 || state.diagnostics.activeJobs > 0;
  publishUpgradeDiagnostics(state);
  return true;
}

const _deadlineGlassDelta = { x: 0, z: 0 };

function entityOnDeadlineGlass(entity, state) {
  if (!entity || entity.alive === false || !state) return false;
  if (entity.activity && entity.activity.presentationTier === PRESENTATION_TIER.R0_GLASS) return true;
  const frame = state.render && state.render.activityFrame;
  const glassIds = frame && frame.renderGlassIds;
  if (glassIds && typeof glassIds.has === 'function' ? glassIds.has(entity.id)
      : Array.isArray(glassIds) && glassIds.includes(entity.id)) return true;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : (state.entityList || []).find((candidate) => candidate && candidate.id === state.playerId);
  if (!player || !player.pos || !entity.pos) return false;
  const cam = tableCameraEnvelope(state);
  const glass = glassHalfExtents(cam.zoom, cam.fov, cam.aspect, cam.tilt);
  const delta = tableLookAtDelta(state, player.pos, entity.pos, _deadlineGlassDelta);
  return classifyTableBand({
    dx: delta.x,
    dz: delta.z,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: 0,
    radius: entityPresenceRadius(entity),
  }) === TABLE_BAND.GLASS;
}

// A release resolves every parked commit continuation in one microtask flush â€” each tail
// then runs its traverses back-to-back inside a single task. Pace the resumes: callers
// queue in arrival order and a few continue per presented frame.
const OPENING_PUBLICATION_RESUME_BATCH = 4;
// A waiter re-parked under consecutive freezes pays a whole gate per hop â€” past this
// parked age it head-inserts on the next requeue so it wins the first inter-freeze
// window instead of trailing the arrival order again.
const OPENING_PUBLICATION_RESUME_ESCALATE_MS = 2000;
// The batch scales with backlog: a long-throttled tab accrues far more resumes than
// a live window, and â‰¤4/present pays them out over seconds of late commits.
const OPENING_PUBLICATION_RESUME_MAX_BATCH = 16;
// Frames an already-spent frame may defer the drain before it must arm anyway â€”
// the same skip-aging bound the depth-stage arm keeps so a permanently-busy
// frame stream can't starve the queue indefinitely.
const OPENING_PUBLICATION_RESUME_MAX_SKIPS = 2;

function paceOpeningPublicationResume(render, gatePromise, parkedAt) {
  const queue = render._openingPublicationResumeQueue
    || (render._openingPublicationResumeQueue = []);
  return new Promise((resolve) => {
    const entry = {
      resolve,
      gate: gatePromise,
      firstArmedAt: Number.isFinite(parkedAt) ? parkedAt : Date.now(),
    };
    if (Date.now() - entry.firstArmedAt >= OPENING_PUBLICATION_RESUME_ESCALATE_MS) queue.unshift(entry);
    else queue.push(entry);
    if (queue.length === 1) driveOpeningPublicationResume(render, queue);
  });
}

function driveOpeningPublicationResume(render, queue) {
  // Bounded idle wait: a saturated postTask queue must not starve the drain â€” a
  // parked commit tail would otherwise hold its release through the freeze window.
  armCallbackAfterPresent(async () => {
    // The resumed commit tails tolerate deferral (they already waited on the
    // publication release), so an already-spent frame defers the whole arm â€”
    // bounded by the same skip-aging contract the depth-stage arm keeps, so a
    // permanently-busy frame stream can't starve the drain either. A
    // cap-fired run is forced work: it consults the shared forced wallet
    // first so every cap-fired lane that trips on the same presented frame
    // still sums inside the bound (counter held at cap so it forces next
    // frame), and debits its measured spend on the forced ledger.
    const resumeSpent = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
    if (resumeSpent
        && ((render._openingPublicationResumeSkips | 0) < OPENING_PUBLICATION_RESUME_MAX_SKIPS
          || forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS)) {
      render._openingPublicationResumeSkips = Math.min(
        (render._openingPublicationResumeSkips | 0) + 1, OPENING_PUBLICATION_RESUME_MAX_SKIPS);
      driveOpeningPublicationResume(render, queue);
      return;
    }
    render._openingPublicationResumeSkips = 0;
    const resumeForced = resumeSpent;
    const resumeStarted = monotonicNow();
    const entrySpend = pacedFrameSpend();
    const entryForcedSpend = forcedFrameSpend();
    const batchLimit = Math.min(
      OPENING_PUBLICATION_RESUME_MAX_BATCH,
      Math.max(OPENING_PUBLICATION_RESUME_BATCH, Math.ceil(queue.length / 8)),
    );
    for (let i = 0; i < batchLimit && queue.length > 0; i += 1) {
      const next = queue.shift();
      if (next && typeof next.resolve === 'function') {
        // The entry parked under an already-released gate: when a newer freeze
        // owns the window it must re-park behind that gate instead of committing
        // inside this hold (sector jumps don't bump the generation, so nothing
        // else distinguishes the released gate from the live one).
        const liveGatePromise = render.openingGraphPublicationFrozen === true
          && typeof render.waitForOpeningGraphPublicationRelease === 'function'
          ? render.waitForOpeningGraphPublicationRelease() : null;
        if (liveGatePromise && liveGatePromise !== next.gate) {
          next.gate = liveGatePromise;
          liveGatePromise.then(() => {
            const requeue = render._openingPublicationResumeQueue
              || (render._openingPublicationResumeQueue = []);
            // An aged waiter's requeue head-inserts so a long freeze chain cannot
            // keep it trailing fresh arrivals through every inter-freeze window.
            if (Date.now() - next.firstArmedAt >= OPENING_PUBLICATION_RESUME_ESCALATE_MS) {
              requeue.unshift(next);
            } else {
              requeue.push(next);
            }
            if (requeue.length === 1) driveOpeningPublicationResume(render, requeue);
          });
        } else {
          next.resolve();
          // The resumed tail's commit continuation chains through microtasks â€” a
          // macrotask yield lets the whole chain land before the batch decides,
          // so the measured window actually contains the commit cost it spaces
          // (a bare microtask hop saw only the resolution, ~Âµs, and the brake
          // could not see the N commit tails it stacked per arm).
          if (queue.length > 0) {
            const measuredAt = (typeof performance !== 'undefined' && performance.now)
              ? performance.now() : Date.now();
            const ledgerBefore = pacedFrameSpend();
            await new Promise((resolveYield) => { setTimeout(resolveYield, 0); });
            const elapsed = ((typeof performance !== 'undefined' && performance.now)
              ? performance.now() : Date.now()) - measuredAt;
            // The commit tail debits itself through the paced ledger inside
            // this same window â€” charging elapsed again double-counts it and
            // halves the intended drain. Only the hop's non-debiting residue
            // (resolve noise, unrelated main-thread work) needs the charge.
            const residual = elapsed - (pacedFrameSpend() - ledgerBefore);
            if (residual > 0) notePacedFrameSpend(residual);
            if (pacedFrameSpend() - entrySpend >= PACED_FRAME_BUDGET_MS) break;
          }
        }
      }
    }
    if (resumeForced) {
      // The span crosses setTimeout(0) hops whose residue already posted to
      // the paced ledger above (and other lanes' paced debits inside the
      // window charge their own work) â€” charging the gross elapsed on forced
      // double-counts both. Same residual shape as the hop debit: forced
      // pays only the unaccounted remainder.
      const forcedResidual = (monotonicNow() - resumeStarted)
        - Math.max(0, pacedFrameSpend() - entrySpend)
        - Math.max(0, forcedFrameSpend() - entryForcedSpend);
      if (forcedResidual > 0) {
        noteForcedFrameSpend(Math.min(forcedResidual, FORCED_FRAME_BUDGET_MS));
      }
    }
    if (queue.length > 0) driveOpeningPublicationResume(render, queue);
    else render._openingPublicationResumeQueue = null;
  }, { idleBoundMs: 48 });
}

export function waitForOpeningGraphPublicationRelease(options = {}) {
  const getState = options.getAuthoredRuntimeState || authoredRuntimeState;
  const render = getState()?.render;
  if (options.expectedRender && options.expectedRender !== render) {
    const error = new Error('Opening graph publication gate owner became inactive');
    error.name = 'AbortError';
    return Promise.reject(error);
  }
  if (options.asyncAdmission?.signal.aborted) {
    return Promise.reject(options.asyncAdmission.signal.reason);
  }
  if (!render || render.openingGraphPublicationFrozen !== true) return null;
  const entity = options && options.entity;
  const postFirstPicture = Number.isFinite(render.firstPlayableFrameAt);
  if (entity && postFirstPicture && entityOnDeadlineGlass(entity, getState())) {
    return null;
  }
  const wait = render.waitForOpeningGraphPublicationRelease;
  if (typeof wait !== 'function') {
    return Promise.reject(new Error('Opening graph publication is frozen without a release boundary'));
  }
  const generation = render.admissionRunGeneration;
  const nativeRenderer = render.renderer !== undefined ? render.renderer : undefined;
  const assertGateOwnerCurrent = () => {
    assertQueuedAuthoredAdmissionActive(options, 'during-opening-publication');
    if (getState()?.render !== render) {
      const error = new Error('Opening graph publication gate owner became inactive');
      error.name = 'AbortError';
      throw error;
    }
    if (nativeRenderer !== undefined && render.renderer !== nativeRenderer) {
      const error = new Error('Opening graph publication gate owner became inactive');
      error.name = 'AbortError';
      throw error;
    }
    if (generation !== undefined && render.admissionRunGeneration !== generation) {
      const error = new Error('Opening graph publication gate outlived its renderer generation');
      error.name = 'AbortError';
      throw error;
    }
  };
  const parkedAt = Date.now();
  const gatePromise = wait.call(render);
  const awaitGate = (gate) => waitForAuthoredAdmission(Promise.resolve(gate).then((value) => (
    paceOpeningPublicationResume(render, gate, parkedAt).then(() => {
      assertGateOwnerCurrent();
      return value;
    })
  )), options);
  let released = awaitGate(gatePromise);
  // The resume drain resolves a waiter as soon as its captured gate pops â€” a
  // newer freeze can own the window again by the time the caller's commit
  // continuation actually runs (the tail chains through paced queues). The wait
  // is not released until no live gate holds: re-park under the current gate
  // instead of handing a commit license into the middle of the next hold.
  released = released.then(async (value) => {
    for (;;) {
      // The gate object is re-armed per freeze â€” the captured `wait` may mint a
      // gate scoped to the old freeze and return an already-settled promise
      // while a newer freeze holds the window. Re-fetch the live method (with
      // the same guard the first call used) so the check reads the current gate.
      const liveGate = render.openingGraphPublicationFrozen === true
        && typeof render.waitForOpeningGraphPublicationRelease === 'function'
        ? render.waitForOpeningGraphPublicationRelease.call(render) : null;
      if (!liveGate) return value;
      await awaitGate(liveGate);
    }
  });
  if (!entity) return released;
  let settled = false;
  return new Promise((resolve, reject) => {
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      fn(arg);
    };
    released.then((value) => {
      if (settled) return;
      try {
        assertGateOwnerCurrent();
      } catch (error) {
        finish(reject, error);
        return;
      }
      finish(resolve, value);
    }, (error) => finish(reject, error));
    const recheck = () => {
      if (settled) return;
      const live = getState();
      if (!live || live.render !== render) {
        const error = new Error('Opening graph publication gate owner became inactive');
        error.name = 'AbortError';
        finish(reject, error);
        return;
      }
      try {
        assertGateOwnerCurrent();
      } catch (error) {
        finish(reject, error);
        return;
      }
      if (render.openingGraphPublicationFrozen !== true
          // firstPlayableFrameAt may mint while this wait is parked â€” the glass
          // bypass reads it lazily so a pre-picture park still gains the exit.
          || (Number.isFinite(render.firstPlayableFrameAt)
            && entityOnDeadlineGlass(entity, getState()))) {
        finish(resolve, undefined);
        return;
      }
      armCallbackAfterPresent(recheck, { idleBoundMs: 48 });
    };
    recheck();
  });
}

/**
 * Tier-1 causal counter sink for composition/admission work. Follows the same window.SF seam as
 * recordAdmissionSlice: probes and the deterministic harness expose state there; production bundles
 * without window.SF simply never count. Counters themselves still default to disabled.
 */
function tier1CausalCounters() {
  const live = authoredRuntimeState();
  const perf = live && live.perfRuntime;
  const tier1 = perf && perf.tier1;
  return tier1 && typeof tier1.isEnabled === 'function' && tier1.isEnabled() ? tier1 : null;
}

/**
 * First-render is a useful demand signal for isolated previews, but the main scene is rendered and
 * precompiled while a run is still loading. Main-scene auto-demand is therefore limited to startup
 * invariants while loading, and to genuinely focused/onscreen entities in flight. Renderer-owned
 * spatial prefetch can still call requestAuthoredUpgrade directly before an entity becomes visible.
 *
 * Hostile team membership alone must NOT auto-compose in flight â€” that was the non-preemptible
 * buildComposedShip combat stall. Sector prewarm / deferred publication own authored combat craft.
 */
export function shouldAutoTriggerAuthoredUpgrade(entity, scene, liveState = authoredRuntimeState(scene)) {
  if (!liveState || !liveState.render || liveState.render.scene !== scene) return true;
  if (!entity || entity.alive === false) return false;
  if (liveState.mode === 'loading') return isInitialAuthoredCompositionEntity(entity, liveState);
  if (entity.isPlayer === true
      || isCriticalHubInCurrentSector(entity, liveState.world && liveState.world.currentSectorId)) return true;
  if (liveState.mode !== 'flight') return false;
  if (liveState.player && liveState.player.targetId === entity.id) return true;
  // Spatial prefetch (requestAuthoredUpgrade) owns flight decode. First-render
  // on-glass auto-compose is the empty-slot hitch.
  return false;
}

/**
 * Live flight must never run sync buildComposedShip for ordinary traffic on the playable thread.
 * Sector prewarm and deferred publication prepare those behind a gate. The player is the exception:
 * their boundary is a zero-draw ownership slot until the real authored body commits, so mid-flight
 * player composition must stay allowed on the async queue. No junk stand-in is substituted.
 */
function isEmptyAdmissionSubstrate(root) {
  return !!(root && root.userData && root.userData.authoredAdmissionSubstrate);
}

export function mayComposeAuthoredShipLive(options = {}, liveState = authoredRuntimeState()) {
  if (options && options.deferBoundaryPublication === true) return true;
  const role = String((options && options.residencyRole) || '');
  if (
    role === 'player'
    || role === 'sector-prewarm'
    || role === 'sector-prepared-boundary'
    || role === 'sector-prepared-live-boundary'
    || role === 'whole-ship-lod-family'
  ) {
    return true;
  }
  // Live ships mount a zero-draw ownership slot. The player exception exists because that slot
  // is not a readable hull. NPC/enemy ships use the same substrate; blocking them leaves a
  // targeting lock on empty space until an authored body commits.
  if (options.emptyAdmissionSubstrate === true || isEmptyAdmissionSubstrate(options.fallbackRoot)) {
    return true;
  }
  if (!liveState || liveState.mode !== 'flight') return true;
  return false;
}

/**
 * Unhide an existing substrate when live composition is gated. Does not invent a substitute ship â€”
 * empty direct-admission roots stay empty; the real authored body is the only identity.
 */
export function settleAuthoredShipToProceduralFallback(
  boundary,
  fallbackRoot,
  entity,
  setActive,
  reason = 'flight-compose-gated',
) {
  if (!boundary || !fallbackRoot) return false;
  if (isEmptyAdmissionSubstrate(fallbackRoot)) return false;
  fallbackRoot.visible = true;
  if (typeof setActive === 'function') setActive(fallbackRoot);
  boundary.userData.authoredAssetState = 'procedural-settled';
  boundary.userData.authoredVisualRoot = 'procedural-fallback';
  boundary.userData.authoredReadableFallbackRetained = true;
  boundary.userData.authoredComposeDeferredReason = reason;
  if (boundary.userData.renderContract) {
    boundary.userData.renderContract.gracefulFallback = true;
  }
  if (entity) setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
  return true;
}

const authoredCompileResidencyReceipts = new WeakMap();

function isCompleteOpeningAuthoredResidency(receipt) {
  if (receipt?.skipped !== false || !receipt.geometryResidency) return false;
  return [receipt, receipt.geometryResidency].every((leg) =>
    (leg.skipped === false || leg.reason === 'no drawable geometry')
    && leg.contextLost !== true && leg.partial !== true && leg.cancelled !== true
    && leg.incomplete !== true && leg.readinessTimedOut !== true);
}

// A ship part can start admission as a direct mesh and then be claimed by the cross-owner
// instance pool before its publish touch settles. After that claim the object is deliberately
// not a Mesh: the scene-level InstancedMesh is its only draw path and carries its own strict
// GPU admission. Such a root has no direct colour draw left for the publish touch to prove,
// so "no selected colour draw" is the expected verdict rather than a startup failure. A root
// with any remaining direct colour drawable still requires the touch receipt.
export function exactTargetSkipBackedByInstancePool(root) {
  let poolBacked = false;
  let directColorDrawable = false;
  const visit = (node) => {
    if (!node || directColorDrawable) return;
    const data = node.userData || {};
    if (data.spacefaceInstanceProxy === true) {
      if (data.spacefaceInstancePoolKey != null
          && Number.isSafeInteger(data.spacefaceInstancePoolChunk)
          && Number.isSafeInteger(data.spacefaceInstancePoolSlot)) poolBacked = true;
      return;
    }
    const drawable = node.isMesh === true || node.isSkinnedMesh === true
      || node.isInstancedMesh === true || node.isPoints === true
      || node.isLine === true || node.isSprite === true;
    if (!drawable || node.geometry == null) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.some((material) => material && material.visible !== false && material.colorWrite !== false)) {
      directColorDrawable = true;
    }
  };
  if (root && typeof root.traverse === 'function') root.traverse(visit);
  else visit(root);
  return poolBacked && !directColorDrawable;
}

export function residencyOptionsForBoundary(entity, boundary, renderer, scene = null) {
  const runtime = authoredRuntimeFor(scene) || authoredRuntimeFor(renderer) || authoredRuntimeFor(boundary);
  const getAuthoredRuntimeState = () => readAuthoredRuntime(runtime);
  const liveState = getAuthoredRuntimeState();
  const render = liveState && liveState.render;
  const nativeRenderer = render && render.renderer;
  const generation = render && render.admissionRunGeneration;
  const run = liveState?.run;
  const recovery = render && render.contextRecovery;
  const contextLosses = recovery && recovery.losses;
  const contextGeneration = recovery && recovery.generation;
  const combatActorEpoch = boundary?.userData?.combatActorEpoch;
  const ownerKey = {};
  const ownerActive = () => !!boundary && !!entity && entity.alive !== false
    && (combatActorEpoch == null || (render?.combatActors?.epoch === combatActorEpoch
      && boundary.userData?.combatActorEpoch === combatActorEpoch
      && representativeActorForId(liveState, entity.id) === entity))
    && (!runtime || (!!liveState && liveState.run === run && getAuthoredRuntimeState() === liveState))
    && (!render || (getAuthoredRuntimeState() === liveState && liveState.render === render
      && render.renderer === nativeRenderer && render.admissionRunGeneration === generation
      && render.contextRecovery === recovery && (!recovery || (recovery.losses === contextLosses
        && recovery.generation === contextGeneration))));
  // A save/load or teardown can replace these ports while a decoded body is still waiting.
  // Keep the original owner and cancel its continuation instead of invoking the new renderer
  // or throwing a TypeError because the old port has been removed.
  const capturePort = (name) => {
    const port = render && render[name];
    if (typeof port !== 'function') return null;
    const isActive = () => ownerActive() && render[name] === port;
    // Admission failures are rare and this snapshot is read only by the residency failure path.
    // Keep enough identity to distinguish an entity that left the opening set from a still-live
    // boundary whose render port/generation was replaced while its pool upload waited.
    isActive.ownerKey = ownerKey;
    isActive.ownerSnapshot = () => {
      const entities = liveState && liveState.entities;
      const entityIsCurrent = typeof entities?.get === 'function'
        ? entities.get(entity && entity.id) === entity
        : Array.isArray(liveState?.entityList)
          ? liveState.entityList.includes(entity)
          : null;
      let entityStillRequired = false;
      try { entityStillRequired = isInitialAuthoredCompositionEntity(entity, liveState); } catch { }
      return {
        ownerType: 'authored-boundary',
        entityId: entity?.id ?? null,
        entityAlive: entity?.alive !== false,
        entityIsCurrent,
        entityStillRequired,
        boundaryAttached: !!boundary?.parent,
        renderMatches: getAuthoredRuntimeState() === liveState && liveState?.render === render,
        rendererMatches: render?.renderer === nativeRenderer,
        admissionGenerationMatches: render?.admissionRunGeneration === generation,
        contextLossGenerationMatches: render?.contextRecovery === recovery
          && (!recovery || (recovery.losses === contextLosses && recovery.generation === contextGeneration)),
        portMatches: render?.[name] === port,
        sectorId: sectorId ?? null,
        currentSectorId: liveState?.world?.currentSectorId ?? null,
      };
    };
    const assertActive = () => {
      if (isActive()) return;
      const error = new Error(`Authored ${name} owner became inactive`);
      error.name = 'AbortError';
      throw error;
    };
    return { isActive, call(...args) {
      assertActive();
      const result = port.apply(render, args);
      if (result && typeof result.then === 'function') {
        return result.then((value) => { assertActive(); return value; });
      }
      assertActive();
      return result;
    } };
  };
  const compile = capturePort('compileObjectPipelines');
  const touch = capturePort('touchSubjectExactTarget');
  const residency = capturePort('prepareAuthoredGpuResidency');
  const present = capturePort('yieldToNextPresent');
  const packagedShadowSync = capturePort('syncPackagedBodyShadowPolicy');
  const opening = capturePort('isRequiredOpeningEntity');
  const trackOpening = capturePort('trackOpeningLoadingWork');
  const openingRequired = () => !!(opening && opening.call(boundaryLiveEntity(boundary, entity)));
  const trackOpeningWork = (promise, required) => required && trackOpening
    ? trackOpening.call(boundaryLiveEntity(boundary, entity), promise) : promise;
  const hasFoundryReserveOwner = () => foundryPreparationEntities.has(entity)
    || foundryPreparationEntities.has(boundaryLiveEntity(boundary, entity));
  const isTitleReserve = () => getAuthoredRuntimeState()?.mode === 'menu' && hasFoundryReserveOwner();
  const data = entity && entity.data || {};
  const sectorId = data.sectorId || entity && entity.homeSectorId
    || liveState && liveState.world && liveState.world.currentSectorId
    || null;
  if (boundary && boundary.userData && renderer) {
    // Each admission request is a fresh epoch: a stale run's late settle must not release the
    // owner's slots under the replacement job, and a boundary whose previous epoch released
    // residency revives here â€” a dead-owner mark would otherwise strand every re-admission.
    boundary.userData.admissionEpoch = (Number(boundary.userData.admissionEpoch) || 0) + 1;
    const residencyRegistry = getAssetResidency(renderer);
    if (residencyRegistry && typeof residencyRegistry.reviveOwner === 'function') {
      residencyRegistry.reviveOwner(boundary);
    }
    boundary.userData.releaseAuthoredAssetResidency = (reason = 'boundary-disposed') => (
      releaseBoundaryResidency(renderer, boundary, reason)
    );
  }
  const admissionEpoch = Number(boundary?.userData?.admissionEpoch) || 0;
  const boundaryOptions = {
    getAuthoredRuntimeState,
    residencyOwner: boundary,
    admissionEpoch,
    residencyRole: entity && entity.isPlayer === true ? 'player' : 'current-sector',
    sectorId,
    isResidencyOwnerActive: ownerActive,
    prepareAuthoredPipelines: compile
      // A boundary whose owner sits on the readable glass when its compile is
      // finally admitted is deadline work â€” it rides the urgent lane ahead of
      // queued runway/prefetch compiles instead of joining the ambient FIFO
      // behind them (D38). Evaluated at call time so a body that crossed the
      // glass while its job waited still promotes; loading-mode admissions keep
      // the ambient lane because the opening submission plan owns that order.
      ? async (root) => {
          const st = getAuthoredRuntimeState();
          const liveEntity = boundaryLiveEntity(boundary, entity);
          const onGlass = !!(st && st.mode === 'flight' && entityIsOnscreen(liveEntity, st));
          const required = openingRequired();
          const isFoundryReserve = foundryPreparationEntities.has(liveEntity);
          const foundryShipBetweenRounds = isFoundryReserve && liveEntity?.type !== 'asteroid'
            && (st?.mode === 'paused'
              || ['cleanup', 'draft', 'refit', 'wave_intro'].includes(st?.run?.phase));
          const menuSliced = st?.mode === 'menu' && isFoundryReserve;
          const compileOptions = {
            // Title stock cannot wait on the ambient hold for a first flight
            // frame. Submit just this body and keep its GPU work paced.
            urgent: onGlass || foundryShipBetweenRounds || menuSliced,
            ...(menuSliced ? { menuSliced: true } : {}),
            openingRequired: required,
            foundryFlightReserve: isFoundryReserve,
            debugBy: isFoundryReserve ? 'foundry-flight-reserve' : 'authored-prepare',
            isActive: compile.isActive,
          };
          const work = (async () => {
            for (let attempt = 0; ; attempt++) {
              try {
                const result = await compile.call(root, compileOptions);
                // The required loading renderer uploads this same root on the
                // shared residency tracker before it returns its strict receipt.
                const loading = required && liveState?.mode === 'loading';
                if (loading && result?.pipelines
                    && residency && isCompleteOpeningAuthoredResidency(result.gpuResidency)) {
                  authoredCompileResidencyReceipts.set(result, {
                    root,
                    upload: boundaryOptions.prepareAuthoredGpuResidency,
                    isCurrent: () => compile.isActive() && residency.isActive()
                      && liveState.mode === 'loading' && openingRequired()
                      && (Number(boundary?.userData?.admissionEpoch) || 0) === admissionEpoch,
                  });
                }
                return result;
              }
              catch (error) {
                if (!required || liveState?.mode !== 'loading'
                    || error?.code !== 'SF_PIPELINE_READINESS_TIMEOUT'
                    || attempt + 1 >= AUTHORED_ADMISSION_RETRY_MAX
                    || !openingRequired() || !compile.isActive()) throw error;
                if (present) await present.call();
                if (liveState?.mode !== 'loading' || !openingRequired() || !compile.isActive()) throw error;
              }
            }
          })();
          return trackOpeningWork(work, required);
        }
      : null,
    touchAuthoredExactTarget: touch
      ? (root, touchOptions = {}) => {
          const required = openingRequired();
          const isActive = () => touch.isActive() && touchOptions.isActive?.() !== false;
          const work = Promise.resolve(touch.call(root, {
            isActive, strict: required, ...(isTitleReserve() ? { menuSliced: true } : {}),
            captureExactPrograms: touchOptions.captureExactPrograms,
            requiredExactPrograms: touchOptions.requiredExactPrograms,
          }))
            .then((result) => {
              const poolBackedSkip = result?.skipped === true
                && result?.excluded === true
                && result?.reason === 'no-selected-color-draw'
                && exactTargetSkipBackedByInstancePool(root);
              if (required && !touchOptions.requiredExactPrograms && !poolBackedSkip
                  && (result === false || result?.skipped === true || result?.ok === false)) {
                throw new Error(`Required authored publish touch failed: ${result?.reason || 'not admitted'}`);
              }
              return result;
            });
          // Publication callers remain synchronous; the loading cohort owns the async tail.
          work.catch(() => {});
          return trackOpeningWork(work, required);
        }
      : null,
    syncPackagedBodyShadowPolicy: packagedShadowSync
      ? (root, entity, addedSubtree) => packagedShadowSync.call(root, entity, addedSubtree)
      : null,
    prepareAuthoredGpuResidency: residency
      ? async (root, admissionOptions = {}) => {
          const st = getAuthoredRuntimeState();
          // Same lane rule for the texture/geometry upload pass: unSliced puts
          // the uploads on the urgent residency chain instead of behind ambient
          // uploads already queued there.
          const onGlass = !!(st && st.mode === 'flight'
            && entityIsOnscreen(boundaryLiveEntity(boundary, entity), st));
          const required = openingRequired();
          const isActive = () => residency.isActive()
            && (typeof admissionOptions.isResidencyOwnerActive !== 'function'
              || admissionOptions.isResidencyOwnerActive());
          isActive.ownerKey = ownerKey;
          isActive.ownerSnapshot = () => {
            const outer = residency.isActive.ownerSnapshot?.() || {};
            const nested = admissionOptions.isResidencyOwnerActive;
            let nestedActive = null;
            let nestedSnapshot = null;
            if (typeof nested === 'function') {
              try { nestedActive = nested() === true; } catch { nestedActive = false; }
              try { nestedSnapshot = nested.ownerSnapshot?.() || null; } catch (error) {
                nestedSnapshot = { snapshotError: String(error?.message || error) };
              }
            }
            return {
              ...outer,
              nestedAdmissionOwnerActive: nestedActive,
              nestedAdmissionOwner: nestedSnapshot,
            };
          };
          const foundryFlightReserve = hasFoundryReserveOwner();
          const menuSliced = st?.mode === 'menu' && foundryFlightReserve;
          return trackOpeningWork(residency.call(root, {
            isActive,
            ownerKey: isActive.ownerKey,
            unSliced: !menuSliced && (admissionOptions.unSliced === true || onGlass),
            ...(menuSliced ? { menuSliced: true } : {}),
            openingRequired: required,
            foundryFlightReserve,
            deferredFoundryColorBoundary: !required && admissionOptions.deferFoundryColor === true
              && foundryPreparationEntities.has(entity) && boundary?.visible === false ? boundary : undefined,
          }), required);
        }
      : null,
    // TEXTURE-LATE-1: the graft is the last moment the stock look is still on screen. Before
    // the swap, prove every map the authored body samples is decoded and on this GPU; if any
    // is not, run one dedicated upload pass on the off-frame residency lane and wait for it
    // (bounded). The caller commits anyway if the pass times out, so a map that never decodes
    // cannot keep the authored body off the glass — the presented draw guard's own deadline
    // then draws it rather than leaving a hole.
    ensureAuthoredTexturesReady: renderer && residency
      ? async (root) => {
          // 'report' is the probe's before capture: the pre-fix path, where the graft did not
          // wait for its maps and the first draw uploaded them (the owner's gold flash).
          if (renderer.__sfTextureAdmission === 'report') return true;
          if (!root || !rootTextureFault(root, renderer)) return true;
          const menuSliced = isTitleReserve();
          const work = residency.call(root, {
            isActive: () => !!boundary && boundary.parent != null && (!entity || entity.alive !== false),
            ownerKey: {},
            unSliced: !menuSliced,
            ...(menuSliced ? { menuSliced: true } : {}),
            openingRequired: openingRequired(),
            foundryFlightReserve: foundryPreparationEntities.has(entity),
          });
          await Promise.race([
            Promise.resolve(work).catch(() => null),
            new Promise((resolve) => setTimeout(resolve, 900)),
          ]);
          return !rootTextureFault(root, renderer);
        }
      : null,
    overlapAuthoredPipelineCompile: !!(liveState && liveState.mode !== 'flight'),
    retainGpuOwnershipUntilSettled: !!(liveState && liveState.mode === 'loading'),
    yieldBetweenGpuStages: !!(liveState && liveState.mode === 'flight'),
    yieldToNextPresent: present
      ? async () => present.call()
      : null,
  };
  return boundaryOptions;
}

function rootHiddenByAncestor(root) {
  for (let node = root && root.parent; node; node = node.parent) {
    if (node.visible === false) return true;
  }
  return false;
}

const _glassDelta = { x: 0, z: 0 };
const _glassDelta2 = { x: 0, z: 0 };

// Mirror of the renderer-side liveTableCamera defaults (zoom 144, fov 50, tilt 60, 16:9):
// the authored queue reads window.SF.state only, so the table math is replicated here rather
// than imported through a partsLibrary -> renderer cycle.
function authoredLiveTableCamera(state) {
  const camera = state && state.camera || {};
  const video = state && state.settings && state.settings.video || {};
  const requested = Number.isFinite(camera.zoom) ? camera.zoom : NaN;
  const live = Number.isFinite(camera.liveZoom) ? camera.liveZoom : NaN;
  return {
    zoom: Number.isFinite(live) ? live : (Number.isFinite(requested) ? requested : 144),
    fov: Number.isFinite(camera.fov) ? camera.fov
      : (Number.isFinite(video.fov) ? video.fov : 50),
    tilt: Number.isFinite(camera.tilt) ? camera.tilt : 60,
    aspect: Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9,
  };
}

function entityIsExplicitRenderFocus(entity, state) {
  if (!entity || !state) return false;
  if (entity.id === state.playerId || entity.isPlayer === true) return true;
  if (entity.flags && (entity.flags.forceRender || entity.flags.neverCull)) return true;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const targetId = state.player && state.player.targetId != null
    ? state.player.targetId
    : player && player.targetId;
  return targetId != null && entity.id === targetId;
}

/**
 * The renderer's readable-glass law, replicated for the authored queue: tier, explicit focus,
 * then the geometric band. The activity tier trails the camera by a whole classification pass,
 * so a body whose hull already intersects the glass â€” but whose R0 tier has not caught up â€”
 * used to sit at background priority and the player watched its stand-in. The geometric test
 * answers that case at once.
 */
function entityIsOnAuthoredGlassBand(entity, live) {
  if (!entity || entity.alive === false || !live) return false;
  const activity = entity.activity || {};
  if (activity.presentationTier === PRESENTATION_TIER.R0_GLASS) return true;
  // Strictly geometric â€” no explicit-focus term. Player/target-lock bodies carry their own
  // rungs (player 0, locked target 2); counting them "on the glass" here would let an
  // off-glass locked wreck tie the bodies actually in the picture at 1.5.
  const player = live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(live.playerId)
    : null;
  if (!player || !player.pos || !entity.pos) return false;
  // Same camera proof the opening-frame rung requires: the live picture or the zoom it is
  // opening toward. The player's requested wheel alone proves nothing yet â€” an uncomposed
  // camera leaves the arrival distance grades untouched by design.
  const camera = live.camera || {};
  const liveZoom = Number(camera.liveZoom);
  const composed = Number(camera.composedZoom);
  const zoom = Number.isFinite(liveZoom) || Number.isFinite(composed)
    ? Math.max(Number.isFinite(liveZoom) ? liveZoom : 0, Number.isFinite(composed) ? composed : 0)
    : null;
  if (!(zoom > 0)) return false;
  const video = live.settings && live.settings.video || {};
  const fov = Number.isFinite(camera.fov) ? camera.fov
    : (Number.isFinite(video.fov) ? video.fov : 50);
  const aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9;
  const tilt = Number.isFinite(camera.tilt) ? camera.tilt : 60;
  const glass = glassHalfExtents(zoom, fov, aspect, tilt);
  const delta = tableLookAtDelta(live, player.pos, ledgerAwarePos(entity, live), _glassDelta2);
  const band = classifyTableBand({
    dx: delta.x,
    dz: delta.z,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: TABLE_FRAME_SKIRT_WU,
    radius: entityVisualCullRadius(entity, entity.mesh),
  });
  return band === TABLE_BAND.GLASS;
}

function entityIsOnReadableGlass(entity, state = undefined) {
  if (!entity || entity.alive === false) return false;
  const activity = entity.activity || {};
  if (activity.presentationTier === PRESENTATION_TIER.R0_GLASS) return true;
  const live = state || authoredRuntimeState();
  if (!live) return false;
  if (entityIsExplicitRenderFocus(entity, live)) return true;
  const player = live.entities && typeof live.entities.get === 'function'
    ? live.entities.get(live.playerId)
    : null;
  if (!player || !player.pos || !entity.pos) return false;
  const cam = authoredLiveTableCamera(live);
  const glass = glassHalfExtents(cam.zoom, cam.fov, cam.aspect, cam.tilt);
  const delta = tableLookAtDelta(live, player.pos, ledgerAwarePos(entity, live), _glassDelta);
  const band = classifyTableBand({
    dx: delta.x,
    dz: delta.z,
    glassHalfX: glass.halfX,
    glassHalfZ: glass.halfZ,
    runwayWu: TABLE_FRAME_SKIRT_WU,
    radius: entityVisualCullRadius(entity, entity.mesh),
  });
  return band === TABLE_BAND.GLASS || band === TABLE_BAND.RUNWAY;
}

// entityIsOnscreen runs inside the upgrade-queue sort comparator â€” O(jobsÂ·log jobs)
// comparisons per admit â€” so its projection/frustum/sphere scratch is module-scoped
// instead of allocated per call. It never re-enters: nothing it calls reads these.
const _onscreenProjection = new THREE.Matrix4();
const _onscreenFrustum = new THREE.Frustum();
const _onscreenCenter = new THREE.Vector3();
const _onscreenSphere = new THREE.Sphere();

export function entityIsOnscreen(entity, state) {
  const root = entity && entity.mesh;
  if (!root || root.visible === false || rootHiddenByAncestor(root)) {
    // No visible mesh yet (direct-admission substrate, queued build): the activity
    // frame already decides glass membership every tick, so an R0 entity is onscreen
    // by definition. Returning false here parks the exact ships the player is looking
    // at at background priority behind offscreen queue filler.
    return entityIsOnReadableGlass(entity);
  }
  const camera = state && state.render && state.render.camera;
  if (!camera || !camera.projectionMatrix || !camera.matrixWorldInverse) return true;
  try {
    camera.updateMatrixWorld(true);
    root.updateWorldMatrix(true, false);
    _onscreenProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _onscreenFrustum.setFromProjectionMatrix(_onscreenProjection);
    // Sphere, not point: a big authored body is onscreen while its centre is off it.
    const presence = entityVisualCullRadius(entity, root);
    root.getWorldPosition(_onscreenCenter);
    _onscreenSphere.center.copy(_onscreenCenter);
    _onscreenSphere.radius = Math.max(presence, 0.001);
    return _onscreenFrustum.intersectsSphere(_onscreenSphere);
  } catch {
    return true;
  }
}

function authoredUpgradeKey(job) {
  if (job && job.key != null) return String(job.key);
  const entity = job && job.entity;
  if (entity && entity.isPlayer === true) return `player:${String(entity.id)}`;
  if (isCriticalStartingHub(entity)) return `critical-hub:${String(entity.id)}`;
  if (entity && entity.id != null) return `entity:${String(entity.type || 'unknown')}:${String(entity.id)}`;
  return job.boundary;
}

// The ship plan walk re-derives the same manifest for every call site of one
// admission (asset urls, byte estimate, cache status, request list) â€” memoize
// per job. A job's entity and options are fixed at mint, so freezing the first
// derivation also keeps a mid-job entity mutation from tearing the call sites.
const authoredPlanMemo = new WeakMap();

function authoredUpgradePlan(job) {
  const entity = job && job.entity;
  if (!entity) return {};
  const cached = authoredPlanMemo.get(job);
  if (cached) return cached;
  const plan = entity.type === 'ship'
    ? authoredPreloadPlanForEntity(entity, job.options || {})
    : (() => {
      const placeFile = placeFileForEntity(entity);
      return placeFile ? { place: [placeFile] } : {};
    })();
  authoredPlanMemo.set(job, plan);
  return plan;
}

function authoredUpgradeAssetUrls(job) {
  if (job && Array.isArray(job.assetUrls)) return [...new Set(job.assetUrls.filter(Boolean).map(String))];
  const partRoot = isReleaseAssetMode(job && job.options || {}) ? PART_RELEASE_ROOT : PART_ROOT;
  return Object.values(authoredUpgradePlan(job)).flat().map((file) => `${partRoot}${file}`);
}

/** URL+slot pairs a queued job will decode at admission â€” keyed exactly like the real load calls
 * (`${url}::${slot}`) so a warm prefetch settles into the runtime task cache, not a parallel copy. */
function authoredUpgradeAssetRequests(job) {
  const entity = job && job.entity;
  const requests = [];
  const seen = new Set();
  const push = (slot, url) => {
    if (typeof url !== 'string' || !url) return;
    const key = `${url}::${slot || '*'}`;
    if (seen.has(key)) return;
    seen.add(key);
    requests.push({ url, slot });
  };
  if (job && Array.isArray(job.assetUrls) && job.assetUrls.length) {
    // Explicit lists are how payload jobs declare their file; the decode slot is the entity's
    // authored payload slot so the prefetch lands on the same task key the capsule load uses.
    const slot = entity && hasExplicitAuthoredPayloadPresentation(entity)
      ? authoredPayloadSlotForEntity(entity)
      : null;
    for (const url of job.assetUrls) push(slot, String(url));
    return requests;
  }
  const partRoot = isReleaseAssetMode(job && job.options || {}) ? PART_RELEASE_ROOT : PART_ROOT;
  for (const [slot, files] of Object.entries(authoredUpgradePlan(job))) {
    for (const file of files || []) push(slot, `${partRoot}${file}`);
  }
  const overlay = entity ? stationOverlayFileForEntity(entity) : null;
  if (overlay) push('place', `${partRoot}${overlay}`);
  return requests;
}

/** Same bound as assetLoader.preloadAuthoredParts: two files in flight, not the whole plan
 * at once and not one-after-another. The shared decode budget still caps real workers. */
export const AUTHORED_PREFETCH_DEPTH = 2;

/** Start `depth` loads at a time. Wall time tracks the slowest wave, not the sum of every file. */
export function prefetchAuthoredAssetRequests(requests, loadOne, depth = AUTHORED_PREFETCH_DEPTH) {
  const list = Array.isArray(requests) ? requests : [];
  if (!list.length || typeof loadOne !== 'function') return Promise.resolve();
  const width = Math.max(1, Math.min(list.length, Math.floor(Number(depth)) || 1));
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= list.length) return;
      await loadOne(list[index], index);
    }
  };
  const tasks = [];
  for (let i = 0; i < width; i += 1) tasks.push(worker());
  return Promise.all(tasks).then(() => undefined);
}

/** Warm the runtime decode cache for one queued job. Ships keep the full library path; every other
 * authored body (place/station/fx/payload, wreck/kit plans) only needs its own files resident. */
function startAuthoredJobAssetPrefetch(job) {
  const entity = job && job.entity;
  if (!entity || !job.renderer) return null;
  const options = job.options || {};
  if (options.preparedFoundryRoot) return null;
  // A cancelled job's prefetch chain keeps running â€” and its late retainLibraryPlan revives a
  // released owner whenever the owner predicate says active, which is entity-alive rather than
  // job-aware. Compose it with job liveness so a dead job's late retain fails closed instead of
  // undoing the release cancelQueuedJob just performed.
  const baseOwnerActive = typeof options.isResidencyOwnerActive === 'function'
    ? options.isResidencyOwnerActive : null;
  // Compose unconditionally: request sites that omit the predicate default to "active" inside
  // the loader, so without the wrap a cancelled job's late retain still revives its owner.
  const jobScopedOptions = { ...options,
      isResidencyOwnerActive: () =>
        (job.lifecycle === 'queued' || job.lifecycle === 'in-flight')
        && (baseOwnerActive ? baseOwnerActive() : true) };
  if (entity.type === 'ship') {
    return preloadAuthoredAssetsForEntity(job.renderer, entity, jobScopedOptions);
  }
  const requests = authoredUpgradeAssetRequests(job);
  if (!requests.length) return null;
  const loadPart = typeof options.loadAuthoredPart === 'function' ? options.loadAuthoredPart : loadAuthoredPart;
  // Fan the requests out through the bounded prefetch pool: the slowest request, not their
  // sum, is the honest wait, and the depth cap keeps a place+overlay job's tail bounded.
  return prefetchAuthoredAssetRequests(requests, (request) => loadPart(request.url, {
    renderer: job.renderer,
    slot: request.slot,
    optional: true,
    residencyOwner: options.residencyOwner,
    residencyRole: options.residencyRole,
    sectorId: options.sectorId,
    isResidencyOwnerActive: jobScopedOptions.isResidencyOwnerActive,
    admissionVisible: options.admissionVisible,
  }));
}

function authoredUpgradeEstimatedBytes(job) {
  const explicit = Number(job && job.estimatedBytes);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  let bytes = 0;
  if (globalThis.performance && typeof globalThis.performance.getEntriesByName === 'function') {
    for (const url of authoredUpgradeAssetUrls(job)) {
      const entries = globalThis.performance.getEntriesByName(url);
      const resource = entries && entries[entries.length - 1];
      bytes += Number(resource && (resource.decodedBodySize || resource.transferSize)) || 0;
    }
  }
  return bytes;
}

function authoredUpgradeCacheStatus(job) {
  const library = resolvedCanonicalLibrary(job && job.renderer, job && job.options || {});
  if (!library) return 'miss';
  return libraryHasPreloadPlan(library, authoredUpgradePlan(job), job && job.renderer) ? 'hit' : 'miss';
}

function cleanupQueuedJob(state, job) {
  if (state.byBoundary.get(job.boundary) === job) state.byBoundary.delete(job.boundary);
  if (state.byKey.get(job.key) === job) state.byKey.delete(job.key);
}

function cancelQueuedJob(state, job) {
  if (!job || job.lifecycle === 'in-flight' || job.lifecycle === 'settled') return false;
  job.lifecycle = 'cancelled';
  cleanupQueuedJob(state, job);
  // Epoch-guarded: a cancel landing after the boundary already re-admitted must not free the
  // replacement epoch's retains â€” releaseBoundaryResidency skips when epochs differ.
  releaseBoundaryResidency(job && job.renderer, job && job.boundary, 'upgrade-job-cancelled',
    job && job.options && job.options.admissionEpoch);
  if (job.boundary) releaseOwnerInstances(job.boundary, job.options && job.options.admissionEpoch);
  if (job.boundary && job.boundary.userData) {
    job.boundary.userData.authoredAssetState = 'cancelled-before-load';
  }
  recordUpgradeCancellation(state, job);
  settleUpgradeJob(job, 'cancelled-before-load');
  return true;
}

function settleUpgradeJob(job, status, result = null, error = null) {
  if (!job || job.completionSettled) return false;
  job.completionSettled = true;
  job.resolveCompletion({
    status: status || 'completed',
    result,
    error: error || null,
    boundary: job.boundary || null,
  });
  return true;
}

function scheduleUpgradeFrame(callback) {
  // DO NOT MOVE THIS OFF THE DISPLAY CALLBACK WITHOUT RE-RUNNING THE A/B BELOW. Two separate
  // attempts have now failed here, and the warning from the first one is preserved verbatim:
  //
  //   "Stay on the display callback. Parking a 40-150 ms compose on setTimeout(0) between frames
  //    made every rAF late while the queue was full. The merge cache is what makes the job cheaper;
  //    the scheduler must not turn some hitches into a 30 fps floor."
  //
  // 2026-08-23, second attempt: gate `mode === 'flight'` here and arm the callback after present.
  // MEASURED AND REJECTED by a clean A/B on a real Intel GPU, instrument held constant, two runs
  // per arm (presentation p95 / max ms / hitches per frames):
  //
  //   with the change   6.7 /   10 / 80 of 760      <- brick gone, but 5x the hitches
  //                     7.5 / 3164 / 14 of 849      <- brick BACK; the change did not even apply
  //   without           5.5 / 3291 / 15 of 830
  //                     5.8 / 3654 / 15 of 819
  //
  // Two independent reasons it was rejected. (1) It is UNRELIABLE: it removed the brick in only one
  // of two runs. The gate reads `mode` at SCHEDULE time, so a compose queued moments before flight
  // handover still takes the old path and bricks anyway - the mode flag is the wrong signal.
  // (2) When it DID apply it raised the hitch count from 15 to 80, which PQ-129's own promotion law
  // ("promote only after hitch count is halved") forbids outright.
  //
  // The brick itself is real and reproducible: ~3.2-3.7 s at entering-flight across four runs.
  // PQ-129.19 handles the ONE huge handoff compose through the separate loading-owned cohort above;
  // its execution-time token/hold cannot race flight handover. The ordinary queue remains here.
  // Stay on the display callback. Parking a 40â€“150 ms compose on setTimeout(0) between
  // frames made every rAF late while the queue was full. The merge cache is what makes
  // the job cheaper; the scheduler must not turn some hitches into a 30 fps floor.
  const raf = globalThis && typeof globalThis.requestAnimationFrame === 'function'
    ? globalThis.requestAnimationFrame.bind(globalThis)
    : null;
  if (raf) raf(callback);
  else setTimeout(callback, 16);
}

function processUpgradeQueue(state) {
  state.running = true;
  scheduleNextUpgradeFrame(state);
}

function scheduleNextUpgradeFrame(state) {
  if (!state || state.retired || state.frameScheduled || state.openingHandoffHold === true) return;
  if (state.jobs.length === 0) {
    state.running = state.inFlight > 0 || state.diagnostics.activeJobs > 0;
    publishUpgradeDiagnostics(state);
    armStalledHogWake(state);
    return;
  }
  if (state.firstFlightHandoffHold === true
      && !state.jobs.some((job) => firstFlightHoldPassJob(state, job))) {
    scheduleHeldShipWake(state);
    // The hold does not freeze in-flight jobs â€” a hog stalled through the hold still needs its
    // diagnostic closed on schedule.
    armStalledHogWake(state);
    return;
  }
  if (state.firstFlightHandoffHold === true) primeNextAuthoredAssetPlan(state);
  const concurrencyLimit = authoredUpgradeConcurrencyLimit(state.scene);
  const liveMode = authoredRuntimeState(state.scene)?.mode;
  // Hard cap on total live jobs (including those in compiling-pipelines) so steadyPass /
  // onAuthoredPipelineStaged overlap can never pile 15-20 simultaneous GPU compiles onto an
  // integrated GPU and stall sector-entry cooks.
  const maxActivePipelineJobs = liveMode === 'loading'
    ? Math.min(4, concurrencyLimit)
    : Math.min(3, concurrencyLimit);
  if (state.diagnostics.activeJobs >= maxActivePipelineJobs) {
    if (!stalledHogsCanPassShip(state)) {
      armStalledHogWake(state);
      return;
    }
    state.stallBypassShipPass = true;
  } else if (state.inFlight >= concurrencyLimit) {
    const firstFlightPass = firstFlightShipCanPassBusyPlace(state);
    const steadyPass = !firstFlightPass && steadyFlightShipCanPassBusyPlace(state);
    if (!firstFlightPass && !steadyPass && !stalledHogsCanPassShip(state)) {
      armStalledHogWake(state);
      return;
    }
    // The pass exists to feed the ship lane: hoist the needed ship to the head of the pick.
    if (!firstFlightPass) state.stallBypassShipPass = true;
  }
  // Admit one job per rAF tick: admitNextUpgradeJob reschedules for the next frame while
  // slots remain, filling 3 parallel slots in ~50 ms without clobbering frameScheduled.
  state.frameScheduled = true;
  const token = (Number(state.frameScheduleToken) || 0) + 1;
  state.frameScheduleToken = token;
  scheduleUpgradeFrame(() => {
    if (state.retired || state.frameScheduleToken !== token || state.openingHandoffHold === true) return;
    if (state.firstFlightHandoffHold === true
        && !state.jobs.some((job) => firstFlightHoldPassJob(state, job))) {
      state.frameScheduled = false;
      scheduleHeldShipWake(state);
      armStalledHogWake(state);
      return;
    }
    admitNextUpgradeJob(state);
  });
}

// Smoothed host frame-time baseline so steady 15-30 FPS hardware stops reading every frame as a
// late-present spike and starving authored admissions.
let upgradePresentDtBaselineMs = null;
function updatePresentDtBaselineMs(lastPresentDtMs) {
  const dt = Number(lastPresentDtMs);
  if (!Number.isFinite(dt) || dt <= 0) return upgradePresentDtBaselineMs;
  const clamped = Math.min(200, dt);
  upgradePresentDtBaselineMs = upgradePresentDtBaselineMs == null
    ? clamped
    : upgradePresentDtBaselineMs * 0.85 + clamped * 0.15;
  return upgradePresentDtBaselineMs;
}

function admitNextUpgradeJob(state) {
  if (state.retired) return null;
  state.frameScheduled = false;
  const stallBypassShipPass = state.stallBypassShipPass === true;
  state.stallBypassShipPass = false;
  // Per-pick verdict memo: the comparator calls the camera/frustum predicates
  // (authoredUpgradePriority â†’ entityIsOnAuthoredGlassBand/entityIsOnscreen) per pair, turning a
  // sector-arrival burst into O(nÂ·log n) heavy verdicts inside one admit frame. Verdicts are
  // frozen for the duration of a pick, so memoize per job â€” the deferred staging callback below
  // still reads live values because it must see the post-landing glass state.
  const pickVerdicts = new Map();
  const pickVerdict = (job, key, compute) => {
    let memo = pickVerdicts.get(job);
    if (!memo) { memo = Object.create(null); pickVerdicts.set(job, memo); }
    if (!(key in memo)) memo[key] = compute(job);
    return memo[key];
  };
  const isFoundryStockJob = (job) => job?.options?.prepareFoundryInstance === true;
  const live = authoredRuntimeState(state.scene);
  if (live && live.mode === 'flight') {
    // One fixed slice per frame: a pick starts whenever this frame's forced wallet has room.
    // The queue no longer reads how late the last present was (owner rule: nothing reacts to
    // frame time at runtime) - a slow frame used to skip up to a streak of picks, so the same
    // queue drained at a different rate on every machine and stalled exactly when a fight was busy.
    if (forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS) {
      // A queued job whose owner sits on the readable glass is a hole in the
      // picture, not discretionary work; next-round flight stock carries the same priority.
      if (!state.jobs.some((job) => pickVerdict(job, 'glass', (j) => entityIsOnReadableGlass(j && j.entity))
          || isFoundryStockJob(job))) {
        scheduleNextUpgradeFrame(state);
        return null;
      }
    }
  }
  // The consult that released this pick honored the forced wallet â€” debit the
  // measured sort span on it (the glass carve-out runs through the same debit).
  const pickSortStarted = monotonicNow();
  state.jobs.sort((a, b) => {
    // The stall bypass exists to feed the on-glass body the lane granted; a queued needed
    // on-glass job must take the freed slot ahead of ordinary dressing or the hog's own kind
    // could keep re-winning the escape.
    if (stallBypassShipPass) {
      const stallDelta = Number(pickVerdict(b, 'stall', (j) => queuedGlassLawJobStillNeeded(state, j)))
        - Number(pickVerdict(a, 'stall', (j) => queuedGlassLawJobStillNeeded(state, j)));
      if (stallDelta) return stallDelta;
    }
    if (state.firstFlightHandoffHold === true) {
      // On-glass first â€” a parked non-ship still drawn as void beats an off-glass runway
      // ship. Within the same glass status ships keep priority.
      const glassDelta = Number(pickVerdict(b, 'glassJob', firstFlightReadableGlassJob))
        - Number(pickVerdict(a, 'glassJob', firstFlightReadableGlassJob));
      if (glassDelta) return glassDelta;
      const urgentDelta = Number(pickVerdict(b, 'shipJob', firstFlightReadableShipJob))
        - Number(pickVerdict(a, 'shipJob', firstFlightReadableShipJob));
      if (urgentDelta) return urgentDelta;
      const stockDelta = Number(isFoundryStockJob(b)) - Number(isFoundryStockJob(a));
      if (stockDelta) return stockDelta;
      if (state.firstFlightDressingHoldOnly === true) {
        const contactDelta = Number(pickVerdict(b, 'contactJob', firstFlightContactReleaseJob))
          - Number(pickVerdict(a, 'contactJob', firstFlightContactReleaseJob));
        if (contactDelta) return contactDelta;
      }
    }
    const priorityDelta = pickVerdict(a, 'priority', authoredUpgradePriority)
      - pickVerdict(b, 'priority', authoredUpgradePriority);
    if (priorityDelta) return priorityDelta;
    if (state.firstFlightHandoffHold === true
        && pickVerdict(a, 'shipJob', firstFlightReadableShipJob)
        && pickVerdict(b, 'shipJob', firstFlightReadableShipJob)) {
      const player = live?.entities?.get?.(live.playerId);
      const nearA = pickVerdict(a, 'near', (j) => planarRangeWU(j.entity, player));
      const nearB = pickVerdict(b, 'near', (j) => planarRangeWU(j.entity, player));
      if (nearA !== null && nearB !== null && nearA !== nearB) return nearA - nearB;
    }
    // Equal-rung work orders by what the player can hit â€” closing solids, then solids by
    // envelope edge, then ships by edge â€” so ambient dressing can no longer drain ahead of
    // an inbound hull whose deadline is measured in seconds, not rungs.
    const rankA = pickVerdict(a, 'contactRank', (j) => authoredUpgradeContactRank(j, live));
    const rankB = pickVerdict(b, 'contactRank', (j) => authoredUpgradeContactRank(j, live));
    if (rankA !== rankB) return rankA - rankB;
    if (rankA < 3) {
      const edgeA = pickVerdict(a, 'contactEdge', (j) => authoredUpgradeContactEdge(j, live));
      const edgeB = pickVerdict(b, 'contactEdge', (j) => authoredUpgradeContactEdge(j, live));
      if (edgeA !== edgeB) return edgeA - edgeB;
    }
    return a.sequence - b.sequence;
  });
  noteForcedFrameSpend(Math.min(monotonicNow() - pickSortStarted, FORCED_FRAME_BUDGET_MS));
  if (state.firstFlightHandoffHold === true
      && !(state.jobs[0] && pickVerdict(state.jobs[0], 'shipJob', firstFlightReadableShipJob))
      && !(state.jobs[0] && pickVerdict(state.jobs[0], 'glassJob', firstFlightReadableGlassJob))
      && !(state.jobs[0] && isFoundryStockJob(state.jobs[0]))
      && !(state.firstFlightDressingHoldOnly === true
        && state.jobs[0] && pickVerdict(state.jobs[0], 'contactJob', firstFlightContactReleaseJob))) {
    scheduleHeldShipWake(state);
    armStalledHogWake(state);
    return null;
  }
  if (state.loadingHullsOnly === true) {
    // The hulls-only hold defers leftover fx compiles, never a body the opening
    // frame shows: a shown owner is a hole in the picture, so it counts with the
    // hull cohort instead of being buried behind it (ZERO_TO_HERO 5.12).
    const live = authoredRuntimeState(state.scene);
    const hullIndex = state.jobs.findIndex((job) => isLoadingHullUpgradeJob(job)
      || isFoundryStockJob(job)
      || pickVerdict(job, 'glass', (j) => entityIsOnReadableGlass(j && j.entity))
      || openingFrameAdmissionPriority(job && job.entity, live) !== null
      || loadingContactOwnsFlightGate(job && job.entity, live));
    if (hullIndex < 0) {
      state.running = state.inFlight > 0 || state.diagnostics.activeJobs > 0;
      publishUpgradeDiagnostics(state);
      armStalledHogWake(state);
      return null;
    }
    if (hullIndex > 0) {
      const [hull] = state.jobs.splice(hullIndex, 1);
      state.jobs.unshift(hull);
    }
  }
  primeNextAuthoredAssetPlan(state);
  const job = state.jobs.shift();
  if (!job) {
    state.running = state.inFlight > 0 || state.diagnostics.activeJobs > 0;
    publishUpgradeDiagnostics(state);
    armStalledHogWake(state);
    return null;
  }
  if (!jobStillNeeded(state, job)) {
    cancelQueuedJob(state, job);
    scheduleNextUpgradeFrame(state);
    return null;
  }
  if (!jobRunwayRegradeStillWanted(state, job)) {
    armRegradeEvictCooloff(job);
    cancelQueuedJob(state, job);
    scheduleNextUpgradeFrame(state);
    return null;
  }

  job.lifecycle = 'in-flight';
  job.serialSlotReleased = false;
  job.inFlightAtMs = monotonicNow();
  const requestedOptions = job.options || {};
  const requestedOwnerActive = requestedOptions.isResidencyOwnerActive;
  job.admission = createAsyncAdmission({
    label: `authored-upgrade:${String(job.key)}`,
    signal: requestedOptions.signal,
    timeoutMs: authoredUpgradeAdmissionDeadlineMs(live),
  });
  const admission = job.admission;
  const owner = { boundary: job.boundary, entity: job.entity };
  const boundaryToken = job.boundaryToken;
  const isBoundaryCurrent = () => upgradeTokensByBoundary.get(owner.boundary) === boundaryToken;
  const isOwnerActive = () => !state.retired && isBoundaryCurrent()
    && job.abortedStalled !== true
    && jobStillNeeded(state, owner)
    && (typeof requestedOwnerActive !== 'function' || requestedOwnerActive() === true);
  job.isAdmissionOwnerActive = isOwnerActive;
  const isResidencyOwnerActive = () => !admission.signal.aborted && isOwnerActive();
  isResidencyOwnerActive.ownerSnapshot = () => {
    let requestedActive = null;
    let requestedSnapshot = null;
    if (typeof requestedOwnerActive === 'function') {
      try { requestedActive = requestedOwnerActive() === true; } catch { requestedActive = false; }
      try { requestedSnapshot = requestedOwnerActive.ownerSnapshot?.() || null; } catch (error) {
        requestedSnapshot = { snapshotError: String(error?.message || error) };
      }
    }
    return {
      lifecycle: job.lifecycle || null,
      admissionAborted: admission.signal.aborted,
      queueRetired: state.retired === true,
      boundaryCurrent: isBoundaryCurrent(),
      abortedStalled: job.abortedStalled === true,
      jobStillNeeded: jobStillNeeded(state, owner),
      requestedOwnerActive: requestedActive,
      requestedOwner: requestedSnapshot,
    };
  };
  // The rebuild below severs job.options from the caller's request bag (queued jobs shared the
  // identity â€” mergeQueuedJobOptions wrote through it). Keep the request bag reachable so a
  // same-boundary join's carryAdmissionEpochToJoinedJob still lands the newest epoch on the
  // bag the caller may re-use, not only on the run's internal bag.
  job.requestOptions = requestedOptions;
  job.options = {
    ...requestedOptions,
    asyncAdmission: job.admission,
    signal: job.admission.signal,
    isAdmissionBoundaryCurrent: isBoundaryCurrent,
    isResidencyOwnerActive,
  };
  promoteReadableAdmission(job);
  if (authoredRuntimeState(state.scene)?.mode === 'flight') {
    // A loading request may only begin after reveal. Re-grade its scheduling phase at
    // admission, retaining its GPU lease policy while enabling the normal flight yields.
    // Loading's unconditional overlap must not survive into watched flight frames.
    job.options.yieldBetweenGpuStages = true;
    if (job.options.retainGpuOwnershipUntilSettled === true) {
      job.options.overlapAuthoredPipelineCompile = false;
    }
  }
  if (job.options && Object.isExtensible(job.options)
      && typeof job.options.isAbortedStalledAdmission !== 'function') {
    job.options.isAbortedStalledAdmission = () => job.abortedStalled === true;
  }
  if (state.firstFlightHandoffHold === true && job.options) {
    job.options.urgentFirstFlightAdmission = true;
  }
  state.inFlight++;
  const diagnostic = beginUpgradeDiagnostic(state, job);
  const releaseSerialSlotAfterPipelineStaging = () => {
    if (job.serialSlotReleased || job.lifecycle !== 'in-flight') return false;
    job.serialSlotReleased = true;
    state.inFlight = Math.max(0, state.inFlight - 1);
    state.diagnostics.activeAdmissionSlots = state.inFlight;
    scheduleNextUpgradeFrame(state);
    return true;
  };
  if (job.options && job.options.overlapAuthoredPipelineCompile === true
      && Object.isExtensible(job.options)) {
    // Loading composes one boundary at a time, then lets its exact GPU gate overlap the next CPU
    // admission. The authored overlap branches invoke this only after publishing pipelineReady.
    job.options.onAuthoredPipelineStaged = releaseSerialSlotAfterPipelineStaging;
  } else if (job.options && Object.isExtensible(job.options)
      && job.options.retainGpuOwnershipUntilSettled !== true
      && authoredRuntimeState(state.scene) && authoredRuntimeState(state.scene).mode === 'flight') {
    // Flight-mode glass-law overlap: the job still stages its GPU work detached (the exact
    // pipeline/GPU gate), but the serial slot frees only while a queued job's owner is on the
    // readable glass â€” the hole-in-the-picture case. An on-glass nemesis wing or cohort no
    // longer waits behind the whole in-flight job's upload drain; ambient jobs keep the
    // original hold-the-slot pacing that keeps two composes from colliding on soft GPUs.
    job.options.overlapAuthoredPipelineCompile = true;
    job.options.onAuthoredPipelineStaged = () => {
      const glassQueued = state.jobs.some((queued) => queued !== job
        && (entityIsOnReadableGlass(queued && queued.entity)
          // Same runway-inbound grade as rung 5: a hull due inside the promote horizon
          // is nearly on the glass â€” holding the serial slot through the running job's
          // whole upload drain would hand the pop it was staged to prevent.
          || entityIsAuthoredRunwayInbound(queued.entity, authoredRuntimeState(state.scene))));
      if (!glassQueued) return false;
      return releaseSerialSlotAfterPipelineStaging();
    };
  }
  // One entity begins CPU admission per frame. Non-overlap jobs and custom runs that do not enter
  // an authored overlap branch keep the original single-flight semantics; loading authored jobs
  // release only this internal slot once their detached root reaches the exact pipeline/GPU gate.
  const run = typeof job.run === 'function'
    ? () => job.run({ options: job.options, admission: job.admission, boundary: job.boundary })
    : () => upgradeBoundary(
      job.boundary,
      job.fallbackRoot,
      job.entity,
      job.renderer,
      job.scene,
      job.options,
      job.setActive,
    );
  let result = null;
  let failure = null;
  const work = Promise.resolve().then(() => {
    assertAuthoredVisualPreparationActive(job.options, 'before-queued-upgrade');
    return run();
  });
  job.admission.wait(work).then((value) => {
    // The receipt carries what the run actually produced even when the owner went stale
    // mid-flight â€” a joiner parked on this completion must still see the compose it waited
    // on. The assert below still drives the stale-owner bookkeeping (residency release,
    // readmission marking) through the catch; it must not erase the delivered result.
    result = value;
    assertAuthoredVisualPreparationActive(job.options, 'after-queued-upgrade');
    if (diagnostic.endedAtMs == null) {
      diagnostic.status = job.boundary && job.boundary.userData
        ? job.boundary.userData.authoredAssetState || 'completed'
        : 'completed';
    }
  }).catch((error) => {
    failure = error;
    const timedOut = error && error.name === 'TimeoutError';
    const cancelled = job.admission.signal.aborted || error && error.name === 'AbortError';
    job.admission.abort(error);
    // D48: the admission deadline firing is exactly the recurrence the defect ledger asks
    // evidence for â€” stamp the in-flight prepare phase, asset/root identity, renderer
    // generation, elapsed wall time and graphics-context state beside the verdict. Additive
    // only: a watchdog-sealed diagnostic keeps its seal and still gains the evidence block.
    if (timedOut) stampAdmissionTimeoutEvidence(job, diagnostic);
    // A diagnostic the watchdog already closed (stall verdict, owner-inactive settle) is a
    // sealed record â€” the abandoned run's late rejection must not overwrite it, the same way
    // the abortedStalled guard below keeps its boundary state off the replacement owner's.
    if (diagnostic.endedAtMs == null) {
      diagnostic.status = timedOut ? 'stalled-slot-released'
        : job.boundary?.userData?.authoredAssetState === 'unavailable' ? 'unavailable'
          : cancelled ? 'awaiting-authored-admission' : 'fallback-after-error';
      diagnostic.error = error && error.message ? error.message : String(error);
    }
    // A retired queue may already have a fresh job for this same mounted boundary. Its old
    // failure cannot release the new owner's residency or overwrite the new publication.
    if (job.abortedStalled === true) {
      // A stall-aborted job's boundary already readmitted â€” the abandoned run's late verdict
      // must not stomp the fresh 'awaiting-authored-admission' state its replacement rides on.
      // Releasing residency here would mark the boundary a dead owner forever (the released-
      // owner set has no un-release), killing the replacement job's requests mid-decode.
    } else if (job.options.isAdmissionBoundaryCurrent()
        && job.boundary?.userData?.authoredAssetState !== 'authored'
        && job.boundary?.userData?.authoredAssetState !== 'authored-prepared') {
      // Post-commit aborts (e.g. the deferred dispose-yield rejecting after publish
      // ran) land here too â€” releasing residency or re-marking readmission on an
      // already-committed boundary only churns the mounted authored root.
      const retainMountedShip = cancelled && !timedOut && hasMountedAuthoredShip(job.boundary);
      if (!retainMountedShip && job.options.retainGpuOwnershipUntilSettled === true) {
        const release = () => {
          if (job.options.isAdmissionBoundaryCurrent()
              && job.boundary?.userData?.authoredAssetState !== 'authored'
              && job.boundary?.userData?.authoredAssetState !== 'authored-prepared') {
            releaseBoundaryResidency(job.renderer, job.boundary, 'queued-upgrade-retired');
          }
        };
        work.then(release, release).catch(error => {
          dedupWarn('partsLibrary:residency-retirement', '[partsLibrary] deferred authored residency retirement failed', error);
        });
      } else if (!retainMountedShip) {
        releaseBoundaryResidency(job.renderer, job.boundary, 'queued-upgrade-failed');
      }
      if (timedOut) {
        job.boundary.userData.authoredAssetState = 'unavailable';
        job.boundary.userData.authoredFailureReason = 'admission-deadline';
        setPresentationAdmission(job.entity, PRESENTATION_ADMISSION.unavailable);
      } else if ((cancelled || job.entity && job.entity.alive === false)
          && job.boundary.userData.authoredAssetState !== 'unavailable') {
        markAuthoredBoundaryForReadmission(job.boundary, 'queued-upgrade-owner-inactive');
        if (job.entity && job.entity.alive === false && job.boundary && job.boundary.parent) {
          // The job's owner died under a kept boundary (save recook) â€” a terminal verdict would
          // strand the restored entity that rebinds to this mesh. Readmission status re-requests.
          if (diagnostic.endedAtMs == null) diagnostic.status = 'awaiting-authored-admission';
          console.info('[partsLibrary] queued authored composition aborted; owner left before publish');
        }
      } else {
        if (job.boundary.userData.authoredAssetState !== 'unavailable') {
          job.boundary.userData.authoredAssetState = 'fallback-after-error';
        }
      }
    }
    if (!cancelled && !timedOut) {
      dedupWarn('partsLibrary:queued-composition-failed', '[partsLibrary] queued authored composition failed; retaining fallback', error);
    }
  })
    .finally(() => {
      releaseSerialSlotAfterPipelineStaging();
      if (job.lifecycle === 'in-flight') job.lifecycle = 'settled';
      job.admission.finish();
      finishUpgradeDiagnostic(state, job, diagnostic);
      cleanupQueuedJob(state, job);
      settleUpgradeJob(job, diagnostic.status, result, failure);
      state.running = state.inFlight > 0 || state.jobs.length > 0 || state.diagnostics.activeJobs > 0;
      armStalledHogWake(state);
      scheduleNextUpgradeFrame(state);
    });
  scheduleNextUpgradeFrame(state);
  return job.completion;
}

function authoredUpgradeConcurrencyLimit(scene) {
  const live = authoredRuntimeState(scene) || {};
  const render = live.render || {};
  const nowMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  return resolveAuthoredUpgradeConcurrency({
    mode: live.mode,
    opening: render.deferNoncriticalMeshStreaming === true,
    deferNoncriticalMeshStreaming: render.deferNoncriticalMeshStreaming === true,
    firstPlayableFrameAt: render.firstPlayableFrameAt,
    lastPresentDtMs: render.lastPresentDtMs,
    nowMs,
  });
}

// Per-lane bound on speculative decode chains: the next few queued jobs of each lane warm the
// same `url::slot` cache the admission call reads, so the serial slot stops paying fetch+decode
// for a job whose turn already arrived. Kept small â€” each chain pins decoded assets in residency
// until its job settles, and a cancelled job's warm-up is the waste the bound exists to cap.
const AUTHORED_JOB_PREFETCH_DEPTH = 2;

function primeNextAuthoredAssetPlan(state) {
  const liveState = authoredRuntimeState(state.scene);
  if (!state || !liveState || liveState.mode !== 'flight') return;
  if (state.firstFlightHandoffHold === true) {
    if (state.firstFlightPrefetchJob
        && state.jobs.includes(state.firstFlightPrefetchJob)
        && jobStillNeeded(state, state.firstFlightPrefetchJob)) return;
    state.firstFlightPrefetchJob = null;
    const player = liveState.entities?.get?.(liveState.playerId);
    const eligible = state.jobs.filter((job) => firstFlightHoldPassJob(state, job)
      && job.renderer && jobStillNeeded(state, job) && !job.prefetchPromise
      // A requestless non-ship's prefetch resolves null immediately â€” it would still park
      // the first-flight slot for a whole serial admit while real warms wait behind it.
      && ((job.entity && job.entity.type === 'ship') || authoredUpgradeAssetRequests(job).length > 0));
    eligible.sort((a, b) => {
      const priority = authoredUpgradePriority(a) - authoredUpgradePriority(b);
      if (priority) return priority;
      return (planarRangeWU(a.entity, player) ?? Infinity)
        - (planarRangeWU(b.entity, player) ?? Infinity);
    });
    const job = eligible[0];
    if (!job) return;
    state.firstFlightPrefetchJob = job;
    // Same job-liveness compose as the general prefetch: a dropped first-flight job's late
    // retain would otherwise revive the owner cancelQueuedJob just released.
    job.prefetchPromise = startAuthoredJobAssetPrefetch(job) || Promise.resolve();
    job.prefetchPromise.then(() => {
      job.prefetchResolved = true;
      scheduleNextUpgradeFrame(state);
    }, (error) => {
      job.prefetchError = error && error.message ? error.message : String(error);
      scheduleNextUpgradeFrame(state);
    });
    return;
  }
  // Only prepare the jobs nearest the serial slot. The old loop started a preload Promise for
  // every queued ship, which effectively asked the serial decode lane to process the whole live
  // galaxy while the player was already flying. Bounded lookahead keeps the same authored asset
  // and exact composition, but caps speculative decode/GPU residency demand to the next few
  // boundaries. The lookahead is not ship-only: place/station/fx/payload jobs pay the same
  // fetch+decode inside the serial slot when they arrive cold. The bound is per lane â€”
  // AUTHORED_JOB_PREFETCH_DEPTH ship jobs and non-ship jobs warm ahead of admission, so a
  // non-ship head cannot starve the ships behind it. Every warmed chain joins the decode lane
  // as an ambient entry, so a deadline splice (admitted job, urgent LOD demotion) still passes.
  let shipLaneWarmed = 0;
  let otherLaneWarmed = 0;
  // Index walk, not for-of: the splices below would otherwise skip the element that slides
  // into a removed job's slot â€” an evict's neighbor misses this pass's re-grade + prefetch.
  for (let jobIndex = 0; jobIndex < state.jobs.length; jobIndex++) {
    const job = state.jobs[jobIndex];
    if (shipLaneWarmed >= AUTHORED_JOB_PREFETCH_DEPTH
        && otherLaneWarmed >= AUTHORED_JOB_PREFETCH_DEPTH) break;
    if (!jobStillNeeded(state, job)) {
      state.jobs.splice(jobIndex, 1);
      jobIndex -= 1;
      cancelQueuedJob(state, job);
      continue;
    }
    // The admit gate's re-grade runs here too: a departed graze sitting top-2 would otherwise
    // pay the whole fetch+decode before admit ever sees it.
    if (!jobRunwayRegradeStillWanted(state, job)) {
      armRegradeEvictCooloff(job);
      state.jobs.splice(jobIndex, 1);
      jobIndex -= 1;
      cancelQueuedJob(state, job);
      continue;
    }
    if (!job.entity || !job.renderer) continue;
    const isShip = job.entity.type === 'ship';
    if (isShip ? shipLaneWarmed >= AUTHORED_JOB_PREFETCH_DEPTH
        : otherLaneWarmed >= AUTHORED_JOB_PREFETCH_DEPTH) continue;
    if (job.prefetchPromise) {
      // Warming from an earlier prime still occupies a lane slot â€” the bound is over the next N
      // warm plans per lane, not the count this one call begins.
      if (isShip) shipLaneWarmed += 1; else otherLaneWarmed += 1;
      continue;
    }
    const prefetch = startAuthoredJobAssetPrefetch(job);
    if (!prefetch) continue;
    job.prefetchPromise = prefetch;
    job.prefetchPromise.then(() => {
      job.prefetchResolved = true;
    }).catch((error) => {
      job.prefetchError = error && error.message ? error.message : String(error);
    });
    if (isShip) shipLaneWarmed += 1; else otherLaneWarmed += 1;
  }
}

function monotonicNow() {
  return globalThis.performance && typeof globalThis.performance.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

// Per-job phase timings (decode/compose/pipeline/commit) live on the boundary while its one
// serial admission runs, then ride the job's diagnostic for the frame-solid probe. One small
// object per upgrade job â€” jobs are heavyweight by nature, this adds nothing measurable.
const ADMISSION_PHASE_KEYS = ['decode', 'compose', 'pipeline', 'commit'];

function beginAdmissionPhaseTimings(boundary) {
  if (!boundary || !boundary.userData) return null;
  const timings = {};
  boundary.userData.__admissionPhaseTimings = timings;
  return timings;
}

function endAdmissionPhase(timings, phase, startedAtMs) {
  if (!timings) return;
  timings[`${phase}Ms`] = Math.max(0, monotonicNow() - startedAtMs);
}

function recordAdmissionWork(elapsedMs, hitchOwner = null) {
  // Phase receipts still track end-to-end latency. Frame accounting only owns
  // time spent executing a synchronous slice in this callback or task.
  const perf = authoredRuntimeState()?.perfRuntime;
  if (perf && typeof perf.recordAdmissionWork === 'function') {
    perf.recordAdmissionWork(elapsedMs);
  }
  if (hitchOwner && perf?.renderWorkEnabled === true
      && typeof perf.recordRenderWork === 'function') {
    perf.recordRenderWork(hitchOwner, elapsedMs);
  }
}

// D48 evidence contract (DEMO_READINESS Â§6): when the authored admission deadline trips, the
// diagnostic must retain enough to tell a rejected bounded job from a native main-thread stall â€”
// the prepare phase in flight, the asset/root identity, the renderer generation, elapsed wall
// time, and the graphics-context state at the moment the deadline fired. Additive by design so
// it can also enrich a diagnostic the stall watchdog already sealed.
function stampAdmissionTimeoutEvidence(job, diagnostic) {
  if (!diagnostic || diagnostic.timeoutEvidence) return;
  const boundary = job && job.boundary;
  const boundaryData = boundary && boundary.userData;
  const timings = boundaryData ? boundaryData.__admissionPhaseTimings : null;
  // Phases stamp `${phase}Ms` on completion, serially (decode â†’ compose â†’ pipeline â†’ commit);
  // the first key without a stamp is the phase the deadline caught in flight. No timings object
  // at all means the run never reached the decode gate (queue setup / prefetch window).
  let preparePhase = 'pre-decode';
  if (timings) {
    preparePhase = 'post-commit';
    for (const phase of ADMISSION_PHASE_KEYS) {
      if (!Number.isFinite(Number(timings[`${phase}Ms`]))) { preparePhase = phase; break; }
    }
  }
  const live = authoredRuntimeState(job?.boundary);
  const render = live && live.render;
  const renderer = job && job.renderer;
  let glContextLost = null;
  try {
    const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    glContextLost = gl && typeof gl.isContextLost === 'function' ? gl.isContextLost() : null;
  } catch {
    glContextLost = null;
  }
  const startedAtMs = Number.isFinite(diagnostic.startedAtMs) ? diagnostic.startedAtMs : monotonicNow();
  diagnostic.timeoutEvidence = {
    preparePhase,
    authoredAssetState: boundaryData ? boundaryData.authoredAssetState || null : null,
    phaseTimingsMs: timings ? { ...timings } : null,
    assetUrls: [...((job && job.assetUrls) || [])],
    root: boundary ? {
      name: boundary.name || null,
      uuid: boundary.uuid || null,
      type: boundary.type || null,
    } : null,
    rendererGeneration: render && render.admissionRunGeneration != null
      ? render.admissionRunGeneration : null,
    elapsedMs: Math.round(Math.max(0, monotonicNow() - startedAtMs)),
    graphicsContext: {
      glContextLost,
      renderContextLost: render ? render.contextLost === true : null,
      contextRecoveryPending: !!(render && render.contextRecovery
        && render.contextRecovery.pending === true),
    },
  };
}

function beginUpgradeDiagnostic(state, job) {
  const perf = authoredRuntimeState(state.scene)?.perfRuntime;
  let backgroundJob = null;
  if (perf?.backgroundJobTrackingEnabled === true
    && typeof perf.beginBackgroundJob === 'function') {
    try {
      backgroundJob = perf.beginBackgroundJob('authored-upgrade', {
        sourceSequence: job.sequence,
      });
    } catch {
      backgroundJob = null;
    }
  }
  job.perfBackgroundJob = backgroundJob;
  job.perfBackgroundJobOwner = perf || null;
  const diagnostic = {
    sequence: job.sequence,
    key: typeof job.key === 'string' ? job.key : 'boundary',
    entityId: job.entity && job.entity.id,
    entityType: job.entity && job.entity.type || null,
    priority: authoredUpgradePriority(job),
    modeAtStart: authoredRuntimeState(state.scene) && authoredRuntimeState(state.scene).mode || null,
    assetUrls: [...job.assetUrls],
    cacheStatus: authoredUpgradeCacheStatus(job),
    estimatedBytes: job.estimatedBytes,
    startedAtMs: monotonicNow(),
    endedAtMs: null,
    durationMs: null,
    status: 'running',
    backgroundJobId: backgroundJob?.backgroundJobId ?? null,
    backgroundJobOrigin: backgroundJob ? { ...backgroundJob.origin } : null,
  };
  job.upgradeDiagnostic = diagnostic;
  state.diagnostics.jobs.push(diagnostic);
  if (state.diagnostics.jobs.length > 128) state.diagnostics.jobs.splice(0, state.diagnostics.jobs.length - 128);
  state.diagnostics.activeJobs++;
  state.diagnostics.maxConcurrentJobs = Math.max(
    state.diagnostics.maxConcurrentJobs,
    state.diagnostics.activeJobs,
  );
  state.diagnostics.activePlannedBytes += job.estimatedBytes;
  state.diagnostics.peakActivePlannedBytes = Math.max(
    state.diagnostics.peakActivePlannedBytes,
    state.diagnostics.activePlannedBytes,
  );
  publishUpgradeDiagnostics(state, job.renderer);
  return diagnostic;
}

function finishUpgradeDiagnostic(state, job, diagnostic) {
  // Pipeline overlap and cancellation may both settle; diagnostic accounting is idempotent.
  if (!diagnostic || diagnostic.endedAtMs != null) return;
  diagnostic.endedAtMs = monotonicNow();
  diagnostic.durationMs = Math.max(0, diagnostic.endedAtMs - diagnostic.startedAtMs);
  const boundaryTimings = upgradeTokensByBoundary.get(job.boundary) === job.boundaryToken
    && job.boundary && job.boundary.userData
    ? job.boundary.userData.__admissionPhaseTimings
    : null;
  if (boundaryTimings) {
    diagnostic.phases = {};
    for (const phase of ADMISSION_PHASE_KEYS) {
      const value = Number(boundaryTimings[`${phase}Ms`]);
      if (Number.isFinite(value)) diagnostic.phases[`${phase}Ms`] = Math.round(value);
    }
    for (const key of ['policiesMs', 'compileMs', 'residencyMs']) {
      const value = Number(boundaryTimings[key]);
      if (Number.isFinite(value)) diagnostic.phases[key] = Math.round(value);
    }
    delete job.boundary.userData.__admissionPhaseTimings;
  }
  diagnostic.transferBytes = resourceBytesForUrls(job.assetUrls);
  const perf = job.perfBackgroundJobOwner;
  if (perf && typeof perf.endBackgroundJob === 'function' && job.perfBackgroundJob) {
    try { perf.endBackgroundJob(job.perfBackgroundJob, diagnostic.status); } catch { /* evidence only */ }
  }
  job.perfBackgroundJob = null;
  job.perfBackgroundJobOwner = null;
  state.diagnostics.activeJobs = Math.max(0, state.diagnostics.activeJobs - 1);
  state.diagnostics.activePlannedBytes = Math.max(
    0,
    state.diagnostics.activePlannedBytes - job.estimatedBytes,
  );
  publishUpgradeDiagnostics(state, job.renderer);
}

function recordUpgradeCancellation(state, job) {
  if (!state || !state.diagnostics || !job || job.diagnosticCancellationRecorded) return;
  job.diagnosticCancellationRecorded = true;
  state.diagnostics.jobs.push({
    sequence: job.sequence,
    key: typeof job.key === 'string' ? job.key : 'boundary',
    entityId: job.entity && job.entity.id,
    entityType: job.entity && job.entity.type || null,
    priority: authoredUpgradePriority(job),
    modeAtStart: authoredRuntimeState(state.scene) && authoredRuntimeState(state.scene).mode || null,
    assetUrls: [...(job.assetUrls || [])],
    cacheStatus: authoredUpgradeCacheStatus(job),
    estimatedBytes: job.estimatedBytes || 0,
    startedAtMs: null,
    endedAtMs: monotonicNow(),
    durationMs: 0,
    status: 'cancelled-before-load',
  });
  publishUpgradeDiagnostics(state, job.renderer);
}

function resourceBytesForUrls(urls) {
  if (!globalThis.performance || typeof globalThis.performance.getEntriesByName !== 'function') return 0;
  let bytes = 0;
  for (const url of urls || []) {
    const entries = globalThis.performance.getEntriesByName(url);
    const resource = entries && entries[entries.length - 1];
    bytes += Number(resource && (resource.decodedBodySize || resource.transferSize)) || 0;
  }
  return bytes;
}

function publishUpgradeDiagnostics(state, renderer = null) {
  // This semaphore covers decode/compose until exact GPU preparation is staged. Whole
  // admission lifetimes above remain active through the overlapping GPU/commit tail.
  state.diagnostics.activeAdmissionSlots = state.inFlight;
  state.diagnostics.maxConcurrentAdmissionSlots = Math.max(
    state.diagnostics.maxConcurrentAdmissionSlots,
    state.inFlight,
  );
  const decode = renderer && decodeAdmissionDiagnosticsByRenderer.get(renderer);
  if (decode) {
    state.diagnostics.maxConcurrentDecode = Math.max(state.diagnostics.maxConcurrentDecode, decode.maxConcurrent);
    state.diagnostics.partLoads = decode.loads.slice(-128);
  } else if (state.diagnostics.jobs.length > 0) {
    // The renderer admission lane is serial by construction even when a custom probe job bypasses it.
    state.diagnostics.maxConcurrentDecode = Math.max(state.diagnostics.maxConcurrentDecode, 1);
  }
  if (!state.retired && state.scene && state.scene.userData) {
    state.scene.userData.authoredUpgradeDiagnostics = state.diagnostics;
  }
}

function jobStillNeeded(state, job) {
  if (!state || !job || !job.boundary) return false;
  if (!boundaryBelongsToScene(job.boundary, state.scene)) return false;
  const entity = job.entity;
  if (!entity || entity.alive === false) return false;
  // Once render ownership has published a mesh, only its active boundary may consume residency.
  // Station HLOD publishes an outer wrapper while the authored boundary remains nested below its
  // detailed root; a replaced or sector-transition boundary will no longer descend from that mesh.
  if (entity.mesh && !boundaryBelongsToEntityMesh(job.boundary, entity.mesh)) return false;
  return true;
}

function boundaryBelongsToEntityMesh(boundary, entityMesh) {
  for (let node = boundary; node; node = node.parent) {
    if (node === entityMesh) return true;
  }
  return false;
}

function boundaryBelongsToScene(boundary, scene) {
  for (let node = boundary; node; node = node.parent) {
    if (node === scene) return true;
  }
  return false;
}

export function getAuthoredUpgradeQueueStats(scene) {
  const state = scene && upgradeQueuesByScene.get(scene);
  return {
    pending: state ? state.jobs.length : 0,
    running: !!(state && state.running),
  };
}

export function describeAuthoredUpgradeQueue(scene) {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return { present: false, pending: 0, inFlight: 0, running: false, held: false, jobs: [] };
  const jobs = [];
  const seen = new Set();
  // `jobs` is a display sample, but the aggregate flags must scan the whole set: overlap
  // releases the serial slot once a job's pipeline stages, so dozens of detached admissions can
  // be mid-compile while the first eight entries already read settled â€” an idle verdict sampled
  // from the truncated list released the cook with site/place jobs still linking into flight.
  let compiling = 0;
  for (const job of [...state.jobs, ...state.byBoundary.values()]) {
    if (!job || seen.has(job)) continue;
    seen.add(job);
    const status = job.boundary && job.boundary.userData
      ? job.boundary.userData.authoredAssetState
      : null;
    if (job.lifecycle === 'in-flight' || status === 'compiling-pipelines') compiling += 1;
    if (jobs.length < 8) {
      jobs.push({
        key: job.key || null,
        lifecycle: job.lifecycle || null,
        status,
      });
    }
  }
  return {
    present: true,
    pending: state.jobs.length,
    inFlight: state.inFlight,
    running: !!state.running,
    held: state.openingHandoffHold === true || state.firstFlightHandoffHold === true,
    openingHeld: state.openingHandoffHold === true,
    firstFlightHeld: state.firstFlightHandoffHold === true,
    frameScheduled: state.frameScheduled === true,
    compiling,
    jobs,
  };
}

/** Detached-boundary leak diagnostics: reports which authored registries still hold
 * this boundary so witness tooling can name the retainer without heap archaeology. */
export function inspectAuthoredBoundaryRegistrations(scene, boundary) {
  const out = {
    preparedRoots: 0,
    queuedLifecycle: null,
    queuedKey: null,
    inJobsArray: 0,
  };
  if (!scene || !boundary) return out;
  const state = sceneStates.get(scene);
  const roots = state && state.preparedAuthoredRoots && state.preparedAuthoredRoots.get(boundary);
  if (roots && roots.size) out.preparedRoots = roots.size;
  const queue = upgradeQueuesByScene.get(scene);
  if (queue) {
    const job = queue.byBoundary.get(boundary);
    if (job) {
      out.queuedLifecycle = job.lifecycle || 'queued';
      out.queuedKey = job.key || null;
    }
    for (const queued of queue.jobs) {
      if (queued && queued.boundary === boundary) out.inJobsArray += 1;
    }
  }
  return out;
}

/** Admit queued upgrades without waiting for a display rAF. Loading-shell only. */
export function pumpAuthoredUpgradeQueue(scene, options = {}) {
  const state = scene && upgradeQueuesByScene.get(scene);
  if (!state) return { pumped: 0, pending: 0, inFlight: 0, held: false };
  if (state.firstFlightHandoffHold === true && options.force !== true) {
    return { pumped: 0, pending: state.jobs.length, inFlight: state.inFlight, held: true };
  }
  if (state.openingHandoffHold === true) {
    state.openingHandoffHold = false;
  }
  const only = typeof options.only === 'function' ? options.only : null;
  if (only) {
    const preferred = [];
    const deferred = [];
    for (const job of state.jobs) {
      if (only(job)) preferred.push(job);
      else deferred.push(job);
    }
    if (preferred.length) state.jobs = preferred.concat(deferred);
  }
  let pumped = 0;
  const limit = Math.max(1, authoredUpgradeConcurrencyLimit(state.scene));
  while (state.jobs.length > 0 && state.inFlight < limit && pumped < limit) {
    if (only && !only(state.jobs[0])) break;
    const pendingBefore = state.jobs.length;
    const inFlightBefore = state.inFlight;
    admitNextUpgradeJob(state);
    if (state.jobs.length >= pendingBefore && state.inFlight <= inFlightBefore) break;
    pumped += 1;
  }
  return {
    pumped,
    pending: state.jobs.length,
    inFlight: state.inFlight,
    held: false,
  };
}

/** Detached authored roots that have compiled but not yet swapped into the live graph. */
export function collectPreparedAuthoredCompileRoots(scene) {
  const roots = [];
  const seen = new Set();
  const state = scene && sceneStates.get(scene);
  if (!state || !state.preparedAuthoredRoots) return roots;
  for (const prepared of state.preparedAuthoredRoots.values()) {
    for (const root of prepared) {
      if (!root || seen.has(root)) continue;
      if (root.isObject3D !== true && typeof root.traverse !== 'function') continue;
      seen.add(root);
      roots.push(root);
    }
  }
  return roots;
}

/** Loading-shell wait only. Does not change the flight-start readiness gate. */
export async function waitForAuthoredUpgradeQueueIdle(scene, options = {}) {
  const timeoutMs = Math.max(0, Number(options.timeoutMs) || 6000);
  const stale = typeof options.stale === 'function' ? options.stale : () => false;
  const yieldToMain = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : () => new Promise((resolve) => setTimeout(resolve, 16));
  const started = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now());
  const snapshot = () => {
    const described = describeAuthoredUpgradeQueue(scene);
    return {
      pending: described.pending,
      inFlight: described.inFlight,
      running: described.running,
      compiling: described.compiling > 0,
    };
  };
  const pump = () => {
    if (typeof options.pump === 'function') return options.pump();
    return pumpAuthoredUpgradeQueue(scene);
  };
  while (now() - started < timeoutMs) {
    if (stale()) return { idle: false, superseded: true, waitedMs: now() - started, ...snapshot() };
    pump();
    const stats = snapshot();
    if (stats.pending === 0 && stats.inFlight === 0 && stats.running !== true
        && stats.compiling !== true) {
      return { idle: true, waitedMs: now() - started, ...stats };
    }
    await yieldToMain();
  }
  return { idle: false, waitedMs: now() - started, ...snapshot() };
}

function openingAssetRoot(entry, state, meshes) {
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(entry && entry.id)
    : (state && state.entityList || []).find((item) => item && item.id === (entry && entry.id));
  return (meshes && typeof meshes.get === 'function' && meshes.get(entry && entry.id))
    || (entity && entity.mesh)
    || null;
}

function openingAssetCanStillSettle(entry, state, meshes) {
  if (!entry) return false;
  if (isFlightReadyStatus(entry.status) || authoredOpeningFailedClosed(entry.status)) return false;
  const root = openingAssetRoot(entry, state, meshes);
  const promise = root && root.userData && root.userData.authoredUpgradePromise;
  if ((entry.status === 'loading' || entry.status === 'compiling-pipelines') && promise) return true;
  return typeof (root && root.userData && root.userData.requestAuthoredUpgrade) === 'function';
}

/** Kick nearby opening-composition upgrades that are still waiting for a first draw. */
export function requestOpeningCompositionUpgrades(state, renderer, scene, meshes) {
  if (!state || !renderer || !scene) return { requested: 0, ids: [] };
  const ids = [];
  const list = Array.isArray(state.entityList) ? state.entityList : [];
  for (const entity of list) {
    if (!isInitialAuthoredCompositionEntity(entity, state)) continue;
    const root = (meshes && typeof meshes.get === 'function' && meshes.get(entity.id))
      || (entity && entity.mesh)
      || null;
    const request = root && root.userData && root.userData.requestAuthoredUpgrade;
    if (typeof request !== 'function') continue;
    const status = (root.userData && root.userData.authoredAssetState) || authoredAssetState(entity);
    if (authoredOpeningFailedClosed(status) || isFlightReadyStatus(status)) continue;
    if (authoredAdmissionStarted(status) && root.userData.authoredUpgradePromise) continue;
    // The opening set IS the first frame â€” arm admissionVisible so its decodes and compile
    // tails jump every speculative warm queued in front of the ready latch (the hook re-grades
    // an already-in-flight job on each repeat call).
    request(renderer, scene, { admissionVisible: true });
    ids.push(entity.id);
  }
  return { requested: ids.length, ids };
}

/** Loading-shell wait only. Nearby opening actors settle before the live-scene cook, not the flight gate. */
export async function waitForOpeningCompositionSettled(state, options = {}) {
  const timeoutMs = Math.max(0, Number(options.timeoutMs) || 8000);
  const stale = typeof options.stale === 'function' ? options.stale : () => false;
  const yieldToMain = typeof options.yieldToMain === 'function'
    ? options.yieldToMain
    : () => new Promise((resolve) => setTimeout(resolve, 16));
  const started = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now());
  const request = () => {
    if (typeof options.request === 'function') return options.request();
    return requestOpeningCompositionUpgrades(state, options.renderer, options.scene, options.meshes);
  };
  const pump = () => {
    if (typeof options.pump === 'function') return options.pump();
    const live = options.state || state;
    return pumpAuthoredUpgradeQueue(options.scene, {
      only: (job) => !!(job && job.entity && isInitialAuthoredCompositionEntity(job.entity, live)),
    });
  };
  let lastRequest = { requested: 0, ids: [] };
  const observedUpgrades = new WeakSet();
  // Settle-verdict latch: under the worker lane the readiness verdict reads a mirror that can
  // sit one transport frame behind the authored upgrades it gates. Require pending===0 on two
  // consecutive observations (the mirror consumes a fresh transport frame between polls); the
  // same rule on the in-process lane costs one extra yield and no verdict change.
  let settledPolls = 0;
  while (now() - started < timeoutMs) {
    if (stale()) {
      return {
        settled: false,
        reason: 'superseded',
        waitedMs: now() - started,
        pending: -1,
        ids: [],
        requested: lastRequest,
        queue: describeAuthoredUpgradeQueue(options.scene),
      };
    }
    lastRequest = request();
    pump();
    const readiness = authoredCriticalVisualReadiness(state);
    const pending = (readiness && readiness.openingPending) || [];
    if (pending.length === 0) {
      settledPolls++;
      if (settledPolls >= 2) {
        return {
          settled: true,
          waitedMs: now() - started,
          pending: 0,
          ids: [],
          requested: lastRequest,
          queue: describeAuthoredUpgradeQueue(options.scene),
        };
      }
      await yieldToMain();
      continue;
    }
    settledPolls = 0;
    const stillOpen = pending.filter((entry) => (
      openingAssetCanStillSettle(entry, state, options.meshes)
    ));
    if (stillOpen.length === 0) {
      return {
        settled: false,
        reason: 'unstartable',
        waitedMs: now() - started,
        pending: pending.length,
        ids: pending.map((entry) => entry && entry.id).filter(Boolean),
        statuses: pending.map((entry) => describeOpeningPending(entry)),
        requested: lastRequest,
        queue: describeAuthoredUpgradeQueue(options.scene),
      };
    }
    for (const entry of stillOpen) {
      const root = openingAssetRoot(entry, state, options.meshes);
      const promise = root?.userData?.authoredUpgradePromise;
      if (!promise || typeof promise.then !== 'function' || observedUpgrades.has(promise)) continue;
      observedUpgrades.add(promise);
      // A published completion can be a derived promise. Observe rejection without
      // holding the poll for it or installing another listener on each loading frame.
      Promise.resolve(promise).catch(() => {});
    }
    // Only the next loading turn can recheck the published readiness snapshot.
    await yieldToMain();
  }
  const readiness = authoredCriticalVisualReadiness(state);
  const pending = (readiness && readiness.openingPending) || [];
  return {
    settled: false,
    reason: 'timeout',
    waitedMs: now() - started,
    pending: pending.length,
    ids: pending.map((entry) => entry && entry.id).filter(Boolean),
    statuses: pending.map((entry) => describeOpeningPending(entry)),
    requested: lastRequest,
    queue: describeAuthoredUpgradeQueue(options.scene),
  };
}

function describeOpeningPending(entry) {
  if (!entry) return '';
  const bits = [entry.id, entry.status, entry.type, entry.defId];
  if (entry.hook === false) bits.push('no-hook');
  if (entry.promised === false) bits.push('no-promise');
  return bits.filter((bit) => bit !== undefined && bit !== null && bit !== '').join(':');
}

export function preloadAuthoredPartLibrary(renderer, options = {}) {
  return loadCanonicalLibrary(renderer, options);
}

const nativeFoundryFurniture = new Map();
for (const arenaPhase of ['furnace_active', 'shutter_slow']) {
  const toys = planFoundryFurniture({ arenaPhase });
  for (const toy of toys) {
    if (toy.solid === true && ['gate', 'furnace', 'shutter'].includes(toy.kind)) {
      nativeFoundryFurniture.set(toy.id, toy);
    }
  }
}

export function isWindowRecoveryNativeFoundryFurniture(entity, root) {
  const room = entity?.data;
  const data = root?.userData;
  if (entity?.type !== 'station' || entity.alive === false || entity.collides !== true
      || entity.ownerId != null || !(entity.occupantGeneration > 0)
      || data?.presentationOccupantGeneration !== entity.occupantGeneration
      || !root.parent || root.visible !== true || data.kind !== 'station'
      || data.generatedVisualProducer !== 'visual-factory-procedural'
      || room?.roomOwner !== ARENA_ROOM_OWNER || room.roomKind !== data.roomToy
      || room.packagedPropFile || room.placeId || room.archetypeGlb || room.landmarkGlb
      || room.assetRef || room.authoredAssetId || room.isGate || room.isWormhole) return false;
  if (room.roomKind === 'plate') return representativeCombatRecipeForEntity(entity) != null;
  const toy = nativeFoundryFurniture.get(room.roomToyId);
  if (!toy || toy.kind !== room.roomKind || toy.radius !== entity.radius
      || room.roomDynamic !== (toy.dynamic === true) || room.surfaceMaterial !== toy.material
      || room.propRole !== (toy.propRole ?? null)) return false;
  const roomId = /^survival-room-w(0|[1-9]\d*)-(.+)$/.exec(room.roomSolidId);
  return !!roomId && Number.isSafeInteger(Number(roomId[1])) && roomId[2] === toy.id;
}

/** Flight may start when the visuals guaranteed to be in the opening composition are authored.
 * Other traffic and hostile ships remain quality-preserving on-demand upgrades and cannot hold the
 * player behind a global queue drain. */
export function authoredCriticalVisualReadiness(state, {
  windowRecovery = false,
  rootForEntity = entity => openingReadinessRoot(entity, state),
} = {}) {
  const assetState = entity => {
    const root = rootForEntity(entity);
    if (windowRecovery && isWindowRecoveryNativeFoundryFurniture(entity, root)) return 'shell-ready';
    return authoredAssetState(entity, root);
  };
  const entities = state && state.entities;
  const player = entities && typeof entities.get === 'function'
    ? entities.get(state.playerId)
    : (state && state.entityList || []).find((entity) => entity && entity.id === state.playerId);
  const playerStatus = assetState(player);
  const currentSectorId = state && state.world && state.world.currentSectorId;
  const isStartingSector = currentSectorId === 'sector_helios_prime';
  const entityList = state && state.entityList || (entities && typeof entities.values === 'function'
    ? [...entities.values()]
    : []);
  const hub = isStartingSector ? entityList.find(isCriticalStartingHub) : null;
  const needsStartingHub = !!(hub && isOpeningFlightGateEntity(hub, state));
  const hubStatus = hub ? assetState(hub) : 'not-present';
  const openingAssets = entityList
    .filter((entity) => isInitialAuthoredCompositionEntity(entity, state))
    .map((entity) => {
      const root = rootForEntity(entity);
      const data = entity && entity.data || {};
      return {
        id: entity.id,
        type: entity.type,
        defId: data.defId || data.actorId || data.assetRef || null,
        status: authoredAssetState(entity, root),
        hook: typeof (root && root.userData && root.userData.requestAuthoredUpgrade) === 'function',
        promised: !!(root && root.userData && root.userData.authoredUpgradePromise),
        unbuildable: entity && entity._noMesh === true,
      };
    });
  // A `_noMesh` stamp means the build queue gave up permanently â€” the row can
  // never receive a hook or a promise, so counting it as pending reports a
  // wait that can never end. It stays in openingAssets for diagnostics.
  const openingPending = openingAssets.filter((entry) => (
    !isFlightReadyStatus(entry.status)
    && !authoredOpeningFailedClosed(entry.status)
    && entry.unbuildable !== true
  ));
  const openingPipelinePending = openingAssets.filter((entry) => (
    !authoredPipelineStaged(entry.status) && !authoredOpeningFailedClosed(entry.status)
    && entry.unbuildable !== true
  ));
  const gateIds = new Set(
    entityList.filter((entity) => isOpeningFlightGateEntity(entity, state)).map((entity) => entity.id),
  );
  const openingGatePending = openingPending.filter((entry) => gateIds.has(entry.id));
  const openingGatePipelinePending = openingPipelinePending.filter((entry) => gateIds.has(entry.id));
  // Startup admission is an explicit set, not an inference from every object inside the opening
  // radius. This keeps nearby traffic and far place detail streamable while retaining the player
  // flight package and the gameplay shell needed for control/docking. A caller may opt an entity
  // into the set with flightReadyRole when it truly owns a first-frame contract (for example a
  // glass actor or a collision shell); ordinary opening-composition entities remain diagnostics.
  const readySet = createFlightReadySet();
  const blockingPipeline = [];
  const requireRole = (role, status, entity = null) => {
    if (!readySet.requireRole(role, status, entity && { id: entity.id, type: entity.type })) return;
    blockingPipeline.push({ kind: 'role', role, status, pipeline: authoredPipelineStaged(status) });
  };
  requireRole(FLIGHT_READY_ROLE.PLAYER_GAMEPLAY, playerStatus, player);
  requireRole(FLIGHT_READY_ROLE.PLAYER_FLIGHT_PACKAGE, playerStatus, player);

  let startingHubLayer = null;
  if (needsStartingHub) {
    startingHubLayer = selectPlacePackageLayer({ onRunway: true, interactable: true })
      || PLACE_PACKAGE_LAYER.GAMEPLAY_SHELL;
    if (isPlaceLayerBlockingFlightReady(startingHubLayer)) {
      readySet.requirePlace(
        hub.id,
        startingHubLayer,
        hubStatus,
        { id: hub.id, type: hub.type, role: FLIGHT_READY_ROLE.TABLE_STATION_SHELL },
      );
      blockingPipeline.push({
        kind: 'place',
        id: hub.id,
        layer: startingHubLayer,
        status: hubStatus,
        pipeline: authoredPipelineStaged(hubStatus),
      });
    }
  }

  for (const entity of entityList) {
    const data = entity && entity.data || {};
    // Runtime glass membership is an opening-frame contract only: it gates until the first
    // playable picture paints, so every hull visible at the reveal is authored. After the latch,
    // inbound traffic that drifts onto the glass is ordinary on-demand streaming (fallback hull
    // until its authored body commits) and must not keep `ready` false for the rest of the
    // session â€” otherwise a ship arriving a minute into flight re-blocks a startup verdict the
    // route and the first-picture submission both read as point-in-time.
    const allowRuntimeActivityGate = state && state.mode !== 'loading'
      && (windowRecovery || !Number.isFinite(state.render && state.render.firstPlayableFrameAt));
    const frameGlassIds = state && state.render && state.render.activityFrame
      && state.render.activityFrame.renderGlassIds;
    const isCurrentGlass = allowRuntimeActivityGate && (
      frameGlassIds && typeof frameGlassIds.has === 'function'
        ? frameGlassIds.has(entity.id)
        : Array.isArray(frameGlassIds) && frameGlassIds.includes(entity.id)
    );
    // The glass auto-role only binds entities that can ever be authored. A
    // procedural-native body on the glass â€” an instanced asteroid is the
    // canonical case â€” has no authored variant to wait for, so requiring it
    // makes ready permanently unreachable near any rock. Explicit
    // flightReadyRole pins still apply regardless of pipeline eligibility.
    const autoGlassRole = entityRequiresAuthoredPresentation(entity)
      ? FLIGHT_READY_ROLE.GLASS_ACTORS
      : null;
    const role = entity && (entity.flightReadyRole || data.flightReadyRole
      || data.renderFlightReadyRole || data.render && data.render.flightReadyRole
      // The on-table 47-A spindle retains its separate first-flight cook lane.
      || (loadingContactOwnsFlightGate(entity, state, rootForEntity) ? FLIGHT_READY_ROLE.GLASS_ACTORS : null)
      || ((isCurrentGlass || (allowRuntimeActivityGate
        && entity.activity?.presentationTier === PRESENTATION_TIER.R0_GLASS))
        ? autoGlassRole : null));
    if (!role || role === FLIGHT_READY_ROLE.PLAYER_GAMEPLAY
        || role === FLIGHT_READY_ROLE.PLAYER_FLIGHT_PACKAGE) continue;
    const status = assetState(entity);
    if (readySet.requireRole(role, status, { id: entity.id, type: entity.type })) {
      blockingPipeline.push({ kind: 'role', role, status, pipeline: authoredPipelineStaged(status) });
    }
  }
  readySet.seal();
  const flightReadyBlockers = readySet.blockers();
  const softwareRenderer = !!(state && state.render && state.render.gpu
    && state.render.gpu.tier === 'software');
  const pipelineReady = blockingPipeline.every((entry) => entry.pipeline);
  return {
    pipelineReady,
    ready: readySet.isReady(),
    playerId: player && player.id,
    playerStatus,
    startingHubId: hub && hub.id,
    startingHubStatus: hubStatus,
    startingHubRequired: needsStartingHub,
    startingHubLayer,
    flightReady: readySet.snapshot(),
    flightReadyBlockers,
    openingAssets,
    openingPending,
    openingPipelinePending,
    openingGatePending,
    openingGatePipelinePending,
    // Compatibility diagnostic. The production gate is the explicit FlightReadySet above rather
    // than the old boolean that widened to the entire opening composition on hardware.
    openingGateApplies: false,
    softwareRenderer,
  };
}

function authoredPipelineStaged(status) {
  return status === 'compiling-pipelines'
    || status === 'authored'
    || status === 'authored-with-cleanup-error'
    || status === 'authored-prepared'
    || status === 'same-semantic-fallback'
    || status === 'same-semantic-fallback-prepared'
    || status === 'shell-ready';
}

// Nearby traffic that already failed admission will never become authored. Holding the whole
// opening set for those ships used to refuse New Game/Continue forever on real hardware while the
// player ship was already compiling.
function authoredOpeningFailedClosed(status) {
  return status === 'unavailable'
    || status === 'procedural-settled'
    || status === 'fallback-after-error'
    || status === 'cancelled-before-load'
    || status === 'orphaned-before-swap'
    || status === 'orphaned-after-pipeline-compile';
}

function authoredAssetState(entity, root = entity?.mesh) {
  return entity && root && root.userData
    ? root.userData.authoredAssetState
    : 'missing';
}

function isCriticalStartingHub(entity) {
  if (!entity || entity.alive === false || entity.type !== 'station') return false;
  const data = entity.data || {};
  if (entity.id === 'station_helios' || data.stationId === 'station_helios') return true;
  const token = String(data.archetypeGlb || data.placeId || '').replace(/^places\//, '').replace(/\.glb$/, '');
  return token === 'place_station_trade_hub' && data.sectorId === 'sector_helios_prime';
}

export function preloadAuthoredAssetsForEntity(renderer, entity, options = {}) {
  return ensureEntityLibrary(renderer, entity, options);
}

/** GPU admission gate shared by ships and authored world places. Composition may finish on the CPU
 * while the driver's exact HDR material programs or hidden-LOD textures are still absent; do not
 * publish that object until both preparations settle. Preview/test harnesses without live GPU
 * preparation hooks remain supported. */
// Observation must not acquire admission authority or change an owner's outcome.
function reportAuthoredPipelinePhase(observer, phase) {
  try { observer?.(phase); } catch { /* diagnostic only */ }
}

export async function prepareAuthoredVisualPipelines(root, options = {}, phaseObserver = null) {
  assertAuthoredVisualPreparationActive(options, 'before-gpu-preparation');
  const preparePipelines = options && options.prepareAuthoredPipelines;
  const prepareResidency = options && options.prepareAuthoredGpuResidency;
  if (typeof preparePipelines !== 'function' && typeof prepareResidency !== 'function') {
    return { skipped: true, reason: 'GPU preparation unavailable' };
  }
  // Admission must compile the exact material state used by the first visible draw. These same
  // idempotent policies also run at the presentation boundary, but applying them only after this
  // detached-root compile changes the program key and leaves the first draw to link synchronously.
  assertAuthoredVisualPreparationActive(options, 'before-material-policy');
  // policiesMs sums the walk spans only â€” the paced yield's wait is present
  // time, not work, and counting it skewed the admission-leg forensics.
  let policiesMs = 0;
  reportAuthoredPipelinePhase(phaseObserver, 'material-policies');
  // Each policy walk is an independent whole-subtree traverse of the detached
  // root â€” under the stage gate they pace with a ledger debit + present yield
  // between them instead of landing as one contiguous prefix inside the commit.
  const pacePolicyWalk = async (walk) => {
    const legStarted = monotonicNow();
    const result = walk();
    const legMs = monotonicNow() - legStarted;
    policiesMs += Math.max(0, legMs);
    if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
      notePacedFrameSpend(legMs);
      await waitForAuthoredAdmission(options.yieldToNextPresent(), options);
      assertAuthoredVisualPreparationActive(options, 'material-policy-yield');
    }
    return result;
  };
  await pacePolicyWalk(() => configureRealtimeCanopyMaterials(root));
  await pacePolicyWalk(() => configureTransparentSinglePassSurfaces(root));
  await pacePolicyWalk(() => canonicalizeAuthoredProgramState(root));
  // Repeat-archetype early lane: the three canonicalization walks above have already fixed this
  // root's program axes. If every program it needs is linked from an earlier admission, the
  // remaining specimen/twin mounts are cache-hit binds and must not each pay a present yield.
  // One yield for the whole group replaces four to six frames of serialized queue wall-time.
  // The late check below still covers axes that only became provable after those mounts.
  const residentProgramLaneEarly = options.yieldBetweenGpuStages === true
    && canonicalProgramsLinked(root);
  if (residentProgramLaneEarly) options.yieldBetweenGpuStages = false;
  // Ship cohort twin warm: a family that first appears mid-flight registers its canonical
  // specimen here â€” after the opening cook's registry sweep has run â€” so without this
  // twin its USE_BATCHING variant links inside the cohort's activation compile. One
  // throwaway BatchedMesh per (material, geometry, lane) group rides this admission's
  // own compile; the later batch prepare resolves to a program-cache hit. Mounts before
  // the canonical specimens so those pins never enter the twin planner's walk.
  const batchTwinMount = options.rigidOpaqueBatchTwinCohort === true
    ? await pacePolicyWalk(() => mountRigidOpaqueBatchSpecimenTwins(root, options))
    : null;
  if (options.rigidOpaqueBatchTwinCohort === true) {
    // Minted count is written even when zero so the live diagnostic can tell
    // "flag never reached the admission" apart from "planner found no groups".
    // options.renderer is the WebGLRenderer â€” its .state is WebGLState, not GameState.
    const twinDiag = (options.state || options.getAuthoredRuntimeState?.() || authoredRuntimeState())?.render || null;
    if (twinDiag) {
      twinDiag.rigidOpaqueBatchTwinsMinted = (twinDiag.rigidOpaqueBatchTwinsMinted || 0)
        + (batchTwinMount ? batchTwinMount.children.length : 0);
      if (!batchTwinMount) twinDiag.rigidOpaqueBatchTwinEmpty = (twinDiag.rigidOpaqueBatchTwinEmpty || 0) + 1;
    }
  }
  // Retained program specimens ride this admission's own compile (cache-hit binds, no extra
  // links) and keep each covered program key alive after the boundary's materials release.
  const programSpecimenMount = await pacePolicyWalk(() => mountCanonicalProgramSpecimens(root));
  // A parked render-package pool candidate stays a direct draw until a second same-key owner
  // promotes it â€” the deferred chunk then links the USE_INSTANCING program variant wherever
  // that promotion lands, in-flight for mid-round traffic hulls (frame-solid
  // 2026-10-18T11-08-44-814Z: both Yard Tug GLTFKit_InstancePool links at +134 s differed
  // from their nearest program only at cache-key index 51, the instancing bit). A count-0
  // instanced twin per parked candidate material rides THIS admission's compile, so the
  // later promotion is a program-cache hit instead of an in-flight link.
  const poolCandidateTwinMount = await pacePolicyWalk(
    () => mountPackagePoolCandidateInstancedTwins(root),
  );
  // Resident-program fast lane: canonicalization and the specimen mounts above have fixed
  // this boundary's program axes, so a repeat-archetype subject (the swarm crowd, traffic
  // families) can now prove every program it needs already linked through an earlier
  // admission. Its remaining stages are cache-hit binds and bookkeeping â€” pacing them
  // across presents only serializes seconds of queue wall-time behind the flight lane.
  // The verdict lives on the job's own options so the compile, residency, publication
  // and commit/dispose legs all unpace for this subject only.
  if (options.yieldBetweenGpuStages === true && canonicalProgramsLinked(root)) {
    options.yieldBetweenGpuStages = false;
  }
  const tier1 = tier1CausalCounters();
  if (tier1) {
    tier1.countPipelinePreparation('material-policies', 1);
    if (typeof preparePipelines === 'function') tier1.countPipelinePreparation('compile-pipelines', 1);
  }
  const compileStartedAtMs = monotonicNow();
  // This renderer port includes compile, residency and exact-target work, not just driver links.
  reportAuthoredPipelinePhase(phaseObserver, 'renderer-compile-chain');
  let pipelines;
  try {
    pipelines = typeof preparePipelines === 'function'
      ? await waitForAuthoredGpuSettlement(preparePipelines(root), options)
      : { skipped: true, reason: 'pipeline compiler unavailable' };
  } finally {
    settleCanonicalProgramSpecimens(root, programSpecimenMount);
    settlePackagePoolCandidateInstancedTwins(root, poolCandidateTwinMount);
    settleRigidOpaqueBatchSpecimenTwins(root, batchTwinMount);
  }
  const compileMs = Math.max(0, monotonicNow() - compileStartedAtMs);
  assertAuthoredVisualPreparationActive(options, 'after-pipeline-compile');
  const receipt = authoredCompileResidencyReceipts.get(pipelines);
  let gpuResidency;
  let residencyMs = 0;
  if (receipt && receipt.root === root && receipt.upload === prepareResidency && receipt.isCurrent()) {
    authoredCompileResidencyReceipts.delete(pipelines);
    gpuResidency = pipelines.gpuResidency;
  } else {
    reportAuthoredPipelinePhase(phaseObserver, 'present-yield');
    if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
      await waitForAuthoredAdmission(options.yieldToNextPresent(), options);
      assertAuthoredVisualPreparationActive(options, 'after-present-yield');
    }
    const residencyStartedAtMs = monotonicNow();
    reportAuthoredPipelinePhase(phaseObserver, 'gpu-residency');
    if (typeof prepareResidency === 'function') {
      if (tier1) tier1.countPipelinePreparation('gpu-residency', 1);
      gpuResidency = await waitForAuthoredGpuSettlement(prepareResidency(root, {
        isResidencyOwnerActive: options.isResidencyOwnerActive,
        deferFoundryColor: options.deferFoundryColor === true,
      }), options);
    } else {
      gpuResidency = { skipped: true, reason: 'GPU residency uploader unavailable' };
    }
    residencyMs = Math.max(0, monotonicNow() - residencyStartedAtMs);
  }
  assertAuthoredVisualPreparationActive(options, 'after-gpu-residency');
  reportAuthoredPipelinePhase(phaseObserver, 'complete');
  return {
    skipped: pipelines?.skipped === true && gpuResidency?.skipped === true,
    pipelines,
    gpuResidency,
    // Sub-phase evidence for the serial admission lane (frame-solid probe job phase split).
    policiesMs: Math.round(policiesMs),
    compileMs: Math.round(compileMs),
    residencyMs: Math.round(residencyMs),
  };
}

/**
 * Parked render-package pool candidates (userData.spacefacePackagePoolCandidate) still draw
 * as direct meshes, but a second same-key owner later promotes them into a pool chunk â€”
 * an InstancedMesh over the same geometry+material whose USE_INSTANCING program variant
 * otherwise links wherever that promotion lands, in-flight for mid-round spawns. Mount one
 * count-0 InstancedMesh twin per unique candidate material under this admission's compile
 * root so the same shader family links inside the boundary's own paced admission instead
 * (the roster catalog's SF_RosterPrewarm_InstanceTwin pattern, scoped to live boundaries).
 * Already pooled members get a direct twin in the same admission. Both variants leave
 * with this holder on settlement; live pool chunks carry no perpetual warm-up drawables.
 */
export function mountPackagePoolCandidateInstancedTwins(root) {
  if (!root || typeof root.traverse !== 'function') return null;
  const twins = [];
  const seenPairs = new Set();
  const pairKeyOf = (geometry, material) => `${geometry.uuid}:${Array.isArray(material)
    ? material.map((entry) => entry && entry.uuid).join('/')
    : material.uuid}`;
  root.traverse((object) => {
    if (object.name === 'SF_PoolCandidate_InstanceTwin' || object.name === 'SF_PoolMember_DirectTwin') return;
    const ud = object.userData || {};
    const geometry = object.geometry;
    const material = object.material;
    if (!geometry || !material) return;
    // Pooled members (a promoted proxy, or the pool chunk's own InstancedMesh) only ever
    // compile the USE_INSTANCING variant here. The plain variant of the same (geometry,
    // material) pair is shared with single-owner draws elsewhere â€” e.g. the opening wreck's
    // Forge_bastion_gunmetal program is the one Forge_ore_barge_paint first binds â€” so once a
    // prewarm exemplar pushes the wreck onto a pool chunk, nothing links the plain variant
    // before lift and it links in flight (1.9-3.0 s, perf lane oc1v26/oc1v27). Mount a detached
    // direct-mesh twin so both variants link inside this admission.
    const pooled = ud.spacefaceRenderPackagePooled === true
      || (object.isInstancedMesh === true && ud.spacefacePackageAdmissionPending === true);
    const candidate = object.isMesh === true && ud.spacefacePackagePoolCandidate === true;
    if (!pooled && !candidate) return;
    // Geometry feeds the program key too (vertexTangents/uv defines), so dedupe on the same
    // (geometry, material) pair identity the pool chunks key on â€” not on material alone.
    const pairKey = `${pooled ? 'direct' : 'instanced'}:${pairKeyOf(geometry, material)}`;
    if (seenPairs.has(pairKey)) return;
    seenPairs.add(pairKey);
    if (pooled) {
      const twin = new THREE.Mesh(geometry, material);
      twin.visible = true;
      twin.frustumCulled = false;
      twin.castShadow = object.castShadow === true;
      twin.receiveShadow = object.receiveShadow === true;
      twin.name = 'SF_PoolMember_DirectTwin';
      twins.push(twin);
      return;
    }
    const twin = new THREE.InstancedMesh(geometry, material, 1);
    twin.count = 0;
    twin.visible = true;
    twin.frustumCulled = false;
    twin.name = 'SF_PoolCandidate_InstanceTwin';
    twins.push(twin);
  });
  if (!twins.length) return null;
  const holder = new THREE.Group();
  holder.name = 'SF_PoolCandidateTwinHolder';
  for (const twin of twins) holder.add(twin);
  root.add(holder);
  return holder;
}

export function settlePackagePoolCandidateInstancedTwins(root, holder) {
  if (!holder) return;
  if (holder.parent === root) root.remove(holder);
  else if (holder.parent) holder.parent.remove(holder);
  // Only instance-owned buffers retire here. Geometry and materials belong to the live
  // boundary/pool, so keeping their program references never needs a permanent draw witness.
  for (const twin of holder.children) {
    if (twin && typeof twin.dispose === 'function') twin.dispose();
  }
  holder.clear();
}

// Logical cancellation releases the queue; the existing driver promise retains its resources.
async function waitForAuthoredGpuSettlement(work, options) {
  if (options?.retainGpuOwnershipUntilSettled !== true) return waitForAuthoredAdmission(work, options);
  const raw = Promise.resolve(work);
  try { return await waitForAuthoredAdmission(raw, options); }
  catch (error) { await raw.catch(() => null); throw error; }
}

function assertAuthoredVisualPreparationActive(options, phase) {
  if (options && options.asyncAdmission) options.asyncAdmission.assertActive();
  const isActive = options && options.isResidencyOwnerActive;
  if (typeof isActive === 'function' && isActive() !== true) {
    const error = new Error(`Authored visual preparation owner became inactive ${phase}`);
    error.name = 'AbortError';
    throw error;
  }
}

function waitForAuthoredAdmission(work, options) {
  return options && options.asyncAdmission ? options.asyncAdmission.wait(work) : work;
}

function assertQueuedAuthoredAdmissionActive(options, phase) {
  if (options && options.asyncAdmission) assertAuthoredVisualPreparationActive(options, phase);
}

function isAuthoredAdmissionBoundaryCurrent(options) {
  return !options || typeof options.isAdmissionBoundaryCurrent !== 'function'
    || options.isAdmissionBoundaryCurrent();
}

async function prepareAuthoredShipVisualPipelines(authored, options = {}, phaseObserver = null) {
  const poolAdmissions = Array.isArray(authored?.packagePoolAdmissions)
    ? authored.packagePoolAdmissions
    : EMPTY_ARRAY;
  let rootPhase = 'starting';
  let pendingPools = poolAdmissions.length;
  const publishPhase = () => reportAuthoredPipelinePhase(phaseObserver,
    `preparing-pipelines:root=${rootPhase};pendingPools=${pendingPools}`);
  const preparations = [prepareAuthoredVisualPipelines(authored.root, {
    ...options,
    deferFoundryColor: options.prepareFoundryInstance === true && authored.wholeShip === true
      && options.deferBoundaryPublication === true,
    // The retained rigid-opaque cohort only claims ship roots: mint each batchable
    // family's USE_BATCHING twin inside this compile so its activation is a cache hit.
    // Skipped entirely where the renderer found no BatchedMesh support this session.
    rigidOpaqueBatchTwinCohort: (() => {
      // Cook-time ship admissions already get their USE_BATCHING keys from the roster
      // specimen warm â€” minting twins inside them too only spends the scripted-hull
      // readiness budget on links it does not need. Twins exist for mid-flight families.
      const twinState = options.state || options.getAuthoredRuntimeState?.() || authoredRuntimeState();
      return twinState?.render?.rigidOpaqueBatchTwinCohort === true
        && twinState?.mode !== 'loading';
    })(),
  }, (phase) => { rootPhase = phase; publishPhase(); })];
  // These side observers do not replace the promises owned by allSettled below.
  // A failed root remains distinct from a still-pending pool sibling.
  preparations[0].then(() => { rootPhase = 'complete'; publishPhase(); },
    () => { rootPhase = 'rejected'; publishPhase(); });
  // Hull-before-pools (PUBLISH-01): an immediate-commit ship upgrade may publish the authored
  // hull as soon as its own root compile+residency resolves instead of draining every
  // package-pool sibling first â€” six wasp pool siblings once held an already-ready hull off
  // the glass for seconds (INV-11). Each sibling still commits only through
  // activateRenderPackagePoolAdmission's prepared guard, so no pooled part can draw ahead of
  // its own linked program; it simply appears when its admission lands. Callers that defer
  // either publication or pool activation keep the all-settled contract: their publish must
  // arm the complete dressed set at once.
  const attachPoolsWhenReady = options.attachPackagePoolsWhenReady === true
    && options.deferPackagePoolActivation !== true
    && options.deferBoundaryPublication !== true;
  for (const admission of poolAdmissions) {
    const preparation = prepareRenderPackagePoolAdmission(admission, options);
    preparations.push(preparation);
    Promise.resolve(preparation).then(
      () => { pendingPools--; publishPhase(); },
      () => { pendingPools--; publishPhase(); },
    );
    if (attachPoolsWhenReady) {
      const noteLatePoolFailure = (error) => {
        // Same classification as the orphan pump: a mid-flight cancellation is the
        // owner-gone race, anything else is a defect â€” and neither unpublishes the hull.
        try {
          if (admission && admission.cancelled === true) {
            console.info('[partsLibrary] pooled chunk admission failed', error);
          } else {
            console.warn('[partsLibrary] pooled chunk admission failed', error);
          }
        } catch { /* diagnostics only */ }
      };
      Promise.resolve(preparation).then(() => {
        // A pre-graft settlement is still claimed by the commit's own activation passes â€”
        // the return loop below, then publish's â€” so the armed leg only owns siblings that
        // outlasted the graft, attaching them to the boundary they now draw against.
        const boundary = authored && authored.root && authored.root.parent;
        if (!boundary || staleAuthoredRunVerdict(boundary, options)) return;
        if (options.asyncAdmission && options.asyncAdmission.signal
            && options.asyncAdmission.signal.aborted) return;
        try {
          activateRenderPackagePoolAdmission(admission);
        } catch (error) {
          // A late activation failure cannot veto the committed hull â€” the transaction's
          // own rollback keeps every accepted direct surface.
          noteLatePoolFailure(error);
        }
      }, noteLatePoolFailure);
    }
  }
  if (attachPoolsWhenReady) {
    let rootResult;
    try {
      rootResult = await preparations[0];
    } catch (error) {
      throw new AggregateError([error], 'Authored ship pipeline admission failed');
    }
    // Siblings that already settled activate in the same detached position the all-settled
    // path used â€” including its failure veto â€” while pending siblings take the armed leg.
    for (const admission of poolAdmissions) activateRenderPackagePoolAdmission(admission);
    return rootResult;
  }
  // A first rejection must not release an owner while sibling compile/upload work is still touching
  // its resources. Settle the complete admission group, then either fail/clean it as one unit or
  // publish every prepared pool. Sector-entry staging deliberately defers that publication so an
  // incoming hidden owner cannot suppress a current-sector direct candidate during jump charge.
  const outcomes = await Promise.allSettled(preparations);
  const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
  if (failures.length) {
    throw new AggregateError(
      failures.map((outcome) => outcome.reason),
      'Authored ship pipeline admission failed',
    );
  }
  if (options.deferPackagePoolActivation !== true) {
    for (const admission of poolAdmissions) activateRenderPackagePoolAdmission(admission);
  }
  return outcomes[0].value;
}

export async function retryAuthoredPartLibrary(renderer, options = {}) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const cacheKey = libraryCacheKey(partRoot, options);
  const promises = renderer && libraryByRenderer.get(renderer);
  const resolved = renderer && resolvedLibraryByRenderer.get(renderer);
  if (promises) promises.delete(cacheKey);
  if (resolved) resolved.delete(cacheKey);
  await invalidateFailedAuthoredAssets(renderer);
  return loadCanonicalLibrary(renderer, options);
}

async function upgradeBoundary(boundary, fallbackRoot, entity, renderer, scene, options, setActive) {
  let swapped = false;
  let authored = null;
  let installedPreparedDisposer = null;
  // Raw await evidence only. A late continuation must neither stamp nor restore
  // over a newer boundary epoch/token; existing publication/error phases survive.
  const beginPreparePhase = (phase) => {
    const current = () => {
      try { return !staleAuthoredRunVerdict(boundary, options)
        && (typeof options.isAdmissionBoundaryCurrent !== 'function' || options.isAdmissionBoundaryCurrent())
        && (typeof options.isResidencyOwnerActive !== 'function' || options.isResidencyOwnerActive());
      } catch { return false; }
    };
    let previous;
    try { previous = boundary.userData.authoredPreparePhase;
      if (current()) boundary.userData.authoredPreparePhase = phase;
    } catch { /* diagnostic only */ }
    const restore = () => {
      try { if (current() && boundary.userData.authoredPreparePhase === phase) {
        if (previous === undefined) delete boundary.userData.authoredPreparePhase;
        else boundary.userData.authoredPreparePhase = previous;
      } } catch { /* diagnostic only */ }
    };
    restore.update = (next) => {
      try { if (current() && boundary.userData.authoredPreparePhase === phase) {
        boundary.userData.authoredPreparePhase = next;
        phase = next;
      } } catch { /* diagnostic only */ }
    };
    return restore;
  };
  try {
    if (!mayComposeAuthoredShipLive({
      ...options,
      fallbackRoot,
      emptyAdmissionSubstrate: isEmptyAdmissionSubstrate(fallbackRoot),
    }, authoredRuntimeState(scene))) {
      // A stale run settling procedural here re-shows the fallback over the live epoch's
      // committed authored root â€” the verdict belongs to the live admission.
      if (!staleAuthoredRunVerdict(boundary, options)) {
        settleAuthoredShipToProceduralFallback(
          boundary,
          fallbackRoot,
          entity,
          setActive,
          'flight-compose-gated',
        );
      }
      releaseBoundaryResidency(renderer, boundary, 'flight-compose-gated', options.admissionEpoch);
      const tier1 = tier1CausalCounters();
      if (tier1) tier1.countAuthoredAdmissionJob('flight-compose-gated');
      return false;
    }
    // Prefetch may have captured a plan before combat/traffic identity landed on the entity.
    // Admit the *current* whole-ship selection so compose cannot
    // look up a hull that was never added to the library.
    const phaseTimings = beginAdmissionPhaseTimings(boundary);
    const decodeStartedAtMs = monotonicNow();
    // Decode runs at deadline floor; admissionVisible must stay live â€” a mid-run promotion
    // stamped on the job bag by a join or an on-glass trigger has to reach the remaining
    // per-part posts, or the tail of a hull that just came on-stage keeps ranking deadline.
    const decodeOptions = { ...options, admissionDeadline: true };
    Object.defineProperty(decodeOptions, 'admissionVisible', {
      enumerable: true,
      get: () => options.admissionVisible === true,
    });
    // Post the current deadline-floor decode independently of ambient lookahead: the
    // shared url::slot decode tasks join at this job's class (budget.promote + compile
    // regrade), so sustained deadline traffic cannot stall the in-flight job behind its
    // own ambient prefetch chain all the way to the stall bound.
    const prepared = options.preparedFoundryRoot === true
      ? preparedFoundryFlightRoot(entity, renderer, scene, options) : null;
    // Speculative warming is not an admission prerequisite: it may still be decoding an
    // obsolete identity while this exact current plan is resident. The queue already observes
    // prefetch rejection and fences its retains by job lifetime. Only the current-plan result
    // below owns decode success/failure; shared missing files still join the serial decode lane.
    const restorePlanPhase = beginPreparePhase('awaiting-current-plan');
    let library = prepared?.library;
    try {
      if (prepared) retainLibraryPlan(renderer, library, prepared.plan, options);
      else library = await waitForAuthoredAdmission(preloadAuthoredAssetsForEntity(renderer, entity, decodeOptions), options);
    }
    finally { restorePlanPhase(); }
    assertQueuedAuthoredAdmissionActive(options, 'before-ship-composition');
    endAdmissionPhase(phaseTimings, 'decode', decodeStartedAtMs);
    const compositionStartedAtMs = monotonicNow();
    const restoreComposePhase = beginPreparePhase('composing');
    try {
      authored = await buildComposedShipAsync(entity, library, scene, boundary, options, prepared);
    } finally {
      restoreComposePhase();
      endAdmissionPhase(phaseTimings, 'compose', compositionStartedAtMs);
      const tier1 = tier1CausalCounters();
      if (tier1) tier1.countAuthoredAdmissionJob(authored?.fromFlightTemplateCache && prepared
        ? 'prepared-template-bind' : 'composition');
    }
    if (!authored) {
      if (!staleAuthoredRunVerdict(boundary, options)) {
        boundary.userData.authoredAssetState = 'unavailable';
        boundary.userData.authoredVisualRoot = 'none-build-failed';
        setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
      }
      releaseBoundaryResidency(renderer, boundary, 'authored-composition-unavailable', options.admissionEpoch);
      return false;
    }
    // Post-build stale re-gate: a composed root resolving after the boundary
    // re-epoched must never reach the prepared registry â€” registering it
    // leaks the parked tree under the live admission's epoch.
    if (staleAuthoredRunVerdict(boundary, options)) {
      try { await disposePreparedShipBoundaryResources(boundary, authored, options.admissionEpoch); }
      catch { /* best-effort â€” the stale run's own cleanup continues */ }
      releaseBoundaryResidency(renderer, boundary, 'ship-compose-stale', options.admissionEpoch);
      return false;
    }
    registerPreparedAuthoredAdmission(scene, boundary, authored);
    installedPreparedDisposer = options.deferBoundaryPublication === true
      ? installPreparedBoundaryDisposer(boundary, () => (
        disposePreparedShipBoundaryResources(boundary, authored, options.admissionEpoch)
      ))
      : null;
    boundary.userData.authoredAssetState = 'compiling-pipelines';
    const completeAdmission = async () => {
      let pipelineReady;
      const pipelineStartedAtMs = monotonicNow();
      const restorePipelinePhase = beginPreparePhase('preparing-pipelines');
      try {
        pipelineReady = prepareAuthoredShipVisualPipelines(authored, {
          ...options,
          // Immediate-commit ship upgrades publish the hull on root readiness alone â€” a
          // still-draining package-pool sibling attaches through its own armed continuation
          // instead of holding the graft (PUBLISH-01 / INV-11). The callee itself keeps the
          // all-settled contract whenever publication or pool activation is deferred.
          attachPackagePoolsWhenReady: true,
        }, restorePipelinePhase.update);
      } finally {
        recordAdmissionWork(monotonicNow() - pipelineStartedAtMs);
        const tier1 = tier1CausalCounters();
        if (tier1) tier1.countAuthoredAdmissionJob('pipeline-prepare');
      }
      let pipelineResult;
      const warmContextGeneration = currentResidencyContextGeneration();
      try { pipelineResult = await pipelineReady; }
      finally { restorePipelinePhase(); }
      if (options.prepareFoundryInstance === true
          && authored.wholeShip && options.deferBoundaryPublication === true) {
        if (pipelineResult?.pipelines && pipelineResult.pipelines.skipped !== true
            && pipelineResult?.gpuResidency && pipelineResult.gpuResidency.skipped !== true
            && (authored.root.userData?.sfAdmittedOnce === true
              || typeof pipelineResult.gpuResidency.touchDeferredFoundryColor === 'function')
            && authored.packagePoolAdmissions.every((admission) => admission.prepared || admission.activated)) {
          preparedFoundryInstanceReceipts.set(boundary, {
            authored, scene, renderer, generation: warmContextGeneration,
            epoch: options.admissionEpoch,
            touch: options.touchAuthoredExactTarget, isActive: options.isResidencyOwnerActive,
            touchDeferredColor: pipelineResult.gpuResidency.touchDeferredFoundryColor,
            gl: renderer.getContext?.(), environment: scene.environment,
            signature: authoredBoundaryPreparationSignature(renderer, authoredRuntimeState(scene), warmContextGeneration),
          });
        } else if (boundary?.userData) {
          boundary.userData.foundryPreparationRefusal = !pipelineResult?.pipelines ? 'no-pipelines'
            : pipelineResult.pipelines.skipped === true ? `pipelines-skipped:${pipelineResult.pipelines.reason || '?'}`
            : !pipelineResult?.gpuResidency ? 'no-residency'
            : pipelineResult.gpuResidency.skipped === true ? `residency-skipped:${pipelineResult.gpuResidency.reason || '?'}`
            : !authored.packagePoolAdmissions.every((admission) => admission.prepared || admission.activated) ? 'pools-unprepared'
            : 'no-admitted-or-touch';
        }
      }
      // The GPU gate's full service time (material-policy walk + program compile + residency
      // upload), not just its synchronous prologue â€” this is the phase the lane serializes on.
      endAdmissionPhase(phaseTimings, 'pipeline', pipelineStartedAtMs);
      if (phaseTimings && pipelineResult && typeof pipelineResult === 'object') {
        for (const key of ['policiesMs', 'compileMs', 'residencyMs']) {
          const value = Number(pipelineResult[key]);
          if (Number.isFinite(value)) phaseTimings[key] = value;
        }
      }
      const commitStartedAtMs = monotonicNow();
      try {
        swapped = await commitAuthoredBoundary(
          boundary, fallbackRoot, entity, library, scene, options, setActive, authored,
          installedPreparedDisposer,
        );
        if (!swapped && options.initialLodRetry === true && !staleAuthoredRunVerdict(boundary, options)) {
          const retryOptions = {
            ...options, lodLevel: 'lod0', initialLodFile: null, initialLodRetry: false,
          };
          delete retryOptions.bootstrapPlan;
          delete retryOptions.forceWholeShipFile;
          return await upgradeBoundary(boundary, fallbackRoot, boundaryLiveEntity(boundary, entity), renderer, scene, retryOptions, setActive);
        }
        if (swapped) {
          // The launch shell owns the GPU census when the per-boundary ports report
          // "opening-submission-plan-owns-first-picture". This receipt covers the
          // immutable CPU template only. Every live bind still passes its exact GPU gate.
          if (options.foundryRosterWitness && !staleAuthoredRunVerdict(boundary, options)
              && warmContextGeneration === currentResidencyContextGeneration()) {
            const entry = flightRootTemplates.get(authored.flightRootTemplateKey);
            if (entry?.wholeShip) {
              (entry.rosterWarmByRenderer ||= new WeakMap()).set(renderer, { scene, generation: warmContextGeneration });
            }
          }
          // The LOD-family install is its own O(family) leg â€” let it land in the
          // presented window after the graft+publish tail rather than riding
          // the same synchronous continuation.
          await composeYield();
          // The yield is a re-admission window: only install when this run's
          // epoch still owns the boundary â€” a fresher admission installs its
          // own family controller in its commit tail.
          if (!staleAuthoredRunVerdict(boundary, options)) installWholeShipLodFamilyController(boundary, entity, setActive, {
            ...options,
            renderer,
            scene,
            committedAuthored: authored,
          });
        }
      } finally {
        endAdmissionPhase(phaseTimings, 'commit', commitStartedAtMs);
        const tier1 = tier1CausalCounters();
        if (tier1) tier1.countAuthoredAdmissionJob('commit');
      }
      if (!swapped) {
        releaseBoundaryResidency(renderer, boundary, 'authored-swap-not-committed', options.admissionEpoch);
      }
      return swapped;
    };
    if (options.overlapAuthoredPipelineCompile === true) {
      const pending = completeAdmission().catch(async (error) => {
        await handleAuthoredBoundaryAdmissionError(boundary, entity, renderer, swapped, error, authored,
          options, installedPreparedDisposer);
        return false;
      });
      boundary.userData.authoredPipelineReady = pending;
      const onAuthoredPipelineStaged = options.onAuthoredPipelineStaged;
      if (typeof onAuthoredPipelineStaged === 'function') {
        delete options.onAuthoredPipelineStaged;
        onAuthoredPipelineStaged();
      }
      return pending;
    }
    return await completeAdmission();
  } catch (error) {
    await handleAuthoredBoundaryAdmissionError(boundary, entity, renderer, swapped, error, authored,
      options, installedPreparedDisposer);
    return false;
  }
}

async function handleAuthoredBoundaryAdmissionError(boundary, entity, renderer, swapped, error, authored = null, options = {}, installedDisposer = null) {
  const admissionEpoch = options && options.admissionEpoch;
  // A queued cancellation settles outside this underlying continuation. Dispose only this
  // detached result; boundary-owned slots/disposers may now belong to a replacement admission.
  if (!isAuthoredAdmissionBoundaryCurrent(options) || options.asyncAdmission?.signal.aborted) {
    if (!swapped && authored) await disposePreparedAuthoredShip(authored);
    return;
  }
  // A stall-aborted run keeps executing â€” promises cannot cancel â€” and its abandoned
  // continuation can throw after a fresh epoch committed the boundary. Cleanup legs are
  // already epoch/identity-guarded; the verdict writes were not: an unguarded mark or
  // 'unavailable' would overwrite the committed 'authored' state, delete the fresh run's
  // deferred publish, and drop the live ship off lock lists. Epoch mismatch alone misses an
  // aborted run whose boundary never re-minted â€” staleAuthoredRunVerdict covers both; cleanup
  // always runs regardless.
  const staleRunVerdict = staleAuthoredRunVerdict(boundary, options);
  if (!swapped) {
    const retainMountedShip = !staleRunVerdict && hasMountedAuthoredShip(boundary)
      && admissionOwnerInactive(options, entity, error);
    // The boundary's residency owns its published hull as well as the readmission.
    // Dispose this attempt below without dropping the shared owner on cancellation.
    if (!retainMountedShip) releaseBoundaryResidency(renderer, boundary, 'authored-swap-failed', admissionEpoch);
    const cleanupErrors = [];
    const preparedDisposal = disposeOwnedPreparedBoundary(boundary, installedDisposer);
    if (preparedDisposal !== false) {
      try { await preparedDisposal; } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    } else {
      try { await releaseOwnerInstances(boundary, admissionEpoch); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
      if (authored && authored.root) {
        try { await disposePreparedAuthoredShip(authored); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
      }
    }
    if (!isAuthoredAdmissionBoundaryCurrent(options) || options.asyncAdmission?.signal.aborted
      || staleAuthoredRunVerdict(boundary, options)) return;
    const failureCauses = error && Array.isArray(error.errors) && error.errors.length
      ? error.errors
      : [error];
    const previewTeardownOnly = failureCauses.every(
      (cause) => cause && cause.previewDisposed === true,
    );
    // The same lifecycle abort when the owner itself goes away mid-admission: a promoted
    // far actor that re-shelves (entity.alive flips false) makes isResidencyOwnerActive()
    // fail â€” the ship legitimately left, so there is no visual to publish. Count it with
    // preview teardown, not as a composition defect on the warning channel.
    const ownerInactiveOnly = failureCauses.every(
      (cause) => cause && /owner became inactive/i.test(String(cause && (cause.message || cause))),
    );
    if (!staleRunVerdict) {
      if ((retainMountedShip || ownerInactiveOnly || (entity && entity.alive === false)) && boundary.parent) {
        // Kept-GPU recook: the boundary outlived the entity record that owned this admission.
        // A terminal 'unavailable' here would strand the restored entity â€” the mesh is still
        // mounted and reattach re-requests the upgrade for its live owner.
        markAuthoredBoundaryForReadmission(boundary, 'owner-inactive');
      } else {
        // Fail closed: no substitute ship identity. Fix the load/composition bug; do not invent a junk hull.
        boundary.userData.authoredAssetState = 'unavailable';
        boundary.userData.authoredVisualRoot = 'none-build-failed';
        setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
      }
    }
    // A disposed preview rejects its in-flight compile/upload on teardown â€” the ordinary
    // hover-away case, not a composition defect. Keep the breadcrumb off the warning channel
    // so release evidence only counts real admission failures.
    const admissionFailureDetail = {
      entity: entity && entity.id,
      // Selector fields decide which whole-ship map the entity needed â€” without them a
      // "no required packaged whole-ship selection" warning cannot name the missing row.
      defId: entity && entity.data && entity.data.defId,
      trafficRole: entity && entity.data && entity.data.trafficRole,
      assetRef: entity && entity.data && entity.data.assetRef,
      lootTableId: entity && entity.data && entity.data.lootTableId,
      silhouette: entity && entity.data && entity.data.silhouette,
      message: String(error && error.message || error),
      causes: error && Array.isArray(error.errors)
        ? error.errors.map((cause) => String(cause && (cause.message || cause.reason || cause))).slice(0, 8)
        : undefined,
    };
    if (previewTeardownOnly || ownerInactiveOnly) {
      console.info(previewTeardownOnly
        ? '[partsLibrary] authored preview admission released by disposal'
        : '[partsLibrary] authored admission aborted; owner left before publish',
      admissionFailureDetail);
    } else {
      // Verbatim per entity â€” distinct admissionFailureDetail per caller; the
      // contract is that EVERY missing authored body names itself in the warn.
      console.warn(
        '[partsLibrary] authored composition failed; no substitute visual published',
        admissionFailureDetail);
    }
    if (cleanupErrors.length) {
      throw new AggregateError([error, ...cleanupErrors], 'Authored composition failure cleanup failed', {
        cause: error,
      });
    }
  } else if (!staleRunVerdict) {
    boundary.userData.authoredAssetState = 'authored-with-cleanup-error';
    dedupWarn('partsLibrary:post-swap-bookkeeping', '[partsLibrary] authored ship is live, but post-swap bookkeeping failed', error);
  }
}

async function collectPreparedPlaceCleanupResources(authored, state) {
  if (authored.preparedPlaceCleanupOwnership) return;
  const root = authored.root;
  const geometries = new Set(authored.ownerLocalGeometries || EMPTY_ARRAY);
  const materials = new Set(authored.ownerLocalMaterials || EMPTY_ARRAY);
  const instances = new Set(authored.renderPackageInstances || EMPTY_ARRAY);
  const objects = new Set(authored.ownerLocalObjects || EMPTY_ARRAY);
  for (const key of ['admissionStandInRelease', 'disposeWorldSitePresentation', 'detachAuthoredMotion']) {
    const hook = root.userData?.[key];
    if (typeof hook === 'function') objects.add({ dispose: () => hook.call(root.userData, state) });
  }
  const guard = root.userData?.ceresCradleLayoutGuard;
  if (guard && typeof guard.dispose === 'function') objects.add(guard);
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) await composeYield();
    const geometry = object.geometry;
    if (geometry && geometry.userData?.spacefaceSharedAsset !== true
        && geometry.userData?.spacefaceSharedFallback !== true) geometries.add(geometry);
    const list = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : EMPTY_ARRAY;
    for (const material of list) if (material && material.userData?.spacefaceSharedAsset !== true) materials.add(material);
    const instance = object.userData?.renderPackageInstance;
    if (instance && typeof instance.dispose === 'function') instances.add(instance);
    const children = object.children || EMPTY_ARRAY;
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  authored.ownerLocalGeometries = [...geometries];
  authored.ownerLocalMaterials = [...materials];
  authored.renderPackageInstances = [...instances];
  authored.ownerLocalObjects = [...objects];
  authored.preparedPlaceCleanupOwnership = true;
}

async function disposePreparedAuthoredShip(authored) {
  const root = authored && authored.root;
  if (!root) return false;
  if (authored.preparedCleanupComplete === true) return false;
  const completed = authored.preparedCleanupCompleted || new Set();
  authored.preparedCleanupCompleted = completed;
  const cleanupErrors = [];
  // Per-item teardown used to stack inside one microtask drain, un-paced and
  // un-debited â€” pace each item's real cost onto the ledger and hand spent
  // stretches to a timer gap.
  let cleanupLegStarted = monotonicNow();
  const attempt = async (key, cleanup) => {
    if (completed.has(key)) return;
    if (monotonicNow() - cleanupLegStarted >= 4 || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
      notePacedFrameSpend(monotonicNow() - cleanupLegStarted);
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      cleanupLegStarted = monotonicNow();
    }
    try {
      await cleanup();
      completed.add(key);
    }
    catch (error) { cleanupErrors.push(error); }
  };
  const detachMotion = root.userData?.detachAuthoredMotion;
  if (typeof detachMotion === 'function') await attempt(detachMotion, detachMotion);
  // Pool registrations belong to this composed root, even though their stable owner is the
  // shared boundary. Releasing the boundary here would also kill its visible sibling.
  for (const release of authored.packagePoolReleases || EMPTY_ARRAY) {
    await attempt(release, release);
  }
  for (const instance of authored.renderPackageInstances || EMPTY_ARRAY) {
    await attempt(instance, () => instance?.dispose?.('authored-ship-preparation-failed'));
  }
  for (const object of authored.ownerLocalObjects || EMPTY_ARRAY) {
    await attempt(object, () => object?.dispose?.());
  }
  for (const geometry of authored.ownerLocalGeometries || EMPTY_ARRAY) {
    await attempt(geometry, () => geometry?.dispose?.());
  }
  for (const material of authored.ownerLocalMaterials || EMPTY_ARRAY) {
    await attempt(material, () => material?.dispose?.());
  }
  if (typeof authored.releaseFlightTemplate === 'function') {
    await attempt(authored.releaseFlightTemplate, () => authored.releaseFlightTemplate('authored-ship-preparation-failed'));
  }
  await attempt(root, async () => {
    // clear() severs children but the maintained shadow registry still owns every
    // flagged node. Retire this prepared tree before dropping its only walkable root.
    const stack = [root];
    let visited = 0;
    while (stack.length) {
      const object = stack.pop();
      if (!object) continue;
      if ((++visited % 128) === 0) await composeYield();
      object.castShadow = false;
      const children = object.children || EMPTY_ARRAY;
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
    root.clear();
  });
  notePacedFrameSpend(monotonicNow() - cleanupLegStarted);
  // Registry detachment cannot wait on disposal success: a thrown cleanup error must not leave
  // the boundary and its prepared roots pinned in sceneState.preparedAuthoredRoots forever.
  unregisterPreparedAuthoredAdmission(authored);
  if (cleanupErrors.length) {
    throw new AggregateError(cleanupErrors, 'Prepared authored ship cleanup failed');
  }
  authored.preparedCleanupComplete = true;
  return true;
}

async function disposePreparedShipBoundaryResources(boundary, authored, admissionEpoch = null) {
  const cleanupErrors = [];
  try { await releaseOwnerInstances(boundary, admissionEpoch); } catch (error) { cleanupErrors.push(error); }
  try { await disposePreparedAuthoredShip(authored); } catch (error) { cleanupErrors.push(error); }
  if (cleanupErrors.length) {
    throw new AggregateError(cleanupErrors, 'Prepared authored boundary cleanup failed');
  }
  return true;
}

function installPreparedBoundaryDisposer(boundary, dispose) {
  if (!boundary?.userData || typeof dispose !== 'function') return false;
  let completion = null;
  // Epoch guard mirroring installPreparedBoundaryPublisher: the armed slot
  // exists to clean up THIS run's prepared content while the run is still
  // prepared-not-committed â€” once the boundary re-admits under a newer epoch,
  // a stale-era invocation through the public slot would run a superseded
  // run's closure against the live boundary. Refusing (and clearing only when
  // the slot is still this install) lets the live run's own installer re-arm.
  const installedEpoch = boundary.userData.admissionEpoch;
  const installed = () => {
    if (completion) return completion;
    if (boundary.userData.admissionEpoch !== installedEpoch) {
      if (boundary.userData.__disposePreparedAuthoredBoundary === installed) {
        delete boundary.userData.__disposePreparedAuthoredBoundary;
      }
      return false;
    }
    completion = Promise.resolve().then(dispose).then(
      (result) => {
        // A newer run may have re-armed the slot while this wrapper's completion settled â€”
        // only delete the hook this install owns, never a replacement's.
        if (boundary.userData.__disposePreparedAuthoredBoundary === installed) {
          delete boundary.userData.__disposePreparedAuthoredBoundary;
        }
        return result !== false;
      },
      (error) => {
        completion = null;
        throw error;
      },
    );
    completion.catch(() => null);
    return completion;
  };
  boundary.userData.__disposePreparedAuthoredBoundary = installed;
  return installed;
}

export function disposePreparedAuthoredBoundary(boundary) {
  const dispose = boundary?.userData?.__disposePreparedAuthoredBoundary;
  return typeof dispose === 'function' ? dispose() : false;
}

/**
 * The compile pass stamps sfAdmittedOnce on the detached authored/packaged root; the submit
 * gate and the bloom unready hide read the boundary. Carry the stamp at every commit so a
 * later latch (contact-pick/bloom/mesh-build hold) on an already-linked boundary keeps it
 * drawn instead of whole-hiding the committed body until a boundary-level compile settles â€”
 * the 20-frame authored-body blank the ship path showed first.
 */
export function carryAdmittedOnceStamp(detachedRoot, boundary) {
  if (detachedRoot && detachedRoot.userData && detachedRoot.userData.sfAdmittedOnce === true
      && boundary && boundary.userData) {
    boundary.userData.sfAdmittedOnce = true;
  }
}

/**
 * Operand-B disposal guarded to the disposer this run installed. A stale run that reads the
 * boundary slot after a newer run re-armed it must not invoke (and so dispose) the live run's
 * prepared root â€” it cleans up only what it prepared itself.
 */
function disposeOwnedPreparedBoundary(boundary, installedDisposer) {
  return typeof installedDisposer === 'function'
    && boundary?.userData?.__disposePreparedAuthoredBoundary === installedDisposer
    ? disposePreparedAuthoredBoundary(boundary)
    : false;
}

/** Publish an exact boundary prepared while its final scene owner was hidden. Package-pool proxy
 * activation and presentation admission are deliberately one transaction at the reveal boundary. */
export function publishPreparedAuthoredBoundary(boundary) {
  const publish = boundary && boundary.userData && boundary.userData.__publishPreparedAuthoredBoundary;
  if (typeof publish === 'function') return publish();
  const state = boundary && boundary.userData && boundary.userData.authoredAssetState;
  const published = state === 'authored' || state === 'same-semantic-fallback';
  return published && (typeof boundary.userData.validateCeresCradlePublication !== 'function'
    || boundary.userData.validateCeresCradlePublication() === true);
}

function installPreparedBoundaryPublisher(boundary, publish) {
  let published = false;
  // Epoch guard: a deferred publisher installed by run A must refuse to fire
  // after a newer admission re-minted the boundary's epoch â€” publishing A's
  // prepared content under B's epoch grafts a stale root over the live one.
  const installedEpoch = boundary && boundary.userData
    ? boundary.userData.admissionEpoch : undefined;
  const installed = () => {
    if (published) return true;
    if (boundary && boundary.userData
        && boundary.userData.admissionEpoch !== installedEpoch) {
      // Same self-clear as the disposer twin: a stale-era slot kept armed would
      // refuse every later consult AND retain its commit closure â€” clear only
      // when the slot is still this install so the live run's re-arm survives.
      if (boundary.userData.__publishPreparedAuthoredBoundary === installed) {
        delete boundary.userData.__publishPreparedAuthoredBoundary;
      }
      return false;
    }
    const result = publish();
    if (result === false) return false;
    published = true;
    delete boundary.userData.__publishPreparedAuthoredBoundary;
    return true;
  };
  boundary.userData.__publishPreparedAuthoredBoundary = installed;
}

/**
 * Pilot: ship_wasp separate-file LOD family. LOD0 remains the admitted root; demotion lazily
 * composes LOD1/LOD2 behind the whole-ship-lod-family residency role and swaps without blanking.
 */
// An aborted demotion owns a fully composed root whose packages were already compiled and
// uploaded while hidden (prepareAuthoredShipVisualPipelines). Neither failure path â€” the
// stale-race early return after upload or a compose/prepare throw â€” reaches the swap, so
// the root never gains a scene retainer and nothing else disposes it: every abandoned root
// leaves its renderer-registered geometries and materials behind forever (v6 evidence:
// residentResources stayed flat while renderer geometries climbed â€” growth with no ledger
// owner). Disposal mirrors the prepared-authored teardown: per-boundary package instances,
// instance-local materials/geometries, and the template pin; shared template/library
// resources are deliberately untouched.
async function disposeAbandonedWholeShipLodRoot(composed) {
  if (!composed || !composed.root) return false;
  try {
    await disposePreparedAuthoredShip(composed);
    return true;
  } catch (error) {
    // Cleanup failing must not mask the race or throw that abandoned the root.
    console.info('[partsLibrary] whole-ship LOD demotion abandonment cleanup failed', error);
    return false;
  }
}

// Detached retained-LOD roots pace their teardown across timer gaps instead of
// stacking K whole-subtree traversals inside one microtask drain â€” each drive
// runs one stepped slice per queue head under its own 4 ms clock + the shared
// wallet, aging like the despawn drain so a saturated stretch can't starve
// reclaim forever.
const retainedDisposeQueue = [];
let retainedDisposeDrainScheduled = false;
// Persistent across fires like the despawn drain's ledger: a saturated stretch
// ages out after 2 skips and forces a leg instead of deferring reclaim forever.
let retainedDisposeLedgerSkips = 0;
// FIFO starvation watermark: each drain pass bumps the seq; a corpse that has
// sat >8 drains behind fat heads is latency, not correctness â€” note it once.
let retainedDisposeDrainSeq = 0;
const RETAINED_DISPOSE_STARVE_DRAINS = 8;
function scheduleRetainedDisposeDrain() {
  if (retainedDisposeDrainScheduled) return;
  retainedDisposeDrainScheduled = true;
  // Dispatch at bounded background priority: a setTimeout(0) arm lands the whole
  // teardown drive inside the timer task that races the present; the 48 ms bound
  // keeps the drain alive when the main thread never idles.
  postTaskAtBackgroundPriorityBounded(() => {
    retainedDisposeDrainScheduled = false;
    retainedDisposeDrainSeq += 1;
    const started = monotonicNow();
    let ranLeg = false;
    let forcedRan = false;
    while (retainedDisposeQueue.length) {
      // A skip-cap-fired leg is forced work: consult the shared forced wallet
      // so every cap-fired lane tripping on the same presented frame still
      // sums inside the bound (counter held at cap so the lane forces next
      // drain), and debit the measured drive on the forced ledger below.
      const legSpent = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
      if (legSpent
          && (retainedDisposeLedgerSkips < 2 || forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS)) {
        retainedDisposeLedgerSkips = Math.min(retainedDisposeLedgerSkips + 1, 2);
        break;
      }
      if (legSpent) forcedRan = true;
      const head = retainedDisposeQueue[0];
      if (!head.starveNoted
          && retainedDisposeDrainSeq - (head.enqueuedSeq || 0) > RETAINED_DISPOSE_STARVE_DRAINS) {
        head.starveNoted = true;
        console.info(
          `[partsLibrary] detached teardown waited ${retainedDisposeDrainSeq - (head.enqueuedSeq || 0)}`
          + ` drains behind ${retainedDisposeQueue.length} queued corpses`,
        );
      }
      if (!head.iter) {
        try { head.iter = disposeDetachedObjectSteps(head.root); }
        catch (error) {
          console.info('[partsLibrary] whole-ship LOD stale root cleanup failed', error);
          retainedDisposeQueue.shift();
          continue;
        }
      }
      try {
        ranLeg = true;
        if (head.iter.next().done) retainedDisposeQueue.shift();
      } catch (error) {
        // A throwing iterator is dead â€” .next() on a thrown generator just
        // reports done, so shift()-dropping the entry abandoned the subtree
        // suffix it never tore down (leaked GPU resources). Mint a fresh
        // teardown pass for the root once and requeue it; dispose is
        // idempotent, so the retry only costs the nodes still standing.
        if (!head.retried) {
          head.retried = true;
          let retryIter = null;
          try {
            retryIter = disposeDetachedObjectSteps(head.root);
          } catch (retryError) {
            dedupWarn('partsLibrary:lod-stale-root-cleanup', '[partsLibrary] whole-ship LOD stale root cleanup failed', retryError);
          }
          retainedDisposeQueue.shift();
          if (retryIter) {
            head.iter = retryIter;
            retainedDisposeQueue.push(head);
          }
        } else {
          retainedDisposeQueue.shift();
        }
        console.info('[partsLibrary] whole-ship LOD stale root cleanup failed', error);
        continue;
      }
      if (monotonicNow() - started >= 4) break;
    }
    if (ranLeg) retainedDisposeLedgerSkips = 0;
    const drainElapsed = monotonicNow() - started;
    notePacedFrameSpend(drainElapsed);
    if (forcedRan) noteForcedFrameSpend(drainElapsed);
    if (retainedDisposeQueue.length) scheduleRetainedDisposeDrain();
  });
}

// Any detached subtree whose teardown would hitch a presented beat may ride the
// same paced queue â€” prepared-abandon roots (pipeline-error/orphan legs) used to
// pay the whole traverse+dispose atomically inside the continuation that
// abandoned them. `iter` is the caller's own stepped teardown; the drain only
// drives it, so queue order and the 4 ms leg bound hold for every lane.
export function queuePacedDetachedTeardown(root, iter) {
  if (!root || !iter) return false;
  retainedDisposeQueue.push({ root, iter, enqueuedSeq: retainedDisposeDrainSeq });
  scheduleRetainedDisposeDrain();
  return true;
}

export function installWholeShipLodFamilyController(boundary, entity, setActive, options = {}) {  if (!boundary || !entity) return false;
  let selection = wholeShipVisualForEntity(entity, { ...options, requiredWholeShip: true });
  let family = selection && selection.lodFamily;
  const eligible = canInstallWholeShipLodFamily(entity, selection) && isOrdinaryLodShip(entity)
    && !!packagedLiveWholeShipFile(family?.lod1) && !!packagedLiveWholeShipFile(family?.lod2);
  // In-file tiers: this body carries its own lower levels, so the selector flips leaves and no
  // sibling body is ever composed for it (see IN-FILE SHIP TIERS above).
  boundary.userData.inFileShipTiers = false;
  if (!boundary.userData.wholeShipLodFamilyInstalled && inFileShipTiersAllowed(boundary)
      && isOrdinaryLodShip(entity) && activeRootCarriesInFileTiers(boundary)) {
    boundary.userData.inFileShipTiers = true;
    delete boundary.userData.shipLodSelection;
    boundary.userData._appliedLodLevel = undefined;
    if (selection?.file) IN_FILE_SHIP_TIER_FILES.add(selection.file);
    return false;
  }
  if (boundary.userData.wholeShipLodFamilyInstalled) {
    // The commit already swapped a fresh root in; a refresh failure must not reject this
    // admission â€” the stale retained roots stay covered by the teardown hook.
    try {
      const refresh = boundary.userData.refreshWholeShipLodFamily;
      if (typeof refresh === 'function') refresh(options.committedAuthored || null, options.lodLevel, selection, eligible);
    } catch (error) {
      dedupWarn('partsLibrary:lod-family-refresh', '[partsLibrary] whole-ship LOD family refresh failed', error);
    }
    return false;
  }
  if (!eligible) return false;

  const roots = Object.create(null);
  // Composed authored records carry resources that live outside the node tree (package-instance
  // pins, flight-template holds, owner-local GPU objects); keep them per resident level so
  // teardown can release them even after a swap detached the level's root.
  const retainedComposed = new Map();
  let activeLevel = normalizeRequestedLod(options.lodLevel);
  let pendingLevel = null;
  let requestGeneration = 0;
  // Whole-ship LOD demotions are intentionally started from the normal per-frame selector, but
  // their async replacement must remain visible to the startup first-picture barrier. Keep the
  // exact in-flight transition on the stable boundary; this does not change when steady-flight
  // work is scheduled or how it is selected.
  let transitionPromise = null;
  const findActiveRoot = () => {
    for (const child of boundary.children || []) {
      if (child && child.visible !== false && child.userData && child.userData.authoredVisualRoot !== 'procedural-fallback') {
        return child;
      }
    }
    return boundary.children && boundary.children[0] || null;
  };
  roots[activeLevel] = findActiveRoot();
  if (!roots[activeLevel]) return false;
  if (options.committedAuthored && options.committedAuthored.root === roots[activeLevel]) {
    retainedComposed.set(activeLevel, options.committedAuthored);
  }

  const baseUpdate = boundary.userData.updateLod;
  boundary.userData.wholeShipLodFamily = family;
  boundary.userData.wholeShipLodFamilyInstalled = true;
  boundary.userData.wholeShipLodActiveLevel = activeLevel;
  delete boundary.userData.shipLodSelection;
  boundary.userData._appliedLodLevel = undefined;
  // The publish-time envelope stamp keyed on lodLevel='' â€” re-key it under the
  // real level now or the first cull consult re-measures in-frame anyway.
  primeDrawnCullStamps(boundary);
  // Boundary-scoped so soak probes can inspect the live swap-back cache; teardown re-detaches it.
  boundary.userData.wholeShipLodRoots = roots;
  boundary.userData.wholeShipLodRetainedComposed = retainedComposed;

  const releaseComposedRetained = (composed) => {
    void Promise.resolve()
      .then(() => disposePreparedAuthoredShip(composed))
      .catch((error) => console.info('[partsLibrary] whole-ship LOD retained-level cleanup failed', error));
  };
  // Non-composed stale roots ride a paced queue â€” a re-commit tears down each
  // retained level's subtree, and bare-microtask disposes stacked K whole
  // traversals inside one continuation. The queue drives one stepped slice per
  // head under its own slice clock + the shared wallet, aging like the despawn
  // drain so a saturated stretch can't starve reclaim. The root is detached
  // before this runs, so the traversal only touches already-orphaned state.
  const releaseRetainedRoot = (root) => {
    if (!root) return;
    retainedDisposeQueue.push({ root, iter: null, enqueuedSeq: retainedDisposeDrainSeq });
    scheduleRetainedDisposeDrain();
  };


  // Demoted-level roots stay retained-but-detached for instant swap-back; the teardown traversal
  // only reaches attached children, so each stale retained root re-attaches into the dying tree
  // to take the identical per-node disposal, then its composed record releases authored-level
  // pins once the traversal has finished.
  boundary.userData.disposeWholeShipLodRetained = () => {
    requestGeneration++;
    pendingLevel = null;
    for (const level of Object.keys(roots)) {
      const root = roots[level];
      const composed = retainedComposed.get(level) || null;
      delete roots[level];
      retainedComposed.delete(level);
      if (!root) continue;
      if (root.parent !== boundary) boundary.add(root);
      if (composed) releaseComposedRetained(composed);
    }
  };

  // A re-commit swaps in a fresh authored root while this controller persists. Every retained
  // root belongs to the superseded admission â€” dispose it rather than retaining both generations
  // â€” then rebind lod0 to the freshly committed root.
  boundary.userData.refreshWholeShipLodFamily = (committedAuthored = null, committedLevel = 'lod0', nextSelection = selection, nextEligible = true) => {
    // A re-commit supersedes every in-flight demotion: clearing pendingLevel fails the queued
    // load's own commit check (its root disposes through the lost-race path instead of ever
    // swapping over this generation), and the promise slot is reset to match.
    pendingLevel = null;
    requestGeneration++;
    boundary.userData._appliedLodLevel = undefined;
    delete boundary.userData.shipLodSelection;
    transitionPromise = null;
    boundary.userData.wholeShipLodTransitionPromise = null;
    const shadowNotes = boundary.userData && boundary.userData.shadowMeshNotes;
    let detachedAny = false;
    for (const level of Object.keys(roots)) {
      const root = roots[level];
      const composed = retainedComposed.get(level) || null;
      delete roots[level];
      retainedComposed.delete(level);
      if (!root) continue;
      if (root.parent === boundary) {
        boundary.remove(root);
        if (shadowNotes && typeof shadowNotes.removed === 'function') shadowNotes.removed(root);
        detachedAny = true;
      }
      if (composed) {
        releaseComposedRetained(composed);
      } else {
        releaseRetainedRoot(root);
      }
    }
    const fresh = findActiveRoot();
    selection = nextSelection;
    family = selection?.lodFamily || null;
    boundary.userData.wholeShipLodFamily = family;
    if (!nextEligible) {
      boundary.userData.wholeShipLodFamilyInstalled = false;
      boundary.userData.updateLod = baseUpdate;
      boundary.userData.wholeShipLodActiveLevel = null;
      if (detachedAny) invalidateShadowCasterPolicy(boundary);
      return false;
    }
    activeLevel = normalizeRequestedLod(committedLevel);
    roots[activeLevel] = fresh;
    if (committedAuthored && committedAuthored.root === fresh) {
      retainedComposed.set(activeLevel, committedAuthored);
    }
    if (detachedAny) {
      // Stale retained roots carried withheld depth-stage bookkeeping keyed on a
      // subtree that just left â€” the dirtySeq bump forces the next collect to
      // re-derive the withheld set against the live hierarchy instead of
      // re-forcing flags on meshes that no longer exist.
      invalidateShadowCasterPolicy(boundary);
    }
    boundary.userData.wholeShipLodActiveLevel = activeLevel;
    return !!fresh;
  };

  const swapTo = (level) => {
    const next = roots[level];
    if (!next) return false;
    const nextComposed = retainedComposed.get(level);
    for (const admission of nextComposed?.packagePoolAdmissions || EMPTY_ARRAY) {
      activateRenderPackagePoolAdmission(admission);
    }
    const prev = roots[activeLevel];
    let shadowTreeChanged = false;
    const shadowNotes = boundary.userData && boundary.userData.shadowMeshNotes;
    if (prev && prev !== next) {
      prev.visible = false;
      if (prev.parent === boundary) {
        boundary.remove(prev);
        if (shadowNotes && typeof shadowNotes.removed === 'function') shadowNotes.removed(prev);
        shadowTreeChanged = true;
      }
    }
    next.visible = true;
    if (next.parent !== boundary) {
      boundary.add(next);
      if (shadowNotes && typeof shadowNotes.added === 'function') shadowNotes.added(next);
      shadowTreeChanged = true;
    }
    if (shadowTreeChanged) {
      // A retained-root swap is the one live subtree attach that bypasses every
      // other invalidate seam â€” a band-1 root queued for depth staging would
      // otherwise trust its stale withheld set (the dirtySeq is how the checked
      // sync tells genuine re-dirt from the arm's own withhold stamp).
      invalidateShadowCasterPolicy(boundary);
    }
    if (typeof setActive === 'function') setActive(next);
    boundary.userData.__socketCache = new Map();
    primeDrawnCullStamps(boundary);
    // setActive â†’ syncActiveSurface points boundary.userData.lod at the incoming root's own
    // resolver, which holds whatever level it last resolved â€” fresh roots wake at lod0. Seed it
    // with the level now presented and the outgoing resolver's px, or a hull parked inside the
    // hysteresis band reads the opposite level off each root's resolver and swaps back every
    // frame (the probe's visible-lod-thrashing).
    const nextLod = next.userData && next.userData.lod;
    const prevLod = prev && prev !== next && prev.userData ? prev.userData.lod : null;
    if (nextLod && typeof nextLod.adopt === 'function') {
      nextLod.adopt(level, prevLod && Number.isFinite(prevLod.lastPx) ? prevLod.lastPx : undefined, prevLod);
    }
    activeLevel = level;
    boundary.userData.wholeShipLodActiveLevel = level;
    boundary.userData._appliedLodLevel = undefined;
    if (typeof boundary.userData.updateDamageState === 'function') {
      const state = options.state || authoredRuntimeState(boundary);
      boundary.userData.updateDamageState(boundaryLiveEntity(boundary, entity), Number(state?.simTime) || 0);
    }
    return true;
  };

  boundary.userData.updateLod = (level) => {
    // Teardown clears the retained map; a dead boundary's selector must not schedule new loads.
    if (!roots[activeLevel]) return;
    const requested = normalizeRequestedLod(level);
    const liveEntity = boundaryLiveEntity(boundary, entity);
    const safeRequested = isOrdinaryLodShip(liveEntity) ? requested : 'lod0';
    boundary.userData.wholeShipLodDesiredLevel = safeRequested;
    if (typeof baseUpdate === 'function') baseUpdate(activeLevel);
    // The visible root stays in place while its exact sibling is prepared hidden.
    const transition = resolveLiveWholeShipLodTransition(activeLevel, safeRequested, {
      residentReady: !!roots[safeRequested],
      pendingLevel,
      attached: !!boundary.parent,
      allowLoad: true,
    });
    if (pendingLevel && pendingLevel !== transition.pendingLevel) requestGeneration++;
    pendingLevel = transition.pendingLevel;
    if (transition.action === 'swap') {
      swapTo(transition.level);
      return;
    }
    if (transition.action !== 'load') return;
    const renderer = options.renderer;
    const scene = options.scene || boundary.parent;
    if (!renderer || !scene) {
      pendingLevel = null;
      boundary.userData.wholeShipLodRetryAfter = monotonicNow() + 2000;
      return;
    }
    const file = packagedLiveWholeShipFile(family[safeRequested]);
    if (!file) {
      pendingLevel = null;
      boundary.userData.wholeShipLodRetryAfter = monotonicNow() + 2000;
      return;
    }
    const requestedLevel = safeRequested;
    const generation = ++requestGeneration;
    const admissionEpoch = boundary.userData.admissionEpoch;
    const paletteSignature = JSON.stringify(paletteFor(liveEntity));
    const stillWanted = () => {
      const live = boundaryLiveEntity(boundary, entity);
      const aborts = [];
      if (generation !== requestGeneration) aborts.push('generation');
      if (admissionEpoch !== boundary.userData.admissionEpoch) aborts.push('admission-epoch');
      if (!isAuthoredAdmissionBoundaryCurrent(options)) aborts.push('boundary-current');
      if (typeof options.isResidencyOwnerActive === 'function' && !options.isResidencyOwnerActive()) aborts.push('owner-inactive');
      if (boundary.userData.wholeShipLodDesiredLevel !== requestedLevel) aborts.push('desired-changed');
      if (requestedLevel !== 'lod0' && !isOrdinaryLodShip(live)) aborts.push('not-ordinary');
      if (requestedLevel !== 'lod0' && !liveWholeShipLodPublicationSafe(live, boundary, requestedLevel, file)) aborts.push('publication');
      if (!shouldCommitWholeShipLodLoad(pendingLevel, requestedLevel, boundaryBelongsToScene(boundary, scene))) aborts.push('pending-or-detached');
      if (JSON.stringify(paletteFor(live)) !== paletteSignature) aborts.push('palette');
      if (wholeShipVisualForEntity(live, { ...options, requiredWholeShip: true })?.file !== selection.file) aborts.push('file-drift');
      if (aborts.length) boundary.userData.wholeShipLodLastAbort = { requestedLevel, aborts, at: monotonicNow() };
      return aborts.length === 0;
    };
    const lodLoad = (async () => {
      // Hoisted so the catch can still dispose a root abandoned by a mid-prepare throw.
      let composed = null;
      try {
        const library = await preloadAuthoredAssetsForEntity(renderer, entity, {
          ...options,
          requiredWholeShip: true,
          forceWholeShipFile: file,
          bootstrapPlan: authoredPreloadPlanForEntityAtLod(entity, requestedLevel, options),
          libraryScope: 'whole-ship-lod-family',
          residencyRole: 'whole-ship-lod-family',
          // The demoted level composes outside the admission pipeline: without the boundary as
          // residency owner the package is only cache/bootstrap-owned and a sweep can evict it
          // between load and createInstance ("must be retained before creating an instance").
          residencyOwner: boundary,
          // A visible LOD0 remains available during demotion; do not rush a fleet of sibling
          // decodes ahead of actual on-screen admissions. Promotions retain priority.
          admissionDeadline: requestedLevel === 'lod0',
          admissionVisible: requestedLevel === 'lod0',
        });
        const publicationWait = waitForOpeningGraphPublicationRelease({ getAuthoredRuntimeState: () => authoredRuntimeState(boundary) });
        if (publicationWait) await publicationWait;
        if (!stillWanted()) return;
        composed = await buildComposedShipAsync(entity, library, scene, boundary, {
          ...options,
          requiredWholeShip: true,
          forceWholeShipFile: file,
          residencyRole: 'whole-ship-lod-family',
          admissionDeadline: requestedLevel === 'lod0',
          admissionVisible: requestedLevel === 'lod0',
        });
        if (!composed || !composed.root) {
          composed = null;
          return;
        }
        composed.root.visible = false;
        // The demoted root never went through the boundary's admission pipeline: without this its
        // programs link and its buffers upload inside the first frame it is drawn â€” a measured
        // bloomScene brick. Compile and upload it while still hidden, then swap. Compile uses the
        // shared flight admission path, which slices across presents in flight.
        const receipt = await prepareAuthoredShipVisualPipelines(composed, {
          ...options, deferPackagePoolActivation: true,
          admissionDeadline: requestedLevel === 'lod0',
          admissionVisible: requestedLevel === 'lod0',
        });
        if (!stillWanted()) {
          // Lost the race after the upload: the root is fully live in renderer memory but will
          // never be swapped in. Dispose it â€” returning here used to leak every uploaded
          // buffer/geometry of this demotion attempt (D24 growth with no residency owner).
          await disposeAbandonedWholeShipLodRoot(composed);
          composed = null;
          return;
        }
        assertCompleteAppearanceAdmission(receipt, () => exactTargetSkipBackedByInstancePool(composed.root));
        freezeStaticChildMatrices(composed.root);
        roots[requestedLevel] = composed.root;
        retainedComposed.set(requestedLevel, composed);
        if (stillWanted()) swapTo(requestedLevel);
      } catch (error) {
        // A throw after compose abandons the same uploaded root â€” dispose before logging.
        if (composed) {
          if (roots[requestedLevel] === composed.root && activeLevel !== requestedLevel) {
            delete roots[requestedLevel];
            retainedComposed.delete(requestedLevel);
          }
          await disposeAbandonedWholeShipLodRoot(composed);
          composed = null;
        }
        // AggregateError reasons do not survive console text capture, which leaves the
        // demotion failure undiagnosable in soak evidence. Name the causes inline.
        const causes = Array.isArray(error && error.errors)
          ? error.errors.map((cause) => String((cause && (cause.message || cause)) || '?')).slice(0, 6)
          : [String((error && (error.message || error)) || '?')];
        // Owner-inactive aborts are the expected race: the entity evicted, died, or the context
        // reset while the demoted level's pipelines were compiling. The active level stays put
        // and a later LOD request retries â€” teardown noise, not a defect worth a soak warning.
        // A "must be retained" throw is the same race one step later: the composed part's
        // package can only lose its boundary-owner retain â€” and thereby become sweepable â€” when
        // the demotion's residency context ended between library load and createInstance. A live,
        // claimed boundary keeps the mixed-lifetime pin, so the message cannot fire otherwise.
        const ownerGone = causes.length > 0
          && causes.every((cause) => /became inactive|owner.*inactive|must be retained before creating/i.test(cause));
        if (ownerGone) {
          console.info('[partsLibrary] whole-ship LOD demotion aborted; owner inactive', { causes });
        } else {
          dedupWarn('partsLibrary:lod-demotion', '[partsLibrary] whole-ship LOD demotion failed; keeping active level', error, { causes });
        }
      } finally {
        if (generation === requestGeneration && pendingLevel === requestedLevel) pendingLevel = null;
        if (generation === requestGeneration) {
          boundary.userData.wholeShipLodRetryAfter = monotonicNow() + 2000;
        }
      }
    })();
    transitionPromise = lodLoad;
    boundary.userData.wholeShipLodTransitionPromise = lodLoad;
    // The transition currently catches its own load/build failures, but keep cleanup safe if a
    // future implementation allows a rejection to escape. Identity-checking prevents an older
    // transition from clearing a newer request published on the same boundary.
    void lodLoad.then(
      () => {
        if (transitionPromise === lodLoad) transitionPromise = null;
        if (boundary.userData.wholeShipLodTransitionPromise === lodLoad) {
          boundary.userData.wholeShipLodTransitionPromise = null;
        }
      },
      () => {
        if (transitionPromise === lodLoad) transitionPromise = null;
        if (boundary.userData.wholeShipLodTransitionPromise === lodLoad) {
          boundary.userData.wholeShipLodTransitionPromise = null;
        }
      },
    );
  };
  return true;
}

async function commitAuthoredBoundary(
  boundary, fallbackRoot, entity, library, scene, options, setActive, preparedAuthored = null,
  installedPreparedDisposer = null,
) {
  // Owned-disposer contract (the place path's grammar): every pre-graft bail
  // must fire THIS run's armed slot â€” which also clears it â€” or dispose the
  // prepared tree directly when unarmed. A bail that disposes the tree but
  // leaves its armed slot behind lets a stale closure occupy the boundary: the
  // next run's install gate then skips, and the replacement's prepared root
  // leaks on its own bail.
  let ownedDisposer = installedPreparedDisposer;
  const disposePreparedShip = (target) => (
    (ownedDisposer ? ownedDisposer() : disposePreparedShipBoundaryResources(boundary, target, options.admissionEpoch))
      || disposeOwnedPreparedBoundary(boundary, ownedDisposer)
  );
  // A detached owner has no publication left to validate. Settle its parked cleanup first;
  // the admission error handler can then drain any remaining journal after a cleanup refusal.
  if (!boundary.parent) {
    if (preparedAuthored) await disposePreparedShip(preparedAuthored);
    return false;
  }
  assertQueuedAuthoredAdmissionActive(options, 'before-ship-publication');
  // A readable ship admitted after first paint has already passed the exact compile/upload gate.
  // The global publication freeze only fences leftover opening work; making this ship wait on it
  // would put the resolving marker back on the glass for the full first-flight hold.
  const live = authoredRuntimeState(scene);
  const urgentFlightShip = options.urgentFirstFlightAdmission === true
    && live && live.mode === 'flight'
    && Number.isFinite(live.render && live.render.firstPlayableFrameAt)
    && live.render.sectorShellAdmission !== true;
  const publicationWait = urgentFlightShip ? null : waitForOpeningGraphPublicationRelease(options);
  if (publicationWait) {
    boundary.userData.authoredPreparePhase = 'awaiting-publication';
    await waitForAuthoredAdmission(publicationWait, options);
  }
  assertQueuedAuthoredAdmissionActive(options, 'after-ship-publication-wait');
  if (!boundary.parent) {
    if (preparedAuthored) {
      await disposePreparedShip(preparedAuthored);
    }
    return false; // destroyed while assets or GPU programs were in flight
  }
  // A stale run must not commit â€” the boundary re-admitted under a newer epoch while this
  // run parked (stall-abort readmission), the job was stall-aborted, or its owner died.
  // The live epoch's commit owns the boundary; this run disposes only what it prepared.
  if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
        && boundary.userData.admissionEpoch !== options.admissionEpoch)
      || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
      || (entity && entity.alive === false)) {
    if (preparedAuthored) {
      await disposePreparedShip(preparedAuthored);
    }
    return false;
  }

  const liveComposeOptions = {
    ...options,
    fallbackRoot,
    emptyAdmissionSubstrate: isEmptyAdmissionSubstrate(fallbackRoot),
  };
  const authored = preparedAuthored || (
    mayComposeAuthoredShipLive(liveComposeOptions)
      ? await buildComposedShipAsync(entity, library, scene, boundary, options)
      : null
  );
  if (!authored) {
    if (!preparedAuthored && !mayComposeAuthoredShipLive(liveComposeOptions)) {
      settleAuthoredShipToProceduralFallback(
        boundary,
        fallbackRoot,
        entity,
        setActive,
        'flight-compose-gated-commit',
      );
      return false;
    }
    // The async driver's mid-compose abort returns null on a stale verdict â€” stamping the
    // boundary 'unavailable' here would overwrite a live epoch's state; that verdict belongs
    // to the live admission.
    if (staleAuthoredRunVerdict(boundary, options)
      || (entity && entity.alive === false)
      || !boundary.parent) return false;
    boundary.userData.authoredAssetState = 'unavailable';
    boundary.userData.authoredVisualRoot = 'none-build-failed';
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
    return false;
  }
  // Composition may now span frames: re-run the staleness gate after it resolves so a
  // re-admission or abort that landed mid-compose cannot publish a stale-era ship.
  if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
        && boundary.userData.admissionEpoch !== options.admissionEpoch)
      || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
      || (entity && entity.alive === false)) {
    await disposePreparedShip(authored);
    return false;
  }
  if (options.deferBoundaryPublication === true
      && typeof boundary.userData.__disposePreparedAuthoredBoundary !== 'function') {
    ownedDisposer = installPreparedBoundaryDisposer(boundary, () => (
      disposePreparedShipBoundaryResources(boundary, authored, options.admissionEpoch)
    )) || ownedDisposer;
  }
  if (!boundary.parent) {
    await disposePreparedShip(authored);
    return false;
  }

  // The graft + publish span below is the atomic mount tail â€” the largest authored
  // subtree class in the game. Debit the paced ledger so the inter-present budget
  // sees its real cost before the dispose's deferred yield.
  let commitLegStarted = monotonicNow();
  const oldHull = fallbackRoot.userData && fallbackRoot.userData.hull;
  const newHull = authored.root.userData && authored.root.userData.hull;
  if (oldHull && newHull) newHull.rotation.x = oldHull.rotation.x;
  primeAuthoredState(authored.root, fallbackRoot, entity, options.lodLevel);
  freezeStaticChildMatrices(authored.root);

  // Pace pre-graft compute separately from the atomic graft + publication.
  // The mounted root and its admission bookkeeping must share one ownership
  // verdict; yielding between them lets a newer admission race this publish.
  // The graft (remove+add) must stay atomic â€” a boundary empty for a present is a pop-out â€” but the
  // legs around it can yield; a stale verdict before the graft still bails
  // the same way the post-compose gate above does.
  const preGraftMs = monotonicNow() - commitLegStarted;
  notePacedFrameSpend(preGraftMs);
  recordAdmissionWork(preGraftMs);
  await composeYield();
  commitLegStarted = monotonicNow();
  if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
        && boundary.userData.admissionEpoch !== options.admissionEpoch)
      || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
      || (entity && entity.alive === false)
      || !boundary.parent) {
    await disposePreparedShip(authored);
    return false;
  }

  // TEXTURE-LATE-1: nothing is published before its textures. The graft replaces the stock
  // look with the authored body; if a map the authored body samples is not decoded/uploaded
  // yet, that first draw would show the raw material factor (the owner's gold flash). Prove
  // (and, if needed, upload) the maps now, while the stock body is still the picture.
  if (typeof options.ensureAuthoredTexturesReady === 'function') {
    try { await options.ensureAuthoredTexturesReady(authored.root); }
    catch (_) { /* fail open on the draw guard's own bounded deadline */ }
    if ((options.admissionEpoch != null && boundary.userData.admissionEpoch != null
          && boundary.userData.admissionEpoch !== options.admissionEpoch)
        || (typeof options.isAbortedStalledAdmission === 'function' && options.isAbortedStalledAdmission())
        || (entity && entity.alive === false)
        || !boundary.parent) {
      await disposePreparedShip(authored);
      return false;
    }
  }

  if (options.initialLodFile) {
    const currentEntity = boundaryLiveEntity(boundary, entity);
    if (!isAuthoredAdmissionBoundaryCurrent(options) || options.asyncAdmission?.signal.aborted
        || (typeof options.isResidencyOwnerActive === 'function' && !options.isResidencyOwnerActive())
        || !boundaryBelongsToScene(boundary, scene)) {
      await disposePreparedShip(authored);
      return false;
    }
    if (options.initialLodFingerprint !== authoredCompositionFingerprintForEntity(currentEntity)
        || !initialWholeShipLodPublicationSafe(currentEntity, boundary, options.lodLevel, options.initialLodFile)) {
      await disposePreparedShip(authored);
      options.initialLodRetry = true;
      return false;
    }
  }

  // Publish exactly one identity after the authored payload and bindings exist. The hidden substrate
  // is never a live readability layer and cannot turn a box or blue-clay body into a different ship.
  publishedShipSceneByBoundary.delete(boundary);
  delete boundary.userData.authoredPendingFallbackDrawn;
  boundary.remove(fallbackRoot);
  // The substrate's stand-in rode onto the boundary's userData at wrap time; it leaves with the
  // substrate, or the boundary keeps reporting a resolving marker over the committed hero hull.
  const staleMarker = boundary.userData && boundary.userData.resolvingMarker;
  if (staleMarker && staleMarker.parent !== boundary) delete boundary.userData.resolvingMarker;
  // wrapShipWithAuthoredParts copies every pending-window stamp off the substrate onto the
  // boundary. They describe a window that just closed: syncResolvingMarker exits early once
  // resolvingMarker is gone, so a committed hull otherwise reports 'no-resident-record' /
  // 'pending' for the rest of its life and the streaming census counts real hulls as stand-ins.
  delete boundary.userData.admissionStandInPending;
  delete boundary.userData.admissionStandInRetryAt;
  delete boundary.userData.admissionStandInResolver;
  delete boundary.userData.admissionStandInRelease;
  delete boundary.userData.resolvingMarkerFallbackReason;
  delete boundary.userData.authoredResolvingMarker;
  delete boundary.userData.authoredAdmissionSubstrate;
  delete boundary.userData.authoredAdmissionTemporaryDrawables;
  delete boundary.userData.wantsBoundaryResolvingMarker;
  delete boundary.userData.boundaryResolvingMarkerEntity;
  delete boundary.userData.admissionProceduralFallback;
  delete boundary.userData.admissionProceduralFallbackMissionOnly;
  delete boundary.userData.shipConstruction;
  boundary.add(authored.root);
  // The swap mutated the tree under no park key â€” a withheld/parked verdict
  // keyed on the fallback subtree stays stale until the recheck backstop
  // (~100-1000 syncs). Same convention as the LOD-family seams below.
  invalidateShadowCasterPolicy(boundary);
  unregisterPreparedAuthoredAdmission(authored);
  setActive(authored.root);
  carryAdmittedOnceStamp(authored.root, boundary);

  boundary.userData.authoredReadableFallbackRetained = false;
  boundary.userData.authoredVisualRoot = 'authored-root';
  // The visualBounds copied off the resolving-marker substrate was the marker's own drawn
  // envelope (~1.9x hull radius); replace it with the composed root's measured envelope
  // (place/cargo precedent) or drop the stamp so an un-minted root still classifies from
  // the measured authored hull via drawnCullRadiusForMesh.
  if (authored.root.userData && authored.root.userData.visualBounds) {
    const measured = authored.root.userData.visualBounds;
    boundary.userData.visualBounds = { center: measured.center.slice(), size: measured.size.slice() };
  } else {
    delete boundary.userData.visualBounds;
  }
  boundary.userData.authoredParts = authored.authoredParts;
  boundary.userData.authoredSlots = authored.authoredSlots;
  boundary.userData.proceduralFallbackParts = authored.fallbackParts;
  boundary.userData.authoredCompositionId = authored.root.userData.assetId;
  boundary.userData.authoredRenderContract = authored.root.userData.renderContract;
  boundary.userData.assetId = authored.root.userData.assetId;
  boundary.userData.renderContract = authored.root.userData.renderContract;
  boundary.userData.__socketCache = new Map(); // invalidate renderer socket lookups across the swap

  const publish = () => {
    // The pre-commit prepare touched this root while it was detached; publish-time state can
    // still resolve a program key that touch never produced (final LOD from primeAuthoredState,
    // owner bindings, parts minted inside commit). Pay any residual link here â€” in the
    // admission continuation â€” instead of inside the first presented bloom pass.
    if (!preparedFoundryInstanceReceipts.has(boundary)
        && typeof options.touchAuthoredExactTarget === 'function') {
      try { options.touchAuthoredExactTarget(authored.root); }
      catch (error) { dedupWarn('partsLibrary:ship-publish-touch', '[partsLibrary] authored publish touch failed', entity && entity.id, error); }
    }
    for (const admission of authored.packagePoolAdmissions || EMPTY_ARRAY) {
      activateRenderPackagePoolAdmission(admission);
    }
    if (authored.root.userData.ceresWorkfleetAuthoredSource) {
      recordCeresWorkfleetAuthoredSource(boundary, authored.root.userData.ceresWorkfleetAuthoredSource);
    }
    if (authored.root.userData.latchNineAuthoredSource) {
      recordLatchAuthoredSource(boundary, authored.root.userData.latchNineAuthoredSource);
    }
    boundary.userData.authoredAssetState = 'authored';
    publishedShipSceneByBoundary.set(boundary, scene);
    // This boundary's program set is now provably linked (the exact-target touch above
    // paid any residual variant) â€” record the signatures so same-family boundaries can
    // take the resident fast lane instead of re-pacing the serial queue.
    if (!preparedFoundryInstanceReceipts.get(boundary)?.touchDeferredColor) noteCanonicalProgramsLinked(authored.root);
    // The publish key is final for non-family rows; a whole-ship LOD family
    // mints its level after this commit and re-stamps there. Stamping now
    // still covers the pre-install consult window.
    primeDrawnCullStamps(boundary);
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
    if (typeof options.onSwap === 'function') {
      try { options.onSwap({ boundary, root: authored.root, authoredRoot: authored.root, entity, authoredParts: authored.authoredParts, fallback: fallbackRoot }); }
      catch (error) { dedupWarn('partsLibrary:ship-swap-callback', '[partsLibrary] authored swap callback failed', entity && entity.id, error); }
    }
    return true;
  };
  if (options.deferBoundaryPublication === true) {
    boundary.userData.authoredAssetState = 'authored-prepared';
    installPreparedBoundaryPublisher(boundary, publish);
  } else {
    publish();
  }
  const graftMs = monotonicNow() - commitLegStarted;
  notePacedFrameSpend(graftMs);
  recordAdmissionWork(graftMs);
  // The publish touch drew the authored subtree on the exact target and the fallback's
  // subtree dispose is a second GPU stage â€” when the caller paces stage joins (flight),
  // the dispose waits one present so the pair can't land inside one presented frame.
  // The graft already detached the fallback, so the dispose must run even when the
  // yield rejects â€” nothing else owns the detached subtree. The ledger stamp moves
  // inside the finally so the wait itself isn't charged â€” only the dispose's real
  // cost belongs to the resume frame.
  try {
    if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
      await waitForAuthoredAdmission(options.yieldToNextPresent(), options);
    }
  } finally {
    commitLegStarted = monotonicNow();
    try {
      const disposeIter = disposeDetachedObjectSteps(fallbackRoot, options.state);

      for (;;) {
        if (authoredDisposeLedgerSkips < 2 && pacedFrameSpend() >= PACED_FRAME_BUDGET_MS
            && options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
          authoredDisposeLedgerSkips += 1;
          await waitForAuthoredAdmission(options.yieldToNextPresent(), options).catch(() => {});
          commitLegStarted = monotonicNow();
          continue;
        }
        const disposeStep = disposeIter.next();
        authoredDisposeLedgerSkips = 0;
        // Per-slice debit with the restamp after the wait â€” a multi-present
        // dispose charges its real work, not the spans between presents.
        const disposeMs = monotonicNow() - commitLegStarted;
        notePacedFrameSpend(disposeMs);
        recordAdmissionWork(disposeMs);
        commitLegStarted = monotonicNow();
        if (disposeStep.done) break;
        if (options.yieldBetweenGpuStages === true && typeof options.yieldToNextPresent === 'function') {
          await waitForAuthoredAdmission(options.yieldToNextPresent(), options).catch(() => {});
          commitLegStarted = monotonicNow();
        }
      }
    }
    catch (error) { dedupWarn('partsLibrary:ship-fallback-cleanup', '[partsLibrary] fallback cleanup failed after a successful authored swap', error); }
    notePacedFrameSpend(monotonicNow() - commitLegStarted);
  }
  return true;
}

function shouldRetainReadableFallback(fallbackRoot, entity, authored) {
  // The starter Kestrel has a bespoke hero body that is the intended readable player ship. The
  // modular GLB layer may add hardware detail, but it must not replace that body with the older
  // rounded modular silhouette during live play.
  const assetId = fallbackRoot && fallbackRoot.userData && fallbackRoot.userData.assetId;
  if (assetId === KESTREL_HERO_ASSET_ID && authored && authored.wholeShip === true) return false;
  return assetId === KESTREL_HERO_ASSET_ID;
}

function markReadableFallbackLayer(fallbackRoot, renderer) {
  fallbackRoot.userData = fallbackRoot.userData || {};
  fallbackRoot.userData.authoredReadableFallbackLayer = true;
  const heroBody = fallbackRoot.userData.assetId === KESTREL_HERO_ASSET_ID;
  fallbackRoot.traverse((object) => {
    if (!object) return;
    object.userData = object.userData || {};
    object.userData.authoredReadableFallbackLayer = true;
    if (heroBody && object.isMesh) {
      object.userData.spacefaceAuthoredHeroBody = true;
      if (!object.userData.spacefacePartUrl) object.userData.spacefacePartUrl = 'hero/kestrel_borrowed_time';
    }
    // N3 (heap-floor F4): a fallback layer never seals â€” it IS the live stand-in, already drawn
    // â€” so its marked authored textures release their CPU mirrors at mark rather than waiting
    // for a residency pass that will never cover this subtree. Unmarked textures no-op.
    // W140-G3: only a texture already uploaded on this renderer may release â€” the subtree is
    // invisible until this same block shows it, so a never-uploaded payload would leave the
    // first bind uploading an emptied array (silent corruption, nothing gates it).
    const materials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material])
      : [];
    for (const material of materials) {
      for (const value of Object.values(material || {})) {
        if (value && value.isTexture === true && textureGpuResident(value, renderer)) {
          detachPackageTexture(value);
        }
      }
    }
  });
}

function suppressAuthoredReadableSilhouette(authoredRoot) {
  if (!authoredRoot || typeof authoredRoot.traverse !== 'function') return;
  authoredRoot.userData = authoredRoot.userData || {};
  authoredRoot.userData.authoredReadableSilhouetteSuppressed = true;
  authoredRoot.traverse((object) => {
    if (!object || !object.userData) return;
    const urls = Array.isArray(object.userData.spacefacePartUrls)
      ? object.userData.spacefacePartUrls
      : (object.userData.spacefacePartUrl ? [object.userData.spacefacePartUrl] : []);
    const isHullSilhouette = object.userData.spacefaceReadabilityCore
      || urls.some((url) => String(url || '').includes('/hulls/') || String(url || '').includes('readability/'));
    if (!isHullSilhouette) return;
    object.visible = false;
    object.userData.authoredSuppressedByReadableFallback = true;
  });
}


export function primeAuthoredState(authoredRoot, fallbackRoot, entity, lodLevel = 'lod0') {
  const previousLod = fallbackRoot.userData && fallbackRoot.userData.lod;
  const nextLod = authoredRoot.userData && authoredRoot.userData.lod;
  // Admission and the live renderer must present the same ship body. Replaying
  // the old proxy's small pixel width demoted the authored root before its first
  // paint, then the renderer promoted it again on the next frame.
  if (nextLod && typeof nextLod.adopt === 'function') {
    nextLod.adopt(normalizeRequestedLod(lodLevel), previousLod && previousLod.lastPx);
  }
  if (typeof authoredRoot.userData.updateLod === 'function') authoredRoot.userData.updateLod(normalizeRequestedLod(lodLevel));
  if (typeof authoredRoot.userData.updateDamageState === 'function') {
    const now = globalThis.performance && typeof globalThis.performance.now === 'function'
      ? globalThis.performance.now() : Date.now();
    authoredRoot.userData.updateDamageState(entity, now);
  }
}

function syncActiveSurface(boundary, active) {
  const data = active && active.userData ? active.userData : {};
  boundary.userData.hull = data.hull || active;
  boundary.userData.lod = data.lod || null;
  boundary.userData.damageParts = data.damageParts;
  boundary.userData.damageState = data.damageState;
  boundary.userData.hullFrac = data.hullFrac;
  boundary.userData.shieldBubble = data.shieldBubble || null;
}

function loadCanonicalLibrary(renderer, options = {}) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const bootstrapPlan = bootstrapPlanForOptions(options);
  const cacheKey = libraryCacheKey(partRoot, options, bootstrapPlan);
  let promises = libraryByRenderer.get(renderer);
  if (!promises) {
    promises = new Map();
    libraryByRenderer.set(renderer, promises);
  }
  let promise = promises.get(cacheKey);
  if (!promise) {
    const bootstrapOwner = bootstrapResidencyOwner(renderer);
    const pending = loadPlanIntoLibrary(renderer, {
      ...options,
      residencyOwner: bootstrapOwner,
      residencyRole: 'bootstrap',
      sectorId: 'sector_helios_prime',
      isResidencyOwnerActive: () => true,
      // The cached bootstrap belongs to the renderer, not the first boundary that asks for it.
      asyncAdmission: null,
      signal: null,
    }, new Map(), bootstrapPlan)
      .then((loaded) => {
        const library = assertLibraryPlanUsable(loaded, bootstrapPlan, options.libraryScope);
        let resolved = resolvedLibraryByRenderer.get(renderer);
        if (!resolved) {
          resolved = new Map();
          resolvedLibraryByRenderer.set(renderer, resolved);
        }
        resolved.set(cacheKey, library);
        return library;
      });
    promise = pending.catch((error) => {
      if (promises.get(cacheKey) === promise) promises.delete(cacheKey);
      throw error;
    });
    promises.set(cacheKey, promise);
  }
  return promise;
}

async function ensureEntityLibrary(renderer, entity, options = {}) {
  const library = await waitForAuthoredAdmission(loadCanonicalLibrary(renderer, options), options);
  assertQueuedAuthoredAdmissionActive(options, 'after-canonical-library');
  let plan = authoredPreloadPlanForEntity(entity, options);
  // Combat/traffic identity can land while a captured plan's GLB is still decoding. Keep admitting
  // until the live selector's records are in the library Map â€” sector prewarm residency is not
  // that Map, so compose would otherwise throw on a hull that was never admitted.
  //
  // An owner that goes inactive mid-preload must never hand compose an incomplete library as a
  // success: its own loads resolve null by design (assetLoader cancels owner-departed decodes
  // silently) and the resident-only slot rewrite can drop the required whole-ship record
  // entirely. Resolving here made the whole-ship LOD demotion compose against that hole and warn
  // "release mode requires â€¦ it did not pass the live authored-asset loader." Abort with the
  // established owner-inactive signal instead â€” the admission error handler and the LOD-demotion
  // owner-gone classifier both log it informationally and a later request retries.
  const ownerInactive = () => (
    typeof options.isResidencyOwnerActive === 'function' && options.isResidencyOwnerActive() !== true
  );
  for (let attempt = 0; attempt < 4; attempt++) {
    if (ownerInactive() && !libraryHasPreloadPlan(library, plan, renderer)) {
      // A departure while the demand still waits in the admission lane - owner already gone before
      // this demand's own retain/admit began (attempt 0) - is a quiet cancellation, not an
      // incomplete asset failure: the queued job is discarded as cancelled-before-load before any
      // compose (jobStillNeeded/cancelQueuedJob) and prefetch callers only warm the decode cache,
      // so the untouched library Map resolves as the ordinary cancelled demand those callers
      // already expect. A required-whole-ship demand has no such gate - the LOD demotion composes
      // straight against the resolved Map, and resolveRequiredWholeShipRecord would throw
      // "release mode requires . it did not pass the live authored-asset loader." on any Map
      // missing the record (the PQ-033.02 hole the abort below closes) with no cancelled Map
      // shape its compose reads as nothing - so that shape keeps the abort even at entry.
      if (attempt === 0 && options.requiredWholeShip !== true) return library;
      throw new Error('Authored visual preparation owner became inactive during entity preload');
    }
    retainLibraryPlan(renderer, library, plan, options);
    // An exact resident plan needs no decode admission. Queuing its no-op behind
    // an unrelated cold plan delays a ready visible body for that plan's entire
    // fetch/decode wait. Missing or evicted records still enter the serial lane;
    // its own recheck protects shared writes and duplicate cold requests.
    if (!libraryHasPreloadPlan(library, plan, renderer)) {
      await waitForAuthoredAdmission(admitEntityPlan(renderer, options, library, plan), options);
    }
    assertQueuedAuthoredAdmissionActive(options, 'after-entity-plan');
    if (ownerInactive() && !libraryHasPreloadPlan(library, plan, renderer)) {
      throw new Error('Authored visual preparation owner became inactive during entity admission');
    }
    const currentPlan = authoredPreloadPlanForEntity(entity, options);
    if (libraryHasPreloadPlan(library, currentPlan, renderer)) {
      retainLibraryPlan(renderer, library, currentPlan, options);
      return library;
    }
    plan = currentPlan;
  }
  const missing = missingAuthoredPreloadEntries(library, plan);
  throw new Error(
    `Authored entity assets are incomplete for ${entity && entity.id || 'unknown ship'}`
    + (missing.length ? `: missing ${missing.join(', ')}` : '.'),
  );
}

function admitEntityPlan(renderer, options, library, plan) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  let lanes = planAdmissionByRenderer.get(renderer);
  if (!lanes) {
    lanes = new Map();
    planAdmissionByRenderer.set(renderer, lanes);
  }
  let lane = lanes.get(partRoot);
  if (!lane) {
    lane = { running: false, queued: [] };
    lanes.set(partRoot, lane);
  }
  return new Promise((resolve, reject) => {
    // Rank fields read the options bag live: a promotion stamped mid-queue re-ranks the
    // entry the next time the lane re-sorts at pump.
    const entry = {
      options,
      get deadline() { return !!(options && (options.admissionDeadline === true || options.admissionVisible === true)); },
      get visible() { return !!(options && options.admissionVisible === true); },
      run: async () => {
        assertQueuedAuthoredAdmissionActive(options, 'before-entity-plan');
        // Re-check only after earlier demand has committed its records. Checking before joining
        // the lane permits duplicate decodes; copying slot arrays outside the lane permits
        // last-writer data loss.
        if (!libraryHasPreloadPlan(library, plan, renderer)) {
          // An ambient run still occupying the lane must not hold a queued deadline entry
          // for the rest of its plan â€” break between files so the spliced entry runs next;
          // the unfinished remainder re-queues through the ordinary demand path. Deadline
          // entries keep their own run to settle (they are the presentation path).
          const runOptions = entry.deadline === true ? options : {
            ...options,
            hasQueuedDeadlineEntry: () => lane.queued.some((queued) => queued.deadline === true),
          };
          await loadPlanIntoLibrary(renderer, runOptions, library, plan);
        }
        return library;
      },
      resolve,
      reject,
    };
    // The lane stays serial, but not every caller sits on the player's deadline: prefetch and
    // runway decodes are ambient warm-up while the admitted upgrade job is the presentation
    // path itself. Urgent entries splice ahead of lower-ranked queued entries â€” visible
    // outranks deadline, which outranks ambient â€” while the running task and earlier
    // same-or-higher-ranked entries keep their order.
    const rankOf = (queued) => (queued.visible === true ? 2 : (queued.deadline === true ? 1 : 0));
    const entryRank = rankOf(entry);
    if (entryRank > 0) {
      let index = lane.queued.length;
      while (index > 0 && rankOf(lane.queued[index - 1]) < entryRank) index--;
      lane.queued.splice(index, 0, entry);
    } else {
      lane.queued.push(entry);
    }
    pumpEntityPlanLane(lanes, partRoot, lane);
  });
}

function pumpEntityPlanLane(lanes, partRoot, lane) {
  if (lane.running) return;
  // Re-rank live flags before each pick: an entry promoted while queued takes the lane
  // ahead of entries that outranked its frozen-at-push rank.
  lane.queued.sort((a, b) => (b.visible === true ? 2 : (b.deadline === true ? 1 : 0)) - (a.visible === true ? 2 : (a.deadline === true ? 1 : 0)));
  const entry = lane.queued.shift();
  if (!entry) {
    lanes.delete(partRoot);
    return;
  }
  lane.running = true;
  entry.run().then((value) => {
    lane.running = false;
    entry.resolve(value);
    pumpEntityPlanLane(lanes, partRoot, lane);
  }, (error) => {
    lane.running = false;
    entry.reject(error);
    pumpEntityPlanLane(lanes, partRoot, lane);
  });
}

async function loadPlanIntoLibrary(renderer, options, library, plan) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const loadPart = options && typeof options.loadAuthoredPart === 'function'
    ? options.loadAuthoredPart
    : loadAuthoredPart;
  // Deliberately serial. GLB fetch is local and cheap; meshopt/KTX2 decode and GPU upload are the
  // expensive resident operations. Serial admission prevents renderer + GPU memory from rising by
  // hundreds of megabytes in one task while preserving the exact source assets.
  // Flatten the plan once so file boundaries can be counted: the terminal file must not pay
  // a present-yield â€” a frame boundary after the last decode only delays the compose that
  // follows it, which is the pop latency the boundary exists to prevent.
  const pendingFiles = [];
  const recordsBySlot = new Map();
  for (const [slot, files] of Object.entries(plan || {})) {
    const records = Array.isArray(library.get(slot))
      ? library.get(slot).filter((record) => recordIsResident(record, renderer)) : [];
    recordsBySlot.set(slot, records);
    for (const file of files || []) pendingFiles.push({ slot, file });
  }
  for (let i = 0; i < pendingFiles.length; i++) {
    const { slot, file } = pendingFiles[i];
    const records = recordsBySlot.get(slot);
    if (records.some((record) => recordUrlEndsWith(record, file, renderer))) continue;
    if (typeof options.isResidencyOwnerActive === 'function' && !options.isResidencyOwnerActive()) break;
    // A deadline entry queued behind this ambient run takes the lane at the next file
    // boundary; the remaining files re-admit on their own demand.
    if (typeof options.hasQueuedDeadlineEntry === 'function' && options.hasQueuedDeadlineEntry()) break;
    const url = `${partRoot}${file}`;
    const diagnostic = beginDecodeAdmission(renderer, url, slot);
    let record;
    try {
      record = await waitForAuthoredAdmission(loadPart(url, {
        renderer,
        slot,
        optional: true,
        residencyOwner: options.residencyOwner,
        residencyRole: options.residencyRole,
        sectorId: options.sectorId,
        isResidencyOwnerActive: options.isResidencyOwnerActive,
        admissionDeadline: options.admissionDeadline,
        admissionVisible: options.admissionVisible,
        signal: options.signal,
      }), options);
      assertQueuedAuthoredAdmissionActive(options, 'after-plan-file');
    } finally {
      finishDecodeAdmission(renderer, diagnostic);
    }
    if (record) records.push(record);
    // File boundary: same pacing contract as the compose/compile stages â€” in flight a
    // multi-file plan must let a presented frame land between serial decode+upload units
    // instead of stacking one uninterrupted block across a visible beat.
    if (i < pendingFiles.length - 1
        && options.yieldBetweenGpuStages === true
        && typeof options.yieldToNextPresent === 'function') {
      try { await waitForAuthoredAdmission(options.yieldToNextPresent(), options); }
      catch { assertQueuedAuthoredAdmissionActive(options, 'after-plan-present'); }
    }
  }
  for (const [slot, records] of recordsBySlot) library.set(slot, records);
  return library;
}

function decodeAdmissionDiagnostics(renderer) {
  if (!renderer) return null;
  let diagnostics = decodeAdmissionDiagnosticsByRenderer.get(renderer);
  if (!diagnostics) {
    diagnostics = { active: 0, maxConcurrent: 0, loads: [] };
    decodeAdmissionDiagnosticsByRenderer.set(renderer, diagnostics);
  }
  return diagnostics;
}

function beginDecodeAdmission(renderer, url, slot) {
  const diagnostics = decodeAdmissionDiagnostics(renderer);
  if (!diagnostics) return null;
  const entry = {
    url,
    slot,
    cacheStatus: 'library-miss',
    startedAtMs: monotonicNow(),
    endedAtMs: null,
    durationMs: null,
    transferBytes: 0,
  };
  diagnostics.active++;
  diagnostics.maxConcurrent = Math.max(diagnostics.maxConcurrent, diagnostics.active);
  diagnostics.loads.push(entry);
  if (diagnostics.loads.length > 128) diagnostics.loads.splice(0, diagnostics.loads.length - 128);
  return entry;
}

function finishDecodeAdmission(renderer, entry) {
  const diagnostics = renderer && decodeAdmissionDiagnosticsByRenderer.get(renderer);
  if (!diagnostics || !entry) return;
  entry.endedAtMs = monotonicNow();
  entry.durationMs = Math.max(0, entry.endedAtMs - entry.startedAtMs);
  entry.transferBytes = resourceBytesForUrls([entry.url]);
  diagnostics.active = Math.max(0, diagnostics.active - 1);
}

function libraryHasPreloadPlan(library, plan, renderer = null) {
  if (!(library instanceof Map)) return false;
  for (const [slot, files] of Object.entries(plan || {})) {
    const records = library.get(slot);
    if (!Array.isArray(records)) return false;
    for (const file of files || []) {
      if (!records.some((record) => recordUrlEndsWith(record, file, renderer))) return false;
    }
  }
  return true;
}

// Stand-in borrows: a record reaches lodStandInFor through call chains that never carry the
// renderer, so the resident check registers which residency registry answered it. The mount
// site then re-verifies + retains through that registry instead of trusting the frozen stamp â€”
// record.residency.state is written once at decode and never flipped on later eviction.
const standInRecordRegistry = new WeakMap();

export function residencyRegistryForStandInRecord(record) {
  return (record && standInRecordRegistry.get(record)) || null;
}

function recordUrlEndsWith(record, file, renderer = null) {
  if (!recordIsResident(record, renderer) || typeof record.url !== 'string' || !record.url) return false;
  return normalizePartUrl(record.url).endsWith(file);
}

function recordIsResident(record, renderer = null) {
  if (!record) return false;
  const residency = record.residency;
  if (!residency) return true;
  const registry = renderer && residency.key ? getAssetResidency(renderer) : null;
  if (registry) {
    standInRecordRegistry.set(record, registry);
    // Only positive registry knowledge overrides the record's stamp: an entry that exists
    // and is no longer 'resident' means the bytes genuinely went away. An absent key means
    // the record was never tracked here (settled-cache peeks, synthetic records, records
    // decoded before this registry existed) â€” the stamp stays the source of truth, as it
    // was before the live check.
    if (typeof registry.knownNonResident === 'function' && registry.knownNonResident(residency.key)) {
      return false;
    }
  }
  return residency.state === 'resident';
}

function bootstrapResidencyOwner(renderer) {
  let owner = renderer && bootstrapResidencyOwnersByRenderer.get(renderer);
  if (!owner && renderer) {
    owner = Object.freeze({ type: 'authored-bootstrap-library' });
    bootstrapResidencyOwnersByRenderer.set(renderer, owner);
  }
  return owner;
}

function retainLibraryPlan(renderer, library, plan, options = {}) {
  const owner = options.residencyOwner;
  const residency = owner && getAssetResidency(renderer);
  if (!residency || !(library instanceof Map)) return 0;
  if (typeof options.isResidencyOwnerActive === 'function' && !options.isResidencyOwnerActive()) return 0;
  // The detached-owner sweep can release a boundary owner between the admission request's
  // revive (residencyOptionsForBoundary) and this retain â€” a released mark would silently
  // fail every pin below and leave the committed body on evictable warm/cache leases.
  // Admission intent revives, matching the per-request contract.
  if (typeof residency.isOwnerReleased === 'function' && residency.isOwnerReleased(owner)
      && typeof residency.reviveOwner === 'function') {
    residency.reviveOwner(owner);
  }
  let retained = 0;
  for (const [slot, files] of Object.entries(plan || {})) {
    const records = library.get(slot) || [];
    for (const file of files || []) {
      const record = records.find((candidate) => recordUrlEndsWith(candidate, file, renderer));
      const key = record && record.residency && record.residency.key;
      if (key && residency.retain(key, owner, {
        role: options.residencyRole || 'live-boundary',
        sectorId: options.sectorId || null,
      })) retained++;
    }
  }
  handoffBootstrapIfCovered(renderer, residency);
  return retained;
}

function handoffBootstrapIfCovered(renderer, residency = null) {
  const bootstrapOwner = renderer && bootstrapResidencyOwnersByRenderer.get(renderer);
  const registry = residency || renderer && getAssetResidency(renderer);
  if (!bootstrapOwner || !registry) return false;
  const handedOff = registry.handoffOwnerWhenCovered(bootstrapOwner, 'bootstrap-handed-off-to-live-boundaries');
  if (handedOff) bootstrapResidencyOwnersByRenderer.delete(renderer);
  return handedOff;
}

export function releaseBoundaryResidency(renderer, boundary, reason, admissionEpoch = null) {
  const residency = renderer && getAssetResidency(renderer);
  // The boundary owns its composed parts' instance-pool slots. THREE's `removed` event only
  // reaches the outermost detached root, so a boundary nested under an entity mesh never gets
  // the listener drain â€” the slot keeps `owner -> boundary` alive and the chunk can never
  // retire. Every residency release doubles as the owner-instance drain.
  // Epoch guard: a job-scoped release from an abandoned admission run (stall abort, owner-
  // inactive re-attach) must not free the replacement epoch's retains â€” released marks on the
  // owner are permanent until the next request revives them, and the drain below would tear
  // the new epoch's instance slots the same way. Detach/disposal callers pass no epoch.
  if (admissionEpoch != null && boundary && boundary.userData
      && boundary.userData.admissionEpoch !== admissionEpoch) return 0;
  if (publishedShipSceneByBoundary.delete(boundary)) delete boundary.userData.authoredPendingFallbackDrawn;
  if (boundary) releaseOwnerInstances(boundary, admissionEpoch);
  return residency && boundary ? residency.releaseOwner(boundary, reason) : 0;
}

function clonePreloadPlan(plan) {
  return Object.fromEntries(Object.entries(plan || {}).map(([slot, files]) => [slot, [...files]]));
}

function resolvedCanonicalLibrary(renderer, options = {}) {
  const partRoot = isReleaseAssetMode(options) ? PART_RELEASE_ROOT : PART_ROOT;
  const cacheKey = libraryCacheKey(partRoot, options);
  const resolved = renderer && resolvedLibraryByRenderer.get(renderer);
  return resolved ? resolved.get(cacheKey) || null : null;
}

function bootstrapPlanForOptions(options = {}) {
  if (!Object.prototype.hasOwnProperty.call(options, 'bootstrapPlan') || options.bootstrapPlan === undefined) {
    return AUTHORED_BOOTSTRAP_PLAN;
  }
  const scope = typeof options.libraryScope === 'string' ? options.libraryScope.trim() : '';
  if (!scope || scope === 'canonical') {
    throw new TypeError('A custom authored bootstrap plan requires a non-canonical libraryScope');
  }
  const plan = options.bootstrapPlan;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new TypeError('Authored bootstrapPlan must be an object');
  }
  return clonePreloadPlan(plan);
}

function libraryCacheKey(partRoot, options = {}, bootstrapPlan = bootstrapPlanForOptions(options)) {
  const scope = typeof options.libraryScope === 'string' && options.libraryScope.trim()
    ? options.libraryScope.trim()
    : 'canonical';
  const planKey = Object.entries(bootstrapPlan || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slot, files]) => `${slot}:${[...(files || [])].sort().join(',')}`)
    .join('|');
  return `${partRoot}#${scope}#${planKey}`;
}

// Diagnostic for the AUTHORED_LIBRARY_UNAVAILABLE gate: name which plan entries never became
// usable instead of failing closed with a bare "incomplete". A record whose URL is in the slot
// but whose residency is not 'resident' was decoded then dropped (owner cancellation, residency
// churn); a slot/URL with no record at all never arrived (decode failure or a plan/map drift).
export function missingAuthoredPreloadEntries(library, plan, limit = 12) {
  const missing = [];
  for (const [slot, files] of Object.entries(plan || {})) {
    const records = library instanceof Map ? library.get(slot) : null;
    for (const file of files || []) {
      if (Array.isArray(records) && records.some((record) => recordUrlEndsWith(record, file))) continue;
      const arrived = Array.isArray(records) && records.some(
        (record) => record && typeof record.url === 'string' && normalizePartUrl(record.url).endsWith(file),
      );
      missing.push(`${slot}:${file}${arrived ? ' (not resident)' : ''}`);
      if (missing.length >= limit) {
        missing.push('â€¦');
        return missing;
      }
    }
  }
  return missing;
}

function assertLibraryPlanUsable(library, plan, scope = 'canonical') {
  const missing = missingAuthoredPreloadEntries(library, plan);
  if (missing.length) {
    throw new Error(
      `Authored ${scope || 'canonical'} library is incomplete for its required preload plan: `
      + `missing ${missing.join(', ')}`,
    );
  }
  return library;
}

export function resolveComposedShipRecipe(entity, library, options = {}) {
  const releaseMode = isReleaseAssetMode(options);
  const partRoot = releaseMode ? PART_RELEASE_ROOT : PART_ROOT;
  const assemblySeed = hashString(`${entity.id}|${entity.data && entity.data.defId}|${entity.factionId || ''}`);
  const entityPlan = authoredPreloadPlanForEntity(entity, options);
  const selected = new Map();
  // Whole-ship bodies (cockpit/fins/engine baked in) bypass the parts-assembly: use the body as the
  // hull and skip the structural slots so they don't stack on the baked geometry.
  let wholeShip = false;
  for (const slot of SHIP_ASSEMBLY_SLOTS) {
    const records = library.get(slot) || [];
    if (slot === 'hull') {
      // Whole-ship override takes priority. Otherwise prefer the defId-mapped class, falling back to a
      // seed pick over the regular hull pool (whole-ship bodies excluded so they're never picked at random).
      const wholeRec = resolveRequiredWholeShipRecord(entity, records, options);
      if (wholeRec) {
        selected.set(slot, wholeRec);
        wholeShip = true;
      } else {
        const pool = records.filter((record) => !isWholeShipUrl(record.url));
        const wanted = entityPlan.hull && entityPlan.hull[0]
          || HULL_FILE_BY_DEF_ID[entity.data && entity.data.defId];
        const exact = wanted && pool.find((record) => String(record.url || '').endsWith(wanted));
        selected.set(slot, exact || (pool.length ? pool[((assemblySeed ^ hashString(slot)) >>> 0) % pool.length] : null));
      }
    } else if (slot === 'engine') {
      selected.set(slot, engineRecordFor(records, entity, assemblySeed));
    } else if (slot === 'cockpit' || slot === 'fin') {
      const wanted = entityPlan[slot] && entityPlan[slot][0];
      selected.set(slot, recordForFile(records, wanted)
        || (records.length ? records[((assemblySeed ^ hashString(slot)) >>> 0) % records.length] : null));
    } else {
      selected.set(slot, records.length ? records[((assemblySeed ^ hashString(slot)) >>> 0) % records.length] : null);
    }
  }
  const authoredParts = [...selected.values()].filter(Boolean);
  if (!authoredParts.length) return null;

  const palette = paletteFor(entity);
  const visualSeed = flightVisualSeed(entity, palette);
  const loadoutFingerprint = computeLoadoutFingerprint({
    hull: entityPlan.hull && entityPlan.hull[0],
    cockpit: entityPlan.cockpit && entityPlan.cockpit[0],
    engines: entityPlan.engine && entityPlan.engine[0],
    fins: entityPlan.fin && entityPlan.fin[0],
    paint: palette && palette.id,
    materialAbiVersion: MATERIAL_ABI_VERSION,
    sourceVersions: entity.data && entity.data.defId,
  });
  const templateKey = flightRootTemplateKey({
    entity,
    entityPlan,
    palette,
    releaseMode,
    visualSeed,
    selected,
    wholeShip,
    loadoutFingerprint,
  });
  return { partRoot, assemblySeed, entityPlan, selected, wholeShip, palette, visualSeed,
    loadoutFingerprint, templateKey };
}

const foundryPreparationEntities = new WeakSet();
const preparedFoundryInstanceReceipts = new WeakMap();
const foundryInstanceReserves = new WeakMap();
const detachedFoundryFlightRoots = new Set();
const foundryBoundaryDisposals = new WeakMap();
const claimedFoundryFlightRows = new WeakMap();
const parkedFlightStockTextures = new WeakMap();

export function releaseParkedFlightStockTextures(boundary) {
  const textures = parkedFlightStockTextures.get(boundary);
  if (!textures) return;
  parkedFlightStockTextures.delete(boundary);
  for (const texture of textures) releaseSharedTextureConsumer(texture, boundary);
}

function flightStockScope(state) {
  if (state?.run?.kind === 'survival' && (state.run.ruleset === SWARM_RULESET || state.run.ruleset == null)) return 'foundry';
  if (state?.run?.kind === 'adventure' && state.world?.currentSectorId === HELIOS_ACTIVITY_SECTOR_ID) return 'adventure';
  return null;
}

// A freight stowaway is drawn through its packet row like every Swarm ship, and a packet row
// carries picture fields only: its data is the Wasp recipe's, with the stowaway's own radius and
// team. The stowaway flag lives on the mirrored entity of the same life (the riding link is read
// the same way), so ask it there; otherwise the claim sees an off-size neutral Wasp, takes no
// prepared hull and composes one mid-fight.
function isFoundryStowaway(entity, state) {
  if (entity?.type !== 'ship') return false;
  if (entity.data?.pl61Stowaway === true) return true;
  const mirrored = state?.entities?.get?.(entity.id);
  return !!mirrored && mirrored !== entity && mirrored.type === 'ship'
    && mirrored.occupantGeneration === entity.occupantGeneration && mirrored.data?.pl61Stowaway === true;
}

function foundryStowawayStockRecipe(entity, scope) {
  if (scope !== 'foundry' || entity?.type !== 'ship' || entity.data?.pl61Stowaway !== true) return null;
  const spec = makeSwarmStockVisualSpec('wasp_swarmer');
  const recipe = spec && representativeCombatRecipeForEntity(spec);
  return recipe && representativeCombatActorRecipe(recipe.key) === recipe ? recipe : null;
}

export function flightStockKey(entity, state, scopeOverride = null) {
  const scope = scopeOverride || flightStockScope(state);
  if (!scope || !entity || entity.isPlayer || (entity.type !== 'ship' && entity.type !== 'asteroid')) return null;
  const recipe = (representativeActorForId(state, entity.id) === entity
    ? entity.visualRecipe : representativeCombatRecipeForEntity(entity))
    ?? foundryStowawayStockRecipe(entity, scope);
  if (!recipe || representativeCombatActorRecipe(recipe.key) !== recipe) return null;
  if (entity.type === 'asteroid') {
    if (scope !== 'foundry' || recipe.type !== 'asteroid' || !hasExplicitAuthoredGeologyPresentation(entity)) return null;
    const data = entity.data;
    const stock = foundryGeologyStockRecipe(data.placeId);
    if (!stock || data.placeId !== recipe.data.placeId || data.worldSitePresentation || data.role === 'world_site_root'
        || placeFileForEntity(entity) !== `places/${stock.data.placeId}.glb`) return null;
    // Field recipes identify a different simulation life, but can select the same exact authored
    // surface as a native arena rock. Only alias if the immutable geology presentation agrees.
    return stock.data.typeId === recipe.data.typeId && stock.data.substance === recipe.data.substance
      && stock.data.material === recipe.data.material && stock.data.tint === recipe.data.tint ? stock.key : null;
  }
  if (entity.type !== 'ship') return null;
  if (scope === 'foundry' && recipe.data?.lootTableId === 'wasp_swarmer'
      && isFoundryStowaway(entity, state)) return recipe.key;
  if (recipe.radius !== entity.radius || recipe.team !== entity.team
      || recipe.factionId !== entity.factionId) return null;
  // The character sheet stamps the roster's small silhouettes; a capital champion (each boss
  // round's hull) is a survival hostile with an authored whole-ship body and no character row.
  // Its roster recipe is still its stock identity: requiring a character stamp here refused the
  // boss at every stage and every claim (`no-stock-key`), so the reserve reported it missing and
  // the wave's one hull composed in its entrance instead. Any other survival body already needs
  // the same lootTableId as its recipe, which only roster hostiles carry.
  if (scope === 'foundry' && entity.team === 1 && recipe.data.runCohort === 'survival'
      && recipe.data.lootTableId === entity.data.lootTableId) return recipe.key;
  if (scope === 'adventure' && recipe.key >= FIRST_ADVENTURE_TRAFFIC_KEY
      && recipe.data.homeSectorId === state.world.currentSectorId
      && recipe.data.trafficRole === entity.data.trafficRole) return recipe.key;
  return null;
}

function captureFlightStockGeology(authored, spec) {
  const { root } = authored;
  const { authoredWorldScale, authoredSourceEnvelope, visualBounds, visualCenterOffset } = root.userData;
  if (root.userData.authoredGeologySkin !== true || !visualBounds || !visualCenterOffset
      || !(authoredWorldScale > 0) || root.userData.placeTargetRadius !== spec.radius) return null;
  return {
    authoredWorldScale, authoredSourceEnvelope, visualBounds, visualCenterOffset,
    position: root.position.clone(), scale: root.scale.clone(),
    fileStem: placeFileStem(authored.authoredParts[0]),
    fingerprint: authoredCompositionFingerprintForEntity(spec),
  };
}

function flightStockAppearanceMatches(row, entity, state = null) {
  if (row?.prototype?.data?.lootTableId === 'wasp_swarmer' && isFoundryStowaway(entity, state)) return true;
  if (!row.geology) {
    return authoredCompositionFingerprintForEntity({ ...row.spec, id: entity.id })
      === authoredCompositionFingerprintForEntity(entity);
  }
  // Radius and its matching authored target are the only dynamic fit inputs. Keep all asset
  // selectors, materials' palette inputs and other placement inputs matched to the cooked body.
  const radius = row.prototype.radius;
  const atSpecimenFit = { ...entity, id: row.prototype.id, radius, placeTargetRadius: radius,
    data: { ...entity.data, placeTargetRadius: radius } };
  return authoredCompositionFingerprintForEntity(atSpecimenFit) === row.geology.fingerprint;
}

function fitPreparedFlightStockGeology(boundary, root, geology, entity) {
  const scale = resolvePlaceDrawScale(entity.data, {
    entity,
    targetRadius: entity.radius,
    authoredEnvelope: geology.authoredSourceEnvelope,
    censusScale: placeDrawScaleFromRow(modelTruthRow(geology.fileStem) || modelTruthRowForEntity(entity), entity),
  });
  const ratio = scale / geology.authoredWorldScale;
  root.position.copy(geology.position).multiplyScalar(ratio);
  root.scale.copy(geology.scale).multiplyScalar(ratio);
  root.updateMatrix();
  const { x, y, z } = geology.visualCenterOffset;
  root.userData.visualCenterOffset = { x: x * ratio, y: y * ratio, z: z * ratio };
  root.userData.authoredWorldScale = scale;
  root.userData.placeTargetRadius = boundary.userData.placeTargetRadius = entity.radius;
  const bounds = geology.visualBounds;
  const fittedBounds = { center: bounds.center.map(value => value * ratio), size: bounds.size.map(value => value * ratio) };
  root.userData.visualBounds = boundary.userData.visualBounds = fittedBounds;
}

// Keep one direct-draw blueprint of a fully admitted static body per family.
// The place batch cache owns merged meshes. Unmerged authored details are held
// by the same package lease as the material and texture inputs.
function rememberReadyFlightStockGeology(reserve, key, spec, boundary, receipt, geology, motion) {
  const { authored: { root }, record, renderer } = receipt;
  const pkg = record?.renderPackage;
  if (!geology || motion.length || !pkg || root.userData.sfAdmittedOnce !== true
      || readyFlightStockGeologyTemplate(reserve, key)) return;
  const registry = getAssetResidency(renderer);
  let nodeCount = 0;
  let meshCount = 0;
  const shadowCasterIndices = new Set();
  const materials = new Map();
  const textures = new Map();
  const geometries = new Set();
  const packageGeometries = new Set((record.primitives ?? []).map(part => part.geometry));
  const copyNode = (source) => {
    const nodeIndex = nodeCount++;
    if (nodeIndex >= 64 || source.isSkinnedMesh || source.isInstancedMesh
        || source.userData.spacefaceInstanceProxy || source.userData.spacefacePackagePoolCandidate
        || source.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
        || source.onAfterRender !== THREE.Object3D.prototype.onAfterRender
        || source.customDepthMaterial || source.customDistanceMaterial) return null;
    let object;
    const hiddenHelper = source.visible === false && (source.userData.nonRender === true
      || source.userData.spaceface?.nonRender === true || source.name === 'COLLISION_HULL');
    if (source.isMesh && !hiddenHelper) {
      const { geometry, material } = source;
      const packageOwned = packageGeometries.has(geometry) && geometry.userData.spacefaceSharedAsset === true;
      if ((!isManagedStaticBatchGeometry(geometry) && !packageOwned) || Array.isArray(material)
          || !material?.userData?.spacefaceSharedAsset || material.transparent || material.depthWrite === false
          || material.transmission > 0 || source.morphTargetInfluences) return null;
      materials.set(material, material.version);
      geometries.add(geometry);
      for (const texture of Object.values(material)) {
        if (texture?.isTexture) textures.set(texture, [texture.version, texture.source?.version]);
      }
      object = new THREE.Mesh(geometry, material);
      meshCount++;
    } else if (source.type === 'Object3D' || source.isGroup || source.userData.spacefaceStaticBatchProxy || hiddenHelper) {
      object = source.isGroup ? new THREE.Group() : new THREE.Object3D();
    } else return null;
    object.name = source.name;
    object.position.copy(source.position);
    object.quaternion.copy(source.quaternion);
    object.scale.copy(source.scale);
    object.matrix.copy(source.matrix);
    object.matrixAutoUpdate = source.matrixAutoUpdate;
    object.visible = source.visible;
    object.layers.mask = source.layers.mask;
    object.renderOrder = source.renderOrder;
    // Store the preorder indices used by Object3D.traverse on the live clone.
    // A castShadow write would pin this detached tree in Three's caster registry.
    if (source.castShadow) shadowCasterIndices.add(nodeIndex);
    object.receiveShadow = source.receiveShadow;
    object.frustumCulled = source.frustumCulled;
    for (const name of ['spacefacePartUrl', 'spacefacePartUrls', 'spacefaceTags', 'spacefaceSocket',
      'spacefacePartNormalization', 'role', 'forward', 'kind', 'placeId', 'assetId', 'authoredGeologySkin',
      'authoredSourceEnvelope', 'renderContract']) {
      if (source.userData[name] !== undefined) {
        object.userData[name] = cloneFlightTemplateMetadata(source.userData[name]);
      }
    }
    for (const child of source.children) {
      const copy = copyNode(child);
      if (!copy) return null;
      object.add(copy);
    }
    return object;
  };
  let template;
  let unsubscribe;
  const watched = [];
  const release = () => {
    if (reserve.geologyTemplates.get(key)?.root !== template) return;
    reserve.geologyTemplates.delete(key);
    unsubscribe?.();
    for (const resource of watched) resource.removeEventListener('dispose', release);
    detachedFoundryFlightRoots.delete(template);
    releaseStaticBatchGeometryTree(template);
    for (const texture of textures.keys()) releaseSharedTextureConsumer(texture, template);
    registry.releaseOwner(template, 'ready-flight-geology-retired');
  };
  try {
    template = copyNode(root);
    if (!template || !meshCount || !pkg.retain(template, { role: 'ready-packaged-template' })) return;
    if (pkg.released || pkg.evicted || registry.isOwnerReleased(template)
        || foundryInstanceReserves.get(renderer) !== reserve
        || !foundryReserveIsCurrent(reserve, renderer, receipt.scene, reserve.state)) {
      registry.releaseOwner(template, 'ready-flight-geology-superseded');
      return;
    }
    reserve.geologyTemplates.set(key, { root: template, shadowCasterIndices, materials, textures, geology, pkg, release,
      prototype: { id: spec.id, radius: spec.radius }, authoredParts: boundary.userData.authoredParts.slice(),
      authoredSlots: cloneFlightTemplateMetadata(boundary.userData.authoredSlots) });
    watched.push(...geometries, ...materials.keys(), ...textures.keys());
    unsubscribe = pkg.onStale(release);
    for (const resource of watched) resource.addEventListener('dispose', release);
    for (const texture of textures.keys()) {
      if (texture !== reserve.environment) noteSharedTextureConsumer(texture, template);
    }
    retainStaticBatchGeometryTree(template);
    detachedFoundryFlightRoots.add(template);
  } catch (error) {
    release();
    if (template) registry.releaseOwner(template, 'ready-flight-geology-capture-failed');
    dedupWarn('foundry-ready-geology-capture', '[partsLibrary] Static geology blueprint could not be retained', error);
  }
}

function readyFlightStockGeologyTemplate(reserve, key) {
  const template = reserve.geologyTemplates.get(key);
  if (!template) return null;
  for (const [material, version] of template.materials) {
    if (material.version !== version) {
      template.release();
      return null;
    }
  }
  for (const [texture, [version, sourceVersion]] of template.textures) {
    if (texture.version !== version || texture.source?.version !== sourceVersion) {
      template.release();
      return null;
    }
  }
  return template;
}

export function hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, key) {
  const reserve = foundryInstanceReserves.get(renderer);
  return !!(reserve && foundryReserveIsCurrent(reserve, renderer, scene, state)
    && readyFlightStockGeologyTemplate(reserve, key));
}

/** Describe the stock decision after a covered actor could not claim synchronously. */
export function describeFoundryFlightStock(entity, renderer, scene, state) {
  const reserve = foundryInstanceReserves.get(renderer);
  if (!reserve || !foundryReserveIsCurrent(reserve, renderer, scene, state)) return { current: false };
  const key = flightStockKey(entity, state);
  if (!key) return { current: true, key: null };
  const rows = reserve.byKey.get(key);
  let matching = 0;
  let reusable = 0;
  for (const row of rows ?? []) {
    if (!flightStockAppearanceMatches(row, entity, state)) continue;
    matching++;
    if (row.reusableAfterFrame < 0 || state.render.worldSubmittedFrames > row.reusableAfterFrame) reusable++;
  }
  return {
    current: true, key, matching, reusable, idle: rows?.length ?? 0,
    claimed: reserve.claimed.get(key) ?? 0, capacity: reserve.capacities.get(key) ?? 0,
    blueprint: hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, key),
  };
}

function takeReadyFlightStockGeology(reserve, key, entity, renderer) {
  const template = readyFlightStockGeologyTemplate(reserve, key);
  if (!template || !flightStockAppearanceMatches(template, entity)) return null;
  const boundary = new THREE.Group();
  const shadowCasters = [];
  try {
    if (!template.pkg.retain(boundary, { role: 'ready-packaged-instance' })) return null;
    if (reserve.geologyTemplates.get(key) !== template || getAssetResidency(renderer).isOwnerReleased(boundary)
        || foundryInstanceReserves.get(renderer) !== reserve
        || !foundryReserveIsCurrent(reserve, renderer, reserve.scene, reserve.state)) {
      releaseBoundaryResidency(renderer, boundary, 'ready-flight-geology-superseded');
      return null;
    }
    const root = template.root.clone(true);
    boundary.add(root);
    retainStaticBatchGeometryTree(root);
    const bindings = createBindings();
    let nodeIndex = 0;
    root.traverse((object) => {
      if (template.shadowCasterIndices.has(nodeIndex++)) shadowCasters.push(object);
      registerBinding(object, object.userData.spacefaceTags || {}, bindings);
    });
    const levels = new Set(Object.keys(bindings.lod).filter(level => bindings.lod[level].length));
    installAuthoredLod(root, bindings, null, levels, true);
    root.userData.updateLod('lod0');
    boundary.name = `${root.name}_AuthoredAssetBoundary`;
    const { placeId, assetId, renderContract } = root.userData;
    const joinSilicatePool = globalThis.__sfRfx?.foundrySilicateOverflowPool !== false
      && placeId === 'place_rock_silicate_monolith';
    if (joinSilicatePool) root.userData.staticPropPoolEligible = true;
    Object.assign(boundary.userData, {
      kind: 'place', placeId, assetId, renderContract, hull: root,
      authoredGeologySkin: true, geologyTypeId: entity.data.typeId, geologyTint: entity.data.tint ?? null,
      authoredAssetState: 'authored', authoredVisualRoot: 'authored-root', authoredCompositionId: assetId,
      authoredRenderContract: renderContract, authoredParts: template.authoredParts,
      authoredSlots: template.authoredSlots, updateLod: root.userData.updateLod,
      releaseAuthoredAssetResidency: reason => releaseBoundaryResidency(renderer, boundary, reason),
      foundryPreparedRecipeKey: key, flightStockTemplateCopy: true, __socketCache: new Map(),
      // The blueprint proves the direct draw. Matching leaves can join an already admitted chunk.
      foundrySilicateOverflowPool: joinSilicatePool,
      staticPropPoolChecked: !joinSilicatePool,
    });
    root.userData.sfAdmittedOnce = true;
    carryAdmittedOnceStamp(root, boundary);
    attachLodState(boundary);
    fitPreparedFlightStockGeology(boundary, root, template.geology, entity);
    primeDrawnCullStamps(boundary);
    for (const object of shadowCasters) object.castShadow = true;
    entity.presentationFallbackVisible = false;
    setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
  } catch (error) {
    for (const object of shadowCasters) {
      if (object.castShadow) object.castShadow = false;
    }
    releaseStaticBatchGeometryTree(boundary);
    releaseBoundaryResidency(renderer, boundary, 'ready-flight-geology-acquire-failed');
    dedupWarn('foundry-ready-geology-acquire', '[partsLibrary] Static geology blueprint could not be instantiated', error);
    return null;
  }
  return boundary;
}

/** The warm composer may update its private spec without touching a runtime/roster entity. */
export function createFoundryFlightPreparationEntity(entity) {
  const spec = { ...entity, data: { ...entity.data }, deferAuthoredMotionRegistration: true };
  delete spec.mesh;
  delete spec.view;
  foundryPreparationEntities.add(spec);
  return spec;
}

/**
 * Whether a reserve's home (scope + sector) may serve this state. Two cases beyond an exact
 * match are deliberate:
 * - a null current scope or sector is the doorway (menu before a run/world is published, or
 *   between a run and its world); idle stock parks through it and is stamped on the far side.
 * - a reserve with no sector yet was built on the menu (the title-dwell warm); the first
 *   concrete sector it meets claims it. A concrete mismatch always refuses.
 */
export function foundryReserveHomeAdmits(reserve, state) {
  const scope = flightStockScope(state);
  const sectorId = state?.world?.currentSectorId;
  if (scope != null && reserve.scope !== scope) return false;
  return sectorId == null || reserve.sectorId == null || reserve.sectorId === sectorId;
}

/** The program key sees an environment's slot shape, not its pixels: a PMREM swap of the same
 * mapping/color space reuses every prepared program. */
function sameEnvironmentProgramShape(a, b) {
  if (!a || !b) return false;
  return a.isTexture === true && b.isTexture === true
    && a.mapping === b.mapping
    && a.colorSpace === b.colorSpace
    && a.isRenderTargetTexture === b.isRenderTargetTexture;
}

function foundryReserveIsCurrent(reserve, renderer, scene, state) {
  // Run and admission generations own the asynchronous preparation that created a
  // boundary, not the proven GPU boundary after staging. Exact stock is a visual
  // pool: carrying idle roots across an Again restart is what keeps the new run's
  // veil short without making its first wave rebuild on glass. The enter serial is a
  // logical visit epoch like the run token; sector identity, context, renderer settings
  // and residency generation still invalidate it.
  // A null scope/sector is the transition doorway (run or world object already swapped,
  // destination not published yet), not proof of a different physical home. Idle stock may
  // park through that doorway; no entity can claim it until a real scope and sector return.
  const sectorId = state?.world?.currentSectorId;
  // The Foundry HDRI lands asynchronously. A menu-built reserve prepared against the previous
  // PMREM keeps the same program slot shape, so a same-shape swap is restamped instead of
  // discarding the whole warm; any shape change still clears.
  let environmentCurrent = reserve.environment === scene.environment;
  if (!environmentCurrent && reserve.menuWarm === true
      && sameEnvironmentProgramShape(reserve.environment, scene.environment)) {
    reserve.environment = scene.environment;
    environmentCurrent = true;
  }
  const current = reserve.scene === scene && reserve.state === state
    && foundryReserveHomeAdmits(reserve, state)
    && reserve.context === state?.contextRestoreSeq
    && reserve.generation === currentResidencyContextGeneration()
    && reserve.gl === renderer.getContext?.() && environmentCurrent
    && reserve.signature === authoredBoundaryPreparationSignature(renderer, state, reserve.generation)
    && state?.render?.contextRecovery?.pending !== true
    && renderer.getContext?.()?.isContextLost?.() !== true;
  if (current) {
    // A title-dwell reserve has no sector yet; the first concrete home stamps it so later
    // sector changes can never inherit it.
    if (reserve.sectorId == null && sectorId != null) reserve.sectorId = sectorId;
    reserve.world = state?.world;
    reserve.run = state?.run;
    reserve.admission = state?.render?.admissionRunGeneration;
    reserve.enterSerial = state?.world?.enterSerial;
    if (state?.render) state.render.flightReserveRefusal = null;
  } else if (state?.render) {
    // Report-only: when a prepared reserve is thrown away, name the term that failed so the
    // next capture says why instead of "retained 0".
    state.render.flightReserveRefusal = {
      scene: reserve.scene === scene,
      home: foundryReserveHomeAdmits(reserve, state),
      context: reserve.context === state?.contextRestoreSeq,
      generation: reserve.generation === currentResidencyContextGeneration(),
      gl: reserve.gl === renderer.getContext?.(),
      environment: reserve.environment === scene.environment,
      signature: reserve.signature === authoredBoundaryPreparationSignature(renderer, state, reserve.generation),
      recoveryPending: state?.render?.contextRecovery?.pending === true,
      contextLost: renderer.getContext?.()?.isContextLost?.() === true,
      reserve: {
        scope: reserve.scope, sectorId: reserve.sectorId ?? null,
        generation: reserve.generation, context: reserve.context,
        environmentType: reserve.environment?.type ?? null,
        environmentMapping: reserve.environment?.mapping ?? null,
        sceneEnvironmentType: scene?.environment?.type ?? null,
        sceneEnvironmentMapping: scene?.environment?.mapping ?? null,
      },
    };
  }
  return current;
}

/** Clear only unused prepared owners. Consumed roots retire through the ordinary mesh owner. */
export function clearFoundryFlightBoundaries(renderer, state = authoredRuntimeState(renderer)) {
  const reserve = foundryInstanceReserves.get(renderer);
  if (!reserve) return false;
  foundryInstanceReserves.delete(renderer);
  for (const { release } of reserve.geologyTemplates.values()) release();
  for (const rows of reserve.byKey.values()) {
    for (const { boundary } of rows) {
      disposeDetachedFoundryFlightBoundary(boundary, state);
    }
  }
  return true;
}

/**
 * ADV-SMOOTH-1: a menu-built stock pool owns no run. It is a hidden preload, not a live roster,
 * so a different run's scope (an Adventure launch) must not free it: the launch cannot claim it
 * (the scope check in takeFoundryFlightBoundary still refuses) and it is exactly what the next
 * Swarm launch adopts. Dropping it there made the post-Adventure menu -> Swarm launch rebuild
 * all 41 bodies behind the veil (measured 8.4 s). Context, scene, renderer and residency
 * generation changes still invalidate it; only a live run's own pool is freed on run end.
 */
export function menuWarmReserveParked(reserve, renderer, scene, state = null) {
  if (!reserve || reserve.menuWarm !== true) return false;
  if (reserve.scene !== scene) return false;
  if (state && reserve.state !== state) return false;
  if (state && reserve.context !== state.contextRestoreSeq) return false;
  if (reserve.generation !== currentResidencyContextGeneration()) return false;
  if (renderer && reserve.gl !== renderer.getContext?.()) return false;
  if (state?.render?.contextRecovery?.pending === true) return false;
  if (renderer?.getContext?.()?.isContextLost?.() === true) return false;
  // Idle stock is per physical home. A real sector move away from the pool's own sector drops it.
  const sectorId = state?.world?.currentSectorId;
  if (sectorId != null && reserve.sectorId != null && reserve.sectorId !== sectorId) return false;
  return true;
}

/** True while the renderer holds a menu-built (scope-neutral) Foundry stock pool. */
export function hasMenuWarmFlightStock(renderer) {
  return foundryInstanceReserves.get(renderer)?.menuWarm === true;
}

export function clearStaleFlightStockReserve(renderer, scene, state) {
  const reserve = foundryInstanceReserves.get(renderer);
  if (!reserve) return;
  // Check the park rule first: foundryReserveIsCurrent writes a refusal receipt, and a parked
  // menu warm is not a refused reserve — it is waiting for its own scope's launch.
  if (menuWarmReserveParked(reserve, renderer, scene, state)) return;
  if (!foundryReserveIsCurrent(reserve, renderer, scene, state)) {
    clearFoundryFlightBoundaries(renderer, state);
  }
}

function disposeDetachedFoundryFlightBoundary(boundary, state) {
  const cleanup = disposeRejectedFoundryFlightBoundary(boundary, state);
  cleanup.catch((error) => {
    dedupWarn('foundry-flight-boundary-disposal', '[partsLibrary] Foundry reserve cleanup failed', error);
  });
}

/** Dispose a rejected witness or an idle reserve root. Claimed live hulls have a different owner. */
export function disposeRejectedFoundryFlightBoundary(boundary, state = authoredRuntimeState(boundary)) {
  if (!boundary || boundary.userData?.foundryPreparedRecipeKey != null) return Promise.resolve(false);
  const prior = foundryBoundaryDisposals.get(boundary);
  if (prior) return prior;
  detachedFoundryFlightRoots.add(boundary);
  const cleanup = (async () => {
    try {
      boundary.removeFromParent();
      const prepared = disposePreparedAuthoredBoundary(boundary);
      if (prepared) await prepared;
      else {
        await releaseOwnerInstances(boundary);
        boundary.traverse((node) => {
          if (node === boundary) return;
          node.userData?.detachAuthoredMotion?.(state);
          node.userData?.releaseAuthoredAssetResidency?.('flight-stock-reserve-disposed');
        });
      }
      preparedFoundryInstanceReceipts.delete(boundary);
      await new Promise((resolve) => queuePacedDetachedTeardown(boundary, (function* () {
        try { yield* disposeDetachedObjectSteps(boundary, state); }
        finally { resolve(); }
      })()));
      return true;
    } finally {
      releaseParkedFlightStockTextures(boundary);
      detachedFoundryFlightRoots.delete(boundary);
    }
  })();
  foundryBoundaryDisposals.set(boundary, cleanup);
  cleanup.catch(() => { foundryBoundaryDisposals.delete(boundary); });
  return cleanup;
}

/** Reconcile only idle owners, leaving every claimed life to the normal render teardown. */
export function reconcileFoundryFlightBoundaries(renderer, scene, state, planRows) {
  const counts = new Map();
  const reserve = foundryInstanceReserves.get(renderer);
  if (!reserve) return counts;
  if (!foundryReserveIsCurrent(reserve, renderer, scene, state)) {
    clearFoundryFlightBoundaries(renderer, state);
    return counts;
  }
  const planByKey = new Map(planRows.map(row => [row.key, row]));
  reserve.capacities = new Map(planRows.map(row => [row.key, row.capacity]));
  reserve.stowawayCounts = new Map(planRows.map(row => [row.key, row.stowawayCount ?? 0]));
  for (const [key, rows] of reserve.byKey) {
    const plan = planByKey.get(key);
    const count = plan ? Math.min(plan.warmCount, Math.max(0, plan.capacity - (reserve.claimed.get(key) ?? 0))) : 0;
    while (rows.length > count) {
      disposeDetachedFoundryFlightBoundary(rows.pop().boundary, state);
    }
    if (rows.length) counts.set(key, rows.length);
    else reserve.byKey.delete(key);
  }
  return counts;
}

/** Adopt one independently composed, proven-resident witness. True transfers cleanup ownership. */
export async function stageFoundryFlightBoundary(spec, boundary, renderer, scene, {
  capacity, state = authoredRuntimeState(scene), allowGeologyTemplate = true, stowawayCount = 0,
  stockScope = null,
} = {}) {
  const key = flightStockKey(spec, state, stockScope);
  const receipt = preparedFoundryInstanceReceipts.get(boundary);
  // Every refusal names itself on the boundary (`foundryStageRefusal`): a reserve that stages
  // nothing used to report only "not ready", which hid why Again's stock never built.
  const refuse = (reason) => {
    if (boundary && boundary.userData) boundary.userData.foundryStageRefusal = reason;
    return false;
  };
  if (!key) return refuse('no-stock-key');
  if (!foundryPreparationEntities.has(spec) || !Number.isSafeInteger(capacity) || capacity < 1) return refuse('bad-request');
  if (!receipt || typeof receipt.touch !== 'function') {
    const why = boundary?.userData?.foundryPreparationRefusal;
    return refuse(why ? `no-prepared-receipt:${why}` : 'no-prepared-receipt');
  }
  if (receipt.renderer !== renderer || receipt.scene !== scene
      || receipt.generation !== currentResidencyContextGeneration()
      || receipt.gl !== renderer.getContext?.()
      || (receipt.environment !== scene.environment
        && !(stockScope != null && sameEnvironmentProgramShape(receipt.environment, scene.environment)))) {
    return refuse('receipt-other-context');
  }
  if (receipt.signature !== authoredBoundaryPreparationSignature(renderer, state, receipt.generation)) return refuse('receipt-signature');
  if (receipt.epoch !== boundary.userData.admissionEpoch || boundary.visible !== false
      || boundary.userData.authoredAssetState !== 'authored-prepared'
      || receipt.authored.root.parent !== boundary || !boundaryBelongsToScene(boundary, scene)) return refuse('boundary-state');
  const geology = spec.type === 'asteroid' ? captureFlightStockGeology(receipt.authored, spec) : null;
  if (spec.type === 'asteroid' && !geology) return refuse('geology-capture');
  let reserve = foundryInstanceReserves.get(renderer);
  if (reserve && !foundryReserveIsCurrent(reserve, renderer, scene, state)) {
    clearFoundryFlightBoundaries(renderer, state);
    reserve = null;
  }
  if (!reserve) {
    reserve = { scene, state, world: state.world, run: state.run, scope: stockScope || flightStockScope(state),
      menuWarm: stockScope != null,
      sectorId: state.world?.currentSectorId, enterSerial: state.world?.enterSerial,
      admission: state.render?.admissionRunGeneration, context: state.contextRestoreSeq,
      generation: receipt.generation, gl: receipt.gl, environment: receipt.environment,
      signature: receipt.signature, byKey: new Map(), capacities: new Map(), claimed: new Map(), geologyTemplates: new Map(),
      stowawayCounts: new Map() };
    if (!foundryReserveIsCurrent(reserve, renderer, scene, state)) return refuse('new-reserve-not-current');
    foundryInstanceReserves.set(renderer, reserve);
  }
  reserve.stowawayCounts.set(key, Math.max(0, Number.isSafeInteger(stowawayCount) ? stowawayCount : 0));
  const knownCapacity = reserve.capacities.get(key);
  if (knownCapacity !== undefined && knownCapacity !== capacity) return refuse('capacity-changed');
  reserve.capacities.set(key, capacity);
  if ((reserve.byKey.get(key)?.length ?? 0) + (reserve.claimed.get(key) ?? 0) >= capacity) return refuse('row-full');
  const motion = [];
  boundary.traverse((node) => {
    if (typeof node.userData?.activateAuthoredMotionRegistration === 'function') motion.push(node);
  });
  const { root } = receipt.authored;
  const registry = receipt.touchDeferredColor ? getAssetResidency(renderer) : null;
  const leaseKeys = registry?.visibilityKeysForOwners([boundary]);
  const finalOwnerActive = () => {
    if (receipt.isActive?.() === false || !foundryReserveIsCurrent(reserve, renderer, scene, state)
        || foundryInstanceReserves.get(renderer) !== reserve
        || receipt.epoch !== boundary.userData.admissionEpoch || boundary.visible !== false
        || root.parent !== boundary || !boundaryBelongsToScene(boundary, scene)) return false;
    const currentKeys = registry.visibilityKeysForOwners([boundary]);
    return leaseKeys.every(key => currentKeys.includes(key));
  };
  if (registry && !leaseKeys.length) return refuse('no-residency-lease');
  if (registry && !finalOwnerActive()) return refuse('owner-inactive-before-touch');
  if (!publishPreparedAuthoredBoundary(boundary)) return refuse('publish-refused');
  // The final attached hull can select a different program than its detached
  // preparation. Prove the actual publish state before the reserve may claim it.
  const touched = receipt.touchDeferredColor
    ? await receipt.touchDeferredColor(finalOwnerActive)
    : await receipt.touch(root, { isActive: receipt.isActive });
  if (!touched || touched.skipped || touched.incomplete || touched.contextLost || touched.ok === false) {
    return refuse(`touch-${!touched ? 'none' : touched.skipped ? `skipped:${touched.reason || '?'}`
      : touched.incomplete ? 'incomplete' : touched.contextLost ? 'context-lost' : 'failed'}`);
  }
  if (receipt.isActive?.() === false || !foundryReserveIsCurrent(reserve, renderer, scene, state)
      || foundryInstanceReserves.get(renderer) !== reserve
      || receipt.epoch !== boundary.userData.admissionEpoch || !boundaryBelongsToScene(boundary, scene)) return refuse('stale-after-touch');
  if (registry && touched.nativeDrawObserved !== true) return refuse('touch-no-native-draw');
  if (registry && !finalOwnerActive()) return refuse('owner-inactive-after-touch');
  const rows = reserve.byKey.get(key) || [];
  if (reserve.capacities.get(key) !== capacity || rows.length + (reserve.claimed.get(key) ?? 0) >= capacity) return refuse('row-full-after-touch');
  if (registry) {
    root.userData.sfAdmittedOnce = true;
    carryAdmittedOnceStamp(root, boundary);
    noteCanonicalProgramsLinked(root);
  }
  preparedFoundryInstanceReceipts.delete(boundary);
  detachFoundryBoundaryForTransfer(boundary);
  detachedFoundryFlightRoots.add(boundary);
  const rest = motion.every(node => typeof node.userData.resetAuthoredMotionForReuse === 'function')
    ? captureFoundryRest(boundary) : null;
  const row = { spec, prototype: { ...spec }, boundary, receipt, motion, key, reserve, rest, geology,
    reusableAfterFrame: -1, entity: null, unsafeDamage: false };
  if (rest && boundary.userData.updateDamageState) {
    const updateDamage = boundary.userData.updateDamageState;
    boundary.userData.updateDamageState = (live, now) => {
      if (live?.hullMax > 0 && live.hull / live.hullMax < 0.25) row.unsafeDamage = true;
      updateDamage(live, now);
    };
  }
  rows.push(row);
  reserve.byKey.set(key, rows);
  if (allowGeologyTemplate) rememberReadyFlightStockGeology(reserve, key, spec, boundary, receipt, geology, motion);
  if (foundryInstanceReserves.get(renderer) !== reserve
      || !foundryReserveIsCurrent(reserve, renderer, scene, state)) return refuse('stale-after-stage');
  return true;
}

function detachFoundryBoundaryForTransfer(boundary) {
  transferringOwnerInstances.add(boundary);
  try { boundary.removeFromParent(); }
  finally { transferringOwnerInstances.delete(boundary); }
}

function captureFoundryRest(boundary) {
  const nodes = [];
  const materials = new Map();
  boundary.traverse((node) => {
    nodes.push({ node, parent: node.parent, children: node.children.length,
      position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(),
      visible: node.visible, poolVisible: node.userData.poolLeafVisible, geometry: node.geometry, material: node.material });
    const list = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of list) {
      if (!material || material.userData?.spacefaceSharedAsset === true || materials.has(material)) continue;
      materials.set(material, { version: material.version, opacity: material.opacity, emissiveIntensity: material.emissiveIntensity,
        color: material.color?.clone(), emissive: material.emissive?.clone() });
    }
  });
  return { nodes, materials };
}

function releaseClaimedFlightStockRow(row) {
  if (claimedFoundryFlightRows.get(row.boundary) !== row) return;
  claimedFoundryFlightRows.delete(row.boundary);
  row.unregisterClaim?.();
  row.unregisterClaim = null;
  const claimed = row.reserve.claimed;
  const remaining = claimed.get(row.key) - 1;
  if (remaining > 0) claimed.set(row.key, remaining);
  else claimed.delete(row.key);
}

/** Free a claimed flight-stock seat when an unparkable dead hull is queued for paced teardown. */
export function releaseClaimedFoundryFlightBoundary(boundary) {
  const row = boundary ? claimedFoundryFlightRows.get(boundary) : null;
  if (!row) return false;
  releaseClaimedFlightStockRow(row);
  return true;
}

/** Transfer an exact stock boundary before normal removal can retire its pooled leases. */
export function parkFoundryFlightBoundary(boundary, renderer, scene, state, reusableAfterFrame, unbind = null) {
  const row = claimedFoundryFlightRows.get(boundary);
  const reserve = foundryInstanceReserves.get(renderer);
  const data = boundary?.userData;
  if (!row || !reserve || row.reserve !== reserve || !row.rest || !Number.isSafeInteger(reusableAfterFrame)
      || reusableAfterFrame < 0 || !foundryReserveIsCurrent(reserve, renderer, scene, state)
      || !boundaryBelongsToScene(boundary, scene) || data.foundryPreparedRecipeKey !== row.key
      || data.presentationOccupantGeneration !== row.entity.occupantGeneration
      || data.authoredAssetState !== 'authored' || row.unsafeDamage
      || data.sfHiddenFrozen || data.sfHiddenUnfreezeBound || data.sfHiddenFreezeIter || data.sfHiddenUnfreezeIter
      || data.swarmSpecialistVisual || data.wholeShipLodTransitionPromise
      || (data.wholeShipLodActiveLevel && data.wholeShipLodActiveLevel !== 'lod0')
      || (data.wholeShipLodRoots && Object.keys(data.wholeShipLodRoots).length > 1)
      || row.receipt.authored.root.parent !== boundary || row.receipt.epoch !== data.admissionEpoch) return false;
  const rows = reserve.byKey.get(row.key) || [];
  if (rows.length + (reserve.claimed.get(row.key) ?? 0) > (reserve.capacities.get(row.key) ?? 0)) return false;
  const { nodes, materials } = row.rest;
  if (nodes.some(({ node, parent, children, geometry, material }) =>
    (node !== boundary && node.parent !== parent) || node.children.length !== children
      || node.geometry !== geometry || node.material !== material)
      || [...materials].some(([material, rest]) => material.version !== rest.version)
      || row.motion.some(node => typeof node.userData.resetAuthoredMotionForReuse !== 'function')) return false;
  for (const node of row.motion) {
    if (node.userData.resetAuthoredMotionForReuse() !== true) return false;
  }
  if (unbind) {
    const textures = data.sfSharedTextureNotes;
    if (textures?.length) {
      for (const texture of textures) noteSharedTextureConsumer(texture, boundary);
      parkedFlightStockTextures.set(boundary, textures);
    }
    unbind();
  }
  boundary.visible = false;
  detachFoundryBoundaryForTransfer(boundary);
  releaseClaimedFlightStockRow(row);
  detachedFoundryFlightRoots.add(boundary);
  if (row.entity.mesh === boundary) row.entity.mesh = null;
  if (row.entity.view?.root === boundary) row.entity.view = null;
  row.entity = null;
  for (const key of Object.keys(row.spec)) if (!Object.hasOwn(row.prototype, key)) delete row.spec[key];
  Object.assign(row.spec, row.prototype);
  row.reusableAfterFrame = reusableAfterFrame;
  delete data.foundryPreparedRecipeKey;
  delete data.presentationOccupantGeneration;
  delete data.combatActorEpoch;
  delete data.sfStableEntityKey;
  delete data._appliedLodLevel;
  delete data.wholeShipLodDesiredLevel;
  data.__socketCache = new Map();
  rows.push(row);
  reserve.byKey.set(row.key, rows);
  return true;
}

function restoreFoundryRest(row) {
  const { boundary, rest } = row;
  boundary.userData.updateLod?.('lod0');
  for (const [material, saved] of rest.materials) {
    material.opacity = saved.opacity;
    material.emissiveIntensity = saved.emissiveIntensity;
    if (saved.color) material.color.copy(saved.color);
    if (saved.emissive) material.emissive.copy(saved.emissive);
  }
  for (const saved of rest.nodes) {
    const { node } = saved;
    node.position.copy(saved.position);
    node.quaternion.copy(saved.quaternion);
    node.scale.copy(saved.scale);
    node.visible = saved.visible;
    if (node.userData.spacefaceInstanceProxy === true) node.userData.poolLeafVisible = saved.poolVisible ?? saved.visible;
    node.updateMatrix();
  }
}

/** Claim an authored stock body before creating its live fallback. */
export function takeFoundryFlightBoundary(entity, renderer, scene, state = authoredRuntimeState(scene), {
  allowGeologyTemplate = true,
} = {}) {
  const reserve = foundryInstanceReserves.get(renderer);
  if (!reserve || (state?.mode !== 'flight' && state?.mode !== 'loading')) return null;
  if (!foundryReserveIsCurrent(reserve, renderer, scene, state)) {
    clearFoundryFlightBoundaries(renderer, state);
    return null;
  }
  const key = flightStockKey(entity, state);
  if (!key || !Number.isSafeInteger(entity.occupantGeneration) || entity.occupantGeneration <= 0) return null;
  const rows = reserve.byKey.get(key);
  const stowaway = isFoundryStowaway(entity, state);
  const stockAvailable = (entry) => (entry.reusableAfterFrame < 0
      || state.render.worldSubmittedFrames > entry.reusableAfterFrame)
    && flightStockAppearanceMatches(entry, entity, state);
  const available = rows?.filter(stockAvailable) ?? [];
  const reservedForStowaways = reserve.stowawayCounts?.get(key) ?? 0;
  const row = stowaway
    ? available[0]
    : (available.length > reservedForStowaways ? available[0] : null);
  if (!row) return allowGeologyTemplate ? takeReadyFlightStockGeology(reserve, key, entity, renderer) : null;
  rows.splice(rows.indexOf(row), 1);
  const { boundary, spec, receipt, motion } = row;
  const reused = row.reusableAfterFrame >= 0;
  if (reused) restoreFoundryRest(row);
  try {
    for (const node of motion) {
      if (node.userData.activateAuthoredMotionRegistration(entity) !== true) {
        throw new Error('prepared Foundry motion registration was declined');
      }
    }
  } catch {
    disposeDetachedFoundryFlightBoundary(boundary, state);
    return null;
  }
  detachedFoundryFlightRoots.delete(boundary);
  Object.assign(spec, entity);
  delete spec.deferAuthoredMotionRegistration;
  if (row.geology) {
    fitPreparedFlightStockGeology(boundary, receipt.authored.root, row.geology, entity);
  } else {
    const root = receipt.authored.root;
    const seed = hashString(`${entity.id}|${entity.data.defId}|${entity.factionId || ''}`);
    const assetId = `GLTFKIT_${entity.data.defId}_${seed.toString(16)}`;
    root.userData.assetId = boundary.userData.assetId = boundary.userData.authoredCompositionId = assetId;
  }
  boundary.userData.foundryPreparedRecipeKey = key;
  boundary.userData.flightStockReused = reused;
  boundary.userData.__socketCache = new Map();
  delete boundary.userData.rosterPrewarmExemplar;
  boundary.userData.updateDamageState?.(entity, Number(state.simTime) || 0);
  entity.presentationFallbackVisible = false;
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
  boundary.visible = true;
  row.entity = entity;
  claimedFoundryFlightRows.set(boundary, row);
  reserve.claimed.set(key, (reserve.claimed.get(key) ?? 0) + 1);
  row.unregisterClaim = registerOwnerRelease(boundary, () => releaseClaimedFlightStockRow(row));
  try { state?.render?.foundryFlightStockClaimed?.(entity, key); }
  catch { /* refill telemetry must never veto a live bind */ }
  return boundary;
}

function preparedFoundryFlightRoot(entity, renderer, scene, options, state = authoredRuntimeState(scene)) {
  if (state?.mode !== 'flight' || state.run?.ruleset !== SWARM_RULESET
      || entity.type !== 'ship' || entity.isPlayer
      || entity.data?.runCohort !== 'survival' || !entity.data.swarmCharacter
      || !options.requiredWholeShip || options.deferBoundaryPublication
      || options.forceWholeShipFile || options.initialLodFile
      || (options.lodLevel && options.lodLevel !== 'lod0')
      || state.render?.contextRecovery?.pending) return null;
  const library = resolvedCanonicalLibrary(renderer, options);
  const plan = authoredPreloadPlanForEntity(entity, options);
  if (!library || !libraryHasPreloadPlan(library, plan, renderer)) return null;
  const recipe = resolveComposedShipRecipe(entity, library, options);
  const entry = flightRootTemplates.get(recipe?.templateKey);
  const warm = entry?.rosterWarmByRenderer?.get(renderer);
  if (!entry?.wholeShip || warm?.scene !== scene
      || warm.generation !== currentResidencyContextGeneration()) return null;
  return { library, plan, recipe, entry };
}

function* bindPreparedFoundryFlightRoot(prepared, entity, scene, ownerBoundary, options, composeTrace) {
  const { library, recipe, entry } = prepared;
  const { templateKey, loadoutFingerprint, assemblySeed, palette } = recipe;
  const authored = yield* instantiateFlightRootTemplateSteps(
    entry, entity, templateKey, loadoutFingerprint, assemblySeed, library, scene, ownerBoundary, palette,
  );
  if (!authored) return yield* composedShipSteps(entity, library, scene, ownerBoundary, options, composeTrace);
  poolSwarmRetroHardware(authored, entity, scene, ownerBoundary);
  return authored;
}

function* composedShipSteps(entity, library, scene, ownerBoundary, options = {}, composeTrace = null) {
  const recipe = resolveComposedShipRecipe(entity, library, options);
  if (!recipe) return null;
  const { partRoot, assemblySeed, entityPlan, selected, wholeShip, palette, visualSeed,
    loadoutFingerprint, templateKey } = recipe;
  const releaseMode = isReleaseAssetMode(options);
  if (!flightRenderPackages.has(loadoutFingerprint)) {
    flightRenderPackages.publish(loadoutFingerprint, {
      lanes: { opaque: 1 },
      materialRoles: { hull: 'opaque_hull' },
    });
  }
  const template = flightRootTemplates.get(templateKey);
  if (template) {
    const cached = yield* instantiateFlightRootTemplateSteps(
      template, entity, templateKey, loadoutFingerprint, assemblySeed, library, scene, ownerBoundary, palette,
    );
    if (cached) {
      poolSwarmRetroHardware(cached, entity, scene, ownerBoundary);
      return cached;
    }
    removeFlightRootTemplate(templateKey);
  }
  const root = new THREE.Group();
  // Expose the in-progress root to the async driver: an early-returned generator simply dies
  // suspended, so the caller cannot reach the partially built root to dispose it otherwise.
  if (composeTrace) composeTrace.root = root;
  root.name = `GLTFKit_${entity.data && entity.data.defId || 'ship'}`;
  root.userData.kind = 'ship';
  root.userData.assetId = `GLTFKIT_${entity.data && entity.data.defId || 'SHIP'}_${assemblySeed.toString(16)}`;
  root.userData.loadoutFingerprint = loadoutFingerprint;

  const hull = new THREE.Group();
  hull.name = `${root.name}_Hull`;
  root.add(hull);
  root.userData.hull = hull;

  // Every entity-derived pick is resolved here, before the first yield â€” the async driver
  // may interleave frames between part instantiations, and a loadout change mid-compose must
  // not assemble a torn hull-weapons-mismatch under a templateKey that no longer matches it.
  const hullRecord = selected.get('hull');
  const authoredHullLevels = hullRecord ? authoredLevels(hullRecord) : new Set();
  const shipDef = SHIP_BY_ID.get(entity.data && entity.data.defId) || null;
  const weaponMounts = wholeShip
    ? [] : authoredWeaponMounts(entity, shipDef, library.get('weapon') || [], assemblySeed);
  const podMounts = wholeShip
    ? [] : authoredPodMounts(entity, shipDef, library.get('pod') || [], assemblySeed);
  const gearMount = wholeShip
    ? null : authoredGearMount(entity, shipDef, library.get('gear') || [], assemblySeed);
  const greebleMounts = wholeShip
    ? [] : authoredGreebleMounts(entity, shipDef, library.get('greeble') || [], assemblySeed);
  const podRecordsForFit = library.get('pod') || [];
  const greebleRecordsForFit = library.get('greeble') || [];
  const authoredJobs = wholeShip ? authoredHullJobs(hullRecord) : null;
  const integrated = wholeShip && hullIntegratesHardpoints(hullRecord);
  // RC-37 â€” a Forge body integrates its own passive hardware, but a verb module still
  // bolts on: the winch, the blink coil, the ram plate are the player's *do*, and
  // they draw even where kit boxes do not.
  const fittedMountsAll = fittedModuleMounts(entity, podRecordsForFit, greebleRecordsForFit, assemblySeed);
  const fittedMounts = integrated ? fittedMountsAll.filter((mount) => mount.verb) : fittedMountsAll;
  const fitWeaponMounts = (wholeShip && !integrated)
    ? authoredWeaponMounts(entity, shipDef, library.get('weapon') || [], assemblySeed, { fittedOnly: true })
    : [];
  const fittedDriveGlow = visibleFittingsForEntity(entity).driveGlow;

  const { materials, built: builtFallbackMaterials } = fallbackMaterials(palette, visualSeed);
  const bindings = createBindings();
  if (composeTrace) composeTrace.bindings = bindings;
  const mutableMaterials = new Map();
  const staticBatches = createStaticBatchCollector(hull, bindings);
  const ownerLocalFallbackRoots = [];
  const fallbackParts = [];
  const usedParts = [];
  const authoredSlots = {};
  const noteUsed = (slot, record) => {
    if (!record || !record.url) return;
    usedParts.push(record.url);
    if (!authoredSlots[slot]) authoredSlots[slot] = [];
    authoredSlots[slot].push(record.url);
  };

  if (hullRecord && ceresWorkfleetRole(entity) === 'breaker') {
    root.userData.ceresWorkfleetAuthoredSource = { assetId: hullRecord.assetId, file: hullRecord.url };
  }
  if (hullRecord && isRedKiteEntity(entity)) root.userData.redKiteAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isSableVennEntity(entity)) root.userData.sableVennAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isIlexArkEntity(entity)) root.userData.ilexArkAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isKilnbackEntity(entity)) root.userData.kilnbackAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isScissorwakeEntity(entity)) root.userData.scissorwakeAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isTowlineCrewEntity(entity)) root.userData.towlineAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isPalletJackEntity(entity)) root.userData.palletJackAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isMothlightTender(entity)) root.userData.mothlightAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  if (hullRecord && isLastArgument(entity)) root.userData.lastArgumentAuthoredSource = {assetId:hullRecord.assetId,file:hullRecord.url};
  yield;
  let hullPartRoot = null;
  if (hullRecord) {
    hullPartRoot = yield* instantiatePartSteps(hullRecord, hull, wholeShipHullPlacement(hullRecord),
      palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
    noteUsed('hull', hullRecord);
  } else {
    fallbackParts.push('hull');
  }
  // Do not construct an opaque second skin when an authored hull exists; it would cover the actual
  // panel and material work. Emergency geometry exists only for a genuinely absent hull level.
  let safetyCore = null;
  if (shouldBuildReadabilitySafetyCore({
    wholeShip,
    authoredHullLevelCount: authoredHullLevels.size,
  })) safetyCore = buildSafetyCore(hull, materials, palette);
  // Snapshot only mounts supplied by the hull. Parts may themselves contain internal markers, but
  // assembly topology belongs to the hull grammar and must not change as later slots are mounted.
  const hullMounts = snapshotMounts(bindings.mounts);

  if (!wholeShip) {
  const cockpitPlacement = placementFromMount(hullMounts.cockpit[0], hull, {
    position: [0.35, 0.12, 0], targetLength: 0.58, label: 'Cockpit',
  });
  const cockpitRecord = selected.get('cockpit');
  if (cockpitRecord) {
    yield;
    yield* instantiatePartSteps(cockpitRecord, hull,
      fitLegacyMultiroleCockpit(selected.get('hull'), cockpitRecord, selected.get('fin'), cockpitPlacement,
        () => hullMounts.fin.map(mount => placementFromMount(mount, hull, {}))),
      palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
    noteUsed('cockpit', cockpitRecord);
  } else {
    ownerLocalFallbackRoots.push(buildFallbackCockpit(hull, materials, cockpitPlacement));
    fallbackParts.push('cockpit');
  }

  const engineCount = (entity.radius || 18) >= 17 ? 2 : 1;
  const defaultEnginePositions = engineCount === 1
    ? [[-0.66, -0.04, 0]]
    : [[-0.62, -0.04, -0.32], [-0.62, -0.04, 0.32]];
  const enginePlacements = hullMounts.engine.length
    ? hullMounts.engine.map((mount, index) => placementFromMount(mount, hull, {
      position: defaultEnginePositions[Math.min(index, defaultEnginePositions.length - 1)],
      targetLength: 0.58, label: `Engine_${index}`,
    }))
    : defaultEnginePositions.map((position, index) => ({ position, targetLength: 0.58, label: `Engine_${index}` }));
  const engineRecord = selected.get('engine');
  if (engineRecord) {
    for (const placement of enginePlacements) {
      yield;
      yield* instantiatePartSteps(engineRecord, hull, placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
    }
    noteUsed('engine', engineRecord);
  } else {
    for (let i = 0; i < enginePlacements.length; i++) {
      const drive = buildFallbackEngine(hull, enginePlacements[i], materials, palette, i);
      bindings.driveFans.push(drive.fan);
      bindings.driveCores.push(drive.driveCore);
      bindings.drivePlumes.push(drive.plume);
      ownerLocalFallbackRoots.push(drive.root);
    }
    fallbackParts.push('engine');
  }

  const defaultFinPlacements = [-1, 1].map((side) => ({
    position: [-0.06, 0.02, side * 0.50], targetLength: 0.62,
    rotation: [0, 0, side * 0.04], label: side < 0 ? 'Fin_Port' : 'Fin_Starboard',
  }));
  const finPlacements = hullMounts.fin.length
    ? hullMounts.fin.map((mount, index) => placementFromMount(mount, hull, {
      ...defaultFinPlacements[Math.min(index, defaultFinPlacements.length - 1)],
      label: `Fin_${index}`,
    }))
    : defaultFinPlacements;
  const finRecord = selected.get('fin');
  for (const placement of fitLegacyMultiroleFins(selected.get('hull'), cockpitRecord, finRecord, finPlacements)) {
    if (finRecord) {
      yield;
      yield* instantiatePartSteps(finRecord, hull, handedFinPlacement(finRecord, placement),
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
    } else {
      ownerLocalFallbackRoots.push(buildFallbackFin(hull, materials, placement));
    }
  }
  if (finRecord) noteUsed('fin', finRecord);
  else fallbackParts.push('fin');
  } // end !wholeShip â€” skip cockpit/engine/fin for authored whole-ship bodies (baked in)

  if (!wholeShip) {
  if (weaponMounts.length) {
    let mounted = 0;
    for (const mount of weaponMounts) {
      if (!mount.record) continue;
      yield;
      yield* instantiatePartSteps(mount.record, hull, mount.placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
      noteUsed('weapon', mount.record);
      mounted++;
    }
    if (!mounted) fallbackParts.push('weapon');
  }

  if (podMounts.length) {
    let mounted = 0;
    for (const mount of podMounts) {
      if (!mount.record) continue;
      yield;
      const partRoot = yield* instantiatePartSteps(mount.record, hull, mount.placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
      if (mount.damageRole === 'armor') bindings.armor.push(partRoot);
      else bindings.secondary.push(partRoot);
      noteUsed('pod', mount.record);
      mounted++;
    }
    if (!mounted) fallbackParts.push('pod');
  }

  if (gearMount && gearMount.record) {
    yield;
    const partRoot = yield* instantiatePartSteps(gearMount.record, hull, gearMount.placement,
      palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
    bindings.secondary.push(partRoot);
    noteUsed('gear', gearMount.record);
  } else if (gearMount) {
    fallbackParts.push('gear');
  }

  if (greebleMounts.length) {
    let mounted = 0;
    for (const mount of greebleMounts) {
      if (!mount.record) continue;
      yield;
      yield* instantiatePartSteps(mount.record, hull, mount.placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
      noteUsed('greeble', mount.record);
      mounted++;
    }
    if (!mounted) fallbackParts.push('greeble');
  }
  } // end !wholeShip â€” complete production bodies own their visible weapon/pod/gear/greeble roles

  if (!bindings.navLights.length) {
    ownerLocalFallbackRoots.push(buildFallbackNavLights(hull, materials, bindings));
  }
  ensureStandardSockets(hull, hullRecord);
  if (!ceresWorkfleetRole(entity) && !isRedKiteEntity(entity) && !isSableVennEntity(entity) && !isIlexArkEntity(entity)
    && !isKilnbackEntity(entity) && !isScissorwakeEntity(entity) && !isTowlineCrewEntity(entity)) {
    attachRetroMounts(hull, entity, palette, selected.get('engine')?.url, hullRecord, hullPartRoot);
  }

  // PQ-176.04 â€” VISIBLE BUILDS. Fitted hardware rides the authored SOCKET_* contract so a refit
  // reads on the hull: budget-heavy modules bolt on, whole-ship bodies sprout the guns actually
  // fitted, and the drive speaks through nacelle glow below. ships.js emits
  // ship:appearanceChanged on any loadout change, which rebuilds this composition â€” the parts
  // hot-swap with the fit.
  {
    for (const mount of fittedMounts) {
      if (!mount.record) continue;
      // A production body that already models the hardware for this job (Kestrel's mining head)
      // shows the fit through that hardware; a second kit part on the same socket reads as a box
      // bolted to the nose.
      if (authoredJobs && authoredJobs.has(mount.socket)) continue;
      const placement = mount.placement;
      const socketPos = hullLocalPositionForSocket(hull, mount.socket);
      if (socketPos) {
        placement.position = [
          socketPos[0] + mount.ordinal * 0.14,
          socketPos[1] + mount.ordinal * 0.02,
          socketPos[2] + mount.ordinal * 0.10,
        ];
      }
      if (wholeShip) keepPlacementBehindNose(placement, mount.record, hullRecord);
      yield;
      const partRoot = yield* instantiatePartSteps(mount.record, hull, placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
      bindings.secondary.push(partRoot);
      noteUsed(String(mount.file).startsWith('pods/') ? 'pod' : 'greeble', mount.record);
    }
  }

  if (wholeShip && !integrated) {
    const weaponSocketPos = hullLocalPositionForSocket(hull, 'SOCKET_Weapon_Front');
    for (let index = 0; index < fitWeaponMounts.length; index += 1) {
      const mount = fitWeaponMounts[index];
      if (!mount.record) continue;
      if (weaponSocketPos) {
        const side = index === 0 ? 0 : (index % 2 === 0 ? -1 : 1);
        const row = Math.ceil(index / 2);
        mount.placement.position = [
          weaponSocketPos[0] - row * 0.06,
          weaponSocketPos[1],
          weaponSocketPos[2] + side * (0.08 + row * 0.05),
        ];
      }
      keepPlacementBehindNose(mount.placement, mount.record, hullRecord);
      yield;
      yield* instantiatePartSteps(mount.record, hull, mount.placement,
        palette, scene, ownerBoundary, bindings, mutableMaterials, staticBatches);
      noteUsed('weapon', mount.record);
    }
  }

  yield;
  yield* staticBatches.flushSteps();
  reconcileMaplessHullMaterialAliases(palette);
  yield* canonicalizeMaplessHullMaterials(root, palette);

  const primaryDrive = completeDriveBinding(bindings);
  // A fitted drive is read through the nacelle it powers: tint the bound core + plume so a
  // Fusion or Warp fit visibly re-colors the exact glow the flight VFX pulse each frame.
  if (fittedDriveGlow) applyFittedDriveGlow(bindings, mutableMaterials, fittedDriveGlow);
  normalizeWaspDomeGlass(root, entity);
  const navLightBase = bindings.navLights.map((mesh) => (
    mesh && mesh.material && Number.isFinite(mesh.material.emissiveIntensity)
      ? mesh.material.emissiveIntensity : 1
  ));

  yield;
  kit.finalizeShip({
    root,
    hull,
    entity: swarmScaledDrawEntity(entity),
    designRadius: 1,
    decals: bindings.decals,
    driveParts: primaryDrive,
    navLightBase,
    damageParts: {
      navLights: bindings.navLights,
      navLightBase,
      driveCore: primaryDrive && primaryDrive.driveCore,
      plume: primaryDrive && primaryDrive.plume,
      secondary: bindings.secondary,
      armor: bindings.armor,
      sensorSlits: bindings.sensorSlits,
    },
  });
  synchronizeSecondaryDrives(primaryDrive, bindings);
  installAuthoredLod(root, bindings, safetyCore, authoredHullLevels, wholeShip);
  root.userData.updateLod('lod0');
  // ANI-00: mount the authored-motion driver beside the damage/drive closures the renderer
  // already calls per frame. Detachment rides the disposeObject userData-callback grammar.
  yield* attachAuthoredMotionDriverSteps(root, entity, bindings.authoredMotions);

  // GR-5: authored compositions need the same persistent shield bubble as procedural ships so
  // syncEntityViews can toggle it from e.shield. Geometry shared via shipKit; material per-ship.
  const shieldBubble = kit.createShieldBubble(palette.accent || '#5fd0ff', entity.radius || 12);
  root.add(shieldBubble);
  root.userData.shieldBubble = shieldBubble;

  // Hidden geometry gives object-space tools/debuggers useful bounds even though opaque authored
  // surfaces are rendered by scene-level instance pools rather than as children of this root.
  const boundsProxy = new THREE.Mesh(
    getBoundsProxyGeometry(),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  boundsProxy.name = 'GLTFKit_BoundsProxy';
  boundsProxy.visible = false;
  boundsProxy.userData.keepSeparate = true;
  hull.add(boundsProxy);

  const ownerLocalGeometries = new Set();
  const ownerLocalMaterials = new Set([
    ...builtFallbackMaterials,
    ...mutableMaterials.values(),
    shieldBubble.material,
    boundsProxy.material,
  ].filter(Boolean));
  const ownerLocalObjects = new Set();
  const renderPackageInstances = [];
  let ownerCollectVisited = 0;
  for (const fallbackRoot of ownerLocalFallbackRoots.filter(Boolean)) {
    // Stepped stack walk â€” the tail's fallback/root collects used to each pay
    // one atomic traverse inside the commit leg.
    const ownerStack = [fallbackRoot];
    while (ownerStack.length) {
      const object = ownerStack.pop();
      if ((++ownerCollectVisited % 128) === 0) yield;
      if (!object) continue;
      if (typeof object.dispose === 'function') ownerLocalObjects.add(object);
      const geometry = object.geometry;
      if (geometry && geometry.userData?.spacefaceSharedFallback !== true) {
        ownerLocalGeometries.add(geometry);
      }
      const objectMaterials = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : EMPTY_ARRAY;
      for (const material of objectMaterials) {
        if (material && material.userData?.spacefaceSharedAsset !== true) {
          ownerLocalMaterials.add(material);
        }
      }
      const kids = object.children || EMPTY_ARRAY;
      for (let i = kids.length - 1; i >= 0; i--) ownerStack.push(kids[i]);
    }
  }
  const rootCollectStack = [root];
  while (rootCollectStack.length) {
    const object = rootCollectStack.pop();
    if ((++ownerCollectVisited % 128) === 0) yield;
    if (!object) continue;
    const channelMaterials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material]) : EMPTY_ARRAY;
    for (const material of channelMaterials) {
      if (material?.userData?.spacefaceCeresThruster === true
        && material.userData.spacefaceSharedAsset !== true) ownerLocalMaterials.add(material);
    }
    if (object.userData?.spacefaceStaticBatch === true && object.geometry) {
      ownerLocalGeometries.add(object.geometry);
    }
    const instance = object.userData?.renderPackageInstance;
    if (instance && typeof instance.dispose === 'function') renderPackageInstances.push(instance);
    const kids = object.children || EMPTY_ARRAY;
    for (let i = kids.length - 1; i >= 0; i--) rootCollectStack.push(kids[i]);
  }

  root.userData.renderContract = {
    version: 1,
    coordinateSystem: '+X forward, +Y up, +Z starboard; normalized assembly scaled to entity radius',
    authoredParts: [...new Set(usedParts)],
    authoredSlots: uniqueSlotMap(authoredSlots),
    proceduralFallbackParts: fallbackParts,
    instancing: 'opaque immutable primitives merged into ship-local static batches',
    hookBinding: 'HOOK_* / SOCKET_* / MOUNT_* / LOD* names bound to shipKit.finalizeShip + shipDamage',
    wholeShip,
    physicalCanopy: { transmission: 0.6, ior: 1.4, clearcoat: 1.0 },
  };

  const authoredPartList = [...new Set(usedParts)];
  const authoredSlotMap = uniqueSlotMap(authoredSlots);
  // Procedural composition has no authored render-package byte hash. Publish the exact loadout
  // recipe that produced this root so an opening plan can bind it to a verified producer identity;
  // the authored GLB instance, when it replaces this root, publishes its own loader-verified hash.
  stampOpeningSubmissionPackage(root, {
    schema: 'spaceface.proceduralFlightProducerManifest.v1',
    producer: 'procedural-flight-ship',
    defId: entity.data && entity.data.defId || null,
    loadoutFingerprint,
    materialAbiVersion: MATERIAL_ABI_VERSION,
    wholeShip,
    authoredParts: authoredPartList,
    authoredSlots: authoredSlotMap,
    fallbackParts: [...fallbackParts],
    renderContract: root.userData.renderContract,
  }, {
    producer: 'procedural-flight-ship',
    assetId: root.userData.assetId,
  });
  root.userData.authoredPartsCache = authoredPartList;
  root.userData.authoredSlotsCache = authoredSlotMap;
  root.userData.wholeShip = wholeShip;
  // Runtime composition is not the offline cooker: preserve the authored root and carry the
  // supported-camera omission metadata until a flat cooked artifact is selected.
  yield* cookFlightProductSteps(root, 'chase', { runtime: true });
  // Mint the committed envelope inside the paced compose â€” the publish leg's
  // primeDrawnCullStamps otherwise pays the same whole-subtree Box3 walk inside
  // a presented frame. Same visualBounds vocabulary place/cargo roots carry, so
  // the commit's stamp copy and every cull consult take the bounds path; local
  // scratch (not the shared place box) keeps concurrent composes untorn.
  {
    const composedShipBoundsBox = new THREE.Box3();
    yield* expandComposedPlaceBoundsSteps(root, composedShipBoundsBox);
    if (!composedShipBoundsBox.isEmpty()) {
      const composedShipBoundsCenter = composedShipBoundsBox.getCenter(new THREE.Vector3());
      root.userData.visualBounds = {
        center: [composedShipBoundsCenter.x, composedShipBoundsCenter.y, composedShipBoundsCenter.z],
        size: [
          composedShipBoundsBox.max.x - composedShipBoundsBox.min.x,
          composedShipBoundsBox.max.y - composedShipBoundsBox.min.y,
          composedShipBoundsBox.max.z - composedShipBoundsBox.min.z,
        ],
      };
    }
  }
  const result = {
    root,
    flightRootTemplateKey: templateKey,
    authoredParts: authoredPartList,
    authoredSlots: authoredSlotMap,
    fallbackParts,
    wholeShip,
    packagePoolAdmissions: [...bindings.packagePoolAdmissions],
    packagePoolReleases: bindings.packagePoolReleases,
    ownerLocalObjects: [...ownerLocalObjects],
    ownerLocalGeometries: [...ownerLocalGeometries],
    ownerLocalMaterials: [...ownerLocalMaterials],
    renderPackageInstances,
  };
  if (canCacheFlightRootTemplate(result)) {
    storeFlightRootTemplate(templateKey, yield* createFlightRootTemplateEntrySteps({
      root,
      bindings,
      authoredHullLevels,
      wholeShip,
      loadoutFingerprint,
      authoredParts: authoredPartList,
      authoredSlots: authoredSlotMap,
    }));
  }
  poolSwarmRetroHardware(result, entity, scene, ownerBoundary);
  if (composeTrace) composeTrace.root = null;
  return result;
}

function poolSwarmRetroHardware(ship, entity, scene, owner) {
  if (!scene?.isScene || owner?.userData?.kind !== 'ship' || entity.team !== 1
    || !entity.data?.swarmCharacter || authoredRuntimeState(scene)?.run?.kind !== 'survival') return;
  const retros = ship.root.userData.hull?.getObjectByName('Retro_Bow_Assembly');
  if (!retros) return;

  // Pool the live instance after template capture, including on template hits. Each
  // proxy stays under its gimbal. The independently heated throat and iris stay direct.
  const admissions = new Set(ship.packagePoolAdmissions);
  const localMaterials = new Set(ship.ownerLocalMaterials);
  const idleHotItems = [];
  const idleHotReleases = owner.userData.retroIdleHotPoolReleases || (owner.userData.retroIdleHotPoolReleases = new Set());
  retros.traverse((object) => {
    const hwMat = sharedRetroHardwareMaterial(object);
    if (hwMat) {
      localMaterials.add(object.material);
      object.material = hwMat;
      try {
        admitRenderPackageShipPoolCandidate(scene, owner, object, object.geometry, object.material,
          object.name, admissions, ship.packagePoolReleases);
      } catch (error) {
        dedupWarn('partsLibrary:retro-pool', '[partsLibrary] retro hardware remains on its direct draw', error);
      }
      return;
    }
    const idleMat = sharedRetroIdleHotMaterial(object);
    if (!idleMat) return;
    const privateMat = object.material;
    localMaterials.add(privateMat);
    object.userData = {
      ...(object.userData || {}),
      sfPrivateRetroMat: privateMat,
      sfIdleHotRetroMat: idleMat,
    };
    idleHotItems.push({ object, idleMat, privateMat });
    object.material = idleMat;
    try {
      admitRenderPackageShipPoolCandidate(scene, owner, object, object.geometry, idleMat,
        object.name, admissions, idleHotReleases);
    } catch (error) {
      dedupWarn('partsLibrary:retro-pool', '[partsLibrary] retro idle hot mesh remains on its direct draw', error);
    }
  });
  if (idleHotItems.length > 0) {
    owner.userData.retroIdleHotItems = idleHotItems;
    owner.userData.retroIdleHotPooled = true;
  }
  ship.packagePoolAdmissions = [...admissions];
  ship.ownerLocalMaterials = [...localMaterials];
}

/** Toggle hostile retro throat/iris idle-material pooling live for in-run A/B measurement. */
export function syncHostileRetroIdleHotPool(scene, owner, wantOn) {
  const items = owner && owner.userData && owner.userData.retroIdleHotItems;
  if (!scene?.isScene || !Array.isArray(items) || items.length === 0) return false;
  const on = Boolean(wantOn);
  if (Boolean(owner.userData.retroIdleHotPooled) === on) return false;
  const releases = owner.userData.retroIdleHotPoolReleases || (owner.userData.retroIdleHotPoolReleases = new Set());
  const state = sceneState(scene);
  if (!on) {
    for (const release of [...releases]) {
      try { release(); } catch (_) { /* best effort */ }
    }
    releases.clear();
    for (const { object, privateMat } of items) {
      if (object.userData?.spacefacePackagePoolCandidate && state) {
        for (const [key, candidate] of state.packageCandidates) {
          if (candidate.object === object) state.packageCandidates.delete(key);
        }
      }
      restoreDirectPackageMesh(object, false);
      if (privateMat) object.material = privateMat;
    }
    owner.userData.retroIdleHotPooled = false;
    return true;
  }
  for (const { object, idleMat } of items) {
    if (!object.geometry || !idleMat) continue;
    object.material = idleMat;
    try {
      admitRenderPackageShipPoolCandidate(scene, owner, object, object.geometry, idleMat,
        object.name || 'Retro_Idle', null, releases);
    } catch (_) { /* remain direct */ }
  }
  owner.userData.retroIdleHotPooled = true;
  return true;
}

// COLD HULKS DRAW AS ONE INSTANCED SET PER LEAF. A Swarm kill leaves a hulk of its hull (the arena
// keeps up to 40) and each one drew every leaf directly: ten wasp hulks were 140 draws. Once a hulk's
// ember is spent its leaves sit on the cold dead materials every spent hulk of that hull shares
// (visualFactory.js settleColdHulk), so a leaf's (geometry, material) repeats across hulks exactly
// like a ship hull's leaves do: each rigid opaque leaf joins the same cross-owner instance pool the
// ships use, one instanced draw per leaf for every cold hulk of a hull. The proxy stays in the
// hulk's graph (picking, bounds, visibility, teardown release are unchanged); the pool reads its
// world matrix each frame, so a hulk thrown on the Line moves in its instance too.
// ?rfx=-hulkPool keeps cold hulks on direct draws.
export function poolColdHulkLeaves(scene, root) {
  if (!scene?.isScene || !root || typeof root.traverse !== 'function') return 0;
  const leaves = [];
  root.traverse((object) => {
    const material = object && object.isMesh ? object.material : null;
    if (!material || Array.isArray(material) || material.userData?.spacefaceSharedAsset !== true) return;
    if (object.userData?.spacefaceInstanceProxy || object.userData?.spacefacePackagePoolCandidate) return;
    if (!isRigidOpaqueBatchableSurface(object, object.userData?.spacefaceTags || {}, RIGID_MOTION_POOL_OPTIONS)) return;
    if (object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
      || object.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return;
    leaves.push(object);
  });
  let pooled = 0;
  const label = String(root.userData?.assetId || 'ColdHulk');
  for (const object of leaves) {
    try {
      admitRenderPackageShipPoolCandidate(scene, root, object, object.geometry, object.material,
        `${label}_${object.name || 'Mesh'}`, null, null);
      pooled++;
    } catch (error) {
      dedupWarn('partsLibrary:cold-hulk-pool', '[partsLibrary] cold hulk leaf remains on its direct draw', error);
    }
  }
  root.userData.coldHulkPooled = pooled > 0;
  return pooled;
}

/** Undo poolColdHulkLeaves (in-run on/off measurement): every leaf back on its own direct draw. */
export function unpoolColdHulkLeaves(scene, root) {
  if (!root || root.userData?.coldHulkPooled !== true) return false;
  try { releaseOwnerInstances(root); } catch (_) { /* release is best effort; leaves are restored below */ }
  const state = scene?.isScene ? sceneState(scene) : null;
  root.traverse((object) => {
    const data = object && object.userData;
    if (!data) return;
    if (data.spacefacePackagePoolCandidate && state) {
      for (const [key, candidate] of state.packageCandidates) {
        if (candidate.object === object) state.packageCandidates.delete(key);
      }
    }
    if (data.spacefaceInstanceProxy || data.spacefacePackagePoolCandidate || data.spacefaceInstancePoolKey != null) {
      restoreDirectPackageMesh(object, false);
    }
  });
  root.userData.coldHulkPooled = false;
  return true;
}

/**
 * Pool merged ship stand-in meshes across all pending ships of the same hull record.
 * Uses marker-scoped releases so unpooling or
 * authored commit releases only the stand-in slots without touching authored ship slots on owner.
 */
export function poolStandInLeaves(scene, owner, marker) {
  if (!scene?.isScene || !owner || !marker || marker.userData?.standInPooled === true) return 0;
  const mergedGroup = marker.userData?.standInMergedGroup;
  if (!mergedGroup || !Array.isArray(mergedGroup.children) || mergedGroup.children.length === 0) return 0;
  const poolReleases = marker.userData.standInPoolReleases || (marker.userData.standInPoolReleases = new Set());
  const assetLabel = String(marker.userData.standInAssetId || 'Ship').replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 48);
  let pooled = 0;
  for (let i = 0; i < mergedGroup.children.length; i++) {
    const mesh = mergedGroup.children[i];
    const material = mesh && mesh.isMesh ? mesh.material : null;
    if (!material || Array.isArray(material) || !mesh.geometry) continue;
    if (mesh.userData?.spacefaceInstanceProxy || mesh.userData?.spacefacePackagePoolCandidate) continue;
    try {
      admitRenderPackageShipPoolCandidate(
        scene,
        owner,
        mesh,
        mesh.geometry,
        material,
        `StandIn_${assetLabel}_${i}`,
        null,
        poolReleases,
      );
      pooled++;
    } catch (error) {
      dedupWarn('partsLibrary:standin-pool', '[partsLibrary] stand-in leaf remains on its direct draw', error);
    }
  }
  if (pooled > 0) {
    marker.userData.standInPooled = true;
    const substrate = marker.parent;
    if (substrate && substrate.userData && marker.userData.standInReleaseHooked !== true) {
      marker.userData.standInReleaseHooked = true;
      const prevRelease = substrate.userData.admissionStandInRelease;
      substrate.userData.admissionStandInRelease = () => {
        unpoolStandInLeaves(scene, owner, marker);
        if (typeof prevRelease === 'function') prevRelease();
      };
    }
  }
  return pooled;
}

/** Undo poolStandInLeaves: release only this stand-in's pool slots and restore its direct meshes. */
export function unpoolStandInLeaves(scene, owner, marker) {
  if (!marker || marker.userData?.standInPooled !== true) return false;
  const poolReleases = marker.userData.standInPoolReleases;
  if (poolReleases instanceof Set) {
    for (const release of [...poolReleases]) {
      try { release(); } catch (_) { /* best effort */ }
    }
    poolReleases.clear();
  }
  const state = scene?.isScene ? sceneState(scene) : null;
  const mergedGroup = marker.userData.standInMergedGroup;
  if (mergedGroup && typeof mergedGroup.traverse === 'function') {
    mergedGroup.traverse((object) => {
      const data = object && object.userData;
      if (!data) return;
      if (data.spacefacePackagePoolCandidate && state) {
        for (const [key, candidate] of state.packageCandidates) {
          if (candidate.object === object) state.packageCandidates.delete(key);
        }
      }
      if (data.spacefaceInstanceProxy || data.spacefacePackagePoolCandidate || data.spacefaceInstancePoolKey != null) {
        restoreDirectPackageMesh(object, false);
      }
    });
  }
  marker.userData.standInPooled = false;
  return true;
}

/**
 * Pool repeated static PlaceProp meshes (rocks, monoliths, arena furniture) and BroodRemain debris
 * meshes across identical owners in the scene.
 */
export function poolStaticPropLeaves(scene, boundary) {
  if (!scene?.isScene || !boundary || boundary.userData?.staticPropPooled === true) return 0;
  const isBroodRemain = typeof boundary.userData?.broodRemainKind === 'string' && boundary.userData.broodRemainKind.length > 0;
  if (!isBroodRemain && boundary.userData?.authoredAssetState !== 'authored') return 0;
  const joinSilicatePool = boundary.userData?.foundrySilicateOverflowPool === true;
  if (joinSilicatePool) {
    const render = authoredRuntimeState(scene)?.render;
    if (render?.scene !== scene || !render.renderer
        || render.renderer.getContext?.()?.isContextLost?.() !== false
        || Number(boundary.userData.powerPlowRim) > 0) return 0;
  }
  const eligibleRoots = [];
  if (isBroodRemain) {
    eligibleRoots.push(boundary);
  } else {
    for (const child of boundary.children || []) {
      if (child && child.visible !== false && child.userData?.staticPropPoolEligible === true) {
        eligibleRoots.push(child);
      }
    }
  }
  if (eligibleRoots.length === 0) return 0;
  const poolReleases = boundary.userData.staticPropPoolReleases || (boundary.userData.staticPropPoolReleases = new Set());
  const handback = joinSilicatePool ? () => unpoolStaticPropLeaves(scene, boundary) : null;
  let pooled = 0;
  for (const propRoot of eligibleRoots) {
    const labelPrefix = String(
      isBroodRemain ? `BroodRemain_${boundary.userData.broodRemainKind}` : (propRoot.userData.placeId || 'StaticProp'),
    ).replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 48);
    const leaves = [];
    propRoot.traverse((object) => {
      const material = object && object.isMesh ? object.material : null;
      if (!material || Array.isArray(material) || !object.geometry) return;
      if (material.transparent || material.depthWrite === false || material.transmission > 0) return;
      if (object.userData?.spacefaceInstanceProxy || object.userData?.spacefacePackagePoolCandidate) return;
      if (object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
        || object.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return;
      leaves.push(object);
    });
    for (let i = 0; i < leaves.length; i++) {
      const object = leaves[i];
      const admittedChunk = joinSilicatePool ? findAdmittedSilicateChunk(scene, boundary, object) : null;
      if (joinSilicatePool && !admittedChunk) continue;
      try {
        const admitted = admitRenderPackageShipPoolCandidate(
          scene,
          boundary,
          object,
          object.geometry,
          object.material,
          `PlaceProp_${labelPrefix}_${i}`,
          null,
          poolReleases,
          admittedChunk,
        );
        if (!admitted) continue;
        if (handback) {
          bindPlowRimDrawHandback(object, handback);
          registerScopedPoolRelease(boundary, () => unbindPlowRimDrawHandback(object, handback), poolReleases);
        }
        pooled++;
      } catch (error) {
        dedupWarn('partsLibrary:static-prop-pool', '[partsLibrary] static prop leaf remains on its direct draw', error);
      }
    }
  }
  boundary.userData.staticPropPooled = pooled > 0;
  if (joinSilicatePool && pooled > 0) boundary.userData.staticPropPoolChecked = true;
  return pooled;
}

function findAdmittedSilicateChunk(scene, boundary, object) {
  const { geometry, material } = object;
  if (!visibleProxyChainReachesOwner(object, boundary) || object.isInstancedMesh || object.isSkinnedMesh
      || object.customDepthMaterial || object.morphTargetInfluences || material.displacementMap
      || Number(object.userData.powerPlowRim) > 0
      || !hasAttestedIllustratedPlowRimHook(material)
      || object.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow
      || object.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow) return null;
  const pool = sceneStates.get(scene)?.pools.get(instancePoolKey(geometry, material));
  if (!pool || pool.retirementPending || pool.geometry !== geometry || pool.material !== material) return null;
  return pool.chunks.find((chunk) => {
    const mesh = chunk.mesh;
    return !chunk.retired && !chunk.packageAdmission && mesh.parent === scene && mesh.visible && mesh.count > 0
      && mesh.userData.sfAdmittedOnce === true && mesh.userData.pipelinesPending !== true
      && mesh.userData.geometryPending !== true && (chunk.free.length > 0 || chunk.next < INSTANCE_CHUNK_SIZE)
      && mesh.geometry === geometry && mesh.material === material
      && mesh.layers.mask === object.layers.mask && mesh.castShadow === object.castShadow
      && mesh.receiveShadow === object.receiveShadow;
  }) ?? null;
}

/** Undo poolStaticPropLeaves (in-run on/off measurement): restore direct meshes on this prop boundary. */
export function unpoolStaticPropLeaves(scene, boundary) {
  if (!boundary || boundary.userData?.staticPropPooled !== true) return false;
  const poolReleases = boundary.userData.staticPropPoolReleases;
  if (poolReleases instanceof Set) {
    for (const release of [...poolReleases]) {
      try { release(); } catch (_) { /* best effort */ }
    }
    poolReleases.clear();
  }
  const state = scene?.isScene ? sceneState(scene) : null;
  const isBroodRemain = typeof boundary.userData?.broodRemainKind === 'string' && boundary.userData.broodRemainKind.length > 0;
  const roots = isBroodRemain
    ? [boundary]
    : (boundary.children || []).filter((child) => child && child.userData?.staticPropPoolEligible === true);
  for (const child of roots) {
    child.traverse((object) => {
      const data = object && object.userData;
      if (!data) return;
      if (data.spacefacePackagePoolCandidate && state) {
        for (const [key, candidate] of state.packageCandidates) {
          if (candidate.object === object) state.packageCandidates.delete(key);
        }
      }
      if (data.spacefaceInstanceProxy || data.spacefacePackagePoolCandidate || data.spacefaceInstancePoolKey != null) {
        restoreDirectPackageMesh(object, false);
      }
    });
  }
  boundary.userData.staticPropPooled = false;
  return true;
}

function finishComposedShip(authored, entity) {
  if (!authored?.wholeShip || entity.data?.silhouette !== 'detonator_dart') return authored;
  const root = authored.root;
  const hull = root.userData.hull;
  const dorsal = hullLocalPositionForSocket(hull, 'SOCKET_Utility_Dorsal');
  if (!dorsal) return authored;

  // The fuse belongs to this hull life. Stock/template clones keep the shared
  // hull art and each admitted LOD receives its own finished lamp.
  const fuse = createDetonatorDartFuse(0.14);
  fuse.root.position.set(dorsal[0], dorsal[1] + 0.035, dorsal[2]);
  hull.add(fuse.root);
  authored.ownerLocalMaterials.push(fuse.material);
  const updateMotion = root.userData.updateAuthoredMotion;
  root.userData.updateAuthoredMotion = (live, now, a11y, state) => {
    updateMotion?.(live, now, a11y, state);
    fuse.update(live, now, a11y, state);
  };
  return authored;
}

export function buildComposedShip(entity, library, scene, ownerBoundary, options = {}) {
  const steps = composedShipSteps(entity, library, scene, ownerBoundary, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return finishComposedShip(step.value, entity);
}

// Synchronous composition runs uninterruptibly for every authored part a kit carries â€” a
// heavy multi-part ship (hull + cockpit + engines + fins + mounts + fitted modules) is one
// ms-scale block inside the frame that asked for it. This driver walks the same steps under
// a per-slice budget: yields are no-ops while a slice stays inside the budget, so a light
// ship still composes in a single pass, while a heavy one spreads part instantiation across
// a few frames instead of one hitch. The yield point is rAF-paced (never a bare timer â€” see
// scheduleUpgradeFrame) and the root is not published until commit, so a mid-compose frame
// can never present a partially assembled ship.
// Yield thresholds for the async driver (per rAF frame, not per step): ambient warms pace at
// half a 60 fps frame; admissions already on the readable glass pace at ~3/4 of one. The
// earlier 4 ms threshold burned a whole frame per slice â€” ~24% utilization, ~5-10Ã— longer
// pending-visible windows â€” so the budget is per-frame, not per-4 ms.
const COMPOSE_FRAME_MS = 8;
const COMPOSE_FRAME_MS_URGENT = 12;

function composeYield() {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      // rAF wins under real frames; a starved rAF (hidden/occluded tab) converges
      // the slice cadence on the timer instead of parking the compose mid-build.
      // Both arms dispatch the resume at background priority â€” a timer-priority
      // continuation races the compositor beat and lands the next leg inside the
      // present it was meant to escape (the yieldToNextPresent contract).
      let fired = false;
      let timer = null;
      let frame = null;
      const fire = () => {
        if (fired) return;
        fired = true;
        if (timer !== null) clearTimeout(timer);
        if (frame !== null && typeof globalThis.cancelAnimationFrame === 'function') {
          globalThis.cancelAnimationFrame(frame);
        }
        postTaskAtBackgroundPriorityBounded(resolve);
      };
      frame = globalThis.requestAnimationFrame(fire);
      if (!fired) timer = setTimeout(fire, 48);
    });
  }
  return Promise.resolve();
}

async function releaseComposedPoolRegistrations(releases) {
  if (!(releases instanceof Set) || !releases.size) return;
  const results = await Promise.allSettled([...releases].map(release => Promise.resolve().then(release)));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw new AggregateError(errors, 'Composed pool cleanup failed');
}

async function buildComposedShipAsync(entity, library, scene, ownerBoundary, options = {}, prepared = null) {
  // The trace carries the partially built root back out if the run is early-returned so the
  // driver can dispose it â€” the generator itself stays untouched by the abort (the sync driver
  // composes without a trace and keeps its single-pass semantics bit-identical).
  const composeTrace = { root: null };
  const steps = prepared
    ? bindPreparedFoundryFlightRoot(prepared, entity, scene, ownerBoundary, options, composeTrace)
    : composedShipSteps(entity, library, scene, ownerBoundary, options, composeTrace);
  const now = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now()
  );
  let sliceStarted = now();
  // Per-frame budget: one rAF yield costs a whole frame, so each yield should pack as much
  // compose work as the frame can absorb. 4 ms/yield ran at ~24% frame utilization and
  // stretched the serial admission window ~5-10Ã— (pending ships stay hidden by policy â€” the
  // window IS the pop-in). 8 ms keeps a single compose from bricking a frame while halving
  // admission wall-time; ships whose admission is on the readable glass get 12 ms â€” their
  // pending window is directly user-visible. Ambient warms keep the conservative floor. Read
  // live per slice so a mid-compose admission join boosts the remaining tail immediately.
  const frameBudgetMs = () => (options.admissionVisible === true || options.admissionDeadline === true)
    ? COMPOSE_FRAME_MS_URGENT : COMPOSE_FRAME_MS;
  try {
  const finFile = prepared ? null : authoredPreloadPlanForEntity(entity, options).fin?.[0];
  const finRecords = library.get('fin') || [];
  const finSeed = hashString(`${entity.id}|${entity.data && entity.data.defId}|${entity.factionId || ''}`);
  const finRecord = finFile && (recordForFile(finRecords, finFile)
    || finRecords[((finSeed ^ hashString('fin')) >>> 0) % finRecords.length]);
  if (oneSidedFinRecord(finRecord)) {
    // A prewarm may already have retired NORMAL/TANGENT/UV. Prepare the shared
    // derivative under its own CPU lease before any stepped instance reads it.
    await waitForAuthoredAdmission(prepareMirroredFinGeometries(
      (finRecord.primitives || []).map(primitive => primitive.geometry),
    ), options);
    assertQueuedAuthoredAdmissionActive(options, 'after-fin-cpu-refill');
    if (staleAuthoredRunVerdict(ownerBoundary, options)
      || entity?.alive === false || (ownerBoundary && !ownerBoundary.parent)) return null;
    sliceStarted = now();
  }
  let step = steps.next();
  while (!step.done) {
    const sliceMs = now() - sliceStarted;
    if (sliceMs >= frameBudgetMs() || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
      // Report the slice's cost before yielding: other frame-paced slicers (the compile drain)
      // read the ledger later this frame and stand down instead of stacking their own budget.
      notePacedFrameSpend(sliceMs);
      recordAdmissionWork(sliceMs, 'compose');
      await composeYield();
      sliceStarted = now();
      // A re-admission, stall-abort, owner death, or boundary detach that lands mid-compose
      // must not keep burning slices (and then the full GPU prepare) on a ship the commit gate
      // would only dispose at the end. Same verdicts commitAuthoredBoundary re-runs after
      // compose â€” checked here per-slice so the abandoned run exits before its next slice.
      if (staleAuthoredRunVerdict(ownerBoundary, options)
        || (entity && entity.alive === false)
        || (ownerBoundary && !ownerBoundary.parent)) {
        try { steps.return(undefined); } catch { /* generator teardown is best-effort */ }
        if (composeTrace.root) {
          // Admissions can include other boundaries: release only this partial composition.
          await releaseComposedPoolRegistrations(composeTrace.bindings?.packagePoolReleases);
          const partial = composeTrace.root;
          for (let preScan = disposeAbortPartialPreScanSteps(partial); ;) {
            if (preScan.next().done) break;
            await composeYield();
          }
          // The compose-aborted partial rides the paced detached-teardown
          // queue like its sibling abort legs â€” sync traverse stays the
          // no-queue fallback.
          try {
            const partialState = options.state || (options.renderer && options.renderer.state) || null;
            if (!queuePacedDetachedTeardown(partial, disposeDetachedObjectSteps(partial, partialState))) {
              disposeDetachedObject(partial, partialState);
            }
          } catch { /* partial-root disposal is best-effort */ }
          composeTrace.root = null;
        }
        return null;
      }
    }
    step = steps.next();
  }
  const finalSliceMs = now() - sliceStarted;
  notePacedFrameSpend(finalSliceMs);
  recordAdmissionWork(finalSliceMs, 'compose');
  return finishComposedShip(step.value, entity);
  } catch (error) {
    let cleanupError = null;
    try { await releaseComposedPoolRegistrations(composeTrace.bindings?.packagePoolReleases); }
    catch (cause) { cleanupError = cause; }
    if (composeTrace.root) {
      const partial = composeTrace.root;
      for (let preScan = disposeAbortPartialPreScanSteps(partial); ;) {
        if (preScan.next().done) break;
        await composeYield();
      }
      const partialState = options.state || (options.renderer && options.renderer.state) || null;
      if (!queuePacedDetachedTeardown(partial, disposeDetachedObjectSteps(partial, partialState))) {
        disposeDetachedObject(partial, partialState);
      }
      composeTrace.root = null;
    }
    if (cleanupError) throw new AggregateError([error, cleanupError], 'Composed ship failed and pool cleanup failed');
    throw error;
  }
}

// Async driver for the place/capsule build Steps twins â€” same contract as
// buildComposedShipAsync: pace at the compose frame budgets, check the stale
// verdict per slice so a re-admission/owner death exits before the next leg
// burns GPU work, and dispose the partial buildTrace.root on abort so a
// cancelled run never leaks instances/static-batch geometry.
async function driveAuthoredBuildStepsAsync(steps, buildTrace, entity, ownerBoundary, options = {}) {
  const now = () => (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now()
  );
  let sliceStarted = now();
  const frameBudgetMs = () => (options.admissionVisible === true || options.admissionDeadline === true)
    ? COMPOSE_FRAME_MS_URGENT : COMPOSE_FRAME_MS;
  let step = steps.next();
  while (!step.done) {
    const sliceMs = now() - sliceStarted;
    if (sliceMs >= frameBudgetMs() || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) {
      notePacedFrameSpend(sliceMs);
      await composeYield();
      sliceStarted = now();
      if (staleAuthoredRunVerdict(ownerBoundary, options)
        || (entity && entity.alive === false)
        || (ownerBoundary && !ownerBoundary.parent)) {
        try { steps.return(undefined); } catch { /* generator teardown is best-effort */ }
        if (buildTrace && buildTrace.root) {
          const partial = buildTrace.root;
          // Package release can clear its child graph. Collect and retire the place/capsule
          // resources before invoking it, using the same deduplicated ownership policy as
          // a completed stale build; an early destructive pre-scan loses those children.
          try {
            const partialState = options.state || (options.renderer && options.renderer.state) || null;
            if (!queuePacedDetachedTeardown(partial, detachedFallbackTeardownThenClearSteps(partial, partialState))) {
              disposeDetachedPlaceFallback(partial, partialState);
              partial.clear();
            }
          } catch { /* partial-root disposal is best-effort */ }
          buildTrace.root = null;
        }
        return null;
      }
    }
    step = steps.next();
  }
  notePacedFrameSpend(now() - sliceStarted);
  return step.value;
}

// Abort pre-scan shared by the compose/build abort legs â€” the partial's
// package instances and static-batch geometries get their early dispose so a
// cancelled run frees GPU allocations before the paced teardown queue reaches
// the root. Stepped so a fat partial no longer pays one atomic traverse
// inside the abandoning frame.
function* disposeAbortPartialPreScanSteps(partial) {
  const stack = [partial];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    object.castShadow = false;
    releaseStaticBatchGeometryForObject(object);
    const instance = object.userData ? object.userData.renderPackageInstance : null;
    if (instance && typeof instance.dispose === 'function') {
      try { instance.dispose('compose-aborted'); } catch { /* best-effort */ }
    }
    if (object.userData && object.userData.spacefaceStaticBatch === true
      && object.geometry && typeof object.geometry.dispose === 'function'
      && !(object.geometry.userData && object.geometry.userData.spacefaceSharedAsset)) {
      try { object.geometry.dispose(); } catch { /* best-effort */ }
    }
    const children = object.children || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

export function flightRootTemplateKey({
  entity,
  entityPlan,
  palette,
  releaseMode,
  visualSeed,
  selected,
  wholeShip,
  loadoutFingerprint,
}) {
  const data = entity && entity.data || {};
  // Whole-ship bodies skip structural accessories, but the selected engine determines the visible
  // bow retro hardware even when its main bell is baked into the body.
  const consumedSelected = wholeShip
    ? [...selected.entries()].filter(([slot]) => slot === 'hull' || slot === 'engine')
    : [...selected.entries()];
  const selectedSources = consumedSelected
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([slot, record]) => [slot, flightRecordTemplateToken(record)]);
  const consumedEntityPlan = wholeShip
    ? { hull: entityPlan && entityPlan.hull || [] }
    : entityPlan;
  return stableFlightTemplateToken({
    schema: 'spaceface.flightRootTemplate.v4',
    contract: PART_LIBRARY_CONTRACT.version,
    materialAbiVersion: MATERIAL_ABI_VERSION,
    releaseMode: releaseMode === true,
    wholeShip: wholeShip === true,
    visualSeed,
    loadoutFingerprint,
    selectedSources,
    entityPlan: consumedEntityPlan,
    defId: data.defId || null,
    factionId: entity && entity.factionId || null,
    team: entity && entity.team,
    radius: entity && entity.radius,
    swarmDrawScale: swarmCharacterDrawSpec(entity).scale,
    appearance: shipAppearanceSignature(data.appearance, data.defId),
    palette: {
      hull: palette && palette.hull,
      accent: palette && palette.accent,
      dark: palette && palette.dark,
      thruster: palette && palette.thruster,
      finish: palette && palette.finish,
      wear: palette && palette.wear,
      decalId: palette && palette.decalId,
    },
    // Whole-ship bodies also mount fitted weapons/modules on their sockets (PQ-176.04), so the
    // loadout must key the template for every body â€” otherwise a refit reuses a stale composition.
    weapons: weaponMountIdentity(data.weapons),
    fittings: data.fittings || [],
  });
}

function flightVisualSeed(entity, palette) {
  const data = entity && entity.data || {};
  return hashString(stableFlightTemplateToken({
    defId: data.defId || null,
    factionId: entity && entity.factionId || null,
    team: entity && entity.team,
    appearance: shipAppearanceSignature(data.appearance, data.defId),
    palette: {
      hull: palette && palette.hull,
      accent: palette && palette.accent,
      dark: palette && palette.dark,
      thruster: palette && palette.thruster,
      finish: palette && palette.finish,
      wear: palette && palette.wear,
    },
  }));
}

function flightRecordTemplateToken(record) {
  if (!record) return null;
  const packageRecord = record.renderPackage;
  return {
    url: record.url || null,
    assetId: record.assetId || null,
    contentHash: record.contentHash || record.byteHash || null,
    generation: record.generation || record.sourceVersion || record.version || null,
    byteLength: record.byteLength || record.bytes || null,
    bounds: record.bounds || null,
    primitiveCount: Array.isArray(record.primitives) ? record.primitives.length : null,
    markerCount: Array.isArray(record.markers) ? record.markers.length : null,
    package: packageRecord ? {
      assetId: packageRecord.assetId || null,
      contentHash: packageRecord.contentHash || packageRecord.byteHash || null,
      generation: packageRecord.generation || packageRecord.sourceVersion || packageRecord.version || null,
      fingerprint: packageRecord.fingerprint || null,
    } : null,
  };
}

function stableFlightTemplateToken(value, seen = new Set()) {
  if (value == null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'function') return 'null';
  if (seen.has(value)) return '"[cycle]"';
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    result = `[${value.map((item) => stableFlightTemplateToken(item, seen)).join(',')}]`;
  } else {
    result = `{${Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${stableFlightTemplateToken(value[key], seen)}`
    )).join(',')}}`;
  }
  seen.delete(value);
  return result;
}

function canCacheFlightRootTemplate(result) {
  if (!result || !result.root) return false;
  const packageRecipes = collectFlightPackageRecipes(result.root);
  if (packageRecipes.length !== (result.renderPackageInstances || EMPTY_ARRAY).length) return false;
  let safe = true;
  result.root.traverse((object) => {
    if (object.userData?.renderPackageInstance && !object.userData?.spacefaceFlightPackageRecipe) {
      safe = false;
      return;
    }
    if (object.userData?.spacefaceInstanceProxy === true) {
      let packageOwned = false;
      for (let owner = object.parent; owner; owner = owner.parent) {
        if (owner.userData?.spacefaceFlightPackageRecipe) {
          packageOwned = true;
          break;
        }
      }
      if (!packageOwned) safe = false;
    }
  });
  return safe;
}

function createFlightRootTemplateEntry({
  root,
  bindings,
  authoredHullLevels,
  wholeShip,
  loadoutFingerprint,
  authoredParts,
  authoredSlots,
}) {
  const steps = createFlightRootTemplateEntrySteps({
    root, bindings, authoredHullLevels, wholeShip, loadoutFingerprint, authoredParts, authoredSlots,
  });
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Steps twin â€” recipe collect, template sanitize, and package-subtree strip
// each yield at stride boundaries; the userData swap+clone+restore unit stays
// atomic (a yield mid-swap would present the source tree's projected userData).
function* createFlightRootTemplateEntrySteps({
  root,
  bindings,
  authoredHullLevels,
  wholeShip,
  loadoutFingerprint,
  authoredParts,
  authoredSlots,
}) {
  const packageRecipes = yield* collectFlightPackageRecipesSteps(root);
  const templateRoot = yield* createFlightTemplateRootSteps(root);
  let adopted = false;
  try {
    yield* stripFlightPackageTemplateSubtreesSteps(templateRoot, packageRecipes);
    const entry = {
      root: templateRoot,
      hullPath: objectPathFromRoot(root, root.userData && root.userData.hull),
      shieldBubblePath: objectPathFromRoot(root, root.userData && root.userData.shieldBubble),
      safetyCorePath: findObjectPath(root, (object) => object.userData?.spacefaceReadabilityCore === true),
      bindings: captureFlightTemplateBindings(root, bindings),
      authoredHullLevels: [...(authoredHullLevels || EMPTY_ARRAY)],
      authoredParts: [...(authoredParts || EMPTY_ARRAY)],
      authoredSlots: cloneFlightTemplateMetadata(authoredSlots || {}),
      fallbackParts: [...(root.userData?.renderContract?.proceduralFallbackParts || EMPTY_ARRAY)],
      renderContract: cloneFlightTemplateMetadata(root.userData?.renderContract || {}),
      producerManifest: cloneFlightTemplateMetadata(root.userData?.openingSubmissionPackage?.manifest || null),
      packageRecipes,
      retainedGeometryBytes: estimateFlightTemplateGeometryBytes(templateRoot),
      wholeShip: wholeShip === true,
      loadoutFingerprint,
      cacheHeld: true,
      instanceRefs: 0,
      disposed: false,
    };
    adopted = true;
    return entry;
  } finally {
    if (!adopted) releaseStaticBatchGeometryTree(templateRoot);
  }
}

function createFlightTemplateRoot(sourceRoot) {
  const steps = createFlightTemplateRootSteps(sourceRoot);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function* createFlightTemplateRootSteps(sourceRoot) {
  if (!sourceRoot || typeof sourceRoot.clone !== 'function') return null;
  // The source tree keeps its real userData; only the clone reads the projected copy, and callers
  // such as createFlightRootTemplateEntry read source userData.hull right after this returns.
  const sourceUserData = new Map();
  let templateRoot = null;
  try {
    if (typeof sourceRoot.traverse === 'function') {
      sourceRoot.traverse((object) => {
        sourceUserData.set(object, object.userData);
        object.userData = flightTemplateCloneUserData(object.userData);
      });
    }
    templateRoot = sourceRoot.clone(true);
    retainStaticBatchGeometryTree(templateRoot);
  } finally {
    for (const [object, userData] of sourceUserData) object.userData = userData;
  }
  const geometries = new Map();
  const materials = new Map();
  const sanitizeStack = [templateRoot];
  let sanitizeVisited = 0;
  let complete = false;
  try {
    while (sanitizeStack.length) {
      const object = sanitizeStack.pop();
      if ((++sanitizeVisited % 128) === 0) yield;
      if (!object) continue;
      object.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
      object.onAfterRender = THREE.Object3D.prototype.onAfterRender;
      object.userData = sanitizeFlightTemplateUserData(object.userData);
      object.userData.spacefaceFlightTemplatePath = (objectPathFromRoot(templateRoot, object) || []).join('/');
      if (object.geometry) {
        // Fleet-shared bakes (retro packs, bounds proxy, other spacefaceSharedAsset geometry) are
        // immutable and disposal-proofed by construction â€” the template must alias them. Cloning
        // one made every template's instances draw unique buffers, which is exactly the +29s
        // Retro_*/BoundsProxy upload burst the D160 witness measured at wave materialization.
        const shared = object.geometry.userData
          && (object.geometry.userData.spacefaceSharedAsset === true
            || object.geometry.userData.spacefaceSharedFallback === true);
        if (shared) {
          geometries.set(object.geometry, object.geometry);
        } else {
          let geometry = geometries.get(object.geometry);
          if (!geometry) {
            geometry = typeof object.geometry.clone === 'function' ? object.geometry.clone() : object.geometry;
            geometry.userData = {
              ...(geometry.userData || {}),
              spacefaceFlightTemplateGeometry: true,
              spacefaceSharedAsset: true,
            };
            geometries.set(object.geometry, geometry);
          }
          object.geometry = geometry;
        }
      }
      if (object.material) object.material = cloneFlightTemplateMaterials(object.material, materials);
      const kids = object.children || EMPTY_ARRAY;
      for (let i = kids.length - 1; i >= 0; i--) sanitizeStack.push(kids[i]);
    }
    clearFlightTemplateDynamicUserData(templateRoot);
    complete = true;
    return templateRoot;
  } finally {
    if (!complete) {
      releaseStaticBatchGeometryTree(templateRoot);
      for (const material of materials.values()) material.dispose?.();
      templateRoot?.clear?.();
    }
  }
}

function cloneFlightTemplateMaterials(material, materials) {
  if (Array.isArray(material)) return material.map((entry) => cloneFlightTemplateMaterials(entry, materials));
  if (!material || typeof material.clone !== 'function') return material;
  let cloned = materials.get(material);
  if (!cloned) {
    cloned = cloneMaterialPreservingShaderHooks(material);
    cloned.userData = {
      ...(cloned.userData || {}),
      spacefaceFlightTemplateMaterial: true,
      spacefaceSharedAsset: false,
    };
    materials.set(material, cloned);
  }
  return cloned;
}

function cloneFlightInstanceMaterials(material, materials) {
  if (Array.isArray(material)) return material.map((entry) => cloneFlightInstanceMaterials(entry, materials));
  if (!material || typeof material.clone !== 'function') return material;
  let cloned = materials.get(material);
  if (!cloned) {
    cloned = cloneMaterialPreservingShaderHooks(material);
    cloned.userData = {
      ...(cloned.userData || {}),
      spacefaceFlightTemplateInstanceMaterial: true,
      spacefaceSharedAsset: false,
    };
    materials.set(material, cloned);
  }
  return cloned;
}

function sanitizeFlightTemplateUserData(userData) {
  const next = { ...(userData || {}) };
  delete next.spacefaceDrivePose;
  delete next.renderPackageInstance;
  for (const [key, value] of Object.entries(next)) {
    if (typeof value === 'function') delete next[key];
  }
  return next;
}

// three.js deep-copies userData inside Object3D.copy with JSON.parse(JSON.stringify(...)), so any
// THREE object parked on userData drags its whole material/texture graph through Texture.toJSON and
// serializeImage. Every key that costs anything to serialize here is deleted again by the sanitize
// and clear passes a few lines later, so the serialization is pure waste: project the source
// userData down to what survives those passes before the clone reads it.
const FLIGHT_TEMPLATE_THREE_VALUE_FLAGS = Object.freeze([
  'isObject3D',
  'isMaterial',
  'isTexture',
  'isSource',
  'isBufferGeometry',
  'isRenderTarget',
]);
const FLIGHT_TEMPLATE_DROP = Symbol('flightTemplateDrop');

function scrubFlightTemplateCloneValue(value, stack) {
  if (typeof value === 'function') return FLIGHT_TEMPLATE_DROP;
  if (!value || typeof value !== 'object') return value;
  if (FLIGHT_TEMPLATE_THREE_VALUE_FLAGS.some((flag) => value[flag] === true)) return FLIGHT_TEMPLATE_DROP;
  // A cycle already throws inside JSON.stringify; hand the value back so that stays true.
  if (stack.has(value)) return value;
  const prototype = Object.getPrototypeOf(value);
  const plain = Array.isArray(value) || prototype === Object.prototype || prototype === null;
  if (!plain) return value;
  stack.add(value);
  try {
    let changed = false;
    if (Array.isArray(value)) {
      const next = [];
      for (const entry of value) {
        const scrubbed = scrubFlightTemplateCloneValue(entry, stack);
        if (scrubbed === FLIGHT_TEMPLATE_DROP) { changed = true; continue; }
        if (scrubbed !== entry) changed = true;
        next.push(scrubbed);
      }
      return changed ? next : value;
    }
    const next = {};
    for (const [key, entry] of Object.entries(value)) {
      const scrubbed = scrubFlightTemplateCloneValue(entry, stack);
      if (scrubbed === FLIGHT_TEMPLATE_DROP) { changed = true; continue; }
      if (scrubbed !== entry) changed = true;
      next[key] = scrubbed;
    }
    return changed ? next : value;
  } finally {
    stack.delete(value);
  }
}

function flightTemplateCloneUserData(userData) {
  const projected = dropFlightTemplateDynamicUserData(sanitizeFlightTemplateUserData(userData));
  const scrubbed = scrubFlightTemplateCloneValue(projected, new Set());
  return scrubbed === FLIGHT_TEMPLATE_DROP ? {} : scrubbed;
}

function collectFlightPackageRecipes(root) {
  const steps = collectFlightPackageRecipesSteps(root);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Steps twin â€” one atomic O(subtree) collect per template mint paced at
// stride boundaries; per-recipe subtree walks stay atomic per package.
function* collectFlightPackageRecipesSteps(root) {
  const recipes = [];
  if (!root?.traverse) return recipes;
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if ((++visited % 128) === 0) yield;
    const kids = object && object.children || EMPTY_ARRAY;
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    const recipe = object && object.userData && object.userData.spacefaceFlightPackageRecipe;
    if (!object || !object.userData?.renderPackageInstance || !recipe) continue;
    const objectPaths = [];
    object.traverse((child) => {
      const sourcePath = objectPathFromRoot(root, child);
      const relativePath = objectPathFromRoot(object, child);
      if (sourcePath && relativePath) objectPaths.push({ sourcePath, relativePath });
    });
    recipes.push({
      ...cloneFlightTemplateMetadata(recipe),
      sourcePath: objectPathFromRoot(root, object),
      parentPath: objectPathFromRoot(root, object.parent),
      objectPaths,
    });
  }
  return recipes;
}

function stripFlightPackageTemplateSubtrees(root, recipes) {
  const steps = stripFlightPackageTemplateSubtreesSteps(root, recipes);
  let step = steps.next();
  while (!step.done) step = steps.next();
}

function* stripFlightPackageTemplateSubtreesSteps(root, recipes) {
  const detached = [];
  for (const recipe of recipes || EMPTY_ARRAY) {
    const partRoot = findFlightTemplateObject(root, recipe.sourcePath);
    if (partRoot) {
      partRoot.removeFromParent();
      releaseStaticBatchGeometryTree(partRoot);
      detached.push(partRoot);
    }
  }
  if (!detached.length) return;

  // createFlightTemplateRoot owns cloned geometry/materials. A package subtree is intentionally
  // rebuilt through its render-package API on a hit, so its detached clone resources must be
  // released here rather than left unreachable behind the cache entry. Never dispose an identity
  // still used by the retained template graph (a source GLB may legally share geometry).
  const retainedGeometries = new Set();
  const retainedMaterials = new Set();
  const retainedStack = [root];
  let visited = 0;
  while (retainedStack.length) {
    const object = retainedStack.pop();
    if ((++visited % 128) === 0) yield;
    if (!object) continue;
    if (object.geometry) retainedGeometries.add(object.geometry);
    const materials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material])
      : EMPTY_ARRAY;
    for (const material of materials) if (material) retainedMaterials.add(material);
    const kids = object.children || EMPTY_ARRAY;
    for (let i = kids.length - 1; i >= 0; i--) retainedStack.push(kids[i]);
  }
  const disposedGeometries = new Set();
  const disposedMaterials = new Set();
  for (const detachedRoot of detached) {
    const detachedStack = [detachedRoot];
    while (detachedStack.length) {
      const object = detachedStack.pop();
      if ((++visited % 128) === 0) yield;
      if (!object) continue;
      object.castShadow = false;
      const geometry = object.geometry;
      if (geometry && !isManagedStaticBatchGeometry(geometry)
        && !retainedGeometries.has(geometry) && !disposedGeometries.has(geometry)) {
        disposedGeometries.add(geometry);
        try { geometry.dispose?.(); } catch (_) { /* cache construction remains fail-closed */ }
      }
      const materials = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : EMPTY_ARRAY;
      for (const material of materials) {
        if (!material || retainedMaterials.has(material) || disposedMaterials.has(material)) continue;
        disposedMaterials.add(material);
        try { material.dispose?.(); } catch (_) { /* cache construction remains fail-closed */ }
      }
      const kids = object.children || EMPTY_ARRAY;
      for (let i = kids.length - 1; i >= 0; i--) detachedStack.push(kids[i]);
    }
    detachedRoot.clear?.();
  }
}

function dropFlightTemplateDynamicUserData(data) {
  delete data.updateLod;
  delete data.updateDriveState;
  delete data.updateDamageState;
  delete data.damageParts;
  delete data.damageState;
  delete data.hullFrac;
  delete data.lod;
  delete data.hull;
  delete data.shieldBubble;
  delete data.openingSubmissionPackage;
  // Per-root shadow + depth bookkeeping describes the SOURCE subtree â€” a clone
  // carrying its stamps reads certified-current on casts the source's arm
  // proved, so its genuinely-unstaged variants link inside presented frames.
  delete data.__spacefaceShadowCasterPolicyV1;
  delete data.__spacefaceDepthStageSelfDirty;
  delete data.sfDepthUndrawableCycles;
  delete data.sfDepthMark;
  delete data.shadowMeshNotes;
  // The source entity's identity stamps ride the clone until bind re-stamps
  // them â€” deadline-glass and pooled-identity reads would attribute the
  // instance to the template's owner in the gap.
  delete data.presentationEntityId;
  delete data.sfBoundEntityId;
  delete data.sfStableEntityKey;
  return data;
}

function clearFlightTemplateDynamicUserData(root) {
  if (!root) return;
  root.traverse((object) => {
    object.userData = dropFlightTemplateDynamicUserData(object.userData || {});
  });
}

function instantiateFlightRootTemplate(
  entry,
  entity,
  templateKey,
  loadoutFingerprint,
  assemblySeed,
  library = null,
  scene = null,
  ownerBoundary = null,
  palette = null,
) {
  const steps = instantiateFlightRootTemplateSteps(
    entry, entity, templateKey, loadoutFingerprint, assemblySeed,
    library, scene, ownerBoundary, palette, false,
  );
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Canonical stepped instantiation. The synchronous compatibility wrapper above
// drains it without scheduling; composedShipSteps can suspend between clone,
// package recreation, binding restore, and owner-material census while the root
// remains detached.
function* instantiateFlightRootTemplateSteps(
  entry,
  entity,
  templateKey,
  loadoutFingerprint,
  assemblySeed,
  library = null,
  scene = null,
  ownerBoundary = null,
  palette = null,
  queueAbandonedCleanup = true,
) {
  if (!entry || !entry.root) return null;
  // Retain at the HEAD of the instantiate, not its end: every yield below leaves
  // the entry at instanceRefs === 0 where finalizeFlightRootTemplateIfUnused can
  // dispose the source root out from under the suspended clone (same-key re-store,
  // cache-limit eviction, cached-null removal). The body adopts the retain on a
  // live root; every early-return/abandon path releases it in the finally.
  const releaseFlightTemplate = retainFlightRootTemplate(entry);
  if (!releaseFlightTemplate) return null;
  let adopted = false;
  const partial = { root: null, bindings: null };
  try {
    const root = yield* instantiateFlightRootTemplateBodySteps(
      entry, entity, templateKey, loadoutFingerprint, assemblySeed,
      library, scene, ownerBoundary, palette, releaseFlightTemplate, partial,
    );
    adopted = root != null;
    return root;
  } finally {
    if (!adopted) {
      for (const release of partial.bindings?.packagePoolReleases || EMPTY_ARRAY) {
        try { Promise.resolve(release()).catch(error => console.info('[partsLibrary] template pool cleanup failed', error)); }
        catch (error) { console.info('[partsLibrary] template pool cleanup failed', error); }
      }
      if (partial.root) {
        // The cached path has not returned to composedShipSteps, so no outer
        // compose trace owns this root yet. Retain its template until teardown
        // finishes; borrowed geometry must stay alive during the paced walk.
        const cleanup = (function* () {
          try {
            yield* disposeDetachedObjectSteps(partial.root);
            yield* disposeAbortPartialPreScanSteps(partial.root);
          } finally {
            try { partial.root.clear(); }
            finally { releaseFlightTemplate('flight-template-instantiate-abandoned'); }
          }
        })();
        // The synchronous compatibility path drains abandonment cleanup before
        // returning; only paced callers may queue the remaining slices.
        const cleanupStep = cleanup.next();
        if (!cleanupStep.done) {
          if (queueAbandonedCleanup) queuePacedDetachedTeardown(partial.root, cleanup);
          else {
            let step = cleanupStep;
            while (!step.done) step = cleanup.next();
          }
        }
      } else {
        releaseFlightTemplate('flight-template-instantiate-abandoned');
      }
    }
  }
}

function* instantiateFlightRootTemplateBodySteps(
  entry,
  entity,
  templateKey,
  loadoutFingerprint,
  assemblySeed,
  library = null,
  scene = null,
  ownerBoundary = null,
  palette = null,
  releaseFlightTemplate,
  partial,
) {
  const root = yield* createFlightTemplateRootInstanceSteps(entry.root);
  if (!root) return null;
  partial.root = root;
  clearFlightTemplateDynamicUserData(root);
  const packageBindings = (entry.packageRecipes || EMPTY_ARRAY).length ? createBindings() : null;
  partial.bindings = packageBindings;
  const rootName = `GLTFKit_${entity.data && entity.data.defId || 'ship'}`;
  const assetId = `GLTFKIT_${entity.data && entity.data.defId || 'SHIP'}_${assemblySeed.toString(16)}`;
  root.name = rootName;
  root.userData.kind = 'ship';
  root.userData.assetId = assetId;
  root.userData.loadoutFingerprint = loadoutFingerprint;
  root.userData.renderContract = cloneFlightTemplateMetadata(entry.renderContract || {});
  root.userData.authoredPartsCache = [...(entry.authoredParts || EMPTY_ARRAY)];
  root.userData.authoredSlotsCache = cloneFlightTemplateMetadata(entry.authoredSlots || {});
  root.userData.wholeShip = entry.wholeShip === true;

  if ((entry.packageRecipes || EMPTY_ARRAY).length > 0) {
    if (!library || !scene || !ownerBoundary) return null;
    const packageMutableMaterials = new Map();
    for (const recipe of entry.packageRecipes) {
      // Inter-recipe seam: each recreate mints a package instance and
      // specializes its flat plan inside instantiateRenderPackagePartSteps.
      yield;
      const record = findFlightTemplatePackageRecord(library, recipe);
      const parent = findFlightTemplateObject(root, recipe.parentPath);
      if (!record || !parent) return null;
      const sourceLength = Math.max(Number(record.bounds?.size?.[0]) || 1, 1e-6);
      const placement = {
        position: recipe.position || [0, 0, 0],
        quaternion: new THREE.Quaternion().fromArray(recipe.quaternion || [0, 0, 0, 1]),
        targetLength: sourceLength,
        label: recipe.label || record.assetId || record.url || 'Package',
        mirrorFinZ: recipe.mirrorFinZ === true,
      };
      const partRoot = yield* instantiateRenderPackagePartSteps(
        record, parent, placement, palette || paletteFor(entity), scene, ownerBoundary,
        packageBindings, packageMutableMaterials,
      );
      if (Array.isArray(recipe.scale) && recipe.scale.length === 3) partRoot.scale.fromArray(recipe.scale);
      partRoot.updateMatrix();
      for (const path of recipe.objectPaths || EMPTY_ARRAY) {
        const object = objectAtRootPath(partRoot, path.relativePath);
        if (!object) continue;
        object.userData = {
          ...(object.userData || {}),
          spacefaceFlightTemplatePath: (path.sourcePath || []).join('/'),
        };
        noteFlightTemplateMarker(root, object);
      }
    }
  }
  yield;
  const hull = findFlightTemplateObject(root, entry.hullPath);
  const shieldBubble = findFlightTemplateObject(root, entry.shieldBubblePath);
  const safetyCore = findFlightTemplateObject(root, entry.safetyCorePath);
  const bindings = restoreFlightTemplateBindings(root, entry.bindings, packageBindings);
  if (!hull || !bindings) return null;
  root.userData.hull = hull;
  root.userData.shieldBubble = shieldBubble;
  normalizeWaspDomeGlass(root, entity);

  const primaryDrive = completeDriveBinding(bindings);
  const navLightBase = bindings.navLights.map((mesh) => (
    mesh && mesh.material && Number.isFinite(mesh.material.emissiveIntensity)
      ? mesh.material.emissiveIntensity : 1
  ));
  yield;
  kit.finalizeShip({
    root,
    hull,
    entity: swarmScaledDrawEntity(entity),
    designRadius: 1,
    decals: bindings.decals,
    driveParts: primaryDrive,
    navLightBase,
    damageParts: {
      navLights: bindings.navLights,
      navLightBase,
      driveCore: primaryDrive && primaryDrive.driveCore,
      plume: primaryDrive && primaryDrive.plume,
      secondary: bindings.secondary,
      armor: bindings.armor,
      sensorSlits: bindings.sensorSlits,
    },
  });
  synchronizeSecondaryDrives(primaryDrive, bindings);
  installAuthoredLod(root, bindings, safetyCore, new Set(entry.authoredHullLevels || EMPTY_ARRAY), entry.wholeShip === true);
  root.userData.updateLod('lod0');
  yield* attachAuthoredMotionDriverSteps(root, entity, bindings.authoredMotions);
  if (entry.producerManifest) {
    stampOpeningSubmissionPackage(root, entry.producerManifest, {
      replace: true,
      producer: 'procedural-flight-ship',
      assetId,
    });
  }
  yield* cookFlightProductSteps(root, 'chase', { runtime: true });

  root.userData.releaseAuthoredAssetResidency = (reason = 'flight-template-root-disposed') => (
    releaseFlightTemplate(reason)
  );

  const ownerLocalMaterials = new Set();
  const renderPackageInstances = [];
  // Stepped census â€” same per-node work and pre-order as the sync traverse.
  const censusStack = [root];
  let censusVisited = 0;
  while (censusStack.length > 0) {
    const object = censusStack.pop();
    if (!object) continue;
    if ((++censusVisited % 128) === 0) yield;
    const objectMaterials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material])
      : EMPTY_ARRAY;
    for (const material of objectMaterials) {
      if (material && material.userData?.spacefaceSharedAsset !== true) {
        ownerLocalMaterials.add(material);
      }
    }
    const instance = object.userData?.renderPackageInstance;
    if (instance && typeof instance.dispose === 'function') renderPackageInstances.push(instance);
    const children = object.children;
    if (children) for (let i = children.length - 1; i >= 0; i--) censusStack.push(children[i]);
  }
  return {
    root,
    authoredParts: [...(entry.authoredParts || EMPTY_ARRAY)],
    authoredSlots: cloneFlightTemplateMetadata(entry.authoredSlots || {}),
    fallbackParts: [...(entry.fallbackParts || EMPTY_ARRAY)],
    wholeShip: entry.wholeShip === true,
    packagePoolAdmissions: [...bindings.packagePoolAdmissions],
    packagePoolReleases: bindings.packagePoolReleases,
    ownerLocalObjects: [],
    ownerLocalGeometries: [],
    ownerLocalMaterials: [...ownerLocalMaterials],
    renderPackageInstances,
    fromFlightTemplateCache: true,
    flightRootTemplateKey: templateKey,
    releaseFlightTemplate,
  };
}

function findFlightTemplatePackageRecord(library, recipe) {
  if (!library || typeof library.values !== 'function' || !recipe) return null;
  for (const records of library.values()) {
    for (const record of records || EMPTY_ARRAY) {
      if (!record || record.url !== recipe.url) continue;
      if (!recipe.assetId || record.assetId === recipe.assetId
        || record.renderPackage?.assetId === recipe.assetId) return record;
    }
  }
  return null;
}

function createFlightTemplateRootInstance(templateRoot) {
  const steps = createFlightTemplateRootInstanceSteps(templateRoot);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Canonical stepped implementation â€” the clone itself is one atomic leg (THREE's
// deep clone cannot suspend), while the sanitize/material pass paces per 128 nodes
// through the same explicit-stack pre-order traverse() uses. The synchronous wrapper
// drains this generator, preserving identical userData/material state.
function* createFlightTemplateRootInstanceSteps(templateRoot, sliceEvery = 128) {
  if (!templateRoot || typeof templateRoot.clone !== 'function') return null;
  const root = templateRoot.clone(true);
  retainStaticBatchGeometryTree(root);
  const materials = new Map();
  const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
  const stack = [root];
  let visited = 0;
  let complete = false;
  try {
    while (stack.length > 0) {
      const object = stack.pop();
      if (!object) continue;
      if ((++visited % every) === 0) yield;
      object.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
      object.onAfterRender = THREE.Object3D.prototype.onAfterRender;
      object.userData = sanitizeFlightTemplateUserData(object.userData);
      if (object.material) object.material = cloneFlightInstanceMaterials(object.material, materials);
      const children = object.children;
      if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
    complete = true;
    return root;
  } finally {
    if (!complete) {
      releaseStaticBatchGeometryTree(root);
      for (const material of materials.values()) material.dispose?.();
      root.clear();
    }
  }
}

function captureFlightTemplateBindings(root, bindings) {
  const capture = (objects) => (objects || EMPTY_ARRAY)
    .map((object) => objectPathFromRoot(root, object))
    .filter((path) => path !== null);
  return {
    driveFans: capture(bindings.driveFans),
    driveCores: capture(bindings.driveCores),
    drivePlumes: capture(bindings.drivePlumes),
    navLights: capture(bindings.navLights),
    sensorSlits: capture(bindings.sensorSlits),
    armor: capture(bindings.armor),
    secondary: capture(bindings.secondary),
    decals: capture(bindings.decals),
    lodDynamicDetails: capture(bindings.lodDynamicDetails),
    lod: Object.fromEntries(Object.entries(bindings.lod).map(([key, objects]) => [key, capture(objects)])),
  };
}

function restoreFlightTemplateBindings(root, paths, supplemental = null) {
  if (!paths) return null;
  const restore = (items) => (items || EMPTY_ARRAY).map((path) => findFlightTemplateObject(root, path));
  const bindings = createBindings();
  for (const key of ['driveFans', 'driveCores', 'drivePlumes', 'navLights', 'sensorSlits', 'armor', 'secondary', 'decals', 'lodDynamicDetails']) {
    bindings[key] = restore(paths[key]);
    if (bindings[key].some((object) => !object)) return null;
  }
  for (const key of Object.keys(bindings.lod)) {
    bindings.lod[key] = restore(paths.lod && paths.lod[key]);
    if (bindings.lod[key].some((object) => !object)) return null;
  }
  for (const admission of supplemental?.packagePoolAdmissions || EMPTY_ARRAY) {
    bindings.packagePoolAdmissions.add(admission);
  }
  // A parked candidate can be promoted after composition returns. Share the live set.
  if (supplemental?.packagePoolReleases instanceof Set) {
    bindings.packagePoolReleases = supplemental.packagePoolReleases;
  }
  // Package subtrees recreated for a template instance re-bind their motion controllers into
  // the supplemental set â€” merge them so the ship driver drives the LIVE pivots, not the paths
  // the template serialized.
  for (const controller of supplemental?.authoredMotions || EMPTY_ARRAY) {
    bindings.authoredMotions.push(controller);
  }
  return bindings;
}

function objectPathFromRoot(root, target) {
  if (!root || !target) return null;
  const path = [];
  let object = target;
  while (object && object !== root) {
    const parent = object.parent;
    if (!parent) return null;
    const index = parent.children.indexOf(object);
    if (index < 0) return null;
    path.unshift(index);
    object = parent;
  }
  return object === root ? path : null;
}

function findObjectPath(root, predicate) {
  let found = null;
  root.traverse((object) => {
    if (found === null && predicate(object)) found = objectPathFromRoot(root, object);
  });
  return found;
}

function objectAtRootPath(root, path) {
  if (!root || !Array.isArray(path)) return null;
  let object = root;
  for (const index of path) {
    if (!object || !Array.isArray(object.children) || !object.children[index]) return null;
    object = object.children[index];
  }
  return object;
}

// Marker â†’ object index per template instance root. findFlightTemplateObject
// used to pay one full non-early-exit traverse per binding path (~30â€“80 whole
// walks per instance inside one commit leg); the index mints that walk once
// per root and the recreate stampers below insert their late markers so
// first-match traversal order semantics are preserved.
const flightTemplateObjectIndexes = new WeakMap();

function flightTemplateObjectIndex(root) {
  let index = flightTemplateObjectIndexes.get(root);
  if (!index) {
    index = new Map();
    root.traverse((object) => {
      const marker = object && object.userData ? object.userData.spacefaceFlightTemplatePath : null;
      if (typeof marker === 'string' && !index.has(marker)) index.set(marker, object);
    });
    flightTemplateObjectIndexes.set(root, index);
  }
  return index;
}

function noteFlightTemplateMarker(root, object) {
  const marker = object && object.userData ? object.userData.spacefaceFlightTemplatePath : null;
  if (typeof marker !== 'string') return;
  const index = flightTemplateObjectIndexes.get(root);
  if (index && !index.has(marker)) index.set(marker, object);
}

function findFlightTemplateObject(root, path) {
  if (!root || !Array.isArray(path)) return null;
  const marker = path.join('/');
  const found = flightTemplateObjectIndex(root).get(marker) || null;
  // Index entries outlive the object's own detach â€” package strips remove
  // subtrees through this same lookup and reparents leave stale rows behind
  // (interior nodes of a stripped subtree keep their .parent, so a bare
  // parent check is not enough). Only a hit still reachable from root is
  // real; a corpse must not shadow whatever the path resolves to now.
  if (found && objectPathFromRoot(root, found) != null) return found;
  return objectAtRootPath(root, path);
}

function cloneFlightTemplateMetadata(value, seen = new Map()) {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : {};
  seen.set(value, copy);
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'function') continue;
    copy[key] = cloneFlightTemplateMetadata(item, seen);
  }
  return copy;
}

function storeFlightRootTemplate(key, entry) {
  if (!key || !entry) return false;
  if (flightRootTemplates.has(key)) removeFlightRootTemplate(key);
  const entryBytes = Number.isFinite(entry.retainedGeometryBytes)
    ? Math.max(0, entry.retainedGeometryBytes) : estimateFlightTemplateGeometryBytes(entry.root);
  if (entryBytes > FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES) {
    entry.cacheHeld = false;
    finalizeFlightRootTemplateIfUnused(entry);
    return false;
  }
  while (flightRootTemplates.size >= FLIGHT_ROOT_TEMPLATE_CACHE_LIMIT
      || flightRootTemplateGeometryBytes + entryBytes > FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES) {
    const oldest = flightRootTemplates.keys().next().value;
    if (oldest == null) break;
    removeFlightRootTemplate(oldest);
  }
  if (flightRootTemplateGeometryBytes + entryBytes > FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES) {
    entry.cacheHeld = false;
    finalizeFlightRootTemplateIfUnused(entry);
    return false;
  }
  entry.retainedGeometryBytes = entryBytes;
  flightRootTemplates.set(key, entry);
  flightRootTemplateGeometryBytes += entryBytes;
  return true;
}

function removeFlightRootTemplate(key) {
  const entry = flightRootTemplates.get(key);
  if (!entry) return false;
  flightRootTemplates.delete(key);
  flightRootTemplateGeometryBytes = Math.max(
    0, flightRootTemplateGeometryBytes - (entry.retainedGeometryBytes || 0));
  entry.cacheHeld = false;
  if ((entry.instanceRefs || 0) > 0 && !entry.retiredContextRef) {
    const ref = typeof WeakRef === 'function' ? new WeakRef(entry) : { deref: () => entry };
    entry.retiredContextRef = ref;
    retiredFlightTemplateRefs.add(ref);
  }
  finalizeFlightRootTemplateIfUnused(entry);
  return true;
}

function estimateFlightTemplateGeometryBytes(root) {
  const buffers = new Set();
  let bytes = 0;
  const addAttribute = (attribute) => {
    const source = attribute && (attribute.data?.isInterleavedBuffer ? attribute.data : attribute);
    const array = source && source.array;
    if (!array) return;
    const buffer = array.buffer || array;
    if (buffers.has(buffer)) return;
    buffers.add(buffer);
    const size = Number(buffer.byteLength || array.byteLength || 0);
    if (Number.isFinite(size) && size > 0) bytes += size;
  };
  root?.traverse?.((object) => {
    const geometry = object && object.geometry;
    if (!geometry) return;
    addAttribute(geometry.index);
    for (const attribute of Object.values(geometry.attributes || {})) addAttribute(attribute);
    for (const attributes of Object.values(geometry.morphAttributes || {})) {
      for (const attribute of attributes || EMPTY_ARRAY) addAttribute(attribute);
    }
  });
  return bytes;
}

function retainFlightRootTemplate(entry) {
  if (!entry || entry.disposed === true) return null;
  entry.instanceRefs = (entry.instanceRefs || 0) + 1;
  let released = false;
  return (reason = 'flight-template-instance-released') => {
    if (released) return false;
    released = true;
    entry.instanceRefs = Math.max(0, (entry.instanceRefs || 0) - 1);
    finalizeFlightRootTemplateIfUnused(entry, reason);
    return true;
  };
}

function finalizeFlightRootTemplateIfUnused(entry) {
  if (!entry || entry.disposed === true || entry.cacheHeld === true || (entry.instanceRefs || 0) > 0) {
    return false;
  }
  entry.disposed = true;
  if (entry.retiredContextRef) {
    retiredFlightTemplateRefs.delete(entry.retiredContextRef);
    entry.retiredContextRef = null;
  }
  const geometries = new Set();
  const materials = new Set();
  entry.root?.traverse?.((object) => {
    object.castShadow = false;
    releaseStaticBatchGeometryForObject(object);
    if (object.geometry) geometries.add(object.geometry);
    const list = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material])
      : EMPTY_ARRAY;
    for (const material of list) if (material) materials.add(material);
  });
  for (const geometry of geometries) {
    if (isManagedStaticBatchGeometry(geometry)) continue;
    try { geometry.dispose?.(); } catch (_) { /* cache eviction is best effort */ }
  }
  for (const material of materials) {
    try { material.dispose?.(); } catch (_) { /* cache eviction is best effort */ }
  }
  entry.root?.clear?.();
  return true;
}

/** Focused seam probe: template hits share immutable geometry but own mutable materials and hooks. */
export function runFlightRootTemplateCacheProbe(onPhase = null) {
  const source = new THREE.Group();
  source.name = 'FlightRootTemplateProbe';
  source.userData = {
    kind: 'ship',
    assetId: 'probe-source',
    hull: null,
    renderContract: { version: 1, proceduralFallbackParts: [] },
  };
  const hull = new THREE.Group();
  hull.name = 'FlightRootTemplateProbe_Hull';
  source.add(hull);
  source.userData.hull = hull;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x6688aa }),
  );
  mesh.userData.spacefaceStaticBatch = true;
  hull.add(mesh);
  // A fleet-shared bake (retro-pack geometry, bounds proxy): the template must alias it, not
  // clone it â€” cloned shared geometry re-uploads per template at first draw.
  const sharedGeometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  sharedGeometry.userData.spacefaceSharedAsset = true;
  sharedGeometry.dispose = () => {};
  const sharedMesh = new THREE.Mesh(sharedGeometry, new THREE.MeshStandardMaterial({ color: 0x445566 }));
  sharedMesh.name = 'Probe_SharedBake';
  hull.add(sharedMesh);
  const entry = createFlightRootTemplateEntry({
    root: source,
    bindings: createBindings(),
    authoredHullLevels: new Set(['lod0']),
    wholeShip: false,
    loadoutFingerprint: 'probe',
    authoredParts: ['probe'],
    authoredSlots: {},
  });
  const templateMesh = entry.root.getObjectByName(mesh.name);
  let geometryDisposeCount = 0;
  if (templateMesh?.geometry) {
    const dispose = templateMesh.geometry.dispose.bind(templateMesh.geometry);
    templateMesh.geometry.dispose = () => {
      geometryDisposeCount++;
      return dispose();
    };
  }
  const entity = { radius: 1, data: { defId: 'probe' } };
  const first = instantiateFlightRootTemplate(entry, entity, 'probe', 'probe', 1);
  const second = instantiateFlightRootTemplate(entry, entity, 'probe', 'probe', 1);
  const firstMesh = first && first.root.getObjectByName(mesh.name);
  const secondMesh = second && second.root.getObjectByName(mesh.name);
  const firstShared = first && first.root.getObjectByName('Probe_SharedBake');
  const result = {
    distinctRoots: !!first && !!second && first.root !== second.root,
    sharedGeometry: !!firstMesh && !!secondMesh && firstMesh.geometry === secondMesh.geometry,
    distinctMaterials: !!firstMesh && !!secondMesh && firstMesh.material !== secondMesh.material,
    sharedBakeAliased: !!firstShared && firstShared.geometry === sharedGeometry,
    reboundHooks: !!first && typeof first.root.userData.updateLod === 'function'
      && typeof first.root.userData.updateDamageState === 'function',
  };
  const probeKey = '__spaceface-flight-root-template-probe__';
  storeFlightRootTemplate(probeKey, entry);
  onPhase?.('cached', entry.root, templateMesh?.geometry);
  removeFlightRootTemplate(probeKey);
  onPhase?.('evicted-held', entry.root, templateMesh?.geometry);
  first?.releaseFlightTemplate?.('probe-first-release');
  onPhase?.('one-held', entry.root, templateMesh?.geometry);
  second?.releaseFlightTemplate?.('probe-second-release');
  onPhase?.('finalized', entry.root, templateMesh?.geometry);
  const materials = new Set();
  for (const root of [first?.root, second?.root, source]) {
    root?.traverse?.((object) => {
      const list = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : EMPTY_ARRAY;
      for (const material of list) if (material) materials.add(material);
    });
    root?.clear?.();
  }
  for (const material of materials) material.dispose?.();
  mesh.geometry?.dispose?.();
  result.geometryDisposedOnce = geometryDisposeCount === 1;
  result.geometryBytesEstimated = entry.retainedGeometryBytes > 0;

  const budgetProbeEntry = (name) => {
    const budgetRoot = new THREE.Group();
    budgetRoot.name = name;
    const budgetGeometry = new THREE.BoxGeometry(1, 1, 1);
    let disposeCount = 0;
    const dispose = budgetGeometry.dispose.bind(budgetGeometry);
    budgetGeometry.dispose = () => { disposeCount += 1; return dispose(); };
    budgetRoot.add(new THREE.Mesh(budgetGeometry, new THREE.MeshBasicMaterial()));
    return {
      root: budgetRoot,
      cacheHeld: true,
      instanceRefs: 0,
      disposed: false,
      // Exercise the production byte-admission branch without allocating a large test buffer.
      retainedGeometryBytes: Math.floor(FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES * 0.6),
      get disposeCount() { return disposeCount; },
    };
  };
  const budgetFirst = budgetProbeEntry('__flight-template-budget-first__');
  const budgetSecond = budgetProbeEntry('__flight-template-budget-second__');
  const budgetFirstKey = '__spaceface-flight-template-budget-first__';
  const budgetSecondKey = '__spaceface-flight-template-budget-second__';
  storeFlightRootTemplate(budgetFirstKey, budgetFirst);
  const releaseBudgetFirst = retainFlightRootTemplate(budgetFirst);
  storeFlightRootTemplate(budgetSecondKey, budgetSecond);
  const budgetEvictedOldest = !flightRootTemplates.has(budgetFirstKey)
    && flightRootTemplates.has(budgetSecondKey);
  const heldUntilRelease = budgetFirst.disposeCount === 0;
  releaseBudgetFirst('flight-template-budget-probe-release');
  const disposedAfterRelease = budgetFirst.disposeCount === 1;
  removeFlightRootTemplate(budgetSecondKey);
  result.weightedBudgetEvictsOldest = budgetEvictedOldest;
  result.weightedBudgetRetainsLiveInstance = heldUntilRelease && disposedAfterRelease;
  result.cacheBudgetRespected = flightRootTemplateGeometryBytes <= FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES;

  // `composedShipSteps` caches a clone only after building the live root returned to the renderer.
  // A template too large for the cache must dispose only that rejected clone, not the live root.
  const oversizeSource = new THREE.Group();
  const oversizeSourceGeometry = new THREE.BoxGeometry(1, 1, 1);
  let oversizeSourceDisposed = 0;
  const disposeOversizeSource = oversizeSourceGeometry.dispose.bind(oversizeSourceGeometry);
  oversizeSourceGeometry.dispose = () => { oversizeSourceDisposed += 1; return disposeOversizeSource(); };
  oversizeSource.add(new THREE.Mesh(oversizeSourceGeometry, new THREE.MeshBasicMaterial()));
  const oversizeTemplateRoot = createFlightTemplateRoot(oversizeSource);
  const oversizeTemplateKey = '__spaceface-flight-template-budget-oversize__';
  const oversizeCandidateStored = storeFlightRootTemplate(oversizeTemplateKey, {
    root: oversizeTemplateRoot,
    cacheHeld: true,
    instanceRefs: 0,
    disposed: false,
    retainedGeometryBytes: FLIGHT_ROOT_TEMPLATE_GEOMETRY_BUDGET_BYTES + 1,
  });
  result.oversizeCandidateRejectedSafely = !oversizeCandidateStored
    && !flightRootTemplates.has(oversizeTemplateKey)
    && oversizeSourceDisposed === 0
    && oversizeSourceGeometry.attributes.position.count > 0;
  oversizeSourceGeometry.dispose();
  oversizeSource.clear();
  return result;
}

/** Focused production-seam probe: a whole-ship Kestrel package is built once, then rebuilt for a
 * different entity id. The second build must rehydrate the package API and hit the visual template,
 * while the package and template ownership counters still close exactly once. */
export function runFlightKestrelTemplatePackageProbe() {
  const token = ++flightTemplateProbeSequence;
  const packageGeometry = new THREE.BoxGeometry(1, 0.6, 0.8);
  const packageMaterial = new THREE.MeshStandardMaterial({ color: 0x6b829e, roughness: 0.62, metalness: 0.28 });
  const packageSpecs = [
    { name: 'Kestrel_Armor', tags: Object.freeze({ lod: 'lod0', damageRole: 'armor' }) },
    { name: 'Kestrel_Fan', tags: Object.freeze({ lod: 'lod0', drive: 'fan' }) },
    { name: 'Kestrel_Core', tags: Object.freeze({ lod: 'lod0', drive: 'core' }) },
    { name: 'Kestrel_Plume', tags: Object.freeze({ lod: 'lod0', drive: 'plume' }) },
    { name: 'Kestrel_Nav', tags: Object.freeze({ lod: 'lod0', damageRole: 'navLight' }) },
    { name: 'Kestrel_Secondary', tags: Object.freeze({ lod: 'lod1', damageRole: 'secondary' }) },
  ];
  let packageCreates = 0;
  let packageDisposals = 0;
  const packageRecord = {
    url: 'assets/ships/release/parts/wholeships/kestrel.glb',
    assetId: 'SF_K0_KESTREL_BORROWED_TIME_V4',
    slot: 'hull',
    bounds: { min: [-0.5, -0.3, -0.4], max: [0.5, 0.3, 0.4], size: [1, 0.6, 0.8], center: [0, 0, 0] },
    primitives: packageSpecs.map((spec) => ({
      key: `probe:kestrel:${spec.name}`,
      name: spec.name,
      geometry: packageGeometry,
      material: packageMaterial,
      matrix: new THREE.Matrix4(),
      tags: spec.tags,
    })),
    markers: [],
    renderPackage: {
      assetId: 'sf.probe.kestrel',
      contentHash: 'kestrel-template-probe',
      createInstance() {
        packageCreates++;
        const root = new THREE.Group();
        root.name = 'KestrelPackageRoot';
        const meshes = packageSpecs.map((spec) => {
          const mesh = new THREE.Mesh(packageGeometry, packageMaterial);
          mesh.name = spec.name;
          root.add(mesh);
          return mesh;
        });
        return {
          root,
          planNodes: [root, ...meshes],
          dispose() {
            packageDisposals++;
            root.clear();
            return true;
          },
        };
      },
    },
  };
  const library = new Map([
    ['hull', [packageRecord]],
    ['cockpit', []],
    ['engine', []],
    ['fin', []],
    ['weapon', []],
    ['greeble', []],
    ['gear', []],
    ['pod', []],
  ]);
  const scenes = [new THREE.Scene(), new THREE.Scene(), new THREE.Scene()];
  const owners = scenes.map((scene, index) => {
    const owner = new THREE.Group();
    owner.name = `KestrelTemplateProbeOwner_${index}`;
    owner.userData.kind = 'ship';
    scene.add(owner);
    return owner;
  });
  const entityFor = (id) => ({
    id,
    type: 'ship',
    alive: true,
    radius: 12,
    team: 0,
    // Unknown faction keeps the palette deterministic while making this probe key unique from
    // any live/test Kestrel composition already held by the module cache.
    factionId: `flight-template-probe-${token}`,
    data: { defId: 'ship_kestrel' },
  });
  const beforeKeys = new Set(flightRootTemplates.keys());
  let first = null;
  let second = null;
  let third = null;
  let templateKey = null;
  let templateEntry = null;
  let detachedCloneGeometryDisposals = 0;
  const originalGeometryDispose = THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function probeGeometryDispose(...args) {
    detachedCloneGeometryDisposals++;
    return originalGeometryDispose.apply(this, args);
  };
  try {
    first = buildComposedShip(entityFor(`kestrel-template-${token}-a`), library, scenes[0], owners[0], {
      requiredWholeShip: true,
    });
    templateKey = [...flightRootTemplates.keys()].find((key) => !beforeKeys.has(key)) || null;
    templateEntry = templateKey ? flightRootTemplates.get(templateKey) : null;
    second = buildComposedShip(entityFor(`kestrel-template-${token}-b`), library, scenes[1], owners[1], {
      requiredWholeShip: true,
    });
  } catch (_) {
    // The returned booleans turn a failed production seam into a focused test failure while the
    // finally block restores Three's prototype for the rest of the process.
  } finally {
    THREE.BufferGeometry.prototype.dispose = originalGeometryDispose;
  }

  const visibleSignature = (root) => {
    const values = [];
    root?.traverse?.((object) => {
      if (!object.isMesh && object.userData?.spacefaceInstanceProxy !== true) return;
      values.push([object.name, object.visible !== false]);
    });
    return JSON.stringify(values.sort(([left], [right]) => left.localeCompare(right)));
  };
  const firstVisible = visibleSignature(first?.root);
  const secondVisible = visibleSignature(second?.root);
  const secondMesh = second?.root?.getObjectByName('Kestrel_Armor');
  const firstFan = first?.root?.getObjectByName('Kestrel_Fan');
  const secondFan = second?.root?.getObjectByName('Kestrel_Fan');
  const firstPlume = first?.root?.getObjectByName('Kestrel_Plume');
  const secondPlume = second?.root?.getObjectByName('Kestrel_Plume');
  const firstNav = first?.root?.getObjectByName('Kestrel_Nav');
  const secondNav = second?.root?.getObjectByName('Kestrel_Nav');
  const firstSecondary = first?.root?.getObjectByName('Kestrel_Secondary');
  const secondSecondary = second?.root?.getObjectByName('Kestrel_Secondary');
  const firstInstance = first?.renderPackageInstances?.[0];
  const secondInstance = second?.renderPackageInstances?.[0];
  const firstDriveUpdate = first?.root?.userData?.updateDriveState;
  const secondDriveUpdate = second?.root?.userData?.updateDriveState;
  const firstDamageUpdate = first?.root?.userData?.updateDamageState;
  const secondDamageUpdate = second?.root?.userData?.updateDamageState;
  const firstLodUpdate = first?.root?.userData?.updateLod;
  const secondLodUpdate = second?.root?.userData?.updateLod;
  const entityA = entityFor(`kestrel-template-${token}-a`);
  const entityB = { ...entityFor(`kestrel-template-${token}-b`), vel: { x: 120, z: 0 }, hull: 10, hullMax: 100 };
  entityA.vel = { x: 0, z: 0 };
  entityA.hull = 100;
  entityA.hullMax = 100;
  firstDamageUpdate?.(entityA, 0);
  secondDamageUpdate?.(entityA, 0);
  const secondFanBeforeDrive = secondFan?.rotation.x;
  const secondPlumeBeforeDrive = secondPlume?.material?.opacity;
  const secondNavBeforeDamage = secondNav?.material?.emissiveIntensity;
  const secondArmorBeforeDamage = secondMesh?.position.clone();
  const secondSecondaryBeforeDamage = secondSecondary?.visible;
  firstDriveUpdate?.(entityB, 1);
  const secondUnchangedAfterDrive = secondFan?.rotation.x === secondFanBeforeDrive
    && secondPlume?.material?.opacity === secondPlumeBeforeDrive;
  firstDamageUpdate?.(entityB, 2);
  const secondUnchangedAfterDamage = secondNav?.material?.emissiveIntensity === secondNavBeforeDamage
    && secondMesh?.position.equals(secondArmorBeforeDamage)
    && secondSecondary?.visible === secondSecondaryBeforeDamage;
  firstLodUpdate?.('lod1');
  const secondUnchangedAfterLod = secondSecondary?.visible === secondSecondaryBeforeDamage;
  secondDriveUpdate?.(entityB, 1);
  secondDamageUpdate?.(entityB, 2);
  secondLodUpdate?.('lod1');
  const mutableMaterialIsolation = !!firstPlume?.material && !!secondPlume?.material
    && firstPlume.material !== secondPlume.material
    && !!firstNav?.material && !!secondNav?.material
    && firstNav.material !== secondNav.material;
  const closureIsolation = !!firstDriveUpdate && !!secondDriveUpdate
    && firstDriveUpdate !== secondDriveUpdate
    && !!firstDamageUpdate && !!secondDamageUpdate
    && firstDamageUpdate !== secondDamageUpdate
    && !!firstLodUpdate && !!secondLodUpdate
    && firstLodUpdate !== secondLodUpdate;
  const secondRelease = second?.releaseFlightTemplate?.('kestrel-template-probe-release') || false;
  const secondReleaseAgain = second?.releaseFlightTemplate?.('kestrel-template-probe-release-again') || false;
  // Dispose actor A before rebuilding actor C in a different scene/owner context. The cached
  // template must remain valid for the surviving B root and for the fresh C package instance.
  firstInstance?.dispose?.('kestrel-template-probe-dispose-a');
  const thirdBuild = templateKey
    ? buildComposedShip(entityFor(`kestrel-template-${token}-c`), library, scenes[2], owners[2], {
        requiredWholeShip: true,
      })
    : null;
  third = thirdBuild;
  const thirdMesh = third?.root?.getObjectByName('Kestrel_Armor');
  third?.root?.userData?.updateLod?.('lod1');
  const disposeRebuildValid = !!third && third.fromFlightTemplateCache === true
    && !!thirdMesh && thirdMesh.visible === secondMesh?.visible;
  const thirdRelease = third?.releaseFlightTemplate?.('kestrel-template-probe-release-c') || false;
  // Abort a cache hit after a package instance has been recreated. Its root has
  // not yet returned to the compose caller and must still own disposal and pin release.
  const refsBeforeAbandon = templateEntry?.instanceRefs;
  const createsBeforeAbandon = packageCreates;
  const disposalsBeforeAbandon = packageDisposals;
  const abandoned = composedShipSteps(entityFor(`kestrel-template-${token}-abandon`),
    library, scenes[2], owners[2], { requiredWholeShip: true });
  let abandonedStep = abandoned.next();
  while (!abandonedStep.done && packageCreates === createsBeforeAbandon) abandonedStep = abandoned.next();
  abandoned.return();
  const abandonedCacheHitReleased = !abandonedStep.done
    && packageCreates === createsBeforeAbandon + 1
    && packageDisposals === disposalsBeforeAbandon + 1
    && templateEntry?.instanceRefs === refsBeforeAbandon;
  if (templateKey) removeFlightRootTemplate(templateKey);
  const templateDisposed = templateEntry?.disposed === true;

  // Close package instances and local probe resources after collecting parity. Cache-owned template
  // resources have already been finalized by removeFlightRootTemplate above.
  const geometries = new Set([packageGeometry]);
  const materials = new Set([packageMaterial]);
  for (const root of [first?.root, second?.root]) {
    root?.traverse?.((object) => {
      if (object.geometry && object.geometry.userData?.spacefaceSharedFallback !== true) {
        geometries.add(object.geometry);
      }
      const list = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : EMPTY_ARRAY;
      for (const material of list) if (material) materials.add(material);
    });
  }
  secondInstance?.dispose?.('kestrel-template-probe-cleanup');
  third?.renderPackageInstances?.[0]?.dispose?.('kestrel-template-probe-cleanup');
  first?.root?.clear?.();
  second?.root?.clear?.();
  third?.root?.clear?.();
  for (const geometry of geometries) geometry.dispose?.();
  for (const material of materials) material.dispose?.();
  for (const owner of owners) owner.removeFromParent();

  return {
    firstBuilt: !!first && first.fromFlightTemplateCache !== true,
    secondCacheHit: second?.fromFlightTemplateCache === true,
    packageRehydrated: !!secondInstance && secondInstance !== firstInstance,
    bindingsRebound: !!secondMesh
      && secondMesh.userData?.spacefaceTags?.damageRole === 'armor'
      && typeof second?.root?.userData?.updateDamageState === 'function'
      && typeof second?.root?.userData?.updateLod === 'function',
    visibleParity: !!first && !!second && firstVisible === secondVisible,
    packageCreates: packageCreates === 4,
    packageDisposals: packageDisposals === 4,
    abandonedCacheHitReleased,
    releaseWasIdempotent: secondRelease === true && secondReleaseAgain === false && thirdRelease === true,
    mutableMaterialIsolation,
    closureIsolation,
    driveIsolation: secondUnchangedAfterDrive,
    damageIsolation: secondUnchangedAfterDamage,
    lodIsolation: secondUnchangedAfterLod,
    disposeRebuildValid,
    templateDisposed,
    detachedCloneGeometryDisposed: detachedCloneGeometryDisposals > 0,
  };
}

function requiredWholeShipMessage(entity, wholeShipFile, records, partRoot) {
  const data = entity && entity.data || {};
  const defId = data.defId || 'unknown_ship';
  const identity = [
    defId,
    data.lootTableId ? `lootTableId=${data.lootTableId}` : '',
    data.trafficRole ? `trafficRole=${data.trafficRole}` : '',
    data.silhouette ? `silhouette=${data.silhouette}` : '',
    data.assetRef ? `assetRef=${data.assetRef}` : '',
  ].filter(Boolean).join(' ');
  const wantedUrl = `${partRoot || PART_RELEASE_ROOT}${wholeShipFile}`;
  const loadedWholeShips = (records || []).map((record) => {
    const url = normalizePartUrl(record && record.url);
    if (!url || !isWholeShipUrl(url)) return null;
    const assetId = record && record.assetId ? record.assetId : 'none';
    return `${url} (${assetId})`;
  }).filter(Boolean);
  return `[partsLibrary] release mode requires ${wantedUrl} for ${identity}; it did not pass the live authored-asset loader. ` +
    `Loaded whole-ship hull records: ${loadedWholeShips.length ? loadedWholeShips.join(', ') : 'none'}. ` +
    'Fix the GLB contract instead of falling back to modular hulls.';
}

function uniqueSlotMap(slots) {
  return Object.fromEntries(Object.entries(slots).map(([slot, urls]) => [slot, [...new Set(urls)]]));
}

// PQ-176.04 â€” VISIBLE BUILDS.
// A fitted module worth at least 15% of the hull's outfit budget is bolted on where the authored
// SOCKET_* contract says that kind of hardware lives (whole-ship bodies expose the same sockets;
// modular hulls fall back to the anchors below, matching what ensureStandardSockets plants). The
// drive is the one module every hull already shows â€” a fitted engine changes nacelle glow instead
// of adding geometry â€” and weapons already mount per hardpoint, so this table covers the rest.
const VISIBLE_MODULE_BUDGET_FRACTION = 0.15;

// RC-37 â€” a module that grants a verb always reads on the hull. The outfit-budget
// threshold filters passive hardware; a winch, a blink coil or a ram plate is the
// thing the player *does*, and it must show even on a hull that integrates its own
// hardpoints. Keyed on `mods` capability keys so trophy/unique variants ride free.
const VERB_MODULE_MOD_KEYS = new Set([
  'masslineHeadId', 'towFlail', 'tetherReelRateMult', 'tetherSpoolMult',
  'hullBurst', 'ramDamageDealtMult', 'swingDrive', 'boostTopSpeedPct', 'phaseBlink',
  'droneBay', 'jumpDriveTier', 'countermeasure', 'pointDefense', 'repulsionTrap',
  'impulseChargeCapacity', 'cloakBaseRadius', 'heatLure', 'captureSurvivalMult',
  'lootMagnetRange', 'magnetRange', 'scannerRadiusMult',
]);

export function moduleGrantsVerb(def) {
  if (!def) return false;
  if (def.slotType === 'mining') return true;
  const mods = def.mods || {};
  for (const key of Object.keys(mods)) if (VERB_MODULE_MOD_KEYS.has(key)) return true;
  return false;
}

const MODULE_FIT_PART_BY_SLOT = Object.freeze({
  shield:   { file: 'greebles/greeble_antennas.glb', sockets: [['SOCKET_Utility_Dorsal', [0.04, 0.40, 0.08]]], targetLength: 0.26 },
  cargo:    { file: 'pods/pod_cargo_container.glb',  sockets: [['SOCKET_Cargo_Ventral', [-0.08, -0.36, 0.12]]], targetLength: 0.34 },
  mining:   { file: 'greebles/greeble_pipes.glb',    sockets: [['SOCKET_Mining_Front', [0.70, -0.12, 0.16]]], targetLength: 0.30 },
  utility:  { file: 'pods/pod_utility.glb',          sockets: [['SOCKET_Utility_Dorsal', [-0.16, 0.40, -0.10]]], targetLength: 0.26 },
  thruster: { file: 'greebles/greeble_rcs.glb',      sockets: [['SOCKET_RCS_Port', [-0.30, 0.04, -0.44]], ['SOCKET_RCS_Starboard', [-0.30, 0.04, 0.44]]], targetLength: 0.22 },
});

/** Describe how an entity's fitted loadout must read on the hull. Pure data â€” the live assembly
 *  and the preload plan both consume it, so the cooked part set always matches the mounted set. */
export function visibleFittingsForEntity(entity) {
  const data = entity && entity.data || {};
  const fittings = Array.isArray(data.fittings) ? data.fittings : [];
  const shipDef = SHIP_BY_ID.get(data.defId) || null;
  const outfitSpace = Number(shipDef && shipDef.outfitSpace);
  const threshold = Number.isFinite(outfitSpace) && outfitSpace > 0
    ? VISIBLE_MODULE_BUDGET_FRACTION * outfitSpace - 1e-9
    : Infinity;
  const modules = [];
  let driveGlow = null;
  const fittedWeaponIds = [];
  for (const fittedId of fittings) {
    if (!fittedId) continue;
    const weapon = WEAPON_BY_ID.get(String(fittedId));
    if (weapon) { fittedWeaponIds.push(weapon.id); continue; }
    const def = MODULE_BY_ID.get(String(fittedId));
    if (!def) continue;
    if (def.slotType === 'engine') {
      if (!driveGlow && def.visuals && def.visuals.glow) driveGlow = def.visuals.glow;
      continue;
    }
    const spec = MODULE_FIT_PART_BY_SLOT[def.slotType];
    if (!spec) continue;
    const verb = moduleGrantsVerb(def);
    if (!verb && (Number(def.mass) || 0) < threshold) continue;
    modules.push({
      id: def.id,
      slotType: def.slotType,
      verb,
      file: (def.visuals && def.visuals.part) || spec.file,
      sockets: spec.sockets.map(([name, anchor]) => ({ name, anchor })),
      targetLength: spec.targetLength,
    });
  }
  return { modules, driveGlow, fittedWeaponIds };
}

// Whole-ship hulls are mounted at this normalized +X length (see the Hull placement above).
const WHOLE_SHIP_HULL_TARGET_LENGTH = 1.72;
const NOSE_CLEARANCE = 0.02;

/** Hull-local +X of the authored nose: the hull part is scaled so its +X extent spans 1.72. */
function hullNoseX(hullRecord) {
  const bounds = hullRecord && hullRecord.bounds;
  if (!bounds || !Array.isArray(bounds.max) || !Array.isArray(bounds.size) || !(bounds.size[0] > 0)) return null;
  return bounds.max[0] * (WHOLE_SHIP_HULL_TARGET_LENGTH / bounds.size[0]);
}

/**
 * Fitted hardware rides inside the body's plan outline: a gun or module whose tip passes the nose
 * reads as a box stuck on the front of the ship. Slide the mount aft until its +X tip sits just
 * behind the nose. Pure placement arithmetic, applied before the part is instanced.
 */
export function keepPlacementBehindNose(placement, record, hullRecord) {
  const noseX = hullNoseX(hullRecord);
  const bounds = record && record.bounds;
  if (noseX == null || !placement || !Array.isArray(placement.position) || !bounds
    || !Array.isArray(bounds.max) || !Array.isArray(bounds.size) || !(bounds.size[0] > 0)) return false;
  if (placement.quaternion) return false;
  if (Array.isArray(placement.rotation) && placement.rotation.some((v) => Math.abs(Number(v) || 0) > 1e-6)) return false;
  const scale = (Number(placement.targetLength) || 0) / bounds.size[0];
  const tipX = placement.position[0] + bounds.max[0] * scale;
  const limit = noseX - NOSE_CLEARANCE;
  if (!(tipX > limit)) return false;
  placement.position = [placement.position[0] - (tipX - limit), placement.position[1], placement.position[2]];
  return true;
}

/**
 * Forge hulls model their own guns, drills and pods as part of the design. Generic kit parts bolted
 * onto their sockets read as boxes stuck to a finished ship, so those bodies opt out of bolt-ons.
 */
export function hullIntegratesHardpoints(hullRecord) {
  const meta = hullRecord && (hullRecord.metadata || (hullRecord.blueprint && hullRecord.blueprint.metadata));
  return !!(meta && (meta.integratedHardpoints === true || meta.surfaceGeometryRemaster === 'forge-v1'));
}

const AUTHORED_JOB_SOCKETS = Object.freeze([
  [/mining|drill|extract/i, 'SOCKET_Mining_Front'],
]);

/** Sockets whose job the production body already models (by authored primitive name). */
export function authoredHullJobs(hullRecord) {
  const jobs = new Set();
  if (!hullRecord) return jobs;
  // This is a semantic name query, not a geometry build. Whole-ship package records
  // can outlive the CPU arrays of their cached GLB geometries, so deriving these names
  // through compositionPrimitives would clone/merge retired buffers just to inspect them.
  for (const primitive of hullRecord.primitives || []) {
    const name = String(primitive && primitive.name || '');
    for (const [pattern, socket] of AUTHORED_JOB_SOCKETS) if (pattern.test(name)) jobs.add(socket);
  }
  return jobs;
}

/** Resolve a standard/authored fit socket to a placement position in normalized hull space. */
function hullLocalPositionForSocket(hull, socketName) {
  const socket = hull && typeof hull.getObjectByName === 'function' ? hull.getObjectByName(socketName) : null;
  if (!socket) return null;
  const local = hull.worldToLocal(socket.getWorldPosition(new THREE.Vector3()));
  return [local.x, local.y, local.z];
}

/** Budget-heavy fitted modules â†’ mount descriptors (record + preferred socket + anchor fallback). */
function fittedModuleMounts(entity, podRecords, greebleRecords, seed) {
  const { modules } = visibleFittingsForEntity(entity);
  const mounts = [];
  const socketUse = new Map();
  for (const mod of modules) {
    const records = String(mod.file).startsWith('pods/') ? podRecords : greebleRecords;
    const record = recordForFile(records, mod.file) || hashedRecord(records, seed, `module:${mod.id}`);
    for (const socket of mod.sockets) {
      const ordinal = socketUse.get(socket.name) || 0;
      socketUse.set(socket.name, ordinal + 1);
      mounts.push({
        record,
        verb: mod.verb === true,
        file: mod.file,
        socket: socket.name,
        ordinal,
        placement: {
          position: socket.anchor.slice(),
          targetLength: mod.targetLength,
          label: `Module_${mod.id}_${socket.name}`,
        },
      });
    }
  }
  return mounts;
}

/** Clone-on-write glow tint: drive core/plume materials may be shared cache entries, so the
 *  fitted drive's color lands on a per-ship clone tracked in mutableMaterials for disposal. */
function applyFittedDriveGlow(bindings, mutableMaterials, glowHex) {
  const tint = new THREE.Color(glowHex);
  const meshes = [...(bindings.driveCores || []), ...(bindings.drivePlumes || [])];
  for (const mesh of meshes) {
    if (!mesh || !mesh.material) continue;
    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const tinted = source.map((material, index) => {
      if (!material || !material.isMaterial) return material;
      let owned = material;
      if (!material.userData || material.userData.spacefaceDriveGlowTint !== true) {
        owned = cloneMaterialPreservingShaderHooks(material);
        owned.userData = { ...(material.userData || {}), spacefaceDriveGlowTint: true };
        mutableMaterials.set(`driveGlow|${mesh.name || 'mesh'}|${index}|${mutableMaterials.size}`, owned);
      }
      if (owned.color) owned.color.copy(tint);
      if (owned.emissive) owned.emissive.copy(tint);
      owned.needsUpdate = true;
      return owned;
    });
    mesh.material = Array.isArray(mesh.material) ? tinted : tinted[0];
  }
}

function authoredWeaponMounts(entity, shipDef, records, seed, options = {}) {
  const data = entity.data || {};
  const runtimeWeapons = Array.isArray(data.weapons) ? data.weapons : [];
  const fittedWeaponIds = Array.isArray(data.fittings)
    ? data.fittings.filter((id) => WEAPON_BY_ID.has(id))
    : [];
  const hardpoints = modelTruthMountFractions(shipDef && shipDef.id, 'SOCKET_Weapon_');
  const slotEntries = shipSlotEntries(shipDef, 'weapon');
  // fittedOnly: whole-ship bodies bake their ambient dressing â€” only guns actually fitted may
  // sprout on their sockets, never a seed pick for an empty hardpoint.
  const count = options.fittedOnly === true
    ? Math.min(6, Math.max(runtimeWeapons.length, fittedWeaponIds.length))
    : Math.min(6, Math.max(runtimeWeapons.length, fittedWeaponIds.length, hardpoints.length, slotEntries.length));
  const mounts = [];
  for (let i = 0; i < count; i++) {
    const runtime = runtimeWeapons[i] || {};
    const slot = slotEntries[i];
    const hardpoint = hardpoints[i] || defaultHardpoint(i, count);
    const defId = runtime.defId || fittedWeaponIds[i] || null;
    const wdef = WEAPON_BY_ID.get(defId) || null;
    const facing = runtime.facing || hardpoint.facing || slotFacing(slot) || 'front';
    const size = runtime.size || (wdef && wdef.size) || hardpoint.size || slotSize(slot) || 'S';
    const record = weaponRecordFor(records, wdef, facing, size, seed, i);
    mounts.push({
      record,
      placement: {
        position: hardpoint.pos || defaultHardpoint(i, count).pos,
        rotation: [0, yawForFacing(facing), 0],
        targetLength: weaponTargetLength(size, wdef),
        label: `Weapon_${i}_${facing}`,
      },
    });
  }
  return mounts;
}

function authoredPodMounts(entity, shipDef, records, seed) {
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const cargoSlots = shipSlotEntries(shipDef, 'cargo').length;
  const utilitySlots = shipSlotEntries(shipDef, 'utility').length;
  const mounts = [];

  if (cargoSlots >= 2 || role.includes('freighter') || role.includes('miner')) {
    const file = role.includes('miner') ? 'pods/pod_utility.glb' : 'pods/pod_cargo_container.glb';
    const record = recordForFile(records, file) || hashedRecord(records, seed, 'pod:cargo');
    mounts.push({
      record,
      damageRole: 'secondary',
      placement: {
        position: [-0.16, role.includes('miner') ? 0.34 : -0.24, cargoSlots >= 3 ? 0.34 : -0.34],
        targetLength: role.includes('miner') ? 0.30 : 0.38,
        label: 'Pod_CargoUtility',
      },
    });
  }

  if (utilitySlots > 0 && !role.includes('capital')) {
    const record = recordForFile(records, 'pods/pod_utility.glb') || hashedRecord(records, seed, 'pod:utility');
    mounts.push({
      record,
      damageRole: 'secondary',
      placement: {
        position: [-0.04, 0.36, role.includes('fighter') || role.includes('interceptor') ? -0.26 : 0],
        targetLength: role.includes('fighter') || role.includes('interceptor') ? 0.24 : 0.30,
        label: 'Pod_Utility',
      },
    });
  }

  if (role === 'starter' || role === 'multirole' || entity.team === 1) {
    const record = recordForFile(records, 'pods/pod_repair_patch.glb') || hashedRecord(records, seed, 'pod:repair');
    mounts.push({
      record,
      damageRole: 'armor',
      placement: {
        position: [0.10, 0.22, -0.43],
        rotation: [0, 0, -0.03],
        targetLength: 0.25,
        label: 'Pod_RepairPatch',
      },
    });
  }

  return mounts.slice(0, 3);
}

function authoredGearMount(entity, shipDef, records, seed) {
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const heavy = (entity.radius || 0) >= 18 || role.includes('freighter') || role.includes('miner') || role.includes('capital');
  const file = heavy ? 'gear/skid_quad.glb' : 'gear/skid_trio.glb';
  return {
    record: recordForFile(records, file) || hashedRecord(records, seed, 'gear'),
    placement: {
      position: [-0.12, -0.39, 0],
      targetLength: heavy ? 0.42 : 0.34,
      label: heavy ? 'Gear_QuadSkid' : 'Gear_TrioSkid',
    },
  };
}

function authoredGreebleMounts(entity, shipDef, records, seed) {
  if (entity.factionId === 'faction_vael') return [];
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const hints = (shipDef && shipDef.visuals && shipDef.visuals.tiers && shipDef.visuals.tiers[0] && shipDef.visuals.tiers[0].hints) || {};
  const density = Number.isFinite(hints.greeble) ? hints.greeble : 0.55;
  const files = role.includes('miner') || role.includes('freighter')
    ? ['greebles/greeble_pipes.glb', 'greebles/greeble_armor_plates.glb', 'greebles/greeble_vents.glb']
    : role.includes('fighter') || role.includes('interceptor')
      ? ['greebles/greeble_nav_lights.glb', 'greebles/greeble_rcs.glb', 'greebles/greeble_vents.glb']
      : ['greebles/greeble_hatches.glb', 'greebles/greeble_antennas.glb', 'greebles/greeble_armor_plates.glb'];
  const max = density > 0.75 ? 3 : 2;
  const placements = [
    { position: [0.16, 0.30, 0.30], rotation: [0, 0, 0.02], targetLength: 0.16, label: 'Greeble_DorsalA' },
    { position: [-0.24, 0.27, -0.30], rotation: [0, 0, -0.02], targetLength: 0.15, label: 'Greeble_DorsalB' },
    { position: [-0.38, 0.14, 0.42], rotation: [0, 0, 0.04], targetLength: 0.14, label: 'Greeble_ServiceC' },
  ];
  const mounts = [];
  for (let i = 0; i < Math.min(max, files.length); i++) {
    mounts.push({
      record: recordForFile(records, files[i]) || hashedRecord(records, seed, `greeble:${i}`),
      placement: placements[i],
    });
  }
  return mounts;
}

function shipSlotEntries(shipDef, slot) {
  const entries = shipDef && shipDef.slots && shipDef.slots[slot];
  return Array.isArray(entries) ? entries : [];
}

function slotSize(entry) {
  if (typeof entry === 'string') return entry;
  return entry && entry.size;
}

function slotFacing(entry) {
  return entry && typeof entry === 'object' ? entry.facing : null;
}

function defaultHardpoint(index, count) {
  if (count <= 1) return { pos: [0.68, 0.08, 0], facing: 'front', size: 'S' };
  const side = index % 2 === 0 ? -1 : 1;
  const row = Math.floor(index / 2);
  return { pos: [0.64 - row * 0.12, 0.08, side * (0.16 + row * 0.10)], facing: 'front', size: 'S' };
}

function yawForFacing(facing) {
  switch (facing) {
    case 'rear': return Math.PI;
    case 'left': return Math.PI / 2;
    case 'right': return -Math.PI / 2;
    default: return 0;
  }
}

function weaponTargetLength(size, wdef) {
  if (wdef && String(wdef.id || '').includes('lance')) return 0.48;
  if (size === 'L') return 0.44;
  if (size === 'M') return 0.34;
  return 0.24;
}

function engineRecordFor(records, entity, seed) {
  const defId = entity.data && entity.data.defId;
  const shipDef = SHIP_BY_ID.get(defId);
  const driveId = shipDef && shipDef.driveId;
  let file = ENGINE_FILE_BY_DEF_ID[defId] || ENGINE_FILE_BY_DRIVE_ID[driveId] || null;
  if (!file) {
    const role = String(shipDef && shipDef.role || '').toLowerCase();
    if (role.includes('miner') || role.includes('freighter')) file = 'engines/engine_industrial.glb';
    else if (role.includes('interceptor') || role.includes('fighter')) file = 'engines/engine_vector.glb';
    else if (role.includes('capital') || role.includes('gunship') || role.includes('corvette')) file = 'engines/engine_plasma_ring.glb';
    else file = 'engines/engine_ion_small.glb';
  }
  return recordForFile(records, file) || hashedRecord(records, seed, 'engine');
}

function weaponRecordFor(records, wdef, facing, size, seed, index) {
  // A named salvage variant inherits its base weapon's physical family. Its unique ID may
  // contain no family word at all (e.g. Ironsong), but its baseId is authoritative.
  const id = String(wdef && (wdef.baseId || wdef.id) || '').toLowerCase();
  const tracking = String(wdef && wdef.tracking || '').toLowerCase();
  let file = 'weapons/weapon_pulse_cannon.glb';
  if (facing === 'turret' || tracking === 'auto_turret') file = 'weapons/weapon_turret_dual.glb';
  else if (size === 'L' || id.includes('lance') || id.includes('beam')) file = 'weapons/weapon_lance.glb';
  else if (id.includes('rail')) file = 'weapons/weapon_railgun.glb';
  else if (id.includes('autocannon') || id.includes('gatling')) file = 'weapons/weapon_gatling.glb';
  else if (id.includes('torpedo') || id.includes('missile') || id.includes('plasma')) file = 'weapons/weapon_heavy_cannon.glb';
  return recordForFile(records, file) || hashedRecord(records, seed, `weapon:${index}`);
}

function recordForFile(records, file) {
  return (records || []).find((record) => String(record && record.url || '').endsWith(file)) || null;
}

function hashedRecord(records, seed, key) {
  if (!records || !records.length) return null;
  return records[((seed ^ hashString(key)) >>> 0) % records.length];
}

function compositionPrimitives(record) {
  let cached = compositionPrimitiveCache.get(record);
  if (cached) return cached;

  const output = [];
  const buckets = new Map();
  for (const primitive of record.primitives) {
    if (requiresPerShipMesh(primitive)) {
      if (!canMergeDedicatedPrimitive(primitive)) {
        output.push(primitive);
        continue;
      }
      const key = dedicatedBatchKey(primitive);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { first: primitive, primitives: [], dedicated: true, anchorMatrix: primitive.tags.driveAnchorMatrix };
        buckets.set(key, bucket);
      }
      bucket.primitives.push(primitive);
      continue;
    }
    const key = pooledBatchKey(primitive);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { first: primitive, primitives: [], dedicated: false, anchorMatrix: null };
      buckets.set(key, bucket);
    }
    bucket.primitives.push(primitive);
  }

  const tier1Geometry = tier1CausalCounters();
  for (const bucket of buckets.values()) {
    if (bucket.primitives.length <= 1) {
      output.push(bucket.first);
      continue;
    }
    const geometries = bucket.primitives.map((primitive) => {
      const geometry = primitive.geometry.clone();
      if (tier1Geometry) tier1Geometry.countGeometryConstructed(1, 'composition-batch-clone');
      promoteStaticPositionToFloat(geometry);
      if (bucket.anchorMatrix) {
        BATCH_INVERSE.copy(bucket.anchorMatrix).invert();
        BATCH_LOCAL.multiplyMatrices(BATCH_INVERSE, primitive.matrix);
        geometry.applyMatrix4(BATCH_LOCAL);
      } else {
        geometry.applyMatrix4(primitive.matrix);
      }
      if (tier1Geometry) tier1Geometry.countGeometryTransform('composition-batch');
      return geometry;
    });
    const normalized = normalizeStaticBatchGeometries(geometries);
    if (tier1Geometry) tier1Geometry.countGeometryNormalization(geometries.length, 'composition-batch');
    const merged = canMergeStaticBatchGeometries(normalized) ? mergeGeometries(normalized, false) : null;
    if (tier1Geometry && merged) tier1Geometry.countGeometryMerge(normalized.length, 'composition-batch');
    for (const geometry of normalized) {
      if (geometry && typeof geometry.dispose === 'function') {
        if (tier1Geometry) tier1Geometry.countResourcesDisposed(1, 'composition-batch');
        geometry.dispose();
      }
    }
    if (!merged) {
      output.push(...bucket.primitives);
      continue;
    }
    const batchKey = `${record.url}#batch#${pooledBatchKey(bucket.first)}`;
    merged.userData = { ...(merged.userData || {}), spacefaceBatchKey: batchKey };
    const tags = bucket.dedicated ? clonePrimitiveTags(bucket.first.tags) : bucket.first.tags;
    output.push(Object.freeze({
      key: batchKey,
      name: `Batch_${bucket.first.name || 'Primitive'}_${bucket.primitives.length}`,
      geometry: merged,
      material: bucket.first.material,
      matrix: bucket.anchorMatrix ? bucket.anchorMatrix.clone() : IDENTITY_MATRIX.clone(),
      tags,
    }));
  }

  cached = Object.freeze(output);
  compositionPrimitiveCache.set(record, cached);
  return cached;
}

function canMergeDedicatedPrimitive(primitive) {
  const tags = primitive && primitive.tags || {};
  if (tags.drive && tags.driveAnchorMatrix) return true;
  return !!(tags.canopy && tags.instance !== false && !tags.drive && !tags.damageRole && !tags.decal);
}

function dedicatedBatchKey(primitive) {
  const tags = primitive.tags || {};
  return [
    'dedicated',
    materialBatchSignature(primitive.material),
    geometryBatchSignature(primitive.geometry),
    tags.lod || 'always',
    tags.canopy ? 'canopy' : '',
    authoredSurfaceTintRole(tags, primitive.material),
    tags.drive || '',
    matrixBatchSignature(tags.driveAnchorMatrix),
  ].join('|');
}

function clonePrimitiveTags(tags) {
  const next = { ...(tags || {}) };
  if (tags && tags.driveAnchorMatrix) next.driveAnchorMatrix = tags.driveAnchorMatrix.clone();
  return Object.freeze(next);
}

function pooledBatchKey(primitive) {
  const tags = primitive.tags || {};
  return [
    materialBatchSignature(primitive.material),
    geometryBatchSignature(primitive.geometry),
    tags.lod || 'always',
    authoredSurfaceTintRole(tags, primitive.material),
    tags.damageRole || '',
    tags.instance === false ? 'unique' : 'pooled',
  ].join('|');
}

function geometryBatchSignature(geometry) {
  if (!geometry) return 'no-geometry';
  const attrs = geometry.attributes || {};
  const attrSig = Object.keys(attrs).sort().map((name) => {
    const attr = attrs[name];
    const array = attr && attr.array;
    return [
      name,
      attr && attr.itemSize,
      attr && attr.normalized ? 1 : 0,
      attr && attr.isInterleavedBufferAttribute ? 'interleaved' : 'plain',
      array && array.constructor && array.constructor.name || 'array',
    ].join(':');
  }).join(',');
  const index = geometry.index;
  const indexArray = index && index.array;
  const indexSig = index
    ? `index:${index.itemSize || 1}:${indexArray && indexArray.constructor && indexArray.constructor.name || 'array'}`
    : 'index:none';
  return `${indexSig}|${attrSig}`;
}

function matrixBatchSignature(matrix) {
  if (!matrix || !matrix.elements) return 'matrix:none';
  return Array.prototype.map.call(matrix.elements, (value) => Number.isFinite(value) ? Number(value).toFixed(5) : 'x').join(',');
}

function materialBatchSignature(material) {
  if (!material) return 'material:none';
  return [
    material.type || 'Material',
    material.transparent ? 1 : 0,
    material.depthWrite === false ? 0 : 1,
    material.depthTest === false ? 0 : 1,
    material.side == null ? THREE.FrontSide : material.side,
    material.blending == null ? THREE.NormalBlending : material.blending,
    material.vertexColors ? 1 : 0,
    fixedSig(material.alphaTest, 3),
    fixedSig(material.opacity, 3),
    colorSig(material.color),
    fixedSig(material.roughness, 3),
    fixedSig(material.metalness, 3),
    colorSig(material.emissive),
    fixedSig(material.emissiveIntensity, 3),
    fixedSig(material.transmission, 3),
    fixedSig(material.clearcoat, 3),
    fixedSig(material.clearcoatRoughness, 3),
    vector2Sig(material.normalScale),
    textureBatchSignature(material.map),
    textureBatchSignature(material.normalMap),
    textureBatchSignature(material.aoMap),
    textureBatchSignature(material.roughnessMap),
    textureBatchSignature(material.metalnessMap),
    textureBatchSignature(material.emissiveMap),
    textureBatchSignature(material.alphaMap),
  ].join('|');
}

function textureBatchSignature(texture) {
  if (!texture) return 'tex:none';
  const image = texture.image || (texture.source && texture.source.data) || null;
  const sourceKey = texture.source && texture.source.uuid
    || texture.userData && texture.userData.spacefaceSourceKey
    || image && (image.currentSrc || image.src || image.uuid)
    || texture.uuid;
  return [
    sourceKey || 'tex',
    texture.colorSpace || '',
    texture.flipY ? 1 : 0,
    texture.channel || 0,
    texture.wrapS || 0,
    texture.wrapT || 0,
    texture.minFilter || 0,
    texture.magFilter || 0,
    textureMatrixSig(texture),
    image && Number.isFinite(image.width) ? image.width : 0,
    image && Number.isFinite(image.height) ? image.height : 0,
  ].join(':');
}

function colorSig(color) {
  return color && typeof color.getHexString === 'function' ? color.getHexString() : 'none';
}

function fixedSig(value, places) {
  return Number.isFinite(value) ? Number(value).toFixed(places) : 'none';
}

function vector2Sig(value) {
  return value && Number.isFinite(value.x) && Number.isFinite(value.y)
    ? `${value.x.toFixed(3)},${value.y.toFixed(3)}`
    : 'none';
}

function textureMatrixSig(texture) {
  if (!texture || !texture.matrix) return 'matrix:none';
  if (texture.matrixAutoUpdate && typeof texture.updateMatrix === 'function') texture.updateMatrix();
  const elements = texture.matrix.elements || [];
  return Array.prototype.map.call(elements, (value) => Number.isFinite(value) ? Number(value).toFixed(4) : 'x').join(',');
}

function createStaticBatchCollector(parent, bindings, options = {}) {
  const buckets = new Map();
  return {
    add({ record, primitive, partRoot, material }) {
      const resolved = resolveCanonicalHullMaterial(material);
      const key = staticBatchKey(resolved, primitive);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: resolved,
          tags: clonePrimitiveTags(primitive.tags),
          entries: [],
          urls: new Set(),
        };
        buckets.set(key, bucket);
      }
      bucket.entries.push({ record, primitive, partMatrix: partRoot.matrix.clone() });
      if (record && record.url) bucket.urls.add(record.url);
    },
    flush() {
      const steps = this.flushSteps();
      let step = steps.next();
      while (!step.done) step = steps.next();
    },
    *flushSteps() {
      const groups = new Map();
      for (const bucket of buckets.values()) {
        const key = staticBatchGroupKey(bucket.tags);
        let group = groups.get(key);
        if (!group) {
          group = [];
          groups.set(key, group);
        }
        group.push(bucket);
      }
      for (const group of groups.values()) {
        yield* flushStaticBatchGroupSteps(parent, bindings, group, options);
        yield;
      }
      buckets.clear();
    },
  };
}

function staticBatchKey(material, primitive) {
  const tags = primitive && primitive.tags || {};
  return [
    materialBatchSignature(material),
    tags.lod || 'always',
    tags.damageRole || '',
  ].join('|');
}

function staticBatchGroupKey(tags = {}) {
  return [
    tags.lod || 'always',
    tags.damageRole || '',
  ].join('|');
}

function staticBatchLeafCacheKey(entry, tags) {
  const prim = entry && entry.primitive;
  const name = prim && prim.name || '';
  const primElements = prim && prim.matrix && prim.matrix.elements;
  const partElements = entry && entry.partMatrix && entry.partMatrix.elements;
  const url = entry && entry.record && entry.record.url || '';
  const t = tags || {};
  return `${url}|${t.lod || 'always'}|${t.damageRole || ''}|${name}|${primElements ? Array.from(primElements).join(',') : ''}|${partElements ? Array.from(partElements).join(',') : ''}`;
}

function flushStaticBatch(parent, bindings, bucket, options = {}) {
  const steps = flushStaticBatchSteps(parent, bindings, bucket, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
}

// Steps twin â€” a cold bucket pays a clone+applyMatrix4 per entry; yields pace
// the leaf loop under the build's own budget.
function* flushStaticBatchSteps(parent, bindings, bucket, options = {}) {
  const material = resolveCanonicalHullMaterial(bucket.material);
  const merged = yield* buildStaticBatchGeometrySteps(bucket, options);
  if (!merged) {
    const tier1Geometry = tier1CausalCounters();
    let visited = 0;
    for (const entry of bucket.entries) {
      if ((++visited % 64) === 0) yield;
      // The transform-bound leaf is byte-identical across same-class boundaries; share the
      // cached clone instead of re-uploading the same buffers at every live compose.
      const leafKey = staticBatchLeafCacheKey(entry, bucket.tags);
      let geometry = takeCachedStaticBatchGeometry(leafKey);
      if (!geometry) {
        geometry = entry.primitive.geometry.clone();
        if (tier1Geometry) {
          tier1Geometry.countGeometryConstructed(1, 'static-batch-clone');
          tier1Geometry.countGeometryTransform('static-batch');
        }
        promoteStaticPositionToFloat(geometry);
        geometry.applyMatrix4(entry.primitive.matrix);
        geometry.applyMatrix4(entry.partMatrix);
        geometry = rememberStaticBatchGeometry(leafKey, geometry);
      }
      addStaticBatchMesh(parent, bindings, geometry, material, bucket.tags, [entry.record && entry.record.url], entry.primitive.name);
    }
    return;
  }
  addStaticBatchMesh(parent, bindings, merged, material, bucket.tags, [...bucket.urls], `StaticBatch_${bucket.entries.length}`);
}

function flushStaticBatchGroup(parent, bindings, buckets, options = {}) {
  const steps = flushStaticBatchGroupSteps(parent, bindings, buckets, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
}

function* flushStaticBatchGroupSteps(parent, bindings, buckets, options = {}) {
  if (!buckets || buckets.length === 0) return;
  if (buckets.length === 1 || options.separateMaterialsForInstancing === true) {
    for (const bucket of buckets) yield* flushStaticBatchSteps(parent, bindings, bucket, options);
    return;
  }

  // The merged ranges carry material indices in bucket order. A differently ordered group
  // needs its own geometry even when the buckets describe the same individual parts.
  const groupCacheKey = buckets.map(staticBatchGeometryCacheKey).join('&&');
  const cachedGroup = takeCachedStaticBatchGeometry(groupCacheKey);
  if (cachedGroup) {
    const materialsCached = buckets.map((bucket) => resolveCanonicalHullMaterial(bucket.material));
    const urlsCached = new Set();
    let partsCached = 0;
    for (const bucket of buckets) {
      partsCached += bucket.entries.length;
      for (const url of bucket.urls) urlsCached.add(url);
    }
    addStaticBatchMesh(parent, bindings, cachedGroup, materialsCached, buckets[0].tags,
      [...urlsCached], `StaticGroup_${partsCached}_${materialsCached.length}`);
    return;
  }

  const geometries = [];
  const releaseGeometries = [];
  const materials = [];
  const urls = new Set();
  let partCount = 0;
  try {
    for (const bucket of buckets) {
      const geometry = yield* buildStaticBatchGeometrySteps(bucket, options);
      if (!geometry) {
        for (const pending of geometries) {
          if (pending && typeof pending.dispose === 'function'
            && !(pending.userData && pending.userData.spacefaceSharedAsset)) {
            pending.dispose();
          }
        }
        for (const fallback of buckets) yield* flushStaticBatchSteps(parent, bindings, fallback, options);
        return;
      }
      geometries.push(geometry);
      const release = retainStaticBatchGeometry(geometry);
      if (release) releaseGeometries.push(release);
      materials.push(resolveCanonicalHullMaterial(bucket.material));
      partCount += bucket.entries.length;
      for (const url of bucket.urls) urls.add(url);
    }
    yield;

    const tier1Geometry = tier1CausalCounters();
    const normalized = normalizeStaticBatchGeometries(geometries, options);
    if (tier1Geometry) tier1Geometry.countGeometryNormalization(geometries.length, 'static-batch-group');
    let merged = canMergeStaticBatchGeometries(normalized) ? mergeGeometries(normalized, true) : null;
    if (tier1Geometry && merged) tier1Geometry.countGeometryMerge(normalized.length, 'static-batch-group');
    for (const geometry of normalized) {
      // Bucket geometries are shared cache entries now â€” disposing one steals the resident
      // buffer from every other boundary that drew it. Only fresh normalized copies dispose.
      if (geometry && typeof geometry.dispose === 'function'
        && !(geometry.userData && geometry.userData.spacefaceSharedAsset)) {
        if (tier1Geometry) tier1Geometry.countResourcesDisposed(1, 'static-batch-group');
        geometry.dispose();
      }
    }
    if (!merged) {
      for (const fallback of buckets) yield* flushStaticBatchSteps(parent, bindings, fallback, options);
      return;
    }
    merged = rememberStaticBatchGeometry(groupCacheKey, merged);
    addStaticBatchMesh(parent, bindings, merged, materials, buckets[0].tags, [...urls], `StaticGroup_${partCount}_${materials.length}`);
  } finally {
    for (const release of releaseGeometries) release();
  }
}

function buildStaticBatchGeometry(bucket, options = {}) {
  const steps = buildStaticBatchGeometrySteps(bucket, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Steps twin â€” the cold-miss path clones+transforms every entry and merges
// whole buckets atomically; per-entry yields pace a fat bucket's upload prep.
export function* buildStaticBatchGeometrySteps(bucket, options = {}) {
  const cacheKey = staticBatchGeometryCacheKey(bucket);
  const cached = takeCachedStaticBatchGeometry(cacheKey);
  if (cached) return cached;
  const tier1Geometry = tier1CausalCounters();
  const cloned = [];
  let visited = 0;
  for (const entry of bucket.entries) {
    if ((++visited % 64) === 0) yield;
    const geometry = entry.primitive.geometry.clone();
    if (tier1Geometry) {
      tier1Geometry.countGeometryConstructed(1, 'static-batch-clone');
      tier1Geometry.countGeometryTransform('static-batch');
    }
    promoteStaticPositionToFloat(geometry);
    geometry.applyMatrix4(entry.primitive.matrix);
    geometry.applyMatrix4(entry.partMatrix);
    cloned.push(geometry);
  }
  const geometries = normalizeStaticBatchGeometries(cloned, options);
  if (tier1Geometry) tier1Geometry.countGeometryNormalization(geometries.length, 'static-batch');
  let merged = canMergeStaticBatchGeometries(geometries) ? mergeGeometries(geometries, false) : null;
  if (tier1Geometry && merged) tier1Geometry.countGeometryMerge(geometries.length, 'static-batch');
  for (const geometry of geometries) {
    if (geometry && typeof geometry.dispose === 'function') {
      if (tier1Geometry) tier1Geometry.countResourcesDisposed(1, 'static-batch');
      geometry.dispose();
    }
  }
  if (merged) {
    merged = rememberStaticBatchGeometry(cacheKey, merged);
    return merged;
  }
  return null;
}

// KHR_mesh_quantization commonly stores POSITION as normalized Int16. BufferGeometry.applyMatrix4()
// writes transformed coordinates back through BufferAttribute.setXYZ(); retaining the integer
// attribute there clamps/overflows metre-scale transforms into an approximately two-unit cube.
// Promote only the cloned, transform-bound position buffer so source/release bytes stay quantized.
function promoteStaticPositionToFloat(geometry) {
  if (!geometry || typeof geometry.getAttribute !== 'function') return geometry;
  const position = geometry.getAttribute('position');
  if (!position || position.array instanceof Float32Array) return geometry;
  const values = new Float32Array(position.count * position.itemSize);
  for (let i = 0; i < position.count; i++) {
    const offset = i * position.itemSize;
    values[offset] = position.getX(i);
    if (position.itemSize > 1) values[offset + 1] = position.getY(i);
    if (position.itemSize > 2) values[offset + 2] = position.getZ(i);
    if (position.itemSize > 3) values[offset + 3] = position.getW(i);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(values, position.itemSize, false));
  return geometry;
}

function allStaticVerticesReferenced(geometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = position && position.count;
  if (!index || !Number.isSafeInteger(count) || count <= 0 || index.count < count) return false;
  const seen = new Uint8Array(count);
  let referenced = 0;
  for (let i = 0; i < index.count; i++) {
    const vertex = index.getX(i);
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= count) return false;
    if (seen[vertex] === 0) { seen[vertex] = 1; referenced++; }
  }
  return referenced === count;
}

export function normalizeStaticBatchGeometries(geometries, options = {}) {
  const available = geometries.filter(Boolean);
  // Preserve authored vertex sharing only when every member has an index, authored normals,
  // and no unused position vertices. Computing missing normals before deindexing changes flat
  // faces to smooth shading; unused vertices can enlarge bounds that the expanded geometry
  // did not contain. Explicitly topology-qualified callers retain their existing opt-in.
  const preserveIndexedGeometry = available.length > 0
    && available.every((geometry) => !!geometry.index
      && (options.preserveIndexedGeometry === true
        || (!!geometry.getAttribute('normal') && allStaticVerticesReferenced(geometry))));
  const tier1Geometry = tier1CausalCounters();
  const normalized = available.map((geometry) => {
    if (!geometry) return geometry;
    let next = geometry;
    if (!preserveIndexedGeometry && next.index && typeof next.toNonIndexed === 'function') {
      next = next.toNonIndexed();
      if (tier1Geometry) tier1Geometry.countGeometryDeindex('static-batch');
      if (next !== geometry && typeof geometry.dispose === 'function'
        && !(geometry.userData && geometry.userData.spacefaceSharedAsset)) {
        if (tier1Geometry) tier1Geometry.countResourcesDisposed(1, 'static-batch-deindex');
        geometry.dispose();
      }
    }
    if (!next.getAttribute('normal') && typeof next.computeVertexNormals === 'function') {
      next.computeVertexNormals();
    }
    return next;
  }).filter(Boolean);

  const specs = new Map();
  const conflicts = new Set();
  for (const geometry of normalized) {
    const attrs = geometry.attributes || {};
    for (const [name, attr] of Object.entries(attrs)) {
      if (!attr || !attributeArray(attr) || name === 'skinIndex' || name === 'skinWeight') continue;
      const spec = attributeSpec(attr);
      const existing = specs.get(name);
      if (!existing) specs.set(name, spec);
      else if (!sameAttributeSpec(existing, spec)) conflicts.add(name);
    }
  }
  normalizeStaticAttributeConflicts(normalized, specs, conflicts);
  for (const geometry of normalized) {
    for (const name of conflicts) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geometry.deleteAttribute(name);
    }
  }
  for (const name of conflicts) specs.delete(name);

  for (const geometry of normalized) {
    const position = geometry.getAttribute('position');
    const count = position && position.count || 0;
    if (!count) continue;
    for (const [name, spec] of specs) {
      if (geometry.getAttribute(name)) continue;
      geometry.setAttribute(name, createEmptyAttribute(name, spec, count));
    }
  }
  return normalized;
}

function normalizeStaticAttributeConflicts(geometries, specs, conflicts) {
  for (const name of [...conflicts]) {
    if (!isPromotableStaticAttribute(name)) continue;
    const itemSize = firstAttributeItemSize(geometries, name) || defaultAttributeItemSize(name);
    const spec = { itemSize, normalized: false, ArrayType: Float32Array };
    for (const geometry of geometries) {
      const attr = geometry.getAttribute(name);
      if (!attr) continue;
      if (sameAttributeSpec(attributeSpec(attr), spec) && !attr.isInterleavedBufferAttribute) continue;
      geometry.setAttribute(name, convertAttributeToFloat(attr, itemSize));
    }
    specs.set(name, spec);
    conflicts.delete(name);
  }
}

function isPromotableStaticAttribute(name) {
  return name === 'position' || name === 'normal' || name === 'uv' || name === 'uv1' || name === 'uv2'
    || name === 'sfHullPosition';
}

function firstAttributeItemSize(geometries, name) {
  for (const geometry of geometries) {
    const attr = geometry && geometry.getAttribute(name);
    if (attr && attr.itemSize) return attr.itemSize;
  }
  return 0;
}

function defaultAttributeItemSize(name) {
  if (name === 'position' || name === 'normal' || name === 'sfHullPosition') return 3;
  return 2;
}

function convertAttributeToFloat(attr, itemSize) {
  const count = attr && attr.count || 0;
  const next = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < itemSize; c++) {
      next[i * itemSize + c] = c < attr.itemSize ? normalizedAttributeComponent(attr, i, c) : 0;
    }
  }
  return new THREE.BufferAttribute(next, itemSize, false);
}

function normalizedAttributeComponent(attr, index, component) {
  let value = 0;
  if (component === 0 && typeof attr.getX === 'function') value = attr.getX(index);
  else if (component === 1 && typeof attr.getY === 'function') value = attr.getY(index);
  else if (component === 2 && typeof attr.getZ === 'function') value = attr.getZ(index);
  else if (component === 3 && typeof attr.getW === 'function') value = attr.getW(index);
  // getX/Y/Z/W in the shipping Three revision already apply this scale; dividing again would
  // collapse mixed quantized/float positions (including the hull's paint coordinates) to zero.
  return value;
}

function canMergeStaticBatchGeometries(geometries) {
  if (!geometries || geometries.length === 0) return false;
  const first = geometries[0];
  if (!first) return false;
  const indexed = !!first.index;
  const names = Object.keys(first.attributes || {}).sort();
  const specs = new Map(names.map((name) => [name, attributeSpec(first.getAttribute(name))]));
  for (const geometry of geometries) {
    if (!geometry || !!geometry.index !== indexed) return false;
    const nextNames = Object.keys(geometry.attributes || {}).sort();
    if (nextNames.length !== names.length || nextNames.some((name, index) => name !== names[index])) return false;
    for (const name of names) {
      if (!sameAttributeSpec(specs.get(name), attributeSpec(geometry.getAttribute(name)))) return false;
    }
  }
  return true;
}

function attributeArray(attr) {
  return attr && (attr.array || (attr.data && attr.data.array)) || null;
}

function attributeSpec(attr) {
  const array = attributeArray(attr);
  const ArrayType = array && array.constructor || Float32Array;
  return {
    itemSize: attr.itemSize || 1,
    normalized: !!attr.normalized,
    ArrayType,
  };
}

function sameAttributeSpec(a, b) {
  return !!(a && b && a.itemSize === b.itemSize && a.normalized === b.normalized && a.ArrayType === b.ArrayType);
}

function createEmptyAttribute(name, spec, count) {
  const ArrayType = spec.ArrayType || Float32Array;
  const array = new ArrayType(count * spec.itemSize);
  if (name === 'color') {
    const max = integerAttributeMax(ArrayType, spec.normalized);
    for (let i = 0; i < array.length; i++) array[i] = max;
  } else if (name === 'tangent' && spec.itemSize >= 4) {
    for (let i = 3; i < array.length; i += spec.itemSize) array[i] = 1;
  }
  return new THREE.BufferAttribute(array, spec.itemSize, spec.normalized);
}

function integerAttributeMax(ArrayType, normalized) {
  if (!normalized) return 1;
  if (ArrayType === Uint8Array || ArrayType === Uint8ClampedArray) return 255;
  if (ArrayType === Uint16Array) return 65535;
  return 1;
}

function addStaticBatchMesh(parent, bindings, geometry, material, tags, urls, label) {
  ensureStaticBatchGeometryBounds(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  retainStaticBatchGeometryForObject(mesh);
  mesh.name = `GLTFKit_${label || 'StaticBatch'}`;
  const materials = Array.isArray(material) ? material : [material];
  mesh.castShadow = materials.some((entry) => entry && !entry.transparent && entry.depthWrite !== false);
  mesh.receiveShadow = materials.some((entry) => entry && !entry.transparent);
  mesh.visible = !tags.lod || tags.lod === 'lod0';
  const partUrls = [...new Set((urls || []).filter(Boolean))];
  mesh.userData = {
    spacefaceStaticBatch: true,
    spacefaceStaticBatchMaterials: materials.length,
    spacefacePartUrl: partUrls[0],
    spacefacePartUrls: partUrls,
    spacefaceTags: tags,
  };
  try {
    parent.add(mesh);
    registerBinding(mesh, tags, bindings);
  } catch (error) {
    mesh.removeFromParent();
    releaseStaticBatchGeometryForObject(mesh);
    throw error;
  }
  return mesh;
}

// Canonical stepped part instantiation for composedShipSteps. Render-package
// records delegate to their paced flat-plan path; ordinary parts pace their
// authored primitive/marker walk at the same stride. The sync wrapper above
// drains this generator without scheduling or reordering work.
function instantiatePart(record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches = null) {
  const steps = instantiatePartSteps(
    record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches,
  );
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// This is the standalone lacquer lettering in the shipped Kestrel LOD0, not hull armor.
// It is a personal mark, so leave shared source geometry untouched and omit only this instance.
export function suppressKestrelPersonalMark(record, name, palette) {
  return record?.assetId === 'SF_K0_KESTREL_BORROWED_TIME_V4'
    && normalizePartUrl(record.url).endsWith('wholeships/kestrel.glb')
    && name === 'LOD0_Armor_ivory'
    && palette?.decalId !== 'borrowed_time';
}

function* instantiatePartSteps(record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches = null) {
  if (record?.renderPackage && typeof record.renderPackage.createInstance === 'function') {
    return yield* instantiateRenderPackagePartSteps(
      record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches,
    );
  }

  const partRoot = new THREE.Group();
  partRoot.name = `GLTFKit_${placement.label}_${record.assetId}`;
  applyPlacementTransform(partRoot, placement);
  const sourceLength = Math.max(record.bounds.size[0], 1e-6); // +X length is part of the authoring contract
  const scale = placement.targetLength / sourceLength;
  partRoot.scale.multiplyScalar(scale);
  partRoot.updateMatrix();
  parent.add(partRoot);

  let visited = 0;
  for (const sourcePrimitive of compositionPrimitives(record)) {
    if (suppressKestrelPersonalMark(record, sourcePrimitive.name, palette)) continue;
    const primitive = placement.mirrorFinZ ? mirroredFinPrimitive(sourcePrimitive) : sourcePrimitive;
    if ((++visited % 128) === 0) yield;
    const dedicated = requiresPerShipMesh(primitive);
    let object;
    if (dedicated) {
      // Preserve the authored node transform on an anchor. shipKit's drive driver intentionally
      // overwrites fan rotation/core/plume scale, so binding the inner identity mesh prevents that
      // state update from erasing an artist's placement or baked hierarchy scale.
      const anchor = new THREE.Object3D();
      anchor.name = `${placement.label}_${primitive.name}_Anchor`;
      const anchorMatrix = primitive.tags && primitive.tags.driveAnchorMatrix || primitive.matrix;
      anchorMatrix.decompose(anchor.position, anchor.quaternion, anchor.scale);
      partRoot.add(anchor);

      const material = dedicatedMaterialFor(
        primitive.material, primitive.tags, palette, mutableMaterials,
        `${record.url}|${placement.label}|${primitive.key}`
      );
      object = new THREE.Mesh(primitive.geometry, material);
      stampGeometryBatchKey(object.geometry, `${record.url}|${primitive.name || primitive.key}`);
      if (primitive.tags && primitive.tags.driveAnchorMatrix) {
        BATCH_INVERSE.copy(anchorMatrix).invert();
        BATCH_LOCAL.multiplyMatrices(BATCH_INVERSE, primitive.matrix);
        BATCH_LOCAL.decompose(object.position, object.quaternion, object.scale);
      }
      object.castShadow = !material.transparent && material.depthWrite !== false;
      object.receiveShadow = !material.transparent;
      object.userData.keepSeparate = true;
      anchor.add(object);
    } else {
      const material = sharedMaterialFor(primitive.material, primitive.tags, palette);
      if (staticBatches) {
        staticBatches.add({ record, primitive, partRoot, material });
        continue;
      }
      object = new THREE.Object3D();
      object.userData.spacefaceInstanceProxy = true;
      primitive.matrix.decompose(object.position, object.quaternion, object.scale);
      // A chunk that publishes outside liveSectorGpuAdmission must pass through exact GPU
      // admission first: the pooled InstancedMesh is this proxy's only draw path, so an
      // immediate publish links its instanced variant inside the first visible frame.
      const poolAdmissionOptions = livePoolAdmissionOptions(scene);
      const deferChunk = !(authoredRuntimeState()?.render?.liveSectorGpuAdmission === true)
        && !!poolAdmissionOptions;
      const allocation = allocateInstance(scene, owner, object, primitive.geometry, material, primitive.name, {
        deferNewChunkPublication: deferChunk,
        deferProxyActivation: deferChunk,
        releaseScope: bindings?.packagePoolReleases,
      });
      if (allocation && allocation.admission) {
        if (bindings && bindings.packagePoolAdmissions instanceof Set) {
          bindings.packagePoolAdmissions.add(allocation.admission);
        }
        drivePoolAdmissionIfUnclaimed(allocation.admission, poolAdmissionOptions);
      }
      partRoot.add(object);
    }
    object.name = `${placement.label}_${primitive.name}`;
    object.visible = !primitive.tags.lod || primitive.tags.lod === 'lod0';
    object.userData.spacefacePartUrl = record.url;
    object.userData.spacefaceTags = primitive.tags;
    registerBinding(object, primitive.tags, bindings);
  }

  for (const marker of record.markers) {
    if ((++visited % 128) === 0) yield;
    const object = new THREE.Object3D();
    object.name = marker.name;
    (placement.mirrorFinZ ? reflectFinMatrix(marker.matrix) : marker.matrix)
      .decompose(object.position, object.quaternion, object.scale);
    object.userData = {
      ...marker.userData,
      spacefaceTags: marker.tags,
      spacefacePartNormalization: scale,
      spacefaceMount: marker.tags.mount || undefined,
      spacefaceMountKey: marker.tags.mountKey || undefined,
    };
    if (marker.tags.socket) {
      if (bindings.socketNames.has(marker.name)) continue; // deterministic first-wins across repeated parts
      bindings.socketNames.add(marker.name);
      object.userData.spacefaceSocket = true;
      object.userData.role = marker.tags.socketRole || marker.userData.role || 'attachment';
      object.userData.forward = marker.tags.socketForward || marker.userData.forward || [1, 0, 0];
    }
    object.visible = !marker.tags.lod || marker.tags.lod === 'lod0';
    partRoot.add(object);
    registerBinding(object, marker.tags, bindings);
  }
  return partRoot;
}

function instantiateRenderPackagePart(record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches = null) {
  // Keep synchronous template instantiation on the same ordered implementation as paced
  // composition. Draining here is deliberately synchronous: the generator's yield points
  // preserve the stepped caller's work budget but do not schedule or interleave this path.
  const steps = instantiateRenderPackagePartSteps(
    record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches,
  );
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Canonical render-package instantiation. The flat-plan loop yields per 128 nodes and the motion
// bind delegates to its Steps twin so a fat package instance no longer fuses into one leg.
function* instantiateRenderPackagePartSteps(record, parent, placement, palette, scene, owner, bindings, mutableMaterials, staticBatches = null) {
  const partRoot = new THREE.Group();
  partRoot.name = `GLTFKit_${placement.label}_${record.assetId}`;
  applyPlacementTransform(partRoot, placement);
  const sourceLength = Math.max(record.bounds.size[0], 1e-6);
  const scale = placement.targetLength / sourceLength;
  partRoot.scale.multiplyScalar(scale);
  partRoot.updateMatrix();
  partRoot.userData.spacefaceFlightPackageRecipe = {
    url: record.url || null,
    assetId: record.assetId || record.renderPackage?.assetId || null,
    flightStaticV3: record.flightStaticV3 === true,
    label: placement.label || record.assetId || record.url || 'Package',
    mirrorFinZ: placement.mirrorFinZ === true,
    position: partRoot.position.toArray(),
    quaternion: partRoot.quaternion.toArray(),
    scale: partRoot.scale.toArray(),
  };
  parent.add(partRoot);

  const tagsByName = new Map([
    ...(record.primitives || []).map((primitive) => [primitive.name, primitive.tags]),
    ...(record.markers || []).map((marker) => [marker.name, marker.tags]),
  ]);
  const createNode = record.assetId !== CERES_BREAKER_ASSET
    && canBatchRenderPackageOwner(owner?.userData?.kind) && scene?.isScene
    ? createRenderPackageShipNodeFactory({
        scene,
      owner,
      record,
      palette,
      tagsByName,
      poolAdmissions: bindings.packagePoolAdmissions,
      poolReleases: bindings.packagePoolReleases,
      mirrorFinZ: placement.mirrorFinZ === true,
    })
    : (placement.mirrorFinZ ? ({ source }) => mirroredFinNode(source) : null);
  const mergePackageMeshes = staticBatches
    && record.flightStaticV3 !== true
    && (owner?.userData?.kind === 'place' || owner?.userData?.kind === 'station');
  const createPackageInstance = record.flightStaticV3 === true && !placement.mirrorFinZ
    ? record.renderPackage.createFlightInstance?.bind(record.renderPackage)
    : record.renderPackage.createInstance.bind(record.renderPackage);
  if (typeof createPackageInstance !== 'function') {
    throw new Error(
      `Render package ${record.renderPackage.assetId || record.assetId} has no `
      + `${record.flightStaticV3 === true ? 'flight-static' : 'ordinary'} instance route.`,
    );
  }
  yield;
  const instance = createPackageInstance({
    name: `RenderPackage_${placement.label}_${record.assetId}`,
    residencyOwner: owner,
    residencyRole: 'live-boundary',
    ...(createNode ? { createNode } : {}),
  });
  const packageRoot = instance?.root;
  if (!packageRoot?.isObject3D) {
    throw new Error(`Render package ${record.renderPackage.assetId || record.assetId} returned no Object3D root.`);
  }
  packageRoot.userData = {
    ...(packageRoot.userData || {}),
    spacefaceRenderPackageDirect: true,
    spacefacePartUrl: record.url,
    ...(record.flightStaticV3 === true ? { spacefaceFlightStaticV3: true } : {}),
  };
  partRoot.userData.renderPackageInstance = instance;
  partRoot.add(packageRoot);
  if (mergePackageMeshes) packageRoot.updateMatrixWorld(true);

  const planNodes = instance.planNodes;
  if (!Array.isArray(planNodes) || planNodes[0] !== packageRoot) {
    throw new Error(
      `Render package ${record.renderPackage.assetId || record.assetId} instance exposed no flat plan; `
      + 'the loader must publish planNodes for package instantiation.',
    );
  }
  const ceresNodeTags = normalizeCeresWorkfleetPackageNodes(record.assetId, planNodes, tagsByName);
  for (let i = 1; i < planNodes.length; i++) {
    if (i % 128 === 0) yield;
    const object = planNodes[i];
    if (suppressKestrelPersonalMark(record, object.name, palette)) {
      object.visible = false;
      continue;
    }
    const tags = ceresNodeTags?.get(object) || tagsByName.get(object.name) || object.userData?.spacefaceTags || {};
    object.userData = {
      ...(object.userData || {}),
      spacefacePartUrl: record.url,
      spacefaceTags: tags,
      spacefaceRenderPackageDirect: true,
      spacefacePartNormalization: scale,
    };

    if (object.isMesh) {
      if (object.visible === false) continue;
      stampGeometryBatchKey(object.geometry, renderPackageGeometryIdentity(record, object.name) + (placement.mirrorFinZ ? '|fin-port' : ''));
      const primitive = { material: object.material, tags };
      if (object.userData?.spacefacePackageMaterialPrepared !== true) {
        object.material = requiresPerShipMesh(primitive)
          ? dedicatedMaterialFor(
              object.material, tags, palette, mutableMaterials,
              `${record.url}|${placement.label}|${object.name}`,
            )
          : sharedMaterialFor(object.material, tags, palette);
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      object.castShadow = materials.some((material) => material && !material.transparent && material.depthWrite !== false);
      object.receiveShadow = materials.some((material) => material && !material.transparent);
      const batchable = mergePackageMeshes
        && isRigidOpaqueBatchableSurface(object, tags, { requiresPerShipMesh });
      object.visible = !tags.lod || tags.lod === 'lod0';
      if (batchable) {
        staticBatches.add({
          record,
          primitive: {
            geometry: object.geometry,
            matrix: packageMeshMatrixInPartSpace(object, partRoot),
            name: object.name,
            tags,
          },
          partRoot,
          material: object.material,
        });
        retirePackagePoolCandidate(scene, object);
        demotePackageMeshToStaticBatch(object);
      }
      registerBinding(object, tags, bindings);
      continue;
    }

    if (tags.socket) {
      if (bindings.socketNames.has(object.name)) {
        object.visible = false;
        continue;
      }
      bindings.socketNames.add(object.name);
      object.userData.spacefaceSocket = true;
      object.userData.role = tags.socketRole || object.userData.role || 'attachment';
      object.userData.forward = tags.socketForward || object.userData.forward || [1, 0, 0];
    }
    object.visible = !tags.lod || tags.lod === 'lod0';
    registerBinding(object, tags, bindings);
  }
  const tier1 = tier1CausalCounters();
  if (tier1) tier1.countPlanInstantiation(planNodes.length - 1, 'package-instance-specialize');

  const motionController = yield* bindInstanceMotionSteps(packageRoot, record.motionBank, {
    sourceAssetId: record.assetId, packageIdentity: packageRoot.userData.spacefaceRenderPackage,
    residencyOwner: owner,
  });
  if (motionController) bindings.authoredMotions.push(motionController);
  return partRoot;
}

// Sibling packages intentionally keep the same runtime asset ID and node names, but their
// geometry differs. Bind pool geometry to its source URL and package content identity.
function renderPackageGeometryIdentity(record, name) {
  const source = record?.url || record?.renderPackage?.sourceUrl || record?.assetId || 'PackageShip';
  const content = record?.renderPackage?.contentHash || '';
  return `${source}|${content}|${name || 'Mesh'}`;
}

function createRenderPackageShipNodeFactory({
  scene, owner, record, palette, tagsByName, poolAdmissions, poolReleases, mirrorFinZ = false,
}) {
  return ({ source }) => {
    if (suppressKestrelPersonalMark(record, source.name, palette)) {
      const hidden = source.clone(false);
      hidden.visible = false;
      return hidden;
    }
    const tags = tagsByName.get(source.name) || source.userData?.spacefaceTags || {};
    if (!canPoolRenderPackageShipMesh(source, tags)) return mirrorFinZ ? mirroredFinNode(source) : null;

    const material = sharedMaterialFor(source.material, tags, palette);
    const object = mirrorFinZ ? mirroredFinNode(source) : source.clone(false);
    stampGeometryBatchKey(object.geometry, renderPackageGeometryIdentity(record, source.name) + (mirrorFinZ ? '|fin-port' : ''));
    object.material = material;
    object.userData = {
      ...(object.userData || {}),
      spacefacePackageMaterialPrepared: true,
    };
    return admitRenderPackageShipPoolCandidate(
      scene,
      owner,
      object,
      object.geometry,
      material,
      `${record.assetId || 'PackageShip'}_${source.name || 'Mesh'}`,
      poolAdmissions,
      poolReleases,
    );
  };
}

// A leaf under an authored MOTION_* group moves rigidly with that group: the motion bank's contract
// (src/contracts/motionBank.js) admits translation and rotation channels only. The pool reads each
// proxy's own world matrix every frame through its retained owner-to-leaf path
// (updateInstanceProxyWorldPath), which is how the gimballed retro hardware is already pooled, so a
// motion-group leaf can share one instanced draw across every ship of its hull instead of costing
// one draw per ship. Whole-hull motion groups (the Ashline Dart and Lode keep every hull leaf under
// MOTION_HULL_CORE) used to put ten direct draws on each wasp and thirteen on each bastion.
// Fans, turrets, drive cores, canopies, lamps and damage surfaces still refuse inside the predicate.
const PER_SHIP_POOL_OPTIONS = Object.freeze({ requiresPerShipMesh });
const RIGID_MOTION_POOL_OPTIONS = Object.freeze({
  requiresPerShipMesh,
  isTransformOnlySource: () => true,
  isAttestedRigidMotionOwner: () => true,
});

function canPoolRenderPackageShipMesh(source, tags = {}) {
  const options = tags.motionGroup ? RIGID_MOTION_POOL_OPTIONS : PER_SHIP_POOL_OPTIONS;
  if (!isRigidOpaqueBatchableSurface(source, tags, options)) return false;
  // R8 pin (W142): an armed source (armGeometryGpuResidentLedger set a custom onAfterRender)
  // is rejected here â€” correct: instanced pools never fire per-object hooks, so an armed
  // source would silently lose its ledger stamp. Unreachable today (preview/subject
  // instances are clones; Object3D.copy doesn't carry hooks) â€” keep the guard.
  if (source.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
    || source.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return false;
  return true;
}

// PQ-210.00 â€” force the render-package instance pool to promote without a live ship pair.
// Pool chunks key on (geometry, sharedMaterialFor(material, tags, palette)) and only promote
// when a second distinct owner registers the same key, so each palette that can appear in the
// round needs its own pair of witnesses. The stubs mount under a hidden catalog root, so
// visibleProxyChainReachesOwner never submits a matrix for them â€” the chunk keeps count 0,
// draws nothing, and simply stays resident for the round.
//
// The warm also prepares and activates the deferred chunk admissions it creates. Leaving them
// to the orphan lane paces a catalog-sized backlog one-per-present into the flight window â€”
// the exact off-frame link/upload drip this pass exists to prevent. Witness slots contribute
// no visible matrices, so activation publishes each chunk at count 0.
//
// witnessPairs: [{ ownerA, ownerB, palette }] â€” one entry per live palette.
export async function warmRenderPackageShipPool(scene, record, witnessPairs, options = {}) {
  if (!record?.renderPackage) return 0;
  if (!scene?.isScene) return 0;
  // Always the ordinary instance route: createFlightInstance ignores createNode, so only
  // createInstance feeds the pool candidate path.
  const createPackageInstance = record.renderPackage.createInstance?.bind(record.renderPackage);
  if (typeof createPackageInstance !== 'function' || !Array.isArray(witnessPairs)) return 0;
  const tagsByName = new Map([
    ...(record.primitives || []).map((primitive) => [primitive.name, primitive.tags]),
    ...(record.markers || []).map((marker) => [marker.name, marker.tags]),
  ]);
  // One probe instance with a bare-group createNode enumerates the shared plan entries â€”
  // planNodes/planEntries come back without a single real clone. The candidate registrations
  // below then clone only the poolable sources, so a package pays O(poolable Ã— palettes)
  // instead of O(nodes Ã— palettes) clones per warm.
  let planEntries = null;
  try {
    const probe = createPackageInstance({
      name: `SF_PoolWitnessProbe_${record.assetId || 'package'}`,
      residencyRole: 'survival-roster-prewarm',
      createNode: () => new THREE.Group(),
    });
    planEntries = probe?.planEntries || null;
  } catch (error) {
    dedupWarn('partsLibrary:pool-witness-probe', '[partsLibrary] pool witness probe failed for', record.assetId || record.url, error);
    return 0;
  }
  if (!Array.isArray(planEntries)) return 0;

  const poolAdmissions = new Set();
  const poolableSources = [];
  for (const entry of planEntries) {
    const source = entry?.source;
    if (!source?.isMesh) continue;
    const tags = tagsByName.get(source.name) || source.userData?.spacefaceTags || {};
    if (!canPoolRenderPackageShipMesh(source, tags)) continue;
    poolableSources.push({ source, tags });
  }
  const poolState = sceneState(scene);
  let warmed = 0;
  for (const pair of witnessPairs) {
    if (!pair || !pair.ownerA?.isObject3D || !pair.ownerB?.isObject3D) continue;
    // One (geometry, sharedMaterial) key needs exactly two distinct owners to promote â€” a
    // package with duplicate-material nodes still promotes once per key, and a key that a
    // twin exemplar or live boundary already pushed into the pool needs no witness at all.
    const uniqueKeys = new Map();
    for (const { source, tags } of poolableSources) {
      const material = sharedMaterialFor(source.material, tags, pair.palette || {});
      // Pool identity prefers the geometry's first-writer-wins batch stamp â€” stamp BEFORE
      // keying so this check reads the same identity admitRenderPackageShipPoolCandidate
      // will compute (and the same one a primitives-path stamp already established).
      stampGeometryBatchKey(source.geometry, renderPackageGeometryIdentity(record, source.name));
      const key = instancePoolKey(source.geometry, material);
      if (uniqueKeys.has(key)) continue;
      if (packagePoolSlots(poolState && poolState.pools.get(key)).length > 0) continue;
      uniqueKeys.set(key, { source, material });
    }
    for (const owner of [pair.ownerA, pair.ownerB]) {
      for (const { source, material } of uniqueKeys.values()) {
        try {
          const object = source.clone(false);
          object.material = material;
          object.userData = {
            ...(object.userData || {}),
            spacefacePackageMaterialPrepared: true,
          };
          // Stamp the shared pool material's canonical family key now â€” production boundaries
          // canonicalize at upgrade completion, and a chunk that compiled under the raw key
          // would relink the canonical program at its first live draw.
          canonicalizeObjectSurfaceProgramKeys(object);
          admitRenderPackageShipPoolCandidate(
            scene,
            owner,
            object,
            source.geometry,
            material,
            `${record.assetId || 'PackageShip'}_${source.name || 'Mesh'}`,
            poolAdmissions,
          );
          warmed++;
        } catch (error) {
          dedupWarn('partsLibrary:pool-witness-candidate', '[partsLibrary] pool witness candidate failed for', record.assetId || record.url, error);
        }
      }
    }
  }
  if (poolAdmissions.size > 0) {
    // Do NOT route each chunk through prepareRenderPackagePoolAdmission here: that enqueues one
    // ambient pipeline item per chunk (~2k across the catalog) into a lane that is already the
    // cook's bottleneck, for compiles that are all program-family dedupes. The holder's count-0
    // instance twin already linked the color family, and the survival cook's post-settle pool
    // seal (color+depth) plus the first-frame residency census (buffers) cover the published
    // count-0 chunk wholesale. Mark prepared and publish â€” the pool exists for live joins and
    // its instanceMatrix upload rides the census instead of 2k lane slots.
    for (const admission of poolAdmissions) {
      if (!admission || admission.cancelled) continue;
      if (!admission.prepared) {
        admission.result = { skipped: true, reason: 'roster warm: pool seal + census own GPU state' };
        admission.prepared = true;
      }
      try { activateRenderPackagePoolAdmission(admission); }
      catch (error) {
        dedupWarn('partsLibrary:pool-witness-chunk-activation', '[partsLibrary] pool witness chunk activation failed', record.assetId || record.url, error);
      }
    }
  }
  return warmed;
}

/**
 * PQ-210.00 â€” (geometry, sharedMaterial) pairs a live ship boundary could draw for this record
 * under `palette`, with no pool side effects: the same probe-instance enumeration
 * warmRenderPackageShipPool uses, stopped before candidate registration. The bounded crucible
 * warm mounts these as hidden meshes/count-0 instanced twins, which links the direct and
 * USE_INSTANCING palette-material program families behind the shell WITHOUT publishing the
 * per-(key Ã— palette) chunk fleet the receipt measured as the launch regression (a mid-round
 * chunk then only owes its small instanceMatrix upload â€” the program family is already warm).
 */
export function paletteWarmSubjectsForRecord(record, palette) {
  if (!record?.renderPackage) return [];
  const createPackageInstance = record.renderPackage.createInstance?.bind(record.renderPackage);
  if (typeof createPackageInstance !== 'function') return [];
  const tagsByName = new Map([
    ...(record.primitives || []).map((primitive) => [primitive.name, primitive.tags]),
    ...(record.markers || []).map((marker) => [marker.name, marker.tags]),
  ]);
  let planEntries = null;
  try {
    const probe = createPackageInstance({
      name: `SF_PaletteWarmProbe_${record.assetId || 'package'}`,
      residencyRole: 'crucible-roster-warm',
      createNode: () => new THREE.Group(),
    });
    planEntries = probe?.planEntries || null;
  } catch (error) {
    dedupWarn('partsLibrary:palette-warm-probe', '[partsLibrary] palette warm probe failed for', record.assetId || record.url, error);
    return [];
  }
  if (!Array.isArray(planEntries)) return [];
  const uniqueKeys = new Map();
  for (const entry of planEntries) {
    const source = entry?.source;
    if (!source?.isMesh) continue;
    const tags = tagsByName.get(source.name) || source.userData?.spacefaceTags || {};
    if (!canPoolRenderPackageShipMesh(source, tags)) continue;
    const material = sharedMaterialFor(source.material, tags, palette || {});
    stampGeometryBatchKey(source.geometry, renderPackageGeometryIdentity(record, source.name));
    const key = instancePoolKey(source.geometry, material);
    if (uniqueKeys.has(key)) continue;
    uniqueKeys.set(key, { geometry: source.geometry, material });
  }
  return [...uniqueKeys.values()];
}

// The palette set a hidden pool warm must cover for the current run: pool chunk keys bake the
// shared material, which bakes paletteFor(entity). NPC palettes are deterministic faction/team
// bases (per-entity appearance overrides are a player-only feature), so the fallback trio plus
// the sector faction cover every traffic/law/civilian composer the round can field. Roster
// palettes are deliberately NOT included: the twin exemplar builds promote each roster ship's
// chunk keys under its exact palette already, and adding faction palettes here multiplies
// candidates by poolable-node count for zero new coverage.
export function poolWitnessPalettesForState(state) {
  const palettes = [];
  const seen = new Set();
  const add = (entity) => {
    const palette = paletteFor(entity || {});
    const signature = [
      palette.hull, palette.accent, palette.thruster, palette.dark,
      palette.finish, palette.wear,
      palette.tints ? JSON.stringify(palette.tints) : '',
    ].join('|');
    if (seen.has(signature)) return;
    seen.add(signature);
    palettes.push(palette);
  };
  const sector = (state && state.world && state.world.sectors
      && state.world.sectors[state.world.currentSectorId])
    || (state && state.world && state.world.currentSector)
    || null;
  add({ team: 1 });
  // No factionId resolves the civilian fallback â€” place/site/dressing entities land here.
  add({ team: 2 });
  add({ team: 2, factionId: 'faction_free' });
  add({ team: 2, factionId: (sector && sector.factionId) || 'faction_free' });
  return { palettes };
}

// Roster ships promote their own lod0 chunk keys through the twin exemplar builds, but a live
// spawn demoting to lod1/lod2 mid-round composes a SIBLING file under the same faction palette
// â€” a chunk key the exemplar never created. Map each roster ship's whole-ship LOD files to its
// exact palette so the catalog warm covers just those (file, palette) pairs instead of every
// palette on every package.
export function rosterPoolWitnessFilePalettes(entities, options = {}) {
  const byFile = new Map();
  const addFor = (entity) => {
    if (!entity || entity.type !== 'ship') return;
    const palette = paletteFor(entity);
    const signature = [
      palette.hull, palette.accent, palette.thruster, palette.dark,
      palette.finish, palette.wear,
      palette.tints ? JSON.stringify(palette.tints) : '',
    ].join('|');
    for (const level of [0, 1, 2]) {
      let file = null;
      try { file = wholeShipLodFileForEntity(entity, level); } catch (_) { file = null; }
      const normalized = normalizePartUrl(file).replace(/^.*\/parts\//, '');
      if (!normalized) continue;
      let palettes = byFile.get(normalized);
      if (!palettes) byFile.set(normalized, palettes = new Map());
      if (!palettes.has(signature)) palettes.set(signature, palette);
    }
  };
  for (const entity of entities || []) addFor(entity);
  // Static swarm roster: the wave planner draws future waves from SWARM_ROSTER +
  // SWARM_BOSS_ROTATION packages, so a wave-2+ ship's (file, faction-palette) pair is
  // enumerable from data alone â€” no live entity needed. Without this a choir zealot
  // (same ashline_dart.glb file as the wave-1 wasp, different faction palette) promotes
  // its chunk inside the fight. `rosterEnemyIds` scopes that static half to one wave's
  // eligibility (swarmEligibleEnemyIds): the launch warm covers wave 1 only, and the
  // between-round warm takes each wave's newcomers during its armory dwell.
  const scope = options && options.rosterEnemyIds != null ? options.rosterEnemyIds : null;
  for (const pseudo of swarmRosterShipExemplarSpecs('pool-witness:ship:', { enemyIds: scope })) {
    addFor(pseudo);
  }
  return byFile;
}

/**
 * Ship-shaped pseudo-entities for every enemy the swarm wave planner can field â€” the same
 * (lootTableId, defId, silhouette, factionId) surface a real combat spawn carries, so
 * wholeShipLodFileForEntity/paletteFor/vf.build resolve exactly what the live spawn resolves.
 * Admission subjects only â€” never registered with the sim.
 */
export function swarmRosterShipExemplarSpecs(idPrefix = 'crucible-warm:ship:', options = {}) {
  const prefix = String(idPrefix || 'crucible-warm:ship:');
  // `enemyIds` scopes the cohort to what one wave can field (swarmEligibleEnemyIds): the
  // launch warm takes wave 1's set only, and each between-round dwell takes the ids its
  // next wave introduces â€” an archetype that cannot spawn yet no longer rides the launch
  // window's compose and compile serials.
  const scope = options && options.enemyIds != null ? options.enemyIds : null;
  const defs = scope
    ? swarmRosterEnemyDefs().filter((def) => scope.has(def.id))
    : swarmRosterEnemyDefs();
  return defs.map((def) => {
    // The warm owns a real visual composition, including the live weapon mounts and radius.
    // A silhouette-only specimen could warm the file and still miss the live root template.
    const spec = makeSwarmStockVisualSpec(def.id);
    return {
      ...spec,
      id: `${prefix}${def.id}`,
      prevPos: { x: 0, y: 0, z: 0 },
      alive: true,
    };
  });
}

let _swarmRosterEnemyDefsCache = null;
function swarmRosterEnemyDefs() {
  if (_swarmRosterEnemyDefsCache) return _swarmRosterEnemyDefsCache;
  const ids = new Set();
  for (const entry of SWARM_ROSTER || []) {
    if (entry && entry.enemyId) ids.add(entry.enemyId);
  }
  for (const boss of SWARM_BOSS_ROTATION || []) {
    for (const pkg of bossPackagesFor(boss)) {
      if (pkg && pkg.enemyId) ids.add(pkg.enemyId);
    }
  }
  const byId = new Map();
  for (const def of ENEMY_TYPES || []) {
    if (def && def.id) byId.set(def.id, def);
  }
  _swarmRosterEnemyDefsCache = [...ids].map((id) => byId.get(id)).filter(Boolean);
  return _swarmRosterEnemyDefsCache;
}

function admitRenderPackageShipPoolCandidate(
  scene, owner, object, geometry, material, label, poolAdmissions, poolReleases = null, admittedChunk = null,
) {
  const state = sceneState(scene);
  const key = instancePoolKey(geometry, material);
  const pool = state.pools.get(key) || null;
  const hasPackageSlots = packagePoolSlots(pool).length > 0;
  if (admittedChunk && (!hasPackageSlots || admittedChunk.pool !== pool)) return null;
  const first = state.packageCandidates.get(key) || null;
  const nextCandidate = createPackagePoolCandidate(key, owner, object, geometry, material, label, poolReleases);

  if (!hasPackageSlots && !first) {
    installPackagePoolCandidate(state, nextCandidate);
    return object;
  }

  // An explicitly matched port/starboard nozzle already has two independently posed draws in
  // its first owner. Other same-owner repetitions still wait for a distinct ship boundary.
  if (!hasPackageSlots && first?.owner === owner && !isPairedRetroNozzle(first.object, object)) return object;

  const live = authoredRuntimeState();
  // New chunks wait for exact GPU admission in every mode: publishing one mid-flight used to skip
  // the compile, and the pooled InstancedMesh then linked its instanced variant inside the first
  // visible draw (station-approach bloomScene brick). During liveSectorGpuAdmission the in-scene
  // census compiles immediate publications, so only that window may publish before admission.
  const deferNewChunkPublication = !(live && live.render && live.render.liveSectorGpuAdmission === true);
  const allocations = [];
  try {
    if (!hasPackageSlots && first) {
      allocations.push(allocateInstance(
        scene,
        first.owner,
        first.object,
        first.geometry,
        first.object.material || first.material,
        first.label,
        {
          deferNewChunkPublication,
          initializeVisibleMatrix: true,
          deferProxyActivation: deferNewChunkPublication,
          activateProxy: () => promoteRenderPackageMeshToPoolProxy(first.object, key),
          packageCandidate: first,
          releaseScope: first.releaseScope,
        },
      ));
    }
    allocations.push(allocateInstance(scene, owner, object, geometry, material, label, {
      admittedChunk,
      deferNewChunkPublication,
      deferProxyActivation: deferNewChunkPublication,
      activateProxy: () => promoteRenderPackageMeshToPoolProxy(object, key),
      packageCandidate: nextCandidate,
      releaseScope: poolReleases,
    }));

    const immediateByChunk = new Map();
    for (const allocation of allocations) {
      if (allocation.admission) continue;
      let handles = immediateByChunk.get(allocation.slot.chunk);
      if (!handles) immediateByChunk.set(allocation.slot.chunk, handles = []);
      handles.push(allocation);
    }
    for (const handles of immediateByChunk.values()) {
      activatePackageSlotsTransaction(handles[0].slot.chunk, handles.map((handle) => handle.slot));
    }
  } catch (error) {
    for (const allocation of allocations) {
      restoreDirectPackageMesh(allocation.slot.proxy, false);
      allocation.rollback();
    }
    if (first) installPackagePoolCandidate(state, first);
    throw error;
  }

  // Candidate retirement is the transaction commit: every required slot exists and any already-
  // admitted chunk transfer succeeded, while new chunks remain direct until exact GPU admission.
  if (first && state.packageCandidates.get(key) === first) state.packageCandidates.delete(key);

  const orphanOptions = livePoolAdmissionOptions(scene);
  for (const allocation of allocations) {
    if (!allocation?.admission) continue;
    if (poolAdmissions) {
      poolAdmissions.add(allocation.admission);
      // A composition collecting this admission owns its prepare/publish or abort path.
      // An orphan pump must not steal a still-composing hidden boundary's publication.
      allocation.admission.boundaryManaged = true;
    }
    // A promotion outside composition has no boundary collector to settle its admission;
    // only that unclaimed path belongs to the orphan pump.
    if (!allocation.admission.boundaryManaged) drivePoolAdmissionIfUnclaimed(allocation.admission, orphanOptions);
  }
  return object;
}

/**
 * The renderer's compile/residency seam for pool chunks created outside a boundary admission â€”
 * e.g. package-instance primitives pooled by instantiatePart. Returns null when no live renderer
 * can compile, in which case the chunk must publish immediately (the loading census admits it).
 */
function livePoolAdmissionOptions(scene) {
  const runtime = authoredRuntimeFor(scene);
  const live = readAuthoredRuntime(runtime);
  const renderGeneration = live?.render?.admissionRunGeneration;
  const recovery = live?.render?.contextRecovery;
  const contextGeneration = recovery?.generation;
  const run = live?.run;
  const isRuntimeCurrent = () => !runtime || (readAuthoredRuntime(runtime) === live
    && live.run === run && live.render === render && render.admissionRunGeneration === renderGeneration
    && render.contextRecovery === recovery && recovery?.generation === contextGeneration);
  const render = live && live.render;
  if (!render || typeof render.compileObjectPipelines !== 'function') return null;
  return {
    getAuthoredRuntimeState: () => readAuthoredRuntime(runtime),
    isResidencyOwnerActive: isRuntimeCurrent,
    prepareAuthoredPipelines: (root) => render.compileObjectPipelines(root),
    prepareAuthoredGpuResidency: typeof render.prepareAuthoredGpuResidency === 'function'
      ? (root) => render.prepareAuthoredGpuResidency(root, {})
      : null,
    yieldBetweenGpuStages: live.mode === 'flight',
    yieldToNextPresent: typeof render.yieldToNextPresent === 'function'
      ? () => render.yieldToNextPresent()
      : null,
  };
}

/**
 * Drive an admission to activation when the caller's boundary prepare may never run. Safe to race
 * with a boundary prepare: prepareRenderPackagePoolAdmission memoizes on admission.preparation.
 * Orphan drives run one at a time behind a present yield so a burst of same-type compositions
 * cannot stack several compile+touch passes into a single frame, and a still-pending boundary
 * prepare gets a full present to claim the admission before the orphan lane spends the work.
 */
let poolAdmissionOrphanPump = Promise.resolve();
let poolAdmissionLateSkips = 0;
function drivePoolAdmissionIfUnclaimed(admission, options) {
  if (!admission || !options || admission.boundaryManaged || admission.prepared || admission.activated || admission.cancelled) return;
  poolAdmissionOrphanPump = poolAdmissionOrphanPump.then(async () => {
    if (typeof options.yieldToNextPresent === 'function') {
      try { await options.yieldToNextPresent(); } catch { /* present wait is pacing only */ }
    }
    if (admission.boundaryManaged || admission.preparation || admission.prepared || admission.activated || admission.cancelled) return;
    const live = options.getAuthoredRuntimeState();
    const lastDt = live && live.render && live.render.lastPresentDtMs;
    const baselineMs = updatePresentDtBaselineMs(lastDt);
    const gate = shouldStartHeavyAdmissionEventually(
      lastDt,
      poolAdmissionLateSkips,
      { baselineMs },
    );
    // The consult and the spend are a yield apart, and the spend is a whole
    // compile+touch pass â€” a forced start on an already-spent forced wallet
    // re-arms the pump instead of paying it; the skip streak stays
    // uncommitted so the next consult re-earns the start at once.
    const startAllowed = gate.start && forcedFrameSpend() < FORCED_FRAME_BUDGET_MS;
    if (!startAllowed) {
      if (!gate.start) poolAdmissionLateSkips = gate.skippedCount;
      drivePoolAdmissionIfUnclaimed(admission, options);
      return;
    }
    poolAdmissionLateSkips = gate.skippedCount;
    // The consult released a whole compile+touch pass a yield ago â€” settle-time
    // debit is the honest accounting for an async forced unit, MINUS the work
    // already charged inside the span: the prepare's own paced debits and any
    // other forced lane running inside the await post to the ledgers
    // themselves, and pure wait time is not spend. Charging the gross window
    // again double-counts all of it on forced (over-throttle under storms).
    const poolStarted = monotonicNow();
    const poolPacedBefore = pacedFrameSpend();
    const poolForcedBefore = forcedFrameSpend();
    await prepareRenderPackagePoolAdmission(admission, options);
    activateRenderPackagePoolAdmission(admission);
    const poolResidual = (monotonicNow() - poolStarted)
      - Math.max(0, pacedFrameSpend() - poolPacedBefore)
      - Math.max(0, forcedFrameSpend() - poolForcedBefore);
    if (poolResidual > 0) {
      noteForcedFrameSpend(Math.min(poolResidual, FORCED_FRAME_BUDGET_MS));
    }
  }).catch((error) => {
    // A mid-preparation cancellation is the owner-gone race, not a defect â€” keep it off the
    // warning channel the same way the boundary path classifies 'owner became inactive'.
    if (admission && admission.cancelled === true) {
      try { console.info('[partsLibrary] pooled chunk admission failed', error); } catch { /* diagnostics only */ }
    } else {
      try { console.warn('[partsLibrary] pooled chunk admission failed', error); } catch { /* diagnostics only */ }
    }
  });
}

function createPackagePoolCandidate(key, owner, object, geometry, material, label, releaseScope = null) {
  return { key, owner, object, geometry, material, label, releaseScope };
}

function installPackagePoolCandidate(state, candidate) {
  if (!state || !candidate) return false;
  state.packageCandidates.set(candidate.key, candidate);
  restoreDirectPackageMesh(candidate.object, true);
  candidate.object.userData.spacefaceInstancePoolKey = candidate.key;
  if (candidate.releaseRegistered !== true) {
    candidate.releaseRegistered = true;
    registerScopedPoolRelease(candidate.owner, () => {
      if (state.packageCandidates.get(candidate.key) === candidate) {
        state.packageCandidates.delete(candidate.key);
      }
    }, candidate.releaseScope);
  }
  return true;
}

function promoteRenderPackageMeshToPoolProxy(object, key) {
  // Keep visibility true: pool visibility follows this exact object's ancestor/LOD chain. Suppress
  // only direct Mesh submission so the same object can remain in planNodes/nodes/anchors maps while
  // the scene-level InstancedMesh owns the draw. Geometry/material stay attached for bounds,
  // texture-residency collection, diagnostics, and semantic inspection.
  object.isMesh = false;
  object.userData = {
    ...(object.userData || {}),
    spacefaceInstanceProxy: true,
    spacefaceRenderPackagePooled: true,
    spacefaceInstancePoolKey: key,
  };
  delete object.userData.spacefacePackagePoolCandidate;
  return object;
}

function packageMeshMatrixInPartSpace(object, partRoot) {
  const matrix = object.matrix.clone();
  for (let node = object.parent; node && node !== partRoot; node = node.parent) {
    matrix.premultiply(node.matrix);
  }
  return matrix;
}

function retirePackagePoolCandidate(scene, object) {
  const key = object && object.userData && object.userData.spacefaceInstancePoolKey;
  if (!key || !scene) return;
  const state = sceneState(scene);
  const candidate = state && state.packageCandidates && state.packageCandidates.get(key);
  // A merged mesh must retire its candidacy: a later cross-root repeat would otherwise promote
  // this object into a pooled draw on top of the batch that already draws it.
  if (candidate && candidate.object === object) state.packageCandidates.delete(key);
}

// Same suppress-direct-submission contract as promoteRenderPackageMeshToPoolProxy: the node keeps
// its place in planNodes/hierarchy for bounds, texture residency, and inspection while the merged
// static batch owns the draw.
function demotePackageMeshToStaticBatch(object) {
  object.isMesh = false;
  object.userData = {
    ...(object.userData || {}),
    spacefaceStaticBatchProxy: true,
  };
  delete object.userData.spacefacePackagePoolCandidate;
  return object;
}

function restoreDirectPackageMesh(object, asCandidate) {
  if (!object) return object;
  object.isMesh = true;
  object.userData = { ...(object.userData || {}) };
  delete object.userData.spacefaceInstanceProxy;
  delete object.userData.spacefaceRenderPackagePooled;
  delete object.userData.spacefacePackagePoolCandidate;
  delete object.userData.spacefaceInstancePoolChunk;
  delete object.userData.spacefaceInstancePoolSlot;
  if (asCandidate) {
    object.userData.spacefacePackagePoolCandidate = true;
  } else {
    delete object.userData.spacefaceInstancePoolKey;
  }
  return object;
}

function prepareRenderPackagePoolAdmission(admission, options) {
  if (!admission || admission.cancelled) {
    return Promise.resolve({ skipped: true, reason: 'package pool admission cancelled' });
  }
  if (admission.prepared) return Promise.resolve(admission.result);
  if (!admission.preparation) {
    const ownerIsActive = options && options.isResidencyOwnerActive;
    const isResidencyOwnerActive = () => admission.cancelled !== true
      && (typeof ownerIsActive !== 'function' || ownerIsActive() === true);
    isResidencyOwnerActive.ownerSnapshot = () => {
      let requestedOwnerActive = true;
      let requestedOwner = null;
      if (typeof ownerIsActive === 'function') {
        try { requestedOwnerActive = ownerIsActive() === true; } catch { requestedOwnerActive = false; }
        try { requestedOwner = ownerIsActive.ownerSnapshot?.() || null; } catch (error) {
          requestedOwner = { snapshotError: String(error?.message || error) };
        }
      }
      let liveSlotCount = 0;
      const owners = new Set();
      for (const slot of admission.chunk.slots.values()) {
        if (slot.released) continue;
        liveSlotCount++;
        owners.add(slot.owner);
      }
      return {
        ownerType: 'render-package-pool-admission',
        cancelled: admission.cancelled === true,
        chunkRetired: admission.chunk.retired === true,
        poolRetiring: admission.chunk.pool.retirementPending === true,
        liveSlotCount,
        liveOwnerCount: owners.size,
        requestedOwnerActive,
        requestedOwner,
      };
    };
    admission.preparation = prepareAuthoredVisualPipelines(admission.target, {
      ...options,
      // A cancelled admission is a dead owner for this exact target: let an in-flight compile
      // settle, but never let it start a residency upload the retired chunk can never use. The
      // between-stage assert in prepareAuthoredVisualPipelines is the same abort the boundary's
      // entity-level predicate already drives.
      isResidencyOwnerActive,
    }).then((result) => {
      admission.result = result;
      admission.prepared = !admission.cancelled;
      return result;
    }, (error) => {
      // A later repeated root may retry the same still-hidden exact target. The already-live first
      // direct mesh remains untouched until one preparation succeeds.
      admission.preparation = null;
      // Cancellation mid-preparation is the chunk retiring, not a pipeline defect: the boundary
      // that shares this admission may be a live ship whose eligible mesh stays direct, so the
      // preparation resolves as skipped â€” the same verdict the entry check above returns when
      // cancellation lands before any GPU work starts.
      if (admission.cancelled === true) {
        return { skipped: true, reason: 'package pool admission cancelled' };
      }
      throw error;
    });
  }
  return admission.preparation;
}

function activateRenderPackagePoolAdmission(admission) {
  if (!admission || admission.cancelled || !admission.prepared || admission.activated) return false;
  const { chunk } = admission;
  const liveSlots = [...admission.slots].filter((slot) => !slot.released);
  if (!liveSlots.length) {
    admission.cancelled = true;
    return false;
  }

  // The exact InstancedMesh has completed both existing admission gates while detached and at zero
  // count. Commit every visible matrix first, then transfer renderer identity and scene publication
  // under one rollback guard so the accepted direct surface can never disappear on an exception.
  activatePackageSlotsTransaction(chunk, liveSlots, { publishTarget: true });
  for (const slot of liveSlots) slot.admission = null;
  delete chunk.mesh.userData.spacefacePackageAdmissionPending;
  chunk.packageAdmission = null;
  admission.slots.clear();
  admission.activated = true;
  return true;
}

function activatePackageSlotsTransaction(chunk, slots, options = {}) {
  const liveSlots = slots.filter((slot) => slot && !slot.released);
  if (!liveSlots.length) return false;
  const priorCount = chunk.mesh.count;
  const priorVisible = chunk.mesh.visible;
  const matrixSnapshots = liveSlots.map((slot) => ({
    slot,
    matrixInitialized: slot.matrixInitialized,
    matrixElements: slot.matrixElements.slice(),
    lastSubmitted: slot.lastSubmitted,
    visibleIndex: chunk.visibleIndices.has(slot.index),
    ownerSubmittedCount: slot.ownerState.submittedCount,
  }));

  try {
    for (const slot of liveSlots) {
      if (!visibleProxyChainReachesOwner(slot.proxy, slot.owner)) continue;
      slot.owner.updateWorldMatrix(true, true);
      if (setInstanceMatrixIfChanged(chunk, slot.index, slot, slot.proxy.matrixWorld)) {
        showChunkIndex(chunk, slot.index);
        if (!slot.lastSubmitted) slot.ownerState.submittedCount++;
        slot.lastSubmitted = true;
      }
    }
    chunk.mesh.count = highestSubmittedIndex(chunk) + 1;
    chunk.mesh.visible = chunk.mesh.count > 0;
    commitInstanceChunkMatrix(chunk);
  } catch (error) {
    rollbackPackageSlotMatrices(chunk, matrixSnapshots, priorCount, priorVisible);
    throw error;
  }

  const proxySnapshots = [];
  let published = false;
  try {
    for (const slot of liveSlots) {
      if (!slot.activateProxy) continue;
      proxySnapshots.push({ object: slot.proxy, isMesh: slot.proxy.isMesh, userData: slot.proxy.userData });
      slot.activateProxy();
    }
    if (options.publishTarget === true && !chunk.mesh.parent) {
      chunk.scene.add(chunk.mesh);
      const notes = chunk.scene.userData && chunk.scene.userData.shadowMeshNotes;
      if (notes && typeof notes.added === 'function') notes.added(chunk.mesh);
      published = true;
    }
    for (const slot of liveSlots) slot.activateProxy = null;
    return true;
  } catch (error) {
    if (published || chunk.mesh.parent === chunk.scene) {
      chunk.mesh.removeFromParent();
      const notes = chunk.scene.userData && chunk.scene.userData.shadowMeshNotes;
      if (notes && typeof notes.removed === 'function') notes.removed(chunk.mesh);
    }
    for (let index = proxySnapshots.length - 1; index >= 0; index--) {
      const snapshot = proxySnapshots[index];
      snapshot.object.isMesh = snapshot.isMesh;
      snapshot.object.userData = snapshot.userData;
    }
    rollbackPackageSlotMatrices(chunk, matrixSnapshots, priorCount, priorVisible);
    throw error;
  }
}

function rollbackPackageSlotMatrices(chunk, snapshots, priorCount, priorVisible) {
  for (const snapshot of snapshots) {
    const { slot } = snapshot;
    slot.matrixInitialized = snapshot.matrixInitialized;
    slot.matrixElements.set(snapshot.matrixElements);
    slot.lastSubmitted = snapshot.lastSubmitted;
    slot.ownerState.submittedCount = snapshot.ownerSubmittedCount;
    if (snapshot.visibleIndex) showChunkIndex(chunk, slot.index);
    else hideChunkIndex(chunk, slot.index);
    try {
      writeInstanceChunkMatrix(chunk, slot.index, snapshot.matrixInitialized
        ? new THREE.Matrix4().fromArray(snapshot.matrixElements)
        : ZERO_MATRIX);
    } catch { /* detached/rolled-back target remains non-rendering even if the injected write fails */ }
  }
  chunk.mesh.count = priorCount;
  chunk.mesh.visible = priorVisible;
  try { commitInstanceChunkMatrix(chunk); }
  catch { /* preserve the original activation failure */ }
}

function createBindings() {
  return {
    driveFans: [], driveCores: [], drivePlumes: [],
    navLights: [], sensorSlits: [], armor: [], secondary: [], decals: [],
    socketNames: new Set(),
    mounts: { cockpit: [], engine: [], fin: [] },
    lod: { lod0: [], lod1: [], lod2: [] },
    lodDynamicDetails: [],
    packagePoolAdmissions: new Set(),
    packagePoolReleases: new Set(),
    // ANI-00: MOTION_* pivots found while specializing (tests/debug), and the per-instance
    // authored-motion controllers bound from the package's verified motion bank.
    motionGroups: [],
    authoredMotions: [],
  };
}

function registerBinding(object, tags, bindings) {
  const renderable = object.isMesh || !!(object.userData && object.userData.spacefaceInstanceProxy);
  if (tags.drive === 'fan' && object.isMesh) bindings.driveFans.push(object);
  // These independent cores consume signed native actuation, never the generic speed driver.
  if (tags.drive === 'core' && object.isMesh
    && !/^(?:Place_|Hull_)?LOD[012]_HOOK_CERES_THRUSTER_/.test(object.name)) bindings.driveCores.push(object);
  if (tags.drive === 'plume' && object.isMesh) bindings.drivePlumes.push(object);
  if (tags.damageRole === 'navLight' && object.isMesh) bindings.navLights.push(object);
  if (tags.damageRole === 'sensor' && object.isMesh) bindings.sensorSlits.push(object);
  if (tags.damageRole === 'armor' && object.isMesh) bindings.armor.push(object);
  if (tags.damageRole === 'secondary' && renderable) bindings.secondary.push(object);
  if (tags.decal && object.isMesh) bindings.decals.push(object);
  if (tags.motionGroup) bindings.motionGroups.push(object);
  if (tags.mount && bindings.mounts[tags.mount]) bindings.mounts[tags.mount].push(object);
  if (renderable && tags.lod && bindings.lod[tags.lod]) bindings.lod[tags.lod].push(object);
  if (renderable && isLodDynamicDetail(tags)) bindings.lodDynamicDetails.push(object);
}

function isLodDynamicDetail(tags = {}) {
  return tags.drive === 'fan';
}

function requiresPerShipMesh(primitive) {
  const tags = primitive.tags;
  const material = primitive.material;
  return tags.instance === false || tags.canopy || !!tags.drive ||
    tags.damageRole === 'navLight' || tags.damageRole === 'sensor' || tags.damageRole === 'armor' || tags.decal ||
    material.transparent || material.transmission > 0 || material.depthWrite === false;
}

function completeDriveBinding(bindings) {
  const fan = bindings.driveFans[0] || null;
  const driveCore = bindings.driveCores[0] || null;
  const plume = bindings.drivePlumes[0] || null;
  if (!fan || !driveCore) return null;
  for (const driveFan of bindings.driveFans) kit.captureDrivePose(driveFan);
  for (const core of bindings.driveCores) kit.captureDrivePose(core);
  for (const drivePlume of bindings.drivePlumes) {
    normalizeAuthoredDrivePlume(drivePlume);
    kit.captureDrivePose(drivePlume);
    if (drivePlume.material) {
      drivePlume.material.transparent = true;
      drivePlume.material.depthWrite = false;
      if (!Number.isFinite(drivePlume.material.opacity)) drivePlume.material.opacity = 0.55;
    }
    drivePlume.castShadow = false;
    drivePlume.receiveShadow = false;
    drivePlume.renderOrder = Math.max(drivePlume.renderOrder || 0, 2);
  }
  return {
    fan,
    driveCore,
    plume,
    plumeMat: plume && plume.material || null,
    basePlumeOpacity: plume && plume.material && Number.isFinite(plume.material.opacity) ? plume.material.opacity : 0.55,
    flicker: false,
  };
}

function synchronizeSecondaryDrives(primary, bindings) {
  if (!primary || !primary.fan) return;
  const before = primary.fan.onBeforeRender;
  const primaryCorePose = kit.captureDrivePose(primary.driveCore);
  const primaryPlumePose = kit.captureDrivePose(primary.plume);
  const coreFactor = new THREE.Vector3(1, 1, 1);
  const plumeFactor = new THREE.Vector3(1, 1, 1);
  const secondaryCores = bindings.driveCores.slice(1).map((mesh) => ({
    mesh,
    pose: kit.captureDrivePose(mesh),
  }));
  const secondaryPlumes = bindings.drivePlumes.slice(1).map((mesh) => ({
    mesh,
    pose: kit.captureDrivePose(mesh),
  }));
  primary.fan.onBeforeRender = function synchronizedDrive(...args) {
    if (typeof before === 'function') before.apply(this, args);
    for (let i = 1; i < bindings.driveFans.length; i++) {
      bindings.driveFans[i].rotation.x = primary.fan.rotation.x;
    }
    if (primary.driveCore && primaryCorePose) {
      kit.readDrivePoseScaleFactors(primary.driveCore, primaryCorePose, coreFactor);
      for (const { mesh, pose } of secondaryCores) {
        kit.applyDrivePoseScale(mesh, pose, coreFactor);
      }
    }
    if (primary.plume && primaryPlumePose) {
      kit.readDrivePoseScaleFactors(primary.plume, primaryPlumePose, plumeFactor);
      for (const { mesh, pose } of secondaryPlumes) {
        kit.applyDrivePoseScale(mesh, pose, plumeFactor, { lockForwardEdgeX: true });
        if (mesh.material && primary.plume.material) {
          mesh.material.opacity = primary.plume.material.opacity;
        }
      }
    }
  };
}

function authoredLevels(record) {
  const levels = new Set();
  let alwaysVisible = false;
  for (const primitive of record.primitives) {
    if (primitive.tags.lod) levels.add(primitive.tags.lod);
    else alwaysVisible = true;
  }
  if (alwaysVisible) {
    levels.add('lod0'); levels.add('lod1'); levels.add('lod2');
  }
  return levels;
}

function installAuthoredLod(root, bindings, safetyCore, authoredHullLevels, wholeShip = false) {
  const baseUpdate = root.userData.updateLod;
  const levelsByPart = new Map();
  let appliedLevel = null;
  for (const [bucket, objects] of Object.entries(bindings.lod)) {
    for (const object of objects) {
      installStaticLodLeafMatrixUpdate(object);
      const key = lodPartKey(object);
      if (!levelsByPart.has(key)) levelsByPart.set(key, new Set());
      levelsByPart.get(key).add(bucket);
    }
  }
  root.userData.updateLod = function updateComposedLod(level) {
    const requested = normalizeRequestedLod(level);
    root.userData.authoredLod = requested;
    if (requested === appliedLevel) return;
    appliedLevel = requested;
    if (typeof baseUpdate === 'function') baseUpdate(level);
    for (const [bucket, objects] of Object.entries(bindings.lod)) {
      for (const object of objects) {
        object.visible = bucket === closestAvailableLod(requested, levelsByPart.get(lodPartKey(object)));
      }
    }
    for (const object of bindings.lodDynamicDetails) {
      const tags = object && object.userData && object.userData.spacefaceTags || {};
      const baseVisible = !tags.lod || tags.lod === closestAvailableLod(requested, levelsByPart.get(lodPartKey(object)));
      object.visible = baseVisible && requested !== 'lod2';
    }
    const visibleAuthoredHullLevel = closestAvailableLod(requested, authoredHullLevels);
    if (safetyCore) {
      safetyCore.visible = !wholeShip && !authoredHullLevels.has(visibleAuthoredHullLevel);
    }
    if (root.userData.damageState === 'critical') {
      for (const secondary of bindings.secondary) secondary.visible = false;
    }
  };
}

function lodPartKey(object) {
  return object && object.userData && object.userData.spacefacePartUrl || (object && object.uuid) || 'unknown';
}

function closestAvailableLod(requested, available) {
  if (!available || available.has(requested)) return requested;
  if (requested === 'lod2' && available.has('lod1')) return 'lod1';
  if (available.has('lod0')) return 'lod0';
  if (available.has('lod1')) return 'lod1';
  return 'lod2';
}

// -------------------------------------------------------------------------------------------------
// Scene-level instance pools. A ship owns transform proxies; pools own the draw calls. Removal of the
// stable ship root releases all of its slots immediately, so hot reload/rebuild cannot leave ghosts.
// -------------------------------------------------------------------------------------------------
function allocateInstance(scene, owner, proxy, geometry, material, label, options = {}) {
  const state = sceneState(scene);
  const key = instancePoolKey(geometry, material);
  let pool = state.pools.get(key);
  const poolIsNew = !pool;
  if (!pool) {
    pool = { chunks: [], geometry, material, label, key, scene };
  }
  let chunk = options.admittedChunk
    ?? pool.chunks.find((candidate) => candidate.free.length || candidate.next < INSTANCE_CHUNK_SIZE);
  if (!chunk) {
    try {
      chunk = createInstanceChunk(scene, pool, pool.chunks.length, {
        deferScenePublication: options.deferNewChunkPublication === true,
      });
    } catch (error) {
      if (poolIsNew) state.pools.delete(key);
      throw error;
    }
    pool.chunks.push(chunk);
    state.poolTopologyDirty = true;
  }
  if (poolIsNew) state.pools.set(key, pool);

  const index = chunk.free.length ? chunk.free.pop() : chunk.next++;
  const admission = chunk.packageAdmission || null;
  const slot = {
    proxy,
    owner,
    chunk,
    index,
    released: false,
    lastSubmitted: false,
    matrixInitialized: false,
    matrixElements: new Float32Array(16),
    admission,
    activateProxy: typeof options.activateProxy === 'function' ? options.activateProxy : null,
    packageCandidate: options.packageCandidate || null,
    ownerState: null,
    // The authored proxy is usually two or three nodes below its moving owner. Keep that
    // narrow branch so camera-cull sync can refresh the matrices it submits without walking
    // every dedicated mesh, marker, and VFX child under the ship root.
    instanceWorldPath: null,
  };
  try {
    chunk.slots.set(index, slot);
    state.poolTopologyDirty = true;
    let ownerState = state.ownerSlots.get(owner);
    if (!ownerState) {
      ownerState = { slots: new Set(), submittedCount: 0, dirty: true };
      state.ownerSlots.set(owner, ownerState);
    }
    ownerState.slots.add(slot);
    slot.ownerState = ownerState;
    proxy.userData = {
      ...(proxy.userData || {}),
      spacefaceInstancePoolKey: key,
      spacefaceInstancePoolChunk: chunk.ordinal,
      spacefaceInstancePoolSlot: index,
    };
    writeInstanceChunkMatrix(chunk, index, ZERO_MATRIX);
    if (admission) {
      admission.slots.add(slot);
    } else {
      if (slot.activateProxy && options.deferProxyActivation !== true) {
        slot.activateProxy();
        slot.activateProxy = null;
      }
      if (options.initializeVisibleMatrix === true && visibleProxyChainReachesOwner(proxy, owner)) {
        owner.updateWorldMatrix(true, true);
        if (setInstanceMatrixIfChanged(chunk, index, slot, proxy.matrixWorld)) {
          showChunkIndex(chunk, index);
          ownerState.submittedCount++;
          slot.lastSubmitted = true;
        }
      }
      chunk.mesh.count = highestSubmittedIndex(chunk) + 1;
      chunk.mesh.visible = chunk.mesh.count > 0;
    }
    commitInstanceChunkMatrix(chunk);
  } catch (error) {
    releaseInstanceSlot(state, pool, slot);
    throw error;
  }

  const release = () => {
    const retirements = [];
    if (slot.released) {
      const chunk = slot.chunk;
      if (chunk && !chunk.retired && state.retiringChunks.has(chunk)) {
        retirements.push(scheduleRetiredInstanceChunkFinalization(
          state, pool, chunk, chunk.packageAdmission, null,
        ));
      }
    } else {
      releaseInstanceSlot(state, pool, slot, { retirements, keepReleaseRegistration: true });
    }
    return retirements.length ? Promise.all(retirements) : true;
  };
  let registration;
  try {
    registration = registerScopedPoolRelease(owner, release, options.releaseScope);
    slot.releaseRegistration = registration;
  } catch (error) {
    release();
    throw error;
  }
  const rollback = () => {
    const result = releaseInstanceSlot(state, pool, slot, { skipPackageCollapse: true });
    registration.forget();
    return result;
  };
  return { release: registration.release, rollback, admission, slot };
}

function releaseInstanceSlot(state, pool, slot, options = {}) {
  if (!slot || slot.released) return false;
  slot.released = true;
  const { chunk, index, owner, ownerState } = slot;
  if (slot.lastSubmitted) {
    hideChunkIndex(chunk, index);
    ownerState.submittedCount = Math.max(0, ownerState.submittedCount - 1);
  }
  slot.lastSubmitted = false;
  if (slot.admission) slot.admission.slots.delete(slot);
  chunk.slots.delete(index);
  state.poolTopologyDirty = true;
  ownerState?.slots.delete(slot);
  if (ownerState && !ownerState.slots.size) {
    state.ownerSlots.delete(owner);
    state.activeFrameOwners.delete(owner);
  }
  chunk.free.push(index);
  try {
    writeInstanceChunkMatrix(chunk, index, ZERO_MATRIX);
    chunk.mesh.count = highestSubmittedIndex(chunk) + 1;
    chunk.mesh.visible = chunk.mesh.count > 0;
    commitInstanceChunkMatrix(chunk);
  } finally {
    const collapsed = options.skipPackageCollapse !== true && collapsePackagePoolIfUnique(state, pool, options);
    if (!collapsed) retireInstancePoolIfEmpty(state, pool, options);
  }
  if (options.keepReleaseRegistration !== true) slot.releaseRegistration?.forget();
  return true;
}

function visibleProxyChainReachesOwner(proxy, owner) {
  if (!proxy || !owner?.parent) return false;
  for (let current = proxy; current; current = current.parent) {
    if (current.visible === false) return false;
    if (current === owner) return true;
  }
  return false;
}

function createInstanceChunk(scene, pool, ordinal, options = {}) {
  const mesh = new THREE.InstancedMesh(pool.geometry, pool.material, INSTANCE_CHUNK_SIZE);
  mesh.name = `GLTFKit_InstancePool_${pool.label}_${ordinal}`;
  mesh.count = 0;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.frustumCulled = false; // world positions span the scene; source-geometry bounds are meaningless
  mesh.castShadow = !pool.material.transparent && pool.material.depthWrite !== false
    && !String(pool.label || '').startsWith('StandIn_');
  mesh.receiveShadow = !pool.material.transparent;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.spacefaceInstancePool = true;
  mesh.userData.spacefaceInstancePoolKey = pool.key;
  mesh.userData.spacefaceInstancePoolLabel = pool.label;
  mesh.userData.spacefaceInstancePoolChunk = ordinal;
  stampOpeningSubmissionPackage(mesh, {
    schema: 'spaceface.authoredInstancePoolProducer.v1',
    producer: 'parts-library-authored-instance-pool',
    label: pool.label,
    geometry: {
      type: pool.geometry && pool.geometry.type || 'BufferGeometry',
      attributes: Object.keys(pool.geometry?.attributes || {}).sort().map((name) => {
        const attribute = pool.geometry.attributes[name];
        return {
          name,
          itemSize: attribute && attribute.itemSize || 0,
          normalized: attribute && attribute.normalized === true,
        };
      }),
    },
    material: {
      type: pool.material && pool.material.type || 'Material',
      transparent: pool.material && pool.material.transparent === true,
      vertexColors: pool.material && pool.material.vertexColors === true,
    },
    instanceAbi: ['instanceMatrix'],
  }, {
    assetId: `authored-instance-pool-${pool.label}`,
    producer: 'parts-library-authored-instance-pool',
  });
  const dynamicBufferOwner = registerDynamicBufferOwner(scene, {
    id: `authored-instance-${mesh.id}`,
    mesh,
    attributes: [{ name: 'matrix', attribute: mesh.instanceMatrix }],
  });
  const chunk = {
    mesh,
    pool,
    slots: new Map(),
    visibleIndices: new Set(),
    highestVisibleIndex: -1,
    free: [],
    next: 0,
    dynamicBufferOwner,
    ordinal,
    scene,
    packageAdmission: null,
    matrixSerial: 0,
    submitPolicyMemo: null,
  };
  if (options.deferScenePublication === true) {
    chunk.packageAdmission = {
      target: mesh,
      chunk,
      slots: new Set(),
      preparation: null,
      prepared: false,
      activated: false,
      cancelled: false,
    };
    mesh.userData.spacefacePackageAdmissionPending = true;
  } else {
    scene.add(mesh);
    const notes = scene.userData && scene.userData.shadowMeshNotes;
    if (notes && typeof notes.added === 'function') notes.added(mesh);
  }
  retainStaticBatchGeometryForObject(mesh);
  return chunk;
}

function packagePoolSlots(pool) {
  if (!pool) return EMPTY_ARRAY;
  const slots = [];
  for (const chunk of pool.chunks) {
    for (const slot of chunk.slots.values()) {
      if (!slot.released && slot.packageCandidate) slots.push(slot);
    }
  }
  return slots;
}

function collapsePackagePoolIfUnique(state, pool, options = {}) {
  const slots = packagePoolSlots(pool);
  if (!slots.length || new Set(slots.map((slot) => slot.owner)).size >= 2) return false;
  if (slots.length === 2 && isPairedRetroNozzle(slots[0].proxy, slots[1].proxy)) return false;
  const candidate = slots[0].packageCandidate;
  for (const slot of slots) restoreDirectPackageMesh(slot.proxy, false);
  for (const slot of slots) {
    releaseInstanceSlot(state, pool, slot, {
      skipPackageCollapse: true,
      retirements: options.retirements,
    });
  }
  if (candidate?.owner?.parent) installPackagePoolCandidate(state, candidate);
  return true;
}

function retireInstancePoolIfEmpty(state, pool, options = {}) {
  if (!pool || pool.chunks.some((chunk) => chunk.slots.size > 0)) return false;
  const retirements = Array.isArray(options.retirements) ? options.retirements : null;
  if (pool.retirementPending) {
    if (retirements) {
      for (const chunk of pool.chunks) {
        if (chunk.retirementPromise) retirements.push(chunk.retirementPromise);
      }
    }
    return true;
  }
  pool.retirementPending = true;
  if (state.pools.get(pool.key) === pool) state.pools.delete(pool.key);
  state.poolTopologyDirty = true;
  const immediateErrors = [];
  for (const chunk of [...pool.chunks]) {
    state.retiringChunks.add(chunk);
    const admission = chunk.packageAdmission || null;
    if (admission) {
      admission.cancelled = true;
      admission.slots.clear();
      delete chunk.mesh.userData.spacefacePackageAdmissionPending;
    }
    if (admission && admission.preparation && !admission.prepared) {
      // GPU compilation/upload still owns this exact target. Logical cancellation is immediate, but
      // object/dynamic-buffer disposal must wait for that admitted work to settle.
      const retirement = scheduleRetiredInstanceChunkFinalization(
        state, pool, chunk, admission, admission.preparation,
      );
      if (retirements) retirements.push(retirement);
    } else {
      try { finalizeRetiredInstanceChunk(state, pool, chunk, admission); }
      catch (error) { immediateErrors.push(error); }
    }
  }
  if (immediateErrors.length) {
    throw new AggregateError(immediateErrors, `Instance pool ${pool.key} retirement failed`);
  }
  return true;
}

function scheduleRetiredInstanceChunkFinalization(state, pool, chunk, admission, barrier) {
  if (!chunk || chunk.retired) return Promise.resolve(chunk);
  if (chunk.retirementSettling && chunk.retirementPromise) return chunk.retirementPromise;
  chunk.retirementSettling = true;
  const ready = barrier
    ? Promise.resolve(barrier).then(() => null, () => null)
    : Promise.resolve();
  const retirement = ready.then(() => finalizeRetiredInstanceChunk(state, pool, chunk, admission));
  chunk.retirementPromise = retirement.then(
    (value) => {
      chunk.retirementSettling = false;
      chunk.retirementError = null;
      return value;
    },
    (error) => {
      chunk.retirementSettling = false;
      chunk.retirementError = error;
      throw error;
    },
  );
  chunk.retirementPromise.catch(() => null);
  return chunk.retirementPromise;
}

function finalizeRetiredInstanceChunk(state, pool, chunk, admission) {
  if (!chunk || chunk.retired) return chunk;
  const cleanupErrors = [];
  const attempt = (cleanup) => {
    try { cleanup(); }
    catch (error) { cleanupErrors.push(error); }
  };
  if (chunk.dynamicBufferOwner) {
    attempt(() => {
      unregisterDynamicBufferOwner(chunk.dynamicBufferOwner);
      chunk.dynamicBufferOwner = null;
    });
  }
  if (chunk.meshRemoved !== true) {
    attempt(() => {
      const wasMounted = chunk.mesh.parent != null;
      chunk.mesh.removeFromParent();
      const notes = chunk.scene.userData && chunk.scene.userData.shadowMeshNotes;
      if (wasMounted && notes && typeof notes.removed === 'function') notes.removed(chunk.mesh);
      chunk.meshRemoved = true;
    });
  }
  if (chunk.meshDisposed !== true) {
    attempt(() => {
      chunk.mesh.dispose();
      chunk.meshDisposed = true;
    });
  }
  attempt(() => releaseStaticBatchGeometryForObject(chunk.mesh));
  // Registry removal is unconditional: a failed GPU-side cleanup must still retire the
  // chunk. Otherwise the half-finalized chunk stays pinned in retiringChunks/pool.chunks
  // forever â€” detached from the scene but holding its slots, mesh, and pool alive.
  chunk.retired = true;
  if (chunk.packageAdmission === admission) chunk.packageAdmission = null;
  state.affectedChunks.delete(chunk);
  state.retiringChunks.delete(chunk);
  chunk.slots.clear();
  chunk.visibleIndices.clear();
  chunk.highestVisibleIndex = -1;
  chunk.free.length = 0;
  const index = pool.chunks.indexOf(chunk);
  if (index >= 0) pool.chunks.splice(index, 1);
  if (cleanupErrors.length) {
    throw new AggregateError(cleanupErrors, `Instance chunk ${chunk.mesh?.name || chunk.ordinal} cleanup failed`);
  }
  return chunk;
}

function writeInstanceChunkMatrix(chunk, index, matrix) {
  assertDynamicBufferOwnerWritable(chunk.dynamicBufferOwner);
  chunk.mesh.setMatrixAt(index, matrix);
  // Every visibleIndices add/remove pairs with a write through this choke point, so the
  // serial versions the submitted-matrix contents the chunk submit-policy verdict reads.
  chunk.matrixSerial = (chunk.matrixSerial || 0) + 1;
  markDynamicBufferItems(chunk.dynamicBufferOwner, AUTHORED_INSTANCE_MATRIX, index);
}

function commitInstanceChunkMatrix(chunk) {
  if (chunk.dynamicBufferOwner) {
    commitDynamicBufferOwner(chunk.dynamicBufferOwner, chunk.mesh.count);
  } else {
    chunk.mesh.instanceMatrix.needsUpdate = true;
  }
}

function syncSceneState(state, opts = {}) {
  const stats = resetPoolStats(state);
  if (!state.pools.size) return stats;
  const context = buildInstanceCullContext(state, opts);
  readCachedPoolTopology(state, stats);
  if (context.frameBounded) {
    syncSceneStateFromFrame(state, context, stats);
  } else {
    syncSceneStateFallback(state, context, stats);
    finalizePoolStats(state, stats);
  }
  stats.avgPoolOccupancy = stats.pools > 0 ? stats.pooledInstanceSlots / stats.pools : 0;
  return stats;
}

function syncSceneStateFromFrame(state, context, stats) {
  const affectedChunks = state.affectedChunks;
  affectedChunks.clear();
  const nextOwners = state.nextFrameOwners;
  nextOwners.clear();
  const shareProxyAncestors = globalThis.__sfRfx?.retainedAuthoredProxyPaths !== false;

  for (const record of context.authoredRecords) {
    const owner = record && record.mesh;
    const ownerState = owner && state.ownerSlots.get(owner);
    if (!owner || !ownerState) continue;
    context.recordsByOwner.set(owner, record);
    nextOwners.add(owner);
    // Sightline-duck: the owner root's y moved outside the pose path, so the frame record is
    // clean while every descendant matrixWorld changed. Track the applied depth per owner.
    const occluderSink = context.occluderSinks ? context.occluderSinks.get(owner) || 0 : 0;
    const occluderMoved = occluderSink !== (ownerState.occluderSink || 0);
    if (occluderMoved) ownerState.occluderSink = occluderSink;
    const needsSync = context.cameraDirty
      || record.renderDirty === true
      || ownerState.dirty
      || occluderMoved
      || !state.activeFrameOwners.has(owner);
    if (!needsSync) {
      stats.matrixReuses += ownerState.submittedCount;
      continue;
    }
    const sharedAncestors = shareProxyAncestors && ownerState.slots.size > 1
      ? (state.refreshedProxyAncestors ||= new Set()) : null;
    try {
      syncOwnerSlots(ownerState, context, stats, affectedChunks, false, sharedAncestors);
    } finally {
      sharedAncestors?.clear();
    }
  }

  // Owners omitted from this frame were hidden, culled, destroyed, or replaced. Clear only those
  // previously-active owners instead of rescanning every pool/chunk/slot for ghosts.
  for (const owner of state.activeFrameOwners) {
    if (nextOwners.has(owner)) continue;
    const ownerState = state.ownerSlots.get(owner);
    if (ownerState) syncOwnerSlots(ownerState, context, stats, affectedChunks, true);
  }

  for (const chunk of affectedChunks) finalizeInstanceChunk(chunk, true, stats, context);
  const previousOwners = state.activeFrameOwners;
  state.activeFrameOwners = nextOwners;
  state.nextFrameOwners = previousOwners;
  state.nextFrameOwners.clear();
  // The topology counters describe the start of sync. Consolidation can change the
  // final mesh flags, and an owner update can change the registered topology.
  const countWithPolicy = !state.poolTopologyDirty
    && !context.consolidateOpaqueBatches && state.opaqueBatch.consolidatedChunks.size === 0;
  applyInstanceChunkPolicies(state, context, countWithPolicy ? stats : null);
  consolidateOpaqueInstanceChunks(state, context);
  if (!countWithPolicy || state.poolTopologyDirty) finalizePoolStats(state, stats);
}

function syncSceneStateFallback(state, context, stats) {
  for (const pool of state.pools.values()) {
    for (const chunk of pool.chunks) syncInstanceChunk(chunk, context, stats);
  }
  state.activeFrameOwners.clear();
  consolidateOpaqueInstanceChunks(state, context);
}

function syncInstanceChunk(chunk, context, stats) {
  let dirty = false;
  for (const slot of chunk.slots.values()) {
    if (slot.released) continue;
    stats.slotsVisited++;
    if (syncInstanceSlot(slot, context, stats, false)) dirty = true;
  }
  finalizeInstanceChunk(chunk, dirty, stats, context);
}

function syncOwnerSlots(ownerState, context, stats, affectedChunks, forceHidden, refreshedProxyAncestors = null) {
  stats.ownersVisited++;
  for (const slot of ownerState.slots) {
    if (!slot || slot.released) continue;
    stats.slotsVisited++;
    if (syncInstanceSlot(slot, context, stats, forceHidden, refreshedProxyAncestors)) affectedChunks.add(slot.chunk);
  }
  ownerState.dirty = false;
}

function syncInstanceSlot(slot, context, stats, forceHidden, refreshedProxyAncestors = null) {
  const chunk = slot.chunk;
  if (chunk.packageAdmission && !chunk.packageAdmission.activated) return false;
  const index = slot.index;
  const record = context.recordsByOwner && context.recordsByOwner.get(slot.owner);
  const visible = !forceHidden && isVisibleToOwner(
    slot.proxy, slot.owner, context, stats, record, slot, refreshedProxyAncestors,
  );
  if (!visible) {
    if (!slot.lastSubmitted) return false;
    writeInstanceChunkMatrix(chunk, index, ZERO_MATRIX);
    hideChunkIndex(chunk, index);
    slot.ownerState.submittedCount = Math.max(0, slot.ownerState.submittedCount - 1);
    slot.matrixInitialized = false;
    slot.lastSubmitted = false;
    return true;
  }

  let dirty = setInstanceMatrixIfChanged(chunk, index, slot, slot.proxy.matrixWorld);
  if (dirty) stats.matrixUploads++;
  else stats.matrixReuses++;
  if (!slot.lastSubmitted) {
    showChunkIndex(chunk, index);
    slot.ownerState.submittedCount++;
    dirty = true;
  }
  slot.lastSubmitted = true;
  return dirty;
}

function finalizeInstanceChunk(chunk, dirty, stats, context = null) {
  const nextCount = highestSubmittedIndex(chunk) + 1;
  if (chunk.mesh.count !== nextCount) {
    chunk.mesh.count = nextCount;
    dirty = true;
  }
  chunk.mesh.visible = nextCount > 0;
  if (dirty) {
    stats.dirtyChunks++;
    commitInstanceChunkMatrix(chunk);
  }
  applyInstanceChunkSubmitPolicy(chunk, {
    count: nextCount,
    playerX: context && context.playerX,
    playerZ: context && context.playerZ,
    castRadiusSq: context && context.castRadiusSq,
    castRadius: context && context.castRadius,
    refreshBounds: dirty || !!(context && context.cameraDirty),
  });
}

function applyInstanceChunkPolicies(state, context, stats) {
  const options = {
    count: 0,
    playerX: context.playerX,
    playerZ: context.playerZ,
    castRadiusSq: context.castRadiusSq,
    castRadius: context.castRadius,
    refreshBounds: false,
  };
  // Preserve the ordered budget for the unretained policy. A large displacement
  // can exhaust every chunk's slack at once; deferred chunks re-evaluate next frame.
  options.recomputeBudget = { remaining: 32 };
  const retainedShadow = globalThis.__sfRfx?.retainedChunkShadow !== false;
  const finalizedChunks = retainedShadow && state.affectedChunks.size > 0 ? state.affectedChunks : null;
  let submittedSlots = 0;
  let visiblePools = 0;
  let shadowChunks = 0;
  for (const pool of state.pools.values()) {
    let poolSubmitted = 0;
    for (const chunk of pool.chunks) {
      const submitted = chunk.visibleIndices.size;
      if (stats) poolSubmitted += submitted;
      const mesh = chunk.mesh;
      if (!mesh) continue;
      options.count = mesh.count;
      // Finalization applied the retained policy with this same player position
      // and cast radius. Dormant chunks already have the required flags.
      if (!finalizedChunks?.has(chunk) && !(retainedShadow && submitted === 0 && options.count === 0
        && mesh.visible === false && mesh.castShadow === false && mesh.frustumCulled === false)) {
        applyInstanceChunkSubmitPolicy(chunk, options);
      }
      if (stats && mesh.visible && mesh.castShadow) shadowChunks++;
    }
    if (poolSubmitted > 0) visiblePools++;
    submittedSlots += poolSubmitted;
  }
  if (stats) {
    stats.submittedInstanceSlots = submittedSlots;
    stats.visibleInstancePools = visiblePools;
    stats.offscreenInstancePools = state.poolTopology.occupiedPools - visiblePools;
    stats.shadowCastingInstanceChunks = shadowChunks;
  }
}

function consolidateOpaqueInstanceChunks(state, context) {
  if (!state.opaqueBatch) state.opaqueBatch = createOpaqueMaterialBatchState();
  const batchStats = syncOpaqueMaterialBatches(state.opaqueBatch, state.pools, {
    enabled: !!(context && context.consolidateOpaqueBatches),
    scene: state.scene,
    playerX: context && context.playerX,
    playerZ: context && context.playerZ,
    castRadiusSq: context && context.castRadiusSq,
    castRadius: context && context.castRadius,
    refreshBounds: !!(context && context.cameraDirty),
  });
  if (state.stats) {
    state.stats.opaqueBatches = batchStats.batches;
    state.stats.opaqueBatchInstances = batchStats.instances;
    state.stats.opaqueBatchHiddenChunks = batchStats.hiddenChunks;
  }
}

function showChunkIndex(chunk, index) {
  chunk.visibleIndices.add(index);
  if (chunk.highestVisibleIndex !== null && index > chunk.highestVisibleIndex) {
    chunk.highestVisibleIndex = index;
  }
}

function hideChunkIndex(chunk, index) {
  if (chunk.visibleIndices.delete(index) && chunk.highestVisibleIndex === index) {
    // Recompute only if the tail of the submitted range was removed.
    chunk.highestVisibleIndex = null;
  }
}

function highestSubmittedIndex(chunk) {
  if (chunk.highestVisibleIndex === null) {
    let highest = -1;
    for (const index of chunk.visibleIndices) if (index > highest) highest = index;
    chunk.highestVisibleIndex = highest;
  }
  return chunk.highestVisibleIndex;
}

function isVisibleToOwner(object, owner, context, stats, record = null, slot = null, refreshedProxyAncestors = null) {
  const ownerFrame = syncOwnerForInstanceFrame(owner, context, record);
  if (!ownerFrame.visible) {
    if (stats) stats.culledInstanceSlots++;
    return false;
  }
  // syncOwnerForInstanceFrame updates the owner and its ancestors, but deliberately does not
  // force the whole descendant tree. Instance proxies are the only descendants read by this
  // path; refresh each proxy's retained owner-to-leaf branch below instead of paying an
  // O(all-authored-children) updateWorldMatrix(false, true) traversal.
  if (slot && refreshedProxyAncestors) {
    const visible = syncNativeInstanceProxyPath(slot, owner, refreshedProxyAncestors);
    if (visible !== null) {
      if (!visible && stats) stats.hiddenInstanceSlots++;
      return visible;
    }
    // The original path can repair a reparent or invoke a custom updater. Let
    // subsequent slots refresh their ancestors after such a call.
    refreshedProxyAncestors.clear();
  }
  if (slot) updateInstanceProxyWorldPath(slot, owner);
  for (let current = object; current; current = current.parent) {
    if (!current.visible) {
      if (stats) stats.hiddenInstanceSlots++;
      return false;
    }
    if (current === owner) return true;
  }
  if (stats) stats.hiddenInstanceSlots++;
  return false;
}

function syncOwnerForInstanceFrame(owner, context, record = null) {
  if (!owner || !owner.parent || !context || !context.state) return HIDDEN_INSTANCE_OWNER_FRAME;
  if (context.frameBounded) {
    if (!record || record.visible === false || record.viewCulled === true) return HIDDEN_INSTANCE_OWNER_FRAME;
  }
  let cached = context.state.ownerVisibility.get(owner);
  if (cached && cached.frame === context.frame) return cached;

  owner.updateWorldMatrix(true, false);
  const visible = isOwnerInCullContext(owner, context);
  if (!cached) {
    cached = { frame: 0, visible: false };
    context.state.ownerVisibility.set(owner, cached);
  }
  cached.frame = context.frame;
  cached.visible = visible;
  return cached;
}

const nativeInstanceUpdateWorldMatrix = THREE.Object3D.prototype.updateWorldMatrix;
const nativeInstanceUpdateMatrix = THREE.Object3D.prototype.updateMatrix;

function syncNativeInstanceProxyPath(slot, owner, refreshedAncestors) {
  const path = slot.instanceWorldPath;
  const leafIndex = (path?.length ?? 0) - 1;
  if (leafIndex < 0 || path[leafIndex] !== slot.proxy) return null;
  let parent = owner;
  let visible = !!owner.visible;
  for (const node of path) {
    if (node?.parent !== parent || node.updateWorldMatrix !== nativeInstanceUpdateWorldMatrix
        || node.updateMatrix !== nativeInstanceUpdateMatrix) return null;
    if (!node.visible) visible = false;
    parent = node;
  }

  // The owner matrix is current. Preserve Three's parent-first products and
  // update the unique leaf, sharing only native ancestor work in this sweep.
  for (let i = 0; i < leafIndex; i++) {
    const ancestor = path[i];
    if (refreshedAncestors.has(ancestor)) continue;
    ancestor.updateWorldMatrix(false, false);
    refreshedAncestors.add(ancestor);
  }
  path[leafIndex].updateWorldMatrix(false, false);
  return visible;
}

function updateInstanceProxyWorldPath(slot, owner) {
  if (!slot || !owner || !slot.proxy) return false;
  let path = slot.instanceWorldPath;
  let valid = Array.isArray(path) && path.length > 0 && path[path.length - 1] === slot.proxy;
  if (valid) {
    let parent = owner;
    for (const node of path) {
      if (!node || node.parent !== parent) {
        valid = false;
        break;
      }
      parent = node;
    }
  }
  if (!valid) {
    const reverse = [];
    let node = slot.proxy;
    while (node && node !== owner) {
      reverse.push(node);
      node = node.parent;
    }
    if (node !== owner) {
      slot.instanceWorldPath = null;
      return false;
    }
    reverse.reverse();
    path = reverse;
    slot.instanceWorldPath = path;
  }
  for (const node of path) node.updateWorldMatrix(false, false);
  return true;
}

const INSTANCE_MATRIX_REUSE_EPSILON = 0.00001;

function instanceSlotPoseCurrent(slot) {
  const { chunk, index, matrixElements, proxy } = slot;
  const { array, itemSize } = chunk.mesh.instanceMatrix;
  const current = proxy.matrixWorld.elements;
  const offset = index * itemSize;
  for (let i = 0; i < 16; i++) {
    const uploaded = matrixElements[i];
    if (array[offset + i] !== uploaded || !Number.isFinite(current[i])
        || (uploaded !== Math.fround(current[i])
          && Math.abs(uploaded - current[i]) > INSTANCE_MATRIX_REUSE_EPSILON)) return false;
  }
  return true;
}

function setInstanceMatrixIfChanged(chunk, index, slot, matrix) {
  const elements = matrix && matrix.elements;
  if (!elements) return false;
  let changed = !slot.matrixInitialized;
  if (!changed) {
    for (let i = 0; i < 16; i++) {
      if (Math.abs(slot.matrixElements[i] - elements[i]) > INSTANCE_MATRIX_REUSE_EPSILON) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return false;
  for (let i = 0; i < 16; i++) slot.matrixElements[i] = elements[i];
  slot.matrixInitialized = true;
  writeInstanceChunkMatrix(chunk, index, matrix);
  return true;
}

function sceneState(scene) {
  let state = sceneStates.get(scene);
  if (!state) {
    state = {
      pools: new Map(),
      packageCandidates: new Map(),
      stats: createPoolStats(),
      ownerVisibility: new WeakMap(),
      ownerSlots: new Map(),
      activeFrameOwners: new Set(),
      nextFrameOwners: new Set(),
      affectedChunks: new Set(),
      poolTopologyDirty: true,
      poolTopology: {},
      retiringChunks: new Set(),
      preparedAuthoredRoots: new Map(),
      frameRecordsByOwner: new Map(),
      cullContext: createInstanceCullContext(),
      cameraState: { initialized: false, present: false, values: new Float64Array(32), projKey: null, farCullWu: null },
      syncFrame: 0,
      opaqueBatch: createOpaqueMaterialBatchState(),
      scene,
    };
    sceneStates.set(scene, state);
  }
  return state;
}

function instancePoolKey(geometry, material) {
  return instancePoolIdentity(geometry, material);
}

function createPoolStats() {
  return {
    pools: 0,
    chunks: 0,
    pooledInstanceSlots: 0,
    activeInstanceSlots: 0,
    submittedInstanceSlots: 0,
    visibleInstancePools: 0,
    offscreenInstancePools: 0,
    culledInstanceSlots: 0,
    hiddenInstanceSlots: 0,
    avgPoolOccupancy: 0,
    tinyPools: 0,
    dirtyChunks: 0,
    matrixUploads: 0,
    matrixReuses: 0,
    frameBounded: false,
    ownersVisited: 0,
    slotsVisited: 0,
  };
}

function normalizeAuthoredDrivePlume(plume) {
  if (!plume || plume.userData?.spacefaceDrivePlumeNormalized) return;
  plume.userData = plume.userData || {};
  plume.userData.spacefaceDrivePlumeNormalized = true;
  const sourceUrl = String(plume.userData.spacefacePartUrl || '').replace(/\\/g, '/').toLowerCase();
  const isVectorDrive = sourceUrl.endsWith('/engines/engine_vector.glb');
  // The vector-drive export uses a rounded volume suited to a close-up nozzle test. Mounted twice
  // on a flight-scale fighter, its broad emissive faces overlap into one clipped white disk. Keep
  // the authored mesh and animation, but give that specific drive a long, narrow exhaust profile
  // before the pose is captured. Other authored plumes retain the gentler continuity normalization.
  plume.scale.x *= isVectorDrive ? 1.65 : 1.45;
  plume.scale.y *= isVectorDrive ? 0.16 : 0.42;
  plume.scale.z *= isVectorDrive ? 0.16 : 0.42;
  const material = plume.material;
  if (!material) return;
  material.transparent = true;
  material.depthWrite = false;
  const opacityCeiling = isVectorDrive ? 0.22 : 0.42;
  const emissiveCeiling = isVectorDrive ? 0.68 : 1.05;
  material.opacity = Math.min(Number.isFinite(material.opacity) ? material.opacity : 0.55, opacityCeiling);
  if (Number.isFinite(material.emissiveIntensity)) material.emissiveIntensity = Math.min(material.emissiveIntensity, emissiveCeiling);
  material.needsUpdate = true;
}

function normalizeWaspDomeGlass(root, entity) {
  if (entity?.data?.defId !== 'ship_wasp' || !root?.traverse) return;
  root.traverse((object) => {
    if (!object?.isMesh || object.name !== 'Cockpit_Dome_Glass') return;
    const sourceUrl = String(object.userData?.spacefacePartUrl || '').replace(/\\/g, '/').toLowerCase();
    if (!sourceUrl.endsWith('/cockpits/cockpit_dome.glb')) return;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const normalized = sourceMaterials.map((source) => {
      if (!source || source.userData?.spacefaceWaspCanopyNormalized) return source;
      const material = cloneMaterialPreservingShaderHooks(source);
      material.name = 'SF_Wasp_Canopy_Glass';
      material.userData = { ...(source.userData || {}), spacefaceWaspCanopyNormalized: true };
      material.color?.setHex?.(0x163849);
      material.emissive?.setHex?.(0x0a2230);
      material.emissiveIntensity = Math.min(Number.isFinite(material.emissiveIntensity)
        ? material.emissiveIntensity : 0.45, 0.45);
      material.transparent = true;
      material.opacity = Math.min(Number.isFinite(material.opacity) ? material.opacity : 0.66, 0.66);
      material.depthWrite = false;
      if (Number.isFinite(material.roughness)) material.roughness = Math.min(Math.max(material.roughness, 0.18), 0.32);
      if (Number.isFinite(material.metalness)) material.metalness = Math.min(material.metalness, 0.18);
      material.needsUpdate = true;
      return material;
    });
    object.material = Array.isArray(object.material) ? normalized : normalized[0];
  });
}

function resetPoolStats(state) {
  const stats = state.stats || (state.stats = createPoolStats());
  stats.pools = 0;
  stats.chunks = 0;
  stats.pooledInstanceSlots = 0;
  stats.activeInstanceSlots = 0;
  stats.submittedInstanceSlots = 0;
  stats.visibleInstancePools = 0;
  stats.offscreenInstancePools = 0;
  stats.culledInstanceSlots = 0;
  stats.hiddenInstanceSlots = 0;
  stats.avgPoolOccupancy = 0;
  stats.tinyPools = 0;
  stats.shadowCastingInstanceChunks = 0;
  stats.opaqueBatches = 0;
  stats.opaqueBatchInstances = 0;
  stats.opaqueBatchHiddenChunks = 0;
  stats.dirtyChunks = 0;
  stats.matrixUploads = 0;
  stats.matrixReuses = 0;
  stats.frameBounded = false;
  stats.ownersVisited = 0;
  stats.slotsVisited = 0;
  return stats;
}

function primePoolStats(state, stats) {
  let occupiedPools = 0;
  for (const pool of state.pools.values()) {
    stats.pools++;
    stats.chunks += pool.chunks.length;
    let poolSlots = 0;
    for (const chunk of pool.chunks) poolSlots += chunk.slots.size;
    stats.pooledInstanceSlots += poolSlots;
    stats.activeInstanceSlots += poolSlots;
    if (poolSlots > 0) occupiedPools++;
    if (pool.chunks.length === 1 && poolSlots > 0 && poolSlots <= 3) stats.tinyPools++;
  }
  return occupiedPools;
}

function readCachedPoolTopology(state, stats) {
  const topology = state.poolTopology;
  if (state.poolTopologyDirty) {
    topology.pools = 0;
    topology.chunks = 0;
    topology.pooledInstanceSlots = 0;
    topology.activeInstanceSlots = 0;
    topology.tinyPools = 0;
    topology.occupiedPools = primePoolStats(state, topology);
    state.poolTopologyDirty = false;
  }
  stats.pools = topology.pools;
  stats.chunks = topology.chunks;
  stats.pooledInstanceSlots = topology.pooledInstanceSlots;
  stats.activeInstanceSlots = topology.activeInstanceSlots;
  stats.tinyPools = topology.tinyPools;
}

function finalizePoolStats(state, stats) {
  let submittedSlots = 0;
  let visiblePools = 0;
  let offscreenPools = 0;
  let shadowChunks = 0;
  for (const pool of state.pools.values()) {
    let submitted = 0;
    let poolSlots = 0;
    for (const chunk of pool.chunks) {
      submitted += chunk.visibleIndices.size;
      poolSlots += chunk.slots.size;
      if (chunk.mesh && chunk.mesh.visible && chunk.mesh.castShadow) shadowChunks++;
    }
    submittedSlots += submitted;
    if (submitted > 0) visiblePools++;
    else if (poolSlots > 0) offscreenPools++;
  }
  stats.submittedInstanceSlots = submittedSlots;
  stats.visibleInstancePools = visiblePools;
  stats.offscreenInstancePools = offscreenPools;
  stats.shadowCastingInstanceChunks = shadowChunks;
}

function instanceFarCullWuFromOpts(opts, camera) {
  const liveZoom = opts?.liveZoom == null ? NaN : Number(opts.liveZoom);
  const zoomOpt = Number.isFinite(liveZoom) ? liveZoom : Number(opts && opts.zoom);
  const tiltOpt = Number(opts && opts.tilt);
  const fovOpt = Number(opts && opts.fov);
  const aspectOpt = Number(opts && opts.aspect);
  const fov = Number.isFinite(fovOpt) ? fovOpt
    : (camera && Number.isFinite(camera.fov) ? camera.fov : 90);
  const aspect = Number.isFinite(aspectOpt) && aspectOpt > 0 ? aspectOpt
    : (camera && Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9);
  return tableInstanceFarCullWu(
    Number.isFinite(zoomOpt) ? zoomOpt : 330,
    Number.isFinite(fov) ? fov : 90,
    Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9,
    Number.isFinite(tiltOpt) && tiltOpt > 5 ? tiltOpt : 60,
  );
}

function buildInstanceCullContext(state, opts) {
  state.syncFrame = (state.syncFrame || 0) + 1;
  const entityFrame = opts && opts.entityFrame;
  const authoredRecords = Array.isArray(opts && opts.authoredRecords)
    ? opts.authoredRecords
    : (entityFrame && Array.isArray(entityFrame.authored) ? entityFrame.authored : null);
  const frameBounded = !!(entityFrame && Number.isFinite(entityFrame.frameId) && authoredRecords);
  const camera = opts && opts.camera;
  const recordsByOwner = state.frameRecordsByOwner;
  recordsByOwner.clear();
  const context = state.cullContext || (state.cullContext = createInstanceCullContext());
  context.state = state;
  context.frame = state.syncFrame;
  context.frameBounded = frameBounded;
  context.authoredRecords = authoredRecords || EMPTY_ARRAY;
  context.recordsByOwner = recordsByOwner;
  context.playerX = Number.isFinite(Number(opts && opts.playerX)) ? Number(opts.playerX) : 0;
  context.playerZ = Number.isFinite(Number(opts && opts.playerZ)) ? Number(opts.playerZ) : 0;
  context.castRadiusSq = Number.isFinite(Number(opts && opts.castRadiusSq))
    ? Number(opts.castRadiusSq)
    : null;
  context.castRadius = Number.isFinite(Number(opts && opts.castRadius))
    ? Number(opts.castRadius)
    : null;
  context.consolidateOpaqueBatches = opts && opts.consolidateOpaqueBatches === true;
  // Owner roots the camera-sightline duck moved this frame (renderer cameraOccluders.js). Their
  // proxies must re-submit even when pose/camera are otherwise clean â€” a ducked root changes
  // every descendant matrixWorld but touches no dirty flag the frame records carry.
  context.occluderSinks = opts && opts.occluderSinks instanceof Map ? opts.occluderSinks : null;
  // The cull distance also depends on live zoom/tilt, which can change without a
  // camera-matrix change. Round outward to a small world-space bin: this keeps small
  // zoom adjustments from revisiting every owner while never culling earlier than
  // the exact distance. At most one bin of extra distant geometry stays submitted.
  const farCullWu = Math.ceil(instanceFarCullWuFromOpts(opts, camera) / INSTANCE_FAR_CULL_BIN_WU)
    * INSTANCE_FAR_CULL_BIN_WU;
  const farCullChanged = state.cameraState.farCullWu !== farCullWu;
  state.cameraState.farCullWu = farCullWu;
  context.farCullWu = farCullWu;
  if (!camera || !camera.projectionMatrix || !camera.matrixWorldInverse) {
    state.stats.frameBounded = frameBounded;
    context.cameraDirty = captureCullCameraState(null, state.cameraState);
    context.camera = null;
    context.frustum = null;
    context.cameraPosition = null;
    return context;
  }
  camera.updateMatrixWorld();
  if (typeof camera.updateProjectionMatrix === 'function') {
    // Projection only changes with the camera's frustum params â€” recompute on drift
    // instead of unconditionally per frame.
    const projKey = `${camera.fov ?? ""}|${camera.aspect ?? ""}|${camera.left ?? ""}|${camera.right ?? ""}`
      + `|${camera.top ?? ""}|${camera.bottom ?? ""}|${camera.near ?? ""}|${camera.far ?? ""}|${camera.zoom ?? ""}`;
    if (state.cameraState.projKey !== projKey) {
      camera.updateProjectionMatrix();
      state.cameraState.projKey = projKey;
    }
  }
  context.cameraDirty = captureCullCameraState(camera, state.cameraState) || farCullChanged;
  CULL_PROJECTION.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  CULL_FRUSTUM.setFromProjectionMatrix(CULL_PROJECTION);
  state.stats.frameBounded = frameBounded;
  context.camera = camera;
  context.frustum = CULL_FRUSTUM;
  context.cameraPosition = camera.getWorldPosition(CULL_CAMERA_POSITION);
  return context;
}

function createInstanceCullContext() {
  return {
    state: null,
    frame: 0,
    frameBounded: false,
    authoredRecords: EMPTY_ARRAY,
    recordsByOwner: null,
    cameraDirty: true,
    camera: null,
    frustum: null,
    cameraPosition: null,
    playerX: 0,
    playerZ: 0,
    castRadiusSq: null,
    castRadius: null,
    consolidateOpaqueBatches: false,
    occluderSinks: null,
    farCullWu: INSTANCE_FAR_CULL_RADIUS,
  };
}

// Chase follow damping moves the camera every frame by <<1 WU. Exact matrix equality
// marked cameraDirty continuously, forcing every active authored-instance owner through
// syncOwnerSlots (frustum + matrix compare) under prepareFrame. Quantize translation to
// 0.25 WU and basis/projection to 1e-3 so micro-moves reuse the stable owner path; real
// pans/zooms still dirty.
const CAMERA_CULL_POS_QUANT_WU = 0.25;
const CAMERA_CULL_BASIS_EPS = 1e-3;
const INSTANCE_FAR_CULL_BIN_WU = 8;
// Bench-only: force exact matrix compare (pre-quantize residual).
let _cameraCullExactCompare = false;
export function setAuthoredInstanceCameraCullExactCompare(enabled) {
  _cameraCullExactCompare = enabled === true;
}

function quantizeCullCameraValue(value, index) {
  const n = Number(value) || 0;
  if (index === 12 || index === 13 || index === 14) {
    return Math.round(n / CAMERA_CULL_POS_QUANT_WU) * CAMERA_CULL_POS_QUANT_WU;
  }
  return Math.round(n / CAMERA_CULL_BASIS_EPS) * CAMERA_CULL_BASIS_EPS;
}

function captureCullCameraState(camera, snapshot) {
  const present = !!camera;
  let changed = !snapshot.initialized || snapshot.present !== present;
  snapshot.initialized = true;
  snapshot.present = present;
  if (!camera) return changed;
  const world = camera.matrixWorld && camera.matrixWorld.elements;
  const projection = camera.projectionMatrix && camera.projectionMatrix.elements;
  const exact = _cameraCullExactCompare;
  for (let index = 0; index < 16; index++) {
    const raw = world ? Number(world[index]) || 0 : 0;
    const value = exact ? raw : quantizeCullCameraValue(raw, index);
    if (snapshot.values[index] !== value) changed = true;
    snapshot.values[index] = value;
  }
  for (let index = 0; index < 16; index++) {
    const raw = projection ? Number(projection[index]) || 0 : 0;
    const value = exact ? raw : quantizeCullCameraValue(raw, -1);
    if (snapshot.values[index + 16] !== value) changed = true;
    snapshot.values[index + 16] = value;
  }
  return changed;
}

function isOwnerInCullContext(owner, context) {
  if (!context || !context.frustum || !context.cameraPosition) return true;
  CULL_SPHERE.center.setFromMatrixPosition(owner.matrixWorld);
  CULL_SPHERE.radius = owner.userData && owner.userData.spacefaceCullRadius || INSTANCE_FRUSTUM_PAD;
  const dx = CULL_SPHERE.center.x - context.cameraPosition.x;
  const dy = CULL_SPHERE.center.y - context.cameraPosition.y;
  const dz = CULL_SPHERE.center.z - context.cameraPosition.z;
  const far = (Number.isFinite(context.farCullWu) ? context.farCullWu : INSTANCE_FAR_CULL_RADIUS)
    + CULL_SPHERE.radius;
  return (dx * dx + dy * dy + dz * dz <= far * far) && context.frustum.intersectsSphere(CULL_SPHERE);
}

// A registration belongs both to the stable boundary and to the particular composed root.
// Forget both references only after successful release; failed async retirement stays retryable.
function registerScopedPoolRelease(owner, cleanup, scope) {
  let unregister = null;
  const forget = () => {
    if (unregister) { unregister(); unregister = null; }
    if (scope instanceof Set) scope.delete(release);
  };
  const release = () => {
    const result = cleanup();
    if (result && typeof result.then === 'function') return Promise.resolve(result).then(value => { forget(); return value; });
    forget();
    return result;
  };
  unregister = registerOwnerRelease(owner, release);
  if (scope instanceof Set) scope.add(release);
  return { release, forget };
}

export function registerOwnerRelease(owner, release) {
  let state = ownerReleaseState.get(owner);
  if (!state) {
    state = { releases: new Set(), pending: new Set(), errors: [] };
    state.listener = () => {
      // Never throw through Object3D's event dispatch: scene.remove() callers would see a
      // GPU cleanup failure abort their whole eviction sweep. Errors stay recorded and are
      // surfaced by releaseOwnerInstances; failed releases re-queue for that drain.
      if (!transferringOwnerInstances.has(owner)) drainOwnerReleaseCallbacks(state);
    };
    owner.addEventListener('removed', state.listener);
    ownerReleaseState.set(owner, state);
  }
  // Scope tag: the admission epoch minting this registration. Run-scoped drains only release
  // callbacks minted under their own epoch, so a stale run's cleanup cannot free pool slots
  // a newer epoch's live body is still presenting.
  release.__ownerReleaseScope = owner && owner.userData
    ? (owner.userData.admissionEpoch ?? null) : null;
  state.releases.add(release);
  return () => state.releases.delete(release);
}

export function releaseOwnerInstances(owner, expectedEpoch = null) {
  const state = ownerReleaseState.get(owner);
  if (!state) return Promise.resolve(true);
  drainOwnerReleaseCallbacks(state, expectedEpoch);
  const settlement = (async () => {
    while (state.pending.size) await Promise.allSettled([...state.pending]);
    if (state.errors.length) {
      const errors = state.errors.splice(0);
      throw new AggregateError(errors, 'Authored instance owner cleanup failed');
    }
    return true;
  })();
  settlement.catch(() => null);
  return settlement;
}

function drainOwnerReleaseCallbacks(state, expectedEpoch = null) {
  const callbacks = [...state.releases];
  if (expectedEpoch == null) {
    state.releases.clear();
  } else {
    for (const release of callbacks) {
      if (release.__ownerReleaseScope === expectedEpoch) state.releases.delete(release);
    }
  }
  const synchronousErrors = [];
  for (const release of callbacks) {
    if (expectedEpoch != null && release.__ownerReleaseScope !== expectedEpoch) continue;
    try {
      const result = release();
      if (!result || typeof result.then !== 'function') continue;
      let observed = null;
      observed = Promise.resolve(result).then(
        (value) => {
          state.pending.delete(observed);
          return value;
        },
        (error) => {
          state.pending.delete(observed);
          state.errors.push(error);
          state.releases.add(release);
          throw error;
        },
      );
      observed.catch(() => null);
      state.pending.add(observed);
    } catch (error) {
      synchronousErrors.push(error);
      state.errors.push(error);
      state.releases.add(release);
    }
  }
  return synchronousErrors;
}

/**
 * Real-object contract probe for the retained authored-instance frame path. It intentionally uses
 * the same private allocator, release listeners, visibility logic, InstancedMesh attribute, and
 * fallback sync as live authored ships; only the two tiny geometry proxies are synthetic.
 */
export function runAuthoredInstanceCameraDirtyMicrobench(options = {}) {
  const ownerCount = Math.max(2, Math.floor(Number(options.ownerCount) || 80));
  const frames = Math.max(10, Math.floor(Number(options.frames) || 2000));
  const jitterWu = Number.isFinite(Number(options.jitterWu)) ? Number(options.jitterWu) : 0.05;
  const exact = options.exactCameraDirty === true;
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owners = [];
  for (let i = 0; i < ownerCount; i++) {
    const owner = new THREE.Group();
    const proxy = new THREE.Object3D();
    owner.position.set((i % 20) * 40, 0, Math.floor(i / 20) * 40);
    owner.add(proxy);
    scene.add(owner);
    allocateInstance(scene, owner, proxy, geometry, material, 'CameraDirtyMicrobench');
    owners.push(owner);
  }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 8000);
  camera.position.set(0, 120, 180);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const poolState = sceneStates.get(scene);
  const frameFor = (frameId) => ({
    frameId,
    authored: owners.map((mesh) => ({
      mesh,
      visible: true,
      viewCulled: false,
      renderDirty: false,
    })),
  });
  const priorExact = _cameraCullExactCompare;
  _cameraCullExactCompare = exact;
  try {
    // Reset camera snapshot so the first capture matches the compare mode.
    if (poolState && poolState.cameraState) {
      poolState.cameraState.initialized = false;
      poolState.cameraState.values.fill(0);
      poolState.cameraState.projKey = null;
    }
    const prime = frameFor(0);
    syncAuthoredInstancePools(scene, {
      entityFrame: prime,
      authoredRecords: prime.authored,
      camera,
    });
    let dirtyFrames = 0;
    let ownersVisited = 0;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      camera.position.x += jitterWu * Math.sin(f * 0.17);
      camera.position.z += jitterWu * 0.5 * Math.cos(f * 0.13);
      camera.updateMatrixWorld(true);
      const entry = frameFor(f + 1);
      const stats = syncAuthoredInstancePools(scene, {
        entityFrame: entry,
        authoredRecords: entry.authored,
        camera,
      });
      if (poolState && poolState.cullContext && poolState.cullContext.cameraDirty) dirtyFrames++;
      ownersVisited += stats && Number(stats.ownersVisited) || 0;
    }
    const ms = performance.now() - t0;
    return {
      ownerCount,
      frames,
      jitterWu,
      exact,
      ms,
      dirtyFrames,
      dirtyRate: dirtyFrames / frames,
      ownersVisited,
    };
  } finally {
    _cameraCullExactCompare = priorExact;
    for (const owner of owners) {
      scene.remove(owner);
      releaseOwnerInstances(owner);
    }
    geometry.dispose();
    material.dispose();
  }
}

export function runAuthoredInstanceFrameContractProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const ownerA = new THREE.Group();
  const ownerB = new THREE.Group();
  const proxyA = new THREE.Object3D();
  const proxyB = new THREE.Object3D();
  ownerA.position.set(-3, 0, 0);
  ownerB.position.set(3, 0, 0);
  ownerA.add(proxyA);
  ownerB.add(proxyB);
  scene.add(ownerA, ownerB);
  allocateInstance(scene, ownerA, proxyA, geometry, material, 'FrameContractProbe');
  allocateInstance(scene, ownerB, proxyB, geometry, material, 'FrameContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];

  const frame = (frameId, authored) => ({ frameId, authored });
  const record = (mesh, renderDirty) => ({
    mesh,
    visible: true,
    viewCulled: false,
    renderDirty,
  });

  const firstFrame = frame(1, [record(ownerA, true)]);
  const firstStats = syncAuthoredInstancePools(scene, {
    entityFrame: firstFrame,
    authoredRecords: firstFrame.authored,
  });
  const first = { ...firstStats };
  const firstCullContext = poolState.cullContext;
  const firstOwnerVisibility = poolState.ownerVisibility.get(ownerA);
  const firstVersion = chunk.mesh.instanceMatrix.version;

  const stableFrame = frame(2, [record(ownerA, false)]);
  const stableStats = syncAuthoredInstancePools(scene, {
    entityFrame: stableFrame,
    authoredRecords: stableFrame.authored,
  });
  const stable = { ...stableStats };
  const stableCullContext = poolState.cullContext;
  const stableOwnerVisibility = poolState.ownerVisibility.get(ownerA);
  const stableVersion = chunk.mesh.instanceMatrix.version;

  const replacedFrame = frame(3, [record(ownerB, true)]);
  const replaced = { ...syncAuthoredInstancePools(scene, {
    entityFrame: replacedFrame,
    authoredRecords: replacedFrame.authored,
  }) };
  const replacedVersion = chunk.mesh.instanceMatrix.version;

  const emptyFrame = frame(4, []);
  const cleaned = { ...syncAuthoredInstancePools(scene, {
    entityFrame: emptyFrame,
    authoredRecords: emptyFrame.authored,
  }) };
  const fallback = { ...syncAuthoredInstancePools(scene) };
  const fallbackOwnerVisibility = poolState.ownerVisibility.get(ownerA);

  scene.remove(ownerA); // exercises the exact owner `removed` release listener
  const afterRelease = { ...syncAuthoredInstancePools(scene) };
  scene.remove(ownerB);
  geometry.dispose();
  material.dispose();

  return {
    first,
    stable,
    replaced,
    cleaned,
    fallback,
    afterRelease,
    firstVersion,
    stableVersion,
    replacedVersion,
    statsObjectStable: firstStats === stableStats,
    cullContextObjectStable: firstCullContext === stableCullContext,
    ownerVisibilityRecordStable: firstOwnerVisibility === stableOwnerVisibility
      && firstOwnerVisibility === fallbackOwnerVisibility,
  };
}

export function runAuthoredInstanceDormancyContractProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owner = new THREE.Group();
  const proxy = new THREE.Object3D();
  owner.position.set(4, 0, -2);
  owner.add(proxy);
  scene.add(owner);
  allocateInstance(scene, owner, proxy, geometry, material, 'DormancyContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];
  const record = (mesh, renderDirty = true) => ({
    mesh,
    visible: true,
    viewCulled: false,
    renderDirty,
  });
  const sync = (frameId, authored) => syncAuthoredInstancePools(scene, {
    entityFrame: { frameId, authored },
    authoredRecords: authored,
  });
  const picture = () => ({
    count: chunk.mesh.count,
    visible: chunk.mesh.visible,
    matrixAutoUpdate: chunk.mesh.matrixAutoUpdate,
    matrixWorldNeedsUpdate: chunk.mesh.matrixWorldNeedsUpdate,
    submitted: [...chunk.visibleIndices],
    matrix: Array.from(chunk.mesh.instanceMatrix.array.slice(0, 16)),
  });

  const dormantStats = { ...sync(1, []) };
  const dormant = picture();
  const wakeStats = { ...sync(2, [record(owner)]) };
  const awake = picture();
  const hiddenAgainStats = { ...sync(3, []) };
  const hiddenAgain = picture();
  scene.remove(owner);
  geometry.dispose();
  material.dispose();
  return { dormantStats, dormant, wakeStats, awake, hiddenAgainStats, hiddenAgain };
}

export function runAuthoredInstancePoolCensusProbe() {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const bypassGeometry = geometry.clone();
  const bypassMaterial = material.clone();
  const owners = [];
  const previous = globalThis.__sfRfx;
  const switches = { ...previous, retainedChunkShadow: true };
  globalThis.__sfRfx = switches;
  const state = sceneState(scene);
  let poolSweeps = 0;
  let primaryMaterialReads = 0;
  let emptyMaterialReads = 0;
  let frameId = 0;
  const poolValues = state.pools.values.bind(state.pools);
  state.pools.values = () => {
    poolSweeps++;
    return poolValues();
  };
  Object.defineProperty(material, 'transparent', {
    get() { primaryMaterialReads++; return false; },
  });
  Object.defineProperty(bypassMaterial, 'transparent', {
    get() { emptyMaterialReads++; return false; },
  });
  const allocate = (x, bypass = false) => {
    const owner = new THREE.Group();
    const proxy = new THREE.Object3D();
    owner.position.x = x;
    owner.add(proxy);
    scene.add(owner);
    owners.push(owner);
    return {
      owner,
      slot: allocateInstance(scene, owner, proxy, bypass ? bypassGeometry : geometry,
        bypass ? bypassMaterial : material, bypass ? 'StandIn_CensusProbe' : 'CensusProbe').slot,
    };
  };
  const snapshot = (chunk) => ({
    submitted: [...chunk.visibleIndices],
    matrices: Array.from(chunk.mesh.instanceMatrix.array.subarray(0, chunk.next * 16)),
    count: chunk.mesh.count,
    visible: chunk.mesh.visible,
    castShadow: chunk.mesh.castShadow,
    receiveShadow: chunk.mesh.receiveShadow,
    frustumCulled: chunk.mesh.frustumCulled,
  });

  try {
    const a = allocate(2);
    const b = allocate(7);
    const c = allocate(100, true);
    const sync = (entries, { dirty = true, batches = false, fallback = false, playerX = 0 } = {}) => {
      const authored = entries.map(({ owner }) => ({ mesh: owner, visible: true, renderDirty: dirty }));
      const entityFrame = fallback ? null : { frameId: ++frameId, authored };
      poolSweeps = 0;
      primaryMaterialReads = 0;
      emptyMaterialReads = 0;
      const stats = syncAuthoredInstancePools(scene, {
        entityFrame, playerX, castRadiusSq: 400, castRadius: 20, consolidateOpaqueBatches: batches,
      });
      return {
        stats: { ...stats }, poolSweeps, primaryMaterialReads, emptyMaterialReads,
        primary: snapshot(a.slot.chunk), bypass: snapshot(c.slot.chunk),
      };
    };

    const first = sync([a, b, c]);
    const parked = sync([a, b]);
    const stable = sync([a, b], { dirty: false });
    const reference = createPoolStats();
    const beforeCensus = poolSweeps;
    primePoolStats(state, reference);
    finalizePoolStats(state, reference);
    const standaloneCensusSweeps = poolSweeps - beforeCensus;
    switches.retainedChunkShadow = false;
    const unretained = sync([a, b], { dirty: false });
    b.owner.position.x = 8;
    const unretainedMoving = sync([a, b]);
    switches.retainedChunkShadow = true;

    a.owner.position.x = 30;
    b.owner.position.x = 40;
    const moved = sync([a, b]);
    const approached = sync([a, b], { dirty: false, playerX: 40 });
    scene.remove(a.owner);
    const released = sync([b]);
    const d = allocate(3);
    const reused = sync([b, d]);

    c.owner.position.x = 8;
    const returned = sync([b, d, c]);
    const consolidated = sync([b, d, c], { batches: true });
    const restored = sync([b, d, c]);

    const updateWorldMatrix = d.owner.updateWorldMatrix;
    d.owner.updateWorldMatrix = function (updateParents, updateChildren) {
      if (c.owner.parent) scene.remove(c.owner);
      updateWorldMatrix.call(this, updateParents, updateChildren);
    };
    const retiredDuringSync = sync([b, d, c]);
    const fallback = sync([], { fallback: true });
    return {
      first, parked, stable, reference, standaloneCensusSweeps, unretained, unretainedMoving,
      moved, approached, released, reused, returned, consolidated, restored, retiredDuringSync, fallback,
    };
  } finally {
    if (previous === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = previous;
    scene.remove(...owners);
    for (const { mesh } of state.opaqueBatch.batches.values()) {
      scene.remove(mesh);
      mesh.dispose();
      mesh.material.dispose();
    }
    geometry.dispose();
    material.dispose();
    bypassGeometry.dispose();
    bypassMaterial.dispose();
  }
}

export function runAuthoredInstanceProxyPathContractProbe(retained) {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const owner = new THREE.Group();
  const branch = new THREE.Group();
  const otherBranch = new THREE.Group();
  const left = new THREE.Object3D();
  const middle = new THREE.Object3D();
  const right = new THREE.Object3D();
  let branchUpdates = 0;
  let branchDirty = branch.matrixWorldNeedsUpdate;
  Object.defineProperty(branch, 'matrixWorldNeedsUpdate', {
    get: () => branchDirty,
    set: (value) => {
      branchDirty = value;
      if (value) branchUpdates++;
    },
  });
  left.position.x = -1;
  right.position.x = 1;
  otherBranch.position.z = 3;
  branch.add(left, middle, right);
  owner.add(branch, otherBranch);
  scene.add(owner);
  for (const proxy of [left, middle, right]) {
    allocateInstance(scene, owner, proxy, geometry, material, 'ProxyPathContractProbe');
  }
  const state = sceneStates.get(scene);
  const chunk = [...state.pools.values()][0].chunks[0];
  const previous = globalThis.__sfRfx;
  const replacement = new THREE.Group();
  replacement.position.set(5, -2, 1);
  const replacementProxy = new THREE.Object3D();
  replacement.add(replacementProxy);
  let frameId = 0;
  const sync = (mesh = owner) => {
    branchUpdates = 0;
    const entityFrame = { frameId: ++frameId, authored: [{ mesh, visible: true, renderDirty: true }] };
    const stats = syncAuthoredInstancePools(scene, { entityFrame, castRadiusSq: 400, castRadius: 20 });
    return {
      branchUpdates,
      matrices: Array.from(chunk.mesh.instanceMatrix.array.subarray(0, 3 * 16)),
      visibleIndices: [...chunk.visibleIndices],
      count: chunk.mesh.count,
      visible: chunk.mesh.visible,
      castShadow: chunk.mesh.castShadow,
      receiveShadow: chunk.mesh.receiveShadow,
      hiddenInstanceSlots: stats.hiddenInstanceSlots,
    };
  };
  try {
    globalThis.__sfRfx = { ...previous, retainedAuthoredProxyPaths: retained };
    const first = sync();
    owner.position.set(6, 0, -2);
    branch.rotation.z = 0.4;
    right.position.y = 3;
    const moved = sync();
    branch.visible = false;
    const hidden = sync();
    branch.visible = true;
    const shown = sync();
    otherBranch.add(middle);
    owner.position.x = 60;
    const reparented = sync();
    scene.add(middle);
    const detached = sync();
    branch.add(middle);
    sync();
    middle.updateWorldMatrix = function (updateParents, updateChildren) {
      nativeInstanceUpdateWorldMatrix.call(this, updateParents, updateChildren);
      branch.position.y += 4;
    };
    const custom = sync();
    scene.add(replacement);
    allocateInstance(scene, replacement, replacementProxy, geometry, material, 'ProxyPathContractProbe');
    const replaced = sync(replacement);
    return { first, moved, hidden, shown, reparented, detached, custom, replaced };
  } finally {
    if (previous === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = previous;
    scene.remove(owner, replacement);
    geometry.dispose();
    material.dispose();
  }
}

/**
 * Real coordinator probe for one authored-instance chunk. It drives the private allocator through
 * move, omission/hide, owner release, and immediate slot reuse while retaining production count and
 * visibility logic. Returned ranges are component indexes, matching Three.js BufferAttribute.
 */
export function runAuthoredInstanceRangeContractProbe() {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const ownerA = new THREE.Group();
  const ownerB = new THREE.Group();
  const proxyA = new THREE.Object3D();
  const proxyB = new THREE.Object3D();
  ownerA.position.set(-3, 0, 0);
  ownerB.position.set(3, 0, 0);
  ownerA.add(proxyA);
  ownerB.add(proxyB);
  scene.add(ownerA, ownerB);
  allocateInstance(scene, ownerA, proxyA, geometry, material, 'RangeContractProbe');
  allocateInstance(scene, ownerB, proxyB, geometry, material, 'RangeContractProbe');
  const poolState = sceneStates.get(scene);
  const chunk = [...poolState.pools.values()][0].chunks[0];
  const attribute = chunk.mesh.instanceMatrix;

  const frame = (frameId, owners) => ({
    frameId,
    authored: owners.map((mesh) => ({
      mesh,
      visible: true,
      viewCulled: false,
      renderDirty: true,
    })),
  });
  const sync = (entry) => syncAuthoredInstancePools(scene, {
    entityFrame: entry,
    authoredRecords: entry.authored,
  });
  const publish = (initial) => {
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const record = attribute.updateRanges[0];
    const range = record ? { start: record.start, count: record.count } : null;
    if (record) {
      if (!initial) attribute.clearUpdateRanges();
      attribute.onUploadCallback();
    }
    coordinator.disarm(epoch);
    return range;
  };

  sync(frame(1, [ownerA, ownerB]));
  const initialRange = publish(true);
  const requestedBeforeMove = chunk.dynamicBufferOwner.diagnostics.requestedUploadBytes;

  ownerB.position.x += 1.25;
  sync(frame(2, [ownerA, ownerB]));
  const movedRange = publish(false);
  const movedRequestedBytes = chunk.dynamicBufferOwner.diagnostics.requestedUploadBytes
    - requestedBeforeMove;

  sync(frame(3, [ownerB]));
  const hiddenRange = publish(false);
  const visibleAfterHide = chunk.visibleIndices.size;

  scene.remove(ownerA);
  const ownerC = new THREE.Group();
  const proxyC = new THREE.Object3D();
  ownerC.position.set(-5, 0, 0);
  ownerC.add(proxyC);
  scene.add(ownerC);
  allocateInstance(scene, ownerC, proxyC, geometry, material, 'RangeContractProbe');
  sync(frame(4, [ownerB, ownerC]));
  const reusedRange = publish(false);
  const visibleAfterReuse = chunk.visibleIndices.size;

  const result = {
    initialRange,
    movedRange,
    hiddenRange,
    reusedRange,
    movedRequestedBytes,
    allocatedBytes: attribute.array.byteLength,
    visibleAfterHide,
    visibleAfterReuse,
    invalid: coordinator.getDiagnostics().invalid,
  };
  scene.remove(ownerB, ownerC);
  geometry.dispose();
  material.dispose();
  return result;
}

// -------------------------------------------------------------------------------------------------
// Material variants: immutable authored materials are shared even when their meshes must stay
// separate for sockets, LOD, transparent sorting, damage movement, or drive transforms. Only surfaces
// whose material uniforms are actually mutated at runtime receive ship-local clones.
// -------------------------------------------------------------------------------------------------
// cloneMaterialPreservingShaderHooks lives in materialClone.js so runtime mutators
// (shipMicroMotion's bell heat skin) can use it without importing this module.
export { cloneMaterialPreservingShaderHooks };
// The rearm scheduler is an internal helper consumed at the refusal call sites; the
// parts-library refusal-rearm fixture verifies it directly through this seam.
export { scheduleRefusalTriggerRearm };

// Hull stencils land on structural deck surfaces; glass, signals and drives stay clean.
const STENCIL_SURFACE_ROLES = new Set(['hull', 'accent', 'service', 'mechanical', 'docking', 'repair']);

/** Paint the variant's decal sheet onto a structural material carrying the asset's hull bounds.
 * The payload is immutable shared data: one canvas per style, fleet-wide. */
function installShipStencils(material, base, palette) {
  const decalId = palette?.decalId;
  if (!decalId || decalId === 'none' || !base?.userData?.spacefaceHullBounds) return;
  const semanticRole = String(base.userData.spacefaceMaterialRole || '').trim().toLowerCase();
  if (!STENCIL_SURFACE_ROLES.has(semanticRole)) return;
  const payload = stencilPayloadFor(decalId, base.userData.spacefaceHullBounds, palette.wear);
  if (!payload) return;
  material.userData = { ...(material.userData || {}), spacefaceHullStencils: payload };
}

function sharedMaterialFor(base, tags, palette) {
  const role = authoredSurfaceTintRole(tags, base);
  const tint = tintHex(palette, role);
  const explicitTint = appearanceOverrideForRole(palette, role);
  const finish = palette.finish || 'authored';
  const wear = Number.isFinite(Number(palette.wear)) ? Number(palette.wear).toFixed(2) : '-';
  const decalToken = palette.decalId || 'none';
  // Forge keeps native accent and mechanical colors unless the player explicitly paints them.
  // Avoid splitting identical shared materials and their instance pools by an unused faction tint.
  // Hulls retain the tint key because their metadata also participates in hull aliasing.
  const keyTint = base?.userData?.spacefaceFinish === 'forge-v1' && !explicitTint
    && (role === 'accent' || role === 'dark') ? 'forge-native' : tint;
  const key = `${materialShareSignature(base, tags)}|${role}|${keyTint}|${explicitTint ? 'paint' : 'identity'}|${finish}|${wear}${lampShareToken(base)}|${decalToken}`;
  let material = sharedMaterialVariants.get(key);
  if (!material) {
    material = applyAppearanceFinish(
      boundAuthoredEmission(
        applyAuthoredSurfaceTint(cloneMaterialPreservingShaderHooks(base), tint, role, explicitTint), base, role,
      ), palette, role,
    );
    installShipStencils(material, base, palette);
    material.name = authoredMaterialName(base, tags, role, tint, false);
    const programFamily = authoredMaterialProgramFamily(base, tags, role, false);
    const tintToken = hullMaterialSuffix(tint);
    const canonical = resolveCanonicalHullMaterial(material, tintToken, decalToken);
    if (canonical !== material) {
      stampSharedMaterialRole(canonical, sharedMaterialRoleFromAuthored(tags, base));
      sharedMaterialVariants.set(key, canonical);
      return canonical;
    }
    material.userData = {
      ...(material.userData || {}),
      spacefaceSharedAsset: true,
      spacefaceBatchKey: key,
      spacefaceProgramFamily: programFamily,
      spacefacePaletteTint: tintToken,
      spacefaceHullTint: role === 'hull' ? tintToken : undefined,
    };
    stampSharedMaterialRole(material, sharedMaterialRoleFromAuthored(tags, base));
    // The first bind of a live spawn must use the same cache-key spelling a warm compile
    // canonicalized; waiting for a later presentation sweep renames the key after warm-up.
    canonicalizeObjectSurfaceProgramKeys(material);
    material.dispose = () => {};
    sharedMaterialVariants.set(key, material);
  }
  return resolveCanonicalHullMaterial(material, hullMaterialSuffix(tint), palette.decalId);
}

function dedicatedMaterialFor(base, tags, palette, cache, instanceKey) {
  if (!materialNeedsShipLocalMutation(tags)) return sharedMaterialFor(base, tags, palette);
  return mutableMaterialFor(base, tags, palette, cache, instanceKey);
}

function materialNeedsShipLocalMutation(tags = {}) {
  return tags.drive === 'plume' || tags.damageRole === 'navLight' || tags.damageRole === 'sensor';
}

function mutableMaterialFor(base, tags, palette, cache, instanceKey) {
  const role = authoredSurfaceTintRole(tags, base);
  const tint = tintHex(palette, role);
  const explicitTint = appearanceOverrideForRole(palette, role);
  const finish = palette.finish || 'authored';
  const wear = Number.isFinite(Number(palette.wear)) ? Number(palette.wear).toFixed(2) : '-';
  const decalToken = palette.decalId || 'none';
  const key = `${materialBatchSignature(base)}|${role}|${tint}|${explicitTint ? 'paint' : 'identity'}|${finish}|${wear}|${decalToken}|${materialMutationScope(tags, instanceKey)}`;
  let material = cache.get(key);
  if (!material) {
    material = applyAppearanceFinish(
      boundAuthoredEmission(
        applyAuthoredSurfaceTint(cloneMaterialPreservingShaderHooks(base), tint, role, explicitTint), base, role,
      ), palette, role,
    );
    installShipStencils(material, base, palette);
    material.name = authoredMaterialName(base, tags, role, tint, true);
    material.userData = {
      ...(material.userData || {}),
      spacefaceProgramFamily: authoredMaterialProgramFamily(base, tags, role, true),
      spacefacePaletteTint: hullMaterialSuffix(tint),
    };
    stampSharedMaterialRole(material, sharedMaterialRoleFromAuthored(tags, base));
    canonicalizeObjectSurfaceProgramKeys(material);
    cache.set(key, material);
  }
  return material;
}

function materialMutationScope(tags = {}, instanceKey) {
  if (tags.drive === 'plume') return 'ship-drive-plumes';
  return instanceKey || 'ship-local';
}

/**
 * Visible material-key identity for perf budgets. Palette tint is a per-instance uniform
 * (material.color / emissive), not a distinct compiled program, so shared materials omit the
 * hex suffix. Mutable ship-local materials keep the tint token for mutation diagnostics.
 */
function authoredMaterialProgramFamily(base, tags, role, mutable) {
  const family = authoredMaterialFamily(base, tags, role);
  const prefix = mutable ? 'SF_Mutable' : 'SF_Shared';
  if (role === 'none') return `${prefix}_${family}_none_native`;
  return `${prefix}_${family}_${role}`;
}

function authoredMaterialName(base, tags, role, tint, mutable) {
  const programFamily = authoredMaterialProgramFamily(base, tags, role, mutable);
  // Shared materials: program-family name only. Color variants keep separate material instances
  // (different uniforms) but share one key so crowded-flight budgets measure real programs.
  if (!mutable) return programFamily;
  const tintSuffix = role === 'none' ? 'native' : String(tint || '').replace('#', '') || 'native';
  return `${programFamily}_${tintSuffix}`;
}

function authoredMaterialFamily(base, tags = {}, role = 'hull') {
  if (tags.drive) return `drive_${tags.drive}`;
  if (tags.canopy) return 'canopy';
  if (tags.damageRole === 'navLight' || tags.damageRole === 'sensor') return 'signal';
  const semanticRole = String(base?.userData?.spacefaceMaterialRole || '')
    .trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (semanticRole === 'mechanical' || semanticRole === 'recessed_mechanical' || semanticRole === 'dark_composite') {
    return 'mechanical';
  }
  if (semanticRole === 'accent' || semanticRole === 'livery' || semanticRole === 'painted_accent') return 'accent';
  if (semanticRole === 'glass' || semanticRole === 'canopy_glass' || semanticRole === 'sensor_lens') return 'canopy';
  const source = String(base && base.name || '').toLowerCase();
  if (source.includes('glass') || source.includes('canopy')) return 'canopy';
  if (source.includes('mechanical') || source.includes('mech') || source.includes('rib') || source.includes('clamp')) return 'mechanical';
  if (source.includes('interior')) return 'interior';
  if (source.includes('energy') || source.includes('emit') || source.includes('glow') || source.includes('nav')) return 'signal';
  if (source.includes('accent')) return 'accent';
  if (source.includes('plume')) return 'drive_plume';
  if (base && (base.map || base.normalMap || base.aoMap || base.roughnessMap || base.metalnessMap)) return `${role}_textured`;
  return role || 'authored';
}

/**
 * Apply identity or explicit player paint as a color multiplier only. Blender-authored maps and
 * calibrated roughness/metalness remain authoritative; faction color must not flatten every PBR
 * surface into the same smooth, emissive plastic.
 */
export function applyAuthoredSurfaceTint(material, hex, role, explicitOverride = false) {
  if (role === 'none') return material;
  // A forge hull's paint is its identity. Only an explicit player paint job replaces it; faction
  // palette multiplies would muddy authored colour and the authored stripes/metals stay exact.
  if (material && material.userData && material.userData.spacefaceFinish === 'forge-v1'
    && !(explicitOverride && (role === 'hull' || role === 'accent'))) return material;
  const tint = new THREE.Color(hex);
  if (material.color) {
    if (explicitOverride && (role === 'hull' || role === 'accent')) {
      material.color.copy(tint);
      // Player paint is authoritative. The fleet's neutral-paint pigment is only a default;
      // retaining it here would turn an explicit white/grey choice back into occupational colour.
      material.userData.spacefaceIllustratedPigment = null;
    } else if (role === 'accent' || role === 'thruster') {
      const sourceLuminance = 0.2126 * material.color.r + 0.7152 * material.color.g + 0.0722 * material.color.b;
      material.color.copy(tint).multiplyScalar(Math.max(0.72, Math.min(1.08, 0.62 + sourceLuminance * 0.52)));
    } else if (role === 'hull') {
      material.color.multiply(tint.clone().lerp(new THREE.Color(0xffffff), 0.86));
    } else if (role === 'dark') {
      material.color.multiply(tint.clone().lerp(new THREE.Color(0xffffff), 0.92));
    } else {
      material.color.multiply(tint);
    }
  }
  if (material.emissive && material.emissive.getHex() !== 0 && (role === 'accent' || role === 'thruster')) {
    material.emissive.copy(tint);
  }
  material.needsUpdate = true;
  return material;
}

function liftColorFloor(color, floor) {
  const minimum = Number(floor) || 0;
  color.r = Math.max(color.r, minimum);
  color.g = Math.max(color.g, minimum);
  color.b = Math.max(color.b, minimum);
}

function appearanceOverrideForRole(palette, role) {
  if (role === 'hull') return palette && palette.appearanceHullOverride === true;
  if (role === 'accent') return palette && palette.appearanceAccentOverride === true;
  return false;
}

const AUTHORED_SEMANTIC_TINT_ROLES = Object.freeze({
  hull: 'hull',
  painted_hull: 'hull',
  painted_armor: 'hull',
  coated_hull: 'hull',
  accent: 'accent',
  livery: 'accent',
  painted_accent: 'accent',
  mechanical: 'dark',
  recessed_mechanical: 'dark',
  dark_composite: 'dark',
  drive: 'thruster',
  thruster: 'thruster',
});

export function authoredSurfaceTintRole(tags = {}, material = null) {
  if (tags.canopy) return 'none';
  // Engine exports historically inherited `tint: hull` from their structural parent. A plume is
  // never hull paint: honoring that inherited tag turns its emissive disk neutral-white after tone
  // mapping. Give the live exhaust the faction thruster role before considering inherited tags.
  if (tags.drive === 'plume') return 'thruster';
  // Blender/glTF material extras are the authored physical-surface authority. Preserve native
  // geology, markings, signals and functional station surfaces instead of multiplying every map by
  // an inherited hull tint. Coated hull/accent and structural machinery remain palette-addressable.
  const paletteIntent = String(material?.userData?.spacefacePaletteTint || '')
    .trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['none', 'hull', 'accent', 'dark', 'thruster'].includes(paletteIntent)) return paletteIntent;
  const semanticRole = String(material?.userData?.spacefaceMaterialRole || '')
    .trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (AUTHORED_SEMANTIC_TINT_ROLES[semanticRole]) return AUTHORED_SEMANTIC_TINT_ROLES[semanticRole];
  if (semanticRole && [
    'geology', 'warning', 'signal', 'glass', 'canopy_glass', 'sensor_lens', 'radiator', 'docking',
    'service', 'ceramic', 'engine_ceramic', 'rubber', 'repair', 'exposed_alloy', 'heat_affected_alloy',
    'copper_coil', 'maintenance_mark',
  ].includes(semanticRole)) return 'none';
  if (tags.damageRole === 'navLight' || tags.damageRole === 'sensor') return 'accent';
  const source = String(material && material.name || '').toLowerCase();
  if (/(?:glass|canopy|windscreen)/.test(source)) return 'none';
  if (/(?:thruster|drive[_ -]?(?:aperture|core)|engine[_ -]?(?:glow|core))/.test(source)) return 'thruster';
  // Older modular exports also stamped their whole LOD subtree as `tint: hull`, even where authored
  // material names carry a stronger semantic role. Preserve those authored material families so a
  // fighter keeps dark machinery and accent panels instead of collapsing to one flat grey value.
  if (/(?:warning|hazard)/.test(source)) return 'none';
  if (/(?:accent|trim|livery|stripe)/.test(source)) return 'accent';
  if (/(?:armor|armour|mechanical|machinery|mech|interior|rib|clamp|frame)/.test(source)) return 'dark';
  if (/(?:energy|emiss|emit|glow|nav|display|sensor|mining.?lens)/.test(source)) return 'none';
  if (tags.tint) return String(tags.tint).toLowerCase();
  if (tags.drive) return 'thruster';
  return 'hull';
}

function applyAppearanceFinish(material, palette, role) {
  if (!material || !palette || !Number.isFinite(Number(material.roughness))) return material;
  if (material.userData && material.userData.spacefaceFinish === 'forge-v1') return material;
  if (!['hull', 'accent', 'dark'].includes(role)) return material;
  const wear = Math.max(0, Math.min(1, Number(palette.wear) || 0));
  if (palette.finish === 'polished') {
    material.roughness = Math.max(0.22, material.roughness * 0.72 + wear * 0.06);
  } else if (palette.finish === 'worn') {
    material.roughness = Math.min(1, material.roughness * 1.04 + wear * 0.05);
    if (Number.isFinite(Number(material.metalness))) material.metalness *= 0.97;
  } else if (palette.finish === 'satin') {
    material.roughness = Math.max(0.34, Math.min(0.9, material.roughness + wear * 0.02));
  }
  material.userData = { ...(material.userData || {}), spacefaceAppearanceFinish: palette.finish };
  material.needsUpdate = true;
  return material;
}

function boundAuthoredEmission(material, base, role) {
  const source = String(base && base.name || '').toLowerCase();
  if (role !== 'thruster' || !/(?:thruster|drive[_ -]?aperture)/.test(source)) return material;
  material.toneMapped = true;
  material.emissiveIntensity = Math.min(Number.isFinite(material.emissiveIntensity)
    ? material.emissiveIntensity : 0.62, 0.62);
  material.userData = { ...(material.userData || {}), spacefaceBoundedDriveAperture: true };
  material.needsUpdate = true;
  return material;
}

function normalizeTintHex(value) {
  if (value == null) return '#ffffff';
  const raw = String(value).trim().toLowerCase();
  if (!raw) return '#ffffff';
  if (raw.startsWith('#')) {
    const hex = raw.slice(1);
    if (hex.length === 3) return `#${hex.split('').map((ch) => ch + ch).join('')}`;
    if (hex.length === 6) return `#${hex}`;
  }
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  return raw.startsWith('#') ? raw : `#${raw}`;
}

function tintHex(palette, role) {
  if (role === 'none') return '#ffffff';
  if (role === 'accent') return normalizeTintHex(palette.accent);
  if (role === 'thruster') return normalizeTintHex(palette.thruster);
  if (role === 'dark') return normalizeTintHex(palette.dark);
  return normalizeTintHex(palette.hull);
}

function usesFineMaterialShareSignature(tags = {}, material) {
  if (!material) return true;
  if (material.transparent || material.transmission > 0 || material.depthWrite === false) return true;
  if (tags.canopy || tags.drive === 'plume') return true;
  if (tags.damageRole === 'navLight' || tags.damageRole === 'sensor') return true;
  return false;
}

function hasAuthoredMaps(material) {
  return !!(material && (
    material.map || material.normalMap || material.roughnessMap || material.metalnessMap || material.aoMap || material.emissiveMap
  ));
}

function hullMaterialSuffix(materialOrTint) {
  if (materialOrTint && typeof materialOrTint === 'object') {
    const fromUserData = materialOrTint.userData
      && (materialOrTint.userData.spacefaceHullTint || materialOrTint.userData.spacefacePaletteTint);
    if (fromUserData) return String(fromUserData).replace('#', '').toLowerCase() || 'native';
    const name = String(materialOrTint.name || '');
    // Legacy tinted names (pre program-family consolidation) plus bare family names.
    const match = name.match(/^SF_Shared_hull_(?:textured_)?hull_([0-9a-f]+)/i);
    if (match) return match[1].toLowerCase();
  }
  return String(materialOrTint || '').replace('#', '').toLowerCase() || 'native';
}

function isMaplessSharedHullName(name) {
  const n = String(name || '');
  // Mapless family is SF_Shared_hull_hull; textured is SF_Shared_hull_textured_hull.
  // Accept legacy tinted suffixes (SF_Shared_hull_hull_c8d8f0).
  return n === 'SF_Shared_hull_hull' || /^SF_Shared_hull_hull_[0-9a-f]+$/i.test(n);
}

function isTexturedSharedHullName(name) {
  const n = String(name || '');
  return n === 'SF_Shared_hull_textured_hull' || /^SF_Shared_hull_textured_hull_[0-9a-f]+$/i.test(n);
}

function hullDecalToken(material) {
  return material?.userData?.spacefaceHullStencils?.decalId || 'none';
}

function findCanonicalTexturedHullMaterial(tint, decalToken) {
  const targetTint = hullMaterialSuffix(tint);
  const targetDecal = decalToken || 'none';
  for (const material of sharedMaterialVariants.values()) {
    if (!isTexturedSharedHullName(material.name)) continue;
    if (hullMaterialSuffix(material) !== targetTint) continue;
    // Two hulls wearing the same coat but different decals are different paint jobs; never
    // hand one the other's marks through the canonical alias.
    if (hullDecalToken(material) !== targetDecal) continue;
    return material;
  }
  return null;
}

function resolveCanonicalHullMaterial(material, tintToken, decalToken) {
  if (!material) return material;
  const name = String(material.name || '');
  if (!isMaplessSharedHullName(name)) return material;
  const tint = tintToken || hullMaterialSuffix(material);
  return findCanonicalTexturedHullMaterial(tint, decalToken) || material;
}

function reconcileMaplessHullMaterialAliases(palette) {
  const tint = tintHex(palette, 'hull');
  const canonical = findCanonicalTexturedHullMaterial(tint, palette.decalId);
  if (!canonical) return;
  for (const [key, material] of sharedMaterialVariants.entries()) {
    if (material === canonical) continue;
    const name = String(material.name || '');
    if (!isMaplessSharedHullName(name)) continue;
    if (hullDecalToken(material) !== hullDecalToken(canonical)) continue;
    sharedMaterialVariants.set(key, canonical);
  }
}

function* canonicalizeMaplessHullMaterials(root, palette) {
  const tint = tintHex(palette, 'hull');
  const canonical = findCanonicalTexturedHullMaterial(tint, palette.decalId);
  if (!canonical || !root) return;
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    if (object.isMesh) {
      const tags = object.userData && object.userData.spacefaceTags || {};
      if (!tags.drive && !tags.canopy && !tags.decal && !tags.damageRole) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        let changed = false;
        for (let i = 0; i < materials.length; i++) {
          const material = materials[i];
          if (!material || material === canonical) continue;
          const name = String(material.name || '');
          if (!isMaplessSharedHullName(name)) continue;
          materials[i] = canonical;
          changed = true;
        }
        if (changed) {
          object.material = Array.isArray(object.material) ? materials : materials[0];
        }
      }
    }
    const kids = object.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}

function materialShareSignature(material, tags = {}) {
  if (!material || usesFineMaterialShareSignature(tags, material)) return materialBatchSignature(material);
  const role = authoredSurfaceTintRole(tags, material);
  // Palette tint is applied after sharing and lives in the instance key (`role|tint|...`).
  // Including authored base color here splits fleets that share maps but differ by tiny albedo.
  // Forge hulls share one panel texture set fleet-wide and carry identity in the colour factor, so
  // their colour must stay in the share key or every forged ship would inherit the first one's paint.
  const forge = !!(material.userData && material.userData.spacefaceFinish === 'forge-v1');
  const tintable = !forge && (role === 'hull' || role === 'accent' || role === 'dark' || role === 'thruster');
  const emissiveHex = colorSig(material.emissive);
  // ROCK-04: a triplanar rock body takes its identity from its FAMILY, not from the authored
  // colour â€” installTriplanarRock whitewashes `material.color` to 1,1,1 so the generated set
  // supplies the albedo. That left every geological material in the shared pool with an
  // identical signature, so the first rock admitted (a crystal monolith) owned the slot and
  // every other substance â€” junk scrap included â€” drew it too. The family is the substance, so
  // it has to be in the key.
  const triplanar = String(material.userData && material.userData.spacefaceTriplanarRock || '');
  return [
    material.type || 'Material',
    material.transparent ? 1 : 0,
    material.depthWrite === false ? 0 : 1,
    material.side == null ? THREE.FrontSide : material.side,
    material.blending == null ? THREE.NormalBlending : material.blending,
    material.vertexColors ? 1 : 0,
    fixedSig(material.alphaTest, 2),
    fixedSig(material.opacity, 2),
    tintable ? `color:tintable:${role}` : colorSig(material.color),
    triplanar ? `triplanar:${triplanar}` : '',
    fixedSig(material.roughness, 2),
    fixedSig(material.metalness, 2),
    emissiveHex,
    emissiveHex === '000000' ? 'emiInt:na' : fixedSig(material.emissiveIntensity, 2),
    fixedSig(material.transmission, 2),
    fixedSig(material.clearcoat, 2),
    fixedSig(material.clearcoatRoughness, 2),
    vector2Sig(material.normalScale),
    textureBatchSignature(material.map),
    textureBatchSignature(material.normalMap),
    textureBatchSignature(material.aoMap),
    textureBatchSignature(material.roughnessMap),
    textureBatchSignature(material.metalnessMap),
    textureBatchSignature(material.emissiveMap),
    textureBatchSignature(material.alphaMap),
  ].join('|');
}

// -------------------------------------------------------------------------------------------------
// Procedural slot fallbacks. These are emergency continuity pieces, not substitutes for authored
// maps: once a conforming GLB appears at the canonical path the slot replaces itself without code.
// -------------------------------------------------------------------------------------------------
// Each fallback material is built on first use. kit.pbrHullMaterial paints three 1024px canvas
// textures per palette/seed key, and an authored composition (a whole-ship body, or authored
// cockpit/engine/fin parts) never mounts a piece that reads materials.hull: building it up front
// cost the New Game load 1.3 s of main thread for hulls that drew none of it. A procedural piece
// gets the identical material (pbrHullMaterial is memoized by key; the others take the same
// arguments). `built` holds only what was constructed, for the composition's disposal set.
export function fallbackMaterials(palette, seed) {
  const materials = {};
  const built = new Set();
  const lazy = (name, build) => {
    let material = null;
    Object.defineProperty(materials, name, {
      get() {
        if (!material) {
          material = build();
          built.add(material);
        }
        return material;
      },
    });
  };
  lazy('hull', () => kit.pbrHullMaterial({
    hull: palette.hull, accent: palette.accent, seed: seed & 0xffff,
    panelCount: 10, metalness: 0.18, roughness: 0.58,
  }));
  lazy('dark', () => kit.machineryMaterial(palette.dark, 0.48, 0.76));
  lazy('accent', () => kit.emissiveMaterial(palette.accent, 2.6));
  lazy('glass', () => new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(palette.accent).multiplyScalar(0.18),
    roughness: 0.10,
    metalness: 0,
    transmission: 0.6,
    ior: 1.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    thickness: 0.06,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  }));
  return { materials, built };
}

function buildSafetyCore(hull, materials, palette) {
  const mesh = kit.addMesh(hull, kit.loftXGeometry([
    { x: -0.78, halfY: 0.16, halfZ: 0.20 },
    { x: -0.42, halfY: 0.25, halfZ: 0.35 },
    { x: 0.18, halfY: 0.27, halfZ: 0.38 },
    { x: 0.62, halfY: 0.18, halfZ: 0.24 },
    { x: 0.86, halfY: 0.05, halfZ: 0.07 },
  ], 8), readabilityShellMaterial(materials.hull, palette), 'GLTFKit_Readability_PressureShell');
  mesh.scale.set(1.08, 1.04, 1.08);
  mesh.userData.spacefaceReadabilityCore = true;
  mesh.userData.spacefaceStaticBatch = true;
  mesh.userData.spacefacePartUrl = 'readability/pressure_shell';
  return mesh;
}

export function shouldBuildReadabilitySafetyCore({
  wholeShip = false,
  authoredHullLevelCount = 0,
} = {}) {
  return !wholeShip && Number(authoredHullLevelCount) <= 0;
}

function readabilityShellMaterial(base, palette = {}) {
  const hullTint = normalizeTintHex(palette.hull || '#8a94a8');
  const accentTint = normalizeTintHex(palette.accent || '#7ee8ff');
  const key = `${hullTint}|${accentTint}`;
  let material = sharedReadabilityShellVariants.get(key);
  if (!material) {
    material = base && typeof base.clone === 'function'
      ? base.clone()
      : kit.pbrHullMaterial({
        hull: hullTint,
        accent: accentTint,
        seed: 0x51f,
        panelCount: 8,
        metalness: 0.12,
        roughness: 0.66,
      });
    material.name = 'SF_Readability_PressureShell';
    if (material.color) {
      const hull = new THREE.Color(hullTint);
      material.color.lerp(hull, 0.58);
      liftColorFloor(material.color, 0.66);
    }
    if ('metalness' in material) material.metalness = Math.min(Number(material.metalness) || 0, 0.16);
    if ('roughness' in material) material.roughness = Math.max(Number(material.roughness) || 0, 0.62);
    if (material.emissive) {
      material.emissive.copy(new THREE.Color(accentTint)).multiplyScalar(0.075);
      material.emissiveIntensity = Math.max(Number(material.emissiveIntensity) || 0, 0.32);
    }
    material.transparent = false;
    material.opacity = 1;
    material.depthWrite = true;
    material.needsUpdate = true;
    // Palette tints stay on the instance; one program family for the readability shell role.
    material.userData = {
      ...(material.userData || {}),
      spacefaceSharedAsset: true,
      spacefaceBatchKey: key,
      spacefaceProgramFamily: 'SF_Readability_PressureShell',
    };
    material.dispose = () => {};
    sharedReadabilityShellVariants.set(key, material);
  }
  return material;
}

function buildFallbackCockpit(hull, materials, placement) {
  const mount = new THREE.Group();
  mount.name = 'GLTFKit_Fallback_Cockpit_Mount';
  applyPlacementTransform(mount, placement);
  hull.add(mount);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 10), materials.glass);
  canopy.name = 'GLTFKit_Fallback_Cockpit';
  canopy.scale.set(0.42, 0.20, 0.30);
  canopy.userData.keepSeparate = true;
  mount.add(canopy);
  return canopy;
}

function buildFallbackEngine(hull, placement, materials, palette, index) {
  const group = new THREE.Group();
  group.name = `GLTFKit_Fallback_Engine_${index}`;
  applyPlacementTransform(group, placement);
  hull.add(group);
  const drive = kit.buildDrive(group, {
    name: `GLTFKit_Drive_${index}`,
    position: [0, 0, 0],
    radius: 0.12,
    length: 0.28,
    materials: { dark: materials.dark, accent: materials.accent },
    driveColor: palette.thruster,
    coreColor: '#ffffff',
    driveGlowOpacity: 0.55,
  });
  drive.root = group;
  return drive;
}

function buildFallbackFin(hull, materials, placement) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.34, -0.04);
  shape.lineTo(0.26, -0.02);
  shape.lineTo(-0.08, 0.24);
  shape.lineTo(-0.34, 0.14);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geometry.translate(0, 0, -0.035);
  const fin = new THREE.Mesh(geometry, materials.hull);
  fin.name = `GLTFKit_Fallback_${placement.label || 'Fin'}`;
  applyPlacementTransform(fin, placement);
  hull.add(fin);
  return fin;
}

function buildFallbackNavLights(hull, materials, bindings) {
  // Two plain meshes on the shared sphere geometry â€” a per-ship InstancedMesh would owe a fresh
  // instanceMatrix bufferData on first draw, inside the round. Shared geometry is already
  // resident, so this variant uploads nothing. One extra draw call per nav-light-less hull.
  const material = materials.accent.clone();
  const lights = new THREE.Group();
  lights.name = 'GLTFKit_Nav_Lights';
  for (const side of [-1, 1]) {
    const light = new THREE.Mesh(getFallbackNavLightGeometry(), material);
    light.name = `GLTFKit_Nav_Lights_${side < 0 ? 'port' : 'starboard'}`;
    light.position.set(0.25, 0.18, side * 0.38);
    light.castShadow = false;
    light.receiveShadow = false;
    light.userData.keepSeparate = true;
    light.userData.spacefaceNoShadow = true;
    light.userData.damageRole = 'navLight';
    light.userData.spacefaceTags = { damageRole: 'navLight' };
    lights.add(light);
    bindings.navLights.push(light);
  }
  lights.userData.damageRole = 'navLight';
  lights.userData.spacefaceTags = { damageRole: 'navLight' };
  hull.add(lights);
  return lights;
}

function getFallbackNavLightGeometry() {
  if (!fallbackNavLightGeometry) {
    fallbackNavLightGeometry = new THREE.SphereGeometry(0.025, 8, 6);
    fallbackNavLightGeometry.userData = {
      ...(fallbackNavLightGeometry.userData || {}),
      spacefaceSharedFallback: true,
    };
    fallbackNavLightGeometry.dispose = () => {};
  }
  return fallbackNavLightGeometry;
}

function ensureStandardSockets(hull, hullRecord) {
  const found = new Set();
  hull.traverse((object) => {
    if (object.userData && object.userData.spacefaceSocket) found.add(object.name);
  });
  // SFQ-B172: an integrated forge hull models its own hardware. A weapon/engine/trail station
  // its body omits is an authored fact (twin pod guns, close-coupled twin drives), not a missing
  // default â€” fabricating a generic centerline one would pin muzzle, plume and wake anchors to a
  // point off the modeled hardware. Kit hulls still get every default station.
  const integrated = hullIntegratesHardpoints(hullRecord);
  const sockets = [
    ['SOCKET_Weapon_Front', [0.84, 0.0, 0], 'weapon', [1, 0, 0]],
    ['SOCKET_Mining_Front', [0.82, -0.08, 0], 'mining', [1, 0, 0]],
    ['SOCKET_Engine_Main', [-0.82, -0.04, 0], 'engine', [-1, 0, 0]],
    ['SOCKET_Trail_Main', [-0.88, -0.04, 0], 'vfx', [-1, 0, 0]],
    ['SOCKET_Utility_Dorsal', [0.0, 0.32, 0], 'utility', [0, 1, 0]],
    ['SOCKET_Cargo_Ventral', [-0.08, -0.30, 0], 'cargo', [0, -1, 0]],
    ['SOCKET_Camera_Focus', [0.08, 0.08, 0], 'camera', [1, 0, 0]],
  ];
  for (const [name, position, role, forward] of sockets) {
    if (found.has(name)) continue;
    if (integrated && (name === 'SOCKET_Weapon_Front' || name === 'SOCKET_Engine_Main' || name === 'SOCKET_Trail_Main')) continue;
    kit.addSocket(hull, name, position, role, forward);
  }
}

const FACTION_PERSONALITY = new Map(FACTION_META.map((f) => [f.id, f.personality]));

// G08-01 â€” the Swarm character sheet's draw surface. waveMaterialization stamps
// `data.swarmCharacter` on every cohort hull; this resolves the two things the stamp
// changes about the draw: `scale` multiplies the hull's entity-radius fit and `hue`
// (a 24-bit RGB number) repaints the accent/trim/engine emissives. Hull body paint
// stays the faction's; `accentHex === null` means "keep the resolved palette accent".
export function swarmCharacterDrawSpec(entity) {
  const stamp = entity && entity.data && entity.data.swarmCharacter;
  if (!stamp || typeof stamp !== 'object') return { scale: 1, accentHex: null };
  const scale = Number.isFinite(stamp.scale) && stamp.scale > 0 ? stamp.scale : 1;
  const hue = Number.isFinite(stamp.hue) && stamp.hue >= 0 ? (stamp.hue & 0xffffff) : null;
  return {
    scale,
    accentHex: hue == null ? null : `#${hue.toString(16).padStart(6, '0')}`,
  };
}

// kit.finalizeShip fits the hull group to `entity.radius`, so the draw-radius view it
// reads is where the sheet scale lands. Collision radius/mass stay with the sim entity â€”
// shield bubbles, sockets, and cull bounds built beside it keep the true radius.
function swarmScaledDrawEntity(entity) {
  const scale = swarmCharacterDrawSpec(entity).scale;
  return scale !== 1 && entity && Number.isFinite(entity.radius)
    ? { ...entity, radius: entity.radius * scale }
    : entity;
}

export function paletteFor(entity) {
  const faction = entity.factionId && FACTION_PALETTES[entity.factionId];
  let base;
  if (faction) {
    base = {
      hull: faction.hull || faction.primary,
      accent: faction.accent || faction.primary,
      thruster: faction.thruster || faction.emissive || faction.accent || faction.primary,
      dark: faction.secondary || '#111820',
    };
  } else if (entity.team === 0) {
    const free = FACTION_PALETTES.faction_free;
    base = { hull: free.hull, accent: free.accent, thruster: free.thruster, dark: free.secondary };
  } else if (entity.team === 1) {
    const hostile = TEAM_FALLBACK_PALETTES.hostile;
    base = { hull: hostile.hull, accent: hostile.accent, thruster: hostile.thruster, dark: hostile.dark };
  } else {
    const civilian = TEAM_FALLBACK_PALETTES.civilian;
    base = { hull: civilian.hull, accent: civilian.accent, thruster: civilian.thruster, dark: civilian.dark };
  }
  const palette = paletteWithShipAppearance(entity, base);
  // G08-01: a stamped Swarm hull keeps its body paint but wears its sheet hue on the
  // accent/emissive parts â€” accent tint and engine glow, never the hull mesh.
  const swarmAccent = swarmCharacterDrawSpec(entity).accentHex;
  const resolved = swarmAccent
    ? { ...palette, accent: swarmAccent, thruster: swarmAccent }
    : palette;
  const factionDecal = entity?.factionId
    ? paintDecalForPersonality(FACTION_PERSONALITY.get(entity.factionId)) : null;
  const decal = resolveShipDecal(entity, resolved.decalId, factionDecal);
  if (decal && !resolved.decalId) return { ...resolved, decalId: decal };
  return resolved;
}

function snapshotMounts(mounts) {
  const sort = (a, b) => {
    const left = String(a.userData.spacefaceMountKey || a.name);
    const right = String(b.userData.spacefaceMountKey || b.name);
    return left < right ? -1 : left > right ? 1 : 0;
  };
  return {
    cockpit: [...mounts.cockpit].sort(sort),
    engine: [...mounts.engine].sort(sort),
    fin: [...mounts.fin].sort(sort),
  };
}

function placementFromMount(mount, assemblyRoot, fallback) {
  if (!mount) return fallback;
  assemblyRoot.updateMatrixWorld(true);
  mount.updateWorldMatrix(true, false);
  const relative = new THREE.Matrix4().copy(assemblyRoot.matrixWorld).invert().multiply(mount.matrixWorld);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const mountScale = new THREE.Vector3();
  relative.decompose(position, quaternion, mountScale);
  const normalization = Number(mount.userData.spacefacePartNormalization) || 1;
  mountScale.divideScalar(normalization);
  if (![position.x, position.y, position.z, mountScale.x, mountScale.y, mountScale.z].every(Number.isFinite) ||
    [mountScale.x, mountScale.y, mountScale.z].some((value) => value <= 1e-6)) {
    return fallback;
  }
  return {
    ...fallback,
    position: position.toArray(),
    quaternion,
    mountScale: mountScale.toArray(),
    mountKey: mount.userData.spacefaceMountKey || mount.name,
  };
}

function applyPlacementTransform(object, placement) {
  if (placement && placement.position) object.position.fromArray(placement.position);
  if (placement && placement.quaternion) object.quaternion.copy(placement.quaternion);
  else if (placement && placement.rotation) object.rotation.fromArray(placement.rotation);
  if (placement && placement.mountScale) object.scale.fromArray(placement.mountScale);
}

function firstRenderable(root) {
  let visible = null;
  let any = null;
  root.traverse((object) => {
    if (!(object.isMesh || object.isLine || object.isPoints)) return;
    if (!any) any = object;
    const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
    if (!visible && object.visible && materials.every((material) => !material || material.visible !== false)) visible = object;
  });
  return visible || any;
}

export function disposeDetachedObject(root, state = null) {
  const steps = disposeDetachedObjectSteps(root, state);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Canonical paced teardown; the synchronous compatibility API above fully drains
// this generator. DFS order is pre-order, root first, and shared-asset guards remain
// identical when a deferred commit suspends while owning the detached subtree.
export function* disposeDetachedObjectSteps(root, state = null) {
  try { root?.userData?.releaseAuthoredAssetResidency?.('detached-root-disposed'); } catch { /* continue teardown */ }
  // Root hooks are fenced individually â€” a throwing hook must not veto the
  // subtree teardown (a retry mint would re-throw at the same hook and leak the
  // whole tree).
  const releaseStandIn = root && root.userData && root.userData.admissionStandInRelease;
  if (typeof releaseStandIn === 'function') {
    try { releaseStandIn(); }
    catch (error) {
      noteLaneFault(state, 'teardown.standInRelease');
      dedupWarn('teardown:standInRelease', '[partsLibrary] admission stand-in release failed', error);
    }
  }
  const disposePresentation = root && root.userData && root.userData.disposeWorldSitePresentation;
  if (typeof disposePresentation === 'function') {
    try { disposePresentation(); }
    catch (error) {
      noteLaneFault(state, 'teardown.sitePresentation');
      dedupWarn('teardown:sitePresentation', '[partsLibrary] site presentation dispose failed', error);
    }
  }
  const detachMotion = root && root.userData && root.userData.detachAuthoredMotion;
  if (typeof detachMotion === 'function') {
    try { detachMotion(state); }
    catch (error) {
      noteLaneFault(state, 'teardown.authoredMotion');
      dedupWarn('teardown:authoredMotion', '[partsLibrary] authored-motion detach failed', error);
    }
  }
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    object.castShadow = false;
    try {
      releaseStaticBatchGeometryForObject(object);
      if (object.geometry && typeof object.geometry.dispose === 'function'
        && !(object.geometry.userData && object.geometry.userData.spacefaceSharedAsset)) {
        object.geometry.dispose();
      }
      const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      for (const material of materials) {
        if (material && material.userData && material.userData.spacefaceSharedAsset) continue;
        if (material && typeof material.dispose === 'function') material.dispose();
      }
    } catch { /* best-effort â€” a bad node can't veto the rest of the walk */ }
    const children = object.children || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

function disposeDetachedPlaceFallback(root, state = null) {
  const steps = disposeDetachedPlaceFallbackSteps(root, state);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// Canonical paced fallback teardown; the synchronous compatibility API above
// fully drains this generator. Dedup sets remain in generator scope so a suspended
// walk keeps them across collection and disposal phases.
function* disposeDetachedPlaceFallbackSteps(root, state = null) {
  const releaseStandIn = root && root.userData && root.userData.admissionStandInRelease;
  if (typeof releaseStandIn === 'function') {
    try { releaseStandIn(); }
    catch (error) {
      noteLaneFault(state, 'teardown.standInRelease');
      dedupWarn('teardown:standInRelease', '[partsLibrary] admission stand-in release failed', error);
    }
  }
  try { root?.userData?.ceresCradleLayoutGuard?.dispose(); }
  catch (error) {
    noteLaneFault(state, 'teardown.cradleGuard');
    dedupWarn('teardown:cradleGuard', '[partsLibrary] cradle layout guard dispose failed', error);
  }
  const disposePresentation = root && root.userData && root.userData.disposeWorldSitePresentation;
  if (typeof disposePresentation === 'function') {
    try { disposePresentation(); }
    catch (error) {
      noteLaneFault(state, 'teardown.sitePresentation');
      dedupWarn('teardown:sitePresentation', '[partsLibrary] site presentation dispose failed', error);
    }
  }
  try { root?.userData?.detachAuthoredMotion?.(state); }
  catch (error) {
    noteLaneFault(state, 'teardown.authoredMotion');
    dedupWarn('teardown:authoredMotion', '[partsLibrary] authored-motion detach failed', error);
  }
  const geometries = new Set();
  const materials = new Set();
  const instances = new Set();
  const stack = [root];
  let visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (!object) continue;
    if ((++visited % 128) === 0) yield;
    object.castShadow = false;
    releaseStaticBatchGeometryForObject(object);
    const instance = object.userData?.renderPackageInstance;
    if (instance && typeof instance.dispose === 'function') instances.add(instance);
    if (object.geometry) geometries.add(object.geometry);
    const list = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
    for (const material of list) if (material) materials.add(material);
    const kids = object.children || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  let disposed = 0;
  for (const geometry of geometries) {
    if ((++disposed % 128) === 0) yield;
    if (geometry.userData?.spacefaceSharedFallback || geometry.userData?.spacefaceSharedAsset) continue;
    if (typeof geometry.dispose === 'function') {
      try { geometry.dispose(); } catch { /* per-node dispose â€” teardown continues */ }
    }
  }
  for (const material of materials) {
    if ((++disposed % 128) === 0) yield;
    if (material.userData && material.userData.spacefaceSharedAsset) continue;
    if (typeof material.dispose === 'function') {
      try { material.dispose(); } catch { /* per-node dispose â€” teardown continues */ }
    }
  }
  // A package owns its lease and may sever its whole tree on release. The resource journal
  // and shadow membership must be complete before that destructive callback can run.
  for (const instance of instances) {
    if ((++disposed % 128) === 0) yield;
    try { instance.dispose('detached-place-disposed'); } catch { /* other leases still retire */ }
  }
}

function hashString(value) {
  let hash = 2166136261;
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Test seams: the two ways an authored primitive's material resolves (shared cache / ship-local clone). */
export function sharedMaterialForProbe(base, tags, palette) {
  return sharedMaterialFor(base, tags, palette);
}

export function dedicatedMaterialForProbe(base, tags, palette, cache, instanceKey) {
  return dedicatedMaterialFor(base, tags, palette, cache, instanceKey);
}

/** ROCK-04 test seam: clear the shared pool so a probe sees a cold cache. */
export function resetSharedMaterialsForProbe() {
  sharedMaterialVariants.clear();
}

/** Contract/CI probe: immutable hull share keys must canonicalize negligible emissive deltas. */
export function runMaterialSharingContractProbe(THREE_NS = THREE) {
  sharedMaterialVariants.clear();
  const matA = new THREE_NS.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.581,
    metalness: 0.182,
  });
  const matB = new THREE_NS.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x000000,
    emissiveIntensity: 0.004,
    roughness: 0.579,
    metalness: 0.181,
  });
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const sharedA = sharedMaterialFor(matA, {}, palette);
  const sharedB = sharedMaterialFor(matB, {}, palette);
  const texturedHull = sharedMaterialFor(
    new THREE_NS.MeshStandardMaterial({
      color: 0xffffff,
      map: { uuid: 'probe-hull-albedo', image: { width: 512, height: 512 } },
      roughness: 0.58,
      metalness: 0.18,
    }),
    {},
    palette,
  );
  const maplessHull = sharedMaterialFor(matA, {}, palette);
  const canopyA = sharedMaterialFor(
    new THREE_NS.MeshPhysicalMaterial({ transmission: 0.6, transparent: true, depthWrite: false }),
    { canopy: true },
    palette,
  );
  const canopyB = sharedMaterialFor(
    new THREE_NS.MeshPhysicalMaterial({ transmission: 0.6, transparent: true, depthWrite: false }),
    { canopy: true },
    palette,
  );
  const semanticMaterial = (role, uuid) => {
    const material = new THREE_NS.MeshStandardMaterial({ color: 0xffffff, emissive: 0x000000 });
    material.map = { uuid, image: { width: 64, height: 64 } };
    material.userData.spacefaceMaterialRole = role;
    return material;
  };
  const geology = sharedMaterialFor(semanticMaterial('geology', 'probe-geology'), { tint: 'hull' }, palette);
  const warning = sharedMaterialFor(semanticMaterial('warning', 'probe-warning'), { tint: 'accent' }, palette);
  const mechanical = sharedMaterialFor(semanticMaterial('mechanical', 'probe-mechanical'), { tint: 'hull' }, palette);
  const altPalette = { hull: '#808090', accent: '#A0EEF8', thruster: '#66DDEE', dark: '#206070' };
  const texturedHullAlt = sharedMaterialFor(
    new THREE_NS.MeshStandardMaterial({
      color: 0xffffff,
      map: { uuid: 'probe-hull-albedo', image: { width: 512, height: 512 } },
      roughness: 0.58,
      metalness: 0.18,
    }),
    {},
    altPalette,
  );
  const mechanicalAlt = sharedMaterialFor(semanticMaterial('mechanical', 'probe-mechanical'), { tint: 'hull' }, altPalette);
  return {
    hullShareMerged: sharedA === sharedB,
    maplessHullCanonicalized: maplessHull === texturedHull,
    canopyShareMerged: canopyA === canopyB,
    sharedVariantCount: sharedMaterialVariants.size,
    readabilityShellMerged: readabilityShellMaterial(matA, palette) === readabilityShellMaterial(matB, palette),
    geologyPreservesAuthoredColor: geology.color.getHex() === 0xffffff && geology.emissive.getHex() === 0x000000,
    warningPreservesAuthoredColor: warning.color.getHex() === 0xffffff && warning.emissive.getHex() === 0x000000,
    mechanicalUsesDarkPalette: mechanical.color.b > mechanical.color.r
      && mechanical.color.b > mechanical.color.g
      && mechanical.color.r > 0.85,
    // Color variants remain distinct instances (visual parity) but share program-family names.
    hullProgramFamilyShared: texturedHull.name === texturedHullAlt.name
      && texturedHull.name === 'SF_Shared_hull_textured_hull'
      && texturedHull !== texturedHullAlt
      && texturedHull.color.getHex() !== texturedHullAlt.color.getHex(),
    mechanicalProgramFamilyShared: mechanical.name === mechanicalAlt.name
      && mechanical.name === 'SF_Shared_mechanical_dark'
      && mechanical !== mechanicalAlt,
    authoredHullRoleStamped: texturedHull.userData.spacefaceSharedMaterialRole === 'hull'
      && texturedHullAlt.userData.spacefaceSharedMaterialRole === 'hull',
    authoredPaintSharesProgramFamily: texturedHull.userData.spacefaceProgramFamily
      === texturedHullAlt.userData.spacefaceProgramFamily,
  };
}
