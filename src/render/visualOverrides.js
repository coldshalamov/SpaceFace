import { cinderglassJobLatchPaint } from '../features/cinderglassJob/physical.js';
import { isRigWorkshopBody } from '../features/rigWorkshop/render.js';
import { LAST_SHIFT, lastShiftBodyKey } from '../data/lastShift.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { isLanternWardHardwareEntity } from '../data/lanternWardHardware.js';
import { isBerthTank } from './berthTank.js';
import { isPowerChargeEntity, isRepairCanisterEntity } from '../core/pickupKind.js';
import { frontierModuleKind } from './frontierModules.js';
import { isLatchActor } from './latchNineVisuals.js';
import { isTallyThreeAssessor } from './tallyThreeVisuals.js';
import { isCeresWorkfleetPlace } from './ceresWorkfleetVisuals.js';
import { isCeresShipbreakSection } from './ceresShipbreakVisuals.js';
// Bespoke visual overrides for hero assets plus the authored-asset boundary.
// Explicit authored identities fail closed. A load/build problem may leave an entity temporarily
// absent and diagnostic, but it must never publish a visually unrelated procedural body first.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { needsWaspFins, waspStandInFins } from './ships/standInFittings.js';
import { gunSteelMaterial } from './fittedGuns.js';
import { floorGunModel } from './swarmShopHardware.js';
import { mountServiceHoist } from './serviceHoist.js';
import { getGeometry } from './visualResources.js';
import { buildKestrelHero } from './ships/kestrelHero.js';
import { buildConcordPatrol } from './ships/concordPatrol.js';
import { buildReaverPirate } from './ships/reaverPirate.js';
import { buildMeridianTrader } from './ships/meridianTrader.js';
import { buildDriftBarge } from './ships/driftBarge.js';
import { buildQuietRaider } from './ships/quietRaider.js';
import { buildVaelSniper } from './ships/vaelSniper.js';
import { loadAuthoredPart } from './assetLoader.js';
import {
  isFlightStaticRenderPackageEligible,
  materializeFlightStaticPackagePrimitivesSteps,
  disposeDetachedPackagedGroupSteps,
} from './renderPackageLoader.js';
import { preparePackageGeometryForBinding } from './packageCpuDetach.js';
import { freezeStaticChildMatricesSteps, freezeStaticTransformRootMarked, updateMatrixWorldSteps } from './staticChildMatrices.js';
import { build47aScenarioProp } from './scenarioProps47a.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { foundryTapPreparationFor, proveFoundryTapReuse, rememberFoundryTapPreparation } from './foundryTapPreparation.js';
import {
  batchPackagedPropOpaqueMeshesSteps,
  batchScenarioPropOpaqueMeshes,
} from './scenarioPropBatching.js';
import {
  GENERIC_TOW_PACKAGED_PROP,
  SCENARIO_47A_PACKAGED_PROPS,
} from '../data/scenarios/47aLiveScene.js';
import { modelTruthRow, modelTruthRowForEntity } from '../data/modelTruth.js';
import {
  admissionOwnerInactive,
  authoredReadmissionStatus,
  boundaryLiveEntity,
  applyAuthoredSurfaceTint,
  buildAuthoredCargoCapsule,
  buildAuthoredPlaceProp,
  buildFallbackPlaceProp,
  buildAuthoredStationArchetype,
  carryAdmittedOnceStamp,
  enqueueBoundaryUpgrade,
  markAuthoredBoundaryForReadmission,
  prepareAuthoredVisualPipelines,
  releaseBoundaryResidency,
  resolvePlaceFileForEntity,
  staleAuthoredRunVerdict,
  requiresProductionWholeShipForEntity,
  residencyOptionsForBoundary,
  residencyRegistryForStandInRecord,
  paletteFor, placePropInstancePalette, sharedMaterialFor,
  waitForOpeningGraphPublicationRelease,
  wrapShipWithAuthoredParts,
  queuePacedDetachedTeardown,
} from './partsLibrary.js';
import { isReleaseAssetMode } from './releaseMode.js';
import { fixedDressingContact } from './runtime/residencyAdmissionQueries.js';
import { canonicalizeInstalledSurfaceProgramKey } from './illustratedSurface.js';
import { configureTransparentSinglePassSurfaces } from './transparentSinglePassPolicy.js';
import {
  applyIndustrialMaterialFamilies,
  resolveIndustrialAssetKey,
} from './industrialMaterialFamilies.js';
import {
  hasExplicitAuthoredGeologyPresentation,
  hasExplicitAuthoredPayloadPresentation,
  PRESENTATION_ADMISSION,
  setPresentationAdmission,
} from '../core/presentationAdmission.js';
import { createDrawableResidencyCheck, geometryGpuResident, yieldToBrowser } from './residencyManager.js';
import { canonicalizeAuthoredProgramState, canonicalProgramsLinked } from './programCanon.js';
import { retainWreckDamage } from './ships/shipDamage.js';
import { HULK_COLOR_SCALE, unpoweredHullPaint, wreckPaletteFor } from './ships/wreckPaint.js';
import { notePacedFrameSpend } from './decodeTasks.js';
import { attachNestBayIndicators } from './nestBayVisuals.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { ironKrakenWreckProfileFor } from './ironKrakenWreckVisuals.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { finishQuarriedStone, getReadyRockSurfaceTextures } from './rockSurfaceLibrary.js';
import { protectSharedGpuResource } from './residencyManager.js';

const KESTREL_HERO_ASSET_ID = 'SF_K0_KESTREL_BORROWED_TIME';

export function isPlayerKestrel(entity) {
  return !!entity && entity.type === 'ship' && entity.isPlayer === true
    && entity.data && entity.data.defId === 'ship_kestrel';
}

function requiresProductionWholeShip(entity) {
  // One required-body gate with the parts library. Traffic-role maps keep Helios civilians on
  // Lark/Span/Cradle; roster defs, the liner, smuggler/pirate, and the recovery tug stay complete.
  return requiresProductionWholeShipForEntity(entity);
}

function isUnderstoryGardenPlace(entity) {
  const data = entity?.data;
  return entity?.type === 'garden' && entity.factionId === 'faction_understory'
    && data?.understoryGarden === true && data.placeId === 'place_dead_hulk'
    // Other explicit identities keep their existing visual owner. Never dress a different
    // authored body as a garden merely because a stale placeId was also carried in data.
    && !data.archetypeGlb && !data.landmarkGlb && !data.assetId && !data.assetRef
    && !data.packagedPropFile && !data.claimSpecId && !data.claimOwned && !data.storyPropKind;
}

function isWorldPlaceProp(entity) {
  if (!entity || !entity.data) return false;
  if (isOrchardFrame(entity) || isLatchActor(entity) || isTallyThreeAssessor(entity) || hasExplicitAuthoredGeologyPresentation(entity) || isCeresShipbreakSection(entity) || isCeresWorkfleetPlace(entity)) return true;
  // These mission props have explicit authored bodies even though their simulation types are
  // payload/beacon rather than fx. Keep their simulation identity and route only the known GLB
  // identities through authored-place admission.
  if (entity.data.storyPropKind === 'runaway_kiln' || entity.data.storyPropKind === 'eighth_bell') return true;
  // fh2-u-nest-baffle: the Nest carrier's removable doors are beacon bodies
  // carrying the procedural baffle part; route them through the place builder
  // exactly like the kiln/bell story props (simulation identity untouched).
  if (entity.data.storyPropKind === 'nest_door' && entity.data.placeId === 'place_nest_baffle') return true;
  if (isUnderstoryGardenPlace(entity)) return true;
  if (entity.type === 'prop' && entity.data.closedRefineryProp === true) return true;
  if (entity.type !== 'fx') return false;
  return typeof entity.data.placeId === 'string' || typeof entity.data.landmarkGlb === 'string';
}

function hasStationArchetype(entity) {
  if (entity?.type !== 'station' || !entity.data) return false;
  const data = entity.data;
  if (typeof data.archetypeGlb === 'string' && data.archetypeGlb.length > 0) return true;
  // Follow the preload resolver for an untagged port or gate. Shader probes and
  // station-shaped arena furniture have their own builders and never claim a berth.
  return data.precompileProbe !== true && !!(data.stationId || data.stationTypeId || data.isGate || data.isWormhole)
    && !!resolvePlaceFileForEntity(entity);
}

export { isReleaseAssetMode };

function releaseAssetError(message, cause) {
  const error = new Error(message);
  if (cause) error.cause = cause;
  return error;
}

function assertReleaseHeroVisual(entity, visual, releaseMode) {
  if (!releaseMode || !isPlayerKestrel(entity)) return;
  if (visual && visual.userData && visual.userData.assetId === KESTREL_HERO_ASSET_ID) return;
  if (visual && visual.userData && visual.userData.authoredAdmissionSubstrate === true) return;
  throw releaseAssetError('[visualOverrides] release mode requires Kestrel hero asset; procedural fallback is forbidden');
}

function reportVisualWarning(options, message, error) {
  if (typeof options.onWarning === 'function') {
    options.onWarning(message, error);
    return;
  }
  if (error) console.warn(message, error);
  else console.warn(message);
}

function unavailableVisual(entity, reason, error) {
  const root = new THREE.Group();
  const kind = entity && entity.type ? entity.type : 'entity';
  root.name = `${kind}_AuthoredVisualUnavailable`;
  root.visible = false;
  root.userData.kind = kind;
  root.userData.authoredAssetState = 'unavailable';
  root.userData.authoredVisualRoot = 'none-build-failed';
  root.userData.visualBuildFailed = true;
  root.userData.visualBuildFailureReason = reason;
  if (error && error.message) root.userData.visualBuildFailureMessage = error.message;
  root.userData.renderContract = {
    assetBoundary: 'fail-closed authored identity',
    gracefulFallback: false,
  };
  return root;
}

// PQ-190.00 — the style slice binds material families at the exact authored swap, never per frame.
//
// Ship, station and cargo publishers supply the admitted GLB URLs. Resolve those URLs rather
// than duplicating the parts library's ship/asset selection from entity definition IDs.
function settleIndustrialSurfacing(payload, options) {
  if (!payload) return;
  const root = payload.authoredRoot || payload.root || payload.boundary;
  if (!root) return;
  const assetKey = resolveIndustrialAssetKey({
    authoredParts: payload.authoredParts,
    entity: payload.entity,
    userData: payload.boundary && payload.boundary.userData,
  });
  if (!assetKey) return;
  try { applyIndustrialMaterialFamilies(root, assetKey); }
  catch (error) {
    reportVisualWarning(options, '[visualOverrides] industrial material family pass failed; authored response retained', error);
  }
}

/**
 * Resolving marker — the only drawable a pending authored ship ever shows. One shared geometry
 * and one shared material across every substrate: it must never pay the bloomScene compile
 * brick the authored-pending gate exists to avoid, so it uses the already-warm Standard family.
 * The shape is deliberately abstract (a dim translucent dart scaled to the entity radius) — it
 * says "a contact is resolving here" without impersonating any ship identity, which is the
 * contract the fail-closed authored boundary protects.
 */
const RESOLVING_MARKER_GEOMETRY = new THREE.OctahedronGeometry(1, 0);
RESOLVING_MARKER_GEOMETRY.userData.spacefaceSharedAsset = true;
const RESOLVING_MARKER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x39496b,
  emissive: 0x2b4a72,
  emissiveIntensity: 0.6,
  roughness: 0.9,
  metalness: 0.05,
  transparent: true,
  opacity: 0.5,
  depthWrite: false,
});
RESOLVING_MARKER_MATERIAL.userData.spacefaceSharedAsset = true;
// Canon-stamp puts the bare marker key inside the warmed Standard family space — without it the
// first pending boundary pays a linkProgram on the exact frame the marker appears.
canonicalizeInstalledSurfaceProgramKey(RESOLVING_MARKER_MATERIAL);

// GFX-12: a pending authored ship shows its own lowest-detail resident body instead of the
// abstract marker whenever the catalog record is already resident (the normal cold-start case —
// the canonical library completes before control). Stand-in meshes share the record's geometry
// buffers outright and draw through this module-level cache of opaque MeshStandardMaterial keyed
// by the primitive's base/emissive colour — no maps, no vertex colours, no instancing — so the
// stand-in links no new program variant in bloomScene, same as the marker it replaces.
const STAND_IN_MATERIALS = new Map();
// Coarsest first: a stand-in is a temporary silhouette, and whole-ship LOD0 records carry dozens
// of primitives (mechanical/hull/armor/lights/nav as separate meshes). Drawing those while a ship
// is pending costs far MORE draws than the committed model's merged static groups — the fallback
// ends up being the heaviest thing on screen and starves the very admission it waits for. LOD2
// keeps the silhouette in a handful of draws; the swap-pop is a few frames of an already-flat body.
const STAND_IN_LOD_PREFERENCE = ['lod2', 'lod1', 'lod0'];
const FLOWN_HULL_LOD_PREFERENCE = ['lod0', 'lod1', 'lod2'];
const WHOLE_SHIP_STAND_IN_TARGET_LENGTH = 1.72;
// A pending substrate retries its resident-record lookup at this cadence, not every frame —
// the lookup scans the renderer's resolved libraries and settled decode cache.
const STAND_IN_RETRY_MS = 200;

let resolvingMarkerFallbacks = 0;
// wrapShipWithAuthoredParts Object.assign()s the substrate's userData onto the boundary, so the
// pending flag exists on two nodes and every settle path can run twice. Settlement is keyed by
// the marker OBJECT — shared by both userData copies — which makes every release idempotent.
const countedFallbackMarkers = new WeakSet();

/**
 * Gauge: how many admission substrates are currently on the abstract octahedron. Raised when a
 * substrate cannot find a resident record at build, dropped when the pending retry lands the
 * ship's own stand-in. A settled cold New Game reads 0.
 */
export function resolvingMarkerFallbackCount() {
  return resolvingMarkerFallbacks;
}

function publishResolvingMarkerFallbacks() {
  const render = globalThis && globalThis.window && globalThis.window.SF
    && globalThis.window.SF.state && globalThis.window.SF.state.render;
  if (render) render.resolvingMarkerFallbacks = resolvingMarkerFallbacks;
}

function settleFallbackMarker(marker) {
  if (!marker || !countedFallbackMarkers.delete(marker)) return false;
  resolvingMarkerFallbacks--;
  publishResolvingMarkerFallbacks();
  return true;
}

// TEXTURE-LATE-1: the renderer whose presented frame is about to draw a stand-in. Set by
// syncResolvingMarker. It can upload an ordinary stand-in's base map. A
// fresh wreck instead checks its already-flown plates without uploading.
let standInUploadRenderer = null;
export function setStandInUploadRenderer(renderer) {
  standInUploadRenderer = renderer && typeof renderer === 'object' ? renderer : null;
}

// The authored surface reduced to what a stand-in wears: one colour, one glow, one picture.
function standInSurface(primitiveMaterial) {
  const authoredStandIn = primitiveMaterial && primitiveMaterial.userData
    && primitiveMaterial.userData.spacefaceStandInColor;
  const color = Array.isArray(authoredStandIn) && authoredStandIn.length === 3
    && authoredStandIn.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
    ? new THREE.Color().setRGB(...authoredStandIn).getHex()
    : primitiveMaterial && primitiveMaterial.color ? primitiveMaterial.color.getHex() : 0x6a7688;
  // A textured glow's factor (often white) scales only the lights in its mask.
  // The proxy keeps just the base map. Leave masked lights to the full surface,
  // and keep whole-part lamps even when admission supplied a neutral white map.
  const mask = primitiveMaterial?.emissiveMap;
  const emissive = primitiveMaterial?.emissive && (primitiveMaterial.emissiveIntensity ?? 1) > 0
    && (!mask || mask.isSpacefaceNeutralMap === true)
    ? primitiveMaterial.emissive.getHex() : 0;
  // TEXTURE-LATE-1: the stand-in replaces a body the player is watching. A flat color factor
  // is that authored hull's raw paint, not its surface — under the sector light it reads as a
  // reflective gold box, and then the real textures "blip in" at commit. The record is already
  // decoded, so its authored base-color map exists: draw the silhouette with the real paint and
  // keep the flat response (no normal/ORM) so one shared program still serves every stand-in.
  const baseMap = primitiveMaterial && primitiveMaterial.map && primitiveMaterial.map.isTexture === true
    && primitiveMaterial.transparent !== true
    && (primitiveMaterial.map.channel == null || primitiveMaterial.map.channel === 0)
    ? primitiveMaterial.map : null;
  return { color, emissive, baseMap };
}

function standInMaterialFor(primitiveMaterial) {
  return sharedStandInMaterial(standInSurface(primitiveMaterial));
}

// The cook keeps a hull's paint in its vertices and leaves the brightest of each channel on the material, so the
// material alone is a glaring cream. A ship that has just died wears the average of its real paint, with its lamps out,
// on the stand-in's own warmed program.
const vertexPaint = new WeakMap();
const standInTone = new THREE.Color();
function deadStandInMaterial({ geometry, material }) {
  const surface = standInSurface(material), paint = geometry.getAttribute?.('color');
  standInTone.setHex(surface.color).multiplyScalar(HULK_COLOR_SCALE);
  if (paint?.count > 0 && paint.itemSize >= 3 && (paint.array || paint.data?.array)?.length) {
    let mean = vertexPaint.get(geometry);
    if (!mean) {
      vertexPaint.set(geometry, mean = new THREE.Color(0, 0, 0));
      for (let i = 0; i < paint.count; i++) { mean.r += paint.getX(i); mean.g += paint.getY(i); mean.b += paint.getZ(i); }
      mean.multiplyScalar(1 / paint.count);
    }
    standInTone.multiply(mean);
  }
  return sharedStandInMaterial({ color: standInTone.getHex(), emissive: 0, baseMap: surface.baseMap });
}

function sharedStandInMaterial({ color, emissive, baseMap }, vertexColors = false) {
  const key = `${vertexColors ? 'v:' : ''}${baseMap ? `m:${baseMap.uuid}:` : ''}${color}|${emissive}`;
  let material = STAND_IN_MATERIALS.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      map: baseMap,
      emissive,
      emissiveIntensity: emissive ? 0.9 : 0,
      roughness: 0.9,
      metalness: 0.08,
      vertexColors,
    });
    material.userData.spacefaceSharedAsset = true;
    material.userData.authoredResolvingMarker = true;
    canonicalizeInstalledSurfaceProgramKey(material);
    material.dispose = () => {};
    STAND_IN_MATERIALS.set(key, material);
    if (baseMap && standInUploadRenderer && typeof standInUploadRenderer.initTexture === 'function') {
      // One upload per shared stand-in material, while the stock look is still the picture.
      // A texture with no CPU bytes (a package mirror released after its own upload) needs
      // nothing here: its GPU copy is already bound, or the residency lane refills it.
      const payloadPresent = baseMap.isCompressedTexture === true
        ? (Array.isArray(baseMap.mipmaps) && baseMap.mipmaps.length > 0)
        : !!baseMap.image;
      if (payloadPresent) {
        try { standInUploadRenderer.initTexture(baseMap); } catch (_) { /* the proof gate covers it */ }
      }
    }
  }
  return material;
}

/**
 * Ordinary markers use the coarsest authored tier. A just-killed ship keeps
 * the nearest resident tier so separately mounted panels can break away.
 * Untagged primitives are always-visible in the composed body, so they ride every tier here too.
 */
function standInPrimitivesFor(record, flownHull = false) {
  let primitives = record && Array.isArray(record.primitives) ? record.primitives : [];
  if (flownHull) primitives = primitives.filter(({ geometry, material, tags, name }) =>
    geometry && material && material.visible !== false && material.blending !== THREE.AdditiveBlending
    && tags?.damageRole !== 'navLight' && !/^COLLISION_|HOOK_(NAV_|DRIVE_CORE|SENSOR_)|_Lights_/.test(name));
  const tagged = new Set();
  for (const primitive of primitives) {
    const level = primitive.tags && primitive.tags.lod;
    if (level) tagged.add(level);
  }
  // A cold sibling cannot stand in for an already-uploaded skin.
  const preference = flownHull ? FLOWN_HULL_LOD_PREFERENCE : STAND_IN_LOD_PREFERENCE;
  const level = preference.find((candidate) => tagged.has(candidate)
    && (!flownHull || primitives.every(p => p.tags?.lod !== candidate || geometryGpuResident(p.geometry)))) || null;
  if (flownHull && tagged.size && !level) return [];
  return primitives.filter((primitive) => (
    !primitive.tags || !primitive.tags.lod || primitive.tags.lod === level
  ));
}

// Non-ship boundaries resolve through a renderer-bound lookup registered once at
// installVisualOverrides — the wrap-time callers never see a renderer. Ships keep their
// per-substrate resolver; this registry covers the boundary-seat families (stations, place
// roots, cargo capsules, packaged props) that only know their authored file.
let boundaryStandInResolver = null;

export function setBoundaryStandInResolver(resolver) {
  boundaryStandInResolver = typeof resolver === 'function' ? resolver : null;
}

// THREE DRAWS PER HULL KIND, AT MOST. A stand-in is a static silhouette, so a record's leaves are
// merged once and every waiting ship of that record shares the buffers (standInBatch.js draws them
// together). Colour and glow are painted into the vertices; only a picture needs its own draw, so
// the two pictures covering most of the hull keep theirs and the rest of the parts wear their colour.
const STAND_IN_PICTURES = 2;
const STAND_IN_MERGED = new WeakMap(); // record -> [{ geometry, material }] | null (not mergeable)
const WASP_STAND_IN_MERGED = new WeakMap();
const STAND_IN_MERGE_MAX_VERTICES = 400000;

function buildStandInDirectLeaves(primitives, targetParent, finish = null, ready = null) {
  for (const primitive of primitives) {
    if (!primitive.geometry) continue;
    // The substrate teardown path respects this flag; residency eviction disposes through its own
    // resource handles, not detached-object traversal, so the record's buffers stay safe.
    primitive.geometry.userData = primitive.geometry.userData || {};
    primitive.geometry.userData.spacefaceSharedAsset = true;
    const paint = finish ? finish(primitive) : ready && contactFinishes.get(primitive);
    const mesh = new THREE.Mesh(primitive.geometry, paint || standInMaterialFor(primitive.material));
    // One cold machinery map should not wash the paint off the rest of a hull.
    if (paint && ready && !canonicalProgramsLinked(mesh, ready)) mesh.material = standInMaterialFor(primitive.material);
    mesh.name = `StandIn_${primitive.name || 'Primitive'}`;
    if (primitive.matrix) primitive.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.spacefaceSharedAsset = true;
    mesh.userData.authoredResolvingMarker = true;
    targetParent.add(mesh);
  }
}

// The opening pass draws the same leaves used by an approaching contact
// while its final batches are assembled. A weak key keeps the decal, shader
// and physical maps with the decoded part through that handoff only.
const contactFinishes = new WeakMap();

export function buildContactPaint(parent, entity, record) {
  const primitives = standInPrimitivesFor(record);
  if (!primitives.length || primitives.some(p => !p.geometry || !p.material
      || p.material.transparent || p.material.visible === false)) return false;
  const palette = placePropInstancePalette(entity, paletteFor(entity));
  buildStandInDirectLeaves(primitives, parent, p => sharedMaterialFor(p.material, p.tags, palette));
  return true;
}

export function rememberContactPaint(record, parent) {
  const parts = standInPrimitivesFor(record);
  if (parts.length !== parent.children.length) return;
  for (let i = 0; i < parts.length; i++) {
    const mesh = parent.children[i];
    if (mesh.geometry === parts[i].geometry && mesh.material?.userData?.spacefaceSharedAsset === true) {
      contactFinishes.set(parts[i], mesh.material);
    }
  }
}

// A freshly killed ship has already flown on this device. Borrow its
// current mesh and paint while the burnt finish is being fitted. Decoding
// alone never qualifies. Keep the warmed collision marker if a buffer,
// texture or colour program is missing. This walk schedules no GPU work.
const unpoweredPaint = new WeakMap();
function borrowFlownHull(primitives, parent, renderer, entity) {
  if (!renderer) return false;
  const ready = createDrawableResidencyCheck(renderer);
  const palette = wreckPaletteFor(entity);
  for (const part of primitives) {
    const { geometry, material, name, tags } = part;
    const live = sharedMaterialFor(material, tags, palette);
    let paint = unpoweredPaint.get(live);
    if (!paint) {
      paint = unpoweredHullPaint(live);
      unpoweredPaint.set(live, paint);
    }
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.name = name || 'Hull';
    mesh.userData.borrowedGeometryMaterial = true;
    mesh.userData.authoredResolvingMarker = true;
    mesh.userData.spacefaceTags = tags;
    if (part.matrix) part.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    parent.add(mesh);
  }
  retainWreckDamage(parent.children);
  for (let i = parent.children.length - 1; i >= 0; --i) {
    const part = parent.children[i];
    if (!part.visible) parent.remove(part);
  }
  canonicalizeAuthoredProgramState(parent);
  return canonicalProgramsLinked(parent, ready);
}

function floatAttributeCopy(attribute, matrix, isNormal) {
  const count = attribute.count;
  const out = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  const normalMatrix = isNormal && matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
  for (let i = 0; i < count; i++) {
    v.set(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    if (isNormal) { if (normalMatrix) v.applyMatrix3(normalMatrix); v.normalize(); }
    else if (matrix) v.applyMatrix4(matrix);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return new THREE.BufferAttribute(out, 3);
}

function triangleArea(geometry) {
  const p = geometry.getAttribute('position').array, index = geometry.index?.array;
  let area = 0;
  for (let i = 0, n = index ? geometry.index.count : p.length / 3; i + 2 < n; i += 3) {
    const a = (index ? index[i] : i) * 3, b = (index ? index[i + 1] : i + 1) * 3, c = (index ? index[i + 2] : i + 2) * 3;
    const x1 = p[b] - p[a], y1 = p[b + 1] - p[a + 1], z1 = p[b + 2] - p[a + 2];
    const x2 = p[c] - p[a], y2 = p[c + 1] - p[a + 1], z2 = p[c + 2] - p[a + 2];
    area += Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2) / 2;
  }
  return area;
}

// A part that lost its picture wears its paint at half strength: a texture's colour factor is the
// paint before the picture darkens it, and on its own reads as bare white plate.
function paintStandInPiece(piece, { color, emissive }, dimmed) {
  const paint = new THREE.Color(color);
  if (dimmed) paint.multiplyScalar(0.5);
  if (emissive) paint.add(new THREE.Color(emissive).multiplyScalar(0.9));
  const count = piece.getAttribute('position').count, colors = new Float32Array(count * 3);
  const r = Math.min(1, paint.r), g = Math.min(1, paint.g), b = Math.min(1, paint.b);
  for (let i = 0; i < colors.length; i += 3) { colors[i] = r; colors[i + 1] = g; colors[i + 2] = b; }
  piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function standInMergedParts(record, primitives, wasp) {
  const cache = wasp ? WASP_STAND_IN_MERGED : STAND_IN_MERGED;
  if (cache.has(record)) return cache.get(record);
  // Keep a failed merge on the direct-leaf path for this silhouette.
  cache.set(record, null);
  let parts = null;
  try {
    const usable = [];
    let vertices = 0;
    for (const primitive of primitives) {
      const source = primitive.geometry;
      if (!source) continue;
      const position = source.getAttribute && source.getAttribute('position');
      // A geometry whose CPU arrays were released after upload (package CPU detach) cannot be
      // merged if position/index is missing. Package CPU detach always keeps position+index and
      // only releases normals; detached normals are recomputed smoothly from the kept positions
      // and indices instead of refusing the merge.
      if (!position || !position.array || position.array.length < position.count * position.itemSize
        || position.itemSize !== 3) return null;
      const index = source.index;
      if (index && (!index.array || index.array.length < index.count)) return null;
      vertices += position.count;
      usable.push(primitive);
    }
    if (!usable.length || vertices > STAND_IN_MERGE_MAX_VERTICES) return null;
    const pieces = usable.map((primitive) => {
      const source = primitive.geometry;
      const piece = new THREE.BufferGeometry();
      const det = primitive.matrix ? primitive.matrix.determinant() : 1;
      const flipWinding = det < 0;
      const posAttr = floatAttributeCopy(source.getAttribute('position'), primitive.matrix || null, false);
      piece.setAttribute('position', posAttr);
      // TEXTURE-LATE-1: a merged stand-in wearing the record's own base-color map needs the
      // record's UVs too; without them the whole silhouette samples one texel and reads flat.
      const uv = source.getAttribute('uv');
      if (uv && uv.array && uv.itemSize === 2 && uv.array.length >= uv.count * 2) {
        const uvCopy = new Float32Array(uv.count * 2);
        // Package UVs can be normalized Uint16 or share a stride with other channels.
        if (!uv.isInterleavedBufferAttribute && uv.array instanceof Float32Array && uv.array.length === uvCopy.length) {
          uvCopy.set(uv.array);
        } else {
          for (let k = 0; k < uv.count; k++) {
            uvCopy[k * 2] = uv.getX(k);
            uvCopy[k * 2 + 1] = uv.getY(k);
          }
        }
        piece.setAttribute('uv', new THREE.BufferAttribute(uvCopy, 2));
      }
      const normal = source.getAttribute('normal');
      const normalValid = !!(normal && normal.array && normal.array.length >= normal.count * normal.itemSize && normal.itemSize === 3);
      if (normalValid) {
        piece.setAttribute('normal', floatAttributeCopy(normal, primitive.matrix || null, true));
      }
      if (source.index) {
        const srcIdx = source.index.array;
        const idxCount = source.index.count;
        const idxCopy = posAttr.count <= 65535 ? new Uint16Array(idxCount) : new Uint32Array(idxCount);
        if (flipWinding) {
          for (let k = 0; k + 2 < idxCount; k += 3) {
            idxCopy[k] = srcIdx[k];
            idxCopy[k + 1] = srcIdx[k + 2];
            idxCopy[k + 2] = srcIdx[k + 1];
          }
        } else {
          for (let k = 0; k < idxCount; k++) idxCopy[k] = srcIdx[k];
        }
        piece.setIndex(new THREE.BufferAttribute(idxCopy, 1));
      } else if (flipWinding) {
        // Reverse whole corners so the paint stays on the same side of each seam.
        for (const { array, itemSize, count } of Object.values(piece.attributes)) {
          for (let k = 0; k + 2 < count; k += 3) {
            const a = (k + 1) * itemSize, b = a + itemSize;
            for (let c = 0; c < itemSize; c++) {
              const value = array[a + c];
              array[a + c] = array[b + c];
              array[b + c] = value;
            }
          }
        }
      }
      return piece;
    });
    // Recompute missing or detached normals in place (keeps indexed meshes indexed and smooth).
    for (const piece of pieces) {
      if (!piece.getAttribute('normal')) piece.computeVertexNormals();
    }
    const surfaces = usable.map((primitive) => standInSurface(primitive.material));
    const covered = new Map();
    surfaces.forEach(({ baseMap }, i) => {
      if (baseMap) covered.set(baseMap, (covered.get(baseMap) || 0) + triangleArea(pieces[i]));
    });
    const kept = new Set([...covered].sort((a, b) => b[1] - a[1]).slice(0, STAND_IN_PICTURES).map(([map]) => map));
    const byPicture = new Map();
    surfaces.forEach((surface, i) => {
      const picture = kept.has(surface.baseMap) ? surface.baseMap : null;
      // The raw yellow paint covers even the spine. Keep the stripe
      // colour on the fins, with a blued steel spine like the live rig.
      if (wasp && /_Hull$/i.test(usable[i].name)) surface.color = 0x394451;
      paintStandInPiece(pieces[i], surface, surface.baseMap && !picture);
      let list = byPicture.get(picture);
      if (!list) byPicture.set(picture, list = []);
      list.push(i);
    });
    parts = [];
    for (const [baseMap, list] of byPicture) {
      const own = list.map((i) => pieces[i]);
      if (wasp && !baseMap) own.push(waspStandInFins(record.bounds.size[0] / WHOLE_SHIP_STAND_IN_TARGET_LENGTH));
      const indexed = own.every((piece) => piece.index);
      const ready = indexed ? own : own.map((piece) => (piece.index ? piece.toNonIndexed() : piece));
      const geometry = mergeCompatibleGeometries(ready);
      for (const piece of new Set([...own, ...ready])) piece.dispose();
      if (!geometry) return null;
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true, standInMerged: true };
      parts.push({
        geometry,
        material: sharedStandInMaterial({ color: 0xffffff, emissive: 0, baseMap }, true),
        leaves: list.map((i) => `StandIn_${usable[i].name || 'Primitive'}`),
      });
    }
  } catch (_) {
    return null;
  }
  cache.set(record, parts);
  return parts;
}

// The sector lease already owns a detached warm subject's buffers. Live
// boundary markers retain their own borrow until the boundary is removed.
export function lodStandInFor(entity, record, target = null, sectorLease = null) {
  const primitives = standInPrimitivesFor(record, target?.flownHull);
  const boundsSize = record && record.bounds && record.bounds.size;
  const sourceLength = Array.isArray(boundsSize) ? Number(boundsSize[0]) : 0;
  if (!primitives.length || !(sourceLength > 0)) return null;
  const sourceMax = Math.max(1e-6, ...boundsSize.map((value) => Number(value) || 0));
  const group = new THREE.Group();
  group.name = 'AuthoredResolvingStandIn';
  // Identical normalization to the composed body: the hull part mounts at target length 1.72 and
  // the hull group scales by entity.radius — the stand-in applies both in one transform. A
  // boundary-seat stand-in instead scales to the envelope its pending stamp already claims, so
  // the silhouette fills the reach the frame is grading — stations read at near-committed size.
  // Three arming semantics, matching the commit path: `fit` normalizes the record's longest
  // axis (fitPackagedGroup / payload-fit commits), `scale` applies the authored draw scale
  // (spindle payloads commit 1:1), `x` claims a committed X extent outright (place/station
  // stamps measure authored size x draw scale at the source).
  let entityScale = null;
  if (target) {
    if (Number.isFinite(target.fit)) entityScale = sourceLength * (target.fit / sourceMax);
    else if (Number.isFinite(target.scale)) entityScale = sourceLength * target.scale;
    else if (Number.isFinite(target.x)) entityScale = target.x;
  }
  if (entityScale == null) {
    entityScale = WHOLE_SHIP_STAND_IN_TARGET_LENGTH * (Number.isFinite(entity && entity.radius) ? entity.radius : 1);
  }
  const groupScale = entityScale / sourceLength;
  group.scale.setScalar(groupScale);
  // Ships only: a hull stand-in is what a crowded fight draws many of (places keep their leaves).
  const merged = entity && entity.type === 'ship'
    ? standInMergedParts(record, primitives, needsWaspFins(record, entity, sectorLease)) : null;
  let leafParent = group;
  if (merged) {
    const mergedSet = new THREE.Group();
    mergedSet.name = 'StandIn_Merged';
    for (const part of merged) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.name = 'StandIn_Merged';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData.spacefaceSharedAsset = true;
      mesh.userData.authoredResolvingMarker = true;
      mesh.userData.standInLeaves = part.leaves;
      mergedSet.add(mesh);
    }
    group.add(mergedSet);
    group.userData.standInMergedGroup = mergedSet;
    group.userData.standInAssetId = record.assetId || record.url || 'Ship';
    leafParent = null;
  }
  if (target?.flownHull) {
    if (!borrowFlownHull(primitives, group, standInUploadRenderer, entity)) return null;
  } else if (leafParent) {
    const physical = entity && (fixedDressingContact(entity)
      || (entity.type === 'payload' && entity.data?.physicalCustodyOnly));
    const ready = physical && standInUploadRenderer && contactFinishes.has(primitives[0])
      ? createDrawableResidencyCheck(standInUploadRenderer) : null;
    buildStandInDirectLeaves(primitives, leafParent, target?.killed ? deadStandInMaterial : null, ready);
  }
  if (!group.children.length) return null;
  // Live-residency borrow: record.residency.state was stamped once at decode and never flips,
  // so byte eviction can dispose these shared buffers mid-pending while the stand-in keeps
  // drawing them (a re-upload inside the presented frame). Retain the record against the
  // stand-in group's own lifecycle — 'removed' self-releases, and the detached-owner sweep
  // covers a substrate detached with the marker still parented inside.
  const borrowKey = !sectorLease && record.residency && record.residency.key;
  const borrowRegistry = residencyRegistryForStandInRecord(record);
  if (borrowKey && borrowRegistry && typeof borrowRegistry.retain === 'function') {
    borrowRegistry.retain(borrowKey, group, { role: 'resolving-stand-in' });
  }
  // Preview the commit's transform, not the authored frame: place/station bodies recenter the
  // record's bounds-center onto X,Z origin (payloads/packaged all three axes) and station
  // commits can yaw the approach channel — a stand-in drawn at authored offset snaps sideways
  // at commit by up to half the silhouette.
  if (target && (target.recenter === 'xz' || target.recenter === 'xyz')) {
    const center = record.bounds && record.bounds.center;
    const cx = Array.isArray(center) ? Number(center[0]) || 0 : 0;
    const cy = Array.isArray(center) ? Number(center[1]) || 0 : 0;
    const cz = Array.isArray(center) ? Number(center[2]) || 0 : 0;
    group.position.set(
      -cx * groupScale,
      target.recenter === 'xyz' ? -cy * groupScale : 0,
      -cz * groupScale,
    );
  }
  if (target && Number.isFinite(target.yawDeg) && target.yawDeg !== 0) {
    group.rotation.y = target.yawDeg * (Math.PI / 180);
  }
  group.userData.spacefaceSharedAsset = true;
  group.userData.authoredResolvingMarker = true;
  // A stand-in is the ship's own hull shape, not the abstract marker — the terminal admission
  // verdict may publish it as the lockable drawn body (syncResolvingMarker).
  group.userData.admissionStandInHull = true;
  return group;
}

/**
 * Opening veil warm exemplar (software GL): one hidden stand-in mesh on the shared stand-in material
 * and one resolving marker, so both programs link behind the loading shell instead of on the first
 * mid-flight ship admission (fx3: StandIn_*_Armor first link 0.4-1.1 s at ~+9.5 s after the lift).
 * The stand-in material is cached with a no-op dispose and the marker material is module-level, so
 * the linked programs stay resident for every later stand-in/marker; only the box geometry is the
 * caller's to dispose.
 */
export function createOpeningStandInWarmSubject() {
  const group = new THREE.Group();
  group.name = 'SF_OpeningStandInWarm';
  const standInGeo = new THREE.BoxGeometry(1, 1, 1);
  const standInMat = standInMaterialFor(null);
  const standIn = new THREE.Mesh(standInGeo, standInMat);
  standIn.name = 'StandIn_OpeningWarm';
  standIn.castShadow = false;
  standIn.receiveShadow = false;
  standIn.userData.authoredResolvingMarker = true;
  // The form a waiting ship really draws: painted vertices, one row per ship.
  standInGeo.setAttribute('color', new THREE.BufferAttribute(
    new Float32Array(standInGeo.getAttribute('position').count * 3).fill(1), 3));
  const standInInst = new THREE.InstancedMesh(
    standInGeo, sharedStandInMaterial({ color: 0xffffff, emissive: 0, baseMap: null }, true), 1);
  standInInst.name = 'StandIn_OpeningWarmInstanced';
  standInInst.castShadow = false;
  standInInst.receiveShadow = false;
  standInInst.userData.authoredResolvingMarker = true;
  const marker = new THREE.Mesh(RESOLVING_MARKER_GEOMETRY, RESOLVING_MARKER_MATERIAL);
  marker.name = 'AuthoredResolvingMarker_OpeningWarm';
  marker.userData.authoredResolvingMarker = true;
  group.add(standIn, standInInst, marker);
  group.userData.openingWarmExemplar = true;
  group.userData.disposeOpeningWarm = () => {
    standInGeo.dispose();
    if (typeof standInInst.dispose === 'function') standInInst.dispose();
  };
  return group;
}

function resolvingMarkerFor(entity, targetLengthX = null) {
  const marker = new THREE.Mesh(RESOLVING_MARKER_GEOMETRY, RESOLVING_MARKER_MATERIAL);
  marker.name = 'AuthoredResolvingMarker';
  // The unit octahedron draws 2x its scale per axis — the authored-fit basis sizes the same
  // proportions the 3.4r default claims, so a pending silhouette sits at committed size
  // instead of swelling past the body it covers for. A LANDMARK-class body must not inflate that
  // basis into a scene-dominating block: FRAME-QA-4 caught the Candle Fleet's 100 wu target drawn
  // as a giant pale-blue octahedron beside the berth. The marker is a loading token, not art; cap
  // its drawn length so a pending 100-340 wu place reads as a small glint, never as a rock.
  const requested = Number.isFinite(targetLengthX) && targetLengthX > 0
    ? targetLengthX
    : Math.max(4, Number.isFinite(entity && entity.radius) ? entity.radius : 6) * 3.4;
  const x = Math.min(requested, 20);
  marker.scale.set(x * 0.5, x * (0.3 / 3.4), x * 0.25);
  marker.userData.spacefaceSharedAsset = true;
  marker.userData.authoredResolvingMarker = true;
  return marker;
}

/**
 * Marker for authored-only boundaries whose procedural body must never reach the glass while
 * admission is pending (PQ-193.12): stations and exact-identity payloads. The abstract
 * octahedron publishes no substitute identity — the same marker ships draw under
 * requiredWholeShip — so an admission that outlasts the runway (stall-abort readmission,
 * transient retry backoff, pick-cap queuing) keeps a resolving affordance on the glass instead
 * of an invisible seat that pops in at commit. syncResolvingMarker drives visibility off
 * authoredAssetState each frame; commit/terminal paths need no bookkeeping here.
 */
export function installBoundaryResolvingMarker(boundary, entity, options = {}) {
  const data = boundary && boundary.userData;
  if (!data || data.resolvingMarker || data.wantsBoundaryResolvingMarker === true) return null;
  // Arms only: the marker mesh materializes on the first evaluated pending frame inside
  // syncResolvingMarker, so the wrap-time child list stays exactly the hidden substrate.
  data.wantsBoundaryResolvingMarker = true;
  data.boundaryResolvingMarkerEntity = entity || null;
  if (typeof options.standInFile === 'string' && options.standInFile) {
    data.boundaryResolvingStandInFile = options.standInFile;
  }
  if (Number.isFinite(options.standInTargetLength) && options.standInTargetLength > 0) {
    data.boundaryResolvingStandInLength = options.standInTargetLength;
  }
  if (Number.isFinite(options.standInFitLength) && options.standInFitLength > 0) {
    data.boundaryResolvingStandInFit = options.standInFitLength;
  }
  if (Number.isFinite(options.standInDrawScale) && options.standInDrawScale > 0) {
    data.boundaryResolvingStandInScale = options.standInDrawScale;
  }
  // The committed body's recenter semantics ('xz' = place/station bounds-center onto X,Z
  // origin via centerAuthoredPlaceRoot; 'xyz' = payload/packaged full-3-axis) plus any
  // approach yaw — armed so the stand-in previews the committed frame instead of sitting at
  // the authored offset and teleporting at commit.
  if (options.standInRecenter === 'xz' || options.standInRecenter === 'xyz') {
    data.boundaryResolvingStandInRecenter = options.standInRecenter;
  }
  if (Number.isFinite(options.standInYawDeg) && options.standInYawDeg !== 0) {
    data.boundaryResolvingStandInYawDeg = options.standInYawDeg;
  }
  // Cover the marker's drawn extent for glass/cull classification: union it into an existing
  // stamp (the place envelope covers most stations) or seed one for un-stamped boundaries —
  // a payload capsule otherwise culls at collider presence while drawing a ~1.9x wider marker.
  const r = Math.max(4, Number.isFinite(entity && entity.radius) ? entity.radius : 6);
  // The union covers the marker's drawn extent — with an armed/committed basis that extent
  // is the stand-in target, not the unarmed 3.4r default the octahedron used to claim.
  const markerTargetX = boundaryStandInMarkerLength(boundaryStandInTarget(data, entity));
  const markerX = Number.isFinite(markerTargetX) && markerTargetX > 0 ? markerTargetX : r * 3.4;
  // The octahedron draws 2x its scale per axis, so each half extent is exactly the scale
  // term — the Y term carries no extra 0.5 (the drawn Y half is markerX·0.3/3.4 itself).
  // The resident same-identity stand-in instead draws the record's real axes — for
  // Z/Y-dominant records (spindle worst) the octahedron proportions under-cover its
  // silhouette, so union per axis with the record's scaled bounds where census covers
  // the armed file.
  const markerHalf = [markerX * 0.5, markerX * (0.3 / 3.4), markerX * 0.25];
  // The stand-in previews the committed frame (recenter + approach yaw): its drawn box is
  // the record's scaled bounds rotated by the armed yaw about a possibly-displaced center,
  // not the unrotated authored box — a square yaw-armed record can outgrow an axis by ~41%.
  const stand = boundaryStandInDrawnEnvelope(data, entity);
  const existing = data.visualBounds;
  const hasExisting = !!(existing && Array.isArray(existing.size));
  const existingCenter = hasExisting && Array.isArray(existing.center) ? existing.center : null;
  const nextCenter = [0, 0, 0];
  const nextSize = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let lo = -markerHalf[i];
    let hi = markerHalf[i];
    if (stand) {
      lo = Math.min(lo, stand.center[i] - stand.half[i]);
      hi = Math.max(hi, stand.center[i] + stand.half[i]);
    }
    if (hasExisting) {
      lo = Math.min(lo, (Number(existingCenter ? existingCenter[i] : 0) || 0) - (Number(existing.size[i]) || 0) / 2);
      hi = Math.max(hi, (Number(existingCenter ? existingCenter[i] : 0) || 0) + (Number(existing.size[i]) || 0) / 2);
    }
    nextCenter[i] = (lo + hi) / 2;
    nextSize[i] = hi - lo;
  }
  data.visualBounds = { center: nextCenter, size: nextSize };
  return data.wantsBoundaryResolvingMarker === true ? data : null;
}

/**
 * Materializes the armed boundary marker as a real child — called from syncResolvingMarker the
 * first frame the boundary evaluates while pending, which is also the earliest frame it can
 * draw. Starts hidden; the same sync pass flips it visible for the pending window.
 */
export function materializeBoundaryResolvingMarker(boundary) {
  const data = boundary && boundary.userData;
  if (!data || data.resolvingMarker || data.wantsBoundaryResolvingMarker !== true) return null;
  const entity = data.boundaryResolvingMarkerEntity;
  const standInFile = data.boundaryResolvingStandInFile;
  // Swarm kill debris can collide immediately. Only a flown hull can
  // substitute its own resident, unpowered plates for the warmed marker.
  const killDebris = entity?.type === 'wreck' && entity.data?.persistenceOwner === 'aftermathWrecks';
  const swarmKillDebris = killDebris && entity.data.runCohort === 'survival';
  // A ship killed in any mode keeps the paint it flew in, or the nearest the plain stand-in can come to it.
  // A whole pale ship where one was just broken reads as a ghost of it.
  const flownHull = killDebris && (entity.data.hulkVisual || entity.data.hulkOfDefId)
    && !entity.data.fracturePiece && standInFile?.startsWith('wholeships/');
  const resolveStandIn = swarmKillDebris && !flownHull ? null : boundaryStandInResolver;
  // Use only the boundary's own authored record for a temporary silhouette.
  let marker = null;
  const standInTarget = boundaryStandInTarget(data, entity);
  let record = null;
  if (standInFile && resolveStandIn) {
    try { record = resolveStandIn(entity, standInFile) || null; } catch { record = null; }
    if (record) {
      // A malformed record's stand-in build must not throw into the submit row — a thrown
      // materialize faults the seat every frame, quarantines it, and leaves the pending
      // body invisible for good. The abstract marker still gives the player an affordance.
      try {
        marker = lodStandInFor(entity, record, flownHull ? { ...standInTarget, flownHull: true } : standInTarget)
          || (flownHull && !swarmKillDebris ? lodStandInFor(entity, record, { ...standInTarget, killed: true }) : null);
      } catch { marker = null; }
    }
  }
  if (!marker) {
    marker = resolvingMarkerFor(entity, boundaryStandInDrawnX(data, standInTarget));
    if (record) {
      // A resident record that cannot build a stand-in (no primitives/bounds) never
      // becomes usable — the ship-substrate path stamps the same terminal reason.
      data.resolvingMarkerFallbackReason = 'stand-in-record-unusable';
    } else if (standInFile && resolveStandIn && !swarmKillDebris) {
      // Built before the record went resident: keep the same pending retry the ship substrate
      // uses so a mid-admission warm decode still converges on the real body.
      data.admissionStandInPending = true;
      data.admissionEntity = entity;
    }
  }
  marker.visible = false;
  boundary.add(marker);
  data.resolvingMarker = marker;
  data.authoredResolvingMarker = true;
  delete data.wantsBoundaryResolvingMarker;
  delete data.boundaryResolvingMarkerEntity;
  // The retry still needs the file — only drop it when no retry was armed.
  if (data.admissionStandInPending !== true) delete data.boundaryResolvingStandInFile;
  return marker;
}

// Drawn length the seat's stand-in claims: the armed fit length when the caller knows it
// (packaged props commit via fitPackagedGroup — the marker/zone radius is unrelated), else the
// stamped pending envelope (stations and place roots carry the authored envelope from the wrap
// census), else the marker's own X extent the boundary already advertises.
function boundaryStandInTarget(data, entity) {
  const frame = boundaryStandInCommittedFrame(data);
  // fit: normalize the record's longest axis — capsules and packaged props commit through
  // fitPackagedGroup / authoredPayloadDrawScale, so the stand-in must normalize on the same
  // axis or an X-slim record inflates on the dimension nobody asked about.
  const armedFit = data && Number(data.boundaryResolvingStandInFit);
  if (Number.isFinite(armedFit) && armedFit > 0) return { fit: armedFit, ...frame };
  // scale: authored draw scale applied to the record verbatim (the spindle commits 1:1).
  const armedScale = data && Number(data.boundaryResolvingStandInScale);
  if (Number.isFinite(armedScale) && armedScale > 0) return { scale: armedScale, ...frame };
  // x: a committed X extent — an explicit arm, then the captured pre-union stamp.
  const armed = data && Number(data.boundaryResolvingStandInLength);
  if (Number.isFinite(armed) && armed > 0) return { x: armed, ...frame };
  const committed = data && Number(data.boundaryResolvingCommittedX);
  if (Number.isFinite(committed) && committed > 0) return { x: committed, ...frame };
  const stamped = data && data.visualBounds && Number(data.visualBounds.size && data.visualBounds.size[0]);
  if (Number.isFinite(stamped) && stamped > 0) return { x: stamped, ...frame };
  const r = Math.max(4, Number.isFinite(entity && entity.radius) ? entity.radius : 6);
  return { x: r * 3.4, ...frame };
}

// Committed-frame transforms the armed stand-in previews: recenter axes ('xz' = place/station,
// 'xyz' = payload/packaged) and any approach yaw the commit applies — folded through the target
// so lodStandInFor draws the silhouette exactly where the authored body lands.
function boundaryStandInCommittedFrame(data) {
  const frame = {};
  const recenter = data && data.boundaryResolvingStandInRecenter;
  if (recenter === 'xz' || recenter === 'xyz') frame.recenter = recenter;
  const yawDeg = data && Number(data.boundaryResolvingStandInYawDeg);
  if (Number.isFinite(yawDeg) && yawDeg !== 0) frame.yawDeg = yawDeg;
  return frame;
}

// Marker X-extent a stand-in target implies: fit arms bound the committed X from above (the
// body's longest axis is at least its X), and x arms state it directly; scale arms carry no
// static extent the fallback marker can claim.
function boundaryStandInMarkerLength(target) {
  if (!target) return null;
  if (Number.isFinite(target.fit)) return target.fit;
  if (Number.isFinite(target.x)) return target.x;
  return null;
}

/**
 * Drawn X extent for the marker itself: a committedX stamp states the body's eventual
 * drawn X exactly (fit arms only bound it from above — X-slim records overdraw the
 * marker by their aspect ratio otherwise). The cull union still takes the fit bound.
 */
function boundaryStandInDrawnX(data, target) {
  const committed = data && Number(data.boundaryResolvingCommittedX);
  if (Number.isFinite(committed) && committed > 0) return committed;
  return boundaryStandInMarkerLength(target);
}

/**
 * The stand-in's actual drawn box in boundary-local space: the census row's authored bounds
 * scaled by the factor lodStandInFor applies, then folded through the committed-frame arms
 * (recenter shifts the drawn center; approach yaw rotates half-extents and sweeps a
 * non-recentered center about the boundary origin). Returns { half, center } or null when
 * the armed file sits outside the census or the target carries no scaleable basis.
 */
function boundaryStandInDrawnEnvelope(data, entity) {
  const file = data && data.boundaryResolvingStandInFile;
  if (typeof file !== 'string' || !file) return null;
  const row = modelTruthRow(file.replace(/^.*\//, '').replace(/\.glb$/i, ''));
  const size = row && row.bounds && row.bounds.size;
  const sourceLength = size && Number(size[0]);
  if (!size || !(sourceLength > 0)) return null;
  const target = boundaryStandInTarget(data, entity);
  let entityScale = null;
  if (Number.isFinite(target.fit)) {
    const sourceMax = Math.max(1e-6, Number(size[0]) || 0, Number(size[1]) || 0, Number(size[2]) || 0);
    entityScale = sourceLength * (target.fit / sourceMax);
  } else if (Number.isFinite(target.scale)) entityScale = sourceLength * target.scale;
  else if (Number.isFinite(target.x)) entityScale = target.x;
  if (!Number.isFinite(entityScale) || !(entityScale > 0)) return null;
  const factor = entityScale / sourceLength;
  const half = [
    (Number(size[0]) || 0) * factor * 0.5,
    (Number(size[1]) || 0) * factor * 0.5,
    (Number(size[2]) || 0) * factor * 0.5,
  ];
  const bc = row.bounds && row.bounds.center;
  const cx = (Array.isArray(bc) ? Number(bc[0]) || 0 : 0) * factor;
  const cy = (Array.isArray(bc) ? Number(bc[1]) || 0 : 0) * factor;
  const cz = (Array.isArray(bc) ? Number(bc[2]) || 0 : 0) * factor;
  // lodStandInFor's frame order: translate by -center·scale for armed recenter axes, then
  // rotation.y about the (translated) group origin — equivalent net geometry for the box.
  let c0x = cx;
  let c0y = cy;
  let c0z = cz;
  if (target.recenter === 'xz') { c0x = 0; c0z = 0; }
  else if (target.recenter === 'xyz') { c0x = 0; c0y = 0; c0z = 0; }
  const yaw = Number.isFinite(target.yawDeg) && target.yawDeg !== 0 ? target.yawDeg * (Math.PI / 180) : 0;
  const rotated = yaw === 0
    ? { half, center: [c0x, c0y, c0z] }
    : {
      half: [
        half[0] * Math.abs(Math.cos(yaw)) + half[2] * Math.abs(Math.sin(yaw)),
        half[1],
        half[0] * Math.abs(Math.sin(yaw)) + half[2] * Math.abs(Math.cos(yaw)),
      ],
      center: [c0x * Math.cos(yaw) + c0z * Math.sin(yaw), c0y, -c0x * Math.sin(yaw) + c0z * Math.cos(yaw)],
    };
  // syncResolvingMarker copies the hull's live bank/pitch onto the marker each frame, so a
  // ship stand-in's drawn box leans its Y extent into XZ beyond this yaw-only stamp — the
  // cull union is radial anyway, so widen X/Z to the rotation-invariant bound.
  if (entity && entity.type === 'ship') {
    rotated.half = [
      Math.hypot(rotated.half[0], rotated.half[1]),
      rotated.half[1],
      Math.hypot(rotated.half[2], rotated.half[1]),
    ];
  }
  return rotated;
}

/**
 * Commit-time teardown for a boundary-seat resolving marker: the authored root is the seat's
 * only drawable afterwards, so the boundary's child list must end as exactly its committed
 * content. Terminal paths leave the marker attached and let syncResolvingMarker drive it.
 */
export function detachBoundaryResolvingMarker(boundary) {
  const data = boundary && boundary.userData;
  if (!data) return false;
  delete data.wantsBoundaryResolvingMarker;
  delete data.boundaryResolvingMarkerEntity;
  const marker = data.resolvingMarker;
  let detached = false;
  if (marker) {
    if (marker.parent) marker.parent.remove(marker);
    // Keep no second child in the scene or the instance pools. The world pass
    // can borrow this picture until it sees the committed model submit once.
    if (marker.userData?.admissionStandInHull) boundary.__sfResidentLoan = marker;
    delete data.resolvingMarker;
    detached = true;
  }
  // Publish-time invariant: no authoredResolvingMarker node may survive an authored commit.
  // The tracked field covers the normal case — this pass purges a tagged straggler whose
  // link to `data.resolvingMarker` was lost (e.g. marker reparented under another root).
  // Markers only ever mount via boundary.add above — direct children — so a boundary
  // that never minted one has nothing to purge, and a reparented straggler beyond the
  // child list is a broken-marker scenario the commit's own replacement covers.
  if (data.authoredResolvingMarker === true && Array.isArray(boundary.children)) {
    for (const node of boundary.children) {
      if (node.userData && node.userData.authoredResolvingMarker === true) {
        if (node.parent) node.parent.remove(node);
        detached = true;
      }
    }
  }
  return detached;
}

/**
 * Late-library retry for a substrate that fell back because no record was resident at build time.
 * Called from the renderer's per-frame marker sync while the boundary stays pending; resolves the
 * resident record again, swaps the octahedron for the ship's own stand-in, and drops the fallback
 * count back out — the published counter is a gauge of substrates still on the abstract marker.
 */
export function upgradeAdmissionStandIn(boundary, resolveRecord) {
  const boundaryData = boundary && boundary.userData;
  if (!boundaryData || boundaryData.admissionStandInPending !== true) return false;
  const marker = boundaryData.resolvingMarker;
  const substrate = marker && marker.parent;
  // Two seat shapes carry the retry: the ship admission substrate (marker.parent is the
  // substrate group) and boundary-seat markers (marker.parent is the boundary itself — stations,
  // place roots, capsules, packaged props armed with a standInFile).
  const isShipSubstrate = !!(substrate && substrate.userData && substrate.userData.authoredAdmissionSubstrate);
  const isBoundarySeat = substrate === boundary;
  if (!marker || !substrate || !substrate.userData || (!isShipSubstrate && !isBoundarySeat)) {
    delete boundaryData.admissionStandInPending;
    return false;
  }
  // The resolver walks every resolved library plus the settled decode cache — throttle the retry
  // so N pending substrates do not each run that scan per frame.
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  if (boundaryData.admissionStandInRetryAt > now) return false;
  boundaryData.admissionStandInRetryAt = now + STAND_IN_RETRY_MS;
  const entity = substrate.userData.admissionEntity || boundaryData.admissionEntity;
  const resolver = typeof resolveRecord === 'function'
    ? resolveRecord
    : (substrate.userData.admissionStandInResolver || boundaryStandInResolver);
  const standInFile = substrate.userData.boundaryResolvingStandInFile
    || boundaryData.boundaryResolvingStandInFile || null;
  let record = null;
  try { record = typeof resolver === 'function' ? resolver(entity, standInFile) : null; }
  catch { record = null; }
  const standIn = record
    ? lodStandInFor(entity, record, isBoundarySeat ? boundaryStandInTarget(boundaryData, entity) : null)
    : null;
  if (!standIn) {
    if (record) {
      // The record resolved but cannot build a stand-in — it never becomes usable,
      // so the periodic re-resolve scan has nothing left to converge on.
      boundaryData.resolvingMarkerFallbackReason = 'stand-in-record-unusable';
      boundaryData.admissionStandInPending = false;
      if (substrate && substrate.userData) substrate.userData.admissionStandInPending = false;
    }
    return false; // still nothing resident — keep waiting while pending
  }
  substrate.remove(marker);
  substrate.add(standIn);
  substrate.userData.resolvingMarker = standIn;
  substrate.userData.admissionStandInPending = false;
  substrate.userData.authoredAdmissionTemporaryDrawables = Math.max(1, standIn.children.length);
  boundaryData.resolvingMarker = standIn;
  boundaryData.admissionStandInPending = false;
  boundaryData.authoredAdmissionTemporaryDrawables = substrate.userData.authoredAdmissionTemporaryDrawables;
  settleFallbackMarker(marker);
  return true;
}

/**
 * The pending window ended while the substrate was still on the octahedron — the authored root
 * committed, or the admission went terminal. Release the fallback gauge; the marker itself leaves
 * with the detached substrate.
 */
export function releaseAdmissionStandInFallback(boundary) {
  const boundaryData = boundary && boundary.userData;
  if (!boundaryData || boundaryData.admissionStandInPending !== true) return false;
  boundaryData.admissionStandInPending = false;
  const marker = boundaryData.resolvingMarker;
  const substrate = marker && marker.parent;
  if (substrate && substrate.userData) {
    // Clear the substrate's own flag so the detach-time release hook cannot double-count.
    substrate.userData.admissionStandInPending = false;
  }
  settleFallbackMarker(marker);
  return true;
}

function directAuthoredAdmissionSubstrate(entity, standInRecord = null, resolveRecord = null, proceduralFallback = null, proceduralFallbackMissionOnly = false) {
  const root = new THREE.Group();
  root.name = `${entity && entity.data && entity.data.defId || 'ship'}_DirectAuthoredAdmission`;
  root.visible = false;
  root.userData.kind = 'ship';
  root.userData.authoredAdmissionSubstrate = true;
  root.userData.admissionEntity = entity;
  const standIn = standInRecord ? lodStandInFor(entity, standInRecord) : null;
  let marker;
  if (standIn) {
    marker = standIn;
  } else {
    marker = resolvingMarkerFor(
      entity,
      WHOLE_SHIP_STAND_IN_TARGET_LENGTH * (Number.isFinite(entity && entity.radius) ? entity.radius : 1),
    );
    countedFallbackMarkers.add(marker);
    resolvingMarkerFallbacks++;
    publishResolvingMarkerFallbacks();
    if (standInRecord) {
      // A resident record that cannot build a stand-in (no primitives/bounds) never becomes
      // usable — do not retry it every frame.
      root.userData.resolvingMarkerFallbackReason = 'stand-in-record-unusable';
    } else {
      // Built before the canonical library resolved: retry while pending so a cold boot still
      // converges on the ship's own low-detail body instead of sitting on the octahedron.
      root.userData.resolvingMarkerFallbackReason = 'no-resident-record';
      root.userData.admissionStandInPending = true;
    }
    root.userData.admissionStandInResolver = resolveRecord;
    // Detach paths that never see a terminal marker sync (despawn mid-pending, teardown) still
    // release the gauge — disposeDetachedObject invokes this hook on the substrate root.
    root.userData.admissionStandInRelease = () => {
      if (root.userData.admissionStandInPending !== true) return;
      root.userData.admissionStandInPending = false;
      settleFallbackMarker(root.userData.resolvingMarker);
    };
  }
  root.add(marker);
  root.userData.resolvingMarker = marker;
  // A retry-exhausted non-required ship builds the sanctioned procedural body instead of
  // keeping the octahedron forever. Required ships stay authored-or-nothing EXCEPT a mission
  // target: their thunk is flagged mission-only, and syncResolvingMarker consumes it only when
  // the entity is mission-critical AND still on the abstract marker — a drawn stand-in hull is
  // already the ship's own identity and keeps it.
  if (typeof proceduralFallback === 'function') {
    root.userData.admissionProceduralFallback = proceduralFallback;
    if (proceduralFallbackMissionOnly === true) {
      root.userData.admissionProceduralFallbackMissionOnly = true;
    }
  }
  root.userData.authoredResolvingMarker = true;
  root.userData.authoredAdmissionTemporaryDrawables = Math.max(1, marker.isMesh ? 1 : marker.children.length);
  root.userData.shipConstruction = 'authored-direct';
  root.userData.assetId = 'DIRECT_AUTHORED_ADMISSION';
  // The pending ship draws the resolving marker at 1.72·radius in X (or the stand-in hull
  // armed at the same basis) while entityPresenceRadius classifies it at ~radius — stamp
  // the drawn envelope so glass/runway culling covers what the marker actually paints.
  // Y/Z keep a wider margin than the octahedron's drawn axes on purpose: a resident
  // stand-in record's hull breadth isn't bounded by the marker formula. The stamp dies
  // with the substrate when the authored body swaps in.
  {
    const r = Math.max(4, Number.isFinite(entity && entity.radius) ? entity.radius : 6);
    const size = [r * WHOLE_SHIP_STAND_IN_TARGET_LENGTH, r * 0.6, r * 1.7];
    // Union the measured hull axes at the committed X basis — the fixed margins under-cover
    // Z/Y-dominant hulls (ship_saucer commits ~1.81r on Z, ~0.62r on Y).
    const row = modelTruthRowForEntity(entity);
    const rowSize = row && row.bounds && row.bounds.size;
    const sourceLength = rowSize && Number(rowSize[0]);
    if (rowSize && sourceLength > 0) {
      const factor = (r * WHOLE_SHIP_STAND_IN_TARGET_LENGTH) / sourceLength;
      size[0] = Math.max(size[0], (Number(rowSize[0]) || 0) * factor);
      size[1] = Math.max(size[1], (Number(rowSize[1]) || 0) * factor);
      size[2] = Math.max(size[2], (Number(rowSize[2]) || 0) * factor);
    }
    root.userData.visualBounds = { center: [0, 0, 0], size };
  }
  root.userData.renderContract = {
    assetBoundary: 'resident authored identity admission substrate',
    gracefulFallback: false,
    temporaryDrawables: 1,
  };
  return root;
}

// Faction bespoke ships intercept by enemy type id (data.lootTableId, set in combat.js). Each maps a
// spec §8 faction grammar to its most thematically-appropriate NPC host visible in the first sector.
const FACTION_BUILDERS = {
  patrol_lawman: { build: buildConcordPatrol, label: 'Concord patrol' },     // §8.2 authority
  reaver_pirate: { build: buildReaverPirate, label: 'Reaver pirate' },       // §8.5 pirate
  mule_trader: { build: buildMeridianTrader, label: 'Meridian trader' },     // §8.3 corporate
  bruiser_brawler: { build: buildDriftBarge, label: 'Drift barge' },         // §8.4 blue-collar
  corsair_raider: { build: buildQuietRaider, label: 'Quiet raider' },        // §8.6 smuggler
  lancer_sniper: { build: buildVaelSniper, label: 'Vael sniper' },           // §8.7 non-human
};

const SCENARIO_47A_SHIP_BUILDERS = {
  enemy_reaver_interceptor: { build: buildReaverPirate, label: '47-A Reaver interceptor' },
  enemy_reaver_skirmisher: { build: buildReaverPirate, label: '47-A Reaver skirmisher' },
  enemy_reaver_tug: { build: buildReaverPirate, label: '47-A Reaver tug' },
  'asset.slice.meridian_recovery_tug': { build: buildConcordPatrol, label: '47-A Concord recovery tug' },
};

const RELEASE_PART_ROOT = 'assets/ships/release/parts/';
const PACKAGED_PRIMITIVE_MATRIX = new THREE.Matrix4();
const PACKAGED_FIT_CENTER = new THREE.Vector3();
const PACKAGED_FIT_SIZE = new THREE.Vector3();
const PACKAGED_FIT_SCRATCH = new THREE.Box3();
const SCENARIO_PROP_KEEP_VISIBLE = new Set(['HandoffBeacon_Zone_Disc']);
// A finish variant shares its source package's lifetime, including on repeat visits.
// Weak keys also let abandoned context-loss packages and their variants be collected.
const PACKAGE_FINISHES = new WeakMap();

function packageFinish(source, key, configure) {
  let variants = PACKAGE_FINISHES.get(source);
  if (!variants) {
    variants = new Map();
    PACKAGE_FINISHES.set(source, variants);
    const retire = () => {
      PACKAGE_FINISHES.delete(source);
      source.removeEventListener('dispose', retire);
      for (const entry of variants.values()) entry.dispose.call(entry.material);
      variants.clear();
    };
    source.addEventListener('dispose', retire);
  }
  let entry = variants.get(key);
  if (!entry) {
    const material = configure(cloneMaterialPreservingShaderHooks(source));
    material.userData.spacefaceBatchKey = `${source.uuid}|${key}`;
    entry = { material, dispose: material.dispose };
    protectSharedGpuResource(material);
    variants.set(key, entry);
  }
  return entry.material;
}

// Detached packages add neutral PBR maps during admission. Give their fittings one
// shared finish so a gun settling its shader key cannot invalidate their link.
function packagedSteel() {
  return packageFinish(gunSteelMaterial, 'prop:machined-steel', material => {
    material.name = 'PackagedProp_MachinedSteel';
    return material;
  });
}

function dressQuarryCut(group, entity, spec) {
  // Scaled place rocks keep their fitted bodies and material groups. Leave
  // triplanar rocks, small props and the shared Forge source alone.
  const role = entity.data?.ninthMouthRole;
  if (!role && !(spec.radius >= 85)) return;
  if (!/^places\/place_asteroid_rock_[abc]\.glb$/.test(spec.file)) return;
  const maps = getReadyRockSurfaceTextures();
  if (!maps) return;
  const cool = role === 'shoulder_south' || role === 'fallen_rock';
  group.traverse(node => {
    const source = node.material;
    if (!node.isMesh || !node.geometry?.attributes?.uv || !source?.isMeshStandardMaterial
      || !source.map || !source.normalMap || !source.aoMap || source.userData?.spacefaceTriplanarRock) return;
    const name = source.userData?.spacefaceAuthoredMaterialName || source.name;
    if (!/^Material_Stone(?:_deep|_quarry|_strata)?$/.test(name)) return;
    node.material = packageFinish(source, cool ? 'cut:slate' : 'cut:iron', mat => finishQuarriedStone(mat, maps, cool));
  });
}

function cargoFamilyMaterial(source, family, color) {
  return packageFinish(source, `cargo:family:${family}:${color}`,
    material => applyAuthoredSurfaceTint(material, color, 'accent', true));
}

function isGenericCargoPresentation(entity, spec) {
  const data = entity.data || {};
  // Explicit recipes, even one naming the generic file, retain their authored paint.
  return entity.type === 'payload' && spec.file === GENERIC_TOW_PACKAGED_PROP.file
    && !data.packagedPropFile && !data.assetRef && !data.authoredPayloadAssetId;
}

/**
 * W-BLOOM-LOW brood remains are ammunition, not freight. visualFactory's buildPayload routes
 * them to their family's authored husk recipe (buildBroodRemainVisual) before the canister
 * fallback, so the generic tow package would bolt a second, wrong body onto the husk.
 */
function isBroodRemainPayload(data) {
  return !!data && data.payloadType === 'brood_remains';
}

// One walk over the just-instantiated subtree replaces the two helpers' three
// (family paint, claim-source find, claim rebind): the meshes are collected in
// traverse order on that single pass, the accent paint applies exactly as the
// family pass did (it never touches the cyan source), and the rebind then
// iterates the collected meshes — same material assignments, same array maps,
// one node visit per node instead of three. No member of the subtree changes
// structurally between the old passes, so collection cannot go stale.
function prepareGenericCargoMaterials(packaged, root, entity, spec) {
  if (!isGenericCargoPresentation(entity, spec)) return null;
  const previous = root.userData.jettisonClaimLamp;
  const family = root.userData.commodityPresentationId;
  const color = root.userData.commodityPresentationColor;
  const paint = (!family || typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) ? null
    : material => {
      const name = material?.userData?.spacefaceAuthoredMaterialName || material?.name;
      return name === 'Material_Accent' ? cargoFamilyMaterial(material, family, color) : material;
    };
  const meshes = [];
  let source = null;
  packaged.traverse(object => {
    if (!object.isMesh) return;
    meshes.push(object);
    if (paint) {
      object.material = Array.isArray(object.material) ? object.material.map(paint) : paint(object.material);
    }
    if (!source) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      source = materials.find(material =>
        (material?.userData?.spacefaceAuthoredMaterialName || material?.name) === 'Material_Emissive_Cyan') || null;
    }
  });
  if (!source) return null;
  const signal = packageFinish(source, 'cargo:signal', material => {
    // Leave room for the existing claim gain without saturating the cyan ring.
    material.emissiveIntensity = 0.12;
    return material;
  });
  // Only the active claim lamp is private; the freight bands and anonymous lamps
  // remain shared. Do not rebind the live animation until publication succeeds.
  const material = previous ? cloneMaterialPreservingShaderHooks(signal) : signal;
  if (previous) {
    material.userData.spacefaceSharedAsset = false;
    material.userData.spacefaceRenderPackageImmutable = false;
    delete material.userData.spacefaceBatchKey;
  }
  for (const object of meshes) {
    object.material = Array.isArray(object.material)
      ? object.material.map(value => value === source ? material : value)
      : object.material === source ? material : object.material;
  }
  return previous ? { previous, next: { ...previous, material, base: signal.emissiveIntensity } } : null;
}

function packagedPartUrl(relativeFile) {
  return `${RELEASE_PART_ROOT}${String(relativeFile || '').replace(/^[\\/]+/, '')}`;
}

function slotForPackagedFile(file) {
  return String(file || '').replace(/\\/g, '/').startsWith('pods/') ? 'pod' : 'place';
}


const LAST_SHIFT_RECORDER_PACKAGED_PROP = Object.freeze({
  file: 'wholeships/thimble_recorder.glb',
  slot: 'pod',
  // Decoded LOD0 XZ radius is 4.855893 WU at this fit, inside the original radius-5
  // ball's planar envelope. This is not full-3D or exact-shape collision parity.
  radius: 4.4,
  hideImmediately: true,
});

export function lastShiftRecorderPackagedPropSpec(entity) {
  const data = entity?.data;
  if (entity?.alive === false || entity?.type !== 'wreck'
    || entity.radius !== 5 || entity.mass !== 5
    || data?.persistenceOwner !== LAST_SHIFT.persistenceOwner
    || data.lastShiftSiteId !== LAST_SHIFT.siteId || data.lastShiftClueId !== 'recorder'
    || data.lastShiftBodyKey !== lastShiftBodyKey('recorder')
    || data.parentType !== 'communicator'
    || data.authoredPayloadAssetId || data.packagedPropFile || data.packagedPropRadius != null
    || data.assetRef || data.precompileProbe === true) return null;
  return LAST_SHIFT_RECORDER_PACKAGED_PROP;
}

// The admission census and the live assembler both use the totem's current kind.
const TOTEM_MODELS = Object.freeze({
  arc: 'hazard-totems/arc-coil.glb', fire: 'hazard-totems/induction-crucible.glb',
  gravity: 'hazard-totems/gravity-core.glb', heat: 'hazard-totems/heat-core.glb',
});

export function packagedPropSpec(entity) {
  if (!entity || entity.alive === false) return null;
  const recorder = lastShiftRecorderPackagedPropSpec(entity);
  if (recorder) return recorder;
  const data = entity.data || {};
  if (data.authoredPayloadAssetId) return null;
  if (data.precompileProbe === true || data.scriptedTrain) return null;
  const totem = data.hazardTotem;
  if (totem && Object.hasOwn(TOTEM_MODELS, totem)) {
    return { file: TOTEM_MODELS[totem], slot: 'place', radius: entity.radius, hideImmediately: true, totem };
  }
  if (typeof data.packagedPropFile === 'string' && data.packagedPropFile) {
    // The counter already has the specific fitted gun. Mounting the generic
    // dual turret over it would also hide the floor's locking hardware.
    if (floorGunModel(entity)) return null;
    return {
      file: data.packagedPropFile.replace(/^[\\/]+/, ''),
      slot: data.packagedPropSlot || slotForPackagedFile(data.packagedPropFile),
      radius: data.packagedPropRadius,
      hideImmediately: !(data.roomOwner === 'survival-freight' && data.freightString != null),
    };
  }
  const mapped = SCENARIO_47A_PACKAGED_PROPS[data.assetRef];
  if (mapped) {
    return {
      file: mapped.file,
      slot: mapped.slot || slotForPackagedFile(mapped.file),
      radius: mapped.visualRadius,
      hideImmediately: true,
    };
  }
  // Opening-rescue actors share the finished civilian rescue hardware. Keep the simulation's
  // cargo identity and 60 WU arrival zone; neither is an appropriate model scale.
  // An explicit authored package above remains authoritative.
  if (entity.type === 'payload' && (data.distressBeacon || data.rescuePriority)) {
    return { file: 'places/place_47a_rescue_capsule.glb', slot: 'place',
      radius: Math.min(12, Math.max(4, Number(entity.radius) || 6)), hideImmediately: true };
  }
  if (entity.type === 'beacon' && data.rescueExit) {
    return { file: 'places/place_lane_beacon.glb', slot: 'place', radius: 14, hideImmediately: true };
  }
  if (entity.type === 'payload' && !data.distressBeacon && !data.rescuePriority) {
    // Ruckus closes its articulated jaws around this authored pressure core.
    // The generic travel pod would hide the core and its fuse cues.
    if (data.ruckusPart === 'core') return null;
    // Station fittings are anchored. Neither the gauge nor the open breach
    // should be hidden by the asynchronous loose-freight mount.
    if (isBerthTank(data)) return null;
    // Workshop parts and Ward machinery already have authored visual owners in the factory.
    // The generic tow override would replace their requests and draw a cargo pod over them.
    // Explicit authored recipes above retain their normal admission priority.
    if (isRigWorkshopBody(entity) || isLanternWardHardwareEntity(entity)) return null;
    // Barn Raising modules use their own pressure shells and sliding couplers.
    if (frontierModuleKind(entity)) return null;
    // The producer's containment bottle carries the volatile class in its shape
    // and lamp. A generic freight replacement would hide both warnings.
    if (data.volatileClass || data.volatileLamp) return null;
    // W-BLOOM-LOW: a brood remain is ammunition the kill left behind, not cargo. Its
    // authored husk/flake silhouette IS the throw-selection the player reads, and the
    // factory already built it; bolting the full LOD0 cargo container on top drew five
    // extra calls and ~7.7k triangles per husk beside flakes the remain still shows
    // (hideImmediately is false here, so both bodies drew). The remain keeps its own
    // body only.
    if (isBroodRemainPayload(data)) return null;
    // The factory owns the lit rails and the freight cars' pulsing roof strips and derail pose.
    if (data.payloadType === 'switchyard_rail' || data.payloadType === 'switchyard_freight') return null;
    // Only the lifeboat carries the mayday lamp. Wreck squatters share its tether role.
    if (data.payloadType === 'survivor_pod') return null;
    // Keep BRACKET's spinning scrapball and the Unclosed's detachable pieces visible.
    if (data.bracketPart === 'ball' || data.foldAberrant?.role === 'corner' || data.foldAberrant?.role === 'plate') return null;
    // CX-093: power charges (violet core) and repair canisters (green-white lit band) keep their
    // own factory bodies rather than being swapped out for the generic cargo container GLB.
    if (isPowerChargeEntity(entity) || isRepairCanisterEntity(entity)) return null;
    return {
      file: GENERIC_TOW_PACKAGED_PROP.file,
      slot: GENERIC_TOW_PACKAGED_PROP.slot,
      hideImmediately: false,
    };
  }
  return null;
}

function isLod0Primitive(primitive) {
  const lod = primitive && primitive.tags && primitive.tags.lod;
  if (lod && String(lod).toLowerCase() !== 'lod0') return false;
  const name = String(primitive && primitive.name || '');
  if (/LOD[12][_-]/i.test(name)) return false;
  return true;
}

// Stepped twin of the mint above — a hulk-scale record's primitive rows pace at
// strides inside the commit's driveLeg spine instead of minting atomically. The
// stamp leg runs first so a suspended walk keeps the boundary provenance visible.
function* instantiatePackagedPrimitivesSteps(record, parent) {
  // The flat-primitive mount replays the same decoded package the instance route stamps on
  // its root — publish the same `spacefaceRenderPackage` boundary here so the opening
  // census's productionBoundary walk does not read a mounted packaged prop as an
  // unprovenanced blocking root (D157). A record with no render package keeps the asset
  // identity but no verified hash, and the gate stays honest for it.
  if (parent && parent.userData && !parent.userData.spacefaceRenderPackage) {
    const pkg = record && record.renderPackage || null;
    const assetId = (pkg && pkg.assetId) || (record && record.assetId) || null;
    if (assetId) {
      parent.userData.spacefaceRenderPackage = {
        assetId,
        contentHash: (pkg && pkg.contentHash) || null,
      };
    }
  }
  if (isFlightStaticRenderPackageEligible(record)) {
    const materialized = yield* materializeFlightStaticPackagePrimitivesSteps(record, parent);
    if (materialized) return;
  }
  const primitives = (record && record.primitives) || [];
  for (let i = 0; i < primitives.length; i++) {
    if (i > 0 && (i % 128) === 0) yield;
    const primitive = primitives[i];
    if (!primitive || !primitive.geometry || !primitive.material) continue;
    if (!isLod0Primitive(primitive)) continue;
    const mesh = new THREE.Mesh(primitive.geometry, primitive.material);
    mesh.name = primitive.name || 'PackagedPrimitive';
    if (primitive.matrix && primitive.matrix.isMatrix4) PACKAGED_PRIMITIVE_MATRIX.copy(primitive.matrix);
    else if (Array.isArray(primitive.matrix) && primitive.matrix.length === 16) {
      PACKAGED_PRIMITIVE_MATRIX.fromArray(primitive.matrix);
    } else PACKAGED_PRIMITIVE_MATRIX.identity();
    mesh.applyMatrix4(PACKAGED_PRIMITIVE_MATRIX);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}

// The only fit: the forced compose yields at strides and the bounds union walks
// Box3.expandByObject(precise=false) iteratively, so a packaged subtree paces
// inside the commit leg instead of two atomic walks. (The former synchronous
// twin had no caller — the commit always ran this stepped form.) The recenter
// composes with the scale: a child at authored point v lands at position + s·v,
// so the measured center reaches origin only at position = -s·c; subtracting the
// unscaled center would seat the body (s-1)·c off its collision/nav seat. This
// first bounds computation has no existing dirty range to consume — the union
// walk is the measurement, so it stays.
function* fitPackagedGroupSteps(group, targetRadius) {
  if (!group) return;
  yield* updateMatrixWorldSteps(group, true);
  const box = new THREE.Box3();
  const stack = [group];
  let visited = 0;
  while (stack.length > 0) {
    const node = stack.pop();
    if ((++visited % 1024) === 0) yield;
    node.updateWorldMatrix(false, false);
    const geometry = node.geometry;
    if (geometry !== undefined) {
      if (node.boundingBox !== undefined) {
        if (node.boundingBox === null) node.computeBoundingBox();
        PACKAGED_FIT_SCRATCH.copy(node.boundingBox);
      } else {
        if (geometry.boundingBox === null) geometry.computeBoundingBox();
        PACKAGED_FIT_SCRATCH.copy(geometry.boundingBox);
      }
      PACKAGED_FIT_SCRATCH.applyMatrix4(node.matrixWorld);
      box.union(PACKAGED_FIT_SCRATCH);
    }
    const children = node.children;
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
  }
  if (box.isEmpty()) return;
  box.getCenter(PACKAGED_FIT_CENTER);
  box.getSize(PACKAGED_FIT_SIZE);
  const envelope = Math.max(PACKAGED_FIT_SIZE.x, PACKAGED_FIT_SIZE.y, PACKAGED_FIT_SIZE.z, 1e-6);
  const radius = Number(targetRadius);
  const fitScale = Number.isFinite(radius) && radius > 0 ? (radius * 2) / envelope : 1;
  group.scale.setScalar(fitScale);
  group.position.set(
    -PACKAGED_FIT_CENTER.x * fitScale,
    -PACKAGED_FIT_CENTER.y * fitScale,
    -PACKAGED_FIT_CENTER.z * fitScale,
  );
}

function isPackagedBodyDescendant(object, root) {
  let current = object;
  while (current && current !== root) {
    if (current.userData && current.userData.scenarioPackagedBody) return true;
    current = current.parent;
  }
  return false;
}

function disposeDetachedPackagedGroup(group) {
  if (!group) return;
  const steps = disposeDetachedPackagedGroupSteps(group);
  if (!queuePacedDetachedTeardown(group, steps)) {
    for (const _ of steps) { /* synchronous fallback */ }
  }
}

function hideProceduralPropDrawables(root) {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((object) => {
    if (object === root) return;
    if (object.userData && object.userData.spacefaceSocket) return;
    if (isPackagedBodyDescendant(object, root)) return;
    if (SCENARIO_PROP_KEEP_VISIBLE.has(object.name)) return;
    if (!(object.isMesh || object.isLine || object.isPoints)) return;
    object.visible = false;
    object.userData = object.userData || {};
    object.userData.authoredReadableFallbackLayer = true;
  });
}

function packagedFitRadius(entity, spec) {
  const data = entity && entity.data || {};
  const stamped = Number(data.packagedPropRadius);
  if (Number.isFinite(stamped) && stamped > 0) return stamped;
  const mapped = Number(spec && spec.radius);
  if (Number.isFinite(mapped) && mapped > 0) return mapped;
  return Number(entity && entity.radius) || 1;
}

// Drill platform shop paint, roughness, metalness, optional amber emission.
const FORGE_SHOP_FINISH = Object.freeze({
  Material_Hull: [0x562c20, 0.81, 0.37],
  Material_Hull_aged: [0x42281f, 0.77, 0.45],
  Material_Armor: [0x25272a, 0.69, 0.55],
  Material_Mechanical: [0x434346, 0.62, 0.74],
  Material_Warning: [0x925021, 0.73, 0.36],
  Material_Emissive_Amber: [0x4f2909, 0.52, 0, 0.56],
  Material_Emissive_Warm: [0x52370e, 0.52, 0, 0.34],
  Material_Emissive_NavRed: [0xb36512, 0.40, 0, 7.5],
});

// A portable plate press bolted to the repair pod. Two guarded stacks of
// replacement skins, a recessed tool lid, witness stripes on the open ends.
// The overhead wrench and the side-feed slots share one opaque draw.
function repairCassette() {
  const pieces = [];
  const steel = 0x3e515b, dark = 0x111920, safety = 0xe79926, enamel = 0x187573, white = 0xe5edda;
  function part(x, y, z, w, h, d, paint, yaw = 0) {
    const geo = new THREE.BoxGeometry(w,h,d).rotateY(yaw).translate(x,y,z);
    const normal = geo.attributes.normal, color = new THREE.Color(paint);
    const rgb = new Float32Array(normal.count * 3);
    for (let i = 0; i < normal.count; i++) {
      const k = normal.getY(i) > .5 ? 1 : normal.getY(i) < -.5 ? .23 : .62;
      rgb[i*3] = color.r*k; rgb[i*3+1] = color.g*k; rgb[i*3+2] = color.b*k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    pieces.push(geo);
  }
  part(0,.02,0, 4.93,.22,2.96,dark);
  part(0,.17,0, 2.72,.10,2.60,enamel);
  part(0,.232,0, 2.46,.038,2.35,0x123b42);
  // Open jaw and the ring end of the spanner, laid diagonally across the lid.
  const tool = (u,v,w,d,paint=white,angle=0) =>
    part(.8*u-.6*v, paint === white ? .266 : .30, .6*u+.8*v, w,.052,d,paint,angle-.6435);
  tool(-.08,0,1.48,.24);
  tool(-.77,0,.43,.44,white,Math.PI/4);
  tool(-.77,0,.18,.18,dark,Math.PI/4);
  tool(.56,0,.28,.60);
  for (const sign of [-1,1]) {
    tool(.82,sign*.29,.59,.18,white,-sign*.21);
    part(0,.15,sign*1.36, 2.72,.13,.12,steel);
    part(sign*1.94,.22,0, 1.05,.34,2.55,steel);
    for (let i=0; i<4; i++) {
      const z = -.91 + i*.61;
      part(sign*1.94,.41,z, .88,.09,.49,dark);
      part(sign*1.94,.48,z, .78,.08,.35,i===1 ? 0x977555 : 0x99a6a4);
    }
    for (const end of [-1,1]) {
      part(sign*1.95,.23,end*1.33, 1.12,.53,.14,enamel);
      part(sign*1.95,.51,end*1.33, 1.14,.06,.15,safety);
      part(sign*1.95,.24,end*1.415, .84,.17,.05,dark);
      for (const dx of [-.38,.38]) part(sign*1.95+dx,.54,end*1.33, .08,.04,.08,steel);
    }
    part(sign*2.43,.39,0, .14,.26,2.51,safety);
    part(sign*1.45,.41,0, .10,.26,2.51,steel);
  }
  const merged = mergeCompatibleGeometries(pieces);
  for (const geo of pieces) geo.dispose();
  return merged;
}

function dressFloorOffer(group, pad, file) {
  if (!pad) return;
  if (pad.kind === 'forge' && file === 'places/place_drill_platform.glb') {
    // One hot crown over oxide-red steel. Keep the platform's baked chips, grates and normals.
    // These finish variants retire with their source. A drill platform outside the shop keeps
    // its original pale paint and red navigation light.
    group.traverse(node => {
      if (!node.isMesh) return;
      const source = node.material;
      const name = source?.userData?.spacefaceAuthoredMaterialName || source?.name;
      if (!source?.isMeshStandardMaterial || !name) return;
      const paint = FORGE_SHOP_FINISH[name];
      if (!paint) return;
      node.material = packageFinish(source, 'cargo:forge-shop', mat => {
        mat.color.setHex(paint[0]);
        mat.roughness = paint[1];
        mat.metalness = paint[2];
        if (paint[3]) {
          mat.emissive.setHex(0xff9118);
          mat.emissiveIntensity = paint[3];
        }
        return mat;
      });
    });
    return;
  }
  if (file === 'pods/pod_cargo_container.glb') {
    // The pulsing hoop belongs to loose cargo. A till already has a work light.
    group.getObjectByName('LOD0_MOTION_POD_PING_Lights_Cyan')?.removeFromParent();
    if (pad.kind === 'repair') {
      const box = new THREE.Box3().setFromObject(group);
      if (box.isEmpty()) return;
      const kit = new THREE.Mesh(getGeometry('shop:repair-cassette', repairCassette), packagedSteel());
      kit.name = 'RepairRack_PlateFeed';
      box.getCenter(kit.position);
      kit.position.y = box.max.y;
      group.worldToLocal(kit.position);
      kit.scale.setScalar((box.max.x - box.min.x) / (5.42 * group.scale.x));
      group.add(kit);
    }
    return;
  }
  // The shop light is directly above a wall gun. White ceramic clips there even
  // with its maps intact. Seat a pair of gunmetal breeches in the same receiver
  // envelope. The cheeks, bolts and louvres share the head's one material slot.
  if (file !== 'weapons/weapon_turret_dual.glb') return;
  const head = group.getObjectByName('Turret_Head');
  if (!head?.isMesh) return;
  const original = head.geometry;
  if (!original.boundingBox) original.computeBoundingBox();
  const size = original.boundingBox.getSize(new THREE.Vector3());
  const center = original.boundingBox.getCenter(new THREE.Vector3());
  const pieces = [];
  const part = (x, y, z, w, h, d, hex) => {
    const geo = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const shade = new THREE.Color(hex);
    const colors = [];
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const gain = geo.attributes.normal.getY(i) > .5 ? 1 : .46;
      colors.push(shade.r * gain, shade.g * gain, shade.b * gain);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pieces.push(geo);
  };
  part(0, -.18, 0, .91, .64, .89, 0x303b49);
  for (const side of [-1, 1]) {
    part(0, .1, side * .275, 1, .52, .33, 0x344151);
    part(-.05, .16, side * .46, .71, .34, .08, 0xaf6e21);
    part(.33, .4, side * .275, .12, .08, .32, 0xb07825);
    for (const x of [-.38, .43]) part(x, .43, side * .29, .075, .14, .07, 0xadb8bc);
    for (let i = 0; i < 4; i++) part(-.24 + i * .13, .405, side * .275, .064, .09, .245, 0x121a25);
  }
  head.geometry = mergeCompatibleGeometries(pieces).scale(size.x, size.y, size.z)
    .translate(center.x, center.y, center.z);
  head.material = cloneMaterialPreservingShaderHooks(head.material);
  head.material.vertexColors = true;
  head.material.roughness = .83;
  head.material.metalness = .42;
  head.material.clearcoat = 0;
}

function attachPackagedScenarioProp(root, entity, options = {}) {
  if (!root || !root.userData) return root;
  if (root.userData.authoredPackageUrl) return root;
  if (root.userData.visualBuildFailed || root.userData.authoredAdmissionSubstrate) return root;
  const spec = packagedPropSpec(entity);
  if (!spec || !spec.file) return root;
  // Keep the procedural graph's existing scale off authored world-unit children.
  if (root.scale.x !== 1 || root.scale.y !== 1 || root.scale.z !== 1) {
    const proceduralFrame = new THREE.Group();
    proceduralFrame.name = 'ProceduralPropScaleFrame';
    proceduralFrame.scale.copy(root.scale);
    while (root.children.length) proceduralFrame.add(root.children[0]);
    root.scale.set(1, 1, 1);
    root.updateMatrix();
    root.add(proceduralFrame);
  }
  const url = packagedPartUrl(spec.file);
  // Two pending families, two doctrines. hideImmediately specs (rescue hardware, explicit
  // packagedPropFile/assetRef mappings) keep the procedural form hidden for the whole
  // admission window — it was judged confusing, so the boundary draws nothing until the
  // authored body lands (the publish path re-hides it at swap regardless). Non-hideImmediately
  // specs (GENERIC_TOW) stay drawn through admission — the geology-skin precedent — with the
  // pending stamp exempting the boundary from the authoredPending submit deny.
  // authoredAssetState/authoredVisualRoot stamp unconditionally either way: they are what puts
  // the root inside meshNeedsAuthoredDecode so the decode runway warms the file early.
  if (spec.hideImmediately) {
    hideProceduralPropDrawables(root);
    // The hidden procedural form leaves an invisible seat for the whole admission window —
    // these props (distress payloads, rescue-exit beacons, the 47-A story props) are
    // disproportionately navigation targets, so arm the same resolving marker stations and
    // capsules carry: no substitute identity, detaches at commit.
    const fitLength = 2 * packagedFitRadius(entity, spec);
    installBoundaryResolvingMarker(root, entity, {
      standInFile: spec.file,
      // Commit fits the record's longest axis to 2*packagedFitRadius — arm the same max-axis
      // basis or an X-slim record draws its stand-in oversized on the axis nobody measures.
      standInFitLength: fitLength,
      // fitPackagedGroup recenters the measured box onto origin on all three axes (scaled) — preview
      // the same committed frame or the silhouette teleports at commit.
      standInRecenter: 'xyz',
    });
    // The record is static data too: the census row for the packaged file states its authored
    // bounds, so the marker can draw the exact committed X (fit·x0/max) instead of the fit
    // upper bound — an X-slim record's marker otherwise overdraws by its aspect ratio.
    const specRow = modelTruthRow(spec.file.replace(/^.*\//, '').replace(/\.glb$/i, ''));
    const specSize = specRow && specRow.bounds && specRow.bounds.size;
    if (specSize && Number.isFinite(Number(specSize[0])) && Number(specSize[0]) > 0) {
      const specMax = Math.max(Number(specSize[0]), Number(specSize[1]) || 0, Number(specSize[2]) || 0);
      if (specMax > 0) root.userData.boundaryResolvingCommittedX = fitLength * (Number(specSize[0]) / specMax);
    }
  } else {
    root.userData.authoredPendingFallbackDrawn = true;
  }
  root.userData.authoredPackageUrl = url;
  root.userData.authoredPackageSlot = spec.slot || slotForPackagedFile(spec.file);
  root.userData.authoredAssetState = 'awaiting-authored-admission';
  root.userData.authoredVisualRoot = 'none-pending-admission';
  root.userData.renderContract = {
    ...(root.userData.renderContract || {}),
    assetBoundary: 'packaged 47-A / TOW body',
    gracefulFallback: spec.hideImmediately !== true,
  };
  const start = (renderer, scene, requestOptions = {}) => {
    const state = root.userData.authoredAssetState;
    const existing = root.userData.authoredUpgradePromise;
    if (existing && !authoredReadmissionStatus(state)) {
      // Same join as the hulk packaged path: a glass-visible re-request re-grades the shared
      // decode tail visible instead of leaving it behind ambient warms.
      if (renderer && requestOptions && requestOptions.admissionVisible === true) {
        const joiner = typeof requestOptions.loadAuthoredPart === 'function'
          ? requestOptions.loadAuthoredPart
          : loadAuthoredPart;
        Promise.resolve(joiner(url, {
          renderer, slot: spec.slot || slotForPackagedFile(spec.file), optional: true,
          admissionVisible: true,
        })).catch(() => {});
      }
      return existing;
    }
    if (existing) delete root.userData.authoredUpgradePromise;
    if (!renderer || !scene) return null;
    if (state === 'authored') return Promise.resolve(true);
    root.userData.authoredAssetState = 'loading';
    const liveEntity = boundaryLiveEntity(root, entity);
    const loadPart = typeof requestOptions.loadAuthoredPart === 'function'
      ? requestOptions.loadAuthoredPart
      : loadAuthoredPart;
    const admissionOptions = () => ({
      ...residencyOptionsForBoundary(liveEntity, root, renderer),
      ...requestOptions,
    });
    // Mint once at request: residencyOptionsForBoundary bumps the boundary epoch on every call,
    // so every verdict write and the commit guard below compare this run's own epoch — including
    // the pre-mint legs and the outer catch, which a .then-scoped mint could not reach.
    const mintedAdmissionOptions = admissionOptions();
    const pad = liveEntity?.data?.swarmFloorPad;
    const bank = liveEntity?.data?.ninthMouthRole;
    const cut = (bank === 'shoulder_north' || bank === 'shoulder_south') && spec.file === 'places/place_asteroid_rock_a.glb'
      ? import('./ninthMouthStone.js').then(m => m.prepareNinthMouthStone()).catch(error => {
        reportVisualWarning(options, '[quarry] optional service cut unavailable', error);
        return null;
      }) : null;
    // Same admission barrier as ship/capsule boundaries, without the serial upgrade queue: the
    // packaged body is compiled and its buffers uploaded while still detached, and publication
    // waits on the opening-graph release. Adding the group straight to the live scene left its
    // materials to link inside the first bloomScene draw (the wrk_glass_shattered / lnb_* brick);
    // routing through the queue instead delayed mounts into measured flight windows.
    // Hoisted like attachPackagedBody: the .catch runs outside the .then closure, so the
    // detached group must live in this scope for the thrown-leg dispose to reach it.
    let detachedCommitGroup = null;
    const completion = loadPart(url, {
      ...mintedAdmissionOptions,
      renderer,
      slot: spec.slot || slotForPackagedFile(spec.file),
      optional: true,
      // Same deadline class as the boundary packaged path: an un-warmed scenario prop
      // otherwise queues behind ambient decodes while its mount point shows nothing.
      admissionDeadline: true,
      ...requestOptions,
    }).then(async (record) => {
      const mountBank = cut && record ? await cut : null;
      // Superseded while the load was in flight (a readmission minted a newer
      // epoch): release the late, unclaimed record untouched — no group is
      // built, no verdict is written, the live run owns the boundary.
      if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
      if (!record || !root.parent) {
        root.userData.authoredAssetState = record ? 'orphaned-before-swap' : 'unavailable';
        return false;
      }
      const packaged = new THREE.Group();
      detachedCommitGroup = packaged;
      packaged.name = `${root.userData.kind || entity.type || 'prop'}_PackagedBody`;
      packaged.userData.scenarioPackagedBody = true;
      // Same yield+orphan spine as attachPackagedBody: the build legs below are
      // contiguous work in this continuation, so pace them and re-verify the
      // mount owner between legs — the packaged root stays detached (hidden)
      // until the mount tail, so the spread changes nothing visible.
      const legNow = () => (
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()
      );
      let legStarted = legNow();
      const scenarioCommitOrphaned = () => {
        // A stale run (newer epoch, or stall-aborted) abandons even while mounted,
        // but writes no verdict. The epoch-scoped release stays ungated: it is a
        // no-op against a newer epoch and still frees a stall-aborted detached run.
        const stale = staleAuthoredRunVerdict(root, mintedAdmissionOptions);
        if (!stale && root.parent) return false;
        if (!root.parent) {
          releaseBoundaryResidency(renderer, root,
            'packaged-prop-orphaned-mid-commit', mintedAdmissionOptions.admissionEpoch);
        }
        if (!stale) root.userData.authoredAssetState = 'orphaned-before-swap';
        return true;
      };
      const COMMIT_ORPHANED = Symbol('packaged-prop-commit-orphaned');
      const driveLeg = async (iter) => {
        try {
          for (;;) {
            const legStep = iter.next();
            if (legStep.done) return legStep.value;
            notePacedFrameSpend(legNow() - legStarted);
            await yieldToBrowser();
            legStarted = legNow();
            if (scenarioCommitOrphaned()) return COMMIT_ORPHANED;
          }
        } finally {
          // An interrupted generator may own a package instance or a CPU read lease.
          iter.return?.();
        }
      };
      const sourceGeometries = (record.primitives || [])
        .map((primitive) => primitive && primitive.geometry)
        .filter(Boolean);
      let packageCpuLease = null;
      try {
        packageCpuLease = await preparePackageGeometryForBinding(sourceGeometries);
      } catch (error) {
        disposeDetachedPackagedGroup(packaged);
        // A superseded run's old failure must never steal the live run's state
        // (same verdict gate as the pipeline catch below).
        if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
        root.userData.authoredAssetState = 'unavailable';
        reportVisualWarning(options, '[visualOverrides] packaged prop geometry refill failed', error);
        return false;
      }
      let claimLamp = null;
      try {
        // Superseded while the geometry refill was in flight: abandon before
        // the first leg chunk instantiates anything; the finally below
        // releases the CPU lease exactly once.
        if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) {
          disposeDetachedPackagedGroup(packaged);
          return false;
        }
        if ((await driveLeg(instantiatePackagedPrimitivesSteps(record, packaged))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return false;
        }
        if (!packaged.children.length) {
          disposeDetachedPackagedGroup(packaged);
          if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
          root.userData.authoredAssetState = 'unavailable';
          return false;
        }
        dressFloorOffer(packaged, pad, spec.file);
        if (!mountBank?.(packaged, bank)) dressQuarryCut(packaged, liveEntity, spec);
        claimLamp = prepareGenericCargoMaterials(packaged, root, liveEntity, spec);
        // One released latch's painted shell; clone before tinting so shared steel and
        // every other salvage clamp retain their authored materials.
        if (liveEntity?.data?.cinderglassRole === 'latch') packaged.traverse(object => {
          if (!object.isMesh) return;
          const paint = material => {
            const color = cinderglassJobLatchPaint(liveEntity, material?.name);
            if (color == null) return material;
            const next = cloneMaterialPreservingShaderHooks(material); next.color.setHex(color); return next;
          };
          object.material = Array.isArray(object.material) ? object.material.map(paint) : paint(object.material);
        });
        if ((await driveLeg(fitPackagedGroupSteps(packaged, packagedFitRadius(entity, spec)))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return false;
        }
        if (liveEntity?.data?.ninthMouthRole && spec.file === 'places/place_asteroid_rock_a.glb') {
          mountServiceHoist(packaged, liveEntity.data.ninthMouthRole, packagedSteel());
        }
        // The Foundry sockets are authored relative to the upright physics seat.
        // Recentring these on Y lifts the feet and buries the crucible's dial and the arc roots.
        if (spec.totem === 'arc' || spec.totem === 'fire') packaged.position.y = 0;
        if ((await driveLeg(batchPackagedPropOpaqueMeshesSteps(packaged))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return false;
        }
        if ((await driveLeg(freezeStaticChildMatricesSteps(packaged))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return false;
        }
      } finally {
        packageCpuLease.release();
      }
      freezeStaticTransformRootMarked(packaged);
      notePacedFrameSpend(legNow() - legStarted);
      await yieldToBrowser();
      legStarted = legNow();
      if (scenarioCommitOrphaned()) {
        disposeDetachedPackagedGroup(packaged);
        return false;
      }
      root.userData.authoredAssetState = 'compiling-pipelines';
      const state = pad?.kind === 'tap' ? mintedAdmissionOptions.getAuthoredRuntimeState?.() : null;
      const tapOwner = state?.run?.ruleset === SWARM_RULESET && state.run.arenaId === FOUNDRY_ARENA_ID
        && spec.file === 'places/place_slurry_tank.glb' ? { renderer, scene, state, record } : null;
      const tapReuseDiagnostic = {};
      const tapReusePreparation = tapOwner ? foundryTapPreparationFor(packaged, tapOwner, tapReuseDiagnostic) : null;
      const tapReuseGate = tapOwner ? {
        mode: state.mode,
        currentSectorId: state.world?.currentSectorId ?? null,
        cookedSectorId: state.render?.sessionLiveSectorCookedId ?? null,
        cookedSectorSame: state.world?.currentSectorId != null
          && state.render?.sessionLiveSectorCookedId === state.world.currentSectorId,
        requiredOpening: state.render?.isRequiredOpeningEntity?.(liveEntity) === true,
        exactTouch: typeof mintedAdmissionOptions.touchAuthoredExactTarget === 'function',
        deferredPublication: mintedAdmissionOptions.deferBoundaryPublication === true || options.deferBoundaryPublication === true,
        preparation: !!tapReusePreparation,
        preparationReason: tapReuseDiagnostic.reason ?? null,
        preparationDetail: tapReuseDiagnostic,
      } : null;
      const reuseTap = tapOwner && state.mode === 'loading' && tapReuseGate.cookedSectorSame
        && tapReuseGate.requiredOpening && tapReuseGate.exactTouch && !tapReuseGate.deferredPublication
        && tapReusePreparation;
      const preparePackaged = async () => {
        await prepareAuthoredVisualPipelines(packaged, mintedAdmissionOptions);
      };
      try {
        if (!reuseTap) await preparePackaged();
      } catch (error) {
        releaseBoundaryResidency(renderer, root, 'packaged-prop-pipeline-failed', mintedAdmissionOptions.admissionEpoch);
        disposeDetachedPackagedGroup(packaged);
        if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
        // Same lifecycle abort partsLibrary classifies: an owner that shelves mid-admission
        // has no visual to publish — a breadcrumb, not a composition defect.
        const causes = error && Array.isArray(error.errors) && error.errors.length
          ? error.errors
          : [error];
        const ownerInactive = admissionOwnerInactive(mintedAdmissionOptions, liveEntity, error)
          || causes.every((cause) => cause && /owner became inactive/i.test(String(cause && (cause.message || cause))));
        if (ownerInactive) {
          if (root.parent) {
            markAuthoredBoundaryForReadmission(root, 'packaged-prop-owner-inactive');
          } else {
            root.userData.authoredAssetState = 'unavailable';
          }
          console.info('[visualOverrides] packaged 47-A / TOW admission aborted; owner left before publish');
        } else {
          root.userData.authoredAssetState = 'unavailable';
          reportVisualWarning(options, '[visualOverrides] packaged 47-A / TOW pipeline admission failed', error);
        }
        return false;
      }
      // Stale after pipeline prep: abandon before the publication wait, writing
      // no verdict; the epoch-scoped release stays ungated as above.
      const staleAfterPrep = staleAuthoredRunVerdict(root, mintedAdmissionOptions);
      if (staleAfterPrep || !root.parent) {
        if (!root.parent) {
          releaseBoundaryResidency(renderer, root, 'packaged-prop-orphaned-after-compile', mintedAdmissionOptions.admissionEpoch);
        }
        disposeDetachedPackagedGroup(packaged);
        if (!staleAfterPrep) root.userData.authoredAssetState = 'orphaned-before-swap';
        return false;
      }
      const publicationWait = waitForOpeningGraphPublicationRelease({
        ...mintedAdmissionOptions,
        entity: liveEntity || entity,
      });
      if (publicationWait) await publicationWait;
      const staleAfterPublication = staleAuthoredRunVerdict(root, mintedAdmissionOptions);
      if (staleAfterPublication || !root.parent) {
        if (!root.parent) {
          releaseBoundaryResidency(renderer, root, 'packaged-prop-orphaned-before-publication', mintedAdmissionOptions.admissionEpoch);
        }
        disposeDetachedPackagedGroup(packaged);
        if (!staleAfterPublication) root.userData.authoredAssetState = 'orphaned-before-swap';
        return false;
      }
      // The stale verdict was read synchronously just above; only the owner can
      // still have died or been replaced during the prep/publication awaits.
      if (admissionOwnerInactive(mintedAdmissionOptions, liveEntity)) {
        disposeDetachedPackagedGroup(packaged);
        return false;
      }
      // The mount tail below is one contiguous span (hide → graft → touch → shadow
      // sync → settle) — debit the paced ledger for its real cost.
      legStarted = legNow();
      detachBoundaryResolvingMarker(root);
      // Totems start on an empty boundary. Their only other children are live tells.
      if (!spec.totem) hideProceduralPropDrawables(root);
      root.add(packaged);
      // CX-093: keep the cargo container's amber placard light seated flush on top of the authored
      // pod_cargo_container so cargo reads immediately from its amber placard light at flight range.
      if (spec.file === GENERIC_TOW_PACKAGED_PROP.file) {
        const placard = root.getObjectByName('CargoAmberPlacard');
        if (placard) {
          root.updateMatrixWorld(true);
          const worldBox = new THREE.Box3().setFromObject(packaged);
          const rootWorldPos = new THREE.Vector3();
          root.getWorldPosition(rootWorldPos);
          // Procedural children sit inside ProceduralPropScaleFrame (scaled by R) while root.scale is 1.
          const parentScale = new THREE.Vector3(1, 1, 1);
          if (placard.parent && typeof placard.parent.getWorldScale === 'function') {
            placard.parent.getWorldScale(parentScale);
          }
          const scaleY = Math.max(1e-3, Math.abs(parentScale.y) || 1);
          const rawTop = Number.isFinite(worldBox.max.y)
            ? (worldBox.max.y - rootWorldPos.y) / scaleY
            : 0.28;
          const localTop = Math.min(0.65, Math.max(0.12, rawTop));
          placard.visible = true;
          placard.position.set(0, localTop + 0.015, 0);
          placard.scale.set(1.05, 1.0, 1.1);
          placard.updateMatrix();
        }
      }
      if (claimLamp && root.userData.jettisonClaimLamp === claimLamp.previous) {
        // The claim can expire while admission waits; never revive a retired record.
        claimLamp.next.material.emissiveIntensity = claimLamp.next.base
          + Math.max(0, claimLamp.previous.material.emissiveIntensity - claimLamp.previous.base);
        root.userData.jettisonClaimLamp = claimLamp.next;
      }
      carryAdmittedOnceStamp(packaged, root);
      // The detached prepare compiled/touched `packaged`; attached-state keys can still differ
      // (owner chain, final visibility). One exact-target re-touch here pays any residual link
      // inside this continuation instead of the first presented bloom pass.
      const touch = mintedAdmissionOptions.touchAuthoredExactTarget;
      const observeDraw = (receipt) => {
        if (tapOwner && root.parent && packaged.parent === root
            && !staleAuthoredRunVerdict(root, mintedAdmissionOptions)
            && !admissionOwnerInactive(mintedAdmissionOptions, liveEntity)) {
          rememberFoundryTapPreparation(packaged, tapOwner, receipt);
        }
      };
      if (!reuseTap && typeof touch === 'function') {
        try {
          const drawn = touch(packaged, tapOwner ? { captureExactPrograms: true } : undefined);
          if (tapOwner) Promise.resolve(drawn).then(observeDraw).catch(() => {});
        } catch (error) { reportVisualWarning(options, '[visualOverrides] packaged publish touch failed', error); }
      }
      // Same commit seam as the exact-target touch: the added subtree's meshes carry
      // three.js castShadow=false until a policy traverse covers them, so the live
      // caster policy re-syncs here instead of at the next unrelated band flip.
      const packagedShadowSync = mintedAdmissionOptions.syncPackagedBodyShadowPolicy;
      if (typeof packagedShadowSync === 'function') {
        try { packagedShadowSync(root, liveEntity || entity, packaged); } catch (_) { /* best effort */ }
      }
      const surfacing = { authoredRoot: packaged, entity, boundary: root };
      if (reuseTap) {
        settleIndustrialSurfacing(surfacing, options);
        const ownsTap = () => !!root.parent && packaged.parent === root
          && !staleAuthoredRunVerdict(root, mintedAdmissionOptions)
          && !admissionOwnerInactive(mintedAdmissionOptions, liveEntity);
        const active = () => state.mode === 'loading' && ownsTap();
        const draw = (requiredExactPrograms) => {
          return Promise.resolve().then(() => touch(packaged, {
            isActive: active, captureExactPrograms: true, requiredExactPrograms,
          })).catch(() => null);
        };
        try {
          notePacedFrameSpend(legNow() - legStarted);
          const admitted = await proveFoundryTapReuse(packaged, {
            isActive: active, touch: draw, prepare: preparePackaged, observe: observeDraw,
            requiredPrograms: reuseTap,
          });
          legStarted = legNow();
          if (!admitted) {
            if (!active()) throw new Error('Foundry Tap owner became inactive before its attached draw');
            throw new Error('Foundry Tap opening draw was not admitted');
          }
          // Loading may end while the proof drains; that alone must not discard an
          // admitted graph. A detached, superseded or dead owner still abandons.
          if (!ownsTap()) {
            throw new Error('Foundry Tap owner became inactive before its attached draw');
          }
          // This boundary's new graph earned its own native attached draw.
          packaged.userData.sfAdmittedOnce = true;
          carryAdmittedOnceStamp(packaged, root);
        } catch (error) {
          scene.userData?.shadowMeshNotes?.removed?.(packaged);
          packaged.removeFromParent();
          // The reusable Tap graph contains only package-owned leaves. Drop this
          // graph and its lease, leaving shared resources alive for the other pad.
          detachedCommitGroup = null;
          releaseBoundaryResidency(renderer, root, 'foundry-tap-draw-unavailable', mintedAdmissionOptions.admissionEpoch);
          throw error;
        }
      }
      root.userData.hull = packaged;
      if (mintedAdmissionOptions?.deferBoundaryPublication === true || options?.deferBoundaryPublication === true) {
        // Honor deferred sector-boundary publication so packaged props staged by
        // sectorBoundaryPreparations reach 'authored-prepared' instead of tripping
        // 'did not reach prepared admission' and aborting the entire sector prewarm.
        root.userData.authoredAssetState = 'authored-prepared';
        root.userData.__publishPreparedAuthoredBoundary = () => {
          root.userData.authoredAssetState = 'authored';
          if (liveEntity && liveEntity.presentationAdmission != null) {
            setPresentationAdmission(liveEntity, PRESENTATION_ADMISSION.ready);
          } else if (liveEntity?.data?.runtimeOwner === 'cinderglassJob'
            && ['latch', 'cradle', 'broker', 'layby'].includes(liveEntity.data.cinderglassRole)) {
            setPresentationAdmission(liveEntity, PRESENTATION_ADMISSION.ready);
          }
          delete root.userData.__publishPreparedAuthoredBoundary;
          return true;
        };
      } else {
        root.userData.authoredAssetState = 'authored';
        if (liveEntity?.data?.runtimeOwner === 'cinderglassJob'
          && ['latch', 'cradle', 'broker', 'layby'].includes(liveEntity.data.cinderglassRole)) {
          setPresentationAdmission(liveEntity, PRESENTATION_ADMISSION.ready);
        }
      }
      // The resolving marker's envelope stamp was only correct while pending: the committed
      // body is bigger or smaller than [r*3.4, r*0.6, r*1.7], so cull grading must fall back
      // to measurement like the ship commit path (which deletes its stamp here too).
      delete root.userData.visualBounds;
      root.userData.authoredVisualRoot = record.assetId || url;
      if (spec.file === GENERIC_TOW_PACKAGED_PROP.file) {
        root.userData.authoredPayloadAssetId = 'pod_cargo_container';
      }
      if (!reuseTap) settleIndustrialSurfacing(surfacing, options);
      notePacedFrameSpend(legNow() - legStarted);
      return true;
    }).catch((error) => {
      if (detachedCommitGroup && !detachedCommitGroup.parent) {
        try { disposeDetachedPackagedGroup(detachedCommitGroup); } catch (_) { /* teardown */ }
      }
      detachedCommitGroup = null;
      if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
      if (root.parent && admissionOwnerInactive(null, entity, error)) {
        markAuthoredBoundaryForReadmission(root, 'packaged-prop-owner-inactive');
      } else {
        root.userData.authoredAssetState = 'unavailable';
        reportVisualWarning(options, '[visualOverrides] packaged 47-A / TOW body failed closed', error);
      }
      return false;
    });
    root.userData.authoredUpgradePromise = completion;
    return completion;
  };
  root.userData.requestAuthoredUpgrade = start;
  return root;
}

/**
 * The garden's living footprint is existing infestation geometry, not an invisible collision
 * disk. Keep its released dead-hulk core at the authored draw size while the root-mat spreads
 * to the simulation radius. Nineteen fixed props, no new geometry family or per-frame rebuild.
 * The props are boundary siblings: an async authored hull swap cannot throw away the growth.
 */
function attachUnderstoryGardenDressing(boundary, entity) {
  const growth = new THREE.Group();
  growth.name = 'Understory_Garden_Living_Mat';
  const patches = [];
  const add = (placeId, kind, index) => {
    const prop = buildFallbackPlaceProp({ type: 'fx', radius: 1, data: { placeId, scale: 0.1 } });
    let patch = prop;
    if (kind === 'root') {
      // Existing open nerve strands, normalized once for segment placement. No new geometry
      // or solid membrane ribbon: growth follows broken, asymmetric runs away from deck seams.
      const box = new THREE.Box3().setFromObject(prop, true);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      prop.scale.set(1 / size.x, 1 / size.y, 1 / size.z);
      prop.position.set(-center.x / size.x, -center.y / size.y, -center.z / size.z);
      patch = new THREE.Group();
      patch.add(prop);
    }
    patch.name = `Understory_${kind}_${index}`;
    growth.add(patch);
    patches.push({ patch, kind, index });
  };
  for (let i = 0; i < 8; i += 1) add('alien_growth_nerve_lace', 'root', i);
  for (let i = 0; i < 5; i += 1) add('alien_growth_filament_sheet', 'seam', i);
  for (let i = 0; i < 3; i += 1) add('alien_growth_cyst_cluster', 'cyst', i);
  for (let i = 0; i < 3; i += 1) add('alien_growth_nerve_lace', 'nerve', i);
  boundary.add(growth);
  boundary.userData.interactionKind = 'garden';
  boundary.userData.understoryGardenDressing = growth;
  const previousUpdate = boundary.userData.updateRuntimeState;
  // The released hulk faces+X. Small colonies sit on separated deck seams, not one filled oval.
  // Branch starts stay on that hull; asymmetric bends spread open roots to the intake's edges.
  const seams = [[-49, 4, 13, 5], [-25, -8, 8, 4], [4, 6, 10, 5], [36, -5, 7, 3], [55, 2, 6, 4]];
  const anchors = [[-44, 4], [45, -6], [-18, -9], [22, 9]];
  const bends = [[-0.57, -0.18], [0.53, 0.18], [-0.24, -0.48], [0.31, 0.52]];
  const tips = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const rootWidths = [3.2, 2.3, 2.7, 3.7];
  let lastRadius = -1;
  let lastStage = -1;
  let hullBounds = boundary.userData.visualBounds;
  let gardenExtent = 0;
  const bounds = { center: [0, 0, 0], size: [0, 60, 0] };
  const syncBounds = () => {
    for (let axis = 0; axis < 3; axis += 1) {
      const half = axis === 1 ? 30 : gardenExtent;
      const center = Number(hullBounds?.center?.[axis]) || 0;
      const hullHalf = Math.max(0, Number(hullBounds?.size?.[axis]) || 0) / 2;
      const lo = Math.min(-half, center - hullHalf);
      const hi = Math.max(half, center + hullHalf);
      bounds.center[axis] = (lo + hi) / 2;
      bounds.size[axis] = hi - lo;
    }
  };
  // The place commit writes a hull-only envelope after asynchronous admission. Union that
  // normal stamp immediately, even when distant LOD suppresses runtime-state closures.
  Object.defineProperty(boundary.userData, 'visualBounds', {
    configurable: true, enumerable: true,
    get: () => bounds,
    set: (value) => { if (value !== bounds) { hullBounds = value; syncBounds(); } },
  });
  const update = (liveEntity, now) => {
    if (typeof previousUpdate === 'function') previousUpdate(liveEntity, now);
    const radius = Math.max(1, Number(liveEntity?.data?.gardenRadius) || Number(liveEntity?.radius) || 90);
    const stage = Math.max(1, Math.min(5, Number(liveEntity?.data?.gardenStage) || 1));
    if (radius !== lastRadius || stage !== lastStage) {
      for (const { patch, kind, index } of patches) {
        if (kind === 'root') {
          const branch = Math.floor(index / 2);
          const ax = index % 2 ? bends[branch][0] * radius : anchors[branch][0];
          const az = index % 2 ? bends[branch][1] * radius : anchors[branch][1];
          const bx = index % 2 ? tips[branch][0] * (radius - 0.5) : bends[branch][0] * radius;
          const bz = index % 2 ? tips[branch][1] * (radius - 0.5) : bends[branch][1] * radius;
          const dx = bx - ax, dz = bz - az;
          patch.position.set((ax + bx) / 2, 3, (az + bz) / 2);
          patch.scale.set(Math.hypot(dx, dz), 2, rootWidths[branch]);
          patch.rotation.y = -Math.atan2(dz, dx);
        } else {
          const seam = seams[kind === 'seam' ? index : [0, 2, 3][index]];
          patch.position.set(seam[0], kind === 'seam' ? 8 : 10, seam[1]);
          // buildAlienGrowthProp clamps its unit radius to2; compensate for its authored units.
          if (kind === 'seam') patch.scale.set(seam[2] / 2, 1.4, seam[3] / 2);
          else patch.scale.setScalar(Math.min(kind === 'cyst' ? 10 : 6, radius * 0.07) / 2);
          patch.rotation.y = index * 1.17 + (kind === 'seam' ? 0.2 : 0.7);
        }
        patch.visible = (kind !== 'cyst' && kind !== 'nerve') || index < Math.min(3, stage + 1);
        patch.updateMatrix();
        patch.matrixWorldNeedsUpdate = true;
      }
      // Include the stable144-WU hull as well as the living mat. This stamp is restored
      // after library admission replaces its temporary hull-only bounds at commit.
      gardenExtent = Math.max(radius, Number(liveEntity?.data?.placeTargetRadius) || 72);
      syncBounds();
      lastRadius = radius;
      lastStage = stage;
      growth.userData.gardenStage = stage;
      growth.userData.gardenRadius = radius;
      growth.updateMatrix();
      growth.matrixWorldNeedsUpdate = true;
    }
  };
  boundary.userData.updateRuntimeState = update;
  update(entity, 0);
  return boundary;
}

/**
 * Install the hero-asset registry and authored-part boundary on a live visual factory.
 * Mutating the existing factory object is intentional: renderer event closures, rebuild paths,
 * and the dev ship-preview harness all retain a reference to that same object.
 */
export function installVisualOverrides(factory, options = {}) {
  if (!factory || typeof factory.build !== 'function' || factory.__spacefaceOverridesInstalled) return factory;

  const fallbackBuild = factory.build.bind(factory);
  const releaseMode = isReleaseAssetMode(options);
  const authoredShips = options.authoredShips !== false;
  const authoredWholeShipsOnly = options.authoredWholeShipsOnly === true;
  const directAuthoredMount = options.directAuthoredMount === true;
  const kestrelBuilder = typeof options.kestrelBuilder === 'function' ? options.kestrelBuilder : buildKestrelHero;
  const authoredPlaceBuilder = typeof options.authoredPlaceBuilder === 'function'
    ? options.authoredPlaceBuilder
    : buildAuthoredPlaceProp;
  const authoredCargoCapsuleBuilder = typeof options.authoredCargoCapsuleBuilder === 'function'
    ? options.authoredCargoCapsuleBuilder
    : buildAuthoredCargoCapsule;
  const authoredStationBuilder = typeof options.authoredStationBuilder === 'function'
    ? options.authoredStationBuilder
    : buildAuthoredStationArchetype;
  // GFX-12: optional synchronous resident-record lookup — the live renderer injects the canonical
  // library resolver; preview/bench factories without one keep the abstract marker fallback.
  const admissionStandInRecord = typeof options.admissionStandInRecord === 'function'
    ? options.admissionStandInRecord
    : () => null;
  factory.build = (entity) => {
    // This is the authored character body, not a missing ship asset. Production's direct
    // authored mount must not replace it with its stat-only Bastion backing definition.
    if (((entity?.data?.lootTableId || entity?.data?.enemyTypeId) && ironKrakenProfileFor(entity))
      || ironKrakenWreckProfileFor(entity)) {
      const character = fallbackBuild(entity);
      if (character?.userData?.ironKrakenRig || character?.userData?.ironKrakenWreck) {
        setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
      }
      return character;
    }
    let visual = null;
    const requiredWholeShip = requiresProductionWholeShip(entity);
    const directShip = directAuthoredMount
      && authoredShips
      && entity && entity.type === 'ship'
      && !isWorldPlaceProp(entity)
      && !(entity.data && entity.data.precompileProbe === true)
      && !(authoredWholeShipsOnly && !requiredWholeShip);
    const authoredCargoCapsule = hasExplicitAuthoredPayloadPresentation(entity);
    const lastShiftRecorder = lastShiftRecorderPackagedPropSpec(entity);
    const explicitPackagedProp = entity?.data?.hazardTotem
      ? packagedPropSpec(entity)?.totem
      : (entity?.type === 'drone' || entity?.type === 'wreck')
        && typeof entity.data?.packagedPropFile === 'string' && packagedPropSpec(entity);
    const scenarioProp = directShip || isWorldPlaceProp(entity) || authoredCargoCapsule || lastShiftRecorder || explicitPackagedProp
      ? null
      : build47aScenarioProp(entity);
    if (lastShiftRecorder) {
      // A fresh ownership boundary prevents the generic wreck factory from starting a
      // competing hash-selected package. The original simulation body remains unchanged.
      visual = new THREE.Group();
      visual.name = 'LastShiftRecorder_AuthoredBoundary';
      visual.userData.kind = 'wreck';
    } else if (directShip) {
      // The production catalog is resident before control. The live route therefore needs only a
      // zero-draw ownership boundary while the exact GLB composition is committed; constructing a
      // complete bespoke/procedural ship here would allocate and dispose an object graph that is
      // intentionally never shown.
      let standInRecord = null;
      try { standInRecord = admissionStandInRecord(entity); }
      catch (error) { reportVisualWarning(options, '[visualOverrides] admission stand-in lookup failed', error); }
      visual = directAuthoredAdmissionSubstrate(entity, standInRecord, admissionStandInRecord,
        () => {
          const fallback = fallbackBuild(entity);
          configureTransparentSinglePassSurfaces(fallback);
          return fallback;
        },
        requiredWholeShip);
    } else if (isWorldPlaceProp(entity)) {
      const geologyFallback = hasExplicitAuthoredGeologyPresentation(entity)
        ? fallbackBuild(entity)
        : null;
      try {
        // The place library admits fx presentation views, not simulation garden bodies. Keep
        // the real entity/type untouched; the renderer binds the boundary to that same live id.
        const placeView = isUnderstoryGardenPlace(entity) ? Object.create(entity) : entity;
        // Inherit alive/pose/data from the real lifetime rather than copying them: an
        // in-flight authored request must see a killed owner, not a stale alive snapshot.
        if (placeView !== entity) placeView.type = 'fx';
        visual = authoredPlaceBuilder(placeView, { releaseMode, fallbackRoot: geologyFallback });
        if (isUnderstoryGardenPlace(entity) && visual) attachUnderstoryGardenDressing(visual, entity);
      }
      catch (error) {
        if (geologyFallback) {
          visual = settleSameSemanticGeologyBuildFallback(geologyFallback, entity, error);
          reportVisualWarning(options, '[visualOverrides] authored geology boundary failed; retaining procedural asteroid', error);
        } else {
          reportVisualWarning(options, '[visualOverrides] authored place prop failed closed', error);
          visual = unavailableVisual(entity, 'authored-place-build-failed', error);
        }
      }
      if (!visual && geologyFallback) visual = settleSameSemanticGeologyBuildFallback(geologyFallback, entity);
    } else if (hasStationArchetype(entity)) {
      try {
        visual = authoredStationBuilder(entity, {
          releaseMode,
          onSwap: (payload) => settleIndustrialSurfacing(payload, options),
        });
      }
      catch (error) {
        reportVisualWarning(options, '[visualOverrides] authored station archetype failed closed', error);
        visual = unavailableVisual(entity, 'authored-station-build-failed', error);
      }
    } else if (authoredCargoCapsule) {
      const payloadSubstrate = fallbackBuild(entity);
      try {
        visual = authoredCargoCapsuleBuilder(entity, {
          releaseMode,
          fallbackRoot: payloadSubstrate,
          onSwap: (payload) => settleIndustrialSurfacing(payload, options),
        });
      } catch (error) {
        setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
        reportVisualWarning(options, '[visualOverrides] authored cargo capsule failed closed', error);
        visual = unavailableVisual(entity, 'authored-cargo-capsule-build-failed', error);
      }
      if (!visual) {
        setPresentationAdmission(entity, PRESENTATION_ADMISSION.unavailable);
        visual = unavailableVisual(entity, 'authored-cargo-capsule-build-unavailable');
      }
    } else if (scenarioProp) {
      visual = batchScenarioPropOpaqueMeshes(scenarioProp);
    } else if (isPlayerKestrel(entity)) {
      try { visual = kestrelBuilder(entity); }
      catch (error) {
        if (releaseMode) {
          throw releaseAssetError('[visualOverrides] release mode requires Kestrel hero asset; hero build failed', error);
        }
        reportVisualWarning(options, '[visualOverrides] Kestrel hero build failed closed', error);
        visual = unavailableVisual(entity, 'kestrel-hero-build-failed', error);
      }
      assertReleaseHeroVisual(entity, visual, releaseMode);
    } else if (entity && entity.type === 'ship' && entity.data) {
      // Faction bespoke ships (spec §8.2–§8.7, Phase 3 §20). Each is failure-isolated: any throw in
      // the bespoke builder falls back to the procedural factory, so a broken hero never blanks an NPC.
      const entry = SCENARIO_47A_SHIP_BUILDERS[entity.data.assetRef] || FACTION_BUILDERS[entity.data.lootTableId];
      if (entry) {
        try { visual = entry.build(entity); }
        catch (error) {
          reportVisualWarning(options, `[visualOverrides] ${entry.label} build failed closed`, error);
          visual = unavailableVisual(entity, 'bespoke-ship-build-failed', error);
        }
      }
    }

    if (!visual && explicitPackagedProp) {
      // Generic drone/wreck builders already arm a type-selected package. An explicit
      // recipe needs a clean boundary or that stamp suppresses its authored identity.
      visual = new THREE.Group();
      visual.name = 'ExplicitPackagedProp_AuthoredBoundary';
      visual.userData.kind = entity.type;
    }
    if (!visual) visual = fallbackBuild(entity);
    visual = attachPackagedScenarioProp(visual, entity, options);
    assertReleaseHeroVisual(entity, visual, releaseMode);
    if (!visual || !entity || entity.type !== 'ship' || isTallyThreeAssessor(entity)) return visual;
    configureTransparentSinglePassSurfaces(visual);
    if (!authoredShips) return attachNestBayIndicators(visual, entity);

    // Inspection surfaces must not replace a readable catalog ship with the generic modular kit.
    // That assembly is useful as a flight fallback, but it is not a validated complete body and its
    // asynchronous hot-swap creates the visible "clay ship -> different ship" discontinuity. Only
    // production whole-ship records may replace the object a player is directly manipulating.
    if (authoredWholeShipsOnly && !requiredWholeShip) {
      visual.userData.authoredAssetState = 'procedural-settled';
      return attachNestBayIndicators(visual, entity);
    }

    // The wrapper is synchronous and fail-closed. Live direct mounts carry no renderables; preview
    // modes may still provide a hidden bespoke/procedural substrate for isolated inspection tools.
    try {
      return attachNestBayIndicators(wrapShipWithAuthoredParts(entity, visual, {
        releaseMode,
        libraryScope: options.authoredLibraryScope,
        bootstrapPlan: options.authoredBootstrapPlan,
        // The authored boundary is opt-in: only player hulls with a production whole-ship mapping
        // may bypass modular assembly. Keep the Kestrel boot rule intact while allowing a later
        // player switch to the production Wasp to select its complete body on undock and Continue.
        requiredWholeShip,
        onSwap: (payload) => {
          configureTransparentSinglePassSurfaces(payload && (payload.authoredRoot || payload.boundary));
          settleIndustrialSurfacing(payload, options);
          if (typeof options.onAuthoredAssetSwap === 'function') options.onAuthoredAssetSwap(payload);
        },
      }), entity);
    }
    catch (error) {
      reportVisualWarning(options, '[visualOverrides] authored-asset boundary failed; using selected ship visual', error);
      return attachNestBayIndicators(visual, entity);
    }
  };

  Object.defineProperty(factory, '__spacefaceOverridesInstalled', {
    value: true, enumerable: false, configurable: false,
  });
  return factory;
}

function settleSameSemanticGeologyBuildFallback(root, entity, error = null) {
  root.visible = true;
  root.userData = root.userData || {};
  root.userData.authoredReadableFallbackLayer = true;
  root.userData.authoredAssetState = 'same-semantic-fallback';
  root.userData.authoredVisualRoot = 'procedural-geology-fallback';
  root.userData.authoredReadableFallbackRetained = true;
  root.userData.renderContract = {
    ...(root.userData.renderContract || {}),
    assetBoundary: 'same-semantic procedural geology fallback',
    gracefulFallback: true,
  };
  if (error?.message) root.userData.authoredFallbackMessage = error.message;
  setPresentationAdmission(entity, PRESENTATION_ADMISSION.ready);
  return root;
}
